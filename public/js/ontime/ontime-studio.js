/**
 * StreamPulse — Ontime & Schedule Sync Studio Controller
 *
 * Modular 5-tab studio:
 *  1. Live Rundown (inline quick-connect + always-on People Variable Set role dropdowns + validation)
 *  2. Schedule Overlays (1-click Full Schedule & Up-Next Strip creation, OBS URLs, live embedded preview)
 *  3. People & Sync (People Roster + Global Name Association table, multi-rule cue filters, optional Variable Set sync)
 *  4. Twitch Category Sync (PlaceholderPicker Stream Title Template + smart Best-Guess Category Audit + inline Fix)
 *  5. Connection & Inspector (Ontime URL, optional auth token, WebSocket status, raw current cue JSON)
 */

import { connectLiveSocket, esc, toast } from '../shared/client-core.js';
import { renderFiltersTab } from './ontime-filters.js';
import { autoSuggestFieldRows, createMappingsDraft, DEFAULT_FIELD_MAP, getOntimeFieldChoices, renderMappingsTab } from './ontime-mappings.js';
import { getScheduleDisplays, renderOverlaysTab } from './ontime-overlays.js';
import { renderTwitchTab } from './ontime-twitch.js';

const TAB_STORAGE_KEY = 'sp_ontime_active_tab';
const CATALOG_STORAGE_KEY = 'sp_ontime_active_catalog';
const VALID_TABS = ['rundown', 'overlays', 'catalogs', 'filters', 'twitch', 'connection'];

let activeTab = 'rundown';
let ontimeEnabled = false;
let variableSetsEnabled = false;
let ontimeState = null;
let scheduleSnapshot = null;
let twitchState = null;
let variableSets = [];
let allDisplays = [];
let selectedOverlayId = '';
let liveStatusCache = null;
let validationReport = null;

// Draft state for Catalogs & Sync tab
let activeCatalogLinkId = 'people';
let filterDraft = null;
let ruleDraft = null;
let onlyUnmatchedCatalog = false;
let showCustomBuilder = false;

// State for Twitch Category Audit & inline Fix
let auditReport = null;
let auditLoading = false;
let onlyUnmapped = false;
let fixingTitle = '';
let fixSearchQuery = '';
let fixSearchHits = [];
let manualSearchHits = [];
let selectedManualMatch = { categoryName: '', categoryId: '' };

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
    const soonText = (ontimeState?.config?.soonLabel || 'SOON').trim() || 'SOON';
    const thresh = Math.max(0, Number(ontimeState?.config?.soonThresholdMin) || 0);
    if (!Number.isFinite(ms) || ms <= 0) return soonText;
    const mins = Math.ceil(ms / 60000);
    if (mins <= thresh) return soonText;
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

function normalizeTabName(raw) {
    const clean = String(raw || '').trim().toLowerCase();
    if (clean === 'mappings' || clean === 'people') return 'catalogs';
    if (clean === 'rules' || clean === 'fields' || clean === 'schema') return 'filters';
    return VALID_TABS.includes(clean) ? clean : 'rundown';
}

