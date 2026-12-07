# DESIGN.md — C CAR Automóveis

Guia visual do site público da C CAR. Toda tela nova ou alteração visual deve seguir estas regras. O painel administrativo (`admin.html`) segue a mesma paleta, mas prioriza clareza e densidade de informação em vez de efeito.

Referências estudadas: análises públicas de sistemas automotivos premium (coleções `awesome-design-md` e `iFurySt/DESIGN.md`). Usamos só técnicas gerais — superfícies escuras em camadas, um único destaque, ritmo generoso. Nada de fontes, formas, cores ou motivos de outras marcas.

## Princípios

1. **O carro é o protagonista.** Fotos grandes, sem moldura, sobre fundo escuro. A interface recua.
2. **Contenção.** Um destaque de cor (dourado), poucos pesos de fonte, nenhuma sombra decorativa.
3. **Respiro.** Seções separadas por espaço e troca de fundo, não por caixas e bordas.
4. **Calma.** Textos curtos, sem exclamações, sem urgência artificial ("últimas unidades", contadores).
5. **Contato a um toque.** No celular, sempre há um caminho visível para o WhatsApp.

## Cores

| Token | Valor | Uso |
|---|---|---|
| `--ink` | `#151715` | Fundo principal das bandas escuras (cabeçalho rolado, estoque, contato) |
| `--ink-2` | `#1d201c` | Superfície um nível acima: cards, campos sobre fundo escuro |
| `--ink-3` | `#262a24` | Hover de superfície, fios finos sobre fundo escuro |
| `--ink-deep` | `#0f110f` | Rodapé |
| `--paper` | `#f6f6f3` | Bandas claras (destaques, textos institucionais) |
| `--white` | `#ffffff` | Texto principal sobre escuro |
| `--fog` | `#a3a79d` | Texto secundário sobre escuro (contraste ≥ 6:1 em `--ink-2`) |
| `--muted` | `#6c706a` | Texto secundário sobre claro |
| `--line-dark` | `#2a2e28` | Fios divisórios sobre escuro |
| `--line` | `#e1e2dc` | Fios divisórios sobre claro |
| `--gold` | `#c9aa70` | **Único destaque.** Botão principal, legendas (eyebrows) sobre escuro, item ativo |
| `--gold-hover` | `#dbc18e` | Hover do botão principal |
| `--gold-dark` | `#8a6a32` | Legendas e links sobre fundo claro (contraste) |

Regras do dourado:
- Botões dourados: no máximo **um por tela visível** (o principal da seção), mais o botão flutuante de WhatsApp no celular.
- Links comuns, menu e "ver detalhes" usam branco/cinza, não dourado.
- Nunca dourado em blocos grandes de fundo nem em degradês.

## Tipografia

- **Títulos:** Manrope, peso 400–500. O luxo vem do tamanho e do espaço, nunca do negrito.
- **Texto e interface:** DM Sans 400/500; 700 só em botões.

| Papel | Tamanho | Peso | Entrelinha | Espaçamento |
|---|---|---|---|---|
| Título da abertura | `clamp(44px, 6.2vw, 92px)` | 400 | 1.02 | -0.02em |
| Título de seção | `clamp(32px, 3.4vw, 48px)` | 400 | 1.12 | -0.01em |
| Nome do carro (card) | 20px | 500 | 1.25 | -0.01em |
| Preço (card) | 26px Manrope | 500 | 1.1 | -0.01em |
| Preço (página do veículo) | 40px Manrope | 400 | 1.1 | -0.02em |
| Texto | 15px | 400 | 1.7 | 0 |
| Legenda (eyebrow) | 11px | 600 | 1.4 | 0.2em, MAIÚSCULAS |
| Rótulo de ficha técnica | 10px | 500 | 1.4 | 0.14em, MAIÚSCULAS |
| Botão | 12–13px | 700 | 1 | 0.08em, MAIÚSCULAS |

Números de preço e quilometragem usam `font-variant-numeric: tabular-nums`.

## Espaçamento e grade

