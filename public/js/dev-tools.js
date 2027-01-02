// Lazy-loaded Konami Developer Tools suite (only loaded when Dev Mode is enabled)
const CRT_KEY = 'streampulse:dev_crt';
const MAX_WS_LOG = 140;

const recentErrors = [];
window.addEventListener('error', e => {
    recentErrors.push({ at: new Date().toISOString(), message: e.message || 'Error', source: e.filename || '' });
    if (recentErrors.length > 25) recentErrors.shift();
});
window.addEventListener('unhandledrejection', e => {
    recentErrors.push({ at: new Date().toISOString(), message: String(e.reason?.message || e.reason || 'Unhandled rejection') });
    if (recentErrors.length > 25) recentErrors.shift();
});

const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function ensureCss() {
    if (document.getElementById('sp-dev-tools-css')) return;
    const link = document.createElement('link');
    link.id = 'sp-dev-tools-css';
    link.rel = 'stylesheet';
    link.href = '/css/dev-tools.css';
    document.head.appendChild(link);
}

function toast(msg, ms = 2600) {
    if (typeof window.__spDevToast === 'function') {
        window.__spDevToast(msg, ms);
        return;
    }
    let el = document.getElementById('nav-dev-toast');
    if (!el) {
        el = document.createElement('div');
        el.id = 'nav-dev-toast';
        el.className = 'nav-dev-toast';
        document.body.appendChild(el);
    }
    el.textContent = msg;
    requestAnimationFrame(() => el.classList.add('show'));
    clearTimeout(el._hideTimer);
    el._hideTimer = setTimeout(() => el.classList.remove('show'), ms);
}

function formatUptime(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    if (d > 0) return `${d}d ${h}h ${m}m`;
    if (h > 0) return `${h}h ${m}m ${rem}s`;
    return `${m}m ${rem}s`;
}

// ---------- 1. CRT / Retro Broadcast Mode ----------
function isCrtEnabled() {
    try { return localStorage.getItem(CRT_KEY) === '1'; } catch { return false; }
}

function applyCrt(enabled) {
    ensureCss();
    document.documentElement.classList.toggle('sp-dev-crt', Boolean(enabled));
    try { localStorage.setItem(CRT_KEY, enabled ? '1' : '0'); } catch {}
}

function toggleCrt() {
    const next = !isCrtEnabled();
    applyCrt(next);
    toast(next ? 'CRT Broadcast Filter enabled' : 'CRT Broadcast Filter disabled');
    return next;
}

// ---------- 2. Server Health, Overlays & FPS Diagnostics HUD ----------
let hudEl = null;
let hudPollTimer = 0;
let hudRaf = 0;
let hudFrames = 0;
let hudLastFpsTs = 0;
let hudFpsText = '--';

function stopHudLoops() {
    clearInterval(hudPollTimer);
    hudPollTimer = 0;
    if (hudRaf) { cancelAnimationFrame(hudRaf); hudRaf = 0; }
}

function closeHud() {
    stopHudLoops();
    hudEl?.remove();
    hudEl = null;
}

async function reloadOverlays(key = '') {
    try {
        const res = await fetch('/api/dev/reload-overlays', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ key })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        toast(key ? `Sent reload to "${key}"` : `Sent reload to ${data.overlaySourceCount || 0} connected overlay(s)`);
    } catch (err) {
        toast(`Overlay reload failed: ${err.message}`, 3500);
    }
}

