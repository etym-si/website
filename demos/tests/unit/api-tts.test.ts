import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveUpstreamTtsUrl, type PagesContext } from '../../shared/tts-handler.ts';
import { SILENT_FRAME } from '../../tools/audio/pack.ts';
import { REPO, TMP_DIR } from '../../tools/paths.ts';

const apiTtsModuleUrl = pathToFileURL(path.join(REPO, 'functions', 'api', 'tts.ts')).href;
const { onRequest } = (await import(apiTtsModuleUrl)) as {
  onRequest: (ctx: PagesContext) => Promise<Response>;
};

interface RecordedRequest {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
}

interface LoopbackTtsServer {
  baseUrl: string;
  requests: RecordedRequest[];
  close: () => Promise<void>;
}

const SAMPLE_MP3 = Buffer.concat([SILENT_FRAME, SILENT_FRAME, SILENT_FRAME, SILENT_FRAME]);

async function startLoopbackTtsServer(
  handler?: (req: IncomingMessage, res: ServerResponse, recorded: RecordedRequest) => void,
): Promise<LoopbackTtsServer> {
  const requests: RecordedRequest[] = [];
  const server = createServer((req, res) => {
    const rec: RecordedRequest = {
      method: req.method ?? 'GET',
      url: req.url ?? '/',
      headers: { ...req.headers },
    };
    requests.push(rec);
    if (handler) {
      handler(req, res, rec);
      return;
    }
    const u = new URL(rec.url, 'http://127.0.0.1');
    if (u.pathname !== '/v1/tts') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not Found' }));
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'audio/mpeg',
      'Content-Length': String(SAMPLE_MP3.byteLength),
    });
    res.end(SAMPLE_MP3);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

/** Real disk-backed CacheStorage adapter for testing Cloudflare `caches.default` persistence. */
class DiskEdgeCache {
  private readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
  }

  private entryPaths(key: RequestInfo | URL): { meta: string; body: string } {
    const url = typeof key === 'string' ? key : key instanceof URL ? key.toString() : key.url;
    const hash = createHash('sha256').update(url).digest('hex');
    return {
      meta: path.join(this.dir, `${hash}.json`),
      body: path.join(this.dir, `${hash}.bin`),
    };
  }

  async match(request: RequestInfo | URL): Promise<Response | undefined> {
    const { meta, body } = this.entryPaths(request);
    if (!existsSync(meta) || !existsSync(body)) return undefined;
    const parsed = JSON.parse(readFileSync(meta, 'utf8')) as { status: number; headers: [string, string][] };
    const bytes = readFileSync(body);
    return new Response(new Uint8Array(bytes), { status: parsed.status, headers: parsed.headers });
  }

  async put(request: RequestInfo | URL, response: Response): Promise<void> {
    const { meta, body } = this.entryPaths(request);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const headers: [string, string][] = [];
    response.headers.forEach((value, key) => headers.push([key, value]));
    writeFileSync(body, bytes);
    writeFileSync(meta, JSON.stringify({ status: response.status, headers }));
  }
}

async function withDiskEdgeCache<T>(fn: (cache: DiskEdgeCache) => Promise<T>): Promise<T> {
  mkdirSync(TMP_DIR, { recursive: true });
  const cacheDir = mkdtempSync(path.join(TMP_DIR, 'edge-cache-'));
  const diskCache = new DiskEdgeCache(cacheDir);
  const g = globalThis as unknown as { caches?: { default?: Cache } };
  const hadCaches = Object.prototype.hasOwnProperty.call(globalThis, 'caches');
  const prevCaches = g.caches;
  g.caches = { default: diskCache as unknown as Cache };
  try {
    return await fn(diskCache);
  } finally {
    if (hadCaches) {
      g.caches = prevCaches;
    } else {
      delete g.caches;
    }
    rmSync(cacheDir, { recursive: true, force: true });
  }
}

function makeContext(url: string, options?: { method?: string; env?: PagesContext['env'] }): {
  ctx: PagesContext;
  flush: () => Promise<void>;
} {
  const pending: Promise<unknown>[] = [];
  const ctx: PagesContext = {
    request: new Request(url, { method: options?.method ?? 'GET' }),
    env: options?.env,
    waitUntil: (p) => {
      pending.push(p);
    },
  };
  return {
    ctx,
    flush: async () => {
      await Promise.all(pending);
    },
  };
}

