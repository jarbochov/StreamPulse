'use strict';

import { api, esc, toast } from '../shared/client-core.js';
import { OP_ICONS } from './operator-icons.js';
import { registerCardType, registerOperatorModule } from './operator-registry.js';

const PREFS_KEY = 'streampulse_op_chatlog_prefs';
const LIMITS = [25, 60, 100, 150];
const DEFAULT_PREFS = { scale: 100, limit: 60, showTime: true, showPlatform: true };

const CHAT_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
const PIN_ICON = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>';
const CLIP_ICON = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z"/><path d="m6.2 5.3 3.1 3.9"/><path d="m12.4 3.4 3.1 4"/><path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>';

const PLATFORM_LABELS = {
    twitch: 'TW',
    youtube: 'YT',
    kick: 'KK',
    tiktok: 'TT',
    discord: 'DC',
    trovo: 'TV'
};

function highlightKey(item) {
    return `${item.ts}::${String(item.user || '').toLowerCase()}`;
}

function loadPrefs(override = {}) {
    let saved = {};
    try {
        const raw = localStorage.getItem(PREFS_KEY);
        if (raw) saved = JSON.parse(raw) || {};
    } catch { /* Optional storage. */ }
    const merged = { ...DEFAULT_PREFS, ...saved, ...override };
    const scale = Math.max(70, Math.min(180, Math.round(Number(merged.scale) || 100)));
    const limit = LIMITS.includes(Number(merged.limit)) ? Number(merged.limit) : 60;
    return {
        scale,
        limit,
        showTime: merged.showTime !== false,
        showPlatform: merged.showPlatform !== false
    };
}

function savePrefs(prefs) {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* Optional storage. */ }
}