async function refreshHudData() {
    if (!hudEl || document.hidden) return;
    try {
        const res = await fetch('/api/dev/diagnostics', { cache: 'no-store' });
        if (!res.ok) return;
        const d = await res.json();
        const verEl = hudEl.querySelector('#sp-dt-ver');
        const upEl = hudEl.querySelector('#sp-dt-up');
        const memEl = hudEl.querySelector('#sp-dt-mem');
        const wsEl = hudEl.querySelector('#sp-dt-ws-cnt');
        const srcCountEl = hudEl.querySelector('#sp-dt-src-cnt');
        const listEl = hudEl.querySelector('#sp-dt-src-list');
        if (verEl) {
            verEl.textContent = d.version ? `v${d.version}` : d.nodeVersion;
            verEl.title = `Node ${d.nodeVersion} · ${d.platform}/${d.arch} · PID ${d.pid}`;
        }
        if (upEl) upEl.textContent = formatUptime(d.uptimeSec);
        if (memEl) memEl.textContent = `${d.memory?.rssMB ?? 0} MB`;
        if (wsEl) wsEl.textContent = `${d.ws?.total ?? 0} (${d.ws?.overlaySourceCount ?? 0} OBS)`;
        if (srcCountEl) srcCountEl.textContent = String(d.ws?.overlaySourceCount ?? 0);
        if (listEl) {
            const sources = d.ws?.sources || [];
            if (!sources.length) {
                listEl.innerHTML = '<div style="color:var(--text-muted,#94a3b8);font-size:11px;padding:4px 2px;">No OBS browser sources currently connected.</div>';
            } else {
                listEl.innerHTML = sources.map(src => `
                    <div class="sp-dt-source-row">
                        <span class="sp-dt-source-key">${esc(src.key)}</span>
                        <button type="button" class="sp-dt-btn" data-reload-key="${esc(src.key)}" style="padding:2px 7px;font-size:10.5px;">Reload</button>
                    </div>
                `).join('');
                listEl.querySelectorAll('[data-reload-key]').forEach(btn => {
                    btn.addEventListener('click', () => reloadOverlays(btn.dataset.reloadKey));
                });
            }
        }
    } catch {}
}

function pumpHudFps(ts) {
    hudRaf = 0;
    if (!hudEl || document.hidden) return;
    hudFrames++;
    if (!hudLastFpsTs) hudLastFpsTs = ts;
    const elapsed = ts - hudLastFpsTs;
    if (elapsed >= 500) {
        const fps = Math.round((hudFrames * 1000) / elapsed);
        hudFpsText = `${fps} fps`;
        const fpsNode = hudEl.querySelector('#sp-dt-fps');
        if (fpsNode) fpsNode.textContent = hudFpsText;
        hudFrames = 0;
        hudLastFpsTs = ts;
    }
    hudRaf = requestAnimationFrame(pumpHudFps);
}

function toggleHud() {
    ensureCss();
    if (hudEl) { closeHud(); return; }
    hudEl = document.createElement('section');
    hudEl.id = 'sp-dt-hud';
    hudEl.className = 'sp-dt-panel';
    hudEl.setAttribute('aria-label', 'Server Diagnostics HUD');
    hudEl.innerHTML = `
        <div class="sp-dt-head">
            <span class="sp-dt-head-title">
                <span>Server Diagnostics</span>
                <span id="sp-dt-ver" class="sp-dt-badge">...</span>
            </span>
            <div class="sp-dt-actions">
                <button type="button" class="sp-dt-btn" id="sp-dt-hud-refresh" title="Refresh now">Refresh</button>
                <button type="button" class="sp-dt-btn" id="sp-dt-hud-close" aria-label="Close">Close</button>
            </div>
        </div>
        <div class="sp-dt-hud-body">
            <div class="sp-dt-kpis">
                <div class="sp-dt-kpi"><span>Uptime</span><strong id="sp-dt-up">--</strong></div>
                <div class="sp-dt-kpi"><span>Memory (RSS)</span><strong id="sp-dt-mem">--</strong></div>
                <div class="sp-dt-kpi"><span>UI Frame Rate</span><strong id="sp-dt-fps">--</strong></div>
            </div>
            <div class="sp-dt-kpis" style="grid-template-columns:1fr;">
                <div class="sp-dt-kpi"><span>Active WebSocket Clients</span><strong id="sp-dt-ws-cnt">--</strong></div>
            </div>
            <div class="sp-dt-section-head">
                <span>Connected OBS Overlays (<span id="sp-dt-src-cnt">0</span>)</span>
                <button type="button" class="sp-dt-btn primary" id="sp-dt-reload-all" style="padding:2px 8px;font-size:10.5px;">Reload All Overlays</button>
            </div>
            <div id="sp-dt-src-list" class="sp-dt-sources-list"></div>
        </div>
    `;
    document.body.appendChild(hudEl);
    hudEl.querySelector('#sp-dt-hud-close').addEventListener('click', closeHud);
    hudEl.querySelector('#sp-dt-hud-refresh').addEventListener('click', refreshHudData);
    hudEl.querySelector('#sp-dt-reload-all').addEventListener('click', () => reloadOverlays(''));
    void refreshHudData();
    hudPollTimer = setInterval(refreshHudData, 4000);
    hudFrames = 0;
    hudLastFpsTs = 0;
    hudRaf = requestAnimationFrame(pumpHudFps);
}

