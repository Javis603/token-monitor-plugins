'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const LAST_ACTIVE_FILENAME = 'active-client-state.json';
const AG_TOP_CANDIDATES = 15;
const CODEX_TAIL_INITIAL_BYTES = 256 * 1024;
const CODEX_TAIL_EXTENDED_BYTES = 2 * 1024 * 1024;
const CODEX_MAX_FULL_READ_BYTES = 64 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Protobuf wire decoder (zero dependencies)
// ---------------------------------------------------------------------------

function toBuffer(input) {
  if (!input) return null;
  if (Buffer.isBuffer(input)) return input;
  if (ArrayBuffer.isView(input)) {
    return Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  }
  return null;
}

/**
 * Decodes top-level protobuf fields into a Map<fieldNumber, bigint | Buffer>.
 * Wire types: 0 = varint (bigint), 1 = 64-bit (Buffer), 2 = len-delimited (Buffer), 5 = 32-bit (Buffer).
 */
function decodeProtoFields(input) {
  const fields = new Map();
  const buf = toBuffer(input);
  if (!buf || buf.length === 0) return fields;

  let offset = 0;
  const len = buf.length;

  while (offset < len) {
    let key = 0n;
    let shift = 0n;
    let validKey = false;
    while (offset < len) {
      const byte = BigInt(buf[offset++]);
      key |= (byte & 0x7fn) << shift;
      if ((byte & 0x80n) === 0n) {
        validKey = true;
        break;
      }
      shift += 7n;
      if (shift > 63n) return fields;
    }
    if (!validKey) break;

    const fieldNumber = Number(key >> 3n);
    const wireType = Number(key & 7n);
    if (fieldNumber <= 0) break;

    if (wireType === 0) {
      let val = 0n;
      let vShift = 0n;
      let validVal = false;
      while (offset < len) {
        const byte = BigInt(buf[offset++]);
        val |= (byte & 0x7fn) << vShift;
        if ((byte & 0x80n) === 0n) {
          validVal = true;
          break;
        }
        vShift += 7n;
        if (vShift > 63n) return fields;
      }
      if (!validVal) break;
      fields.set(fieldNumber, val);
    } else if (wireType === 1) {
      if (offset + 8 > len) break;
      fields.set(fieldNumber, buf.subarray(offset, offset + 8));
      offset += 8;
    } else if (wireType === 2) {
      let size = 0n;
      let sShift = 0n;
      let validSize = false;
      while (offset < len) {
        const byte = BigInt(buf[offset++]);
        size |= (byte & 0x7fn) << sShift;
        if ((byte & 0x80n) === 0n) {
          validSize = true;
          break;
        }
        sShift += 7n;
        if (sShift > 63n) return fields;
      }
      if (!validSize) break;
      const byteLen = Number(size);
      if (!Number.isFinite(byteLen) || byteLen < 0 || offset + byteLen > len) break;
      fields.set(fieldNumber, buf.subarray(offset, offset + byteLen));
      offset += byteLen;
    } else if (wireType === 5) {
      if (offset + 4 > len) break;
      fields.set(fieldNumber, buf.subarray(offset, offset + 4));
      offset += 4;
    } else {
      // Unsupported/deprecated wire type (groups etc.); stop parsing this message.
      break;
    }
  }

  return fields;
}

