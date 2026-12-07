'use strict';
// Diagnóstico OBD-II da C CAR — leitor ELM327 Bluetooth (BLE) via Web Bluetooth.
// Funciona no Chrome do Android e no Chrome/Edge do computador com Bluetooth. iPhone não suporta Web Bluetooth.
(() => {
  const $ = id => document.getElementById(id), admin = window.CCAR_ADMIN;
  const safe = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const notify = (text, error = false) => admin?.message?.(text, error);
  const request = (path, options = {}) => admin.request(path, options, true);
  const vehicles = () => admin?.getVehicles?.() || [];
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const CODES = window.CCAR_OBD_CODES || {};
  const severityLabel = { alta: 'Prioridade alta', media: 'Reparo necessário', baixa: 'Monitorar' };

  // Serviços BLE usados pelos adaptadores ELM327 mais comuns (Vgate iCar Pro BLE, genéricos FFF0/FFE0, OBDLink).
  const BLE_SERVICES = [0xfff0, 0xffe0, 0x18f0, 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', '0000fff0-0000-1000-8000-00805f9b34fb'];

  let link = null, scan = null, viewingSaved = false, codeNotes = new Map(), history = [], liveTimer = null, supported = new Set(), dbReady = false, loading = false;

  // ---------- Transporte BLE ----------
  class BleLink {
    constructor() { this.buffer = ''; this.waiter = null; this.queue = Promise.resolve(); this.simulated = false; }
    async open() {
      this.device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BLE_SERVICES });
      this.device.addEventListener('gattserverdisconnected', () => onDisconnected());
      const server = await this.device.gatt.connect();
      const services = await server.getPrimaryServices();
      for (const service of services) {
        let chars = [];
        try { chars = await service.getCharacteristics(); } catch (_) { continue; }
        const notifyChar = chars.find(c => c.properties.notify || c.properties.indicate);
        const writeChar = chars.find(c => c.properties.write || c.properties.writeWithoutResponse);
        if (notifyChar && writeChar) { this.rx = notifyChar; this.tx = writeChar; break; }
      }
      if (!this.rx || !this.tx) throw Error('Este aparelho não parece ser um leitor ELM327 compatível.');
      await this.rx.startNotifications();
      this.rx.addEventListener('characteristicvaluechanged', event => this.onData(event.target.value));
      this.name = this.device.name || 'Leitor ELM327';
    }
    onData(view) {
      this.buffer += new TextDecoder().decode(view);
      if (this.buffer.includes('>') && this.waiter) { const text = this.buffer.slice(0, this.buffer.indexOf('>')); this.buffer = ''; const done = this.waiter; this.waiter = null; done(text); }
    }
    send(command, timeout = 6000) {
      const run = () => new Promise(async (resolve, reject) => {
        const timer = setTimeout(() => { this.waiter = null; reject(Error('O leitor não respondeu a ' + command + '.')); }, timeout);
        this.waiter = text => { clearTimeout(timer); resolve(text); };
        this.buffer = '';
        try {
          const bytes = new TextEncoder().encode(command + '\r');
          if (this.tx.properties.writeWithoutResponse && this.tx.writeValueWithoutResponse) await this.tx.writeValueWithoutResponse(bytes);
          else await this.tx.writeValue(bytes);
        } catch (error) { clearTimeout(timer); this.waiter = null; reject(error); }
      });
      const result = this.queue.then(run, run);
      this.queue = result.catch(() => {});
      return result;
    }
    close() { try { this.device?.gatt?.disconnect(); } catch (_) {} }
  }

  // ---------- Simulador (modo demonstração) ----------
  class SimLink {
    constructor() { this.simulated = true; this.name = 'Modo demonstração'; this.state = { stored: ['P0301', 'P0420'], pending: ['P0171'], permanent: ['P0301'], mil: true, dist: 3820, minutes: 6120, warmups: 210, milDist: 142 }; }
    async open() { await sleep(400); }
    async send(cmd) {
      await sleep(70 + Math.random() * 160);
      const c = cmd.replace(/\s/g, '').toUpperCase(), s = this.state, h = (n, len = 2) => Math.max(0, Math.round(n)).toString(16).toUpperCase().padStart(len, '0');
      const enc = code => { const letter = 'PCBU'.indexOf(code[0]); const first = (letter << 6) | (Number(code[1]) << 4) | parseInt(code[2], 16); return h(first) + code.slice(3); };
      const dtc = (mode, list) => {
        const payload = mode + h(list.length) + list.map(enc).join('');
        if (payload.length <= 14) return payload;
        const bytes = payload.length / 2, frames = [h(bytes, 3)]; let rest = payload, index = 0;
        frames.push('0:' + rest.slice(0, 12)); rest = rest.slice(12); index = 1;
        while (rest.length) { frames.push(index.toString(16).toUpperCase() + ':' + rest.slice(0, 14).padEnd(14, '0')); rest = rest.slice(14); index++; }
        return frames.join('\r');
      };
      const rand = (a, b) => a + Math.random() * (b - a);
      const map = {
        ATZ: 'ELM327 v1.5', ATI: 'ELM327 v1.5', ATRV: (12.2 + Math.random() * .5).toFixed(1) + 'V', ATDPN: 'A6', ATDP: 'AUTO, ISO 15765-4 (CAN 11/500)',
        '0100': '4100BE3FB813', '0120': '4120A007B011', '0140': '4140FED48000',
        '0101': '4101' + h((s.mil ? 0x80 : 0) | s.stored.length) + (s.dist < 50 ? '076565' : '076500'),
        '03': dtc('43', s.stored), '07': dtc('47', s.pending), '0A': dtc('4A', s.permanent),
        '04': '44',
        '0131': '4131' + h(s.dist, 4), '014E': '414E' + h(s.minutes, 4), '0130': '4130' + h(Math.min(255, s.warmups)), '0121': '4121' + h(s.milDist, 4),
        '0902': '014\r0:490201394257\r1:5A5A5A35325A4A\r2:50303132333435',
        '010C': '410C' + h(rand(780, 860) * 4, 4), '0105': '4105' + h(rand(88, 92) + 40), '010D': '410D00', '0104': '4104' + h(rand(18, 24) * 2.55),
        '0111': '4111' + h(rand(12, 15) * 2.55), '010F': '410F' + h(rand(34, 38) + 40), '0142': '4142' + h(rand(13.9, 14.3) * 1000, 4), '012F': '412F' + h(rand(38, 40) * 2.55),
        '0106': '4106' + h(128 + rand(-3, 6) * 1.28), '0107': '4107' + h(128 + rand(5, 9) * 1.28)
      };
      if (c === '04') { Object.assign(s, { stored: [], pending: [], mil: false, dist: 0, minutes: 0, warmups: 0, milDist: 0 }); }
      if (c.startsWith('AT') && !(c in map)) return 'OK\r\r';
      return (map[c] ?? 'NO DATA') + '\r\r';
    }
    close() {}
  }

  // ---------- Interpretação das respostas ----------
  function lines(raw, command) {
    const echo = command.replace(/\s/g, '').toUpperCase();
    return String(raw).replace(/\0/g, '').split(/[\r\n]+/).map(line => line.trim()).filter(line => line && line.replace(/\s/g, '').toUpperCase() !== echo && !/^(SEARCHING|BUS INIT|STOPPED|OK$)/i.test(line));
  }
  function failed(list) { return !list.length || list.some(line => /NO DATA|UNABLE TO CONNECT|CAN ERROR|BUS ERROR|^ERROR|^\?/i.test(line)); }
  function messages(list) {
    const hex = list.map(line => line.replace(/\s/g, '').toUpperCase());
    if (!hex.some(line => /^[0-9A-F]:/.test(line))) return hex.filter(line => /^[0-9A-F]+$/.test(line));
    const out = []; let current = '', expected = 0;
    const flush = () => { if (current) out.push(expected ? current.slice(0, expected * 2) : current); current = ''; expected = 0; };
    for (const line of hex) {
      if (/^[0-9A-F]{3}$/.test(line)) { flush(); expected = parseInt(line, 16); continue; }
      const frame = line.match(/^([0-9A-F]):([0-9A-F]*)$/);
      if (frame) { if (frame[1] === '0' && current) flush(); current += frame[2]; }
      else if (/^[0-9A-F]+$/.test(line)) { flush(); out.push(line); }
    }
    flush(); return out;
  }
  function decodeCode(word) {
    const first = parseInt(word.slice(0, 2), 16);
    return 'PCBU'[first >> 6] + ((first >> 4) & 3) + (first & 15).toString(16).toUpperCase() + word.slice(2).toUpperCase();
  }
  function parseCodes(raw, command, modeByte) {
    const list = lines(raw, command); if (failed(list)) return [];
    const found = new Set();
    for (const msg of messages(list)) {
      if (!msg.startsWith(modeByte)) continue;
      let bytes = msg.slice(2).match(/../g) || [];
      if (bytes.length % 2 === 1) bytes = bytes.slice(1);
      for (let i = 0; i + 1 < bytes.length; i += 2) { const word = bytes[i] + bytes[i + 1]; if (word !== '0000') found.add(decodeCode(word)); }
    }
    return [...found];
  }
  function parsePid(raw, command) {
    const list = lines(raw, command); if (failed(list)) return null;
    const head = '41' + command.slice(2).toUpperCase();
    for (const msg of messages(list)) if (msg.startsWith(head)) return (msg.slice(head.length).match(/../g) || []).map(b => parseInt(b, 16));
    return null;
  }
  function parseVin(raw) {
    const list = lines(raw, '0902'); if (failed(list)) return '';
    const data = messages(list).join('').replace(/^4902(01)?/, '').replace(/490201|490202|490203|490204|490205/g, '');
    const text = (data.match(/../g) || []).map(b => String.fromCharCode(parseInt(b, 16))).join('').replace(/[^A-HJ-NPR-Z0-9]/g, '');
    return text.length >= 17 ? text.slice(-17) : '';
  }
  function parseReadiness(bytes) {
    const [A = 0, B = 0, C = 0, D = 0] = bytes, diesel = !!(B & 8), monitors = [];
    [['Falhas de combustão', 0], ['Sistema de combustível', 1], ['Componentes', 2]].forEach(([name, bit]) => { if (B & (1 << bit)) monitors.push({ name, complete: !(B & (1 << (bit + 4)))}); });
    const names = diesel ? { 0: 'Catalisador NMHC', 1: 'NOx / SCR', 3: 'Pressão do turbo', 5: 'Sensor de gases de escape', 6: 'Filtro de partículas', 7: 'EGR / VVT' }
      : { 0: 'Catalisador', 1: 'Catalisador aquecido', 2: 'Sistema evaporativo (cânister)', 3: 'Ar secundário', 5: 'Sonda lambda', 6: 'Aquecedor da sonda lambda', 7: 'EGR / VVT' };
    for (let bit = 0; bit < 8; bit++) if (names[bit] && (C & (1 << bit))) monitors.push({ name: names[bit], complete: !(D & (1 << bit)) });
    return { mil: !!(A & 0x80), count: A & 0x7f, diesel, monitors };
  }

  const LIVE = [
    { pid: '0C', label: 'Rotação', unit: 'rpm', calc: b => Math.round((b[0] * 256 + b[1]) / 4) },
    { pid: '05', label: 'Temperatura do motor', unit: '°C', calc: b => b[0] - 40 },
    { pid: '0D', label: 'Velocidade', unit: 'km/h', calc: b => b[0] },
    { pid: '04', label: 'Carga do motor', unit: '%', calc: b => Math.round(b[0] * 100 / 255) },
    { pid: '11', label: 'Borboleta', unit: '%', calc: b => Math.round(b[0] * 100 / 255) },
    { pid: '0F', label: 'Temperatura do ar', unit: '°C', calc: b => b[0] - 40 },
    { pid: '42', label: 'Tensão do módulo', unit: 'V', calc: b => ((b[0] * 256 + b[1]) / 1000).toFixed(1) },
    { pid: '2F', label: 'Nível de combustível', unit: '%', calc: b => Math.round(b[0] * 100 / 255) },
    { pid: '06', label: 'Correção curta de mistura', unit: '%', calc: b => ((b[0] - 128) * 100 / 128).toFixed(1) },
    { pid: '07', label: 'Correção longa de mistura', unit: '%', calc: b => ((b[0] - 128) * 100 / 128).toFixed(1) }
  ];

  // ---------- Conexão ----------
  function setConnection(state, detail = '') {
    const pill = $('diagConnState');
    pill.className = 'diag-pill ' + state;
    pill.textContent = { off: 'Desconectado', busy: 'Conectando…', on: link?.simulated ? 'Demonstração' : 'Conectado', error: 'Falha na conexão' }[state];
    $('diagConnDetail').textContent = detail;
    const on = state === 'on';
    ['diagReadButton', 'diagLiveButton', 'diagClearButton'].forEach(id => { $(id).disabled = !on; });
    $('diagConnectButton').hidden = on; $('diagDemoButton').hidden = on; $('diagDisconnectButton').hidden = !on;
  }
  function onDisconnected() { stopLive(); link = null; setConnection('off', 'O leitor foi desconectado.'); }

  async function initAdapter() {
    await link.send('ATZ', 8000).catch(() => {}); await sleep(link.simulated ? 0 : 600);
    for (const cmd of ['ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATAT1', 'ATSP0']) await link.send(cmd).catch(() => {});
    supported = new Set();
    for (const range of ['00', '20', '40']) {
      const bytes = parsePid(await link.send('01' + range, 15000).catch(() => ''), '01' + range);
      if (!bytes) { if (range === '00') throw Error('O carro não respondeu. Confira se a ignição está ligada e o leitor bem encaixado.'); break; }
      const base = parseInt(range, 16);
      bytes.slice(0, 4).forEach((byte, i) => { for (let bit = 0; bit < 8; bit++) if (byte & (0x80 >> bit)) supported.add((base + i * 8 + bit + 1).toString(16).toUpperCase().padStart(2, '0')); });
      if (!supported.has((base + 0x20).toString(16).toUpperCase().padStart(2, '0'))) break;
    }
    const protocol = lines(await link.send('ATDP').catch(() => ''), 'ATDP')[0] || '';
    const volts = lines(await link.send('ATRV').catch(() => ''), 'ATRV')[0] || '';
    link.protocol = protocol.replace(/^AUTO,\s*/i, ''); link.volts = volts;
  }

  async function connect(simulated) {
    if (!simulated && !navigator.bluetooth) { notify('Este navegador não tem Bluetooth web. Use o Chrome no Android ou Chrome/Edge no computador. No iPhone não funciona.', true); return; }
    setConnection('busy', simulated ? 'Iniciando simulação…' : 'Escolha o leitor na lista do navegador.');
    try {
      link = simulated ? new SimLink() : new BleLink();
      await link.open();
      setConnection('busy', 'Conversando com o carro…');
      await initAdapter();
      setConnection('on', [link.name, link.protocol, link.volts && 'Bateria ' + link.volts].filter(Boolean).join(' · '));
      if (simulated) notify('Modo demonstração ativo: os dados são fictícios e não são salvos.');
    } catch (error) {
      link?.close(); link = null;
      const cancelled = error?.name === 'NotFoundError';
      setConnection(cancelled ? 'off' : 'error', cancelled ? '' : error.message);
      if (!cancelled) notify(error.message, true);
    }
  }
  function disconnect() { stopLive(); link?.close(); link = null; setConnection('off'); }

  // ---------- Leitura ----------
  async function pid(code) { if (!supported.has(code)) return null; return parsePid(await link.send('01' + code).catch(() => ''), '01' + code); }

  async function readVehicle() {
    if (!link) return; stopLive();
    const button = $('diagReadButton'); button.disabled = true; button.textContent = 'Lendo…';
    try {
      const status = parsePid(await link.send('0101'), '0101');
      const readiness = status ? parseReadiness(status) : { mil: false, count: 0, monitors: [] };
      const stored = parseCodes(await link.send('03', 10000), '03', '43');
      const pending = parseCodes(await link.send('07', 10000).catch(() => ''), '07', '47');
      const permanent = parseCodes(await link.send('0A', 10000).catch(() => ''), '0A', '4A');
      const since = {};
      const d31 = await pid('31'); if (d31) since.km = d31[0] * 256 + d31[1];
      const d4e = await pid('4E'); if (d4e) since.minutes = d4e[0] * 256 + d4e[1];
      const d30 = await pid('30'); if (d30) since.warmups = d30[0];
      const d21 = await pid('21'); if (d21) since.milKm = d21[0] * 256 + d21[1];
      const vin = parseVin(await link.send('0902', 10000).catch(() => ''));
      const volts = lines(await link.send('ATRV').catch(() => ''), 'ATRV')[0] || '';
      scan = { createdAt: new Date().toISOString(), simulated: link.simulated, adapter: link.name, protocol: link.protocol, vin, volts, mil: readiness.mil, stored, pending, permanent, readiness, since, cleared: false, clearReason: '', live: {} };
      viewingSaved = false;
      if (vin && !$('diagVin').value) $('diagVin').value = vin;
      renderScan();
      notify(stored.length || pending.length ? `Leitura concluída: ${stored.length + pending.length} código(s) encontrado(s).` : 'Leitura concluída: nenhuma falha registrada.');
    } catch (error) { notify('Não foi possível ler o carro: ' + error.message, true); }
    finally { button.disabled = !link; button.textContent = 'Ler falhas'; }
  }

  // ---------- Dados ao vivo ----------
  function stopLive() { clearTimeout(liveTimer); liveTimer = null; const b = $('diagLiveButton'); if (b) b.textContent = 'Dados ao vivo'; }
  async function liveTick() {
    if (!link || !liveTimer) return;
    const values = {};
    for (const item of LIVE) {
      if (!supported.has(item.pid)) continue;
      const bytes = await pid(item.pid); if (!liveTimer) return;
      if (bytes) values[item.pid] = item.calc(bytes);
    }
    renderLive(values); if (scan && !viewingSaved) scan.live = values;
    if (liveTimer) liveTimer = setTimeout(liveTick, 600);
  }
  function toggleLive() {
    if (liveTimer) { stopLive(); return; }
    $('diagLiveCard').hidden = false; $('diagLiveButton').textContent = 'Parar dados ao vivo';
    liveTimer = setTimeout(liveTick, 0);
  }
  function renderLive(values) {
    const items = LIVE.filter(item => supported.has(item.pid));
    $('diagLive').innerHTML = items.length ? items.map(item => `<div><span>${safe(item.label)}</span><strong>${values[item.pid] ?? '—'}<small>${safe(item.unit)}</small></strong></div>`).join('') : '<div class="dashboard-empty">O carro não informou dados ao vivo.</div>';
  }

  // ---------- Apagar falhas ----------
  function openClear() {
    if (!link) return;
    const vehicle = vehicles().find(v => v.id === $('diagVehicle').value);
    $('diagClearWarning').hidden = !(vehicle && vehicle.status === 'published');
    $('diagClearForm').reset(); $('diagClearDialog').showModal();
  }
  async function confirmClear(event) {
    event.preventDefault();
    const reason = $('diagClearReason').value, detail = $('diagClearDetail').value.trim();
    if (!$('diagClearAck').checked) return;
    if (reason === 'Outro' && !detail) { notify('Descreva o motivo para apagar.', true); return; }
    const button = $('diagClearConfirm'); button.disabled = true;
    try {
      const before = scan && !scan.row ? { stored: scan.stored, pending: scan.pending } : null;
      const raw = await link.send('04', 10000);
      if (!/44/.test(raw.replace(/\s/g, ''))) throw Error('O carro recusou o comando. Desligue o motor e mantenha só a ignição ligada.');
      $('diagClearDialog').close();
      await readVehicle();
      if (scan) {
        scan.cleared = true;
        scan.clearReason = [reason, detail].filter(Boolean).join(' — ');
        if (before) scan.clearedCodes = [...new Set([...before.stored, ...before.pending])];
        renderScan();
        if (!scan.simulated && dbReady) await saveScan(true);
      }
      notify('Códigos apagados e leitura registrada. Se o defeito continuar, a luz volta após alguns ciclos de uso.');
    } catch (error) { notify(error.message, true); }
    finally { button.disabled = false; }
  }

  // ---------- Exibição ----------
  function codeInfo(code) {
    const base = CODES[code], note = codeNotes.get(code);
    return { title: note?.title || base?.[0] || window.CCAR_OBD_DESCRIBE?.(code) || 'Código sem descrição', severity: base?.[1] || (note ? 'media' : 'media'), known: !!(base || note?.title), note: note?.note || '' };
  }
  function codeRow(code, kind) {
    const info = codeInfo(code);
    return `<article class="diag-code ${info.severity}"><div class="diag-code-id"><strong>${safe(code)}</strong><span>${safe(kind)}</span></div><div class="diag-code-body"><p>${safe(info.title)}</p>${info.note ? `<small class="diag-code-note">${safe(info.note)}</small>` : ''}<div class="diag-code-meta"><span class="diag-sev ${info.severity}">${severityLabel[info.severity]}</span><button type="button" data-diag-note="${safe(code)}">${info.note || codeNotes.get(code)?.title ? 'Editar observação' : 'Observação da loja'}</button></div></div></article>`;
  }
  function formatSince(since = {}) {
    const parts = [];
    if (since.km !== undefined) parts.push(`${since.km.toLocaleString('pt-BR')} km`);
    if (since.minutes !== undefined) parts.push(since.minutes >= 1440 ? `${Math.round(since.minutes / 60)} h de motor` : `${since.minutes} min de motor`);
    if (since.warmups !== undefined) parts.push(`${since.warmups} aquecimento${since.warmups === 1 ? '' : 's'}`);
    return parts.join(' · ');
  }
  function recentClear(s) {
    const incomplete = (s.readiness?.monitors || []).filter(m => !m.complete).length;
    return (s.since?.km !== undefined && s.since.km < 200) || incomplete >= 2;
  }
  function renderScan() {
    if (!scan) { $('diagResult').hidden = true; return; }
    $('diagResult').hidden = false;
    const extraPermanent = scan.permanent.filter(c => !scan.stored.includes(c) && !scan.pending.includes(c)).length;
    const total = scan.stored.length + scan.pending.length + extraPermanent;
    $('diagSummary').innerHTML = `
      <article class="${scan.mil ? 'bad' : 'good'}"><span>Luz da injeção</span><strong>${scan.mil ? 'Acesa' : 'Apagada'}</strong><small>${scan.simulated ? 'dados de demonstração' : new Date(scan.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</small></article>
      <article class="${total ? 'bad' : 'good'}"><span>Códigos encontrados</span><strong>${total}</strong><small>${scan.stored.length} confirmado${scan.stored.length === 1 ? '' : 's'} · ${scan.pending.length} pendente${scan.pending.length === 1 ? '' : 's'}${extraPermanent ? ' · ' + extraPermanent + ' permanente' + (extraPermanent === 1 ? '' : 's') : ''}</small></article>
      <article class="${recentClear(scan) ? 'warn' : ''}"><span>Desde a última limpeza</span><strong>${scan.since?.km !== undefined ? scan.since.km.toLocaleString('pt-BR') + ' km' : '—'}</strong><small>${safe(formatSince(scan.since) || 'o carro não informa')}</small></article>
      <article><span>Leitura</span><strong class="diag-small">${safe(scan.vin || 'Chassi não informado')}</strong><small>${safe([scan.protocol, scan.volts && 'bateria ' + scan.volts].filter(Boolean).join(' · '))}</small></article>`;
    $('diagRecentClear').hidden = !recentClear(scan) || scan.cleared;
    $('diagClearedNote').hidden = !scan.cleared;
    $('diagClearedNote').innerHTML = scan.cleared ? `<strong>Códigos apagados nesta leitura.</strong> Motivo: ${safe(scan.clearReason)}${scan.clearedCodes?.length ? ` · Antes: ${scan.clearedCodes.map(safe).join(', ')}` : ''}` : '';
    const rows = [...scan.stored.map(c => codeRow(c, 'Confirmado')), ...scan.pending.filter(c => !scan.stored.includes(c)).map(c => codeRow(c, 'Pendente'))];
    const perm = scan.permanent.filter(c => !scan.stored.includes(c) && !scan.pending.includes(c));
    rows.push(...perm.map(c => codeRow(c, 'Permanente')));
    $('diagCodes').innerHTML = rows.length ? rows.join('') : '<div class="diag-ok"><strong>Nenhuma falha registrada no motor.</strong><span>O módulo de injeção não tem códigos confirmados nem pendentes.</span></div>';
    $('diagPermanentNote').hidden = !scan.permanent.length;
    const monitors = scan.readiness?.monitors || [];
    $('diagReadiness').innerHTML = monitors.length ? monitors.map(m => `<div class="${m.complete ? 'ok' : 'pending'}"><span>${safe(m.name)}</span><strong>${m.complete ? 'Concluído' : 'Incompleto'}</strong></div>`).join('') : '<div class="dashboard-empty">O carro não informou os autotestes.</div>';
    $('diagSaveButton').disabled = scan.simulated || viewingSaved || !dbReady;
    $('diagSaveButton').textContent = viewingSaved ? 'Leitura salva' : scan.simulated ? 'Demonstração não é salva' : 'Salvar no histórico';
  }

  // ---------- Banco de dados ----------
  async function load() {
    if (loading || !admin?.getSession?.()?.access_token) return; loading = true;
    renderVehicleOptions();
    try {
      const [notes, scans] = await Promise.all([
        request('/rest/v1/diag_code_notes?select=*'),
        request('/rest/v1/diag_scans?select=*&order=created_at.desc&limit=200')
      ]);
      codeNotes = new Map((notes || []).map(row => [row.code, row])); history = scans || []; dbReady = true;
      $('diagSetupNotice').hidden = true;
    } catch (_) { dbReady = false; $('diagSetupNotice').hidden = false; }
    finally { loading = false; renderHistory(); renderScan(); }
  }
  function renderVehicleOptions() {
    const select = $('diagVehicle'), value = select.value;
    const order = { published: 0, draft: 1, sold: 2 };
    select.innerHTML = '<option value="">Carro fora do estoque (avaliação, troca, cliente)</option>' + [...vehicles()].sort((a, b) => (order[a.status] ?? 3) - (order[b.status] ?? 3)).map(v => `<option value="${safe(v.id)}">${safe(`${v.make} ${v.model}${v.version ? ' ' + v.version : ''} · ${v.year}${v.status === 'sold' ? ' (vendido)' : v.status === 'draft' ? ' (rascunho)' : ''}`)}</option>`).join('');
    select.value = value;
  }
  function vehicleLabel() {
    const vehicle = vehicles().find(v => v.id === $('diagVehicle').value);
    return vehicle ? `${vehicle.make} ${vehicle.model}${vehicle.version ? ' ' + vehicle.version : ''} ${vehicle.year}` : $('diagVehicleLabel').value.trim();
  }
  async function saveScan(silent = false) {
    if (!scan || scan.simulated || viewingSaved) return;
    const body = {
      vehicle_id: $('diagVehicle').value || null, vehicle_label: vehicleLabel().slice(0, 200), plate: $('diagPlate').value.trim().toUpperCase().slice(0, 12),
      vin: ($('diagVin').value.trim() || scan.vin || '').toUpperCase().slice(0, 25), odometer: $('diagOdometer').value ? Number($('diagOdometer').value) : null,
      mil_on: scan.mil, stored_codes: scan.stored, pending_codes: scan.pending, permanent_codes: scan.permanent,
      readiness: { monitors: scan.readiness?.monitors || [], diesel: !!scan.readiness?.diesel, since: scan.since || {}, volts: scan.volts || '', cleared_codes: scan.clearedCodes || [] },
      live_data: scan.live || {}, cleared: scan.cleared, clear_reason: scan.clearReason.slice(0, 1000), protocol: (scan.protocol || '').slice(0, 120), adapter: (scan.adapter || '').slice(0, 120),
      simulated: false, notes: $('diagNotes').value.trim().slice(0, 4000)
    };
    const button = $('diagSaveButton'); button.disabled = true;
    try {
      const rows = await request('/rest/v1/diag_scans', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify(body) });
      if (rows?.[0]) history.unshift(rows[0]);
      viewingSaved = true; renderHistory(); renderScan();
      if (!silent) notify('Leitura salva no histórico.');
    } catch (error) { button.disabled = false; notify('Não foi possível salvar: ' + error.message, true); }
  }
  function fromRow(row) {
    const r = row.readiness || {};
    return { createdAt: row.created_at, simulated: false, adapter: row.adapter, protocol: row.protocol, vin: row.vin, volts: r.volts || '', mil: row.mil_on, stored: row.stored_codes || [], pending: row.pending_codes || [], permanent: row.permanent_codes || [], readiness: { monitors: r.monitors || [], diesel: r.diesel }, since: r.since || {}, cleared: row.cleared, clearReason: row.clear_reason || '', clearedCodes: r.cleared_codes || [], live: row.live_data || {}, row };
  }
  function renderHistory() {
    const filter = $('diagVehicle').value, term = $('diagHistorySearch').value.trim().toUpperCase();
    const rows = history.filter(row => (!filter || row.vehicle_id === filter) && (!term || [row.plate, row.vin, row.vehicle_label].join(' ').toUpperCase().includes(term)));
    $('diagHistoryCount').textContent = rows.length;
    $('diagHistory').innerHTML = !dbReady ? '<div class="dashboard-empty">Ative o histórico no Supabase para guardar as leituras.</div>' : rows.length ? rows.map(row => {
      const total = (row.stored_codes?.length || 0) + (row.pending_codes?.length || 0);
      return `<button type="button" data-diag-scan="${safe(row.id)}"><span><strong>${safe(row.vehicle_label || 'Veículo sem identificação')}${row.plate ? ' · ' + safe(row.plate) : ''}</strong><small>${new Date(row.created_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}${row.cleared ? ' · códigos apagados' : ''}</small></span><em class="${total ? 'bad' : 'good'}">${total ? total + ' código' + (total === 1 ? '' : 's') : 'Sem falhas'}</em></button>`;
    }).join('') : '<div class="dashboard-empty">Nenhuma leitura salva para este filtro.</div>';
  }
  function openSaved(id) {
    const row = history.find(item => item.id === id); if (!row) return;
    stopLive(); scan = fromRow(row); viewingSaved = true;
    $('diagVehicle').value = row.vehicle_id || ''; $('diagVehicleLabel').value = row.vehicle_id ? '' : row.vehicle_label; $('diagPlate').value = row.plate; $('diagVin').value = row.vin; $('diagOdometer').value = row.odometer ?? ''; $('diagNotes').value = row.notes;
    toggleLabel(); renderScan(); $('diagResult').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ---------- Observações da loja por código ----------
  function openNote(code) {
    const note = codeNotes.get(code), base = CODES[code];
    $('diagNoteCode').value = code; $('diagNoteTitleText').textContent = code;
    $('diagNoteBase').textContent = base ? 'Descrição padrão: ' + base[0] : 'Código sem descrição na tabela padrão. Cadastre o que ele significa nesta marca.';
    $('diagNoteTitle').value = note?.title || ''; $('diagNoteText').value = note?.note || '';
    $('diagNoteSave').disabled = !dbReady; $('diagNoteDialog').showModal();
  }
  async function saveNote(event) {
    event.preventDefault();
    const code = $('diagNoteCode').value, body = { code, title: $('diagNoteTitle').value.trim(), note: $('diagNoteText').value.trim() };
    try {
      const rows = await request('/rest/v1/diag_code_notes?on_conflict=code', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify(body) });
      codeNotes.set(code, rows?.[0] || body); $('diagNoteDialog').close(); renderScan(); notify('Observação salva para toda a equipe.');
    } catch (error) { notify('Não foi possível salvar: ' + error.message, true); }
  }

  // ---------- Laudo ----------
  function printReport() {
    if (!scan) return;
    const label = vehicleLabel() || 'Veículo', plate = $('diagPlate').value.trim().toUpperCase(), km = $('diagOdometer').value, vin = $('diagVin').value.trim().toUpperCase() || scan.vin;
    const user = admin.getSession()?.user, who = user?.user_metadata?.full_name || user?.user_metadata?.name || String(user?.email || '').split('@')[0];
    const codes = [...scan.stored.map(c => [c, 'Confirmado']), ...scan.pending.filter(c => !scan.stored.includes(c)).map(c => [c, 'Pendente']), ...scan.permanent.filter(c => !scan.stored.includes(c) && !scan.pending.includes(c)).map(c => [c, 'Permanente'])];
    const monitors = scan.readiness?.monitors || [], incomplete = monitors.filter(m => !m.complete);
    const when = new Date(scan.createdAt);
    const html = `
      <div class="diag-report">
        <div class="diag-report-head"><img src="assets/logo.png" alt="C CAR"><div><span>LAUDO DE LEITURA ELETRÔNICA</span><h1>${codes.length ? 'Leitura com códigos registrados' : 'Carro escaneado · sem falhas no motor'}</h1></div></div>
        ${scan.simulated ? '<p class="diag-report-demo">DEMONSTRAÇÃO · DADOS FICTÍCIOS · SEM VALIDADE</p>' : ''}
        <section class="diag-report-grid">
          <div><span>Veículo</span><strong>${safe(label)}</strong></div><div><span>Placa</span><strong>${safe(plate || '—')}</strong></div>
          <div><span>Chassi (VIN)</span><strong>${safe(vin || 'não informado pelo carro')}</strong></div><div><span>Quilometragem</span><strong>${km ? Number(km).toLocaleString('pt-BR') + ' km' : '—'}</strong></div>
          <div><span>Data da leitura</span><strong>${when.toLocaleDateString('pt-BR')} às ${when.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</strong></div><div><span>Responsável</span><strong>${safe(who || 'Equipe C CAR')}</strong></div>
        </section>
        <section class="diag-report-status">
          <div class="${scan.mil ? 'bad' : 'good'}"><span>Luz da injeção</span><strong>${scan.mil ? 'Acesa' : 'Apagada'}</strong></div>
          <div class="${codes.length ? 'bad' : 'good'}"><span>Códigos de falha</span><strong>${codes.length}</strong></div>
          <div><span>Autotestes concluídos</span><strong>${monitors.length ? (monitors.length - incomplete.length) + ' de ' + monitors.length : '—'}</strong></div>
          <div><span>Desde a última limpeza</span><strong>${scan.since?.km !== undefined ? scan.since.km.toLocaleString('pt-BR') + ' km' : '—'}</strong></div>
        </section>
        <h2>Códigos encontrados</h2>
        ${codes.length ? `<table><thead><tr><th>Código</th><th>Situação</th><th>Descrição</th></tr></thead><tbody>${codes.map(([c, k]) => `<tr><td>${safe(c)}</td><td>${k}</td><td>${safe(codeInfo(c).title)}</td></tr>`).join('')}</tbody></table>` : '<p>Nenhum código confirmado, pendente ou permanente no módulo de injeção no momento da leitura.</p>'}${scan.permanent.length ? '<p class="diag-report-small">Código permanente: registro que o próprio carro só remove depois de confirmar o reparo em uso. Pode continuar aparecendo mesmo após o conserto.</p>' : ''}
        ${monitors.length ? `<h2>Autotestes do sistema (prontidão)</h2><table><tbody>${monitors.map(m => `<tr><td>${safe(m.name)}</td><td>${m.complete ? 'Concluído' : 'Incompleto'}</td></tr>`).join('')}</tbody></table>` : ''}
        ${scan.cleared ? `<p class="diag-report-alert"><strong>Códigos apagados nesta data.</strong> Motivo informado: ${safe(scan.clearReason)}.${scan.clearedCodes?.length ? ' Códigos antes da limpeza: ' + scan.clearedCodes.map(safe).join(', ') + '.' : ''}</p>` : recentClear(scan) ? '<p class="diag-report-alert"><strong>Atenção:</strong> a memória de falhas foi apagada há pouco tempo ou há autotestes incompletos. Recomenda-se nova leitura após alguns dias de uso.</p>' : ''}
        ${$('diagNotes').value.trim() ? `<h2>Observações</h2><p>${safe($('diagNotes').value.trim())}</p>` : ''}
        <p class="diag-report-legal">Leitura feita pela porta OBD com protocolo genérico (OBD-II / OBD-BR2), que cobre o motor e o controle de emissões. Sistemas como ABS, airbag, câmbio automático e módulos de conforto usam protocolos do fabricante e não fazem parte desta leitura. O laudo retrata o estado eletrônico informado pelo carro na data e hora acima e não substitui inspeção mecânica ou cautelar.</p>
        <div class="diag-report-sign"><div><span></span>Responsável C CAR</div><div><span></span>Cliente</div></div>
        <p class="diag-report-foot">C CAR Automóveis · Santo Antônio de Pádua – RJ · @ccar_automoveis</p>
      </div>`;
    let box = $('diagPrint'); if (!box) { box = document.createElement('div'); box.id = 'diagPrint'; document.body.appendChild(box); }
    box.innerHTML = html; document.documentElement.classList.add('diag-printing');
    const done = () => { document.documentElement.classList.remove('diag-printing'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    const img = box.querySelector('img');
    const go = () => setTimeout(() => window.print(), 50);
    if (img.complete) go(); else { img.onload = go; img.onerror = go; }
  }

  // ---------- Eventos ----------
  function toggleLabel() { $('diagVehicleLabelWrap').hidden = !!$('diagVehicle').value; }
  $('diagConnectButton').onclick = () => connect(false);
  $('diagDemoButton').onclick = () => connect(true);
  $('diagDisconnectButton').onclick = disconnect;
  $('diagReadButton').onclick = readVehicle;
  $('diagLiveButton').onclick = toggleLive;
  $('diagClearButton').onclick = openClear;
  $('diagClearForm').onsubmit = confirmClear;
  $('diagClearAck').onchange = () => { $('diagClearConfirm').disabled = !$('diagClearAck').checked; };
  $('diagSaveButton').onclick = () => saveScan();
  $('diagReportButton').onclick = printReport;
  $('diagNoteForm').onsubmit = saveNote;
  $('diagVehicle').onchange = () => { toggleLabel(); renderHistory(); if (viewingSaved) { scan = null; viewingSaved = false; renderScan(); } };
  $('diagHistorySearch').oninput = renderHistory;
  $('diagHistory').addEventListener('click', event => { const b = event.target.closest('[data-diag-scan]'); if (b) openSaved(b.dataset.diagScan); });
  $('diagCodes').addEventListener('click', event => { const b = event.target.closest('[data-diag-note]'); if (b) openNote(b.dataset.diagNote); });
  if (!navigator.bluetooth) $('diagBrowserNotice').hidden = false;
  setConnection('off'); toggleLabel();

  window.CCAR_DIAG = { load, _test: { parseCodes, parsePid, parseVin, parseReadiness, messages, lines, decodeCode } };
  window.addEventListener('ccar:admin-ready', load);
  if (!$('adminWorkspace').hidden) load();
})();