// ---------- 3. Live WebSocket Event Inspector ----------
let wsEl = null;
let wsConn = null;
let wsPaused = false;
let wsFilter = '';
let wsLog = [];

function closeWsInspector() {
    try { wsConn?.close(); } catch {}
    wsConn = null;
    wsEl?.remove();
    wsEl = null;
}

function renderWsList() {
    if (!wsEl) return;
    const host = wsEl.querySelector('#sp-dt-ws-list');
    const countEl = wsEl.querySelector('#sp-dt-ws-count');
    if (!host) return;
    const q = wsFilter.trim().toLowerCase();
    const filtered = q ? wsLog.filter(item => item.type.toLowerCase().includes(q) || item.preview.toLowerCase().includes(q)) : wsLog;
    if (countEl) countEl.textContent = `${filtered.length} events`;
    if (!filtered.length) {
        host.innerHTML = '<div style="padding:16px;text-align:center;color:var(--text-muted,#94a3b8);">Listening for live WebSocket broadcasts...</div>';
        return;
    }
    host.innerHTML = filtered.slice(0, 80).map((item, idx) => `
        <details class="sp-dt-ws-item">
            <summary class="sp-dt-ws-summary">
                <span class="sp-dt-ws-time">${esc(item.time)}</span>
                <span class="sp-dt-ws-type">${esc(item.type)}</span>
                <span class="sp-dt-ws-preview">${esc(item.preview)}</span>
                <button type="button" class="sp-dt-btn" data-ws-copy="${idx}" style="padding:1px 6px;font-size:10px;">Copy</button>
            </summary>
            <pre class="sp-dt-ws-payload">${esc(item.pretty)}</pre>
        </details>
    `).join('');
    host.querySelectorAll('[data-ws-copy]').forEach(btn => {
        btn.addEventListener('click', async e => {
            e.preventDefault();
            e.stopPropagation();
            const item = filtered[Number(btn.dataset.wsCopy)];
            if (!item) return;
            try {
                await navigator.clipboard.writeText(item.pretty);
                toast(`Copied ${item.type} JSON`);
            } catch {}
        });
    });
}

