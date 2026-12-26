/**
 * StreamPulse — Ontime & Schedule Sync Studio Controller
 *
 * Modular 4-tab studio:
 *  1. Live Rundown & Roles (StreamPulse-owned role dropdown overrides per cue + pre-show validation)
 *  2. Variable Set Sync (1-click Marathon Lineup starter + mapping rules + schedule filter/delay)
 *  3. Twitch Category Sync (provider-agnostic persistent category/title mappings + live Twitch search)
 *  4. Connection & Inspector (Ontime URL, optional auth token, live status, raw current cue JSON)
 */

import { connectLiveSocket, esc, toast } from '../shared/client-core.js';

const TAB_STORAGE_KEY = 'sp_ontime_active_tab';

let activeTab = 'rundown';
let ontimeEnabled = false;
let variableSetsEnabled = false;
let ontimeState = null;
let twitchState = null;
let variableSets = [];
let validationReport = null;
let twitchSearchHits = [];
let selectedTwitchMatch = { categoryName: '', categoryId: '' };

const $ = id => document.getElementById(id);

function showError(msg) {
    const el = $('ot-error');
    if (!el) return;
    if (!msg) {
        el.hidden = true;
        el.textContent = '';
    } else {
        el.hidden = false;
        el.textContent = msg;
    }
}

async function api(url, method = 'GET', body = undefined) {
    const opts = { method, headers: {} };
    if (body !== undefined) {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(body);
    }
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || res.statusText || `HTTP ${res.status}`);
    return data;
}

function formatRel(diffMs) {
    const ms = Number(diffMs);
    if (!Number.isFinite(ms) || ms <= 0) return 'SOON';
    const mins = Math.ceil(ms / 60000);
    if (mins <= 90) return `${mins} min`;
    const d = Math.floor(mins / 1440);
    const h = Math.floor((mins % 1440) / 60);
    const m = mins % 60;
    const parts = [];
    if (d > 0) parts.push(`${d} d`);
    if (h > 0) parts.push(`${h} h`);
    if (m > 0 || !parts.length) parts.push(`${m} m`);
    return parts.join(' ');
}

function switchTab(tab) {
    activeTab = ['rundown', 'mappings', 'twitch', 'connection'].includes(tab) ? tab : 'rundown';
    try { localStorage.setItem(TAB_STORAGE_KEY, activeTab); } catch { /* ignore */ }
    document.querySelectorAll('[data-ot-tab]').forEach(btn => {
        const isOn = btn.dataset.otTab === activeTab;
        btn.classList.toggle('active', isOn);
        btn.setAttribute('aria-selected', isOn ? 'true' : 'false');
    });
    document.querySelectorAll('[data-ot-panel]').forEach(panel => {
        panel.hidden = panel.dataset.otPanel !== activeTab;
    });
}

function updateConnPill() {
    const pill = $('ot-conn-pill');
    if (!pill) return;
    if (!ontimeEnabled) {
        pill.className = 'ot-pill';
        pill.textContent = 'Disabled';
        return;
    }
    const st = ontimeState?.status;
    if (st?.connected) {
        pill.className = 'ot-pill is-live';
        pill.textContent = `Connected · ${st.playback || 'ready'}`;
    } else if (st?.lastError) {
        pill.className = 'ot-pill is-warn';
        pill.textContent = 'Reconnecting';
    } else {
        pill.className = 'ot-pill';
        pill.textContent = 'Disconnected';
    }
}

function getRoleColumnsFromMappings() {
    const cols = [];
    const seen = new Set();
    for (const rule of (ontimeState?.mappings || [])) {
        if (!rule.enabled) continue;
        const targetSet = variableSets.find(s => s.id === rule.targetSetId);
        for (const f of (rule.fields || [])) {
            if (f.kind !== 'ref' || seen.has(f.roleKey)) continue;
            const schemaField = targetSet?.fields?.find(sf => sf.key === f.targetField);
            const catalogId = rule.targetMode === 'linked' ? (schemaField?.targetSet || rule.targetSetId) : rule.targetSetId;
            const catalog = variableSets.find(s => s.id === catalogId);
            if (!catalog) continue;
            seen.add(f.roleKey);
            cols.push({
                roleKey: f.roleKey,
                ontimeField: f.ontimeField,
                label: schemaField?.label || f.roleKey,
                catalog
            });
        }
    }
    return cols;
}