function decodeProtoFieldsAll(input) {
  const entries = [];
  const buf = toBuffer(input);
  if (!buf || buf.length === 0) return entries;

  let offset = 0;
  const len = buf.length;

  while (offset < len) {
    let key = 0n;
    let shift = 0n;
    let validKey = false;
    while (offset < len) {
      const byte = BigInt(buf[offset++]);
      key |= (byte & 0x7fn) << shift;
      if ((byte & 0x80n) === 0n) {
        validKey = true;
        break;
      }
      shift += 7n;
      if (shift > 63n) return entries;
    }
    if (!validKey) break;

    const fieldNumber = Number(key >> 3n);
    const wireType = Number(key & 7n);
    if (fieldNumber <= 0) break;

    if (wireType === 0) {
      let val = 0n;
      let vShift = 0n;
      let validVal = false;
      while (offset < len) {
        const byte = BigInt(buf[offset++]);
        val |= (byte & 0x7fn) << vShift;
        if ((byte & 0x80n) === 0n) {
          validVal = true;
          break;
        }
        vShift += 7n;
        if (vShift > 63n) return entries;
      }
      if (!validVal) break;
      entries.push({ fieldNumber, wireType, value: val });
    } else if (wireType === 1) {
      if (offset + 8 > len) break;
      entries.push({ fieldNumber, wireType, value: buf.subarray(offset, offset + 8) });
      offset += 8;
    } else if (wireType === 2) {
      let size = 0n;
      let sShift = 0n;
      let validSize = false;
      while (offset < len) {
        const byte = BigInt(buf[offset++]);
        size |= (byte & 0x7fn) << sShift;
        if ((byte & 0x80n) === 0n) {
          validSize = true;
          break;
        }
        sShift += 7n;
        if (sShift > 63n) return entries;
      }
      if (!validSize) break;
      const byteLen = Number(size);
      if (!Number.isFinite(byteLen) || byteLen < 0 || offset + byteLen > len) break;
      entries.push({ fieldNumber, wireType, value: buf.subarray(offset, offset + byteLen) });
      offset += byteLen;
    } else if (wireType === 5) {
      if (offset + 4 > len) break;
      entries.push({ fieldNumber, wireType, value: buf.subarray(offset, offset + 4) });
      offset += 4;
    } else {
      break;
    }
  }

  return entries;
}

function protoString(value) {
  const buf = toBuffer(value);
  if (!buf || buf.length === 0) return '';
  return buf.toString('utf8').trim();
}

function protoSignedInt64(value, fallback = -1) {
  if (typeof value !== 'bigint') return fallback;
  return Number(BigInt.asIntN(64, value));
}

// ---------------------------------------------------------------------------
// Filesystem & SQLite helpers
// ---------------------------------------------------------------------------

function safeStatMtimeMs(filePath) {
  if (!filePath || typeof filePath !== 'string') return 0;
  try {
    const st = fs.statSync(filePath);
    return Number.isFinite(st.mtimeMs) ? st.mtimeMs : 0;
  } catch {
    return 0;
  }
}

function getAntigravityConversationDirs(home) {
  return [
    path.join(home, '.gemini', 'antigravity', 'conversations'),
    path.join(home, '.gemini', 'antigravity-ide', 'conversations'),
  ];
}

function isRelevantAgActivityFile(name) {
  if (!name) return false;
  if (name.endsWith('.db-shm') || name.endsWith('.bak')) return false;
  return name.endsWith('.db') || name.endsWith('.db-wal');
}

function findLatestCodexStateDb(codexRoot) {
  try {
    const entries = fs.readdirSync(codexRoot);
    let bestNum = -1;
    let bestPath = null;
    for (const name of entries) {
      const m = /^state_(\d+)\.sqlite$/.exec(name);
      if (!m) continue;
      const num = Number.parseInt(m[1], 10);
      if (num > bestNum) {
        bestNum = num;
        bestPath = path.join(codexRoot, name);
      }
    }
    return bestPath;
  } catch {
    return null;
  }
}

function listNewestCodexSessionRollouts(codexRoot, maxFiles = 20) {
  const sessionsRoot = path.join(codexRoot, 'sessions');
  const results = [];

  let years;
  try {
    years = fs.readdirSync(sessionsRoot).filter((d) => /^\d{4}$/.test(d)).sort().reverse();
  } catch {
    return results;
  }

  for (const year of years) {
    const yearDir = path.join(sessionsRoot, year);
    let months;
    try {
      months = fs.readdirSync(yearDir).filter((d) => /^\d{2}$/.test(d)).sort().reverse();
    } catch {
      continue;
    }

    for (const month of months) {
      const monthDir = path.join(yearDir, month);
      let days;
      try {
        days = fs.readdirSync(monthDir).filter((d) => /^\d{2}$/.test(d)).sort().reverse();
      } catch {
        continue;
      }

      for (const day of days) {
        const dayDir = path.join(monthDir, day);
        let files;
        try {
          files = fs.readdirSync(dayDir).filter((f) => f.endsWith('.jsonl'));
        } catch {
          continue;
        }

        for (const f of files) {
          const fullPath = path.join(dayDir, f);
          const mtimeMs = safeStatMtimeMs(fullPath);
          if (mtimeMs > 0) {
            results.push({ path: fullPath, mtimeMs });
          }
        }

        if (results.length >= maxFiles) {
          results.sort((a, b) => b.mtimeMs - a.mtimeMs);
          return results.slice(0, maxFiles);
        }
      }
    }
  }

  results.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return results.slice(0, maxFiles);
}