function toggleWsInspector() {
    ensureCss();
    if (wsEl) { closeWsInspector(); return; }
    wsPaused = false;
    wsEl = document.createElement('section');
    wsEl.id = 'sp-dt-ws';
    wsEl.className = 'sp-dt-panel';
    wsEl.setAttribute('aria-label', 'WebSocket Event Inspector');
    wsEl.innerHTML = `
        <div class="sp-dt-head">
            <span class="sp-dt-head-title">
                <span>WebSocket Inspector</span>
                <span id="sp-dt-ws-state" class="sp-dt-badge is-warn">Connecting</span>
                <span id="sp-dt-ws-count" style="font-weight:500;color:var(--text-muted,#94a3b8);font-size:11px;">0 events</span>
            </span>
            <div class="sp-dt-actions">
                <button type="button" class="sp-dt-btn" id="sp-dt-ws-pause">Pause</button>
                <button type="button" class="sp-dt-btn" id="sp-dt-ws-clear">Clear</button>
                <button type="button" class="sp-dt-btn" id="sp-dt-ws-close">Close</button>
            </div>
        </div>
        <div class="sp-dt-ws-bar">
            <input type="search" id="sp-dt-ws-filter" class="sp-dt-input" style="flex:1;min-width:140px;" placeholder="Filter by event type or payload (e.g. alert, variables, credit-suite)...">
        </div>
        <div id="sp-dt-ws-list" class="sp-dt-ws-list"></div>
    `;
    document.body.appendChild(wsEl);

    wsEl.querySelector('#sp-dt-ws-close').addEventListener('click', closeWsInspector);
    wsEl.querySelector('#sp-dt-ws-clear').addEventListener('click', () => { wsLog = []; renderWsList(); });
    wsEl.querySelector('#sp-dt-ws-pause').addEventListener('click', e => {
        wsPaused = !wsPaused;
        e.currentTarget.textContent = wsPaused ? 'Resume' : 'Pause';
        e.currentTarget.classList.toggle('active', wsPaused);
    });
    wsEl.querySelector('#sp-dt-ws-filter').addEventListener('input', e => {
        wsFilter = e.target.value || '';
        renderWsList();
    });

    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${proto}//${location.host}`);
    wsConn = socket;
    const stateBadge = wsEl.querySelector('#sp-dt-ws-state');
    socket.onopen = () => {
        if (stateBadge) { stateBadge.textContent = 'Live'; stateBadge.className = 'sp-dt-badge is-ok'; }
    };
    socket.onclose = () => {
        if (stateBadge) { stateBadge.textContent = 'Closed'; stateBadge.className = 'sp-dt-badge is-warn'; }
    };
    socket.onmessage = ev => {
        if (wsPaused || !wsEl) return;
        let parsed = null;
        try { parsed = JSON.parse(ev.data); } catch { parsed = { type: 'raw', data: ev.data }; }
        const type = String(parsed?.type || 'message');
        const pretty = JSON.stringify(parsed?.data ?? parsed, null, 2);
        const compact = JSON.stringify(parsed?.data ?? parsed);
        const now = new Date();
        const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
        wsLog.unshift({
            time,
            type,
            preview: compact.length > 120 ? `${compact.slice(0, 120)}…` : compact,
            pretty: pretty.length > 12000 ? `${pretty.slice(0, 12000)}\n/* truncated */` : pretty
        });
        if (wsLog.length > MAX_WS_LOG) wsLog.length = MAX_WS_LOG;
        renderWsList();
    };
    renderWsList();
}

// ---------- 4. Live Status & Variables Peek Modal ----------
function openModal(title, badgeText, bodyHtml, footHtml) {
    ensureCss();
    document.getElementById('sp-dt-modal-backdrop')?.remove();
    const backdrop = document.createElement('div');
    backdrop.id = 'sp-dt-modal-backdrop';
    backdrop.className = 'sp-dt-backdrop';
    backdrop.innerHTML = `
        <div class="sp-dt-modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
            <div class="sp-dt-head">
                <span class="sp-dt-head-title">
                    <span>${esc(title)}</span>
                    ${badgeText ? `<span class="sp-dt-badge">${esc(badgeText)}</span>` : ''}
                </span>
                <button type="button" class="sp-dt-btn" id="sp-dt-modal-x">Close</button>
            </div>
            <div class="sp-dt-modal-body">${bodyHtml}</div>
            ${footHtml ? `<div class="sp-dt-modal-foot">${footHtml}</div>` : ''}
        </div>
    `;
    document.body.appendChild(backdrop);
    const close = () => backdrop.remove();
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
    backdrop.querySelector('#sp-dt-modal-x')?.addEventListener('click', close);
    const onEsc = e => {
        if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onEsc); }
    };
    document.addEventListener('keydown', onEsc);
    return { backdrop, close };
}

