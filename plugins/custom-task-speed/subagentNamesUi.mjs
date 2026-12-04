const UUID_RE = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;

function extractAntigravitySessionId(row) {
  const key = String(row?.dataset?.key || '');
  if (!key) return '';
  if (key.startsWith('subagents:')) return '';
  const match = key.match(UUID_RE);
  if (match) return match[1].toLowerCase();
  const detail = String(row.querySelector('.row-detail')?.textContent || '');
  const detailMatch = detail.match(UUID_RE);
  return detailMatch ? detailMatch[1].toLowerCase() : '';
}

function setElementText(el, nextText) {
  if (!el || !nextText) return false;
  const content = el.querySelector('.overflow-text-content') || el;
  if (content.textContent === nextText) return false;
  content.textContent = nextText;
  return true;
}

export function createSubagentNameDecorator(ctx) {
  let names = Object.create(null);
  let lastFetchAt = 0;
  let fetchInFlight = null;
  const triedUnknownIds = new Set();

  async function refreshNames(force = false) {
    const now = Date.now();
    if (!force && now - lastFetchAt < 2500) return names;
    if (fetchInFlight) return fetchInFlight;
    fetchInFlight = (async () => {
      try {
        const res = await ctx.backend.call('getSubagentNames', {});
        if (res && res.names && typeof res.names === 'object') {
          const normalized = Object.create(null);
          for (const [k, v] of Object.entries(res.names)) {
            if (typeof v === 'string' && v.trim()) normalized[k.toLowerCase()] = v.trim();
          }
          names = normalized;
          lastFetchAt = Date.now();
        }
      } catch (_) {
        // Keep last good map
      } finally {
        fetchInFlight = null;
      }
      return names;
    })();
    return fetchInFlight;
  }

  function applyToRoot(native, sessionContext) {
    let sawNewUnknown = false;
    const scope = native && native.isConnected ? native : document;
    const rows = scope.querySelectorAll('.row[data-client="antigravity"]');

    for (const row of rows) {
      const id = extractAntigravitySessionId(row);
      if (!id) continue;
      const roleName = names[id];
      if (!roleName) {
        if (!triedUnknownIds.has(id)) {
          triedUnknownIds.add(id);
          sawNewUnknown = true;
        }
        continue;
      }

      const titleEl = row.querySelector('.row-title');
      if (titleEl) setElementText(titleEl, roleName);
      if (row.dataset.name !== roleName) row.dataset.name = roleName;

      try {
        const domRec = window.TokenMonitorDomReconcile;
        if (domRec && typeof domRec.data === 'function') {
          const payload = domRec.data(row);
          if (payload && typeof payload === 'object') {
            if ('title' in payload && payload.title !== roleName) payload.title = roleName;
            if (payload.row && typeof payload.row === 'object' && payload.row.name !== roleName) {
              payload.row.name = roleName;
            }
          }
        }
      } catch (_) {}
    }

    const openSession = sessionContext?.session;
    if (openSession && openSession.client === 'antigravity' && openSession.sessionId) {
      const sid = String(openSession.sessionId).toLowerCase();
      const roleName = names[sid];
      if (roleName) {
        const heading = document.querySelector('#session-detail-head .detail-heading');
        if (heading) setElementText(heading, roleName);
      } else if (!triedUnknownIds.has(sid)) {
        triedUnknownIds.add(sid);
        sawNewUnknown = true;
      }
    }

    return sawNewUnknown;
  }

  function mount(container, initialContext) {
    let currentContext = initialContext || {};
    let disposed = false;
    let rafId = 0;
    let observer = null;
    let observedTarget = null;

    const marker = document.createElement('span');
    marker.className = 'tm-ag-subagent-decorator';
    marker.setAttribute('aria-hidden', 'true');
    container.replaceChildren(marker);

    function scheduleApply(forceFetch = false) {
      if (disposed) return;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(async () => {
        rafId = 0;
        if (disposed) return;
        const native = currentContext?.native;
        const sawUnknown = applyToRoot(native, currentContext);
        if (forceFetch || sawUnknown || lastFetchAt === 0) {
          await refreshNames(forceFetch || sawUnknown);
          if (!disposed) applyToRoot(currentContext?.native, currentContext);
        }
      });
    }

    function attachObserver(native) {
      if (!native || native === observedTarget) return;
      if (observer) observer.disconnect();
      observedTarget = native;
      observer = new MutationObserver(() => {
        if (!disposed) scheduleApply(false);
      });
      observer.observe(native, { childList: true, subtree: true });
    }

    attachObserver(currentContext?.native);
    if (lastFetchAt > 0) applyToRoot(currentContext?.native, currentContext);
    scheduleApply(lastFetchAt === 0);

    return {
      update(nextContext) {
        currentContext = nextContext || currentContext;
        attachObserver(currentContext?.native);
        if (lastFetchAt > 0) {
          const sawUnknown = applyToRoot(currentContext?.native, currentContext);
          if (sawUnknown) scheduleApply(true);
        } else {
          scheduleApply(false);
        }
      },
      dispose() {
        disposed = true;
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        if (observer) {
          observer.disconnect();
          observer = null;
        }
        observedTarget = null;
        marker.remove();
      }
    };
  }

  return { mount };
}