function renderRundownPanel() {
    const host = $('ot-panel-rundown');
    if (!host) return;
    if (!ontimeEnabled || !ontimeState) {
        host.innerHTML = '';
        return;
    }
    const st = ontimeState.status || {};
    const cfg = ontimeState.config || {};
    const cur = ontimeState.schedule?.current;
    const next = ontimeState.schedule?.next;
    const allEvents = ontimeState.schedule?.allEvents || [];
    const overrides = ontimeState.cueOverrides || {};
    const roleCols = getRoleColumnsFromMappings();
    const nowRef = st.countdownActive ? Date.now() : (cur?.expectedStartMs || Date.now());
    const needsSetup = !st.connected && !allEvents.length;

    host.innerHTML = `
        ${needsSetup ? `
            <div class="ot-card" style="border-color: rgba(56, 189, 248, 0.45);">
                <div class="ot-card-head">
                    <div>
                        <strong>Connect to Ontime Server (Read-Only)</strong>
                        <div style="font-size:0.78rem;color:var(--text-muted);">Enter your LAN or Docker Ontime address (for example <code>http://192.168.1.4:4001</code> or <code>http://ontime:4001</code>). StreamPulse reads your rundown and live clock without modifying Ontime.</div>
                    </div>
                </div>
                <div class="ot-form-grid" style="align-items:end;">
                    <label class="ot-field">
                        <span>Ontime Server URL</span>
                        <input type="text" id="ot-quick-url" value="${esc(cfg.url || 'http://localhost:4001')}" placeholder="http://192.168.1.4:4001">
                    </label>
                    <label class="ot-field">
                        <span>Optional Auth Token (blank for open LAN)</span>
                        <input type="password" id="ot-quick-token" value="${esc(cfg.authToken || '')}" placeholder="Leave blank on open LAN">
                    </label>
                    <div class="ot-toolbar">
                        <button type="button" class="btn primary sm" data-ot-act="save-quick-conn">Save &amp; Connect</button>
                        <button type="button" class="btn sm" data-ot-act="refresh">Test Rundown</button>
                    </div>
                </div>
                ${st.lastError ? `<div class="ot-error">${esc(st.lastError)}</div>` : ''}
            </div>
        ` : ''}

        <div class="ot-hero">
            <div class="ot-now-card is-live">
                <div class="ot-micro">
                    <span>${cur?.isUpNext ? 'Up Next (Break Active)' : 'Current Cue'}</span>
                    <span class="ot-pill ${st.countdownActive ? 'is-live' : ''}">${st.countdownActive ? 'Live Clock' : 'Frozen / Paused'}</span>
                </div>
                <div class="ot-now-title">${esc(cur?.title || 'No active cue')}</div>
                <div class="ot-now-meta">
                    ${cur ? esc([cur.system, cur.systemTech, cur.year, (cur.players || []).join(', ')].filter(Boolean).join(' · ') || 'Waiting for rundown details') : 'Enter your Ontime URL above and click Save & Connect.'}
                </div>
            </div>
            <div class="ot-now-card">
                <div class="ot-micro">
                    <span>Up Next</span>
                    ${next?.expectedStartMs ? `<span class="ot-pill is-accent">${esc(formatRel(next.expectedStartMs - nowRef))}</span>` : ''}
                </div>
                <div class="ot-now-title">${esc(next?.title || 'End of schedule')}</div>
                <div class="ot-now-meta">
                    ${next ? esc([next.system, next.year, (next.players || []).join(', ')].filter(Boolean).join(' · ')) : ''}
                </div>
            </div>
        </div>

        <div class="ot-card">
            <div class="ot-card-head">
                <div>
                    <strong>Live Rundown &amp; StreamPulse Role Overrides</strong>
                    <div style="font-size:0.78rem;color:var(--text-muted);">Ontime owns schedule &amp; timing. Dropdown overrides here stay inside StreamPulse and never write back to Ontime.</div>
                </div>
                <div class="ot-toolbar">
                    <button type="button" class="btn sm" data-ot-act="toggle-auto">
                        Auto-Sync: ${st.autoAssignEnabled ? 'ON' : 'OFF'}
                    </button>
                    <button type="button" class="btn sm" data-ot-act="refresh">Refresh</button>
                    <button type="button" class="btn primary sm" data-ot-act="resync">Re-Sync Active Cue</button>
                    <button type="button" class="btn sm" data-ot-act="validate">Validate Rundown</button>
                </div>
            </div>

            ${validationReport ? `
                <div class="ot-rule-card">
                    <div class="ot-micro">
                        <span>Pre-Show Validation Report</span>
                        <span>${validationReport.matchedRoles} matched · ${validationReport.unmatchedRoles} unmatched roles</span>
                    </div>
                    ${validationReport.issues?.length ? `
                        <div style="display:grid;gap:0.25rem;font-size:0.78rem;">
                            ${validationReport.issues.slice(0, 20).map(i => `<div><strong>${esc(i.cueTitle || i.cueId)}</strong> (${esc(i.roleKey)}): ${esc(i.message)}</div>`).join('')}
                        </div>
                    ` : '<div style="font-size:0.8rem;color:#4ade80;">All mapped roles match entries in your Variable Sets.</div>'}
                </div>
            ` : ''}

            <div class="ot-table-wrap">
                <table class="ot-table">
                    <thead>
                        <tr>
                            <th>Status</th>
                            <th>Title &amp; System</th>
                            <th>In</th>
                            ${roleCols.length ? '<th>Role Assignments (StreamPulse Overrides)</th>' : '<th>Ontime Roles</th>'}
                            <th></th>
                        </tr>
                    </thead>
                    <tbody>
                        ${allEvents.length ? allEvents.map(ev => {
                            const isCurrent = cur?.id === ev.id;
                            const ov = overrides[ev.id];
                            const hasOv = Boolean(ov && Object.keys(ov.roles || {}).length);
                            const relText = ev.expectedStartMs && !isCurrent ? formatRel(ev.expectedStartMs - nowRef) : (isCurrent ? 'NOW' : '—');
                            return `
                                <tr class="${isCurrent ? 'is-active' : ''}${ev.isBreak ? ' is-break' : ''}">
                                    <td>
                                        <span class="ot-pill ${isCurrent ? 'is-live' : (ev.isBreak ? '' : 'is-accent')}">${isCurrent ? 'NOW' : (ev.isBreak ? 'Break' : (ev.cue || 'Cue'))}</span>
                                    </td>
                                    <td>
                                        <div style="font-weight:600;">${esc(ev.title || '(Untitled)')}</div>
                                        <div style="font-size:0.74rem;color:var(--text-muted);">${esc([ev.system, ev.systemTech, ev.year, ev.estimate].filter(Boolean).join(' · '))}</div>
                                    </td>
                                    <td style="white-space:nowrap;font-variant-numeric:tabular-nums;">${esc(relText)}</td>
                                    <td>
                                        ${roleCols.length && !ev.isBreak ? `
                                            <div class="ot-role-grid">
                                                ${roleCols.slice(0, 8).map(col => {
                                                    const ovVal = ov?.roles?.[col.roleKey];
                                                    const isOver = ovVal !== undefined;
                                                    const rawOntime = ev.custom?.[col.ontimeField] || '';
                                                    const roster = (col.catalog.roster || []).filter(e => e && e.enabled !== false);
                                                    const autoMatch = !isOver && rawOntime
                                                        ? roster.find(e => e.id === rawOntime || String(e.label || '').toLowerCase() === rawOntime.toLowerCase())
                                                        : null;
                                                    const currentVal = isOver ? ovVal : (autoMatch?.id || '');
                                                    return `
                                                        <label class="ot-role-cell">
                                                            <span class="ot-role-label">${esc(col.label)}</span>
                                                            <select class="ot-role-select${isOver ? ' is-overridden' : ''}" data-ot-ov-cue="${esc(ev.id)}" data-ot-ov-role="${esc(col.roleKey)}">
                                                                <option value="__reset__">— Ontime (${esc(rawOntime || 'Empty')}) —</option>
                                                                <option value=""${isOver && ovVal === '' ? ' selected' : ''}>(Clear / None)</option>
                                                                ${roster.map(entry => `<option value="${esc(entry.id)}"${currentVal === entry.id ? ' selected' : ''}>${esc(entry.label || entry.id)}</option>`).join('')}
                                                            </select>
                                                        </label>
                                                    `;
                                                }).join('')}
                                            </div>
                                        ` : `<span style="font-size:0.76rem;color:var(--text-muted);">${esc([...(ev.players || []), ...(ev.hosts || []), ...(ev.commentators || [])].join(', ') || '—')}</span>`}
                                    </td>
                                    <td style="white-space:nowrap;">
                                        ${hasOv ? `<button type="button" class="btn sm" data-ot-clear-ov="${esc(ev.id)}">Reset</button>` : ''}
                                    </td>
                                </tr>
                            `;
                        }).join('') : '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:1.25rem;">No rundown cues loaded yet. Enter your Ontime URL above and click Save &amp; Connect.</td></tr>'}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

function renderMappingsPanel() {
    const host = $('ot-panel-mappings');
    if (!host) return;
    if (!ontimeEnabled || !ontimeState) {
        host.innerHTML = '';
        return;
    }
    const cfg = ontimeState.config || {};
    const mappings = ontimeState.mappings || [];

    host.innerHTML = `
        <div class="ot-card">
            <div class="ot-card-head">
                <div>
                    <strong>Schedule Filter &amp; Timing Rules</strong>
                    <div style="font-size:0.78rem;color:var(--text-muted);">Applies to Display Library Schedule overlays, placeholders, and Variable Set syncing.</div>
                </div>
                <button type="button" class="btn primary sm" data-ot-act="save-schedule-rules">Save Rules</button>
            </div>
            <div class="ot-form-grid">
                <label class="ot-field">
                    <span>Break Filter Field</span>
                    <input type="text" id="ot-filter-field" value="${esc(cfg.filterField || 'System_Original')}" placeholder="System_Original">
                </label>
                <label class="ot-field">
                    <span>Filter Out When Contains (comma-separated)</span>
                    <input type="text" id="ot-filter-contains" value="${esc(cfg.filterContains || '')}" placeholder="Break, Intermission">
                </label>
                <label class="ot-field">
                    <span>Overlay Sync Delay (seconds)</span>
                    <input type="number" id="ot-overlay-delay" min="0" max="120" value="${Number(cfg.overlayDelaySeconds) || 0}">
                </label>
                <label class="ot-field">
                    <span>Timezone (optional IANA)</span>
                    <input type="text" id="ot-timezone" value="${esc(cfg.timeZone || '')}" placeholder="Local system time (e.g. America/New_York)">
                </label>
            </div>
        </div>

        <div class="ot-card">
            <div class="ot-card-head">
                <div>
                    <strong>Optional: Auto-Fill Variable Sets from Ontime</strong>
                    <div style="font-size:0.78rem;color:var(--text-muted);">Not required for Schedule Displays or Twitch Category Sync. Use this if you want Ontime cue changes to automatically populate Badges, Lower-Thirds, or Versus from a People catalog.</div>
                </div>
            </div>
            ${!variableSetsEnabled ? `
                <div style="font-size:0.8rem;color:var(--text-muted);">Variable Sets are currently disabled. Enable <strong>Variable Sets</strong> in <a href="/config-editor.html" style="color:var(--accent);">Config Editor</a> if you want to link Ontime roles to Variable Sets.</div>
            ` : `
                <div class="ot-form-grid" style="align-items:end;">
                    <label class="ot-field">
                        <span>People Catalog Set</span>
                        <select id="ot-starter-people">
                            ${variableSets.length
                                ? variableSets.map(s => `<option value="${esc(s.id)}">${esc(s.name || s.id)} (${(s.roster || []).length})</option>`).join('')
                                : '<option value="">No Variable Sets created yet</option>'}
                        </select>
                    </label>
                    <label class="ot-field">
                        <span>Lineup Set ID</span>
                        <input type="text" id="ot-starter-id" value="lineup" placeholder="lineup">
                    </label>
                    <div>
                        <button type="button" class="btn primary sm" data-ot-act="create-starter"${!variableSets.length ? ' disabled' : ''}>Create &amp; Bind Marathon Lineup Set</button>
                    </div>
                </div>
            `}
        </div>

        <div class="ot-card">
            <div class="ot-card-head">
                <strong>Active Variable Set Mappings (${mappings.length})</strong>
            </div>
            ${mappings.length ? mappings.map(rule => `
                <div class="ot-rule-card">
                    <div class="ot-card-head">
                        <div>
                            <strong>${esc(rule.name || rule.targetSetId)}</strong>
                            <span class="ot-pill is-accent" style="margin-left:0.35rem;">${rule.targetMode === 'linked' ? 'Linked Set (Now & Next)' : 'Direct Slots'}</span>
                        </div>
                        <button type="button" class="btn sm" data-ot-del-rule="${esc(rule.id)}">Remove</button>
                    </div>
                    <div class="ot-chip-row">
                        ${(rule.fields || []).map(f => `<span class="ot-chip"><code>${esc(f.ontimeField)}</code> → <code>${esc(f.targetField || `Slot ${f.slot}`)}</code></span>`).join('')}
                    </div>
                </div>
            `).join('') : '<div style="font-size:0.82rem;color:var(--text-muted);">No Variable Set mappings configured yet.</div>'}
        </div>
    `;
}

function renderTwitchPanel() {
    const host = $('ot-panel-twitch');
    if (!host) return;
    const tw = twitchState || { autoUpdateCategory: false, autoUpdateTitle: false, titleTemplate: '{{title}}', createMarkers: false, skipBreaks: true, fallbackCategory: '', mappings: [] };

    host.innerHTML = `
        <div class="ot-card">
            <div class="ot-card-head">
                <div>
                    <strong>Twitch Channel &amp; Category Auto-Sync</strong>
                    <div style="font-size:0.78rem;color:var(--text-muted);">Provider-agnostic: automatically updates your Twitch category/title whenever StreamPulse's active schedule cue changes, or push manually in 1 click.</div>
                </div>
                <div class="ot-toolbar">
                    <button type="button" class="btn sm" data-ot-act="tw-apply">Push Current Game to Twitch</button>
                    <button type="button" class="btn primary sm" data-ot-act="tw-save-cfg">Save Settings</button>
                </div>
            </div>

            <div class="ot-toolbar" style="gap:1rem;">
                <label class="ot-check"><input type="checkbox" id="ot-tw-cat"${tw.autoUpdateCategory ? ' checked' : ''}><span>Auto-update Twitch Category</span></label>
                <label class="ot-check"><input type="checkbox" id="ot-tw-title"${tw.autoUpdateTitle ? ' checked' : ''}><span>Auto-update Stream Title</span></label>
                <label class="ot-check"><input type="checkbox" id="ot-tw-markers"${tw.createMarkers ? ' checked' : ''}><span>Create Stream Marker on new run</span></label>
                <label class="ot-check"><input type="checkbox" id="ot-tw-breaks"${tw.skipBreaks !== false ? ' checked' : ''}><span>Skip break cues</span></label>
            </div>

            <div class="ot-form-grid">
                <label class="ot-field">
                    <span>Stream Title Template</span>
                    <input type="text" id="ot-tw-template" value="${esc(tw.titleTemplate || '{{title}}')}" placeholder="{{title}} — Marathon">
                </label>
                <label class="ot-field">
                    <span>Fallback Category (when title not found)</span>
                    <input type="text" id="ot-tw-fallback" value="${esc(tw.fallbackCategory || '')}" placeholder="Retro or Special Events">
                </label>
            </div>

            ${tw.lastResult ? `
                <div style="font-size:0.78rem;color:var(--text-muted);">
                    Last Twitch push: <strong>${esc(tw.lastResult.itemTitle)}</strong> → ${tw.lastResult.ok ? `Category "${esc(tw.lastResult.categoryName || 'unchanged')}"` : `Error: ${esc(tw.lastResult.error)}`}
                </div>
            ` : ''}
        </div>

        <div class="ot-card">
            <div class="ot-card-head">
                <strong>Category Mapping Overrides (${(tw.mappings || []).length})</strong>
            </div>
            <div class="ot-form-grid" style="align-items:end;">
                <label class="ot-field">
                    <span>Schedule / Game Title Match</span>
                    <input type="text" id="ot-tw-match" placeholder="e.g. Super Mario World 96 Exit">
                </label>
                <label class="ot-field">
                    <span>Match Type</span>
                    <select id="ot-tw-match-type">
                        <option value="exact">Exact (case-insensitive)</option>
                        <option value="contains">Contains</option>
                        <option value="regex">Regex</option>
                    </select>
                </label>
                <label class="ot-field">
                    <span>Twitch Category Name</span>
                    <input type="text" id="ot-tw-cat-name" value="${esc(selectedTwitchMatch.categoryName)}" placeholder="Search or enter Twitch category">
                </label>
                <div class="ot-toolbar">
                    <button type="button" class="btn sm" data-ot-act="tw-search">Search Twitch</button>
                    <button type="button" class="btn primary sm" data-ot-act="tw-add-map">Add Mapping</button>
                </div>
            </div>
            ${twitchSearchHits.length ? `
                <div class="ot-search-results">
                    ${twitchSearchHits.map(c => `<button type="button" class="ot-search-hit" data-ot-pick-tw-cat="${esc(c.name)}" data-ot-pick-tw-id="${esc(c.id)}"><span>${esc(c.name)}</span><span style="font-size:0.72rem;color:var(--text-muted);">ID: ${esc(c.id)}</span></button>`).join('')}
                </div>
            ` : ''}

            <div class="ot-table-wrap">
                <table class="ot-table">
                    <thead>
                        <tr><th>Match</th><th>Type</th><th>Twitch Category</th><th></th></tr>
                    </thead>
                    <tbody>
                        ${(tw.mappings || []).length ? tw.mappings.map(m => `
                            <tr>
                                <td><strong>${esc(m.match)}</strong></td>
                                <td><span class="ot-pill">${esc(m.matchType)}</span></td>
                                <td>${esc(m.categoryName)}${m.categoryId ? ` <span style="font-size:0.72rem;color:var(--text-muted);">(#${esc(m.categoryId)})</span>` : ''}</td>
                                <td style="text-align:right;"><button type="button" class="btn sm" data-ot-del-tw="${esc(m.id)}">Delete</button></td>
                            </tr>
                        `).join('') : '<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:1rem;">No custom category overrides yet. Exact game titles look up automatically on Twitch.</td></tr>'}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

function renderConnectionPanel() {
    const host = $('ot-panel-connection');
    if (!host) return;
    if (!ontimeEnabled || !ontimeState) {
        host.innerHTML = '';
        return;
    }
    const cfg = ontimeState.config || {};
    const st = ontimeState.status || {};
    host.innerHTML = `
        <div class="ot-card">
            <div class="ot-card-head">
                <strong>Ontime Server Connection (Read-Only)</strong>
                <span class="ot-pill ${st.connected ? 'is-live' : ''}">${st.connected ? 'WebSocket Connected' : 'Disconnected'}</span>
            </div>
            <div class="ot-form-grid">
                <label class="ot-field">
                    <span>Ontime Base URL</span>
                    <input type="text" id="ot-url" value="${esc(cfg.url || 'http://localhost:4001')}" placeholder="http://192.168.1.4:4001">
                </label>
                <label class="ot-field">
                    <span>Optional Auth Token (leave blank on open LAN)</span>
                    <input type="password" id="ot-token" value="${esc(cfg.authToken || '')}" placeholder="Optional Bearer token">
                </label>
            </div>
            <div class="ot-toolbar">
                <button type="button" class="btn primary sm" data-ot-act="save-conn">Save &amp; Reconnect</button>
                <button type="button" class="btn sm" data-ot-act="refresh">Test &amp; Fetch Rundown</button>
            </div>
            ${st.lastError ? `<div class="ot-error">${esc(st.lastError)}</div>` : ''}
        </div>

        <div class="ot-card">
            <div class="ot-card-head">
                <strong>Current Cue Inspector (Read-Only)</strong>
            </div>
            <pre class="ot-json-pre">${esc(JSON.stringify(ontimeState.rawCurrent || ontimeState.schedule?.current || {}, null, 2))}</pre>
        </div>
    `;
}

function renderAll() {
    updateConnPill();
    const disabledBanner = $('ot-disabled-banner');
    if (disabledBanner) disabledBanner.hidden = ontimeEnabled;
    renderRundownPanel();
    renderMappingsPanel();
    renderTwitchPanel();
    renderConnectionPanel();
}

async function loadAll() {
    showError('');
    try {
        const [statusRes, varsRes, twRes] = await Promise.all([
            api('/api/ontime/status').catch(() => ({ enabled: false })),
            api('/api/variables').catch(() => ({ sets: [] })),
            api('/api/twitch/category-mappings').catch(() => null)
        ]);
        ontimeEnabled = Boolean(statusRes?.enabled);
        variableSetsEnabled = Boolean(varsRes?.variableSetsEnabled);
        variableSets = Array.isArray(varsRes?.sets) ? varsRes.sets : [];
        twitchState = twRes;
        if (ontimeEnabled) {
            ontimeState = await api('/api/ontime');
        } else {
            ontimeState = null;
            if (activeTab !== 'twitch') switchTab('twitch');
        }
        renderAll();
    } catch (err) {
        showError(err.message);
    }
}

document.addEventListener('click', async e => {
    const tabBtn = e.target.closest('[data-ot-tab]');
    if (tabBtn) {
        switchTab(tabBtn.dataset.otTab);
        return;
    }

    const pickTw = e.target.closest('[data-ot-pick-tw-cat]');
    if (pickTw) {
        selectedTwitchMatch = {
            categoryName: pickTw.dataset.otPickTwCat || '',
            categoryId: pickTw.dataset.otPickTwId || ''
        };
        twitchSearchHits = [];
        const inp = $('ot-tw-cat-name');
        if (inp) inp.value = selectedTwitchMatch.categoryName;
        renderTwitchPanel();
        return;
    }

    const delTw = e.target.closest('[data-ot-del-tw]');
    if (delTw) {
        try {
            twitchState = await api(`/api/twitch/category-mappings/entry/${encodeURIComponent(delTw.dataset.otDelTw)}`, 'DELETE');
            renderTwitchPanel();
            toast('Mapping removed');
        } catch (err) { showError(err.message); }
        return;
    }

    const delRule = e.target.closest('[data-ot-del-rule]');
    if (delRule) {
        try {
            const next = (ontimeState?.mappings || []).filter(m => m.id !== delRule.dataset.otDelRule);
            ontimeState = await api('/api/ontime/mappings', 'POST', { mappings: next });
            renderAll();
            toast('Mapping removed');
        } catch (err) { showError(err.message); }
        return;
    }

    const clearOv = e.target.closest('[data-ot-clear-ov]');
    if (clearOv) {
        try {
            ontimeState = await api(`/api/ontime/overrides/${encodeURIComponent(clearOv.dataset.otClearOv)}`, 'DELETE');
            renderAll();
            toast('Cue overrides cleared');
        } catch (err) { showError(err.message); }
        return;
    }

    const actBtn = e.target.closest('[data-ot-act]');
    if (!actBtn) return;
    const act = actBtn.dataset.otAct;
    showError('');
    try {
        if (act === 'toggle-auto') {
            ontimeState = await api('/api/ontime/auto-assign', 'POST', { enabled: 'toggle' });
            renderAll();
            toast(`Ontime Auto-Sync ${ontimeState.status?.autoAssignEnabled ? 'enabled' : 'paused'}`);
        } else if (act === 'refresh') {
            ontimeState = await api('/api/ontime/refresh', 'POST', {});
            renderAll();
            toast('Refreshed Ontime rundown');
        } else if (act === 'resync') {
            ontimeState = await api('/api/ontime/resync', 'POST', {});
            renderAll();
            toast('Re-synced active cue to Variable Sets');
        } else if (act === 'validate') {
            const res = await api('/api/ontime/validate');
            validationReport = res.report;
            renderRundownPanel();
        } else if (act === 'create-starter') {
            const peopleSetId = $('ot-starter-people')?.value;
            const setId = $('ot-starter-id')?.value || 'lineup';
            const res = await api('/api/ontime/create-starter-set', 'POST', { peopleSetId, setId });
            ontimeState = res.state;
            const varsRes = await api('/api/variables').catch(() => ({ sets: [] }));
            variableSets = Array.isArray(varsRes?.sets) ? varsRes.sets : variableSets;
            renderAll();
            toast(`Created and linked Variable Set "${res.set?.name || setId}"`);
        } else if (act === 'save-schedule-rules') {
            ontimeState = await api('/api/ontime/config', 'POST', {
                filterField: $('ot-filter-field')?.value || 'System_Original',
                filterContains: $('ot-filter-contains')?.value ?? '',
                overlayDelaySeconds: Number($('ot-overlay-delay')?.value) || 0,
                timeZone: $('ot-timezone')?.value || ''
            });
            renderAll();
            toast('Schedule rules saved');
        } else if (act === 'save-conn' || act === 'save-quick-conn') {
            const urlVal = act === 'save-quick-conn' ? $('ot-quick-url')?.value : $('ot-url')?.value;
            const tokVal = act === 'save-quick-conn' ? $('ot-quick-token')?.value : $('ot-token')?.value;
            ontimeState = await api('/api/ontime/config', 'POST', {
                url: urlVal || 'http://localhost:4001',
                authToken: tokVal ?? ''
            });
            renderAll();
            toast('Ontime connection saved');
        } else if (act === 'tw-save-cfg') {
            twitchState = await api('/api/twitch/category-mappings', 'POST', {
                autoUpdateCategory: Boolean($('ot-tw-cat')?.checked),
                autoUpdateTitle: Boolean($('ot-tw-title')?.checked),
                createMarkers: Boolean($('ot-tw-markers')?.checked),
                skipBreaks: Boolean($('ot-tw-breaks')?.checked),
                titleTemplate: $('ot-tw-template')?.value || '{{title}}',
                fallbackCategory: $('ot-tw-fallback')?.value || ''
            });
            renderTwitchPanel();
            toast('Twitch category sync settings saved');
        } else if (act === 'tw-search') {
            const q = ($('ot-tw-cat-name')?.value || $('ot-tw-match')?.value || '').trim();
            const res = await api(`/api/twitch/category-mappings/search?q=${encodeURIComponent(q)}`);
            twitchSearchHits = res.categories || [];
            renderTwitchPanel();
        } else if (act === 'tw-add-map') {
            const match = ($('ot-tw-match')?.value || '').trim();
            const matchType = $('ot-tw-match-type')?.value || 'exact';
            const categoryName = ($('ot-tw-cat-name')?.value || '').trim();
            const categoryId = selectedTwitchMatch.categoryName === categoryName ? selectedTwitchMatch.categoryId : '';
            twitchState = await api('/api/twitch/category-mappings/entry', 'POST', { match, matchType, categoryName, categoryId });
            selectedTwitchMatch = { categoryName: '', categoryId: '' };
            twitchSearchHits = [];
            renderTwitchPanel();
            toast('Category mapping saved');
        } else if (act === 'tw-apply') {
            const res = await api('/api/twitch/category-mappings/apply', 'POST', {});
            twitchState = await api('/api/twitch/category-mappings').catch(() => twitchState);
            renderTwitchPanel();
            if (res.ok) toast(`Updated Twitch channel: ${res.categoryName || res.title || 'ok'}`);
            else showError(res.error || 'Twitch update failed');
        }
    } catch (err) {
        showError(err.message);
    }
});

document.addEventListener('change', async e => {
    const sel = e.target.closest('select[data-ot-ov-cue]');
    if (!sel) return;
    const cueId = sel.dataset.otOvCue;
    const roleKey = sel.dataset.otOvRole;
    try {
        ontimeState = await api(`/api/ontime/overrides/${encodeURIComponent(cueId)}`, 'POST', {
            roles: { [roleKey]: sel.value }
        });
        renderRundownPanel();
        toast('Role assignment updated');
    } catch (err) {
        showError(err.message);
    }
});

function init() {
    try {
        const saved = localStorage.getItem(TAB_STORAGE_KEY);
        if (saved) switchTab(saved);
    } catch { /* ignore */ }
    void loadAll();
    connectLiveSocket({
        reconnectMs: 2500,
        onMessage: msg => {
            if (msg.type === 'ontime-update' || msg.type === 'schedule-feed-update') {
                if (ontimeEnabled) void api('/api/ontime').then(d => { ontimeState = d; renderAll(); }).catch(() => {});
            } else if (msg.type === 'twitch-channel-sync-update' && msg.data) {
                twitchState = msg.data;
                renderTwitchPanel();
            } else if (msg.type === 'variables-update' && Array.isArray(msg.data?.sets)) {
                variableSets = msg.data.sets;
                renderAll();
            }
        }
    });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