function formatTime(ts) {
    const num = Number(ts);
    if (!Number.isFinite(num) || num <= 0) return '';
    return new Date(num).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function normalizeEntry(entry) {
    if (!entry || typeof entry !== 'object') return null;
    const user = String(entry.user || entry.chatname || '').trim().slice(0, 80);
    const message = String(entry.message || '').trim().slice(0, 600);
    if (!user && !message) return null;
    return {
        ts: Number(entry.ts) || Date.now(),
        user: user || 'System',
        message,
        type: String(entry.type || '').trim().toLowerCase(),
        event: entry.event ? String(entry.event) : '',
        donation: entry.donation ? String(entry.donation) : '',
        membership: entry.membership ? String(entry.membership) : ''
    };
}

function buildRowElement(item, prefs, pinnedKeys) {
    const key = highlightKey(item);
    const isPinned = pinnedKeys.has(key);
    const row = document.createElement('div');
    row.className = 'op-chatlog-row';
    if (item.event) row.classList.add('is-event');
    if (item.donation) row.classList.add('is-donation');
    if (isPinned) row.classList.add('is-pinned');
    row.dataset.msgKey = key;

    if (prefs.showTime) {
        const timeEl = document.createElement('span');
        timeEl.className = 'op-chatlog-time';
        timeEl.textContent = formatTime(item.ts);
        row.appendChild(timeEl);
    }

    if (prefs.showPlatform && item.type) {
        const badge = document.createElement('span');
        badge.className = `op-chatlog-plat is-${item.type.replace(/[^a-z0-9]/g, '') || 'other'}`;
        badge.textContent = PLATFORM_LABELS[item.type] || item.type.slice(0, 2).toUpperCase();
        badge.title = item.type;
        row.appendChild(badge);
    }

    const userEl = document.createElement('span');
    userEl.className = 'op-chatlog-user';
    userEl.textContent = item.user;
    row.appendChild(userEl);

    const msgEl = document.createElement('span');
    msgEl.className = 'op-chatlog-msg';
    msgEl.textContent = item.message || (item.event ? `[${item.event}]` : '');
    row.appendChild(msgEl);

    const actions = document.createElement('span');
    actions.className = 'op-chatlog-row-actions';
    actions.innerHTML = `<button type="button" class="op-chatlog-act${isPinned ? ' is-active' : ''}" data-row-act="pin" aria-pressed="${isPinned}" title="${isPinned ? 'Unpin highlight' : 'Pin to highlights'}">${PIN_ICON}</button><button type="button" class="op-chatlog-act" data-row-act="clip" title="Mark clip candidate at this message">${CLIP_ICON}</button>`;
    row.appendChild(actions);

    return row;
}

function createChatLogView(container, { fullHeight = false, config = {} } = {}) {
    let prefs = loadPrefs(config);
    let entries = [];
    let pending = [];
    let rafId = 0;
    let paused = false;
    let disposed = false;
    let unreadWhilePaused = 0;
    let filterText = '';
    let filterPlatform = '';
    const pinnedKeys = new Set();

    const matchesFilter = (item) => {
        if (filterPlatform && item.type !== filterPlatform) return false;
        if (filterText) {
            const q = filterText;
            const hay = `${item.user} ${item.message}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    };

    container.innerHTML = `
        <div class="op-chatlog-wrap${fullHeight ? ' is-full' : ''}" style="--op-chatlog-scale:${prefs.scale / 100};">
            <div class="op-chatlog-toolbar">
                <div class="op-chatlog-controls">
                    <label class="op-chatlog-scale-label" title="Message text scale">
                        <span>Scale</span>
                        <input type="range" class="op-chatlog-scale-input" min="70" max="180" step="5" value="${prefs.scale}">
                        <span class="op-chatlog-scale-val">${prefs.scale}%</span>
                    </label>
                    <select class="op-select op-chatlog-limit" title="Maximum messages kept in memory and DOM" aria-label="Max messages">
                        ${LIMITS.map(n => `<option value="${n}"${n === prefs.limit ? ' selected' : ''}>${n} max</option>`).join('')}
                    </select>
                    <button type="button" class="op-btn sm op-chatlog-opt${prefs.showTime ? ' is-active' : ''}" data-opt="showTime" aria-pressed="${prefs.showTime}" title="Show timestamps">Time</button>
                    <button type="button" class="op-btn sm op-chatlog-opt${prefs.showPlatform ? ' is-active' : ''}" data-opt="showPlatform" aria-pressed="${prefs.showPlatform}" title="Show platform badge">Plat</button>
                </div>
                <div class="op-chatlog-actions">
                    <button type="button" class="op-btn sm op-chatlog-pause" aria-pressed="false">Pause</button>
                    <button type="button" class="op-btn sm op-chatlog-clear" title="Clear visible list (does not delete server chat log)">Clear</button>
                </div>
            </div>
            <div class="op-chatlog-filter-row">
                <input type="search" class="op-chatlog-search" placeholder="Filter by user or text…" aria-label="Filter chat messages">
                <select class="op-select op-chatlog-plat-filter" aria-label="Filter by platform">
                    <option value="">All platforms</option>
                    <option value="twitch">Twitch</option>
                    <option value="youtube">YouTube</option>
                    <option value="kick">Kick</option>
                    <option value="tiktok">TikTok</option>
                    <option value="discord">Discord</option>
                    <option value="trovo">Trovo</option>
                </select>
            </div>
            <div class="op-chatlog-list" role="log" aria-live="polite" aria-relevant="additions"></div>
            <div class="op-chatlog-status" hidden></div>
        </div>`;

    const wrap = container.querySelector('.op-chatlog-wrap');
    const listEl = container.querySelector('.op-chatlog-list');
    const statusEl = container.querySelector('.op-chatlog-status');
    const scaleInput = container.querySelector('.op-chatlog-scale-input');
    const scaleVal = container.querySelector('.op-chatlog-scale-val');
    const limitSel = container.querySelector('.op-chatlog-limit');
    const searchInput = container.querySelector('.op-chatlog-search');
    const platFilterSel = container.querySelector('.op-chatlog-plat-filter');
    const pauseBtn = container.querySelector('.op-chatlog-pause');
    const clearBtn = container.querySelector('.op-chatlog-clear');

    function updateStatus() {
        if (!statusEl) return;
        if (paused && unreadWhilePaused > 0) {
            statusEl.textContent = `Paused · ${unreadWhilePaused} new message${unreadWhilePaused === 1 ? '' : 's'} queued`;
            statusEl.hidden = false;
        } else if (paused) {
            statusEl.textContent = 'Paused (scroll locked)';
            statusEl.hidden = false;
        } else {
            statusEl.hidden = true;
        }
    }

    function setPaused(next) {
        paused = Boolean(next);
        if (pauseBtn) {
            pauseBtn.textContent = paused ? 'Resume' : 'Pause';
            pauseBtn.setAttribute('aria-pressed', String(paused));
            pauseBtn.classList.toggle('is-active', paused);
        }
        if (!paused) {
            unreadWhilePaused = 0;
            scheduleFlush();
        }
        updateStatus();
    }

    function trimBuffer(arr) {
        if (arr.length > prefs.limit) {
            arr.splice(0, arr.length - prefs.limit);
        }
    }

    function rebuildDom() {
        if (!listEl || disposed) return;
        const frag = document.createDocumentFragment();
        let shown = 0;
        for (const item of entries) {
            if (!matchesFilter(item)) continue;
            frag.appendChild(buildRowElement(item, prefs, pinnedKeys));
            shown++;
        }
        listEl.textContent = '';
        if (shown === 0 && (filterText || filterPlatform)) {
            const empty = document.createElement('div');
            empty.className = 'op-chatlog-empty';
            empty.textContent = 'No messages match the current filter.';
            listEl.appendChild(empty);
        } else {
            listEl.appendChild(frag);
            if (!paused) listEl.scrollTop = listEl.scrollHeight;
        }
    }

    function flushPending() {
        rafId = 0;
        if (disposed || document.hidden || paused || !pending.length || !listEl) return;
        const batch = pending.splice(0, pending.length);
        const frag = document.createDocumentFragment();
        let appended = 0;
        for (const item of batch) {
            entries.push(item);
            if (!matchesFilter(item)) continue;
            frag.appendChild(buildRowElement(item, prefs, pinnedKeys));
            appended++;
        }
        if (appended > 0) {
            const emptyEl = listEl.querySelector('.op-chatlog-empty');
            if (emptyEl) emptyEl.remove();
            listEl.appendChild(frag);
        }
        trimBuffer(entries);
        while (listEl.childElementCount > prefs.limit) {
            listEl.firstElementChild.remove();
        }
        if (appended > 0) listEl.scrollTop = listEl.scrollHeight;
    }

    function scheduleFlush() {
        if (disposed || rafId || document.hidden || paused || !pending.length) return;
        rafId = requestAnimationFrame(flushPending);
    }

    function pushEntry(raw) {
        if (disposed) return;
        const item = normalizeEntry(raw);
        if (!item) return;
        pending.push(item);
        trimBuffer(pending);
        if (paused) {
            unreadWhilePaused = Math.min(prefs.limit, unreadWhilePaused + 1);
            updateStatus();
            return;
        }
        scheduleFlush();
    }

    const onVisibility = () => {
        if (!document.hidden && !paused && pending.length) scheduleFlush();
    };
    const onScroll = () => {
        if (!listEl || paused) return;
        const distFromBottom = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight;
        if (distFromBottom > 60) setPaused(true);
    };
    const onScaleInput = () => {
        const val = Math.max(70, Math.min(180, Number(scaleInput.value) || 100));
        prefs.scale = val;
        if (scaleVal) scaleVal.textContent = `${val}%`;
        if (wrap) wrap.style.setProperty('--op-chatlog-scale', String(val / 100));
        savePrefs(prefs);
    };
    const onLimitChange = () => {
        const next = Number(limitSel.value) || 60;
        prefs.limit = LIMITS.includes(next) ? next : 60;
        trimBuffer(entries);
        trimBuffer(pending);
        while (listEl && listEl.childElementCount > prefs.limit) {
            listEl.firstElementChild.remove();
        }
        savePrefs(prefs);
    };
    const onOptClick = e => {
        const btn = e.target.closest('[data-opt]');
        if (!btn) return;
        const key = btn.dataset.opt;
        if (key !== 'showTime' && key !== 'showPlatform') return;
        prefs[key] = !prefs[key];
        btn.classList.toggle('is-active', prefs[key]);
        btn.setAttribute('aria-pressed', String(prefs[key]));
        savePrefs(prefs);
        rebuildDom();
    };
    const onSearchInput = () => {
        filterText = String(searchInput?.value || '').trim().toLowerCase();
        rebuildDom();
    };
    const onPlatFilterChange = () => {
        filterPlatform = String(platFilterSel?.value || '').trim().toLowerCase();
        rebuildDom();
    };
    const onRowAction = async e => {
        const btn = e.target.closest('[data-row-act]');
        if (!btn) return;
        const row = btn.closest('.op-chatlog-row');
        const key = row?.dataset.msgKey;
        if (!key) return;
        const item = entries.find(m => highlightKey(m) === key);
        if (!item) return;
        const act = btn.dataset.rowAct;
        btn.disabled = true;
        try {
            if (act === 'pin') {
                const wasPinned = pinnedKeys.has(key);
                if (wasPinned) {
                    await api('/api/highlights', 'DELETE', { ts: item.ts, user: item.user });
                    pinnedKeys.delete(key);
                    row.classList.remove('is-pinned');
                    btn.classList.remove('is-active');
                    btn.setAttribute('aria-pressed', 'false');
                    btn.title = 'Pin to highlights';
                    toast('Unpinned highlight', 'info');
                } else {
                    await api('/api/highlights', 'POST', {
                        ts: item.ts,
                        user: item.user,
                        message: item.message,
                        type: item.type,
                        event: item.event || undefined,
                        donation: item.donation || undefined,
                        session: 'current'
                    });
                    pinnedKeys.add(key);
                    row.classList.add('is-pinned');
                    btn.classList.add('is-active');
                    btn.setAttribute('aria-pressed', 'true');
                    btn.title = 'Unpin highlight';
                    toast(`Pinned message from ${item.user}`, 'success');
                }
            } else if (act === 'clip') {
                await api('/api/clip-candidates', 'POST', {
                    reason: 'manual-marker',
                    timestamp: item.ts,
                    details: { user: item.user, message: item.message }
                });
                toast(`Marked clip candidate (${item.user})`, 'success');
            }
        } catch (err) {
            toast(err?.message || 'Action failed', 'error');
        } finally {
            btn.disabled = false;
        }
    };
    const onPauseClick = () => setPaused(!paused);
    const onClearClick = () => {
        entries = [];
        pending = [];
        unreadWhilePaused = 0;
        if (listEl) listEl.textContent = '';
        updateStatus();
    };
    const onStatusClick = () => setPaused(false);

    document.addEventListener('visibilitychange', onVisibility);
    listEl?.addEventListener('scroll', onScroll, { passive: true });
    listEl?.addEventListener('click', onRowAction);
    scaleInput?.addEventListener('input', onScaleInput);
    limitSel?.addEventListener('change', onLimitChange);
    searchInput?.addEventListener('input', onSearchInput);
    platFilterSel?.addEventListener('change', onPlatFilterChange);
    wrap?.addEventListener('click', onOptClick);
    pauseBtn?.addEventListener('click', onPauseClick);
    clearBtn?.addEventListener('click', onClearClick);
    statusEl?.addEventListener('click', onStatusClick);

    // Single bounded seed fetch (only the last `limit` messages) + current pinned highlights
    Promise.all([
        api(`/api/chat-log?limit=${prefs.limit}`),
        api('/api/highlights?session=current').catch(() => [])
    ]).then(([res, highlights]) => {
        if (disposed) return;
        for (const h of (Array.isArray(highlights) ? highlights : [])) {
            if (h?.ts && h?.user) pinnedKeys.add(highlightKey(h));
        }
        const seeded = Array.isArray(res?.messages) ? res.messages.map(normalizeEntry).filter(Boolean) : [];
        entries = seeded.slice(-prefs.limit);
        if (pending.length) {
            const seen = new Set(entries.map(m => `${m.ts}|${m.user}|${m.message}`));
            pending = pending.filter(m => !seen.has(`${m.ts}|${m.user}|${m.message}`));
        }
        rebuildDom();
        if (pending.length) scheduleFlush();
    }).catch(err => {
        if (disposed || !listEl) return;
        listEl.innerHTML = `<div class="op-chatlog-empty">Could not load recent chat: ${esc(err?.message || 'Error')}</div>`;
    });

    return {
        onSocket(type, data) {
            if (type === 'chat-log-entry') pushEntry(data);
        },
        destroy() {
            disposed = true;
            if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
            document.removeEventListener('visibilitychange', onVisibility);
            listEl?.removeEventListener('scroll', onScroll);
            listEl?.removeEventListener('click', onRowAction);
            scaleInput?.removeEventListener('input', onScaleInput);
            limitSel?.removeEventListener('change', onLimitChange);
            searchInput?.removeEventListener('input', onSearchInput);
            platFilterSel?.removeEventListener('change', onPlatFilterChange);
            wrap?.removeEventListener('click', onOptClick);
            pauseBtn?.removeEventListener('click', onPauseClick);
            clearBtn?.removeEventListener('click', onClearClick);
            statusEl?.removeEventListener('click', onStatusClick);
            entries = [];
            pending = [];
            pinnedKeys.clear();
            if (listEl) listEl.textContent = '';
        }
    };
}

const cardViews = new WeakMap();

registerCardType({
    type: 'live-chatlog',
    moduleId: 'chatlog',
    label: 'Live Chat Log (Scaled)',
    description: 'Memory-bounded live chat stream with adjustable text scale, line cap, and pause/scroll lock.',
    iconSvg: CHAT_ICON || OP_ICONS.board,
    isEnabled: () => true,
    getPickerItems() {
        return [{
            title: 'Live Chat Log',
            subtitle: 'Scaled, capped ring buffer (zero polling, rAF-batched)',
            defaultTitle: 'Chat Log',
            config: { scale: 100, limit: 60 }
        }];
    },
    mount(el, card) {
        const view = createChatLogView(el, { fullHeight: false, config: card?.config || {} });
        cardViews.set(el, view);
    },
    onSocket(el, _card, type, data) {
        cardViews.get(el)?.onSocket(type, data);
    },
    unmount(el) {
        cardViews.get(el)?.destroy();
        cardViews.delete(el);
    }
});

let mountedTabView = null;

registerOperatorModule({
    id: 'chatlog',
    label: 'Chat Log',
    iconSvg: CHAT_ICON,
    order: 85,
    isEnabled: () => true,
    mount(container) {
        mountedTabView?.destroy();
        mountedTabView = createChatLogView(container, { fullHeight: true });
    },
    onSocket(type, data) {
        mountedTabView?.onSocket(type, data);
    },
    unmount() {
        mountedTabView?.destroy();
        mountedTabView = null;
    }
});