// ---------------------------------------------------------------------------
// 1. detectActiveClient
// ---------------------------------------------------------------------------

function scanAntigravityLatestMtimeMs(home) {
  let agTsMs = 0;
  for (const dir of getAntigravityConversationDirs(home)) {
    let entries;
    try {
      entries = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of entries) {
      if (!isRelevantAgActivityFile(name)) continue;
      const mtimeMs = safeStatMtimeMs(path.join(dir, name));
      if (mtimeMs > agTsMs) agTsMs = mtimeMs;
    }
  }
  return agTsMs;
}

function scanCodexLatestActivityMs(codexRoot) {
  let cxTsMs = 0;
  const stateDbPath = findLatestCodexStateDb(codexRoot);

  if (stateDbPath) {
    let db;
    try {
      db = new DatabaseSync(stateDbPath, { readOnly: true });
      let row = null;
      try {
        row = db
          .prepare(
            "SELECT id, updated_at_ms, rollout_path FROM threads WHERE thread_source = 'user' ORDER BY updated_at_ms DESC LIMIT 1"
          )
          .get();
      } catch {
        row = null;
      }

      if (!row) {
        try {
          row = db
            .prepare('SELECT id, updated_at_ms, rollout_path FROM threads ORDER BY updated_at_ms DESC LIMIT 1')
            .get();
        } catch {
          try {
            row = db
              .prepare('SELECT id, updated_at, rollout_path FROM threads ORDER BY updated_at DESC LIMIT 1')
              .get();
          } catch {
            row = null;
          }
        }
      }

      if (row) {
        const updatedAtMs = Number(
          row.updated_at_ms != null
            ? row.updated_at_ms
            : row.updated_at != null
              ? Number(row.updated_at) * 1000
              : 0
        );
        const rolloutMtimeMs = row.rollout_path ? safeStatMtimeMs(String(row.rollout_path)) : 0;
        cxTsMs = Math.max(Number.isFinite(updatedAtMs) ? updatedAtMs : 0, rolloutMtimeMs);
      }
    } catch {
      cxTsMs = 0;
    } finally {
      if (db) {
        try {
          db.close();
        } catch {}
      }
    }
  }

  if (cxTsMs <= 0) {
    const newest = listNewestCodexSessionRollouts(codexRoot, 10);
    if (newest.length > 0) {
      cxTsMs = newest[0].mtimeMs;
    }
  }

  return cxTsMs;
}

function detectActiveClient(options = {}) {
  const home = options.home || os.homedir();
  const codexRoot = options.codexRoot || process.env.CODEX_HOME || path.join(home, '.codex');
  const lastActive = options.lastActive;

  const agTsMs = scanAntigravityLatestMtimeMs(home);
  const cxTsMs = scanCodexLatestActivityMs(codexRoot);

  let activeClient;
  if (agTsMs > 0 || cxTsMs > 0) {
    activeClient = cxTsMs > agTsMs ? 'codex' : 'antigravity';
  } else {
    activeClient = lastActive === 'codex' ? 'codex' : lastActive || 'antigravity';
  }

  return { activeClient, agTsMs, cxTsMs };
}

// ---------------------------------------------------------------------------
// 2. readAntigravityContext
// ---------------------------------------------------------------------------

