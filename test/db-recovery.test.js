import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createDb } from '../server/db.js';
import { createApp } from '../server/app.js';

function startServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        base: `http://127.0.0.1:${port}`,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

test('lazy db factory recovers cleanly after a transient cold-start connection error', async () => {
  let attempts = 0;
  let realDb;
  const app = createApp(() => {
    attempts += 1;
    if (attempts === 1) return Promise.reject(new Error('transient Neon socket failure'));
    realDb = createDb();
    return realDb;
  }, { devLogin: false });

  const { base, close } = await startServer(app);
  try {
    const first = await fetch(`${base}/api/auth/config`);
    assert.equal(first.status, 500);
    assert.equal(attempts, 1);

    const second = await fetch(`${base}/api/auth/config`);
    assert.equal(second.status, 200);
    assert.equal(attempts, 2);

    const third = await fetch(`${base}/api/auth/config`);
    assert.equal(third.status, 200);
    assert.equal(attempts, 2);
  } finally {
    await close();
    if (realDb) await (await realDb).close();
  }
});
