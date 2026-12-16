'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const contextMonitor = require('./contextMonitor.cjs');
const subagentNames = require('./subagentNames.cjs');

const cache = new Map();
const codexFileIndexCache = { at: 0, root: '', map: new Map() };
const archiveCache = { fingerprint: '', sessions: [] };

const short = (value) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, 180);
const toMs = (value) => (typeof value === 'number' ? (value > 1e12 ? value : value * 1000) : Date.parse(value || '') || 0);

function stamp(file) {
  try {
    const s = fs.statSync(file);
    return `${s.size}:${s.mtimeMs}:${s.ctimeMs}`;
  } catch (_) {
    return '';
  }
}

function fileMtime(file) {
  try {
    return fs.statSync(file).mtimeMs || 0;
  } catch (_) {
    return 0;
  }
}

function protobufFields(buf) {
  const fields = new Map();
  if (!Buffer.isBuffer(buf)) buf = Buffer.from(buf || []);
  let i = 0;
  while (i < buf.length) {
    let tag = 0n;
    let shift = 0n;
    while (i < buf.length) {
      const b = buf[i++];
      tag |= BigInt(b & 127) << shift;
      if (b < 128) break;
      shift += 7n;
    }
    const field = Number(tag >> 3n);
    const wireType = Number(tag & 7n);
    let value;
    if (wireType === 0) {
      let v = 0n;
      let s = 0n;
      while (i < buf.length) {
        const b = buf[i++];
        v |= BigInt(b & 127) << s;
        if (b < 128) break;
        s += 7n;
      }
      value = v;
    } else if (wireType === 1) {
      if (i + 8 > buf.length) break;
      value = buf.subarray(i, i + 8);
      i += 8;
    } else if (wireType === 2) {
      let len = 0;
      let s = 0;
      while (i < buf.length) {
        const b = buf[i++];
        len |= (b & 127) << s;
        if (b < 128) break;
        s += 7;
      }
      if (i + len > buf.length) break;
      value = buf.subarray(i, i + len);
      i += len;
    } else if (wireType === 5) {
      if (i + 4 > buf.length) break;
      value = buf.subarray(i, i + 4);
      i += 4;
    } else {
      break;
    }
    fields.set(field, value);
  }
  return fields;
}

function protoTimestampMs(buf) {
  if (!Buffer.isBuffer(buf)) return 0;
  const f = protobufFields(buf);
  const sec = Number(f.get(1) || 0n);
  const nano = Number(f.get(2) || 0n);
  if (!Number.isFinite(sec) || sec <= 0) return 0;
  return sec * 1000 + nano / 1e6;
}

function protoDurationMs(buf) {
  if (!Buffer.isBuffer(buf)) return 0;
  const f = protobufFields(buf);
  const sec = Number(f.get(1) || 0n);
  const nano = Number(f.get(2) || 0n);
  if (!Number.isFinite(sec) || sec < 0) return 0;
  return sec * 1000 + nano / 1e6;
}

function protoTime(fields, number) {
  return protoTimestampMs(fields.get(number));
}

function firstPackedVarint(value) {
  if (typeof value === 'bigint') return Number(value);
  if (!Buffer.isBuffer(value) || value.length === 0) return null;
  let result = 0;
  let multiplier = 1;
  for (const byte of value) {
    result += (byte & 127) * multiplier;
    if (byte < 128) return result;
    multiplier *= 128;
  }
  return null;
}