function lookupAntigravityModelLimit(home, modelId) {
  if (modelId) {
    const catalogPath = path.join(
      home,
      '.gemini',
      'antigravity',
      'sidecar_data',
      'desktop-context',
      'context',
      'data',
      'model-catalog.json'
    );
    try {
      const raw = fs.readFileSync(catalogPath, 'utf8');
      const catalog = JSON.parse(raw);
      if (catalog && typeof catalog === 'object') {
        const direct = catalog[modelId];
        if (direct && Number(direct.maxTokens) > 0) {
          return Number(direct.maxTokens);
        }
        const lower = modelId.toLowerCase();
        for (const [key, entry] of Object.entries(catalog)) {
          if (!entry || typeof entry !== 'object') continue;
          const maxTokens = Number(entry.maxTokens || entry.contextWindow || 0);
          if (maxTokens <= 0) continue;
          if (
            key.toLowerCase() === lower ||
            (typeof entry.displayName === 'string' && entry.displayName.toLowerCase() === lower)
          ) {
            return maxTokens;
          }
        }
      }
    } catch {
      // Ignore missing or unreadable catalog
    }
  }

  const lowerId = (modelId || '').toLowerCase();
  if (lowerId.startsWith('gemini-')) return 1048576;
  if (lowerId.startsWith('claude-opus-4-6')) return 250000;
  if (lowerId.startsWith('claude-')) return 1000000;
  return 512000;
}

function estimateCheckpointSummaryTokens(stepPayload) {
  const stepFields = decodeProtoFields(stepPayload);
  const cpBlob = stepFields.get(30);
  if (!cpBlob || typeof cpBlob === 'bigint') return 0;

  let textBytes = 0;
  const entries = decodeProtoFieldsAll(cpBlob);
  for (const entry of entries) {
    if (entry.wireType !== 2) continue;
    const buf = toBuffer(entry.value);
    if (!buf || buf.length === 0) continue;
    // Heuristic: count UTF-8 string payloads (printable characters / whitespace, few control bytes)
    let controlCount = 0;
    const sampleLen = Math.min(buf.length, 256);
    for (let i = 0; i < sampleLen; i++) {
      const b = buf[i];
      if (b < 0x09 || (b > 0x0d && b < 0x20)) controlCount++;
    }
    if (controlCount / sampleLen < 0.05) {
      textBytes += buf.length;
    }
  }

  return textBytes > 0 ? Math.ceil(textBytes / 4) : 0;
}

function readAntigravityContext(options = {}) {
  const home = options.home || os.homedir();
  const candidates = [];

  for (const dir of getAntigravityConversationDirs(home)) {
    let entries;
    try {
      entries = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of entries) {
      if (!name.endsWith('.db')) continue;
      if (name.endsWith('.db-shm') || name.endsWith('.bak')) continue;
      const dbPath = path.join(dir, name);
      const dbMtimeMs = safeStatMtimeMs(dbPath);
      const walMtimeMs = safeStatMtimeMs(dbPath + '-wal');
      const mtimeMs = Math.max(dbMtimeMs, walMtimeMs);
      if (mtimeMs > 0) {
        candidates.push({
          conversationId: name.slice(0, -3),
          dbPath,
          mtimeMs,
        });
      }
    }
  }

  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const topCandidates = candidates.slice(0, AG_TOP_CANDIDATES);

  let fallbackRoot = null;

  for (const candidate of topCandidates) {
    let db;
    try {
      db = new DatabaseSync(candidate.dbPath, { readOnly: true });

      // Filter out subagent conversations: skip if field 5 (parent_conversation_id) is non-empty
      let isSubagent = false;
      try {
        const metaRow = db
          .prepare("SELECT data FROM trajectory_metadata_blob WHERE id = 'main' LIMIT 1")
          .get();
        if (metaRow && metaRow.data) {
          const metaFields = decodeProtoFields(metaRow.data);
          const parentId = protoString(metaFields.get(5));
          if (parentId.length > 0) {
            isSubagent = true;
          }
        }
      } catch {
        // Table missing or unreadable; proceed carefully
      }
      if (isSubagent) continue;

      let genRow = null;
      try {
        genRow = db.prepare('SELECT idx, data FROM gen_metadata ORDER BY idx DESC LIMIT 1').get();
      } catch {
        genRow = null;
      }

      if (!genRow || !genRow.data) {
        if (!fallbackRoot) {
          fallbackRoot = {
            client: 'antigravity',
            conversationId: candidate.conversationId,
            model: '',
            usedTokens: 0,
            limitTokens: lookupAntigravityModelLimit(home, ''),
            percent: 0,
            updatedAt: Date.now(),
          };
        }
        continue;
      }

      const gen = decodeProtoFields(genRow.data);
      const chat = decodeProtoFields(gen.get(1));
      const chatStart = decodeProtoFields(chat.get(9));
      const cwm = decodeProtoFields(chatStart.get(10));
      const gen3 = decodeProtoFields(gen.get(3));

      let usedTokens = Number(cwm.get(1) || 0n);
      const requestBudget = Number(cwm.get(4) || 0n);
      const modelId =
        protoString(gen3.get(28)) || protoString(chat.get(21)) || protoString(chat.get(19)) || '';

      const limitTokens =
        requestBudget > 0 ? requestBudget : lookupAntigravityModelLimit(home, modelId);

      // Post-compaction edge case detection
      let postCompaction = false;
      let estimated = false;
      try {
        const checkpointRow = db
          .prepare(
            'SELECT idx, step_payload FROM steps WHERE step_type = 23 AND status = 3 ORDER BY idx DESC LIMIT 1'
          )
          .get();

        if (checkpointRow && Number.isFinite(Number(checkpointRow.idx))) {
          const cpIdx = Number(checkpointRow.idx);
          const chatStartStepIdx = protoSignedInt64(chatStart.get(2), -1);

          if (cpIdx > chatStartStepIdx) {
            const plannerRow = db
              .prepare(
                'SELECT idx FROM steps WHERE step_type = 15 AND status = 3 ORDER BY idx DESC LIMIT 1'
              )
              .get();
            const plannerIdx = plannerRow && plannerRow.idx != null ? Number(plannerRow.idx) : -1;

            if (plannerIdx < cpIdx) {
              postCompaction = true;
              estimated = true;
              const estTokens = estimateCheckpointSummaryTokens(checkpointRow.step_payload);
              if (estTokens > 0) {
                usedTokens = estTokens;
              }
            }
          }
        }
      } catch {
        // Ignore if steps table is unavailable
      }

      const percent = limitTokens > 0 ? Math.min(100, (usedTokens / limitTokens) * 100) : null;
      const result = {
        client: 'antigravity',
        conversationId: candidate.conversationId,
        model: modelId,
        usedTokens,
        limitTokens,
        percent,
        updatedAt: Date.now(),
      };
      if (postCompaction) result.postCompaction = true;
      if (estimated) result.estimated = true;
      return result;
    } catch {
      continue;
    } finally {
      if (db) {
        try {
          db.close();
        } catch {}
      }
    }
  }

  return fallbackRoot;
}

