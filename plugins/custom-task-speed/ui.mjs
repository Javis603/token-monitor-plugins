import { renderContextTray } from './contextBubbleUi.mjs';
import { preloadBubbleIcons, renderActiveIconTray } from './bubbleIcons.mjs';
import { createSubagentNameDecorator } from './subagentNamesUi.mjs';

const STRINGS = {
  zh: {
    currentTask: '本轮任务',
    currentSession: '当前会话',
    allSessions: '全部会话',
    allModels: '全部模型',
    modelFilter: '按模型筛选',
    average: '任务平均输出速度',
    output: '输出 Token',
    elapsed: '执行耗时',
    tasks: '任务',
    note: '输出 Token ÷ 执行耗时，包含工具等待，不包含用户发下一条消息前的空闲时间。会话平均只汇总已结束的任务，缺少记录显示 —。',
    modelNote: '仅统计包含所选模型的任务；一个任务使用多个模型时，按完整任务统计。',
    loading: '正在读取本地任务记录…',
    failed: '暂时无法读取任务历史。',
    empty: '暂无可统计的任务记录。',
    untitled: '未命名会话',
    running: '进行中',
    failedTask: '失败',
    interrupted: '已中断',
    recorded: '已记录',
    notFound: '未找到本地记录'
  },
  zhTW: {
    currentTask: '本輪任務',
    currentSession: '目前對話',
    allSessions: '全部對話',
    allModels: '全部模型',
    modelFilter: '依模型篩選',
    average: '任務平均輸出速度',
    output: '輸出 Token',
    elapsed: '執行耗時',
    tasks: '任務',
    note: '輸出 Token ÷ 執行耗時，包含工具等待，不包含使用者送出下一則訊息前的閒置時間。對話平均只彙總已結束的任務，缺少記錄顯示 —。',
    modelNote: '僅統計包含所選模型的任務；單一任務使用多個模型時，依完整任務統計。',
    loading: '正在讀取本機任務記錄…',
    failed: '暫時無法讀取任務歷史。',
    empty: '尚無可統計的任務記錄。',
    untitled: '未命名對話',
    running: '進行中',
    failedTask: '失敗',
    interrupted: '已中斷',
    recorded: '已記錄',
    notFound: '找不到本機記錄'
  },
  en: {
    currentTask: 'Current task',
    currentSession: 'Current conversation',
    allSessions: 'All conversations',
    allModels: 'All models',
    modelFilter: 'Filter by model',
    average: 'Average task output speed',
    output: 'Output tokens',
    elapsed: 'Execution time',
    tasks: 'Tasks',
    note: 'Output tokens ÷ execution time, including tool waits. User idle time is excluded. Conversation averages use finished tasks only. Missing records show —.',
    modelNote: 'Includes tasks using the selected model. Tasks using multiple models retain their full execution time.',
    loading: 'Reading local task history…',
    failed: 'Unable to read task history.',
    empty: 'No measured tasks yet.',
    untitled: 'Untitled conversation',
    running: 'Running',
    failedTask: 'Failed',
    interrupted: 'Interrupted',
    recorded: 'Recorded',
    notFound: 'No local record'
  }
};

function getDict() {
  const lang = (document.documentElement.lang || navigator.language || 'en').toLowerCase();
  if (lang.startsWith('zh-tw') || lang.startsWith('zh-hk') || lang.startsWith('zh-mo') || lang.includes('hant')) {
    return STRINGS.zhTW;
  }
  return lang.startsWith('zh') ? STRINGS.zh : STRINGS.en;
}

