// Shared /api/tts HTTP handler for Cloudflare Pages Functions (and Node.js 24 tests).
// Delegates to an optional configured upstream TTS service (<TTS_BASE_URL>/v1/tts with optional Bearer auth)
// or falls back to stateless Edge-TTS synthesis when TTS_BASE_URL is unset, with Cloudflare Edge Cache (caches.default).
import { synthesizeEdgeTts, validateTtsParams } from './edge-tts-live.ts';

export interface TtsEnv {
  TTS_BASE_URL?: string;
  TTS_API_KEY?: string;
}

export interface PagesContext {
  request: Request;
  env?: TtsEnv;
  waitUntil: (promise: Promise<unknown>) => void;
}

const RESPONSE_HEADERS: Record<string, string> = {
  'Content-Type': 'audio/mpeg',
  'Cache-Control': 'public, max-age=31536000, immutable',
  'X-Content-Type-Options': 'nosniff',
};

const JSON_ERROR_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

const UPSTREAM_TIMEOUT_MS = 15_000;
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

function jsonError(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), { status, headers: JSON_ERROR_HEADERS });
}

/**
 * Validate and normalize `env.TTS_BASE_URL` into a `<base>/v1/tts` endpoint URL.
 * Returns `null` when unset/blank (signaling fallback to direct Edge-TTS synthesis).
 * Throws when configured with an invalid URL, embedded credentials, query/fragment,
 * or non-HTTPS scheme for a non-loopback host (fail closed).
 */
export function resolveUpstreamTtsUrl(rawBaseUrl?: string): string | null {
  const trimmed = (rawBaseUrl ?? '').trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid TTS_BASE_URL configuration');
  }

  if (parsed.username || parsed.password) {
    throw new Error('TTS_BASE_URL must not contain embedded credentials');
  }
  if (parsed.search || parsed.hash) {
    throw new Error('TTS_BASE_URL must not contain query parameters or fragments');
  }

  const host = parsed.hostname.toLowerCase();
  if (!host) {
    throw new Error('Invalid TTS_BASE_URL configuration');
  }

  if (parsed.protocol === 'http:') {
    if (!LOOPBACK_HOSTS.has(host)) {
      throw new Error('TTS_BASE_URL must use https:// (http:// is allowed only for loopback hosts)');
    }
  } else if (parsed.protocol !== 'https:') {
    throw new Error('TTS_BASE_URL must use https:// (http:// is allowed only for loopback hosts)');
  }

  const basePath = parsed.pathname.replace(/\/+$/, '');
  parsed.pathname = basePath.toLowerCase().endsWith('/v1/tts') ? basePath : `${basePath}/v1/tts`;
  return parsed.toString();
}

async function synthesizeUpstreamTts(
  endpointUrl: string,
  params: { voice: string; rate: string; text: string },
  apiKey?: string,
): Promise<Uint8Array> {
  const target = new URL(endpointUrl);
  target.searchParams.set('voice', params.voice);
  target.searchParams.set('rate', params.rate);
  target.searchParams.set('text', params.text);
  target.searchParams.set('format', 'mp3');

  const headers = new Headers({ Accept: 'audio/mpeg' });
  const token = (apiKey ?? '').trim();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(target.toString(), {
    method: 'GET',
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`Upstream TTS HTTP ${res.status}`);
  }

  const contentType = (res.headers.get('Content-Type') ?? '').split(';', 1)[0].trim().toLowerCase();
  if (contentType && !contentType.startsWith('audio/') && contentType !== 'application/octet-stream') {
    throw new Error(`Unexpected upstream TTS Content-Type: ${contentType}`);
  }

  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength === 0) {
    throw new Error('Upstream TTS returned empty audio');
  }

  const declaredLength = res.headers.get('Content-Length')?.trim();
  const hasContentEncoding = Boolean(res.headers.get('Content-Encoding'));
  if (!hasContentEncoding && declaredLength && /^\d+$/.test(declaredLength)) {
    const expected = Number.parseInt(declaredLength, 10);
    if (expected > 0 && bytes.byteLength !== expected) {
      throw new Error(`Upstream TTS audio truncated (${bytes.byteLength}/${expected} bytes)`);
    }
  }

  return bytes;
}

export async function handleTtsRequest(ctx: PagesContext): Promise<Response> {
  const { request } = ctx;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', {
      status: 405,
      headers: { Allow: 'GET, HEAD', 'X-Content-Type-Options': 'nosniff' },
    });
  }

  const url = new URL(request.url);
  const check = validateTtsParams(url.searchParams);
  if (!check.ok) {
    return jsonError(check.status, check.error);
  }

  let upstreamUrl: string | null;
  try {
    upstreamUrl = resolveUpstreamTtsUrl(ctx.env?.TTS_BASE_URL);
  } catch {
    return jsonError(500, 'Invalid TTS_BASE_URL configuration');
  }

  const cacheStorage = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
  const cacheKey = new Request(
    `https://tts-cache.etym.si/v1?voice=${encodeURIComponent(check.voice)}&rate=${encodeURIComponent(check.rate)}&text=${encodeURIComponent(check.text)}`,
    { method: 'GET' },
  );

  if (cacheStorage) {
    const hit = await cacheStorage.match(cacheKey);
    if (hit) {
      const h = new Headers(hit.headers);
      h.set('X-TTS-Cache', 'HIT');
      return new Response(request.method === 'HEAD' ? null : hit.body, { status: 200, headers: h });
    }
  }

  try {
    const mp3 = upstreamUrl
      ? await synthesizeUpstreamTts(
          upstreamUrl,
          { voice: check.voice, rate: check.rate, text: check.text },
          ctx.env?.TTS_API_KEY,
        )
      : await synthesizeEdgeTts({ voice: check.voice, rate: check.rate, text: check.text });

    const headers: Record<string, string> = {
      ...RESPONSE_HEADERS,
      'Content-Length': String(mp3.byteLength),
      'X-TTS-Cache': 'MISS',
      'X-TTS-Source': upstreamUrl ? 'upstream' : 'edge-tts',
    };
    const copy = new Uint8Array(mp3.byteLength);
    copy.set(mp3);
    const res = new Response(copy, { status: 200, headers });
    if (cacheStorage) {
      ctx.waitUntil(cacheStorage.put(cacheKey, res.clone()));
    }
    return request.method === 'HEAD' ? new Response(null, { status: 200, headers }) : res;
  } catch {
    return jsonError(502, 'Upstream TTS synthesis failed');
  }
}
