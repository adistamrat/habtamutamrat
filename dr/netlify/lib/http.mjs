import { env } from './config.mjs';

const BASE = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };

export const json = (status, body, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...BASE, ...extra } });
export const redirect = (location) => new Response(null, { status: 303, headers: { Location: location, ...BASE } });

/** Browsers send an Origin header on form posts; it must be this same site. */
export function sameOrigin(req) {
  const o = req.headers.get('origin');
  if (!o) return true;
  try { return new URL(o).host === new URL(req.url).host; } catch { return false; }
}

/** True when a plain HTML form (no JavaScript) posted this: we then answer with a redirect, not JSON. */
export const wantsHtml = (req) =>
  (req.headers.get('accept') || '').includes('text/html') && !(req.headers.get('content-type') || '').includes('json');

export function clientIp(req, context) {
  return context?.ip || req.headers.get('x-nf-client-connection-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
}

/** Reads a JSON or form-encoded body safely. Returns { body } or { status, error }. */
export async function readBody(req, maxBytes) {
  const type = req.headers.get('content-type') || '';
  const text = await req.text();
  if (new TextEncoder().encode(text).length > maxBytes) return { status: 413, error: 'too_large' };
  try {
    if (type.includes('application/json')) {
      const b = JSON.parse(text);
      if (!b || typeof b !== 'object' || Array.isArray(b)) return { status: 400, error: 'bad_json' };
      return { body: b };
    }
    if (type.includes('application/x-www-form-urlencoded')) return { body: Object.fromEntries(new URLSearchParams(text)) };
  } catch { return { status: 400, error: 'bad_json' }; }
  return { status: 415, error: 'unsupported_type' };
}

export const siteUrl = () => env('SITE_URL', 'https://dr-habtam.netlify.app').replace(/\/$/, '');