test('resolveUpstreamTtsUrl validates HTTPS, loopback HTTP, path normalization, and fails closed', () => {
  assert.equal(resolveUpstreamTtsUrl(undefined), null);
  assert.equal(resolveUpstreamTtsUrl(''), null);
  assert.equal(resolveUpstreamTtsUrl('   '), null);

  assert.equal(resolveUpstreamTtsUrl('https://tts.example.com'), 'https://tts.example.com/v1/tts');
  assert.equal(resolveUpstreamTtsUrl('https://tts.example.com/'), 'https://tts.example.com/v1/tts');
  assert.equal(resolveUpstreamTtsUrl('https://tts.example.com/v1/tts'), 'https://tts.example.com/v1/tts');
  assert.equal(resolveUpstreamTtsUrl('https://tts.example.com/v1/tts/'), 'https://tts.example.com/v1/tts');
  assert.equal(resolveUpstreamTtsUrl('https://tts.example.com/proxy/'), 'https://tts.example.com/proxy/v1/tts');

  assert.equal(resolveUpstreamTtsUrl('http://127.0.0.1:8787'), 'http://127.0.0.1:8787/v1/tts');
  assert.equal(resolveUpstreamTtsUrl('http://localhost:8787/'), 'http://localhost:8787/v1/tts');
  assert.equal(resolveUpstreamTtsUrl('http://[::1]:8787'), 'http://[::1]:8787/v1/tts');

  for (const invalid of [
    'http://tts.example.com',
    'http://127.0.0.1.example.com',
    'ftp://tts.example.com',
    'not-a-url',
    'https://user:pass@tts.example.com',
    'https://tts.example.com?voice=en-US-AvaNeural',
    'https://tts.example.com#section',
  ]) {
    assert.throws(() => resolveUpstreamTtsUrl(invalid), { message: /TTS_BASE_URL/ }, `expected rejection for ${invalid}`);
  }
});

