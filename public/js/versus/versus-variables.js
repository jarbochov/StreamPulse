/**
 * StreamPulse — Versus Studio Variable Sets Integration
 *
 * Strictly gated on `variable_sets_enabled`. Handles:
 *  - Matchup Scoreboard Variable Set Sync panel (Linked role fields, Live Slots, In Group, All Enabled)
 *  - Per-competitor quick entry picker popover
 *  - Tournament Bracket "From Variable Set..." entrant import modal
 */

import {
    $,
    esc,
    toast,
    activeMatchupData,
    setActiveMatchupData
} from './versus-state.js';

const OPEN_STORAGE_KEY = 'sp_versus_varset_open';
const SVG_CLEAR = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
const SVG_SYNC = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>';
const SVG_LAYERS = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>';

let variableSetsEnabled = false;
let cachedSets = [];
let variableSourceState = null;
let variableSourcePreview = null;
let activePopoverCleanup = null;
let lastPanelError = '';
let panelControlsBound = false;

export function isVariableSetsAvailable() {
    return Boolean(variableSetsEnabled);
}

export function getCachedVariableSets() {
    return cachedSets;
}

function getSetById(setId) {
    return cachedSets.find(s => s && s.id === setId) || null;
}

function getLinkableFields(setObj) {
    return (setObj?.fields || []).filter(f => (f.type === 'ref' || f.type === 'ref_list') && f.targetSet);
}

function suggestTagField(setObj) {
    const fields = setObj?.fields || [];
    const preferred = fields.find(f => /pronoun|tag|handle|char|team|title|role|sub/i.test(`${f.key} ${f.label || ''}`) && ['text', 'select', 'tags'].includes(f.type));
    return preferred ? preferred.key : '';
}

function suggestColorField(setObj) {
    const fields = setObj?.fields || [];
    const colorField = fields.find(f => f.type === 'color');
    return colorField ? colorField.key : '';
}

function suggestRoleFields(setObj) {
    const linkable = getLinkableFields(setObj);
    if (!linkable.length) return [];
    const playerFields = linkable.filter(f => /player|runner|racer|contender|competitor|team|entrant/i.test(`${f.key} ${f.label || ''}`));
    if (playerFields.length) return playerFields.map(f => f.key);
    const firstTarget = linkable[0].targetSet;
    return linkable.filter(f => f.targetSet === firstTarget).map(f => f.key);
}

