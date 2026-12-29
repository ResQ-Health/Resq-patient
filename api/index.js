// Vercel Serverless Function Handler for Resq-patient (runs duplicated Express backend, with safe fallback if DB/JWT env vars aren't configured yet)
import { createRequire } from 'module';

const require = createRequire(import.meta.url);

const hasDatabaseUri = Boolean(
  process.env.MONGODB_URI ||
  process.env.MONGODB_URI_PRODUCTION ||
  process.env.MONGODB_URI_DEVELOPMENT
);
const hasLocalBackendEnv = Boolean(hasDatabaseUri && process.env.JWT_SECRET);

let cachedApp = null;
function getLocalApp() {
  if (!cachedApp) {
    cachedApp = require('../server/src/index.js');
  }
  return cachedApp;
}

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
]);

async function readRawBody(req) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string' || Buffer.isBuffer(req.body)) return req.body;
    return JSON.stringify(req.body);
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return chunks.length ? Buffer.concat(chunks) : undefined;
}

async function proxyFallbackRequest(req, res) {
  const origin = (process.env.FALLBACK_API_ORIGIN || 'https://resq-client.vercel.app').replace(/\/+$/, '');
  const targetUrl = `${origin}${req.url.startsWith('/') ? req.url : `/${req.url}`}`;

  const headers = {};
  for (const [key, value] of Object.entries(req.headers || {})) {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP_HEADERS.has(lower) || value === undefined) continue;
    headers[key] = Array.isArray(value) ? value.join(', ') : String(value);
  }

  const method = (req.method || 'GET').toUpperCase();
  const body = method === 'GET' || method === 'HEAD' ? undefined : await readRawBody(req);

  const upstream = await fetch(targetUrl, { method, headers, body });
  res.statusCode = upstream.status;
  res.setHeader('x-resq-backend', 'fallback-proxy');
  upstream.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (lower === 'content-encoding' || lower === 'transfer-encoding' || lower === 'content-length') return;
    res.setHeader(key, value);
  });

  const buf = Buffer.from(await upstream.arrayBuffer());
  res.end(buf);
}

function handleGeoRequest(req, res) {
  const h = req.headers || {};
  const text = (v) => (typeof v === 'string' && v.length > 0 && v.length <= 80 ? decodeURIComponent(v) : null);
  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
  };
  const rawCountry = typeof h['x-vercel-ip-country'] === 'string' ? h['x-vercel-ip-country'].toUpperCase() : null;
  const country = rawCountry && /^[A-Z]{2}$/.test(rawCountry) ? rawCountry : null;
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.end(JSON.stringify({
    country,
    city: text(h['x-vercel-ip-city']),
    region: text(h['x-vercel-ip-country-region']),
    lat: num(h['x-vercel-ip-latitude']),
    lng: num(h['x-vercel-ip-longitude']),
  }));
}

export default async function handler(req, res) {
  if ((req.method || 'GET').toUpperCase() === 'GET' && String(req.url || '').split('?')[0] === '/api/geo') {
    return handleGeoRequest(req, res);
  }

  if (hasLocalBackendEnv) {
    res.setHeader('x-resq-backend', 'resq-patient-server');
    const app = getLocalApp();
    return app(req, res);
  }

  if (process.env.FALLBACK_API_ORIGIN === 'off') {
    res.statusCode = 500;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({
      success: false,
      message: 'Backend environment variables (MONGODB_URI, JWT_SECRET) are not configured on this deployment.',
    }));
    return;
  }

  console.warn('[Resq-patient /api] MONGODB_URI or JWT_SECRET missing; proxying request to fallback origin until configured.');
  try {
    await proxyFallbackRequest(req, res);
  } catch (err) {
    console.error('[Resq-patient /api] Fallback proxy error:', err);
    res.statusCode = 502;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ success: false, message: 'Unable to reach backend service.' }));
  }
}