test('onRequest delegates /api/tts to <TTS_BASE_URL>/v1/tts with Bearer auth and caches in caches.default', async () => {
  const apiKey = 'canary-tts-api-key-90210';
  const server = await startLoopbackTtsServer((req, res, rec) => {
    const u = new URL(rec.url, 'http://127.0.0.1');
    if (u.pathname !== '/v1/tts') {
      res.writeHead(404);
      res.end();
      return;
    }
    if (req.headers.authorization !== `Bearer ${apiKey}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'audio/mpeg',
      'Content-Length': String(SAMPLE_MP3.byteLength),
    });
    res.end(SAMPLE_MP3);
  });

  try {
    await withDiskEdgeCache(async () => {
      const reqUrl =
        'https://etym.si/api/tts?voice=en-US-AvaNeural&rate=-5%25&text=Look%20at%20the%20sun%3A%20%E6%97%A5!';
      const env = { TTS_BASE_URL: server.baseUrl, TTS_API_KEY: apiKey };

      // 1. First GET -> MISS -> delegates to real loopback server and writes disk cache
      const first = makeContext(reqUrl, { env });
      const res1 = await onRequest(first.ctx);
      await first.flush();

      assert.equal(res1.status, 200);
      assert.equal(res1.headers.get('Content-Type'), 'audio/mpeg');
      assert.equal(res1.headers.get('Content-Length'), String(SAMPLE_MP3.byteLength));
      assert.equal(res1.headers.get('Cache-Control'), 'public, max-age=31536000, immutable');
      assert.equal(res1.headers.get('X-Content-Type-Options'), 'nosniff');
      assert.equal(res1.headers.get('X-TTS-Cache'), 'MISS');
      assert.equal(res1.headers.get('X-TTS-Source'), 'upstream');
      const body1 = new Uint8Array(await res1.arrayBuffer());
      assert.deepEqual(Buffer.from(body1), SAMPLE_MP3);

      assert.equal(server.requests.length, 1);
      const upstreamReq = new URL(server.requests[0].url, server.baseUrl);
      assert.equal(server.requests[0].method, 'GET');
      assert.equal(upstreamReq.pathname, '/v1/tts');
      assert.equal(upstreamReq.searchParams.get('voice'), 'en-US-AvaNeural');
      assert.equal(upstreamReq.searchParams.get('rate'), '-5%');
      assert.equal(upstreamReq.searchParams.get('text'), 'Look at the sun!');
      assert.equal(upstreamReq.searchParams.get('format'), 'mp3');
      assert.equal(server.requests[0].headers.authorization, `Bearer ${apiKey}`);
      assert.equal(server.requests[0].headers.accept, 'audio/mpeg');

      // 2. Second GET -> HIT from caches.default (zero extra upstream HTTP requests)
      const second = makeContext(reqUrl, { env });
      const res2 = await onRequest(second.ctx);
      await second.flush();

      assert.equal(res2.status, 200);
      assert.equal(res2.headers.get('X-TTS-Cache'), 'HIT');
      assert.equal(res2.headers.get('Content-Type'), 'audio/mpeg');
      const body2 = new Uint8Array(await res2.arrayBuffer());
      assert.deepEqual(Buffer.from(body2), SAMPLE_MP3);
      assert.equal(server.requests.length, 1);

      // 3. HEAD against cached entry -> HIT with empty body & Content-Length preserved
      const headCached = makeContext(reqUrl, { method: 'HEAD', env });
      const res3 = await onRequest(headCached.ctx);
      assert.equal(res3.status, 200);
      assert.equal(res3.headers.get('X-TTS-Cache'), 'HIT');
      assert.equal(res3.headers.get('Content-Length'), String(SAMPLE_MP3.byteLength));
      assert.equal((await res3.arrayBuffer()).byteLength, 0);
      assert.equal(server.requests.length, 1);

      // 4. HEAD against uncached entry -> MISS, populates cache, empty body
      const uncachedUrl = 'https://etym.si/api/tts?voice=zh-CN-XiaoxiaoNeural&rate=-6%25&text=%E5%B1%B1';
      const headMiss = makeContext(uncachedUrl, { method: 'HEAD', env });
      const res4 = await onRequest(headMiss.ctx);
      await headMiss.flush();
      assert.equal(res4.status, 200);
      assert.equal(res4.headers.get('X-TTS-Cache'), 'MISS');
      assert.equal(res4.headers.get('Content-Length'), String(SAMPLE_MP3.byteLength));
      assert.equal((await res4.arrayBuffer()).byteLength, 0);
      assert.equal(server.requests.length, 2);

      // Subsequent GET for that entry hits cache populated by HEAD
      const getAfterHead = makeContext(uncachedUrl, { env });
      const res5 = await onRequest(getAfterHead.ctx);
      assert.equal(res5.status, 200);
      assert.equal(res5.headers.get('X-TTS-Cache'), 'HIT');
      assert.deepEqual(Buffer.from(await res5.arrayBuffer()), SAMPLE_MP3);
      assert.equal(server.requests.length, 2);
    });
  } finally {
    await server.close();
  }
});

test('onRequest omits Authorization when TTS_API_KEY is unset and respects base paths without duplicating /v1/tts', async () => {
  const server = await startLoopbackTtsServer((_req, res, rec) => {
    const u = new URL(rec.url, 'http://127.0.0.1');
    if (u.pathname === '/proxy/v1/tts' || u.pathname === '/v1/tts') {
      res.writeHead(200, {
        'Content-Type': 'audio/mpeg',
        'Content-Length': String(SAMPLE_MP3.byteLength),
      });
      res.end(SAMPLE_MP3);
      return;
    }
    res.writeHead(404);
    res.end();
  });

  try {
    const c1 = makeContext('https://etym.si/api/tts?voice=en-US-AvaNeural&rate=%2B0%25&text=Hello', {
      env: { TTS_BASE_URL: `${server.baseUrl}/proxy/` },
    });
    const r1 = await onRequest(c1.ctx);
    assert.equal(r1.status, 200);
    assert.equal(new URL(server.requests[0].url, server.baseUrl).pathname, '/proxy/v1/tts');
    assert.equal(server.requests[0].headers.authorization, undefined);

    const c2 = makeContext('https://etym.si/api/tts?voice=en-US-AvaNeural&rate=%2B0%25&text=World', {
      env: { TTS_BASE_URL: `${server.baseUrl}/v1/tts`, TTS_API_KEY: '   ' },
    });
    const r2 = await onRequest(c2.ctx);
    assert.equal(r2.status, 200);
    assert.equal(new URL(server.requests[1].url, server.baseUrl).pathname, '/v1/tts');
    assert.equal(server.requests[1].headers.authorization, undefined);
  } finally {
    await server.close();
  }
});

test('onRequest fails closed on invalid TTS_BASE_URL and upstream errors without leaking secrets or caching failures', async () => {
  const secretKey = 'canary-secret-never-leak-777';

  // 1. Invalid TTS_BASE_URL fails closed with 500 before touching cache or Edge-TTS
  await withDiskEdgeCache(async (cache) => {
    const reqUrl = 'https://etym.si/api/tts?voice=en-US-AvaNeural&rate=%2B0%25&text=Cached';
    const cacheKey = new Request(
      'https://tts-cache.etym.si/v1?voice=en-US-AvaNeural&rate=%2B0%25&text=Cached',
      { method: 'GET' },
    );
    await cache.put(cacheKey, new Response(SAMPLE_MP3, { status: 200, headers: { 'Content-Type': 'audio/mpeg' } }));

    const bad = makeContext(reqUrl, {
      env: { TTS_BASE_URL: 'http://tts.example.com', TTS_API_KEY: secretKey },
    });
    const badRes = await onRequest(bad.ctx);
    const badBody = await badRes.text();
    assert.equal(badRes.status, 500);
    assert.equal(badRes.headers.get('Cache-Control'), 'no-store');
    assert.equal(badBody.includes(secretKey), false);
    assert.equal(badBody.includes('tts.example.com'), false);

    // When TTS_BASE_URL is unset, fallback path serves cache HIT cleanly
    const unset = makeContext(reqUrl);
    const unsetRes = await onRequest(unset.ctx);
    assert.equal(unsetRes.status, 200);
    assert.equal(unsetRes.headers.get('X-TTS-Cache'), 'HIT');
    assert.deepEqual(Buffer.from(await unsetRes.arrayBuffer()), SAMPLE_MP3);
  });

  // 2. Method & param validation work cleanly with unset env
  const badMethod = makeContext('https://etym.si/api/tts?text=hi', { method: 'POST' });
  const badMethodRes = await onRequest(badMethod.ctx);
  assert.equal(badMethodRes.status, 405);
  assert.equal(badMethodRes.headers.get('Allow'), 'GET, HEAD');

  const badVoice = makeContext('https://etym.si/api/tts?voice=invalid&text=hi');
  const badVoiceRes = await onRequest(badVoice.ctx);
  assert.equal(badVoiceRes.status, 400);

  // 3. Upstream 401, 500, non-audio Content-Type, empty body, and 302 redirect all fail closed with 502
  const modes = ['401', '500', 'html', 'empty', 'redirect'] as const;
  let mode: (typeof modes)[number] = '401';

  const server = await startLoopbackTtsServer((_req, res) => {
    if (mode === '401') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: `bad key ${secretKey}` }));
    } else if (mode === '500') {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('internal failure');
    } else if (mode === 'html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<html>not audio</html>');
    } else if (mode === 'empty') {
      res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': '0' });
      res.end();
    } else {
      res.writeHead(302, { Location: 'http://127.0.0.1/elsewhere' });
      res.end();
    }
  });

  try {
    await withDiskEdgeCache(async () => {
      for (const m of modes) {
        mode = m;
        const reqUrl = `https://etym.si/api/tts?voice=en-US-AvaNeural&rate=%2B0%25&text=FailCase_${m}`;
        const c = makeContext(reqUrl, { env: { TTS_BASE_URL: server.baseUrl, TTS_API_KEY: secretKey } });
        const r = await onRequest(c.ctx);
        await c.flush();
        const text = await r.text();
        assert.equal(r.status, 502, `expected 502 for mode=${m}`);
        assert.equal(r.headers.get('Cache-Control'), 'no-store');
        assert.equal(text.includes(secretKey), false);
        assert.equal(text.includes(server.baseUrl), false);
      }

      // Verify none of the failed cases were cached by repeating a request
      const countBefore = server.requests.length;
      mode = '500';
      const retry = makeContext('https://etym.si/api/tts?voice=en-US-AvaNeural&rate=%2B0%25&text=FailCase_500', {
        env: { TTS_BASE_URL: server.baseUrl, TTS_API_KEY: secretKey },
      });
      const retryRes = await onRequest(retry.ctx);
      assert.equal(retryRes.status, 502);
      assert.equal(server.requests.length, countBefore + 1);
    });
  } finally {
    await server.close();
  }
});