function parseHexColor(raw) {
    const str = String(raw || '').trim();
    const shortM = str.match(/^#([0-9a-f]{3})$/i);
    if (shortM) {
        const [r, g, b] = shortM[1].split('');
        return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
    }
    const longM = str.match(/^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i);
    return longM ? `#${longM[1]}`.toLowerCase() : '';
}

function formatLocalFieldValue(setObj, entry, fieldKey) {
    if (!entry) return '';
    if (!fieldKey || fieldKey === '$label') return String(entry.label || entry.id || '').trim();
    if (fieldKey === '$id') return String(entry.id || '').trim();
    const field = (setObj?.fields || []).find(f => f.key === fieldKey);
    const raw = entry.values?.[fieldKey];
    if (raw === undefined || raw === null) return '';
    if (!field) return String(raw).trim();
    if (field.type === 'ref') {
        const target = getSetById(field.targetSet);
        const found = target?.roster?.find(e => e.id === String(raw).trim() && e.enabled !== false);
        return found ? String(found.label || found.id || '').trim() : '';
    }
    if (field.type === 'ref_list') {
        const target = getSetById(field.targetSet);
        const ids = Array.isArray(raw) ? raw : (() => { try { return JSON.parse(raw); } catch { return []; } })();
        return (Array.isArray(ids) ? ids : [])
            .map(id => target?.roster?.find(e => e.id === id && e.enabled !== false))
            .filter(Boolean)
            .map(e => String(e.label || e.id || '').trim())
            .filter(Boolean)
            .join(', ');
    }
    if (field.type === 'select') {
        const val = String(raw).trim();
        const opt = (field.options || []).find(o => o.value === val || o.label === val);
        return String(opt?.label || val).trim();
    }
    if (field.type === 'tags') {
        const list = Array.isArray(raw) ? raw : [];
        return list.map(v => {
            const opt = (field.options || []).find(o => o.value === v || o.label === v);
            return String(opt?.label || v).trim();
        }).filter(Boolean).join(', ');
    }
    return String(raw).trim();
}

export function syncVariableSetsVisibility() {
    const enabled = isVariableSetsAvailable();
    const panel = $('matchup-varset-panel');
    if (panel) panel.hidden = !enabled;
    const tourneyBtn = $('btn-tourney-import-varset');
    if (tourneyBtn) tourneyBtn.hidden = !enabled;
    if (!enabled) closeCompetitorVariablePicker();
}

export async function loadVersusVariableSets({ rerender = true } = {}) {
    try {
        const [varsRes, srcRes] = await Promise.all([
            fetch('/api/variables').then(r => (r.ok ? r.json() : null)).catch(() => null),
            fetch('/api/matchup/variable-source').then(r => (r.ok ? r.json() : null)).catch(() => null)
        ]);
        const varsEnabled = varsRes?.variableSetsEnabled === true;
        const srcEnabled = srcRes?.variableSetsEnabled === true;
        variableSetsEnabled = Boolean(varsEnabled || srcEnabled);
        cachedSets = variableSetsEnabled && Array.isArray(varsRes?.sets) ? varsRes.sets : [];
        if (srcRes?.variableSource) variableSourceState = srcRes.variableSource;
        variableSourcePreview = srcRes?.preview || null;
        lastPanelError = '';
        syncVariableSetsVisibility();
        if (rerender) {
            renderMatchupVariableSourcePanel();
            if (activeMatchupData && window.renderMatchupStudio) {
                window.renderMatchupStudio(activeMatchupData);
            }
        }
    } catch (err) {
        console.warn('Error loading Versus variable sets:', err);
    }
}

export function handleVariablesSocketUpdate(payload) {
    if (!payload || typeof payload !== 'object') return;
    const prevEnabled = variableSetsEnabled;
    if (typeof payload.variableSetsEnabled === 'boolean') {
        variableSetsEnabled = payload.variableSetsEnabled;
    }
    if (Array.isArray(payload.sets)) {
        cachedSets = variableSetsEnabled ? payload.sets : [];
    }
    syncVariableSetsVisibility();
    if (variableSetsEnabled) {
        void refreshVariableSourcePreview();
    } else if (prevEnabled) {
        variableSourcePreview = null;
        renderMatchupVariableSourcePanel();
        if (activeMatchupData && window.renderMatchupStudio) {
            window.renderMatchupStudio(activeMatchupData);
        }
    }
}

export function syncVariableSourceFromMatchup(matchup) {
    if (!matchup || typeof matchup !== 'object') return;
    const prevEnabled = variableSetsEnabled;
    if (typeof matchup.variableSetsEnabled === 'boolean') {
        variableSetsEnabled = matchup.variableSetsEnabled;
    }
    if (matchup.variableSource) {
        variableSourceState = matchup.variableSource;
    }
    syncVariableSetsVisibility();
    if (variableSetsEnabled && !prevEnabled) {
        void loadVersusVariableSets({ rerender: true });
        return;
    }
    if (variableSetsEnabled) {
        renderMatchupVariableSourcePanel();
    }
}

async function refreshVariableSourcePreview() {
    if (!variableSetsEnabled) return;
    try {
        const res = await fetch('/api/matchup/variable-source');
        if (!res.ok) return;
        const data = await res.json();
        variableSetsEnabled = Boolean(data.variableSetsEnabled);
        variableSourceState = data.variableSource || variableSourceState;
        variableSourcePreview = data.preview || null;
        syncVariableSetsVisibility();
        renderMatchupVariableSourcePanel();
    } catch { /* ignore background refresh errors */ }
}

async function saveVariableSourcePatch(patch, { syncNow = false, silent = false } = {}) {
    lastPanelError = '';
    try {
        const res = await fetch('/api/matchup/variable-source', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...patch, syncNow })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || res.statusText || 'Failed to update Variable Set sync');
        variableSourceState = data.variableSource || variableSourceState;
        variableSourcePreview = data.preview || null;
        if (data.matchup) {
            setActiveMatchupData(data.matchup);
            if (window.renderMatchupStudio) window.renderMatchupStudio(data.matchup);
        }
        renderMatchupVariableSourcePanel();
        if (!silent) {
            if (syncNow && data.sync?.synced) {
                toast(`Synced ${data.sync.count} competitor${data.sync.count === 1 ? '' : 's'} from Variable Set`);
            } else if (patch.enabled === true) {
                toast('Live Variable Set Follow enabled');
            } else if (patch.enabled === false) {
                toast('Live Variable Set Follow paused');
            }
        }
    } catch (err) {
        lastPanelError = err.message;
        renderMatchupVariableSourcePanel();
    }
}