- Base de 8px: 4, 8, 12, 16, 24, 32, 48, 64, 96, 120.
- Bandas: **112px** de respiro vertical no computador, **72px** no celular.
- Largura máxima do conteúdo: 1320px; margem lateral 5%.
- Grade do estoque: 3 colunas (≥ 1051px), 2 (481–1050px), 1 (≤ 480px); espaço de 24px.
- Ritmo de fundos na página inicial: abertura (foto) → busca + estoque (`--ink`) → destaques (`--paper`) → contato (`--ink`) → rodapé (`--ink-deep`).

## Formas, profundidade e movimento

- **Cantos:** 0px em fotos, cards e bandas; 2px em botões, campos e selos.
- **Sombra:** nenhuma em cards e seções. Profundidade = degrau de tom (`--ink` → `--ink-2` → `--ink-3`). Exceção: botão flutuante e aviso de cookies, que ficam sobre o conteúdo.
- **Fios:** 1px (`--line-dark` / `--line`) no lugar de bordas pesadas.
- **Movimento:** só cor, transparência e um leve zoom da foto dentro do card (≤ 1.04). Duração **0.3s**, `cubic-bezier(.2,.7,.2,1)`. Nada de card "pulando". Com `prefers-reduced-motion`, tudo desligado.

## Fotografia

- Abertura com a altura da tela (`100svh`, mín. 620px), foto de ponta a ponta, escurecimento de baixo para cima e da esquerda para a direita para o texto respirar.
- Use **fotos reais** da loja. Imagem simulada só com aviso, e deve ser substituída assim que possível.
- Cards: proporção 4:3, `object-fit: cover`, sem bordas. Fundo de estúdio escuro com o logo é o padrão da loja — mantenha consistente.
- Página do veículo: galeria sobre fundo escuro; a foto inteira sempre visível (`contain`).

## Componentes

**Cabeçalho** — 72px (64px no celular), transparente sobre a abertura, ganha fundo `--ink` com fio inferior ao rolar. Logo à esquerda, menu ao centro/direita em branco 80% (100% no hover), botão principal dourado compacto. Sem faixa utilitária separada.

**Botão principal** — dourado, texto `--ink`, 48px de altura, 0 28px de padding, 2px de canto, maiúsculas 12–13px/700/0.08em. Hover: `--gold-hover`.

**Botão secundário** — transparente, 1px branco 40% (sobre escuro) ou `--ink` (sobre claro), mesma geometria. Hover: fundo branco 8%.

**Filtros (chips)** — contorno `--line-dark`, texto `--fog`; ativo = fundo branco, texto `--ink`.

**Campos sobre escuro** — fundo `--ink-2`, fio `--line-dark`, texto branco, foco com contorno dourado de 2px.

**Card de veículo** — fundo `--ink-2`, foto 4:3 no topo sem margem, corpo com 24px de padding: legenda (tipo · ano) → nome → versão → ficha em 3 colunas (KM · Câmbio · Combustível) separada por fios → preço → "VER DETALHES →" em maiúsculas brancas. Hover: superfície `--ink-3` e zoom leve da foto.

**Legenda (eyebrow)** — sempre acima do título, dourada sobre escuro, `--gold-dark` sobre claro.

**Botão flutuante (celular)** — WhatsApp dourado em pílula, canto inferior direito, respeitando a área segura.

**Aviso de cookies** — compacto, "Recusar" e "Aceitar" com o mesmo peso visual.

## Voz

Frases curtas, confiantes e sem exagero. Exemplos do tom: "Seu próximo carro começa aqui." · "Escolha com calma. Veja cada detalhe." Evitar: "IMPERDÍVEL", "!!!", "corre que acaba".

## Não fazer

- Segundo destaque de cor, degradês em botões, sombras em cards.
- Títulos em negrito pesado ou com espaçamento negativo exagerado.
- Cards que sobem/escalam no hover.
- Mais de um botão dourado disputando a mesma tela.
- Copiar fontes, logotipos, formas ou cores de outras marcas.