async function openStatusPeek() {
    let status = {};
    try {
        const res = await fetch('/api/status', { cache: 'no-store' });
        status = await res.json();
    } catch (err) {
        toast(`Failed to load /api/status: ${err.message}`, 3200);
        return;
    }
    const { backdrop, close } = openModal(
        'Live Status & Variables Peek',
        '/api/status',
        `
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <input type="search" id="sp-dt-peek-q" class="sp-dt-input" style="flex:1;min-width:180px;" placeholder="Search variables or status keys...">
                <button type="button" class="sp-dt-btn active" data-peek-tab="vars">Variables (${(status.customVars || []).length})</button>
                <button type="button" class="sp-dt-btn" data-peek-tab="json">Raw JSON</button>
                <button type="button" class="sp-dt-btn" id="sp-dt-peek-copy-all">Copy Full JSON</button>
            </div>
            <div id="sp-dt-peek-content"></div>
        `,
        `<button type="button" class="sp-dt-btn primary" id="sp-dt-peek-done">Done</button>`
    );
    let tab = 'vars';
    let query = '';
    const render = () => {
        const host = backdrop.querySelector('#sp-dt-peek-content');
        if (!host) return;
        const q = query.trim().toLowerCase();
        if (tab === 'json') {
            const text = JSON.stringify(status, null, 2);
            host.innerHTML = `<pre class="sp-dt-json-pre">${esc(text)}</pre>`;
            return;
        }
        const rows = [];
        for (const v of status.customVars || []) {
            const key = `var.${v.name || v.key || v.id}`;
            const val = typeof v.value === 'object' ? JSON.stringify(v.value) : String(v.value ?? '');
            rows.push({ token: `{{${key}}}`, key, label: v.label || key, val });
        }
        if (status.stream?.game?.name) rows.unshift({ token: '{{stream.game}}', key: 'stream.game', label: 'Current Game', val: status.stream.game.name });
        if (status.stream?.title) rows.unshift({ token: '{{stream.title}}', key: 'stream.title', label: 'Stream Title', val: status.stream.title });
        if (status.viewers?.current !== undefined) rows.unshift({ token: '{{viewers.current}}', key: 'viewers.current', label: 'Viewers', val: String(status.viewers.current) });
        const matched = q ? rows.filter(r => r.key.toLowerCase().includes(q) || r.label.toLowerCase().includes(q) || r.val.toLowerCase().includes(q)) : rows;
        if (!matched.length) {
            host.innerHTML = '<div style="padding:18px;text-align:center;color:var(--text-muted,#94a3b8);">No matching variables found.</div>';
            return;
        }
        host.innerHTML = `<div class="sp-dt-var-table">${matched.slice(0, 120).map((r, i) => `
            <div class="sp-dt-var-row">
                <span class="sp-dt-var-key" title="${esc(r.label)}">${esc(r.token)}</span>
                <span class="sp-dt-var-val">${esc(r.val || '(empty)')}</span>
                <span class="sp-dt-actions">
                    <button type="button" class="sp-dt-btn" data-copy-tok="${i}" style="padding:2px 6px;font-size:10.5px;">Copy Token</button>
                    <button type="button" class="sp-dt-btn" data-copy-val="${i}" style="padding:2px 6px;font-size:10.5px;">Copy Val</button>
                </span>
            </div>
        `).join('')}</div>`;
        host.querySelectorAll('[data-copy-tok]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const r = matched[Number(btn.dataset.copyTok)];
                if (r) { await navigator.clipboard.writeText(r.token).catch(() => {}); toast(`Copied ${r.token}`); }
            });
        });
        host.querySelectorAll('[data-copy-val]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const r = matched[Number(btn.dataset.copyVal)];
                if (r) { await navigator.clipboard.writeText(r.val).catch(() => {}); toast('Copied live value'); }
            });
        });
    };
    backdrop.querySelector('#sp-dt-peek-q').addEventListener('input', e => { query = e.target.value; render(); });
    backdrop.querySelectorAll('[data-peek-tab]').forEach(btn => {
        btn.addEventListener('click', () => {
            tab = btn.dataset.peekTab;
            backdrop.querySelectorAll('[data-peek-tab]').forEach(b => b.classList.toggle('active', b === btn));
            render();
        });
    });
    backdrop.querySelector('#sp-dt-peek-copy-all').addEventListener('click', async () => {
        await navigator.clipboard.writeText(JSON.stringify(status, null, 2)).catch(() => {});
        toast('Copied full /api/status JSON');
    });
    backdrop.querySelector('#sp-dt-peek-done').addEventListener('click', close);
    render();
}