function decodeAntigravityGeneration(raw) {
  const top = protobufFields(raw);
  const chatBuf = top.get(1);
  if (!Buffer.isBuffer(chatBuf)) return null;
  const chat = protobufFields(chatBuf);
  const usageBuf = chat.get(4) || (Buffer.isBuffer(chat.get(17)) ? protobufFields(chat.get(17)).get(2) : null);
  const usage = Buffer.isBuffer(usageBuf) ? protobufFields(usageBuf) : new Map();

  const output = Number(usage.get(3) || 0n);
  const responseId = Buffer.isBuffer(usage.get(7)) ? usage.get(7).toString('utf8') : '';
  const modelRaw = Buffer.isBuffer(chat.get(19))
    ? chat.get(19).toString('utf8')
    : Buffer.isBuffer(chat.get(21))
      ? chat.get(21).toString('utf8')
      : '';
  const durationMs = protoDurationMs(chat.get(11));

  let startedAt = 0;
  const timingBuf = chat.get(9);
  if (Buffer.isBuffer(timingBuf)) {
    const timing = protobufFields(timingBuf);
    startedAt = protoTime(timing, 4);
  }

  const startStepIndex = firstPackedVarint(top.get(2));
  const turnId = Buffer.isBuffer(top.get(4)) ? top.get(4).toString('utf8') : '';

  if (output <= 0 && durationMs <= 0) return null;
  return {
    responseId,
    turnId,
    startStepIndex,
    model: modelRaw.trim(),
    output: Math.max(0, output),
    startedAt,
    durationMs: Math.max(0, durationMs)
  };
}

function readAntigravityTasks(file) {
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    const tasks = [];
    const stepTimeByIdx = new Map();
    let current = null;

    for (const step of db.prepare('SELECT idx, step_type, status, metadata, step_payload FROM steps ORDER BY idx').iterate()) {
      const metadata = step.metadata ? protobufFields(Buffer.from(step.metadata)) : new Map();
      const stepTime = protoTime(metadata, 32) || protoTime(metadata, 1) || protoTime(metadata, 8) || protoTime(metadata, 7);
      if (stepTime > 0) stepTimeByIdx.set(step.idx, stepTime);

      if (step.step_type === 14) {
        let input = step.step_payload ? protobufFields(Buffer.from(step.step_payload)) : new Map();
        if (Buffer.isBuffer(input.get(19))) input = protobufFields(input.get(19));
        let title = input.get(1) || input.get(2);
        if (!Buffer.isBuffer(title) && Buffer.isBuffer(input.get(3))) title = protobufFields(input.get(3)).get(1);
        const turnId = Buffer.isBuffer(metadata.get(12)) ? metadata.get(12).toString('utf8') : '';
        current = {
          id: String(step.idx),
          turnId,
          startStepIndex: step.idx,
          title: short(Buffer.isBuffer(title) ? title.toString('utf8') : ''),
          startedAt: protoTime(metadata, 32) || protoTime(metadata, 1),
          lastAt: 0,
          outputTokens: 0,
          tokensAvailable: false,
          status: 'recorded',
          durationMs: null,
          models: []
        };
        tasks.push(current);
      }

      if (!current) continue;
      let endAt = protoTime(metadata, 8) || protoTime(metadata, 7) || protoTime(metadata, 1);
      if (Buffer.isBuffer(metadata.get(26))) {
        const inner = protobufFields(metadata.get(26));
        if (Buffer.isBuffer(inner.get(1))) {
          const ts = protoTime(protobufFields(inner.get(1)), 2);
          if (ts > endAt) endAt = ts;
        }
      }
      if (endAt > current.lastAt) current.lastAt = endAt;
      if ([1, 2, 8, 9, 11].includes(step.status)) current.status = 'running';
    }

    const seenResp = new Set();
    let genRows = [];
    try {
      genRows = db.prepare('SELECT idx, data FROM gen_metadata ORDER BY idx').all();
    } catch (_) {
      genRows = [];
    }

    for (const row of genRows) {
      if (!row?.data) continue;
      const gen = decodeAntigravityGeneration(Buffer.from(row.data));
      if (!gen) continue;
      if (gen.responseId && seenResp.has(gen.responseId)) continue;
      if (gen.responseId) seenResp.add(gen.responseId);

      if (!gen.startedAt && gen.startStepIndex !== null && stepTimeByIdx.has(gen.startStepIndex)) {
        gen.startedAt = stepTimeByIdx.get(gen.startStepIndex);
      }

      let target = null;
      if (gen.turnId) {
        target = tasks.findLast((t) => t.turnId === gen.turnId);
      }
      if (!target && gen.startStepIndex !== null) {
        target = tasks.findLast((t) => t.startStepIndex <= gen.startStepIndex);
      }
      if (!target && gen.startedAt > 0) {
        target = tasks.findLast((t) => t.startedAt <= gen.startedAt);
      }
      if (!target && tasks.length > 0) {
        target = tasks[tasks.length - 1];
      }
      if (!target) continue;

      if (gen.model && !target.models.includes(gen.model)) target.models.push(gen.model);
      target.outputTokens += gen.output;
      target.tokensAvailable = true;
      if (gen.startedAt > 0 && gen.durationMs > 0) {
        target.lastAt = Math.max(target.lastAt, gen.startedAt + gen.durationMs);
      }
    }

    for (const task of tasks) {
      if (task.status !== 'running' && task.lastAt > task.startedAt) {
        task.durationMs = task.lastAt - task.startedAt;
      }
    }
    return tasks;
  } catch (_) {
    return [];
  } finally {
    try {
      db?.close();
    } catch (_) {}
  }
}

