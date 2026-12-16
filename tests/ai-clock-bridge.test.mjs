import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createEngine, traverse } = require('../plugins/ai-clock-bridge/core.cjs');
const { createBackend, atomicWrite } = require('../plugins/ai-clock-bridge/backend.cjs');
const TS = 1800000000000;
const iso = value => new Date(value).toISOString();
const context = { hubMode: 'local', source: 'local', deviceId: 'local' };
function envelope(rows, revision = 1, at = TS) {
  return { availability: 'available', snapshotRevision: revision, asOf: iso(at), collectedAt: iso(at),
    freshness: { state: 'fresh' }, aggregateCoverage: { kind: 'authorizedCollection', totalRows: rows.length },
    rows, pageInfo: { hasMore: false, nextCursor: null } };
}
const usage = (n = 0, d = 0, at = TS, key = 'day') => envelope([{ id: 'usage', window: { key },
  capabilities: { throughput: true }, timedTokens: n * 2, timedOutputTokens: n, timedDurationMs: d }], 1, at);
const sessions = (rows, at = TS) => envelope(rows, 7, at);
const activity = (id = 'session', state = 'running', at = TS, client = 'codex') =>
  ({ id, client, liveActivity: { state, observedAt: iso(at) } });

test('reports a request-duration-weighted estimate and does not renew it on duplicate snapshots', () => {
  let now = TS; const engine = createEngine({ now: () => now });
  engine.accept(context, usage(), sessions([activity()]));
  now += 1000; engine.accept(context, usage(140, 3000, now), sessions([activity(undefined, undefined, now)], now));
  assert.equal(engine.read().tps, 140 / 3);
  const sampled = engine.read().sampled_at_ms;
  now += 4000; engine.accept(context, usage(140, 3000, now), sessions([activity(undefined, undefined, now)], now));
  assert.equal(engine.read().sampled_at_ms, sampled);
  now += 4001; assert.equal(engine.read().tps, null);
});

test('zero is shown only after complete coverage confirms idle', () => {
  let now = TS; const engine = createEngine({ now: () => now });
  engine.accept(context, usage(), sessions([]));
  now += 9000; engine.accept(context, usage(0, 0, now), sessions([], now));
  const result = engine.read();
  assert.equal(result.active_sessions, 0);
  assert.equal(result.state, 'idle');
  assert.equal(result.tps, 0);
});

test('unsupported clients and stale activity leases lower coverage instead of inventing idle', () => {
  let now = TS; const engine = createEngine({ now: () => now });
  engine.accept(context, usage(), sessions([activity('hermes', 'running', TS, 'hermes')]));
  assert.equal(engine.read().active_sessions, null);
  assert.equal(engine.read().coverage, 'partial');
  now += 30001;
  assert.equal(engine.read().active_sessions, null);
});

test('waiting and ended sessions do not count as active generation', () => {
  let now = TS; const engine = createEngine({ now: () => now });
  const rows = [
    { ...activity('waiting'), waitingForInput: true },
    { ...activity('ended'), turnEnded: true }
  ];
  engine.accept(context, usage(), sessions(rows));
  assert.equal(engine.read().active_sessions, 0);
  assert.equal(engine.read().coverage, 'complete');
});

test('traversal accepts immutable pagination and rejects duplicate rows', async () => {
  const pages = [
    { ...envelope([activity('a')]), aggregateCoverage: { kind: 'authorizedCollection', totalRows: 2 }, pageInfo: { hasMore: true, nextCursor: 'next' } },
    { ...envelope([activity('b')]), aggregateCoverage: { kind: 'authorizedCollection', totalRows: 2 } }
  ];
  let index = 0;
  assert.equal((await traverse(async () => pages[index++], 'sessions')).rows.length, 2);
  index = 0; pages[1].rows = [activity('a')];
  await assert.rejects(() => traverse(async () => pages[index++], 'sessions'), /duplicate_row/);
});

test('backend writes only the allowlisted summary and stops after disposal', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-clock-bridge-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  let now = TS, timer = null, output = 0;
  const host = { async call(method, args) {
    if (method === 'app.context') return context;
    if (method === 'data.query') {
      return args.resource === 'usage' ? usage(output, output ? 1000 : 0, now) :
        sessions([activity(undefined, undefined, now)], now);
    }
    throw new Error('unexpected_method');
  } };
  const backend = createBackend({ dataDirectory: root, host }, {
    now: () => now,
    setTimer(callback) { timer = callback; return 1; },
    clearTimer() {}
  });
  await backend.start();
  now += 1000; output = 40;
  await timer();
  const before = await fs.readFile(backend.file, 'utf8');
  const state = JSON.parse(before);
  assert.equal(state.tps, 40);
  assert.equal(state.active_sessions, 1);
  assert.ok(Buffer.byteLength(before) <= 2048);
  assert.deepEqual(Object.keys(state).sort(), ['active_definition','active_observed_at_ms','active_reason','active_sessions','active_valid_until_ms','coverage','heartbeat_valid_until_ms','published_at_ms','rate_kind','rate_valid_until_ms','reason','sampled_at_ms','schema','scope','seq','source_observed_at_ms','state','tps','writer_epoch']);
  await backend.dispose();
  now += 1000; await fs.writeFile(backend.file, '{"sentinel":true}');
  if (timer) await timer();
  assert.equal(await fs.readFile(backend.file, 'utf8'), '{"sentinel":true}');
});

test('host errors and private messages never enter the status file', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-clock-bridge-error-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const backend = createBackend({ dataDirectory: root, host: { async call(method) {
    if (method === 'app.context') return context;
    throw new Error('private_information');
  } } }, { now: () => TS, setTimer: () => 1, clearTimer: () => {} });
  await backend.start();
  const text = await fs.readFile(backend.file, 'utf8');
  assert.equal(JSON.parse(text).reason, 'query_failed');
  assert.equal(text.includes('private_information'), false);
  await backend.dispose();
});

test('atomic writes remain readable and reject oversized state', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-clock-bridge-atomic-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const file = path.join(root, 'state.json');
  await atomicWrite(file, { seq: 1 });
  for (let seq = 2; seq < 20; seq += 1) {
    await atomicWrite(file, { seq });
    assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).seq, seq);
  }
  await assert.rejects(() => atomicWrite(file, { value: 'x'.repeat(2048) }), /too_large/);
  assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).seq, 19);
});