// ---------------------------------------------------------------------------
// 3. readCodexContext
// ---------------------------------------------------------------------------

function lookupCodexModelLimit(codexRoot, modelSlug) {
  if (!modelSlug) return 0;
  const cachePath = path.join(codexRoot, 'models_cache.json');
  try {
    const raw = fs.readFileSync(cachePath, 'utf8');
    const data = JSON.parse(raw);
    const models = Array.isArray(data?.models) ? data.models : [];
    const lower = modelSlug.toLowerCase();
    for (const m of models) {
      if (!m || typeof m !== 'object') continue;
      if (
        m.slug === modelSlug ||
        (typeof m.slug === 'string' && m.slug.toLowerCase() === lower)
      ) {
        const ctx = Number(m.context_window || m.max_context_window || 0);
        if (ctx > 0) return ctx;
      }
    }
  } catch {
    // Ignore missing or unreadable models_cache.json
  }
  return 0;
}

function readTailChunk(filePath, maxBytes) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const st = fs.fstatSync(fd);
    const fileSize = st.size;
    if (fileSize <= 0) return { text: '', truncated: false, fileSize: 0 };

    const bytesToRead = Math.min(fileSize, maxBytes);
    const startOffset = fileSize - bytesToRead;
    const buffer = Buffer.allocUnsafe(bytesToRead);
    let totalRead = 0;
    while (totalRead < bytesToRead) {
      const n = fs.readSync(fd, buffer, totalRead, bytesToRead - totalRead, startOffset + totalRead);
      if (n <= 0) break;
      totalRead += n;
    }

    let text = buffer.toString('utf8', 0, totalRead);
    const truncated = startOffset > 0;
    if (truncated) {
      const nl = text.indexOf('\n');
      if (nl !== -1) {
        text = text.slice(nl + 1);
      }
    }
    return { text, truncated, fileSize };
  } catch {
    return { text: '', truncated: false, fileSize: 0 };
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
  }
}

