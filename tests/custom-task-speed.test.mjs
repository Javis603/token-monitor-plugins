import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { packageChangelog, CHANGELOG_FILES } from '../scripts/changelog.mjs';
import { formatCompactTokens, formatContextLines } from '../plugins/custom-task-speed/contextBubbleUi.mjs';

const require = createRequire(import.meta.url);
const backend = require('../plugins/custom-task-speed/backend.cjs');
const contextMonitor = require('../plugins/custom-task-speed/contextMonitor.cjs');
const subagentNames = require('../plugins/custom-task-speed/subagentNames.cjs');

function encodeVarint(value) {
  let n = BigInt(value);
  const bytes = [];
  do {
    let byte = Number(n & 0x7fn);
    n >>= 7n;
    if (n > 0n) byte |= 0x80;
    bytes.push(byte);
  } while (n > 0n);
  return Buffer.from(bytes);
}

function protoVarintField(fieldNumber, value) {
  return Buffer.concat([encodeVarint((BigInt(fieldNumber) << 3n) | 0n), encodeVarint(value)]);
}

function protoBytesField(fieldNumber, payload) {
  const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
  return Buffer.concat([encodeVarint((BigInt(fieldNumber) << 3n) | 2n), encodeVarint(buf.length), buf]);
}

test('custom-task-speed manifest includes all localized README and CHANGELOG files', () => {
  const root = new URL('../plugins/custom-task-speed/', import.meta.url);
  const manifest = JSON.parse(fs.readFileSync(new URL('manifest.json', root), 'utf8'));
  assert.equal(manifest.id, 'custom-task-speed');
  assert.equal(manifest.tmApi, 1);
  assert.equal(manifest.defaults?.background, false);
  const files = Object.fromEntries(
    Object.values(CHANGELOG_FILES).map((name) => [name, fs.readFileSync(new URL(name, root))])
  );
  assert.equal(Object.keys(packageChangelog(files, manifest.version)).length, 6);
  for (const name of Object.values(CHANGELOG_FILES)) {
    const readme = name.replace('CHANGELOG', 'README');
    assert.ok(manifest.files.includes(readme), `missing ${readme} in manifest.files`);
    assert.ok(fs.existsSync(new URL(readme, root)), `missing ${readme} on disk`);
  }
});

test('parseCodexTasks computes completed task tokens, duration, models and speed', () => {
  const lines = [
    JSON.stringify({ type: 'session_meta', payload: { id: 'thread-1' } }),
    JSON.stringify({ type: 'turn_context', payload: { turn_id: 'turn-1', model: 'gpt-5.4' } }),
    JSON.stringify({ type: 'event_msg', timestamp: '2026-12-01T10:00:00.000Z', payload: { type: 'task_started', turn_id: 'turn-1' } }),
    JSON.stringify({ type: 'event_msg', timestamp: '2026-12-01T10:00:00.500Z', payload: { type: 'user_message', message: 'Summarize tests' } }),
    JSON.stringify({ type: 'event_msg', timestamp: '2026-12-01T10:00:05.000Z', payload: { type: 'token_count', info: { total_token_usage: { output_tokens: 500 } } } }),
    JSON.stringify({ type: 'event_msg', timestamp: '2026-12-01T10:00:10.000Z', payload: { type: 'task_complete', turn_id: 'turn-1', duration_ms: 10000 } })
  ].join('\n');

  const tasks = backend._test.parseCodexTasks(lines);
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].title, 'Summarize tests');
  assert.deepEqual(tasks[0].models, ['gpt-5.4']);
  const summary = backend._test.summarize(tasks);
  assert.equal(summary.measuredCount, 1);
  assert.equal(summary.outputTokens, 500);
  assert.equal(summary.durationMs, 10000);
  assert.equal(summary.speed, 50);
});

test('readAntigravityContext skips subagent databases and reads latest main context', (t) => {
  const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), 'cts-ag-'));
  t.after(() => fs.rmSync(tempHome, { recursive: true, force: true }));

  const convDir = path.join(tempHome, '.gemini', 'antigravity', 'conversations');
  fs.mkdirSync(convDir, { recursive: true });

  const mainDbPath = path.join(convDir, 'main-conv.db');
  const mainDb = new DatabaseSync(mainDbPath);
  mainDb.exec('CREATE TABLE trajectory_metadata_blob (id TEXT PRIMARY KEY, data BLOB)');
  mainDb.exec('CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB)');
  mainDb.prepare('INSERT INTO trajectory_metadata_blob (id, data) VALUES (?, ?)').run('main', Buffer.alloc(0));

  const cwm = Buffer.concat([protoVarintField(1, 250000), protoVarintField(4, 1000000)]);
  const chatStart = protoBytesField(10, cwm);
  const chat = Buffer.concat([protoBytesField(9, chatStart), protoBytesField(19, 'gemini-2.5-pro')]);
  const gen = protoBytesField(1, chat);
  mainDb.prepare('INSERT INTO gen_metadata (idx, data) VALUES (?, ?)').run(1, gen);
  mainDb.close();

  // Newer subagent database should be skipped because field 5 (parent_conversation_id) is set.
  const subDbPath = path.join(convDir, 'sub-conv.db');
  const subDb = new DatabaseSync(subDbPath);
  subDb.exec('CREATE TABLE trajectory_metadata_blob (id TEXT PRIMARY KEY, data BLOB)');
  subDb.exec('CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB)');
  subDb.prepare('INSERT INTO trajectory_metadata_blob (id, data) VALUES (?, ?)').run('main', protoBytesField(5, 'main-conv'));
  subDb.prepare('INSERT INTO gen_metadata (idx, data) VALUES (?, ?)').run(1, gen);
  subDb.close();
  const future = new Date(Date.now() + 5000);
  fs.utimesSync(subDbPath, future, future);

  const ctx = contextMonitor.readAntigravityContext({ home: tempHome });
  assert.equal(ctx.client, 'antigravity');
  assert.equal(ctx.conversationId, 'main-conv');
  assert.equal(ctx.model, 'gemini-2.5-pro');
  assert.equal(ctx.usedTokens, 250000);
  assert.equal(ctx.limitTokens, 1000000);
  assert.equal(ctx.percent, 25);
});

