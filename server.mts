import { rollingLimit } from './lib/limits.mts';
import { suggest } from './lib/discovery.mts';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRouter, githubAccess } from './lib/router.mts';
import { parseInput, investigate } from './lib/investigate.mts';
const demoHost = process.env.OPENENDS_DEMO_HOST?.trim();
if (
  demoHost &&
  (!/^[a-z0-9.-]+(:[0-9]+)?$/i.test(demoHost) ||
    process.env.PRODUCK_API_KEY ||
    process.env.OPENENDS_GITHUB_TOKEN)
)
  throw Error('Demo requires a hostname without a scheme and no provider credentials.');
const investigateLimit = rollingLimit(6, 60000),
  searchLimit = rollingLimit(20, 60000);
const key = process.env.PRODUCK_API_KEY?.trim() || '';
const githubToken = process.env.OPENENDS_GITHUB_TOKEN?.trim() || '';
const github = githubAccess(githubToken);
const port = Number(process.env.PORT || 4317);
const files: Record<string, string> = {
  '/': 'text/html',
  '/style.css': 'text/css',
  '/threads.js': 'text/javascript',
  '/app.js': 'text/javascript',
  '/examples.json': 'application/json',
  '/sw.js': 'text/javascript',
  '/manifest.webmanifest': 'application/manifest+json',
  '/icon-192.png': 'image/png',
  '/icon-512.png': 'image/png',
};
let busy = false;
createServer(async (req, res) => {
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'",
  );
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const path = req.url || '/';
  const fail = (code: number, message: string) => {
    res.writeHead(code, { 'Content-Type': 'text/plain' });
    res.end(message);
  };
  if (
    !(demoHost ? [demoHost] : ['127.0.0.1:' + port, 'localhost:' + port]).includes(
      req.headers.host ?? '',
    )
  )
    return fail(403, 'Invalid host');
  if (req.method === 'GET' && Object.hasOwn(files, path)) {
    try {
      const data = await readFile(
        new URL(
          path === '/examples.json'
            ? './submission/evidence.json'
            : './public' + (path === '/' ? '/index.html' : path),
          import.meta.url,
        ),
      );
      res.writeHead(200, {
        'Content-Type': files[path] + (files[path] === 'image/png' ? '' : '; charset=utf-8'),
      });
      res.end(data);
    } catch {
      fail(404, 'Unavailable');
    }
    return;
  }
  if (path === '/api/status') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ configured: !!key, demo: !!demoHost }));
    return;
  }
  if (demoHost) return fail(403, 'Recorded examples only');
  if (!['/api/investigate', '/api/suggest'].includes(path) || req.method !== 'POST')
    return fail(404, 'Missing endpoint');
  if (
    req.headers.origin !== 'http://' + req.headers.host ||
    req.headers['content-type'] !== 'application/json'
  )
    return fail(403, 'Local requests only');
  const retry = (path === '/api/suggest' ? searchLimit : investigateLimit)();
  if (retry) {
    res.setHeader('Retry-After', String(retry));
    return fail(429, 'Request limit reached. Retry in ' + retry + ' seconds.');
  }
  let input;
  try {
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 4096) return fail(413, 'Input too long');
    }
    const raw = JSON.parse(body);
    input = parseInput(path === '/api/suggest' ? { ...raw, repo: 'lookup/only' } : raw);
  } catch (e) {
    return fail(
      400,
      e instanceof Error && /^(Enter|Use)/.test(e.message)
        ? e.message
        : 'Check the paper and repository.',
    );
  }
  if (path === '/api/suggest') {
    try {
      const suggestions = await suggest(input.doi, input.fallback, github);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(suggestions));
    } catch {
      fail(503, 'Repository search unavailable. Enter the repository manually.');
    }
    return;
  }
  if (!key && !input.fallback)
    return fail(400, 'Enable public API access or start with a Produck key.');
  if (busy) return fail(429, 'An investigation is already running.');
  busy = true;
  const controller = new AbortController();
  res.on('close', () => controller.abort());
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(100000)]);
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
  const send = (event: unknown) => {
    const text = JSON.stringify(event);
    if (!res.destroyed)
      res.write(
        [key, githubToken].filter(Boolean).reduce((s, k) => s.replaceAll(k, '[redacted]'), text) +
          '\n',
      );
  };
  try {
    const router = createRouter(
      key,
      input.fallback,
      (activity) => send({ activity }),
      signal,
      !!input.target,
      github,
    );
    send({ result: await investigate(input, router, (partial) => send({ partial })) });
  } catch {
    send({ error: 'Investigation interrupted. Review the activity log and try again.' });
  } finally {
    busy = false;
    res.end();
  }
}).listen(port, demoHost ? '0.0.0.0' : '127.0.0.1', () =>
  console.log(
    demoHost ? 'OpenEnds recorded demo' : 'OpenEnds http://127.0.0.1:' + port,
    key ? '· Produck configured' : '· public access only',
  ),
);
