'use strict';

import { api, esc } from '../shared/client-core.js';
import { OP_ICONS } from './operator-icons.js';
import { registerCardType, registerOperatorModule } from './operator-registry.js';

const PREFS_KEY = 'streampulse_op_chatlog_prefs';
const LIMITS = [25, 60, 100, 150];
const DEFAULT_PREFS = { scale: 100, limit: 60, showTime: true, showPlatform: true };

const CHAT_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';

const PLATFORM_LABELS = {
    twitch: 'TW',
    youtube: 'YT',
    kick: 'KK',
    tiktok: 'TT',
    discord: 'DC',
    trovo: 'TV'
};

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

function buildRowElement(item, prefs) {
    const row = document.createElement('div');
    row.className = 'op-chatlog-row';
    if (item.event) row.classList.add('is-event');
    if (item.donation) row.classList.add('is-donation');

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
            <div class="op-chatlog-list" role="log" aria-live="polite" aria-relevant="additions"></div>
            <div class="op-chatlog-status" hidden></div>
        </div>`;

    const wrap = container.querySelector('.op-chatlog-wrap');
    const listEl = container.querySelector('.op-chatlog-list');
    const statusEl = container.querySelector('.op-chatlog-status');
    const scaleInput = container.querySelector('.op-chatlog-scale-input');
    const scaleVal = container.querySelector('.op-chatlog-scale-val');
    const limitSel = container.querySelector('.op-chatlog-limit');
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
        for (const item of entries) frag.appendChild(buildRowElement(item, prefs));
        listEl.textContent = '';
        listEl.appendChild(frag);
        listEl.scrollTop = listEl.scrollHeight;
    }

    function flushPending() {
        rafId = 0;
        if (disposed || document.hidden || paused || !pending.length || !listEl) return;
        const batch = pending.splice(0, pending.length);
        const frag = document.createDocumentFragment();
        for (const item of batch) {
            entries.push(item);
            frag.appendChild(buildRowElement(item, prefs));
        }
        listEl.appendChild(frag);
        trimBuffer(entries);
        while (listEl.childElementCount > prefs.limit) {
            listEl.firstElementChild.remove();
        }
        listEl.scrollTop = listEl.scrollHeight;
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
    scaleInput?.addEventListener('input', onScaleInput);
    limitSel?.addEventListener('change', onLimitChange);
    wrap?.addEventListener('click', onOptClick);
    pauseBtn?.addEventListener('click', onPauseClick);
    clearBtn?.addEventListener('click', onClearClick);
    statusEl?.addEventListener('click', onStatusClick);

    // Single bounded seed fetch (only the last `limit` messages)
    api(`/api/chat-log?limit=${prefs.limit}`).then(res => {
        if (disposed) return;
        const seeded = Array.isArray(res?.messages) ? res.messages.map(normalizeEntry).filter(Boolean) : [];
        entries = seeded.slice(-prefs.limit);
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
            scaleInput?.removeEventListener('input', onScaleInput);
            limitSel?.removeEventListener('change', onLimitChange);
            wrap?.removeEventListener('click', onOptClick);
            pauseBtn?.removeEventListener('click', onPauseClick);
            clearBtn?.removeEventListener('click', onClearClick);
            statusEl?.removeEventListener('click', onStatusClick);
            entries = [];
            pending = [];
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
