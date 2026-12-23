// GET /api/geo → { country, city, region, lat, lng }
// Netlify works out the visitor's rough location from their IP (context.geo): the country picks the currency for
// empty amounts, and the city stands in for "Use my location" when the device's location is off (D152).
// Nothing is stored or sent elsewhere. Functions run before redirect rules, so this path is answered here.
const text = (v) => (typeof v === 'string' && v.length <= 80 ? v : null);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : null);

export default async (_req, context) => {
  const g = context?.geo ?? {};
  const raw = g.country?.code;
  const country = typeof raw === 'string' && /^[A-Z]{2}$/.test(raw) ? raw : null;
  const body = { country, city: text(g.city), region: text(g.subdivision?.name), lat: num(g.latitude), lng: num(g.longitude) };
  return new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=3600' },
  });
};

export const config = { path: '/api/geo', method: ['GET'] };