function parseCodexRolloutTail(filePath) {
  const sizes = [CODEX_TAIL_INITIAL_BYTES, CODEX_TAIL_EXTENDED_BYTES, CODEX_MAX_FULL_READ_BYTES];
  let tokenInfo = null;
  let model = '';

  for (const size of sizes) {
    const { text, truncated, fileSize } = readTailChunk(filePath, size);
    if (!text) break;

    const lines = text.split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim();
      if (!line) continue;
      // Fast pre-check before JSON.parse
      const mayHaveToken = !tokenInfo && line.includes('"token_count"');
      const mayHaveModel = !model && line.includes('"turn_context"');
      if (!mayHaveToken && !mayHaveModel) continue;

      let record;
      try {
        record = JSON.parse(line);
      } catch {
        continue;
      }

      if (
        !tokenInfo &&
        record.type === 'event_msg' &&
        record.payload?.type === 'token_count' &&
        record.payload?.info != null
      ) {
        tokenInfo = record.payload.info;
      }
      if (!model && record.type === 'turn_context' && record.payload?.model) {
        model = String(record.payload.model);
      }

      if (tokenInfo && model) {
        return { tokenInfo, model };
      }
    }

    // Stop if we already read the entire file or already found tokenInfo (model can fallback to DB)
    if (!truncated || fileSize <= size) break;
    if (tokenInfo && size >= CODEX_TAIL_EXTENDED_BYTES) break;
  }

  return { tokenInfo, model };
}

function isCodexRolloutSubagent(filePath) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.allocUnsafe(8192);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    if (n <= 0) return false;
    const firstChunk = buf.toString('utf8', 0, n);
    const nl = firstChunk.indexOf('\n');
    const firstLine = (nl >= 0 ? firstChunk.slice(0, nl) : firstChunk).trim();
    if (!firstLine) return false;
    const record = JSON.parse(firstLine);
    if (record.type === 'session_meta' && record.payload) {
      const src = record.payload.source;
      if (src && typeof src === 'object') return true;
      if (typeof src === 'string' && src.trim().startsWith('{')) return true;
    }
    return false;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
  }
}

function extractSessionIdFromRolloutPath(filePath) {
  const base = path.basename(filePath || '', '.jsonl');
  const uuidMatch = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(base);
  return uuidMatch ? uuidMatch[1] : base;
}

function findLatestCodexMainThread(codexRoot) {
  const stateDbPath = findLatestCodexStateDb(codexRoot);
  if (stateDbPath) {
    let db;
    try {
      db = new DatabaseSync(stateDbPath, { readOnly: true });
      let rows = [];
      try {
        rows = db
          .prepare(
            'SELECT id, rollout_path, updated_at_ms, source, thread_source, model FROM threads ORDER BY updated_at_ms DESC LIMIT 20'
          )
          .all();
      } catch {
        try {
          rows = db
            .prepare(
              'SELECT id, rollout_path, updated_at_ms, source, thread_source FROM threads ORDER BY updated_at_ms DESC LIMIT 20'
            )
            .all();
        } catch {
          rows = db
            .prepare(
              'SELECT id, rollout_path, updated_at, source FROM threads ORDER BY updated_at DESC LIMIT 20'
            )
            .all();
        }
      }

      for (const row of rows) {
        if (!row) continue;
        if (row.thread_source != null && String(row.thread_source) !== 'user') continue;
        if (typeof row.source === 'string' && row.source.trim().startsWith('{')) continue;

        const rolloutPath = row.rollout_path ? String(row.rollout_path) : '';
        if (!rolloutPath || safeStatMtimeMs(rolloutPath) <= 0) continue;

        return {
          sessionId: String(row.id || extractSessionIdFromRolloutPath(rolloutPath)),
          rolloutPath,
          dbModel: row.model ? String(row.model) : '',
        };
      }
    } catch {
      // Fallback to sessions directory scanning below
    } finally {
      if (db) {
        try {
          db.close();
        } catch {}
      }
    }
  }

  // Fallback: scan ~/.codex/sessions/
  const rollouts = listNewestCodexSessionRollouts(codexRoot, 20);
  for (const item of rollouts) {
    if (isCodexRolloutSubagent(item.path)) continue;
    return {
      sessionId: extractSessionIdFromRolloutPath(item.path),
      rolloutPath: item.path,
      dbModel: '',
    };
  }

  return null;
}