function codexResponseItemPrompt(payload) {
  if (!payload || payload.type !== 'message' || payload.role !== 'user') return '';
  if (!Array.isArray(payload.content)) return typeof payload.content === 'string' ? payload.content : '';
  return payload.content
    .filter((item) => item && (item.type === 'input_text' || item.type === 'text') && typeof item.text === 'string')
    .map((item) => item.text)
    .join(' ');
}

function parseCodexTasks(text) {
  const tasks = [];
  let task = null;
  let output = 0;
  let lastUsage = '';
  let threadId = '';
  let model = null;

  function start(id, timestamp, explicit) {
    if (task?.status === 'running') {
      task.status = 'interrupted';
      task.durationMs = Math.max(0, task.lastAt - task.startedAt);
    }
    task = {
      id,
      threadId,
      title: '',
      startedAt: toMs(timestamp),
      lastAt: toMs(timestamp),
      durationMs: null,
      outputTokens: 0,
      tokensAvailable: false,
      status: 'running',
      explicit,
      models: []
    };
    tasks.push(task);
  }

  for (const line of String(text).split('\n')) {
    if (!line.trim()) continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch (_) {
      continue;
    }
    const p = record.payload || {};
    const event = record.type === 'event_msg';
    if (record.type === 'session_meta' && p.id) threadId = p.id;
    if (record.type === 'turn_context' && p.model) {
      model = String(p.model).trim();
      if (model && task?.status === 'running' && (!p.turn_id || p.turn_id === task.id) && !task.models.includes(model)) {
        task.models.push(model);
      }
    }
    if (event && p.type === 'task_started') {
      start(p.turn_id || `task-${tasks.length}`, p.started_at || record.timestamp, true);
      continue;
    }
    const prompt = record.type === 'response_item'
      ? codexResponseItemPrompt(p)
      : event && p.type === 'user_message'
        ? p.message || p.text
        : '';
    if (prompt) {
      if (!task || task.status !== 'running') start(`task-${tasks.length}`, record.timestamp, false);
      if (!task.title) task.title = short(String(prompt).split(/## My request(?: for Codex)?:/).at(-1));
    }
    if (event && p.type === 'token_count') {
      const total = p.info?.total_token_usage?.output_tokens;
      const last = p.info?.last_token_usage;
      let delta = 0;
      if (Number.isFinite(total)) {
        delta = total >= output ? total - output : Number(last?.output_tokens) || 0;
        output = total;
      } else if (last) {
        const sig = JSON.stringify(last);
        if (sig !== lastUsage) delta = Number(last.output_tokens) || 0;
        lastUsage = sig;
      }
      if (task?.status === 'running') {
        if (model && !task.models.includes(model)) task.models.push(model);
        task.outputTokens += Math.max(0, delta);
        task.tokensAvailable ||= Number.isFinite(total) || Boolean(last);
        if (delta > 0) task.lastAt = toMs(record.timestamp);
      }
    }
    if (event && ['task_complete', 'turn_aborted'].includes(p.type) && task && (!p.turn_id || p.turn_id === task.id)) {
      task.lastAt = toMs(p.completed_at || record.timestamp);
      task.durationMs = Number.isFinite(p.duration_ms)
        ? p.duration_ms
        : Math.max(0, task.lastAt - task.startedAt);
      task.status = p.type === 'turn_aborted' ? 'interrupted' : p.error ? 'failed' : 'completed';
    }
  }
  return tasks.filter((item) => item.title || item.tokensAvailable);
}

function buildCodexFileIndex(codexRoot) {
  const now = Date.now();
  if (codexFileIndexCache.root === codexRoot && now - codexFileIndexCache.at < 15000) {
    return codexFileIndexCache.map;
  }
  const map = new Map();
  const sessionsDir = path.join(codexRoot, 'sessions');
  function walk(dir, depth) {
    if (depth > 5) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (_) {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        const base = entry.name.slice(0, -6);
        map.set(base, full);
        const uuid = base.match(/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}/i)?.[0];
        if (uuid) map.set(uuid.toLowerCase(), full);
      }
    }
  }
  walk(sessionsDir, 0);
  codexFileIndexCache.at = now;
  codexFileIndexCache.root = codexRoot;
  codexFileIndexCache.map = map;
  return map;
}