function parseHashRoute(hashStr = window.location.hash) {
    const cleaned = String(hashStr || '').replace(/^#\/?/, '').trim();
    if (!cleaned) return null;
    const [tabPart, subPart] = cleaned.split('/');
    const tab = normalizeTabName(tabPart);
    return {
        tab,
        catalogId: tab === 'catalogs' && subPart ? decodeURIComponent(subPart) : ''
    };
}

function updateUrlHash(tab, catalogId = '') {
    const nextHash = tab === 'catalogs' && catalogId
        ? `#catalogs/${encodeURIComponent(catalogId)}`
        : `#${tab}`;
    if (window.location.hash !== nextHash) {
        try {
            window.history.replaceState(null, '', nextHash);
        } catch {
            window.location.hash = nextHash;
        }
    }
}

function switchTab(tab, { updateHash = true, catalogId = '' } = {}) {
    activeTab = normalizeTabName(tab);
    if (activeTab === 'catalogs' && catalogId) {
        activeCatalogLinkId = catalogId;
        try { localStorage.setItem(CATALOG_STORAGE_KEY, activeCatalogLinkId); } catch { /* ignore */ }
    }
    try { localStorage.setItem(TAB_STORAGE_KEY, activeTab); } catch { /* ignore */ }
    if (updateHash) {
        updateUrlHash(activeTab, activeTab === 'catalogs' ? activeCatalogLinkId : '');
    }
    document.querySelectorAll('[data-ot-tab]').forEach(btn => {
        const isOn = btn.dataset.otTab === activeTab;
        btn.classList.toggle('active', isOn);
        btn.setAttribute('aria-selected', isOn ? 'true' : 'false');
    });
    document.querySelectorAll('[data-ot-panel]').forEach(panel => {
        panel.hidden = panel.dataset.otPanel !== activeTab;
    });
    if (activeTab === 'catalogs') renderMappingsPanel();
    if (activeTab === 'filters') renderFiltersPanel();
    if (activeTab === 'twitch' && !auditReport) {
        void loadTwitchAudit({ lookupTwitch: false });
    }
}

function updateConnPill() {
    const pill = $('ot-conn-pill');
    if (!pill) return;
    if (!ontimeEnabled) {
        pill.className = 'badge';
        pill.textContent = 'Disabled';
        return;
    }
    const st = ontimeState?.status;
    if (st?.connected) {
        pill.className = 'badge badge-success';
        pill.textContent = `Connected · ${st.playback || 'ready'}`;
    } else if (st?.lastError) {
        pill.className = 'badge badge-warn';
        pill.textContent = 'Reconnecting';
    } else {
        pill.className = 'badge';
        pill.textContent = 'Disconnected';
    }
}

function getActivePeopleSet() {
    const id = ontimeState?.config?.peopleSetId || ontimeState?.config?.resolvedPeopleSetId || '';
    if (id) {
        const found = variableSets.find(s => s.id === id);
        if (found) return found;
    }
    return variableSets.find(s => /^(people|volunteers|runners|casters|hosts|talent)$/i.test(String(s.id || ''))
        || /^(people|volunteers|runners|casters|hosts|talent)$/i.test(String(s.name || '').trim())) || null;
}

function getCueRoleSlots(ev, peopleSet) {
    if (!peopleSet) return [];
    const roles = [];
    const seen = new Set();
    const addRole = (roleKey, label, ontimeField) => {
        if (seen.has(roleKey)) return;
        seen.add(roleKey);
        roles.push({ roleKey, label, ontimeField });
    };

    const resolved = ev.resolvedRoles || {};
    const checkList = [
        ['player_1', 'Player 1', 'Player_1'],
        ['player_2', 'Player 2', 'Player_2'],
        ['player_3', 'Player 3', 'Player_3'],
        ['player_4', 'Player 4', 'Player_4'],
        ['commentator_1', 'Commentator 1', 'Commentator_1'],
        ['commentator_2', 'Commentator 2', 'Commentator_2'],
        ['host_1', 'Host 1', 'Host_1'],
        ['host_2', 'Host 2', 'Host_2']
    ];
    for (const [rk, lbl, field] of checkList) {
        if (resolved[rk] || ev.custom?.[field] || ontimeState?.cueOverrides?.[ev.id]?.roles?.[rk] !== undefined) {
            addRole(rk, lbl, field);
        }
    }
    // Always show at least Player 1 & Host 1 if nothing was populated on the cue yet
    if (!roles.length) {
        addRole('player_1', 'Player 1', 'Player_1');
        addRole('host_1', 'Host 1', 'Host_1');
    }
    return roles;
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
    const peopleSet = getActivePeopleSet();
    const roster = (peopleSet?.roster || []).filter(e => e && e.enabled !== false);
    const catalogLinks = Array.isArray(ontimeState.catalogLinks) ? ontimeState.catalogLinks : [];
    const setsById = new Map(variableSets.map(s => [s.id, s]));
    const extraCatalogLinks = catalogLinks
        .filter(l => l && l.kind !== 'people' && l.enabled !== false && l.setId && setsById.has(l.setId))
        .map(l => ({ link: l, set: setsById.get(l.setId), roster: (setsById.get(l.setId).roster || []).filter(e => e && e.enabled !== false) }));
    const hasExtraCatalogs = extraCatalogLinks.length > 0;
    const catalogAudits = Array.isArray(ontimeState.catalogAudits) ? ontimeState.catalogAudits : [];
    const totalUnmatchedCatalogs = catalogAudits.reduce((sum, a) => sum + (Number(a.unmatchedCount) || 0), 0);
    const nowRef = st.countdownActive ? Date.now() : (cur?.expectedStartMs || Date.now());
    const needsSetup = !st.connected && !allEvents.length;

    const renderCueCatalogControls = (ev, ov) => {
        if (ev.isBreak || !hasExtraCatalogs) return '<span style="font-size:0.74rem;color:var(--text-muted);">—</span>';
        const ovCats = ov?.catalogs || {};
        const cells = [];

        const renderSelectCell = ({ label, key, rawVal, matchedMeta, setRoster }) => {
            const isOver = Object.prototype.hasOwnProperty.call(ovCats, key);
            const ovVal = isOver ? ovCats[key] : undefined;
            const currentVal = isOver ? String(ovVal || '') : (matchedMeta?.entryId || '');
            const isUnmatched = !isOver && Boolean(rawVal) && !matchedMeta?.entryId;
            const cls = isOver ? ' is-overridden' : (isUnmatched ? ' is-unmatched' : '');
            const badge = isUnmatched
                ? ' · <span style="color:var(--warn);">Unmatched</span>'
                : (matchedMeta?.status === 'aliased' && !isOver ? ' · <span style="color:var(--accent);">Linked</span>' : '');
            return `
                <label class="ot-role-cell">
                    <span class="ot-role-label">${esc(label)}${badge}</span>
                    <select class="ot-role-select${cls}" data-ot-cat-ov-cue="${esc(ev.id)}" data-ot-cat-ov-key="${esc(key)}">
                        <option value="__reset__">— Ontime (${esc(rawVal || 'Empty')}) —</option>
                        <option value=""${isOver && ovVal === '' ? ' selected' : ''}>(Clear / None)</option>
                        ${setRoster.map(entry => `<option value="${esc(entry.id)}"${currentVal === entry.id ? ' selected' : ''}>${esc(entry.label || entry.id)}</option>`).join('')}
                    </select>
                </label>
            `;
        };

        const renderMultiTagCell = ({ label, key, activeIds, isOver, setRoster }) => {
            const activeSetIds = new Set(activeIds);
            return `
                <div class="ot-role-cell" style="grid-column:1 / -1;">
                    <span class="ot-role-label">${esc(label)}${isOver ? ' · <span style="color:var(--accent);">Overridden</span>' : ''}</span>
                    <div class="ot-tag-toggle-grid" data-ot-tag-group-cue="${esc(ev.id)}" data-ot-tag-group-key="${esc(key)}" data-ot-tag-active="${esc(activeIds.join(','))}">
                        ${setRoster.map(entry => {
                            const isOn = activeSetIds.has(entry.id);
                            return `<button type="button" class="ot-tag-toggle${isOn ? ' is-on' : ''}${isOn && isOver ? ' is-overridden' : ''}" data-ot-cat-tag-cue="${esc(ev.id)}" data-ot-cat-tag-key="${esc(key)}" data-ot-cat-tag-id="${esc(entry.id)}" aria-pressed="${isOn}">${esc(entry.label || entry.id)}</button>`;
                        }).join('')}
                        ${isOver ? `<button type="button" class="ot-tag-toggle" data-ot-cat-tag-reset="${esc(ev.id)}" data-ot-cat-tag-key="${esc(key)}" title="Restore from Ontime">Reset</button>` : ''}
                    </div>
                </div>
            `;
        };

        for (const { link, roster: catRoster } of extraCatalogLinks) {
            if (link.kind === 'systems') {
                cells.push(renderSelectCell({
                    label: 'System',
                    key: 'system',
                    rawVal: ev.rawSystem || ev.system || '',
                    matchedMeta: ev.systemMeta,
                    setRoster: catRoster
                }));
                cells.push(renderSelectCell({
                    label: 'System Tech',
                    key: 'system_tech',
                    rawVal: ev.rawSystemTech || ev.systemTech || '',
                    matchedMeta: ev.systemTechMeta,
                    setRoster: catRoster
                }));
            } else if (link.kind === 'games') {
                cells.push(renderSelectCell({
                    label: 'Game',
                    key: 'game',
                    rawVal: ev.rawTitle || ev.title || '',
                    matchedMeta: ev.gameMeta,
                    setRoster: catRoster
                }));
            } else if (link.kind === 'tags') {
                const isOver = Object.prototype.hasOwnProperty.call(ovCats, 'tags');
                const activeIds = isOver
                    ? (Array.isArray(ovCats.tags) ? ovCats.tags : [])
                    : (ev.tagsMeta || []).map(t => t.entryId).filter(Boolean);
                cells.push(renderMultiTagCell({
                    label: link.name || 'Tags',
                    key: 'tags',
                    activeIds,
                    isOver,
                    setRoster: catRoster
                }));
            } else {
                const fields = link.ontimeFields || [];
                if (!fields.length) {
                    const key = link.id;
                    const resolved = ev.resolvedCatalogs?.[link.id] || null;
                    if (link.multiValue) {
                        const isOver = Object.prototype.hasOwnProperty.call(ovCats, key);
                        const activeIds = isOver
                            ? (Array.isArray(ovCats[key]) ? ovCats[key] : [])
                            : (Array.isArray(resolved) ? resolved.map(r => r.entryId).filter(Boolean) : []);
                        cells.push(renderMultiTagCell({
                            label: link.name,
                            key,
                            activeIds,
                            isOver,
                            setRoster: catRoster
                        }));
                    } else {
                        cells.push(renderSelectCell({
                            label: link.name,
                            key,
                            rawVal: '',
                            matchedMeta: resolved,
                            setRoster: catRoster
                        }));
                    }
                } else {
                    const resolvedMap = ev.resolvedCatalogs?.[link.id] || {};
                    for (const fName of fields) {
                        const key = `${link.id}:${fName}`;
                        if (link.multiValue) {
                            const isOver = Object.prototype.hasOwnProperty.call(ovCats, key);
                            const resolvedArr = Array.isArray(resolvedMap[fName]) ? resolvedMap[fName] : [];
                            const activeIds = isOver
                                ? (Array.isArray(ovCats[key]) ? ovCats[key] : [])
                                : resolvedArr.map(r => r.entryId).filter(Boolean);
                            cells.push(renderMultiTagCell({
                                label: `${link.name} (${fName})`,
                                key,
                                activeIds,
                                isOver,
                                setRoster: catRoster
                            }));
                        } else {
                            const meta = resolvedMap[fName] || null;
                            cells.push(renderSelectCell({
                                label: fields.length > 1 ? `${link.name}: ${fName}` : link.name,
                                key,
                                rawVal: meta?.raw || ev.custom?.[fName] || '',
                                matchedMeta: meta,
                                setRoster: catRoster
                            }));
                        }
                    }
                }
            }
        }
        return cells.length ? `<div class="ot-role-grid">${cells.join('')}</div>` : '<span style="font-size:0.74rem;color:var(--text-muted);">—</span>';
    };

    const renderSystemBadge = ev => {
        if (!ev?.system) return '';
        const meta = ev.systemMeta;
        if (!meta) return esc(ev.system);
        const iconHtml = meta.icon
            ? (meta.iconType === 'icon'
                ? `<i class="${esc(meta.icon)}" style="font-size:12px;" aria-hidden="true"></i>`
                : `<img src="${esc(meta.icon)}" alt="" loading="lazy" referrerpolicy="no-referrer">`)
            : '';
        const borderStyle = meta.color ? ` style="border-color:${esc(meta.color)};"` : '';
        return `<span class="ot-sys-inline"${borderStyle}>${iconHtml}<span>${esc(ev.system)}</span></span>`;
    };

    host.innerHTML = `
        ${needsSetup ? `
            <div class="ot-card is-accent">
                <div class="ot-card-head">
                    <div>
                        <strong class="ot-card-title">Connect to Ontime Server (Read-Only)</strong>
                        <div class="ot-subtext">Enter your LAN or Docker Ontime address (for example <code>http://192.168.1.4:4001</code> or <code>http://ontime:4001</code>). StreamPulse reads your rundown and live clock without modifying Ontime.</div>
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
                        <button type="button" class="btn btn-primary btn-sm" data-ot-act="save-quick-conn">Save &amp; Connect</button>
                        <button type="button" class="btn btn-sm" data-ot-act="refresh">Test Rundown</button>
                    </div>
                </div>
                ${st.lastError ? `<div class="ot-error">${esc(st.lastError)}</div>` : ''}
            </div>
        ` : ''}

        <div class="ot-hero">
            <div class="ot-now-card is-live">
                <div class="ot-micro">
                    <span>${cur?.isUpNext ? 'Up Next (Filtered Cue Active)' : 'Current Cue'}</span>
                    <span class="ot-pill ${st.countdownActive ? 'is-live' : ''}">${st.countdownActive ? 'Live Clock' : 'Frozen / Paused'}</span>
                </div>
                <div class="ot-now-title">${esc(cur?.title || 'No active cue')}</div>
                <div class="ot-now-meta">
                    ${cur ? `${renderSystemBadge(cur)}${cur.system ? ' ' : ''}${esc([cur.systemTech, cur.year, (cur.players || []).join(', ')].filter(Boolean).join(' · ') || (!cur.system ? 'Waiting for rundown details' : ''))}` : 'Enter your Ontime URL above and click Save & Connect.'}
                </div>
            </div>
            <div class="ot-now-card">
                <div class="ot-micro">
                    <span>Up Next</span>
                    ${next?.expectedStartMs ? `<span class="ot-pill is-accent">${esc(formatRel(next.expectedStartMs - nowRef))}</span>` : ''}
                </div>
                <div class="ot-now-title">${esc(next?.title || 'End of schedule')}</div>
                <div class="ot-now-meta">
                    ${next ? `${renderSystemBadge(next)}${next.system ? ' ' : ''}${esc([next.year, (next.players || []).join(', ')].filter(Boolean).join(' · '))}` : ''}
                </div>
            </div>
        </div>

        <div class="ot-card">
            <div class="ot-card-head">
                <div>
                    <strong class="ot-card-title">Live Rundown &amp; Per-Cue Overrides</strong>
                    <div class="ot-subtext">
                        Swapping a person, system, game, tag, or custom catalog entry on any run updates your <strong>Schedule Overlays</strong> and synced Variable Sets immediately without writing back to Ontime.
                        ${totalUnmatchedCatalogs > 0 ? `<button type="button" class="btn btn-sm" style="margin-left:0.4rem;" data-ot-tab="catalogs">Fix ${totalUnmatchedCatalogs} Unmatched Catalog Item${totalUnmatchedCatalogs === 1 ? '' : 's'}</button>` : ''}
                    </div>
                </div>
                <div class="ot-toolbar">
                    <button type="button" class="btn btn-sm" data-ot-tab="overlays">Schedule Overlays</button>
                    <button type="button" class="btn btn-sm" data-ot-act="toggle-auto">
                        Auto-Sync: ${st.autoAssignEnabled ? 'ON' : 'OFF'}
                    </button>
                    <button type="button" class="btn btn-sm" data-ot-act="refresh">Refresh</button>
                    <button type="button" class="btn btn-primary btn-sm" data-ot-act="resync">Re-Sync Active Cue</button>
                    <button type="button" class="btn btn-sm" data-ot-act="validate">Validate Rundown</button>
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
                    ` : '<div class="ot-ok-note">All mapped roles match entries in your Variable Sets.</div>'}
                </div>
            ` : ''}

            <div class="ot-table-wrap">
                <table class="ot-table">
                    <thead>
                        <tr>
                            <th>Status</th>
                            <th>Title &amp; System</th>
                            <th>In</th>
                            <th>${peopleSet ? `People (${esc(peopleSet.name || peopleSet.id)} Set)` : 'Ontime People'}</th>
                            ${hasExtraCatalogs ? '<th>Linked Catalogs (Systems / Games / Tags)</th>' : ''}
                            <th></th>
                        </tr>
                    </thead>
                    <tbody>
                        ${allEvents.length ? allEvents.map(ev => {
                            const isCurrent = cur?.id === ev.id;
                            const ov = overrides[ev.id];
                            const hasOv = Boolean(ov && (Object.keys(ov.roles || {}).length || Object.keys(ov.catalogs || {}).length || Object.keys(ov.metadata || {}).length));
                            const relText = ev.expectedStartMs && !isCurrent ? formatRel(ev.expectedStartMs - nowRef) : (isCurrent ? 'NOW' : '—');
                            const slots = peopleSet && !ev.isBreak ? getCueRoleSlots(ev, peopleSet) : [];
                            return `
                                <tr class="${isCurrent ? 'is-active' : ''}${ev.isBreak ? ' is-break' : ''}">
                                    <td>
                                        <span class="ot-pill ${isCurrent ? 'is-live' : (ev.isBreak ? '' : 'is-accent')}">${isCurrent ? 'NOW' : (ev.isBreak ? 'Filtered' : (ev.cue || 'Cue'))}</span>
                                    </td>
                                    <td>
                                        <div style="font-weight:600;">${esc(ev.title || '(Untitled)')}</div>
                                        <div style="font-size:0.74rem;color:var(--text-muted);display:flex;align-items:center;gap:0.35rem;flex-wrap:wrap;margin-top:0.15rem;">
                                            ${renderSystemBadge(ev)}
                                            <span>${esc([ev.systemTech, ev.year, ev.estimate].filter(Boolean).join(' · '))}</span>
                                        </div>
                                        <details class="ot-cue-metadata">
                                            <summary>Override metadata for this cue</summary>
                                            <div class="ot-form-grid">
                                                <label class="ot-field"><span>System</span><input data-cue-meta="system" maxlength="80" value="${esc(ov?.metadata?.system || '')}" placeholder="Use game or Ontime"></label>
                                                <label class="ot-field"><span>System / hardware used</span><input data-cue-meta="systemTech" maxlength="80" value="${esc(ov?.metadata?.systemTech || '')}" placeholder="Use game or Ontime"></label>
                                                <label class="ot-field"><span>Release year</span><input data-cue-meta="year" maxlength="20" value="${esc(ov?.metadata?.year || '')}" placeholder="Use game or Ontime"></label>
                                                <label class="ot-field"><span>Cover art URL or asset path</span><input data-cue-meta="coverArt" maxlength="500" value="${esc(ov?.metadata?.coverArt || '')}" placeholder="Use game or Ontime"></label>
                                            </div>
                                            <button type="button" class="btn btn-sm" data-ot-cue-metadata="${esc(ev.id)}">Save cue metadata</button>
                                        </details>
                                    </td>
                                    <td style="white-space:nowrap;font-variant-numeric:tabular-nums;">${esc(relText)}</td>
                                    <td>
                                        ${slots.length ? `
                                            <div class="ot-role-grid">
                                                ${slots.map(col => {
                                                    const meta = ev.resolvedRoles?.[col.roleKey] || {};
                                                    const ovVal = ov?.roles?.[col.roleKey];
                                                    const isOver = ovVal !== undefined;
                                                    const isUnmatched = !isOver && meta.status === 'unmatched';
                                                    const rawOntime = meta.raw || ev.custom?.[col.ontimeField] || '';
                                                    const currentVal = isOver ? ovVal : (meta.entryId || '');
                                                    const cls = isOver ? ' is-overridden' : (isUnmatched ? ' is-unmatched' : '');
                                                    return `
                                                        <label class="ot-role-cell">
                                                            <span class="ot-role-label">
                                                                ${esc(col.label)}
                                                                ${isUnmatched ? ' · <span style="color:var(--warn);">Unmatched</span>' : (meta.status === 'aliased' && !isOver ? ' · <span style="color:var(--accent);">Linked</span>' : '')}
                                                            </span>
                                                            <select class="ot-role-select${cls}" data-ot-ov-cue="${esc(ev.id)}" data-ot-ov-role="${esc(col.roleKey)}">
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
                                    ${hasExtraCatalogs ? `<td>${renderCueCatalogControls(ev, ov)}</td>` : ''}
                                    <td style="white-space:nowrap;">
                                        ${hasOv ? `<button type="button" class="btn btn-sm" data-ot-clear-ov="${esc(ev.id)}">Reset</button>` : ''}
                                    </td>
                                </tr>
                            `;
                        }).join('') : `<tr><td colspan="${hasExtraCatalogs ? 6 : 5}" style="text-align:center;color:var(--text-muted);padding:1.25rem;">No rundown cues loaded yet. Enter your Ontime URL above and click Save &amp; Connect.</td></tr>`}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

function renderOverlaysPanel() {
    renderOverlaysTab({
        host: $('ot-panel-overlays'),
        displays: allDisplays,
        selectedOverlayId,
        scheduleSnapshot: scheduleSnapshot || (ontimeState?.schedule ? { provider: 'ontime', ...ontimeState.schedule } : null)
    });
}

function renderMappingsPanel() {
    const host = $('ot-panel-catalogs');
    if (!host) return;
    if (!ontimeEnabled || !ontimeState) {
        host.innerHTML = '';
        return;
    }
    if (!ruleDraft && variableSets.length) {
        ruleDraft = createMappingsDraft(ontimeState, variableSets);
    }
    renderMappingsTab({
        host,
        ontimeState,
        variableSets,
        variableSetsEnabled,
        activeCatalogLinkId,
        ruleDraft,
        onlyUnmatchedCatalog,
        showCustomBuilder
    });
}

function renderFiltersPanel() {
    const host = $('ot-panel-filters');
    if (!host) return;
    if (!ontimeEnabled || !ontimeState) {
        host.innerHTML = '';
        return;
    }
    if (!Array.isArray(filterDraft)) {
        filterDraft = (ontimeState.config?.filters || []).map(f => ({ ...f }));
    }
    renderFiltersTab({
        host,
        ontimeState,
        filterDraft
    });
}

function computeTitlePreview(templateText) {
    const cur = ontimeState?.schedule?.current || scheduleSnapshot?.current || null;
    if (!cur) return '';
    const map = {
        title: cur.title || '',
        subtitle: cur.subtitle || '',
        category: cur.category || '',
        system: cur.system || '',
        system_tech: cur.systemTech || '',
        systemtech: cur.systemTech || '',
        year: cur.year || '',
        players: (cur.players || []).join(', '),
        hosts: (cur.hosts || []).join(', '),
        commentators: (cur.commentators || []).join(', ')
    };
    let out = String(templateText || '{{title}}').replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (full, key) => {
        const lower = key.toLowerCase();
        return Object.prototype.hasOwnProperty.call(map, lower) ? map[lower] : full;
    });
    if (window.OverlayShared?.renderTemplate && liveStatusCache && out.includes('{{')) {
        try {
            out = window.OverlayShared.renderTemplate(out, { ...liveStatusCache, variableSets });
        } catch { /* ignore */ }
    }
    return out.replace(/\s{2,}/g, ' ').trim();
}

function renderTwitchPanel() {
    const tpl = $('ot-tw-template')?.value ?? twitchState?.titleTemplate ?? '{{title}}';
    renderTwitchTab({
        host: $('ot-panel-twitch'),
        twitchState,
        auditReport,
        auditLoading,
        onlyUnmapped,
        fixingTitle,
        fixSearchQuery,
        fixSearchHits,
        manualSearchHits,
        selectedManualMatch,
        titlePreview: computeTitlePreview(tpl)
    });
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
                <button type="button" class="btn btn-primary btn-sm" data-ot-act="save-conn">Save &amp; Reconnect</button>
                <button type="button" class="btn btn-sm" data-ot-act="refresh">Test &amp; Fetch Rundown</button>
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
    renderOverlaysPanel();
    renderMappingsPanel();
    renderFiltersPanel();
    renderTwitchPanel();
    renderConnectionPanel();
}

async function loadTwitchAudit({ lookupTwitch = false } = {}) {
    auditLoading = true;
    renderTwitchPanel();
    try {
        const res = await api(`/api/twitch/category-mappings/validate?lookup=${lookupTwitch ? '1' : '0'}`);
        auditReport = res.report || null;
    } catch (err) {
        showError(err.message);
    } finally {
        auditLoading = false;
        renderTwitchPanel();
    }
}

async function loadAll() {
    showError('');
    try {
        const [statusRes, varsRes, twRes, dispRes, feedRes, sysStatus, auditRes] = await Promise.all([
            api('/api/ontime/status').catch(() => ({ enabled: false })),
            api('/api/variables').catch(() => ({ sets: [] })),
            api('/api/twitch/category-mappings').catch(() => null),
            api('/api/variable-displays').catch(() => ({ displays: [] })),
            api('/api/schedule/feed').catch(() => ({ schedule: null })),
            api('/api/status').catch(() => ({})),
            api('/api/twitch/category-mappings/validate?lookup=0').catch(() => null)
        ]);
        ontimeEnabled = Boolean(statusRes?.enabled);
        variableSetsEnabled = Boolean(varsRes?.variableSetsEnabled);
        variableSets = Array.isArray(varsRes?.sets) ? varsRes.sets : [];
        twitchState = twRes;
        auditReport = auditRes?.report || null;
        allDisplays = Array.isArray(dispRes?.displays) ? dispRes.displays : [];
        scheduleSnapshot = feedRes?.schedule || null;
        liveStatusCache = { ...(sysStatus || {}), variableSets };

        const schedDisplays = getScheduleDisplays(allDisplays);
        if (!selectedOverlayId && schedDisplays.length) selectedOverlayId = schedDisplays[0].id;

        if (ontimeEnabled) {
            ontimeState = await api('/api/ontime');
            filterDraft = (ontimeState.config?.filters || []).map(f => ({ ...f }));
            if (!ruleDraft && variableSets.length) {
                ruleDraft = createMappingsDraft(ontimeState, variableSets);
            }
        } else {
            ontimeState = null;
            if (!['overlays', 'twitch'].includes(activeTab)) switchTab('overlays');
        }
        renderAll();
        if (activeTab === 'twitch') void loadTwitchAudit({ lookupTwitch: false });
    } catch (err) {
        showError(err.message);
    }
}

function captureFilterDraftFromDom() {
    const rows = document.querySelectorAll('[data-ot-filter-idx]');
    if (!rows.length) return;
    filterDraft = [...rows].map(row => ({
        field: row.querySelector('[data-ot-flt-field]')?.value?.trim() || '',
        contains: row.querySelector('[data-ot-flt-contains]')?.value?.trim() || ''
    }));
}

function captureRuleDraftFromDom() {
    if (!ruleDraft) return;
    const nameEl = $('ot-rule-name');
    if (nameEl) ruleDraft.name = nameEl.value;
    const syncCountEl = $('ot-rule-sync-count');
    if (syncCountEl) {
        ruleDraft.syncCount = Number(syncCountEl.value);
        ruleDraft.syncNext = ruleDraft.syncCount > 1;
    }
    const srcInputs = document.querySelectorAll('[data-ot-mf-src]');
    srcInputs.forEach(inp => {
        const idx = Number(inp.dataset.otMfSrc);
        if (ruleDraft.fields[idx]) ruleDraft.fields[idx].ontimeField = inp.value.trim();
    });
}

async function createScheduleOverlay(layout) {
    const isStrip = layout === 'rotating-strip';
    const payload = {
        name: isStrip ? 'Up-Next Rotating Strip' : 'Full Marathon Schedule',
        kind: 'timeline',
        timeline: {
            title: isStrip ? 'UP NEXT' : 'SCHEDULE',
            layout,
            sourceMode: 'schedule',
            showCurrent: !isStrip,
            maxItems: isStrip ? 5 : 4,
            rotateSeconds: 6,
            showSystem: true,
            showYear: true,
            showPlayers: true,
            relativeTimeFormat: isStrip ? 'prefix' : 'short'
        }
    };
    const res = await api('/api/variable-displays', 'POST', payload);
    const saved = res.display || res;
    const dispRes = await api('/api/variable-displays').catch(() => ({ displays: allDisplays }));
    allDisplays = Array.isArray(dispRes?.displays) ? dispRes.displays : allDisplays;
    if (saved?.id) selectedOverlayId = saved.id;
    renderOverlaysPanel();
    toast(`Created "${payload.name}"`);
}

function openTitlePlaceholderPicker() {
    const field = $('ot-tw-template');
    if (!field || !window.PlaceholderPicker) {
        toast('Placeholder picker is not loaded yet');
        return;
    }
    const cur = ontimeState?.schedule?.current || scheduleSnapshot?.current || {};
    const extraValues = {
        title: cur.title || 'Super Mario World',
        system: cur.system || 'SNES',
        system_tech: cur.systemTech || 'Analogue Pocket',
        year: cur.year || '1990',
        players: (cur.players || []).join(', ') || 'Alex, Sam',
        hosts: (cur.hosts || []).join(', ') || 'Riley',
        commentators: (cur.commentators || []).join(', ') || 'Jordan',
        category: cur.category || '96 Exit Race'
    };
    window.PlaceholderPicker.open({
        title: 'Insert Stream Title Placeholder',
        subtitle: 'Insert active schedule details or any live StreamPulse variable into your Twitch stream title.',
        getStatus: () => ({ ...(liveStatusCache || {}), variableSets }),
        extraValues,
        extraGroups: [
            {
                label: 'Current Schedule Run',
                items: [
                    ['title', 'Current Game / Cue Title'],
                    ['system', 'System (Original)'],
                    ['system_tech', 'System (Tech / Hardware)'],
                    ['year', 'Release Year'],
                    ['players', 'Active Players (comma-separated)'],
                    ['hosts', 'Active Hosts'],
                    ['commentators', 'Active Commentators'],
                    ['category', 'Run Category / Game Type']
                ]
            }
        ],
        onWarn: toast,
        onPick: token => {
            window.PlaceholderPicker.insertInto(field, token);
            if (twitchState) twitchState.titleTemplate = field.value;
        }
    });
}

document.addEventListener('click', async e => {
    const tabBtn = e.target.closest('[data-ot-tab]');
    if (tabBtn) {
        e.preventDefault();
        switchTab(tabBtn.dataset.otTab);
        return;
    }

    const selOv = e.target.closest('[data-ot-select-overlay]');
    if (selOv) {
        selectedOverlayId = selOv.dataset.otSelectOverlay || '';
        renderOverlaysPanel();
        return;
    }

    const copyBtn = e.target.closest('[data-ot-copy-url]');
    if (copyBtn) {
        const url = copyBtn.dataset.otCopyUrl || '';
        try {
            await navigator.clipboard.writeText(url);
            toast('Copied OBS Browser Source URL');
        } catch {
            toast('Copy failed — select the URL field to copy');
        }
        return;
    }

    const selCat = e.target.closest('[data-ot-select-catalog]');
    if (selCat) {
        activeCatalogLinkId = selCat.dataset.otSelectCatalog || 'people';
        try { localStorage.setItem(CATALOG_STORAGE_KEY, activeCatalogLinkId); } catch { /* ignore */ }
        if (activeTab === 'catalogs') updateUrlHash('catalogs', activeCatalogLinkId);
        renderMappingsPanel();
        return;
    }

    const addPreset = e.target.closest('[data-ot-add-preset]');
    if (addPreset) {
        const kind = addPreset.dataset.otAddPreset;
        const links = ontimeState?.catalogLinks || [];
        const existing = kind !== 'custom' ? links.find(l => l.kind === kind && !l.virtual) : null;
        if (existing) {
            activeCatalogLinkId = existing.id;
            try { localStorage.setItem(CATALOG_STORAGE_KEY, activeCatalogLinkId); } catch { /* ignore */ }
            if (activeTab === 'catalogs') updateUrlHash('catalogs', activeCatalogLinkId);
            renderMappingsPanel();
            return;
        }
        try {
            const fm = { ...DEFAULT_FIELD_MAP, ...(ontimeState?.config?.fieldMap || {}) };
            const guessSet = kind === 'systems'
                ? variableSets.find(s => /^(systems|consoles|platforms|hardware)$/i.test(s.id) || /^(systems|consoles|platforms|hardware)$/i.test(String(s.name || '').trim()))
                : (kind === 'games'
                    ? variableSets.find(s => /^(games|titles|runs|library)$/i.test(s.id) || /^(games|titles|runs|library)$/i.test(String(s.name || '').trim()))
                    : (kind === 'tags'
                        ? variableSets.find(s => /^(tags|hashtags|categories|badges|labels)$/i.test(s.id) || /^(tags|hashtags|categories|badges|labels)$/i.test(String(s.name || '').trim()))
                        : null));
            const id = kind === 'custom' ? `cat_${Date.now().toString(36)}` : kind;
            const name = kind === 'systems' ? 'Systems' : (kind === 'games' ? 'Games' : (kind === 'tags' ? 'Tags' : (kind === 'people' ? 'People' : 'Custom Catalog')));
            const ontimeFields = kind === 'systems'
                ? [fm.system, fm.systemTech].filter(Boolean)
                : (kind === 'tags' ? [] : []);
            const nextLinks = [
                ...links.filter(l => !l.virtual || l.setId).map(l => ({ ...l })),
                { id, name, kind, setId: guessSet?.id || '', ontimeFields, multiValue: kind === 'tags', syncInGroup: kind === 'tags', syncSlots: false, iconField: '', colorField: '', enabled: true }
            ];
            ontimeState = await api('/api/ontime/catalog-links', 'POST', { catalogLinks: nextLinks });
            activeCatalogLinkId = id;
            try { localStorage.setItem(CATALOG_STORAGE_KEY, activeCatalogLinkId); } catch { /* ignore */ }
            if (activeTab === 'catalogs') updateUrlHash('catalogs', activeCatalogLinkId);
            renderAll();
            toast(`Added ${name} catalog linker`);
        } catch (err) { showError(err.message); }
        return;
    }

    const delCat = e.target.closest('[data-ot-del-catalog]');
    if (delCat) {
        try {
            const id = delCat.dataset.otDelCatalog;
            ontimeState = await api(`/api/ontime/catalog-links/${encodeURIComponent(id)}`, 'DELETE');
            activeCatalogLinkId = ontimeState?.catalogLinks?.[0]?.id || 'people';
            try { localStorage.setItem(CATALOG_STORAGE_KEY, activeCatalogLinkId); } catch { /* ignore */ }
            renderAll();
            toast('Catalog linker removed');
        } catch (err) { showError(err.message); }
        return;
    }

    const addEntryBtn = e.target.closest('[data-ot-add-entry-raw]');
    if (addEntryBtn) {
        const setId = addEntryBtn.dataset.otAddEntrySet;
        const linkId = addEntryBtn.dataset.otAddEntryLink;
        const rawValue = addEntryBtn.dataset.otAddEntryRaw;
        addEntryBtn.disabled = true;
        try {
            const res = await api('/api/ontime/catalog-entries', 'POST', { setId, linkId, rawValue, label: rawValue });
            if (Array.isArray(res.sets)) variableSets = res.sets;
            if (res.state) ontimeState = res.state;
            renderAll();
            toast(`Added "${rawValue}" to Variable Set`);
        } catch (err) {
            addEntryBtn.disabled = false;
            showError(err.message);
        }
        return;
    }

    const delCatAlias = e.target.closest('[data-ot-del-cat-alias-raw]');
    if (delCatAlias) {
        try {
            const linkId = delCatAlias.dataset.otDelCatAliasLink || 'people';
            const rawVal = delCatAlias.dataset.otDelCatAliasRaw || '';
            ontimeState = await api(`/api/ontime/catalog-aliases/${encodeURIComponent(linkId)}/${encodeURIComponent(rawVal)}`, 'DELETE');
            renderAll();
            toast('Catalog association reset');
        } catch (err) { showError(err.message); }
        return;
    }

    const delAlias = e.target.closest('[data-ot-del-alias]');
    if (delAlias) {
        try {
            ontimeState = await api(`/api/ontime/people-aliases/${encodeURIComponent(delAlias.dataset.otDelAlias)}`, 'DELETE');
            renderAll();
            toast('Person association reset');
        } catch (err) { showError(err.message); }
        return;
    }

    // Inline Twitch audit fix toggle
    const fixBtn = e.target.closest('[data-ot-fix-game]');
    if (fixBtn) {
        const title = fixBtn.dataset.otFixGame || '';
        if (fixingTitle && fixingTitle.toLowerCase() === title.toLowerCase()) {
            fixingTitle = '';
            fixSearchHits = [];
        } else {
            fixingTitle = title;
            fixSearchQuery = title;
            const existingItem = (auditReport?.items || []).find(i => i.title.toLowerCase() === title.toLowerCase());
            fixSearchHits = existingItem?.suggestions || [];
            renderTwitchPanel();
            if (!fixSearchHits.length) {
                try {
                    const res = await api(`/api/twitch/category-mappings/search?q=${encodeURIComponent(title)}`);
                    fixSearchHits = res.categories || [];
                } catch { /* ignore */ }
            }
        }
        renderTwitchPanel();
        return;
    }

    const cueMetadata = e.target.closest('[data-ot-cue-metadata]');
    if (cueMetadata) {
        try {
            const fields = cueMetadata.closest('.ot-cue-metadata');
            const metadata = Object.fromEntries([...fields.querySelectorAll('[data-cue-meta]')].map(input => [input.dataset.cueMeta, input.value]));
            ontimeState = await api(`/api/ontime/overrides/${encodeURIComponent(cueMetadata.dataset.otCueMetadata)}`, 'POST', { metadata });
            renderAll();
            toast('Cue metadata saved');
        } catch (err) { showError(err.message); }
        return;
    }

    const gameMetadata = e.target.closest('[data-ot-game-metadata]');
    if (gameMetadata) {
        try {
            const title = gameMetadata.dataset.otGameMetadata;
            twitchState = await api('/api/twitch/category-mappings/entry', 'POST', {
                match: title, matchType: 'exact',
                metadata: {
                    system: $('ot-game-system')?.value || '',
                    systemTech: $('ot-game-system-tech')?.value || '',
                    year: $('ot-game-year')?.value || '',
                    coverArt: $('ot-game-art')?.value || ''
                }
            });
            await loadTwitchAudit({ lookupTwitch: false });
            toast('Game metadata saved');
        } catch (err) { showError(err.message); }
        return;
    }

    // Pick a Twitch category hit inside inline fixer or 1-click Accept Best Guess
    const fixPick = e.target.closest('[data-ot-fix-pick-game]');
    if (fixPick) {
        try {
            const gameTitle = fixPick.dataset.otFixPickGame || '';
            const categoryName = fixPick.dataset.otFixPickCat || '';
            const categoryId = fixPick.dataset.otFixPickId || '';
            twitchState = await api('/api/twitch/category-mappings/entry', 'POST', {
                match: gameTitle,
                matchType: 'exact',
                categoryName,
                categoryId
            });
            if (fixingTitle.toLowerCase() === gameTitle.toLowerCase()) {
                fixingTitle = '';
                fixSearchHits = [];
            }
            await loadTwitchAudit({ lookupTwitch: false });
            toast(`Mapped "${gameTitle}" → ${categoryName}`);
        } catch (err) { showError(err.message); }
        return;
    }

    const pickTw = e.target.closest('[data-ot-pick-tw-cat]');
    if (pickTw) {
        selectedManualMatch = {
            categoryName: pickTw.dataset.otPickTwCat || '',
            categoryId: pickTw.dataset.otPickTwId || ''
        };
        manualSearchHits = [];
        renderTwitchPanel();
        return;
    }

    const delTw = e.target.closest('[data-ot-del-tw]');
    if (delTw) {
        try {
            twitchState = await api(`/api/twitch/category-mappings/entry/${encodeURIComponent(delTw.dataset.otDelTw)}`, 'DELETE');
            await loadTwitchAudit({ lookupTwitch: false });
            toast('Mapping removed');
        } catch (err) { showError(err.message); }
        return;
    }

    const delFilter = e.target.closest('[data-ot-del-filter]');
    if (delFilter) {
        captureFilterDraftFromDom();
        filterDraft.splice(Number(delFilter.dataset.otDelFilter), 1);
        renderFiltersPanel();
        return;
    }

    const delFieldRow = e.target.closest('[data-ot-mf-del]');
    if (delFieldRow && ruleDraft) {
        captureRuleDraftFromDom();
        ruleDraft.fields.splice(Number(delFieldRow.dataset.otMfDel), 1);
        renderMappingsPanel();
        return;
    }

    const editRule = e.target.closest('[data-ot-edit-rule]');
    if (editRule) {
        const found = (ontimeState?.mappings || []).find(m => m.id === editRule.dataset.otEditRule);
        if (found) {
            showCustomBuilder = true;
            ruleDraft = createMappingsDraft(ontimeState, variableSets, found);
            renderMappingsPanel();
        }
        return;
    }

    const delRule = e.target.closest('[data-ot-del-rule]');
    if (delRule) {
        try {
            const next = (ontimeState?.mappings || []).filter(m => m.id !== delRule.dataset.otDelRule);
            ontimeState = await api('/api/ontime/mappings', 'POST', { mappings: next });
            if (ruleDraft?.id === delRule.dataset.otDelRule) {
                ruleDraft = createMappingsDraft(ontimeState, variableSets);
            }
            renderAll();
            toast('Mapping removed');
        } catch (err) { showError(err.message); }
        return;
    }

    const tagResetBtn = e.target.closest('[data-ot-cat-tag-reset]');
    if (tagResetBtn) {
        const cueId = tagResetBtn.dataset.otCatTagReset;
        const key = tagResetBtn.dataset.otCatTagKey;
        try {
            ontimeState = await api(`/api/ontime/overrides/${encodeURIComponent(cueId)}`, 'POST', {
                catalogs: { [key]: '__reset__' }
            });
            renderAll();
            toast('Tag override reset to Ontime');
        } catch (err) { showError(err.message); }
        return;
    }

    const tagToggleBtn = e.target.closest('[data-ot-cat-tag-cue]');
    if (tagToggleBtn) {
        const cueId = tagToggleBtn.dataset.otCatTagCue;
        const key = tagToggleBtn.dataset.otCatTagKey;
        const entryId = tagToggleBtn.dataset.otCatTagId;
        const groupEl = tagToggleBtn.closest('[data-ot-tag-active]');
        const currentIds = (groupEl?.dataset.otTagActive || '').split(',').filter(Boolean);
        const nextIds = currentIds.includes(entryId)
            ? currentIds.filter(id => id !== entryId)
            : [...currentIds, entryId];
        try {
            ontimeState = await api(`/api/ontime/overrides/${encodeURIComponent(cueId)}`, 'POST', {
                catalogs: { [key]: nextIds }
            });
            renderAll();
            toast('Updated run tags across schedule & Variable Sets');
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
        if (act === 'create-overlay-stacked') {
            await createScheduleOverlay('stacked-schedule');
        } else if (act === 'create-overlay-strip') {
            await createScheduleOverlay('rotating-strip');
        } else if (act === 'toggle-custom-builder') {
            showCustomBuilder = !showCustomBuilder;
            renderMappingsPanel();
        } else if (act === 'toggle-auto') {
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
        } else if (act === 'add-filter') {
            captureFilterDraftFromDom();
            filterDraft = Array.isArray(filterDraft) ? filterDraft : [];
            filterDraft.push({ field: 'System_Original', contains: '' });
            renderFiltersPanel();
        } else if (act === 'save-schedule-rules') {
            captureFilterDraftFromDom();
            const cleaned = (filterDraft || []).filter(f => f.field && f.contains);
            ontimeState = await api('/api/ontime/config', 'POST', {
                filters: cleaned,
                overlayDelaySeconds: Number($('ot-overlay-delay')?.value) || 0,
                timeZone: $('ot-timezone')?.value || ''
            });
            filterDraft = (ontimeState.config?.filters || []).map(f => ({ ...f }));
            renderAll();
            toast('Schedule filters & timing saved');
        } else if (act === 'rule-autosuggest' && ruleDraft) {
            captureRuleDraftFromDom();
            const setObj = variableSets.find(s => s.id === ruleDraft.targetSetId);
            ruleDraft.fields = autoSuggestFieldRows(setObj, ruleDraft.targetMode, getOntimeFieldChoices(ontimeState));
            renderMappingsPanel();
        } else if (act === 'rule-add-row' && ruleDraft) {
            captureRuleDraftFromDom();
            const nextSlot = ruleDraft.targetMode === 'slots' ? Math.min(24, ruleDraft.fields.length + 1) : 0;
            ruleDraft.fields.push({
                roleKey: `field_${ruleDraft.fields.length + 1}`,
                ontimeField: '',
                targetField: '',
                kind: ruleDraft.targetMode === 'group' ? 'ref_list' : (ruleDraft.targetMode === 'slots' ? 'ref' : 'text'),
                slot: nextSlot,
                spread: ruleDraft.targetMode === 'group'
            });
            renderMappingsPanel();
        } else if (act === 'rule-cancel-edit') {
            ruleDraft = createMappingsDraft(ontimeState, variableSets);
            renderMappingsPanel();
        } else if (act === 'rule-save' && ruleDraft) {
            captureRuleDraftFromDom();
            const setObj = variableSets.find(s => s.id === ruleDraft.targetSetId);
            if (!setObj) throw new Error('Choose a target Variable Set');
            const normalizedFields = (ruleDraft.fields || [])
                .filter(f => f.ontimeField && (ruleDraft.targetMode === 'group' || ruleDraft.targetMode === 'slots' || f.targetField))
                .map((f, idx) => {
                    if (ruleDraft.targetMode === 'group') {
                        return {
                            roleKey: `group_${idx + 1}`,
                            ontimeField: f.ontimeField,
                            targetField: '',
                            kind: 'ref_list',
                            slot: 0,
                            spread: true
                        };
                    }
                    if (ruleDraft.targetMode === 'slots') {
                        const isSpread = Boolean(f.spread) || Number(f.slot) === 0;
                        return {
                            roleKey: isSpread ? `spread_${idx + 1}` : `slot_${f.slot}`,
                            ontimeField: f.ontimeField,
                            targetField: '',
                            kind: isSpread ? 'ref_list' : 'ref',
                            slot: isSpread ? 0 : (Number(f.slot) || 1),
                            spread: isSpread
                        };
                    }
                    const sf = (setObj.fields || []).find(item => item.key === f.targetField);
                    const kind = sf?.type === 'ref_list'
                        ? 'ref_list'
                        : (sf?.type === 'tags' ? 'tags' : (sf?.type === 'ref' ? 'ref' : 'text'));
                    return {
                        roleKey: f.targetField,
                        ontimeField: f.ontimeField,
                        targetField: f.targetField,
                        kind,
                        slot: 0,
                        spread: false
                    };
                });
            if (!normalizedFields.length) throw new Error('Add at least one valid field mapping row');
            if (ruleDraft.targetMode === 'linked' && (!Number.isInteger(ruleDraft.syncCount) || ruleDraft.syncCount < 1 || ruleDraft.syncCount > 24)) {
                throw new Error('Schedule positions must be a whole number from 1 to 24');
            }
            const newRule = {
                id: ruleDraft.id || `otm_${Date.now().toString(36)}`,
                name: (ruleDraft.name || '').trim() || `${setObj.name || setObj.id} Sync`,
                enabled: true,
                targetMode: ruleDraft.targetMode,
                targetSetId: setObj.id,
                nowEntryId: ruleDraft.nowEntryId || 'now',
                nextEntryId: ruleDraft.nextEntryId || 'next',
                syncNext: ruleDraft.syncNext !== false,
                syncCount: ruleDraft.syncCount,
                windowSync: ruleDraft.targetMode === 'linked',
                fields: normalizedFields
            };
            const existing = ontimeState?.mappings || [];
            const idx = existing.findIndex(m => m.id === newRule.id);
            const nextMappings = idx >= 0
                ? existing.map((m, i) => (i === idx ? newRule : m))
                : [...existing, newRule];
            ontimeState = await api('/api/ontime/mappings', 'POST', { mappings: nextMappings });
            ruleDraft = createMappingsDraft(ontimeState, variableSets);
            renderAll();
            toast(`Saved mapping "${newRule.name}"`);
        } else if (act === 'save-catalog-link') {
            const strip = document.querySelector('[data-ot-active-link]');
            const linkId = strip?.dataset.otActiveLink || activeCatalogLinkId;
            const links = ontimeState?.catalogLinks || [];
            const curLink = links.find(l => l.id === linkId);
            if (!curLink) throw new Error('Catalog linker not found');
            const updatedLink = {
                id: curLink.id,
                kind: curLink.kind,
                name: ($('ot-cat-name')?.value || curLink.name || '').trim() || curLink.name,
                setId: $('ot-cat-set')?.value || '',
                ontimeFields: String($('ot-cat-fields')?.value || '').split(',').map(s => s.trim()).filter(Boolean),
                multiValue: Boolean($('ot-cat-multi')?.checked),
                syncInGroup: Boolean($('ot-cat-sync-group')?.checked),
                syncSlots: Boolean($('ot-cat-sync-slots')?.checked),
                iconField: $('ot-cat-icon-field')?.value || '',
                colorField: $('ot-cat-color-field')?.value || '',
                enabled: true
            };
            const nextLinks = links
                .filter(l => !l.virtual || l.id === linkId || l.setId)
                .map(l => (l.id === linkId ? updatedLink : l));
            if (!nextLinks.some(l => l.id === linkId)) nextLinks.push(updatedLink);
            ontimeState = await api('/api/ontime/catalog-links', 'POST', { catalogLinks: nextLinks });
            renderAll();
            toast(`Saved "${updatedLink.name}" catalog linker`);
        } else if (act === 'create-starter') {
            const peopleSetId = $('ot-starter-people')?.value;
            const systemsSetId = $('ot-starter-systems')?.value || '';
            const setId = $('ot-starter-id')?.value || 'lineup';
            const res = await api('/api/ontime/create-starter-set', 'POST', { peopleSetId, systemsSetId, setId });
            ontimeState = res.state;
            const varsRes = await api('/api/variables').catch(() => ({ sets: [] }));
            variableSets = Array.isArray(varsRes?.sets) ? varsRes.sets : variableSets;
            ruleDraft = createMappingsDraft(ontimeState, variableSets);
            renderAll();
            toast(`Created and linked Variable Set "${res.set?.name || setId}"`);
        } else if (act === 'save-conn' || act === 'save-quick-conn') {
            const urlVal = act === 'save-quick-conn' ? $('ot-quick-url')?.value : $('ot-url')?.value;
            const tokVal = act === 'save-quick-conn' ? $('ot-quick-token')?.value : $('ot-token')?.value;
            ontimeState = await api('/api/ontime/config', 'POST', {
                url: urlVal || 'http://localhost:4001',
                authToken: tokVal ?? ''
            });
            renderAll();
            toast('Ontime connection saved');
        } else if (act === 'tw-pick-placeholder') {
            openTitlePlaceholderPicker();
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
        } else if (act === 'tw-audit-twitch') {
            await loadTwitchAudit({ lookupTwitch: true });
        } else if (act === 'tw-accept-all-guesses') {
            const guesses = (auditReport?.items || []).filter(i => !i.matchedByMapping && !i.twitchVerified && i.bestGuess?.id);
            for (const g of guesses) {
                twitchState = await api('/api/twitch/category-mappings/entry', 'POST', {
                    match: g.title,
                    matchType: 'exact',
                    categoryName: g.bestGuess.name,
                    categoryId: g.bestGuess.id
                });
            }
            await loadTwitchAudit({ lookupTwitch: false });
            toast(`Accepted ${guesses.length} best-guess category mappings`);
        } else if (act === 'tw-fix-search') {
            fixSearchQuery = ($('ot-fix-query')?.value || fixingTitle).trim();
            const res = await api(`/api/twitch/category-mappings/search?q=${encodeURIComponent(fixSearchQuery)}`);
            fixSearchHits = res.categories || [];
            renderTwitchPanel();
        } else if (act === 'tw-fix-save-manual') {
            const gameTitle = actBtn.dataset.otGameTitle || fixingTitle;
            const categoryName = ($('ot-fix-query')?.value || '').trim();
            if (!categoryName) throw new Error('Enter a Twitch category name first');
            twitchState = await api('/api/twitch/category-mappings/entry', 'POST', {
                match: gameTitle,
                matchType: 'exact',
                categoryName
            });
            fixingTitle = '';
            fixSearchHits = [];
            await loadTwitchAudit({ lookupTwitch: false });
            toast(`Mapped "${gameTitle}" → ${categoryName}`);
        } else if (act === 'tw-search') {
            const q = ($('ot-tw-cat-name')?.value || $('ot-tw-match')?.value || '').trim();
            const res = await api(`/api/twitch/category-mappings/search?q=${encodeURIComponent(q)}`);
            manualSearchHits = res.categories || [];
            renderTwitchPanel();
        } else if (act === 'tw-add-map') {
            const match = ($('ot-tw-match')?.value || '').trim();
            const matchType = $('ot-tw-match-type')?.value || 'exact';
            const categoryName = ($('ot-tw-cat-name')?.value || '').trim();
            const categoryId = selectedManualMatch.categoryName === categoryName ? selectedManualMatch.categoryId : '';
            twitchState = await api('/api/twitch/category-mappings/entry', 'POST', { match, matchType, categoryName, categoryId });
            selectedManualMatch = { categoryName: '', categoryId: '' };
            manualSearchHits = [];
            await loadTwitchAudit({ lookupTwitch: false });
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

document.addEventListener('input', e => {
    if (e.target.id === 'ot-tw-template') {
        const preview = computeTitlePreview(e.target.value);
        const wrap = $('ot-tw-template-preview-wrap');
        const out = $('ot-tw-template-preview');
        if (out) out.textContent = preview;
        if (wrap) wrap.hidden = !preview;
    }
});

document.addEventListener('change', async e => {
    const t = e.target;
    if (t.matches('[data-ot-tw-filter="unmapped"]')) {
        onlyUnmapped = t.checked;
        renderTwitchPanel();
        return;
    }
    if (t.matches('[data-ot-catalog-filter="unmatched"]')) {
        onlyUnmatchedCatalog = t.checked;
        renderMappingsPanel();
        return;
    }
    if (t.matches('[data-ot-cat-set-link]') || t.id === 'ot-cat-icon-field' || t.id === 'ot-cat-color-field' || t.id === 'ot-cat-multi' || t.id === 'ot-cat-sync-group' || t.id === 'ot-cat-sync-slots') {
        const strip = document.querySelector('[data-ot-active-link]');
        const linkId = t.dataset.otCatSetLink || strip?.dataset.otActiveLink || activeCatalogLinkId;
        const links = ontimeState?.catalogLinks || [];
        const curLink = links.find(l => l.id === linkId);
        if (!curLink) return;
        const setChanged = t.matches('[data-ot-cat-set-link]');
        try {
            const setIdVal = $('ot-cat-set')?.value || '';
            const chosenSet = variableSets.find(s => s.id === setIdVal);
            const autoName = curLink.kind === 'custom' && setChanged && chosenSet && (!curLink.name || curLink.name === 'Custom Catalog')
                ? (chosenSet.name || chosenSet.id)
                : (($('ot-cat-name')?.value || curLink.name || '').trim() || curLink.name);
            const updatedLink = {
                id: curLink.id,
                kind: curLink.kind,
                name: autoName,
                setId: setIdVal,
                ontimeFields: String($('ot-cat-fields')?.value ?? (curLink.ontimeFields || []).join(', ')).split(',').map(s => s.trim()).filter(Boolean),
                multiValue: $('ot-cat-multi') ? Boolean($('ot-cat-multi').checked) : Boolean(curLink.multiValue),
                syncInGroup: $('ot-cat-sync-group') ? Boolean($('ot-cat-sync-group').checked) : Boolean(curLink.syncInGroup),
                syncSlots: $('ot-cat-sync-slots') ? Boolean($('ot-cat-sync-slots').checked) : Boolean(curLink.syncSlots),
                iconField: setChanged ? '' : ($('ot-cat-icon-field')?.value || ''),
                colorField: setChanged ? '' : ($('ot-cat-color-field')?.value || ''),
                enabled: true
            };
            const nextLinks = links
                .filter(l => !l.virtual || l.id === linkId || l.setId)
                .map(l => (l.id === linkId ? updatedLink : l));
            if (!nextLinks.some(l => l.id === linkId)) nextLinks.push(updatedLink);
            ontimeState = await api('/api/ontime/catalog-links', 'POST', { catalogLinks: nextLinks });
            renderAll();
            toast(`Updated "${updatedLink.name}" catalog linker`);
        } catch (err) { showError(err.message); }
        return;
    }
    if (t.matches('[data-ot-cat-alias-raw]')) {
        const linkId = t.dataset.otCatAliasLink || 'people';
        const rawValue = t.dataset.otCatAliasRaw;
        try {
            ontimeState = await api('/api/ontime/catalog-aliases', 'POST', { linkId, rawValue, entryId: t.value || '' });
            renderAll();
            toast(t.value ? `Linked "${rawValue}" across the schedule` : `Cleared alias for "${rawValue}"`);
        } catch (err) { showError(err.message); }
        return;
    }
    if (t.id === 'ot-rule-set' && ruleDraft) {
        const setObj = variableSets.find(s => s.id === t.value);
        const hasRefs = Boolean(setObj?.fields?.some(f => f.type === 'ref'));
        const mode = hasRefs ? 'linked' : ((Number(setObj?.slotsCount) || 0) > 0 ? 'slots' : 'linked');
        ruleDraft = {
            ...ruleDraft,
            targetSetId: t.value,
            targetMode: mode,
            name: ruleDraft.id ? ruleDraft.name : `${setObj?.name || t.value} Sync`,
            fields: autoSuggestFieldRows(setObj, mode, getOntimeFieldChoices(ontimeState))
        };
        renderMappingsPanel();
        return;
    }
    if (t.id === 'ot-rule-mode' && ruleDraft) {
        captureRuleDraftFromDom();
        const setObj = variableSets.find(s => s.id === ruleDraft.targetSetId);
        ruleDraft.targetMode = ['slots', 'group'].includes(t.value) ? t.value : 'linked';
        ruleDraft.fields = autoSuggestFieldRows(setObj, ruleDraft.targetMode, getOntimeFieldChoices(ontimeState));
        renderMappingsPanel();
        return;
    }
    if (t.matches('[data-ot-mf-target]') && ruleDraft) {
        const idx = Number(t.dataset.otMfTarget);
        if (ruleDraft.fields[idx]) ruleDraft.fields[idx].targetField = t.value;
        return;
    }
    if (t.matches('[data-ot-mf-slot]') && ruleDraft) {
        const idx = Number(t.dataset.otMfSlot);
        const val = Number(t.value) || 0;
        if (ruleDraft.fields[idx]) {
            ruleDraft.fields[idx].slot = val;
            ruleDraft.fields[idx].spread = val === 0;
        }
        return;
    }
    const catSel = t.closest('select[data-ot-cat-ov-cue]');
    if (catSel) {
        const cueId = catSel.dataset.otCatOvCue;
        const key = catSel.dataset.otCatOvKey;
        try {
            ontimeState = await api(`/api/ontime/overrides/${encodeURIComponent(cueId)}`, 'POST', {
                catalogs: { [key]: catSel.value }
            });
            renderAll();
            toast('Updated cue mapping across schedule & overlays');
        } catch (err) {
            showError(err.message);
        }
        return;
    }
    const sel = t.closest('select[data-ot-ov-cue]');
    if (!sel) return;
    const cueId = sel.dataset.otOvCue;
    const roleKey = sel.dataset.otOvRole;
    try {
        ontimeState = await api(`/api/ontime/overrides/${encodeURIComponent(cueId)}`, 'POST', {
            roles: { [roleKey]: sel.value }
        });
        renderAll();
        toast('Role updated across schedule & overlays');
    } catch (err) {
        showError(err.message);
    }
});

function isUserEditingPanel(panelId) {
    if (document.querySelector('#sp-picker[open]')) return true;
    const panel = $(panelId);
    if (!panel || panel.hidden) return false;
    const active = document.activeElement;
    return Boolean(active && panel.contains(active) && /^(INPUT|SELECT|TEXTAREA)$/.test(active.tagName));
}

function renderLiveSyncUpdate() {
    updateConnPill();
    const disabledBanner = $('ot-disabled-banner');
    if (disabledBanner) disabledBanner.hidden = ontimeEnabled;
    if (!isUserEditingPanel('ot-panel-rundown')) renderRundownPanel();
    if (!isUserEditingPanel('ot-panel-catalogs')) renderMappingsPanel();
    if (!isUserEditingPanel('ot-panel-filters')) renderFiltersPanel();
    if (!fixingTitle && !isUserEditingPanel('ot-panel-twitch')) renderTwitchPanel();
    if (!isUserEditingPanel('ot-panel-connection')) renderConnectionPanel();
}

function init() {
    try {
        const savedCat = localStorage.getItem(CATALOG_STORAGE_KEY);
        if (savedCat) activeCatalogLinkId = savedCat;
        const hashRoute = parseHashRoute();
        if (hashRoute) {
            switchTab(hashRoute.tab, { updateHash: false, catalogId: hashRoute.catalogId });
        } else {
            const saved = localStorage.getItem(TAB_STORAGE_KEY);
            switchTab(saved || 'rundown', { updateHash: true });
        }
    } catch { /* ignore */ }
    window.addEventListener('hashchange', () => {
        const hashRoute = parseHashRoute();
        if (hashRoute) {
            switchTab(hashRoute.tab, { updateHash: false, catalogId: hashRoute.catalogId });
        }
    });
    void loadAll();
    connectLiveSocket({
        reconnectMs: 2500,
        onMessage: msg => {
            if (msg.type === 'schedule-feed-update' && msg.data) {
                scheduleSnapshot = msg.data;
            }
            if (msg.type === 'ontime-update' || msg.type === 'schedule-feed-update') {
                if (ontimeEnabled) void api('/api/ontime').then(d => { ontimeState = d; renderLiveSyncUpdate(); }).catch(() => {});
            } else if (msg.type === 'twitch-channel-sync-update' && msg.data) {
                twitchState = msg.data;
                if (!fixingTitle && !isUserEditingPanel('ot-panel-twitch')) renderTwitchPanel();
            } else if (msg.type === 'variables-update' && Array.isArray(msg.data?.sets)) {
                variableSets = msg.data.sets;
                if (typeof msg.data.variableSetsEnabled === 'boolean') variableSetsEnabled = msg.data.variableSetsEnabled;
                if (liveStatusCache) liveStatusCache.variableSets = variableSets;
                renderLiveSyncUpdate();
            }
        }
    });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