function readCodexContext(options = {}) {
  const home = options.home || os.homedir();
  const codexRoot = options.codexRoot || process.env.CODEX_HOME || path.join(home, '.codex');

  const thread = findLatestCodexMainThread(codexRoot);
  if (!thread) return null;

  const { tokenInfo, model: rolloutModel } = parseCodexRolloutTail(thread.rolloutPath);
  const model = rolloutModel || thread.dbModel || '';

  const usedTokens = Number(tokenInfo?.last_token_usage?.total_tokens ?? 0);
  let limitTokens = Number(tokenInfo?.model_context_window ?? 0);
  if (limitTokens <= 0 && model) {
    limitTokens = lookupCodexModelLimit(codexRoot, model);
  }

  const percent = limitTokens > 0 ? Math.min(100, (usedTokens / limitTokens) * 100) : null;

  return {
    client: 'codex',
    sessionId: thread.sessionId,
    model,
    usedTokens,
    limitTokens,
    percent,
    updatedAt: Date.now(),
  };
}

// ---------------------------------------------------------------------------
// 4. buildSingleClientBubbleLayout
// ---------------------------------------------------------------------------

function buildSingleClientBubbleLayout(client) {
  const isCodex = client === 'codex';
  const provider = isCodex ? 'codex' : 'antigravity';
  const windowKey = isCodex ? 'primary' : 'exact|session|Gemini 5-hour';

  return {
    version: 3,
    items: [
      {
        id: 'active-tool',
        type: 'plugin',
        style: 'plugin',
        ref: 'custom-task-speed/bubble-icon',
      },
      {
        id: 'active-quota',
        type: 'stack',
        style: 'doubleInfo',
        metric: 'mixed',
        icon: 'none',
        fontStyle: 'normal',
        alignment: 'left',
        alignmentCustomized: false,
        rows: [
          {
            provider,
            accountMode: 'lowest',
            accountKey: '',
            window: windowKey,
            valueMode: 'remaining',
            metric: 'percent',
            period: 'today',
          },
          {
            provider,
            accountMode: 'lowest',
            accountKey: '',
            window: windowKey,
            valueMode: 'remaining',
            metric: 'reset',
            period: 'today',
          },
        ],
      },
      {
        id: 'sep-ctx',
        type: 'spacer',
        style: 'separatorDot',
        variant: 'dot',
        size: 'wide',
      },
      {
        id: 'active-context',
        type: 'plugin',
        style: 'plugin',
        ref: 'custom-task-speed/bubble-context',
      },
      {
        id: 'sep-speed',
        type: 'spacer',
        style: 'separatorDot',
        variant: 'dot',
        size: 'wide',
      },
      {
        id: 'active-speed',
        type: 'text',
        style: 'liveTokenRate',
        metric: 'liveTokenRate',
        rateMode: 'speed',
        rateScope: 'device',
        fontStyle: 'normal',
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// 5. readLastActiveState / writeLastActiveState
// ---------------------------------------------------------------------------

function readLastActiveState(dataDirectory) {
  if (!dataDirectory || typeof dataDirectory !== 'string') return null;
  try {
    const filePath = path.join(dataDirectory, LAST_ACTIVE_FILENAME);
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    const client = typeof parsed === 'string' ? parsed : parsed?.lastActive;
    if (client === 'antigravity' || client === 'codex') {
      return client;
    }
    return null;
  } catch {
    return null;
  }
}

function writeLastActiveState(dataDirectory, client) {
  if (!dataDirectory || typeof dataDirectory !== 'string') return false;
  if (client !== 'antigravity' && client !== 'codex') return false;
  try {
    fs.mkdirSync(dataDirectory, { recursive: true });
    const filePath = path.join(dataDirectory, LAST_ACTIVE_FILENAME);
    const payload = JSON.stringify({ lastActive: client, updatedAt: Date.now() }, null, 2);
    fs.writeFileSync(filePath, payload, 'utf8');
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  detectActiveClient,
  readAntigravityContext,
  readCodexContext,
  buildSingleClientBubbleLayout,
  readLastActiveState,
  writeLastActiveState,
};
