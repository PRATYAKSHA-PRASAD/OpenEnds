import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';

async function withServer(demo: boolean, run: (url: string) => Promise<void>) {
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const address = socket.address();
  if (!address || typeof address === 'string') throw Error('No port available');
  const { port } = address;
  socket.close();
  await once(socket, 'close');
  const host = '127.0.0.1:' + port;
  const server = spawn(process.execPath, ['server.mts'], {
    env: {
      ...process.env,
      PORT: String(port),
      PRODUCK_API_KEY: '',
      OPENENDS_GITHUB_TOKEN: '',
      OPENENDS_DEMO_HOST: demo ? host : '',
    },
  });
  try {
    await once(server.stdout, 'data', { signal: AbortSignal.timeout(8000) });
    await run('http://' + host);
  } finally {
    server.kill();
  }
}
test('recorded demo serves evidence and blocks outbound API operations', () =>
  withServer(true, async (url) => {
    assert.equal((await fetch(url + '/api/status').then((r) => r.json())).demo, true);
    assert.equal((await fetch(url + '/examples.json')).status, 200);
    for (const route of ['investigate', 'suggest'])
      assert.equal((await fetch(url + '/api/' + route, { method: 'POST' })).status, 403);
  }));
test('local checks reject cross-origin requests and throttle suggestions', () =>
  withServer(false, async (url) => {
    const request = (origin: string) =>
      fetch(url + '/api/suggest', {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify({ doi: 'https://arxiv.org/abs/1810.04805' }),
      });
    assert.equal((await request('https://example.com')).status, 403);
    for (let i = 0; i < 20; i++) assert.equal((await request(url)).status, 200);
    const limited = await request(url);
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get('Retry-After')) > 0);
    assert.equal((await fetch(url + '/')).status, 200);
  }));