function clipText(str, max = 56) {
  const s = String(str || '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function formatCompact(n) {
  const num = Number(n || 0);
  if (!Number.isFinite(num)) return '—';
  if (num >= 1e6) return `${(num / 1e6).toFixed(2)}M`;
  if (num >= 1e3) return `${(num / 1e3).toFixed(1)}k`;
  return String(Math.round(num));
}

function formatSpeed(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '— tok/s';
  return `${Number(value).toLocaleString(undefined, { maximumFractionDigits: 1 })} tok/s`;
}

function formatDuration(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  const seconds = Math.floor(Math.max(0, Number(value)) / 1000);
  return seconds >= 3600
    ? `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`
    : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function drawCodexBadge(ctx2d, x, y, size) {
  const r = size / 2;
  const cx = x + r;
  const cy = y + r;
  ctx2d.save();
  ctx2d.beginPath();
  ctx2d.arc(cx, cy, r, 0, Math.PI * 2);
  ctx2d.fillStyle = '#ffffff';
  ctx2d.fill();

  ctx2d.strokeStyle = '#111111';
  ctx2d.lineWidth = Math.max(1.2, size * 0.11);
  ctx2d.lineCap = 'round';
  const petalR = r * 0.42;
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const px = cx + Math.cos(a) * (r * 0.34);
    const py = cy + Math.sin(a) * (r * 0.34);
    ctx2d.beginPath();
    ctx2d.arc(px, py, petalR * 0.65, a - 1.1, a + 1.4);
    ctx2d.stroke();
  }
  ctx2d.restore();
}

function drawAntigravityBadge(ctx2d, x, y, size) {
  const r = size / 2;
  const cx = x + r;
  ctx2d.save();
  ctx2d.fillStyle = '#ffffff';
  ctx2d.beginPath();
  ctx2d.moveTo(cx, y + size * 0.08);
  ctx2d.lineTo(x + size * 0.88, y + size * 0.86);
  ctx2d.lineTo(x + size * 0.66, y + size * 0.86);
  ctx2d.lineTo(cx, y + size * 0.44);
  ctx2d.lineTo(x + size * 0.34, y + size * 0.86);
  ctx2d.lineTo(x + size * 0.12, y + size * 0.86);
  ctx2d.closePath();
  ctx2d.fill();
  ctx2d.restore();
}

function dataSignature(d) {
  if (!d) return 'null';
  const top = d.sessions?.[0];
  return [
    d.sessions?.length || 0,
    d.overall?.taskCount || 0,
    d.overall?.measuredCount || 0,
    Math.round(d.overall?.outputTokens || 0),
    Math.round((d.overall?.durationMs || 0) / 1000),
    top?.key || '',
    top?.taskCount || 0,
    Math.round(top?.outputTokens || 0),
    Math.round((top?.tasks?.[0]?.durationMs || 0) / 1000)
  ].join('|');
}

export function activate(ctx) {
  let latestSummary = null;
  preloadBubbleIcons((name) => (typeof ctx.asset === 'function' ? ctx.asset(name) : name));
  const subagentDecorator = createSubagentNameDecorator(ctx);
  const unsubBackend = ctx.backend?.subscribe?.((value) => {
    if (value && typeof value === 'object') latestSummary = value;
  });

  function renderTray(canvas, context) {
    const viewId = context?.viewId || 'bubble-combined';
    if (viewId === 'bubble-icon') {
      renderActiveIconTray(canvas, context, latestSummary);
      return;
    }
    if (viewId === 'bubble-context') {
      renderContextTray(canvas, context, latestSummary);
      return;
    }
    const h = Math.max(16, Number(context?.height) || 24);
    const summary = context?.data || latestSummary || {};
    const fontSize = Math.max(11, Math.round(h * 0.54));
    const iconSize = Math.max(12, Math.round(h * 0.62));
    const padX = Math.max(3, Math.round(h * 0.14));
    const gap = Math.max(4, Math.round(h * 0.2));

    const ctx2d = canvas.getContext('2d');
    const font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx2d.font = font;

    const segments = [];
    if (viewId === 'bubble-codex' || viewId === 'bubble-combined') {
      segments.push({ kind: 'codex', text: formatSpeed(summary?.codex?.speed) });
    }
    if (viewId === 'bubble-antigravity' || viewId === 'bubble-combined') {
      segments.push({ kind: 'antigravity', text: formatSpeed(summary?.antigravity?.speed) });
    }

    const sep = '·';
    const sepWidth = ctx2d.measureText(sep).width + gap * 2;
    let totalWidth = padX * 2;
    for (let i = 0; i < segments.length; i++) {
      if (i > 0) totalWidth += sepWidth;
      totalWidth += iconSize + gap + Math.ceil(ctx2d.measureText(segments[i].text).width);
    }

    canvas.width = Math.max(h, Math.ceil(totalWidth));
    canvas.height = h;

    ctx2d.clearRect(0, 0, canvas.width, canvas.height);
    ctx2d.font = font;
    ctx2d.textBaseline = 'middle';
    ctx2d.fillStyle = '#ffffff';

    let cursorX = padX;
    const midY = h / 2;
    const iconY = (h - iconSize) / 2;

    for (let i = 0; i < segments.length; i++) {
      if (i > 0) {
        cursorX += gap;
        ctx2d.fillStyle = 'rgba(255, 255, 255, 0.75)';
        ctx2d.fillText(sep, cursorX, midY + 0.5);
        cursorX += ctx2d.measureText(sep).width + gap;
        ctx2d.fillStyle = '#ffffff';
      }
      const seg = segments[i];
      if (seg.kind === 'codex') drawCodexBadge(ctx2d, cursorX, iconY, iconSize);
      else drawAntigravityBadge(ctx2d, cursorX, iconY, iconSize);
      cursorX += iconSize + gap;
      ctx2d.fillStyle = '#ffffff';
      ctx2d.fillText(seg.text, cursorX, midY + 0.5);
      cursorX += Math.ceil(ctx2d.measureText(seg.text).width);
    }
  }

  function mount(container, initialContext) {
    if (
      initialContext?.target === 'main.session.content' ||
      initialContext?.viewId === 'subagent-name-decorator' ||
      initialContext?.descriptor?.id === 'subagent-name-decorator'
    ) {
      return subagentDecorator.mount(container, initialContext);
    }
    let scope = 'session';
    let selected = '';
    let selectedModel = '';
    let data = null;
    let lastSig = '';
    let busy = false;
    let error = false;
    let visible = initialContext?.visible !== false;
    let timer = null;
    let disposed = false;

    const root = document.createElement('div');
    root.className = 'tm-custom-task-speed-panel';
    container.append(root);

    const el = (tag, className, text) => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    };

    function isUserInteractingWithSelect() {
      if (root.querySelector('[aria-expanded="true"]')) return true;
      const active = document.activeElement;
      return Boolean(active && root.contains(active) && active.tagName === 'SELECT');
    }

    function rowNode(title, subtitle, value, onClick) {
      const row = el('div', 'tm-cts-row');
      const label = el('div', 'tm-cts-row-label');
      label.append(el('div', 'tm-cts-row-title', title), el('div', 'tm-cts-row-sub', subtitle));
      row.append(label, el('div', 'tm-cts-row-val', formatSpeed(value)));
      if (onClick) {
        row.tabIndex = 0;
        row.setAttribute('role', 'button');
        row.addEventListener('click', onClick);
        row.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            onClick();
          }
        });
      }
      return row;
    }

    function draw(force = false) {
      if (disposed || !visible) return;
      if (!force && isUserInteractingWithSelect()) return;
      const t = getDict();
      root.replaceChildren();

      const tabs = el('div', 'tm-cts-tabs');
      for (const [id, key] of [['task', 'currentTask'], ['session', 'currentSession'], ['all', 'allSessions']]) {
        const btn = el('button', `tm-cts-tab${scope === id ? ' is-active' : ''}`, t[key]);
        btn.type = 'button';
        btn.setAttribute('aria-pressed', String(scope === id));
        btn.addEventListener('click', () => {
          scope = id;
          draw(true);
        });
        tabs.append(btn);
      }
      root.append(tabs);

      if (!data) {
        root.append(el('div', 'tm-cts-note', error ? t.failed : t.loading));
        return;
      }

      if (scope === 'all') {
        const picker = el('select', 'tm-cts-select');
        picker.setAttribute('aria-label', t.modelFilter);
        const models = Object.keys(data.byModel || {}).filter(Boolean).sort();
        if (selectedModel && !models.includes(selectedModel)) selectedModel = '';
        for (const id of ['', ...models]) {
          const opt = el('option', '', id || t.allModels);
          opt.value = id;
          opt.selected = id === selectedModel;
          picker.append(opt);
        }
        picker.addEventListener('change', () => {
          selectedModel = picker.value;
          picker.blur();
          draw(true);
        });
        root.append(picker);
      }

      const filtered = scope === 'all' && selectedModel
        ? data.byModel?.[selectedModel] || { sessions: [], overall: { speed: null, outputTokens: 0, durationMs: 0, measuredCount: 0, taskCount: 0 } }
        : data;
      const sessions = scope === 'all' ? filtered.sessions : data.sessions;
      if (!sessions.some((s) => s.key === selected)) selected = sessions[0]?.key || '';
      const session = sessions.find((s) => s.key === selected);

      if (scope !== 'all') {
        const picker = el('select', 'tm-cts-select');
        picker.setAttribute('aria-label', t.currentSession);
        for (const entry of sessions) {
          const prefix = entry.client === 'codex' ? 'Codex' : 'Antigravity';
          const opt = el('option', '', `${prefix} · ${clipText(entry.title || t.untitled, 54)}`);
          opt.value = entry.key;
          opt.selected = entry.key === selected;
          picker.append(opt);
        }
        picker.addEventListener('change', () => {
          selected = picker.value;
          picker.blur();
          draw(true);
        });
        root.append(picker);
      }

      const tasks = [...(session?.tasks || [])].sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
      const current = tasks[0];
      const summary = scope === 'all'
        ? filtered.overall
        : scope === 'session'
          ? session
          : current
            ? {
                speed: current.speed,
                durationMs: current.durationMs,
                outputTokens: current.outputTokens,
                taskCount: 1,
                measuredCount: current.speed === null ? 0 : 1
              }
            : null;

      if (!summary) {
        root.append(el('div', 'tm-cts-note', t.empty));
        return;
      }

      const headline = el('div', 'tm-cts-headline');
      headline.append(el('strong', '', formatSpeed(summary.speed)), el('span', 'tm-cts-sub', t.average));
      root.append(headline);

      const stats = el('div', 'tm-cts-stats');
      for (const [label, val] of [
        [t.output, summary.measuredCount > 0 ? formatCompact(summary.outputTokens || 0) : '—'],
        [t.elapsed, formatDuration(summary.durationMs)],
        [t.tasks, `${summary.measuredCount || 0}/${summary.taskCount || 0}`]
      ]) {
        const card = el('div', 'tm-cts-stat-card');
        card.append(el('span', 'tm-cts-stat-v', val), el('span', 'tm-cts-stat-k', label));
        stats.append(card);
      }
      root.append(stats, el('div', 'tm-cts-note', t.note));
      if (scope === 'all' && selectedModel && sessions.some((e) => e.tasks.some((tk) => (tk.models || []).length > 1))) {
        root.append(el('div', 'tm-cts-note', t.modelNote));
      }

      const list = el('div', 'tm-cts-list');
      if (scope === 'all') {
        if (!sessions.length) list.append(el('div', 'tm-cts-note', t.empty));
        for (const entry of sessions) {
          list.append(rowNode(
            entry.title || t.untitled,
            `${entry.client === 'codex' ? 'Codex' : 'Antigravity'} · ${entry.taskCount > 0 ? `${entry.taskCount} ${t.tasks}` : t.notFound}`,
            entry.speed,
            () => {
              selected = entry.key;
              scope = 'session';
              draw(true);
            }
          ));
        }
      } else {
        const items = scope === 'task' ? (current ? [current] : []) : tasks;
        if (!items.length) list.append(el('div', 'tm-cts-note', t.empty));
        for (const [idx, task] of items.entries()) {
          const date = task.startedAt
            ? new Date(task.startedAt).toLocaleString(undefined, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
            : '';
          const statusKey = task.status === 'running' ? 'running' : task.status === 'failed' ? 'failedTask' : task.status === 'interrupted' ? 'interrupted' : 'recorded';
          list.append(rowNode(
            task.title || `${t.currentTask} ${idx + 1}`,
            `${date} · ${t[statusKey]} · ${formatDuration(task.durationMs)} · ${task.tokensAvailable ? formatCompact(task.outputTokens) : '—'} tok`,
            task.speed
          ));
        }
      }
      root.append(list);
    }

    async function refresh(forceDraw = false) {
      if (disposed || !visible || busy) return;
      busy = true;
      try {
        const next = await ctx.backend.call('getTaskSpeedStats', {});
        const nextSig = dataSignature(next);
        const changed = nextSig !== lastSig || !data;
        data = next;
        lastSig = nextSig;
        error = false;
        if (changed || forceDraw) draw(false);
      } catch (_) {
        error = true;
        if (!data) draw(false);
      } finally {
        busy = false;
      }
    }

    function startPolling() {
      if (timer) clearInterval(timer);
      timer = setInterval(() => {
        if (visible && !disposed) void refresh(false);
      }, 6000);
    }

    draw(true);
    void refresh(true);
    startPolling();

    return {
      update(next) {
        const wasVisible = visible;
        visible = next?.visible !== false;
        if (visible) {
          if (!wasVisible) draw(false);
          void refresh(false);
        }
      },
      dispose() {
        disposed = true;
        if (timer) {
          clearInterval(timer);
          timer = null;
        }
        root.remove();
      }
    };
  }

  return {
    mount,
    renderTray,
    dispose() {
      if (typeof unsubBackend === 'function') unsubBackend();
    }
  };
}