function pickAntigravityDb(id, home) {
  let bestFile = '';
  let bestMtime = -1;
  for (const root of ['antigravity', 'antigravity-ide', 'antigravity-backup']) {
    const candidate = path.join(home, '.gemini', root, 'conversations', `${id}.db`);
    const m = Math.max(fileMtime(candidate), fileMtime(`${candidate}-wal`));
    if (m > 0 && m > bestMtime) {
      bestMtime = m;
      bestFile = candidate;
    }
  }
  return bestFile;
}

function historyTimingMap(root) {
  let db;
  const result = new Map();
  try {
    db = new DatabaseSync(path.join(root, 'thread_history_1.sqlite'), { readOnly: true });
    for (const row of db.prepare('SELECT thread_id, turn_id, status, duration_ms FROM thread_turns').iterate()) {
      result.set(`${row.thread_id}:${row.turn_id}`, row);
    }
  } catch (_) {}
  finally {
    try {
      db?.close();
    } catch (_) {}
  }
  return result;
}

function summarize(tasks, now = Date.now()) {
  let outputTokens = 0;
  let durationMs = 0;
  let measuredCount = 0;
  const rows = tasks.map((task) => {
    const elapsed = task.status === 'running' ? Math.max(0, now - task.startedAt) : task.durationMs;
    const available = task.tokensAvailable && elapsed > 0;
    if (available && task.status !== 'running' && task.status !== 'unknown') {
      outputTokens += task.outputTokens;
      durationMs += elapsed;
      measuredCount += 1;
    }
    return { ...task, durationMs: elapsed, speed: available ? (task.outputTokens * 1000) / elapsed : null };
  });
  return {
    tasks: rows,
    outputTokens,
    durationMs,
    measuredCount,
    taskCount: tasks.length,
    speed: durationMs > 0 ? (outputTokens * 1000) / durationMs : null
  };
}