// ---------- 5. Simulated Event Blaster ----------
function openEventBlaster() {
    const presets = [
        { type: 'follow', label: 'Follow', amount: 0, msg: '' },
        { type: 'sub', label: 'New Sub', amount: 1, msg: 'Hype stream tonight!' },
        { type: 'giftsub', label: 'Gift Subs (5)', amount: 5, msg: '' },
        { type: 'bits', label: 'Cheer (500 Bits)', amount: 500, msg: 'Cheer500 Let us go!' },
        { type: 'donation', label: 'Tip ($25)', amount: 25, msg: 'Keep up the awesome show!' },
        { type: 'raid', label: 'Raid (42)', amount: 42, msg: '' },
        { type: 'channel_points', label: 'Redeem', amount: 500, msg: 'Hydrate check!' },
        { type: 'goal_reached', label: 'Goal Reached', amount: 100, msg: 'Milestone unlocked!' }
    ];
    const { backdrop, close } = openModal(
        'Simulated Event Blaster',
        'Test Bench',
        `
            <div style="color:var(--text-muted,#94a3b8);font-size:12px;">Fire synthetic test events through StreamPulse's Alert Engine (<code>/api/alerts/test-event</code>) without leaving the current studio.</div>
            <div class="sp-dt-grid-2">
                <label class="sp-dt-field"><span>Username</span><input type="text" id="sp-dt-ev-user" value="PixelHero"></label>
                <label class="sp-dt-field"><span>Amount / Count (optional override)</span><input type="number" id="sp-dt-ev-amt" placeholder="Use preset default"></label>
            </div>
            <label class="sp-dt-field"><span>Custom Message (optional)</span><input type="text" id="sp-dt-ev-msg" placeholder="Leave blank for preset message"></label>
            <div class="sp-dt-section-head"><span>1-Click Fire Event</span></div>
            <div class="sp-dt-quick-grid">
                ${presets.map((p, idx) => `<button type="button" class="sp-dt-btn" data-fire-ev="${idx}">${esc(p.label)}</button>`).join('')}
            </div>
        `,
        `<button type="button" class="sp-dt-btn primary" id="sp-dt-ev-done">Done</button>`
    );
    backdrop.querySelectorAll('[data-fire-ev]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const p = presets[Number(btn.dataset.fireEv)];
            if (!p) return;
            const user = (backdrop.querySelector('#sp-dt-ev-user')?.value || 'PixelHero').trim();
            const rawAmt = backdrop.querySelector('#sp-dt-ev-amt')?.value;
            const amount = rawAmt !== '' ? Number(rawAmt) : p.amount;
            const message = (backdrop.querySelector('#sp-dt-ev-msg')?.value || '').trim() || p.msg;
            try {
                const res = await fetch('/api/alerts/test-event', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ type: p.type, user, amount, viewers: p.type === 'raid' ? amount : undefined, message })
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                toast(`Fired test ${p.label} for ${user}`);
            } catch (err) {
                toast(`Event failed: ${err.message}`, 3200);
            }
        });
    });
    backdrop.querySelector('#sp-dt-ev-done').addEventListener('click', close);
}

// ---------- 6. Copy Diagnostics Bundle ----------
async function copyDiagnosticsBundle() {
    let serverDiag = null;
    try {
        const res = await fetch('/api/dev/diagnostics', { cache: 'no-store' });
        if (res.ok) serverDiag = await res.json();
    } catch {}
    const bundle = {
        capturedAt: new Date().toISOString(),
        page: {
            pathname: location.pathname,
            hash: location.hash,
            viewport: `${window.innerWidth}x${window.innerHeight}`,
            dpr: window.devicePixelRatio || 1,
            userAgent: navigator.userAgent
        },
        server: serverDiag,
        recentErrors
    };
    try {
        await navigator.clipboard.writeText(JSON.stringify(bundle, null, 2));
        toast('Copied sanitized diagnostics bundle to clipboard');
    } catch {
        toast('Clipboard copy blocked — open Diagnostics HUD instead', 3200);
    }
}