export async function syncMatchupFromVariableSetNow(e) {
    if (e) {
        e.preventDefault();
        e.stopPropagation();
    }
    if (!variableSetsEnabled) return;
    lastPanelError = '';
    try {
        const res = await fetch('/api/matchup/variable-source/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || res.statusText || 'Sync failed');
        variableSourceState = data.variableSource || variableSourceState;
        variableSourcePreview = data.preview || null;
        if (data.matchup) {
            setActiveMatchupData(data.matchup);
            if (window.renderMatchupStudio) window.renderMatchupStudio(data.matchup);
        }
        renderMatchupVariableSourcePanel();
        if (data.sync?.synced) {
            toast(`Synced ${data.sync.count} competitor${data.sync.count === 1 ? '' : 's'} from Variable Set`);
        } else if (data.sync?.reason) {
            lastPanelError = data.sync.reason;
            renderMatchupVariableSourcePanel();
        }
    } catch (err) {
        lastPanelError = err.message;
        renderMatchupVariableSourcePanel();
    }
}

export async function toggleMatchupVariableFollow(e) {
    if (e) {
        e.preventDefault();
        e.stopPropagation();
    }
    if (!variableSetsEnabled) return;
    const current = variableSourceState || activeMatchupData?.variableSource || {};
    if (!current.setId) {
        lastPanelError = 'Choose a Variable Set first before enabling Live Follow.';
        renderMatchupVariableSourcePanel();
        return;
    }
    await saveVariableSourcePatch({ enabled: !current.enabled });
}

function renderFieldOptions(fields, selected, { includeLabel = false, emptyLabel = '— None —', filterTypes = null } = {}) {
    const opts = [];
    if (includeLabel) {
        opts.push(`<option value="$label"${!selected || selected === '$label' ? ' selected' : ''}>Entry Label (Display Name)</option>`);
    } else {
        opts.push(`<option value=""${!selected ? ' selected' : ''}>${esc(emptyLabel)}</option>`);
    }
    for (const f of (fields || [])) {
        if (filterTypes && !filterTypes.includes(f.type)) continue;
        opts.push(`<option value="${esc(f.key)}"${selected === f.key ? ' selected' : ''}>${esc(f.label || f.key)} (${esc(f.type)})</option>`);
    }
    return opts.join('');
}

function renderSelectorOptions(setObj, selected) {
    const opts = [
        `<option value="active"${selected === 'active' ? ' selected' : ''}>Active / Rotating Entry</option>`
    ];
    const slotsCount = Number(setObj?.slotsCount) || 0;
    for (let i = 0; i < slotsCount; i++) {
        const val = `slot:${i + 1}`;
        const slotName = setObj.slotNames?.[i] ? `Slot ${i + 1} — ${setObj.slotNames[i]}` : `Slot ${i + 1}`;
        opts.push(`<option value="${val}"${selected === val ? ' selected' : ''}>${esc(slotName)}</option>`);
    }
    const roster = (setObj?.roster || []).filter(e => e && e.enabled !== false);
    if (roster.length) {
        opts.push('<optgroup label="Fixed Entry">');
        for (const entry of roster) {
            const val = `entry:${entry.id}`;
            opts.push(`<option value="${esc(val)}"${selected === val ? ' selected' : ''}>${esc(entry.label || entry.id)}</option>`);
        }
        opts.push('</optgroup>');
    }
    return opts.join('');
}

function bindPanelEvents() {
    if (panelControlsBound) return;
    const panel = $('matchup-varset-panel');
    if (!panel) return;
    panelControlsBound = true;

    panel.addEventListener('toggle', () => {
        try { localStorage.setItem(OPEN_STORAGE_KEY, panel.open ? '1' : '0'); } catch { /* ignore */ }
    });

    panel.addEventListener('change', e => {
        const target = e.target;
        const src = variableSourceState || activeMatchupData?.variableSource || {};
        if (target.id === 'vs-var-set') {
            const setId = target.value;
            if (!setId) {
                void saveVariableSourcePatch({ enabled: false, setId: '', roleFields: [] }, { silent: true });
                return;
            }
            const setObj = getSetById(setId);
            const linkable = getLinkableFields(setObj);
            const nextMode = linkable.length ? 'linked' : ((Number(setObj?.slotsCount) || 0) > 0 ? 'slots' : 'all');
            const roleFields = nextMode === 'linked' ? suggestRoleFields(setObj) : [];
            const firstRole = linkable.find(f => roleFields.includes(f.key)) || linkable[0];
            const targetCatalog = nextMode === 'linked' && firstRole ? getSetById(firstRole.targetSet) : setObj;
            const selector = (Number(setObj?.slotsCount) || 0) > 0 ? 'slot:1' : 'active';
            void saveVariableSourcePatch({
                setId,
                mode: nextMode,
                selector,
                roleFields,
                nameField: '$label',
                tagField: suggestTagField(targetCatalog),
                colorField: suggestColorField(targetCatalog),
                titleField: '',
                phaseField: '',
                detailsField: '',
                estimateField: ''
            }, { silent: true });
            return;
        }
        if (target.id === 'vs-var-mode') {
            const mode = target.value;
            const setObj = getSetById(src.setId);
            const linkable = getLinkableFields(setObj);
            const roleFields = mode === 'linked'
                ? (src.roleFields?.length ? src.roleFields : suggestRoleFields(setObj))
                : [];
            const firstRole = linkable.find(f => roleFields.includes(f.key)) || linkable[0];
            const targetCatalog = mode === 'linked' && firstRole ? getSetById(firstRole.targetSet) : setObj;
            void saveVariableSourcePatch({
                mode,
                roleFields,
                tagField: targetCatalog?.fields?.some(f => f.key === src.tagField) ? src.tagField : suggestTagField(targetCatalog),
                colorField: targetCatalog?.fields?.some(f => f.key === src.colorField) ? src.colorField : suggestColorField(targetCatalog)
            }, { silent: true });
            return;
        }
        if (target.id === 'vs-var-selector') {
            void saveVariableSourcePatch({ selector: target.value }, { silent: true });
            return;
        }
        if (target.matches('[data-vs-role-field]')) {
            const checked = [...panel.querySelectorAll('[data-vs-role-field]:checked')].map(el => el.dataset.vsRoleField);
            void saveVariableSourcePatch({ roleFields: checked }, { silent: true });
            return;
        }
        const fieldBind = target.dataset.vsVarField;
        if (fieldBind) {
            void saveVariableSourcePatch({ [fieldBind]: target.value }, { silent: true });
            return;
        }
        const checkBind = target.dataset.vsVarCheck;
        if (checkBind) {
            void saveVariableSourcePatch({ [checkBind]: target.checked }, { silent: true });
        }
    });

    panel.addEventListener('click', e => {
        const clearBtn = e.target.closest('[data-vs-var-clear]');
        if (clearBtn) {
            e.preventDefault();
            void saveVariableSourcePatch({
                enabled: false,
                setId: '',
                roleFields: [],
                tagField: '',
                colorField: '',
                titleField: '',
                phaseField: '',
                detailsField: '',
                estimateField: ''
            }, { silent: true });
            toast('Cleared Variable Set link');
        }
    });
}

export function renderMatchupVariableSourcePanel() {
    const panel = $('matchup-varset-panel');
    if (!panel) return;
    bindPanelEvents();
    syncVariableSetsVisibility();
    if (!variableSetsEnabled) return;

    try {
        const savedOpen = localStorage.getItem(OPEN_STORAGE_KEY);
        if (savedOpen === '1' && !panel.dataset.restoredOpen) {
            panel.open = true;
        }
        panel.dataset.restoredOpen = '1';
    } catch { /* ignore */ }

    const src = variableSourceState || activeMatchupData?.variableSource || {
        enabled: false, setId: '', mode: 'linked', selector: 'slot:1', roleFields: [],
        nameField: '$label', tagField: '', colorField: '',
        titleField: '', phaseField: '', detailsField: '', estimateField: '',
        autoCount: true, resetOnLineupChange: false
    };

    const selectedSet = getSetById(src.setId);
    const linkableFields = getLinkableFields(selectedSet);
    const activeMode = (src.mode === 'linked' && selectedSet && !linkableFields.length) ? 'slots' : (src.mode || 'linked');
    const chosenRoleField = linkableFields.find(f => (src.roleFields || []).includes(f.key)) || linkableFields[0] || null;
    const targetCatalog = activeMode === 'linked' && chosenRoleField ? getSetById(chosenRoleField.targetSet) : selectedSet;

    const statusBadge = $('vs-varset-status-pill');
    if (statusBadge) {
        if (src.enabled && selectedSet) {
            statusBadge.className = 'vs-var-pill is-live';
            statusBadge.textContent = `Live Follow · ${selectedSet.name || selectedSet.id}`;
        } else if (selectedSet) {
            statusBadge.className = 'vs-var-pill is-linked';
            statusBadge.textContent = `Linked · ${selectedSet.name || selectedSet.id}`;
        } else {
            statusBadge.className = 'vs-var-pill';
            statusBadge.textContent = 'Off';
        }
    }

    const headerSyncBtn = $('vs-varset-header-sync');
    if (headerSyncBtn) {
        headerSyncBtn.hidden = !selectedSet;
    }

    const body = $('matchup-varset-body');
    if (!body) return;

    if (!cachedSets.length) {
        body.innerHTML = `
            <div class="vs-var-empty">
                No Variable Sets exist yet. Create a set in <a href="/placeholders.html#sets" target="_blank" rel="noopener">Placeholders &amp; Variables</a> to link competitors and lineups.
            </div>
        `;
        return;
    }

    const preview = variableSourcePreview;
    let previewHtml = '';
    if (selectedSet) {
        if (preview?.ok) {
            const chips = (preview.competitors || []).map((c, idx) => `
                <span class="vs-var-prev-chip">
                    <span class="vs-var-dot" style="background:${esc(c.color || 'var(--accent)')};"></span>
                    <strong>P${idx + 1}:</strong> ${esc(c.name)}${c.tag ? ` <span class="vs-var-prev-tag">${esc(c.tag)}</span>` : ''}
                </span>
            `).join('');
            const metaBits = [
                preview.title ? `Title: ${preview.title}` : '',
                preview.phase ? `Phase: ${preview.phase}` : '',
                preview.details ? `Details: ${preview.details}` : '',
                preview.estimate ? `EST: ${preview.estimate}` : ''
            ].filter(Boolean);
            previewHtml = `
                <div class="vs-var-preview">
                    <div class="vs-var-preview-chips">${chips || '<span class="vs-var-muted">Metadata only</span>'}</div>
                    ${metaBits.length ? `<div class="vs-var-preview-meta">${esc(metaBits.join(' · '))}</div>` : ''}
                </div>
            `;
        } else {
            previewHtml = `
                <div class="vs-var-preview is-empty">
                    <span class="vs-var-muted">${esc(preview?.reason || 'Select role fields or assign entries to preview sync output.')}</span>
                </div>
            `;
        }
    }

    body.innerHTML = `
        ${lastPanelError ? `<div class="vs-var-error" role="alert">${esc(lastPanelError)}</div>` : ''}

        <div class="vs-var-grid-2">
            <label class="vs-var-field">
                <span>Source Variable Set</span>
                <select id="vs-var-set" class="form-control">
                    <option value="">— None (Manual Competitors) —</option>
                    ${cachedSets.map(s => `<option value="${esc(s.id)}"${src.setId === s.id ? ' selected' : ''}>${esc(s.name || s.id)} (${(s.roster || []).length})</option>`).join('')}
                </select>
            </label>
            <label class="vs-var-field">
                <span>Source Mode</span>
                <select id="vs-var-mode" class="form-control"${!selectedSet ? ' disabled' : ''}>
                    ${linkableFields.length ? `<option value="linked"${activeMode === 'linked' ? ' selected' : ''}>Linked Role Fields (e.g. Lineup → People)</option>` : ''}
                    <option value="slots"${activeMode === 'slots' ? ' selected' : ''}>Live Slots (1–4)</option>
                    <option value="group"${activeMode === 'group' ? ' selected' : ''}>In Group Entries (up to 4)</option>
                    <option value="all"${activeMode === 'all' ? ' selected' : ''}>All Enabled Entries (first 4)</option>
                </select>
            </label>
        </div>

        ${selectedSet && activeMode === 'linked' ? `
            <div class="vs-var-linked-box">
                <label class="vs-var-field">
                    <span>Source Entry / Slot</span>
                    <select id="vs-var-selector" class="form-control">
                        ${renderSelectorOptions(selectedSet, src.selector || 'slot:1')}
                    </select>
                </label>
                <div class="vs-var-field">
                    <span>Role Fields to Pull (in order, up to 4 competitors)</span>
                    <div class="vs-var-role-chips">
                        ${linkableFields.map(f => {
                            const checked = (src.roleFields || []).includes(f.key);
                            return `<label class="vs-var-role-chip${checked ? ' is-checked' : ''}">
                                <input type="checkbox" data-vs-role-field="${esc(f.key)}"${checked ? ' checked' : ''}>
                                <span>${esc(f.label || f.key)}</span>
                            </label>`;
                        }).join('')}
                    </div>
                </div>
            </div>
        ` : ''}

        ${selectedSet ? `
            <div class="vs-var-grid-3">
                <label class="vs-var-field">
                    <span>Competitor Name</span>
                    <select class="form-control" data-vs-var-field="nameField">
                        ${renderFieldOptions(targetCatalog?.fields, src.nameField || '$label', { includeLabel: true })}
                    </select>
                </label>
                <label class="vs-var-field">
                    <span>Competitor Tag</span>
                    <select class="form-control" data-vs-var-field="tagField">
                        ${renderFieldOptions(targetCatalog?.fields, src.tagField || '', { emptyLabel: '— Keep Manual —' })}
                    </select>
                </label>
                <label class="vs-var-field">
                    <span>Competitor Color</span>
                    <select class="form-control" data-vs-var-field="colorField">
                        ${renderFieldOptions(targetCatalog?.fields, src.colorField || '', { emptyLabel: '— Keep Default —', filterTypes: ['color', 'text'] })}
                    </select>
                </label>
            </div>

            <div class="vs-var-meta-section">
                <div class="vs-var-micro">Optional Match Info From ${esc(selectedSet.name || selectedSet.id)}</div>
                <div class="vs-var-grid-4">
                    <label class="vs-var-field">
                        <span>Match Title</span>
                        <select class="form-control" data-vs-var-field="titleField">
                            ${renderFieldOptions(selectedSet.fields, src.titleField || '', { emptyLabel: '— Manual —' })}
                        </select>
                    </label>
                    <label class="vs-var-field">
                        <span>Phase</span>
                        <select class="form-control" data-vs-var-field="phaseField">
                            ${renderFieldOptions(selectedSet.fields, src.phaseField || '', { emptyLabel: '— Manual —' })}
                        </select>
                    </label>
                    <label class="vs-var-field">
                        <span>Details</span>
                        <select class="form-control" data-vs-var-field="detailsField">
                            ${renderFieldOptions(selectedSet.fields, src.detailsField || '', { emptyLabel: '— Manual —' })}
                        </select>
                    </label>
                    <label class="vs-var-field">
                        <span>Race EST</span>
                        <select class="form-control" data-vs-var-field="estimateField">
                            ${renderFieldOptions(selectedSet.fields, src.estimateField || '', { emptyLabel: '— Manual —' })}
                        </select>
                    </label>
                </div>
            </div>

            <div class="vs-var-checks">
                <label class="vs-var-check">
                    <input type="checkbox" data-vs-var-check="autoCount"${src.autoCount !== false ? ' checked' : ''}>
                    <span>Auto-adjust competitors (2–4)</span>
                </label>
                <label class="vs-var-check">
                    <input type="checkbox" data-vs-var-check="resetOnLineupChange"${src.resetOnLineupChange ? ' checked' : ''}>
                    <span>Reset scores &amp; race clocks when lineup changes</span>
                </label>
            </div>

            ${previewHtml}

            <div class="vs-var-actions">
                <button type="button" class="btn-secondary btn-sm vs-var-follow-btn${src.enabled ? ' is-on' : ''}" id="btn-vs-var-follow" aria-pressed="${src.enabled ? 'true' : 'false'}" onclick="toggleMatchupVariableFollow(event)">
                    <span class="vs-var-live-dot"></span>
                    Live Follow: ${src.enabled ? 'ON' : 'OFF'}
                </button>
                <button type="button" class="btn-primary btn-sm" id="btn-vs-var-sync" onclick="syncMatchupFromVariableSetNow(event)">
                    ${SVG_SYNC}
                    Sync Now
                </button>
                <button type="button" class="btn-secondary btn-sm" data-vs-var-clear style="margin-left:auto;">Clear Link</button>
            </div>
        ` : ''}
    `;
}

// --- Per-Competitor Quick Picker Popover ---

export function closeCompetitorVariablePicker() {
    if (typeof activePopoverCleanup === 'function') {
        activePopoverCleanup();
        activePopoverCleanup = null;
    }
}

export function openCompetitorVariablePicker(slotIndex, anchorEl) {
    closeCompetitorVariablePicker();
    if (!variableSetsEnabled || !cachedSets.length || !anchorEl) return;

    const src = variableSourceState || activeMatchupData?.variableSource || {};
    const selectedSet = getSetById(src.setId);
    const linkable = getLinkableFields(selectedSet);
    const activeRole = linkable.find(f => (src.roleFields || []).includes(f.key)) || linkable[0];
    const linkedCatalog = src.mode === 'linked' && activeRole ? getSetById(activeRole.targetSet) : null;
    let currentSetId = linkedCatalog?.id || selectedSet?.id || cachedSets[0].id;

    const pop = document.createElement('div');
    pop.className = 'vs-var-popover';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', `Pick Player ${slotIndex + 1} from Variable Set`);

    const renderList = query => {
        const setObj = getSetById(currentSetId) || cachedSets[0];
        const q = String(query || '').trim().toLowerCase();
        const tagKey = (src.tagField && setObj?.fields?.some(f => f.key === src.tagField)) ? src.tagField : suggestTagField(setObj);
        const colorKey = (src.colorField && setObj?.fields?.some(f => f.key === src.colorField)) ? src.colorField : suggestColorField(setObj);
        const entries = (setObj?.roster || []).filter(e => {
            if (!e || e.enabled === false) return false;
            if (!q) return true;
            const label = String(e.label || e.id || '').toLowerCase();
            const tag = tagKey ? formatLocalFieldValue(setObj, e, tagKey).toLowerCase() : '';
            return label.includes(q) || tag.includes(q);
        });
        const listEl = pop.querySelector('[data-vs-pop-list]');
        if (!listEl) return;
        if (!entries.length) {
            listEl.innerHTML = '<div class="vs-var-muted" style="padding:.5rem;text-align:center;">No matching entries.</div>';
            return;
        }
        listEl.innerHTML = entries.map(entry => {
            const name = formatLocalFieldValue(setObj, entry, '$label');
            const tag = tagKey ? formatLocalFieldValue(setObj, entry, tagKey) : '';
            const color = colorKey ? parseHexColor(formatLocalFieldValue(setObj, entry, colorKey)) : '';
            return `
                <button type="button" class="vs-var-pop-item" data-vs-pick-entry="${esc(entry.id)}">
                    <span class="vs-var-dot" style="background:${esc(color || 'var(--accent)')};"></span>
                    <span class="vs-var-pop-name">${esc(name)}</span>
                    ${tag ? `<span class="vs-var-prev-tag">${esc(tag)}</span>` : ''}
                </button>
            `;
        }).join('');
    };

    pop.innerHTML = `
        <div class="vs-var-pop-head">
            <select class="form-control" data-vs-pop-set aria-label="Variable Set">
                ${cachedSets.map(s => `<option value="${esc(s.id)}"${s.id === currentSetId ? ' selected' : ''}>${esc(s.name || s.id)}</option>`).join('')}
            </select>
            <button type="button" class="btn-secondary btn-sm" data-vs-pop-close aria-label="Close" style="padding:0.2rem 0.35rem;">${SVG_CLEAR}</button>
        </div>
        <input type="search" class="form-control" data-vs-pop-search placeholder="Filter entries..." autocomplete="off">
        <div class="vs-var-pop-list" data-vs-pop-list></div>
    `;

    document.body.appendChild(pop);
    const rect = anchorEl.getBoundingClientRect();
    const popW = 280;
    const left = Math.max(8, Math.min(window.innerWidth - popW - 8, rect.right - popW));
    const top = Math.min(window.innerHeight - 260, rect.bottom + 6);
    pop.style.left = `${left}px`;
    pop.style.top = `${Math.max(8, top)}px`;

    const searchInput = pop.querySelector('[data-vs-pop-search]');
    const setSelect = pop.querySelector('[data-vs-pop-set]');
    renderList('');
    searchInput?.focus();

    setSelect.addEventListener('change', () => {
        currentSetId = setSelect.value;
        renderList(searchInput.value);
    });
    searchInput.addEventListener('input', () => renderList(searchInput.value));
    pop.addEventListener('click', e => {
        if (e.target.closest('[data-vs-pop-close]')) {
            closeCompetitorVariablePicker();
            return;
        }
        const item = e.target.closest('[data-vs-pick-entry]');
        if (!item) return;
        const setObj = getSetById(currentSetId);
        const entry = setObj?.roster?.find(en => en.id === item.dataset.vsPickEntry);
        if (!entry) return;
        const nameKey = (src.nameField && setObj?.fields?.some(f => f.key === src.nameField)) ? src.nameField : '$label';
        const tagKey = (src.tagField && setObj?.fields?.some(f => f.key === src.tagField)) ? src.tagField : suggestTagField(setObj);
        const colorKey = (src.colorField && setObj?.fields?.some(f => f.key === src.colorField)) ? src.colorField : suggestColorField(setObj);

        const name = formatLocalFieldValue(setObj, entry, nameKey) || entry.label || entry.id;
        const tag = tagKey ? formatLocalFieldValue(setObj, entry, tagKey) : '';
        const color = colorKey ? parseHexColor(formatLocalFieldValue(setObj, entry, colorKey)) : '';

        const nameEl = $(`matchup-comp-name-${slotIndex}`);
        const tagEl = $(`matchup-comp-tag-${slotIndex}`);
        const colorEl = $(`matchup-comp-color-${slotIndex}`);
        if (nameEl) nameEl.value = name;
        if (tagEl && tagKey) tagEl.value = tag;
        if (colorEl && color) colorEl.value = color;
        if (activeMatchupData?.competitors?.[slotIndex]) {
            activeMatchupData.competitors[slotIndex].name = name;
            if (tagKey) activeMatchupData.competitors[slotIndex].tag = tag;
            if (color) activeMatchupData.competitors[slotIndex].color = color;
        }
        closeCompetitorVariablePicker();
        if (window.saveMatchupSettings) window.saveMatchupSettings();
        toast(`Loaded ${name} into Player ${slotIndex + 1}`);
    });

    const onDocDown = e => {
        if (!pop.contains(e.target) && !anchorEl.contains(e.target)) closeCompetitorVariablePicker();
    };
    const onKey = e => {
        if (e.key === 'Escape') closeCompetitorVariablePicker();
    };
    setTimeout(() => {
        document.addEventListener('pointerdown', onDocDown, true);
        document.addEventListener('keydown', onKey, true);
    }, 0);
    activePopoverCleanup = () => {
        document.removeEventListener('pointerdown', onDocDown, true);
        document.removeEventListener('keydown', onKey, true);
        pop.remove();
    };
}

// --- Tournament Bracket Entrants Import Modal ---

function resolveSetEntriesForTournament(setObj, scope) {
    if (!setObj) return [];
    const roster = (setObj.roster || []).filter(e => e && e.enabled !== false);
    if (scope === 'group') return roster.filter(e => e.inGroup);
    if (scope === 'slots') {
        const byId = new Map(roster.map(e => [e.id, e]));
        const ids = Array.isArray(setObj.slots) && setObj.slots.length
            ? setObj.slots
            : (setObj.activeEntry ? [setObj.activeEntry] : []);
        const seen = new Set();
        const out = [];
        for (const id of ids) {
            if (!id || seen.has(id)) continue;
            const found = byId.get(id);
            if (found) { seen.add(id); out.push(found); }
        }
        return out;
    }
    return roster;
}

export async function openTourneyVariableSetModal() {
    if (!variableSetsEnabled) return;
    if (!cachedSets.length) await loadVersusVariableSets({ rerender: false });
    if (!variableSetsEnabled) return;

    const backdrop = document.createElement('div');
    backdrop.className = 'vs-var-modal-backdrop';
    backdrop.innerHTML = `
        <div class="vs-var-modal" role="dialog" aria-label="Import Tournament Entrants from Variable Set">
            <div class="vs-var-modal-head">
                <div style="display:flex;align-items:center;gap:0.45rem;">
                    ${SVG_LAYERS}
                    <div>
                        <strong>Import Entrants from Variable Set</strong>
                        <div class="vs-var-muted" style="font-size:0.74rem;">Populate tournament entrants directly from any Variable Set (up to 32 entrants).</div>
                    </div>
                </div>
                <button type="button" class="btn-secondary btn-sm" data-vt-close aria-label="Close" style="padding:0.25rem 0.4rem;">${SVG_CLEAR}</button>
            </div>
            <div class="vs-var-modal-body" data-vt-body></div>
            <div class="vs-var-modal-foot">
                <button type="button" class="btn-secondary btn-sm" data-vt-close>Cancel</button>
                <button type="button" class="btn-primary btn-sm" data-vt-apply disabled>Import Entrants</button>
            </div>
        </div>
    `;

    const close = () => {
        document.removeEventListener('keydown', onKey, true);
        backdrop.remove();
    };
    const onKey = e => {
        if (e.key === 'Escape') {
            e.stopPropagation();
            close();
        }
    };
    document.addEventListener('keydown', onKey, true);
    backdrop.addEventListener('click', e => {
        if (e.target === backdrop || e.target.closest('[data-vt-close]')) close();
    });
    document.body.appendChild(backdrop);

    const bodyEl = backdrop.querySelector('[data-vt-body]');
    const applyBtn = backdrop.querySelector('[data-vt-apply]');

    if (!cachedSets.length) {
        bodyEl.innerHTML = `<div class="vs-var-empty">No Variable Sets available. Create one in <a href="/placeholders.html#sets" target="_blank" rel="noopener">Placeholders &amp; Variables</a> first.</div>`;
        return;
    }

    let selectedSetId = cachedSets[0].id;
    let scope = 'all';
    let nameField = '$label';
    let tagField = suggestTagField(cachedSets[0]);
    let importMode = 'replace';
    let resolvedEntrants = [];

    const renderBody = () => {
        const setObj = getSetById(selectedSetId) || cachedSets[0];
        const entries = resolveSetEntriesForTournament(setObj, scope).slice(0, 32);
        resolvedEntrants = entries.map(entry => ({
            name: formatLocalFieldValue(setObj, entry, nameField) || entry.label || entry.id,
            tag: tagField ? formatLocalFieldValue(setObj, entry, tagField) : ''
        })).filter(e => e.name);

        bodyEl.innerHTML = `
            <div class="vs-var-grid-2">
                <label class="vs-var-field">
                    <span>Variable Set</span>
                    <select class="form-control" data-vt-set>
                        ${cachedSets.map(s => `<option value="${esc(s.id)}"${s.id === setObj.id ? ' selected' : ''}>${esc(s.name || s.id)} (${(s.roster || []).filter(e => e.enabled !== false).length})</option>`).join('')}
                    </select>
                </label>
                <label class="vs-var-field">
                    <span>Entries to Include</span>
                    <select class="form-control" data-vt-scope>
                        <option value="all"${scope === 'all' ? ' selected' : ''}>All Enabled Entries</option>
                        <option value="group"${scope === 'group' ? ' selected' : ''}>In Group Only</option>
                        <option value="slots"${scope === 'slots' ? ' selected' : ''}>Live Slots Only</option>
                    </select>
                </label>
            </div>
            <div class="vs-var-grid-3">
                <label class="vs-var-field">
                    <span>Entrant Name</span>
                    <select class="form-control" data-vt-name>
                        ${renderFieldOptions(setObj.fields, nameField, { includeLabel: true })}
                    </select>
                </label>
                <label class="vs-var-field">
                    <span>Tag / Subtitle</span>
                    <select class="form-control" data-vt-tag>
                        ${renderFieldOptions(setObj.fields, tagField, { emptyLabel: '— None —' })}
                    </select>
                </label>
                <label class="vs-var-field">
                    <span>List Action</span>
                    <select class="form-control" data-vt-mode>
                        <option value="replace"${importMode === 'replace' ? ' selected' : ''}>Replace Entrants</option>
                        <option value="append"${importMode === 'append' ? ' selected' : ''}>Append to Existing</option>
                    </select>
                </label>
            </div>
            <div class="vs-var-preview">
                <div class="vs-var-micro" style="margin-bottom:0.35rem;">Preview (${resolvedEntrants.length} entrant${resolvedEntrants.length === 1 ? '' : 's'})</div>
                ${resolvedEntrants.length ? `
                    <div class="vs-var-preview-chips">
                        ${resolvedEntrants.map((en, i) => `<span class="vs-var-prev-chip"><strong>#${i + 1}</strong> ${esc(en.name)}${en.tag ? ` <span class="vs-var-prev-tag">${esc(en.tag)}</span>` : ''}</span>`).join('')}
                    </div>
                ` : '<div class="vs-var-muted">No matching enabled entries in this scope.</div>'}
            </div>
        `;

        applyBtn.disabled = resolvedEntrants.length === 0;
        applyBtn.textContent = resolvedEntrants.length
            ? `Import ${resolvedEntrants.length} Entrant${resolvedEntrants.length === 1 ? '' : 's'}`
            : 'Import Entrants';
    };

    bodyEl.addEventListener('change', e => {
        const el = e.target;
        if (el.matches('[data-vt-set]')) {
            selectedSetId = el.value;
            const setObj = getSetById(selectedSetId);
            nameField = '$label';
            tagField = suggestTagField(setObj);
            renderBody();
        } else if (el.matches('[data-vt-scope]')) {
            scope = el.value;
            renderBody();
        } else if (el.matches('[data-vt-name]')) {
            nameField = el.value;
            renderBody();
        } else if (el.matches('[data-vt-tag]')) {
            tagField = el.value;
            renderBody();
        } else if (el.matches('[data-vt-mode]')) {
            importMode = el.value;
        }
    });

    applyBtn.addEventListener('click', () => {
        if (!resolvedEntrants.length) return;
        const lines = resolvedEntrants.map(e => (e.tag ? `${e.name} [${e.tag}]` : e.name));
        const textarea = $('tourney-entrants-text');
        if (textarea) {
            if (importMode === 'append' && textarea.value.trim()) {
                textarea.value = `${textarea.value.trim()}\n${lines.join('\n')}`;
            } else {
                textarea.value = lines.join('\n');
            }
        }
        if (window.syncEntrantsTextToTable) window.syncEntrantsTextToTable();
        if (window.updateTourneySeedPreview) window.updateTourneySeedPreview();
        const setObj = getSetById(selectedSetId);
        toast(`Loaded ${resolvedEntrants.length} entrants from ${setObj?.name || selectedSetId}`);
        close();
    });

    renderBody();
}