function summarizeSessions(sessions) {
  const seen = new Set();
  const allTasks = sessions.flatMap((session) =>
    session.tasks.filter((task) => {
      const key = session.client === 'codex' && /^[a-f\d-]{36}$/i.test(task.id)
        ? `codex:${task.id}`
        : `${session.key}:${task.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
  );
  return summarize(allTasks);
}

function archiveDbPath(home) {
  const candidates = [];
  if (process.env.XDG_CONFIG_HOME) {
    candidates.push(path.join(process.env.XDG_CONFIG_HOME, 'Token Monitor', 'session-usage-archive.sqlite'));
  }
  if (process.env.APPDATA) {
    candidates.push(path.join(process.env.APPDATA, 'Token Monitor', 'session-usage-archive.sqlite'));
  }
  candidates.push(
    path.join(home, '.config', 'Token Monitor', 'session-usage-archive.sqlite'),
    path.join(home, 'Library', 'Application Support', 'Token Monitor', 'session-usage-archive.sqlite')
  );
  for (const candidate of candidates) {
    if (stamp(candidate)) return candidate;
  }
  return '';
}

function readArchiveSessions({ home = os.homedir() } = {}) {
  const dbPath = archiveDbPath(home);
  if (!dbPath) return [];
  const fp = `${stamp(dbPath)}|${stamp(`${dbPath}-wal`)}`;
  if (archiveCache.fingerprint === fp && archiveCache.sessions.length > 0) {
    return archiveCache.sessions;
  }
  let db;
  const sessions = [];
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    for (const row of db.prepare('SELECT entry_json FROM sessions').iterate()) {
      let entry;
      try {
        entry = JSON.parse(row.entry_json);
      } catch (_) {
        continue;
      }
      const p = entry?.periods?.allTime || entry?.periods?.month || entry?.periods?.today;
      if (!p) continue;
      const client = String(p.client || entry.client || '').toLowerCase();
      if (client !== 'codex' && client !== 'antigravity') continue;
      if (p.parentSessionId) continue; // Skip subagent sessions
      if (/review/i.test(p.sessionKind || '')) continue;
      const sessionId = String(p.sessionId || entry.sessionId || '');
      if (!sessionId || !/^[\w.-]+$/.test(sessionId)) continue;
      sessions.push({
        client,
        sessionId,
        title: short(p.title || ''),
        models: p.models && typeof p.models === 'object' ? p.models : {},
        lastUsedAt: Date.parse(p.lastUsedAt || entry.capturedAt || '') || 0
      });
    }
  } catch (_) {}
  finally {
    try {
      db?.close();
    } catch (_) {}
  }
  archiveCache.fingerprint = fp;
  archiveCache.sessions = sessions;
  return sessions;
}

function discoverLocalSessions({ home = os.homedir(), codexRoot = process.env.CODEX_HOME || path.join(home, '.codex'), agLimit = 120, codexLimit = 80 } = {}) {
  const archive = readArchiveSessions({ home });
  const byKey = new Map();

  for (const item of archive) {
    const key = `${item.client}:${item.sessionId}`;
    byKey.set(key, { ...item, mtime: item.lastUsedAt || 0, hasLocalFile: false });
  }

  // Merge Antigravity .db files on disk
  for (const root of ['antigravity', 'antigravity-ide']) {
    const dir = path.join(home, '.gemini', root, 'conversations');
    let entries;
    try {
      entries = fs.readdirSync(dir);
    } catch (_) {
      continue;
    }
    for (const name of entries) {
      if (!name.endsWith('.db')) continue;
      const id = name.slice(0, -3);
      if (!/^[\w-]+$/.test(id)) continue;
      const full = path.join(dir, name);
      const mtime = Math.max(fileMtime(full), fileMtime(`${full}-wal`));
      const key = `antigravity:${id}`;
      const existing = byKey.get(key);
      if (existing) {
        existing.mtime = Math.max(existing.mtime, mtime);
        existing.hasLocalFile = true;
      } else {
        byKey.set(key, { client: 'antigravity', sessionId: id, title: '', models: {}, mtime, hasLocalFile: true });
      }
    }
  }

  // Merge Codex .jsonl files on disk
  const codexIndex = buildCodexFileIndex(codexRoot);
  const seenCodexFiles = new Set();
  for (const [, full] of codexIndex) {
    if (seenCodexFiles.has(full)) continue;
    seenCodexFiles.add(full);
    const base = path.basename(full, '.jsonl');
    const mtime = fileMtime(full);
    const key = `codex:${base}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.mtime = Math.max(existing.mtime, mtime);
      existing.hasLocalFile = true;
    } else {
      byKey.set(key, { client: 'codex', sessionId: base, title: '', models: {}, mtime, hasLocalFile: true });
    }
  }

  const agSessions = [];
  const codexSessions = [];
  for (const item of byKey.values()) {
    if (item.client === 'antigravity') agSessions.push(item);
    else if (item.client === 'codex') codexSessions.push(item);
  }

  // Prefer sessions that actually have local readable files, sorted newest first
  const sortFn = (a, b) => {
    if (a.hasLocalFile !== b.hasLocalFile) return a.hasLocalFile ? -1 : 1;
    return (b.mtime || 0) - (a.mtime || 0);
  };
  agSessions.sort(sortFn);
  codexSessions.sort(sortFn);

  return [...agSessions.slice(0, agLimit), ...codexSessions.slice(0, codexLimit)]
    .sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
}

function readTaskSpeedStats({ home = os.homedir(), codexRoot = process.env.CODEX_HOME || path.join(home, '.codex'), agLimit = 120, codexLimit = 80 } = {}) {
  const inputSessions = discoverLocalSessions({ home, codexRoot, agLimit, codexLimit });
  const codexIndex = buildCodexFileIndex(codexRoot);
  const timings = historyTimingMap(codexRoot);
  const results = [];

  for (const session of inputSessions) {
    const id = String(session.sessionId || '');
    if (!id || !/^[\w.-]+$/.test(id)) continue;

    let file = '';
    if (session.client === 'codex') {
      const uuid = id.match(/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}/i)?.[0]?.toLowerCase();
      file = codexIndex.get(id) || (uuid ? codexIndex.get(uuid) : '') || '';
    } else {
      file = pickAntigravityDb(id, home);
    }

    const key = `${session.client}:${id}`;
    const fingerprint = file ? `${stamp(file)}|${stamp(`${file}-wal`)}` : '';
    let cached = cache.get(key);
    if (!cached || cached.fingerprint !== fingerprint) {
      let tasks = [];
      try {
        if (file) {
          tasks = session.client === 'codex'
            ? parseCodexTasks(fs.readFileSync(file, 'utf8'))
            : readAntigravityTasks(file);
        }
      } catch (_) {}
      cached = { fingerprint, tasks };
      cache.set(key, cached);
    }

    const sessionModels = Object.keys(session.models || {});
    const tasks = cached.tasks.map((rawTask) => {
      const task = {
        ...rawTask,
        models: rawTask.models?.length ? rawTask.models : sessionModels.length === 1 ? sessionModels : []
      };
      const timing = timings.get(`${task.threadId}:${task.id}`);
      if (timing?.duration_ms !== null && timing?.duration_ms !== undefined && timing.status !== 'inProgress') {
        return { ...task, status: timing.status, durationMs: timing.duration_ms };
      }
      if (task.status === 'running' && Date.now() - (task.lastAt || task.startedAt) > 5 * 60000) {
        return { ...task, status: 'unknown', durationMs: null };
      }
      return task;
    });

    // Skip archived rows that have neither local file nor tasks so dropdown stays useful
    if (!file && tasks.length === 0) continue;

    const fallbackTitle = session.title || tasks.find((t) => t.title)?.title || id.slice(0, 12);
    results.push({
      client: session.client,
      sessionId: id,
      title: fallbackTitle,
      models: session.models || {},
      key,
      ...summarize(tasks)
    });
  }

  const overall = summarizeSessions(results);
  const models = [...new Set(results.flatMap((s) => [
    ...Object.keys(s.models || {}),
    ...s.tasks.flatMap((t) => t.models || [])
  ]))].filter(Boolean).sort();

  const byModel = Object.fromEntries(models.map((model) => {
    const filtered = results
      .map((s) => ({ ...s, ...summarize(s.tasks.filter((t) => t.models.includes(model))) }))
      .filter((s) => s.taskCount > 0);
    return [model, { sessions: filtered, overall: summarizeSessions(filtered) }];
  }));

  return { sessions: results, overall, byModel };
}

