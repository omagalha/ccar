'use strict';
// Avaliações do Google: preenche a seção #avaliacoes (página inicial) e o selo #ratingBadge (página do veículo).
// Sem dados (API sem chave, erro ou ambiente local), a seção mantém só os botões para o Google.
(() => {
  const section = document.getElementById('avaliacoes');
  const badge = document.getElementById('ratingBadge');
  if (!section && !badge) return;

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = value => /^https:\/\//.test(String(value || '')) ? String(value) : '';
  const decimal = n => n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const stars = n => {
    const full = Math.round(n);
    return `<span class="stars" role="img" aria-label="${decimal(n)} de 5 estrelas">${'★'.repeat(full)}<span class="stars-off">${'★'.repeat(5 - full)}</span></span>`;
  };
  const plural = n => `${n} ${n === 1 ? 'avaliação' : 'avaliações'}`;

  function setLinks(links) {
    if (!links) return;
    document.querySelectorAll('[data-review-link]').forEach(a => {
      const url = safeUrl(links[a.dataset.reviewLink]);
      if (url) a.href = url;
    });
  }

  function reviewCard(review) {
    const photo = safeUrl(review.photo);
    const authorUrl = safeUrl(review.authorUri);
    const avatar = photo
      ? `<img class="review-avatar" src="${esc(photo)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
      : `<span class="review-avatar review-initial" aria-hidden="true">${esc((review.author || '?').trim().charAt(0).toUpperCase())}</span>`;
    const name = authorUrl ? `<a href="${esc(authorUrl)}" target="_blank" rel="noopener noreferrer">${esc(review.author)}</a>` : esc(review.author);
    return `<article class="review-card">
      ${stars(review.rating)}
      <p class="review-text">${esc(review.text)}</p>
      <div class="review-author">${avatar}<div><strong>${name}</strong><span>${esc(review.when)}</span></div></div>
    </article>`;
  }

  function render(data) {
    setLinks(data.links);
    if (typeof data.rating !== 'number' || !data.total) return;

    if (badge) {
      badge.innerHTML = `${stars(data.rating)}<span><b>${decimal(data.rating)}</b> · ${plural(data.total)} no Google</span>`;
      badge.hidden = false;
    }
    if (!section) return;
    section.querySelector('.reviews-score').innerHTML =
      `<strong class="num">${decimal(data.rating)}</strong>${stars(data.rating)}<span>${plural(data.total)} no Google</span>`;
    const list = (data.reviews || []).filter(r => r.text);
    if (list.length) {
      section.querySelector('.reviews-list').innerHTML = list.map(reviewCard).join('');
      section.querySelector('.reviews-list').hidden = false;
    }
    section.classList.add('has-reviews');
  }

  fetch('/api/reviews', { headers: { Accept: 'application/json' } })
    .then(r => (r.ok ? r.json() : null))
    .then(data => { if (data) render(data); })
    .catch(() => {});
})();