// ---------- 7. Clear UI Prefs & Hard Reload ----------
function openClearCacheModal() {
    const keys = [];
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && (k.startsWith('streampulse') || k.startsWith('sp_')) && k !== 'streampulse:dev_mode' && !k.includes('token') && !k.includes('auth')) {
                keys.push(k);
            }
        }
    } catch {}
    const { backdrop, close } = openModal(
        'Clear UI Preferences & Hard Reload',
        `${keys.length} saved keys`,
        `
            <div style="color:var(--text-muted,#94a3b8);font-size:12.5px;line-height:1.5;">
                Resets locally cached StreamPulse view preferences (saved tabs, zoom, filters, drawer states) and forces a clean reload. Your server data, configs, auth session, and Dev Mode stay untouched.
            </div>
            <div class="sp-dt-json-pre" style="max-height:180px;">${keys.length ? esc(keys.sort().join('\n')) : '(No local UI preference keys found)'}</div>
        `,
        `
            <button type="button" class="sp-dt-btn" id="sp-dt-cc-cancel">Cancel</button>
            <button type="button" class="sp-dt-btn danger" id="sp-dt-cc-go">Clear &amp; Reload</button>
        `
    );
    backdrop.querySelector('#sp-dt-cc-cancel').addEventListener('click', close);
    backdrop.querySelector('#sp-dt-cc-go').addEventListener('click', () => {
        try { keys.forEach(k => localStorage.removeItem(k)); } catch {}
        window.location.reload();
    });
}

// ---------- 8. SMPTE HD Broadcast Color Bars (+ Optional 1 kHz Tone) ----------
let smpteEl = null;
let smpteRaf = 0;
let smpteAudioCtx = null;
let smpteOsc = null;
let smpteGain = null;
let smpteToneOn = false;

function stopSmpteTone() {
    smpteToneOn = false;
    try { smpteOsc?.stop(); } catch {}
    try { smpteOsc?.disconnect(); } catch {}
    try { smpteGain?.disconnect(); } catch {}
    try { smpteAudioCtx?.close(); } catch {}
    smpteOsc = null;
    smpteGain = null;
    smpteAudioCtx = null;
}

function closeSmpte() {
    if (smpteRaf) { cancelAnimationFrame(smpteRaf); smpteRaf = 0; }
    stopSmpteTone();
    smpteEl?.remove();
    smpteEl = null;
}

function toggleSmpteTone(btn) {
    if (smpteToneOn) {
        stopSmpteTone();
        if (btn) { btn.classList.remove('active'); btn.textContent = '1 kHz Tone: Off'; }
        return;
    }
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        smpteAudioCtx = new AudioCtx();
        smpteOsc = smpteAudioCtx.createOscillator();
        smpteGain = smpteAudioCtx.createGain();
        smpteOsc.type = 'sine';
        smpteOsc.frequency.value = 1000;
        smpteGain.gain.value = 0.06; // gentle safe broadcast monitor level
        smpteOsc.connect(smpteGain);
        smpteGain.connect(smpteAudioCtx.destination);
        smpteOsc.start();
        smpteToneOn = true;
        if (btn) { btn.classList.add('active'); btn.textContent = '1 kHz Tone: On'; }
    } catch {
        toast('Audio tone blocked by browser policy');
    }
}

