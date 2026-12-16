'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { traverse, createEngine, HEARTBEAT_MS } = require('./core.cjs');

async function atomicWrite(file, value) {
  const bytes = JSON.stringify(value);
  if (Buffer.byteLength(bytes) > 2048) throw new Error('state_too_large');
  await fs.mkdir(path.dirname(file), {recursive: true});
  const temp = file + '.' + crypto.randomUUID() + '.tmp';
  try {
    await fs.writeFile(temp, bytes, {encoding: 'utf8', mode: 0o600, flag: 'wx'});
    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, {force: true}).catch(() => {});
  }
}

// Never persist a host error message, context, path, session ID or title.
function createBackend({dataDirectory, host, publish = () => {}},
                       {now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout} = {}) {
  const engine = createEngine({now}), epoch = crypto.randomUUID();
  const file = path.join(dataDirectory, 'ai-status.json');
  const call = host.call.bind(host);
  let timer, stopped = false, seq = 0, inflight = Promise.resolve();
  async function tick() {
    let failure = null;
    try {
      const context = await call('app.context');
      if (context?.hubMode !== 'local' || (context.mode && context.mode !== 'local')) {
        throw new Error('nonlocal_source');
      }
      // Independent cached projections. Bracket the session traversal to detect changes.
      for (let attempt = 0; attempt < 3; attempt++) {
        const u = await traverse(call, 'usage');
        const s = await traverse(call, 'sessions');
        const after = await traverse(call, 'usage');
        if (u.asOf !== after.asOf || u.snapshotRevision !== after.snapshotRevision ||
            JSON.stringify(u.rows) !== JSON.stringify(after.rows)) {
          if (attempt === 2) throw new Error('mixed_snapshot');
          continue;
        }
        if (JSON.stringify(context) !== JSON.stringify(await call('app.context'))) {
          throw new Error('source_changed');
        }
        if (stopped) return;
        engine.accept(context, u, s);
        break;
      }
    } catch (error) {
      engine.reset();
      failure = ['nonlocal_source', 'mixed_snapshot', 'source_changed', 'clock_rollback',
        'stale_source', 'incomplete_sessions', 'incomplete_usage', 'page_budget',
        'invalid_cursor', 'incomplete_total', 'duplicate_row', 'missing_page_info']
        .includes(error?.message) ? error.message : 'query_failed';
    }
    if (stopped) return;
    const reading = engine.read(), t = now();
    const value = {schema: 1, writer_epoch: epoch, seq: ++seq, published_at_ms: t,
      heartbeat_valid_until_ms: t + HEARTBEAT_MS, scope: 'local',
      rate_kind: 'matched_request_delta', active_definition: 'explicit_running_lease',
      ...reading, ...(failure ? {reason: failure} : {})};
    await atomicWrite(file, value);

  }
  function schedule() {
    if (!stopped) timer = setTimer(() => {
      inflight = tick().catch(() => {}).finally(schedule);
      return inflight;
    }, 1000);
  }
  return {
    async start() { inflight = tick(); await inflight; schedule(); },
    async dispose() { stopped = true; clearTimer(timer); await inflight.catch(() => {}); },
    async call(method) {
      if (method === 'status') return {file, state: engine.read()};
      throw new Error('unknown_method');
    },
    update() {}, file
  };
}
async function activate(context) {
  const backend = createBackend(context);
  await backend.start();
  return backend;
}
module.exports = {activate, createBackend, atomicWrite};
