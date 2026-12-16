'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const TITLE_MAX_CODE_POINTS = 96;
const cache = { stamp: '', names: {} };

function cleanTitle(value) {
  if (typeof value !== 'string') return '';
  return [...value.replace(/\s+/g, ' ').trim()].slice(0, TITLE_MAX_CODE_POINTS).join('');
}

function fileStamp(filePath) {
  try {
    const stat = fs.statSync(filePath);
    return `${stat.size}:${stat.mtimeMs}`;
  } catch (error) {
    return error?.code === 'ENOENT' ? '' : null;
  }
}

function databaseStamp(dbPath) {
  const main = fileStamp(dbPath);
  return main ? `${main}|${fileStamp(`${dbPath}-wal`)}` : main;
}

function candidateSummaryDbs() {
  const home = os.homedir();
  const candidates = [];
  for (const envKey of ['ANTIGRAVITY_HOME', 'ANTIGRAVITY_DATA_DIR']) {
    const v = typeof process.env[envKey] === 'string' ? process.env[envKey].trim() : '';
    if (v) candidates.push(path.join(v, 'conversation_summaries.db'));
  }
  candidates.push(
    path.join(home, '.gemini', 'antigravity', 'conversation_summaries.db'),
    path.join(home, '.antigravity', 'conversation_summaries.db')
  );
  return [...new Set(candidates)];
}

function readProtobufFields(buf) {
  const out = [];
  if (!buf || buf.length === 0) return out;
  const bytes = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  let i = 0;
  while (i < bytes.length) {
    let tag = 0n;
    let shift = 0n;
    while (i < bytes.length) {
      const b = bytes[i++];
      tag |= BigInt(b & 0x7f) << shift;
      if (b < 0x80) break;
      shift += 7n;
      if (shift > 63n) return out;
    }
    const fieldNumber = Number(tag >> 3n);
    const wireType = Number(tag & 7n);
    if (wireType === 0) {
      let val = 0n;
      let s = 0n;
      while (i < bytes.length) {
        const b = bytes[i++];
        val |= BigInt(b & 0x7f) << s;
        if (b < 0x80) break;
        s += 7n;
        if (s > 63n) return out;
      }
      out.push([fieldNumber, wireType, val]);
    } else if (wireType === 1) {
      if (i + 8 > bytes.length) break;
      out.push([fieldNumber, wireType, bytes.subarray(i, i + 8)]);
      i += 8;
    } else if (wireType === 2) {
      let len = 0;
      let s = 0;
      while (i < bytes.length) {
        const b = bytes[i++];
        len |= (b & 0x7f) << s;
        if (b < 0x80) break;
        s += 7;
        if (s > 28) return out;
      }
      if (len < 0 || i + len > bytes.length) break;
      out.push([fieldNumber, wireType, bytes.subarray(i, i + len)]);
      i += len;
    } else if (wireType === 5) {
      if (i + 4 > bytes.length) break;
      out.push([fieldNumber, wireType, bytes.subarray(i, i + 4)]);
      i += 4;
    } else {
      break;
    }
  }
  return out;
}

function extractRoleFromRawSummary(raw) {
  if (!raw) return '';
  for (const [fn, wt, val] of readProtobufFields(raw)) {
    if (fn !== 17 || wt !== 2) continue;
    for (const [fn2, wt2, val2] of readProtobufFields(val)) {
      if (fn2 !== 8 || wt2 !== 2) continue;
      for (const [fn3, wt3, val3] of readProtobufFields(val2)) {
        if (fn3 === 2 && wt3 === 2) {
          const decoded = cleanTitle(val3.toString('utf8'));
          if (decoded) return decoded;
        }
      }
    }
  }
  return '';
}

function readSubagentNames() {
  const candidates = candidateSummaryDbs();
  const stamps = [];
  const existing = [];
  for (const dbPath of candidates) {
    const st = databaseStamp(dbPath);
    if (st) {
      stamps.push(`${dbPath}=${st}`);
      existing.push(dbPath);
    }
  }
  const combinedStamp = stamps.join('||');
  if (combinedStamp && combinedStamp === cache.stamp) {
    return cache.names;
  }

  const names = Object.create(null);
  for (const dbPath of existing) {
    let db;
    try {
      db = new DatabaseSync(dbPath, { readOnly: true });
      try { db.exec('PRAGMA busy_timeout = 250'); } catch (_) {}
      const cols = new Set(
        db.prepare('PRAGMA table_info(conversation_summaries)').all().map((c) => String(c.name))
      );
      if (!cols.has('conversation_id') || !cols.has('raw_summary')) continue;

      const selectCols = ['conversation_id', 'raw_summary'];
      if (cols.has('title')) selectCols.push('title');
      if (cols.has('preview')) selectCols.push('preview');
      if (cols.has('agent_name')) selectCols.push('agent_name');
      if (cols.has('parent_conversation_id')) selectCols.push('parent_conversation_id');

      const whereParts = [];
      if (cols.has('parent_conversation_id')) whereParts.push("parent_conversation_id != ''");
      if (cols.has('agent_name')) whereParts.push("agent_name != ''");
      const whereClause = whereParts.length ? `WHERE ${whereParts.join(' OR ')}` : '';

      const rows = db.prepare(`SELECT ${selectCols.join(', ')} FROM conversation_summaries ${whereClause}`).all();
      for (const row of rows) {
        const id = typeof row.conversation_id === 'string' ? row.conversation_id.trim() : '';
        if (!id) continue;
        const existingTitle = cleanTitle(row.title) || cleanTitle(row.preview);
        if (existingTitle) continue;
        const role = extractRoleFromRawSummary(row.raw_summary);
        if (role && !names[id]) {
          names[id] = role;
        }
      }
    } catch (_) {
      // Ignore transient read locks or schema mismatches
    } finally {
      if (db) {
        try { db.close(); } catch (_) {}
      }
    }
  }

  cache.stamp = combinedStamp;
  cache.names = names;
  return names;
}

module.exports = { readSubagentNames, extractRoleFromRawSummary };