function latestClientTaskSpeed(stats, client) {
  let latest = null;
  for (const session of stats.sessions) {
    if (session.client !== client) continue;
    for (const task of session.tasks) {
      if (task.speed === null || task.speed === undefined) continue;
      if (!latest || (task.startedAt || 0) > (latest.startedAt || 0)) {
        latest = {
          speed: task.speed,
          outputTokens: task.outputTokens,
          durationMs: task.durationMs,
          startedAt: task.startedAt,
          status: task.status,
          title: task.title || session.title
        };
      }
    }
  }
  return latest;
}

function buildBubbleSummary(extra = {}) {
  const stats = readTaskSpeedStats({ agLimit: 12, codexLimit: 8 });
  return {
    codex: latestClientTaskSpeed(stats, 'codex'),
    antigravity: latestClientTaskSpeed(stats, 'antigravity'),
    activeClient: extra.activeClient || 'antigravity',
    context: extra.context || null,
    updatedAt: Date.now()
  };
}

function layoutActiveProvider(layout) {
  const items = Array.isArray(layout?.items) ? layout.items : [];
  const hasIcon = items.some((it) => it && it.id === 'active-tool' && it.type === 'plugin' && it.ref === 'custom-task-speed/bubble-icon');
  const hasContext = items.some((it) => it && it.type === 'plugin' && it.ref === 'custom-task-speed/bubble-context');
  const hasSpeedSep = items.some((it) => it && it.id === 'sep-speed' && it.type === 'spacer');
  const quotaItem = items.find((it) => it && it.id === 'active-quota' && it.type === 'stack');
  if (!hasIcon || !hasContext || !hasSpeedSep || !quotaItem) return '';
  return String(quotaItem.rows?.[0]?.provider || '');
}

