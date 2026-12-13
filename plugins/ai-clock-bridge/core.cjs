'use strict';
const SUPPORTED = new Set(['claude', 'codex', 'antigravity']);
const ACTIVE_MS = 8000, SOURCE_MS = 120000, LEASE_MS = 30000, HEARTBEAT_MS = 4000;
const finite = x => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const stamp = x => typeof x === 'string' ? Date.parse(x) : NaN;

async function traverse(call, resource) {
  const rows = [], ids = new Set(), cursors = new Set();
  let cursor, first, pages = 0;
  do {
    const e = await call('data.query', {resource, period: 'today', page: {limit: 200, ...(cursor ? {cursor} : {})}});
    const c = e?.aggregateCoverage;
    if (e?.availability !== 'available' || e.freshness?.state !== 'fresh' || !Array.isArray(e.rows) ||
        c?.kind !== 'authorizedCollection' || c.filtered || !Number.isSafeInteger(c.totalRows) ||
        (c.pageRows !== undefined && c.pageRows !== e.rows.length) || !Number.isSafeInteger(e.snapshotRevision)) {
      throw new Error('incomplete_' + resource);
    }
    first ??= e;
    if (e.snapshotRevision !== first.snapshotRevision || e.asOf !== first.asOf ||
        e.collectedAt !== first.collectedAt || c.totalRows !== first.aggregateCoverage.totalRows) {
      throw new Error('mixed_snapshot');
    }
    if (typeof e.pageInfo?.hasMore !== 'boolean') throw new Error('missing_page_info');
    for (const row of e.rows) {
      if (typeof row?.id !== 'string' || !row.id || ids.has(row.id)) throw new Error('duplicate_row');
      ids.add(row.id);
      rows.push(row);
    }
    if (++pages > 100 || rows.length > 20000) throw new Error('page_budget');
    cursor = e.pageInfo.hasMore ? e.pageInfo.nextCursor : null;
    if (e.pageInfo.hasMore && (!e.rows.length || typeof cursor !== 'string' || !cursor || cursors.has(cursor))) {
      throw new Error('invalid_cursor');
    }
    if (cursor) cursors.add(cursor);
  } while (cursor);
  if (first.aggregateCoverage.totalRows !== rows.length) throw new Error('incomplete_total');
  return {...first, rows};
}

function createEngine({now = Date.now} = {}) {
  let baseline, sample, sessionRows, sessionAt, usageAt, previousNow = 0;
  function reset() {
    baseline = sample = sessionAt = usageAt = null;
    sessionRows = [];
  }
  reset();
  function reject(reason) { reset(); throw new Error(reason); }
  function accept(context, u, s) {
    const t = now(), rolledBack = t < previousNow;
    previousNow = t;
    if (rolledBack) reject('clock_rollback');
    if (context?.hubMode !== 'local' || (context.mode && context.mode !== 'local')) reject('nonlocal_source');
    const at = stamp(u.collectedAt), sa = stamp(s.collectedAt), p = u.rows[0];
    if (u.rows.length !== 1 || [at, sa].some(v => !finite(v) || v > t || t-v >= SOURCE_MS) ||
        p.stale === true || s.rows.some(r => r.stale === true)) reject('stale_source');
    if (at < usageAt || sa < sessionAt) reject('stale_source');
    usageAt = at;
    sessionAt = sa;
    const key = JSON.stringify([context.source, context.deviceId, p.id, p.deviceId,
      p.window?.key || new Date(at).toISOString().slice(0, 10), p.window?.timeZone]);
    const counters = ['timedTokens', 'timedOutputTokens', 'timedDurationMs'].map(k => p[k]);
    if (p.capabilities?.throughput !== true || !counters.every(finite)) {
      baseline = sample = null;
    } else {
      let quietAt = t;
      if (!baseline || baseline.key !== key || at - baseline.at >= SOURCE_MS) {
        sample = null;
      } else {
        const delta = counters.map((v, i) => v - baseline.counters[i]);
        if (delta.every(v => v === 0)) quietAt = baseline.quietAt;
        else if (delta.every(finite) && delta[2] > 0 && at > baseline.at &&
                 delta[1] <= delta[0] && Number.isFinite(delta[1] * 1000 / delta[2])) {
          sample = {tps: delta[1] * 1000 / delta[2], at};
        } else sample = null;
      }
      baseline = {key, counters, at, quietAt};
    }
    // Discard identities and content after traversal. Never use lastUsedAt as a lease.
    sessionRows = s.rows.map(r => ({client: r.client, ended: r.turnEnded === true,
      waiting: r.waitingForInput === true, state: r.liveActivity?.state,
      at: stamp(r.liveActivity?.observedAt)}));
  }
  function read() {
    const t = now(), rollback = t < previousNow;
    previousNow = t;
    if (rollback || !finite(sessionAt) || !finite(usageAt) || t - Math.min(sessionAt, usageAt) >= SOURCE_MS) {
      reset();
      return {state:'unavailable', reason:rollback ? 'clock_rollback' : 'source_stale', tps:null,
        active_sessions:null, active_observed_at_ms:null, active_valid_until_ms:null,
        sampled_at_ms:null, rate_valid_until_ms:null, source_observed_at_ms:null, coverage:'unavailable'};
    }
    let active = 0, partial = false, observed = sessionAt, expiry = sessionAt + LEASE_MS;
    for (const row of sessionRows) {
      if (!SUPPORTED.has(row.client) || !['running','idle','waiting'].includes(row.state) ||
          !finite(row.at) || row.at > sessionAt || t >= row.at + LEASE_MS) {
        partial = true;
        continue;
      }
      observed = Math.min(observed, row.at);
      expiry = Math.min(expiry, row.at + LEASE_MS);
      if (row.state === 'running' && !row.ended && !row.waiting) active++;
    }
    if (t >= expiry) partial = true;
    const count = active > 0 ? active : partial ? null : 0;
    const current = sample && sample.tps > 0 && t < sample.at + ACTIVE_MS;
    const idle = baseline && count === 0 && !partial && t >= baseline.quietAt + ACTIVE_MS &&
      usageAt >= baseline.quietAt && sessionAt >= baseline.quietAt && t < expiry;
    return {state: current ? 'live' : idle ? 'idle' : 'unavailable',
      reason: current || idle ? null : baseline ? 'waiting_for_sample' : 'unsupported_timing',
      tps: current ? sample.tps : idle ? 0 : null, active_sessions: count,
      active_observed_at_ms: count === null ? null : observed,
      active_valid_until_ms: count === null ? null : expiry,
      sampled_at_ms: sample?.at ?? baseline?.at ?? null,
      rate_valid_until_ms: current ? sample.at + ACTIVE_MS : idle ? Math.min(expiry, Math.min(sessionAt, usageAt) + SOURCE_MS) : null,
      source_observed_at_ms: Math.max(sessionAt, usageAt), coverage: partial ? 'partial' : 'complete',
      active_reason: partial ? 'activity_coverage' : null};
  }
  return {accept, read, reset};
}
module.exports = {traverse, createEngine, ACTIVE_MS, SOURCE_MS, LEASE_MS, HEARTBEAT_MS};
