// Avaliações do Google (Places API New) com cache na CDN da Vercel.
// A chave fica só no servidor: variável de ambiente GOOGLE_PLACES_API_KEY.
// Sem a chave, a resposta traz apenas os links do perfil e o site mostra os botões.

const PLACE_ID = process.env.GOOGLE_PLACE_ID || 'ChIJY2hr3mQZvQARQZwTieJQPOc'; // C Car Automóveis — Santo Antônio de Pádua/RJ
const FIELDS = 'rating,userRatingCount,googleMapsUri,reviews';
const FRESH_SECONDS = 6 * 60 * 60;   // consulta o Google no máximo ~4x por dia por região
const STALE_SECONDS = 7 * 24 * 60 * 60;

const links = {
  profile: `https://www.google.com/maps/place/?q=place_id:${PLACE_ID}`,
  reviews: `https://search.google.com/local/reviews?placeid=${PLACE_ID}`,
  write: `https://search.google.com/local/writereview?placeid=${PLACE_ID}`
};

let memory = null; // cache da instância, além da CDN

function send(response, status, body, maxAge) {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', `public, max-age=300, s-maxage=${maxAge}, stale-while-revalidate=${STALE_SECONDS}`);
  response.end(JSON.stringify(body));
}

function pick(place) {
  return {
    configured: true,
    rating: typeof place.rating === 'number' ? place.rating : null,
    total: Number(place.userRatingCount) || 0,
    links: { ...links, profile: place.googleMapsUri || links.profile },
    reviews: (place.reviews || []).slice(0, 5).map(review => ({
      rating: Number(review.rating) || 0,
      text: review.text?.text || review.originalText?.text || '',
      when: review.relativePublishTimeDescription || '',
      publishTime: review.publishTime || '',
      author: review.authorAttribution?.displayName || 'Cliente Google',
      authorUri: review.authorAttribution?.uri || '',
      photo: review.authorAttribution?.photoUri || '',
      uri: review.googleMapsUri || ''
    }))
  };
}

module.exports = async function handler(request, response) {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) return send(response, 200, { configured: false, links }, 3600);

  if (memory && Date.now() - memory.at < FRESH_SECONDS * 1000) {
    return send(response, 200, memory.body, FRESH_SECONDS);
  }

  try {
    const placeResponse = await fetch(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(PLACE_ID)}?languageCode=pt-BR&regionCode=BR`,
      { headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': FIELDS } }
    );
    if (!placeResponse.ok) throw new Error(`Places API ${placeResponse.status}`);
    const body = pick(await placeResponse.json());
    memory = { at: Date.now(), body };
    return send(response, 200, body, FRESH_SECONDS);
  } catch (error) {
    console.error('reviews:', error.message);
    if (memory) return send(response, 200, memory.body, 600);
    return send(response, 200, { configured: true, error: true, links }, 600);
  }
};