exports.activate = async ({ dataDirectory, host, publish, log } = {}) => {
  let speedTimer = null;
  let contextTimer = null;
  let latestSpeeds = { codex: null, antigravity: null };
  let activeClient = contextMonitor.readLastActiveState(dataDirectory) || 'antigravity';
  let latestContext = null;
  let appliedLayoutClient = '';
  let lastPublishedSig = '';
  let syncingLayout = false;
  let disposed = false;
  let settingsRevision = -1;
  let autoSwitchBubbleLayout = false;

  function applyPluginSettings(next) {
    if (!next || typeof next !== 'object') return;
    if (Number.isFinite(next.revision) && next.revision < settingsRevision) return;
    if (Number.isFinite(next.revision)) settingsRevision = next.revision;
    const prev = autoSwitchBubbleLayout;
    autoSwitchBubbleLayout = next.values?.autoSwitchBubbleLayout === true;
    if (autoSwitchBubbleLayout && !prev) {
      appliedLayoutClient = '';
    }
  }

  if (host?.call) {
    try {
      applyPluginSettings(await host.call('settings.get'));
    } catch (_) {}
  }

  function emitPayload(force = false) {
    if (disposed) return;
    try {
      const payload = {
        codex: latestSpeeds.codex,
        antigravity: latestSpeeds.antigravity,
        activeClient,
        context: latestContext,
        updatedAt: Date.now()
      };
      const sig = JSON.stringify([
        payload.activeClient,
        payload.context?.client || '',
        payload.context?.usedTokens ?? null,
        payload.context?.limitTokens ?? null,
        payload.context?.percent !== null && payload.context?.percent !== undefined
          ? Math.round(payload.context.percent * 10)
          : null,
        payload.codex?.speed ? Math.round(payload.codex.speed * 10) : null,
        payload.antigravity?.speed ? Math.round(payload.antigravity.speed * 10) : null
      ]);
      if (!force && sig === lastPublishedSig) return;
      lastPublishedSig = sig;
      publish?.(payload);
    } catch (_) {}
  }

  async function syncBubbleLayout(targetClient) {
    if (disposed || !autoSwitchBubbleLayout || !host?.call || syncingLayout) return;
    if (appliedLayoutClient === targetClient) return;
    syncingLayout = true;
    try {
      let currentClient = appliedLayoutClient;
      if (!currentClient) {
        try {
          const settings = await host.call('app.settings', {});
          currentClient = layoutActiveProvider(settings?.floatingBubbleCustomLayout);
        } catch (_) {}
      }
      if (disposed || !autoSwitchBubbleLayout) return;
      if (currentClient !== targetClient) {
        const nextLayout = contextMonitor.buildSingleClientBubbleLayout(targetClient);
        await host.call('app.updateSettings', {
          floatingBubbleContent: 'custom',
          floatingBubbleCustomLayout: nextLayout
        });
      }
      appliedLayoutClient = targetClient;
    } catch (err) {
      try {
        log?.('warn', `syncBubbleLayout failed: ${err?.message || err}`);
      } catch (_) {}
    } finally {
      syncingLayout = false;
    }
  }

  function pollContextAndActive(forceEmit = false) {
    try {
      const detected = contextMonitor.detectActiveClient({ lastActive: activeClient });
      const nextClient = detected.activeClient || activeClient || 'antigravity';
      if (nextClient !== activeClient) {
        activeClient = nextClient;
        contextMonitor.writeLastActiveState(dataDirectory, activeClient);
      }
      latestContext = activeClient === 'codex'
        ? contextMonitor.readCodexContext({})
        : contextMonitor.readAntigravityContext({});
      emitPayload(forceEmit);
      void syncBubbleLayout(activeClient);
    } catch (_) {}
  }

  function pollSpeeds() {
    try {
      const stats = readTaskSpeedStats({ agLimit: 12, codexLimit: 8 });
      latestSpeeds = {
        codex: latestClientTaskSpeed(stats, 'codex'),
        antigravity: latestClientTaskSpeed(stats, 'antigravity')
      };
      emitPayload(false);
    } catch (_) {}
  }

  pollContextAndActive(true);
  pollSpeeds();
  const warmupTimer = setTimeout(() => emitPayload(true), 450);
  contextTimer = setInterval(() => pollContextAndActive(false), 2000);
  speedTimer = setInterval(pollSpeeds, 6000);

  return {
    async call(method) {
      if (method === 'getTaskSpeedStats') {
        return readTaskSpeedStats({});
      }
      if (method === 'getBubbleSummary') {
        return {
          codex: latestSpeeds.codex,
          antigravity: latestSpeeds.antigravity,
          activeClient,
          context: latestContext,
          updatedAt: Date.now()
        };
      }
      if (method === 'getContextSummary') {
        pollContextAndActive(false);
        return { activeClient, context: latestContext, updatedAt: Date.now() };
      }
      if (method === 'getSubagentNames') {
        return { names: subagentNames.readSubagentNames() };
      }
      throw new Error(`Unknown method: ${method}`);
    },
    update(context) {
      if (context?.settings) applyPluginSettings(context.settings);
      pollContextAndActive(true);
      pollSpeeds();
    },
    dispose() {
      disposed = true;
      clearTimeout(warmupTimer);
      if (contextTimer) {
        clearInterval(contextTimer);
        contextTimer = null;
      }
      if (speedTimer) {
        clearInterval(speedTimer);
        speedTimer = null;
      }
    }
  };
};

exports._test = {
  parseCodexTasks,
  readAntigravityTasks,
  summarize,
  summarizeSessions,
  archiveDbPath,
  layoutActiveProvider,
  readTaskSpeedStats,
  buildBubbleSummary,
  discoverLocalSessions,
  readArchiveSessions,
  contextMonitor
};
