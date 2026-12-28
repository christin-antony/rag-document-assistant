/* eslint-disable no-console */
/**
 * Full-stack end-to-end smoke test against the running Docker Compose stack.
 * Usage (from repo root or backend/): node backend/test/e2e-smoke.js
 */
const assert = require('assert');
const { execFileSync } = require('child_process');
const path = require('path');
const { io } = require('socket.io-client');

const API_BASE = process.env.E2E_API_URL || 'http://localhost:3001/api';
const WS_URL = process.env.E2E_WS_URL || 'http://localhost:3001';
const FRONTEND_URL = process.env.E2E_FRONTEND_URL || 'http://localhost:3000';
const REPO_ROOT = path.resolve(__dirname, '..', '..');

async function jsonReq(method, urlPath, body, token) {
  const res = await fetch(`${API_BASE}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

(async () => {
  const emailA = `e2e-a-${Date.now()}@example.com`;
  const emailB = `e2e-b-${Date.now()}@example.com`;
  const password = 'StrongE2EPassword1!';

  try {
    // 1) Health & frontend proxy
    const health = await jsonReq('GET', '/health');
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.data.status, 'ok');
    assert.strictEqual(health.data.services.pgvector.status, 'up');
    assert.strictEqual(health.data.services.redis.status, 'up');

    const spaRes = await fetch(`${FRONTEND_URL}/login`);
    assert.strictEqual(spaRes.status, 200);
    console.log('✓ Health check, pgvector, Redis, and frontend SPA proxy');

    // 2) Auth, RBAC, refresh rotation & reuse detection
    const meUnauth = await jsonReq('GET', '/auth/me');
    assert.strictEqual(meUnauth.status, 401);

    const regA = await jsonReq('POST', '/auth/register', { name: 'E2E A', email: emailA, password });
    const regB = await jsonReq('POST', '/auth/register', { name: 'E2E B', email: emailB, password });
    assert.strictEqual(regA.status, 201);
    assert.strictEqual(regB.status, 201);
    assert.strictEqual(regA.data.user.password, undefined);

    const dup = await jsonReq('POST', '/auth/register', { name: 'Dup', email: emailA, password });
    assert.strictEqual(dup.status, 409);

    const rbacCheck = await jsonReq('GET', '/users', undefined, regA.data.accessToken);
    assert.strictEqual(rbacCheck.status, 403);

    const rotated = await jsonReq('POST', '/auth/refresh', { refreshToken: regA.data.refreshToken });
    assert.strictEqual(rotated.status, 200);
    assert.notStrictEqual(rotated.data.refreshToken, regA.data.refreshToken);

    const replay = await jsonReq('POST', '/auth/refresh', { refreshToken: regA.data.refreshToken });
    assert.strictEqual(replay.status, 401);
    console.log('✓ Auth lifecycle, RBAC 403, refresh rotation & replay revocation');

    // 3) Re-login cleanly after replay revocation
    const loginA = await jsonReq('POST', '/auth/login', { email: emailA, password });
    const tokenA = loginA.data.accessToken;
    const tokenB = regB.data.accessToken;

    // 4) Retrieval auth check
    const searchUnauth = await jsonReq('POST', '/retrieval/search', { query: 'test' });
    assert.strictEqual(searchUnauth.status, 401);

    // 5) Conversations isolation
    const convA = await jsonReq('POST', '/conversations', { title: 'E2E Private Chat' }, tokenA);
    assert.strictEqual(convA.status, 201);
    const convId = convA.data.id;
    const crossRead = await jsonReq('GET', `/conversations/${convId}`, undefined, tokenB);
    assert.strictEqual(crossRead.status, 404);
    console.log('✓ Conversations API & cross-user isolation');

    // 6) Socket.IO auth, room isolation & Redis Pub/Sub document event delivery
    const unauthDisconnected = await new Promise((resolve) => {
      const s = io(WS_URL, { transports: ['websocket'], reconnection: false });
      s.on('disconnect', () => resolve(true));
      setTimeout(() => { s.disconnect(); resolve(false); }, 3000);
    });
    assert.strictEqual(unauthDisconnected, true);

    const sA = io(WS_URL, { auth: { token: tokenA }, transports: ['websocket'], reconnection: false });
    const sB = io(WS_URL, { auth: { token: tokenB }, transports: ['websocket'], reconnection: false });
    await Promise.all([
      new Promise((r) => sA.on('connect', r)),
      new Promise((r) => sB.on('connect', r)),
    ]);

    const joinA = await new Promise((r) => sA.emit('conversation:join', { conversationId: convId }, r));
    const joinB = await new Promise((r) => sB.emit('conversation:join', { conversationId: convId }, r));
    assert.strictEqual(joinA.ok, true);
    assert.strictEqual(joinB.ok, false);

    let gotA = false;
    let gotB = false;
    const smokeDocId = `e2e-doc-${Date.now()}`;
    sA.on('document:progress', (e) => { if (e.documentId === smokeDocId) gotA = true; });
    sB.on('document:progress', (e) => { if (e.documentId === smokeDocId) gotB = true; });

    const evt = JSON.stringify({
      event: 'document:progress',
      userId: regA.data.user.id,
      documentId: smokeDocId,
      status: 'PROCESSING',
      progress: 50,
      timestamp: new Date().toISOString(),
    });
    execFileSync(
      'docker',
      ['compose', 'exec', '-T', 'redis', 'redis-cli', 'PUBLISH', 'rag:document-events', evt],
      { cwd: REPO_ROOT, stdio: 'ignore' },
    );
    await new Promise((r) => setTimeout(r, 800));
    assert.strictEqual(gotA, true);
    assert.strictEqual(gotB, false);

    sA.disconnect();
    sB.disconnect();
    console.log('✓ Socket.IO JWT auth, room isolation & Redis->WS user scoping');

    console.log('\nALL E2E SMOKE CHECKS PASSED');
  } finally {
    execFileSync(
      'docker',
      [
        'compose',
        'exec',
        '-T',
        'postgres',
        'psql',
        '-U',
        'rag_user',
        '-d',
        'rag_assistant',
        '-c',
        `DELETE FROM users WHERE email IN ('${emailA}', '${emailB}');`,
      ],
      { cwd: REPO_ROOT, stdio: 'ignore' },
    );
  }
})().catch((err) => {
  console.error('E2E SMOKE FAILED:', err);
  process.exit(1);
});