function openBroadcastBars() {
    ensureCss();
    if (smpteEl) { closeSmpte(); return; }
    smpteEl = document.createElement('div');
    smpteEl.id = 'sp-dt-smpte';
    smpteEl.setAttribute('role', 'dialog');
    smpteEl.setAttribute('aria-label', 'SMPTE Broadcast Color Bars');
    smpteEl.innerHTML = `
        <div class="sp-smpte-bars" aria-hidden="true">
            <div class="sp-smpte-row-top">
                <div style="background:#666666;"></div>
                <div style="background:#c0c0c0;"></div>
                <div style="background:#c0c000;"></div>
                <div style="background:#00c0c0;"></div>
                <div style="background:#00c000;"></div>
                <div style="background:#c000c0;"></div>
                <div style="background:#c00000;"></div>
                <div style="background:#0000c0;"></div>
                <div style="background:#666666;"></div>
            </div>
            <div class="sp-smpte-row-mid">
                <div style="background:#00c0c0;"></div>
                <div style="background:linear-gradient(90deg,#1d1d1d,#ffffff);"></div>
                <div style="background:#0000c0;"></div>
            </div>
            <div class="sp-smpte-row-bot">
                <div style="background:#262626;"></div>
                <div style="background:#00214c;"></div>
                <div style="background:#ffffff;"></div>
                <div style="background:#32006a;"></div>
                <div style="background:#090909;"></div>
                <div style="background:#131313;"></div>
                <div style="background:#1d1d1d;"></div>
                <div style="background:#131313;"></div>
                <div style="background:#262626;"></div>
            </div>
        </div>
        <div class="sp-smpte-hud">
            <div class="sp-smpte-station">STREAMPULSE · SMPTE HD</div>
            <div id="sp-smpte-tc" class="sp-smpte-tc">00:00:00:00</div>
            <div id="sp-smpte-meta" class="sp-smpte-meta">${window.innerWidth} × ${window.innerHeight} · DPR ${window.devicePixelRatio || 1}</div>
            <div class="sp-smpte-controls">
                <button type="button" class="sp-dt-btn" id="sp-smpte-tone">1 kHz Tone: Off</button>
                <button type="button" class="sp-dt-btn" id="sp-smpte-fs">Fullscreen</button>
                <button type="button" class="sp-dt-btn primary" id="sp-smpte-close">Exit (Esc)</button>
            </div>
        </div>
    `;
    document.body.appendChild(smpteEl);
    const tcEl = smpteEl.querySelector('#sp-smpte-tc');
    const tickTc = () => {
        if (!smpteEl) return;
        const d = new Date();
        const f = Math.floor((d.getMilliseconds() / 1000) * 30);
        tcEl.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}:${String(f).padStart(2, '0')}`;
        smpteRaf = requestAnimationFrame(tickTc);
    };
    smpteRaf = requestAnimationFrame(tickTc);

    const onEsc = e => {
        if (e.key === 'Escape') { closeSmpte(); document.removeEventListener('keydown', onEsc); }
    };
    document.addEventListener('keydown', onEsc);
    smpteEl.querySelector('#sp-smpte-tone').addEventListener('click', e => toggleSmpteTone(e.currentTarget));
    smpteEl.querySelector('#sp-smpte-fs').addEventListener('click', () => {
        if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
        else smpteEl.requestFullscreen?.().catch(() => {});
    });
    smpteEl.querySelector('#sp-smpte-close').addEventListener('click', () => {
        closeSmpte();
        document.removeEventListener('keydown', onEsc);
    });
}

// Cleanup when hiding Dev Mode or unloading
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        stopHudLoops();
    } else if (hudEl) {
        void refreshHudData();
        hudPollTimer = setInterval(refreshHudData, 4000);
        hudFrames = 0;
        hudLastFpsTs = 0;
        hudRaf = requestAnimationFrame(pumpHudFps);
    }
});

window.addEventListener('pagehide', () => {
    closeHud();
    closeWsInspector();
    closeSmpte();
});

export function cleanupDevTools() {
    closeHud();
    closeWsInspector();
    closeSmpte();
    document.getElementById('sp-dt-modal-backdrop')?.remove();
    applyCrt(false);
}

export function initDevTools() {
    ensureCss();
    if (isCrtEnabled()) applyCrt(true);
}

export {
    toggleHud,
    toggleWsInspector,
    reloadOverlays,
    openStatusPeek,
    openEventBlaster,
    copyDiagnosticsBundle,
    openClearCacheModal,
    openBroadcastBars,
    toggleCrt,
    isCrtEnabled
};