test('readCodexContext and detectActiveClient work on synthetic local Codex rollouts', (t) => {
  const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), 'cts-codex-'));
  t.after(() => fs.rmSync(tempHome, { recursive: true, force: true }));

  const codexRoot = path.join(tempHome, '.codex');
  const dayDir = path.join(codexRoot, 'sessions', '2026', '12', '01');
  fs.mkdirSync(dayDir, { recursive: true });
  const rollout = path.join(dayDir, 'rollout-11111111-2222-3333-4444-555555555555.jsonl');
  fs.writeFileSync(
    rollout,
    [
      JSON.stringify({ type: 'session_meta', payload: { id: '11111111-2222-3333-4444-555555555555', source: 'cli' } }),
      JSON.stringify({ type: 'turn_context', payload: { model: 'gpt-5.4' } }),
      JSON.stringify({
        type: 'event_msg',
        payload: {
          type: 'token_count',
          info: { last_token_usage: { total_tokens: 40000 }, model_context_window: 200000 }
        }
      })
    ].join('\n') + '\n',
    'utf8'
  );

  const detected = contextMonitor.detectActiveClient({ home: tempHome, codexRoot });
  assert.equal(detected.activeClient, 'codex');

  const ctx = contextMonitor.readCodexContext({ home: tempHome, codexRoot });
  assert.equal(ctx.client, 'codex');
  assert.equal(ctx.model, 'gpt-5.4');
  assert.equal(ctx.usedTokens, 40000);
  assert.equal(ctx.limitTokens, 200000);
  assert.equal(ctx.percent, 20);
});

test('extractRoleFromRawSummary decodes nested subagent role label', () => {
  const raw = protoBytesField(17, protoBytesField(8, protoBytesField(2, 'Codebase Researcher')));
  assert.equal(subagentNames.extractRoleFromRawSummary(raw), 'Codebase Researcher');
  assert.equal(subagentNames.extractRoleFromRawSummary(Buffer.alloc(0)), '');
});

test('contextBubbleUi formats compact token counts and warning levels', () => {
  assert.equal(formatCompactTokens(950), '950');
  assert.equal(formatCompactTokens(42500), '43k');
  assert.equal(formatCompactTokens(1048576), '1M');

  const normal = formatContextLines({ context: { usedTokens: 100000, limitTokens: 1000000, percent: 10 } });
  assert.equal(normal.level, 'normal');
  assert.equal(normal.topLine, '10%');
  assert.equal(normal.bottomLine, '100k/1M');

  const warn = formatContextLines({ context: { usedTokens: 75000, limitTokens: 100000, percent: 75 } });
  assert.equal(warn.level, 'warn');

  const critical = formatContextLines({ context: { usedTokens: 90000, limitTokens: 100000, percent: 90 } });
  assert.equal(critical.level, 'critical');
});

test('buildSingleClientBubbleLayout round-trips through layoutActiveProvider', () => {
  const agLayout = contextMonitor.buildSingleClientBubbleLayout('antigravity');
  const cxLayout = contextMonitor.buildSingleClientBubbleLayout('codex');
  assert.equal(backend._test.layoutActiveProvider(agLayout), 'antigravity');
  assert.equal(backend._test.layoutActiveProvider(cxLayout), 'codex');
});

test('backend respects opt-in autoSwitchBubbleLayout setting before modifying host settings', async (t) => {
  const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'cts-data-'));
  t.after(() => fs.rmSync(dataDirectory, { recursive: true, force: true }));

  const updates = [];
  const host = {
    async call(method, args) {
      if (method === 'settings.get') {
        return { schemaVersion: 1, revision: 1, values: { autoSwitchBubbleLayout: false } };
      }
      if (method === 'app.settings') return { floatingBubbleCustomLayout: null };
      if (method === 'app.updateSettings') {
        updates.push(args);
        return args;
      }
      return null;
    }
  };

  const instance = await backend.activate({ dataDirectory, host, publish() {}, log() {} });
  t.after(() => instance.dispose());

  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(updates.length, 0, 'must not overwrite Floating Bubble layout when opt-in setting is disabled');

  instance.update({ settings: { schemaVersion: 1, revision: 2, values: { autoSwitchBubbleLayout: true } } });
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(updates.length, 1, 'should apply Floating Bubble layout once user enables autoSwitchBubbleLayout');
  assert.equal(updates[0].floatingBubbleContent, 'custom');
});
