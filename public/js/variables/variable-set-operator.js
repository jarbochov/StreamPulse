// Dedicated live operator console for inline-editing all items and fields of a Variable Set
import { connectLiveSocket } from '../shared/client-core.js';
import { api, esc, pickImage, slugId, state, toast } from './variables-state.js';
import { bindLinkControls, linkControl } from './variables-links.js';
import { ORDER_SORT_SVG, bindSetOrderControls, renderDirectoryOrderPopover, renderOrderGrip, renderOrderModeSelect, renderSlotsOrderPopover } from './set-order-controls.js';
import { getVariableOperatorHash, initVariableOperator, renderVariableOperator, setVariableOperatorTarget, updateVariableOperatorData } from './variable-operator.js';

const STORAGE_KEY = 'streampulse_operator_set';
const LAYOUTS_PREFIX = 'streampulse_operator_layouts_';
const VIEW_PREFIX = 'streampulse_operator_view_';
const VIEW_MODE_PREFIX = 'streampulse_operator_mode_';
const MATRIX_FIELD_PREFIX = 'streampulse_operator_mfield_';
const initialParams = new URLSearchParams(location.search);
const initialLayoutParam = (initialParams.get('layout') || '').trim();
const initialViewParam = (initialParams.get('view') || '').trim().toLowerCase();
const initialFilterParam = (initialParams.get('filter') || '').trim().toLowerCase();
let appliedInitialLayoutParam = false;
const migratedLocalLayouts = new Set();
const SVG_TRASH = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
const SVG_SORT_NONE = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/></svg>';
const SVG_SORT_ASC = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7 14 5-5 5 5"/></svg>';
const SVG_SORT_DESC = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>';
const SVG_CHECK = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';
const SVG_DOT = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><circle cx="12" cy="12" r="5"/></svg>';

function getHashParts() {
    const rawHash = (location.hash || '').replace(/^#/, '').trim();
    if (rawHash) {
        return getHashPartsFromRaw(rawHash);
    }
    return { mode: 'sets', key: '', id: new URLSearchParams(location.search).get('set') || '', matrix: false };
}

function getSetIdFromUrl() {
    return getHashParts().id;
}

const initialHash = getHashParts();
let operatorMode = initialHash.mode || 'sets';
if (initialHash.mode === 'var' || initialHash.mode === 'group') {
    setVariableOperatorTarget(initialHash.mode, initialHash.key);
}
let activeSetId = initialHash.id || localStorage.getItem(STORAGE_KEY) || '';
if (initialHash.id && initialHash.matrix) {
    localStorage.setItem(`${VIEW_MODE_PREFIX}${initialHash.id}`, 'matrix');
} else if (initialHash.id && ['table', 'cards', 'matrix'].includes(initialViewParam)) {
    localStorage.setItem(`${VIEW_MODE_PREFIX}${initialHash.id}`, initialViewParam);
}
let searchQuery = localStorage.getItem('streampulse_operator_search') || '';
let filterMode = ['all', 'enabled', 'group', 'slotted'].includes(initialFilterParam)
    ? initialFilterParam
    : (localStorage.getItem('streampulse_operator_filter') || 'all');
let saveTimer = null;
let saveBadgeTimer = null;
let activeLayoutName = '';
let pendingSave = null;
let saveQueue = Promise.resolve();
let saveError = null;
let trackerBusy = false;
let writesPending = 0;
let unifiedUnlocked = false;
const isUnifiedHost = () => typeof document !== 'undefined' && document.documentElement?.dataset?.operatorHost === 'unified';
const canSyncVariableHash = () => !isUnifiedHost() || document.body?.dataset?.operatorTab === 'variables';
function replaceVariableHash(hash) {
    if (!canSyncVariableHash()) return;
    const url = new URL(location.href);
    url.searchParams.delete('set');
    if (hash && (hash.startsWith('var=') || hash.startsWith('group='))) {
        url.searchParams.delete('view');
        url.searchParams.delete('layout');
        url.searchParams.delete('filter');
    }
    url.hash = hash || '';
    if (url.href !== location.href) history.replaceState(null, '', url);
}

function syncViewUrl(setObj) {
    if (!canSyncVariableHash() || operatorMode !== 'sets' || !setObj) return;
    const url = new URL(location.href);
    url.searchParams.delete('set');
    const viewMode = getViewMode(setObj);
    if (viewMode && viewMode !== 'table') url.searchParams.set('view', viewMode);
    else url.searchParams.delete('view');
    if (activeLayoutName) url.searchParams.set('layout', activeLayoutName);
    else url.searchParams.delete('layout');
    if (filterMode && filterMode !== 'all') url.searchParams.set('filter', filterMode);
    else url.searchParams.delete('filter');
    url.hash = encodeURIComponent(setObj.id);
    if (url.href !== location.href) history.replaceState(null, '', url);
}
const savedRosters = new Map();
const dirtySets = new Set();
const sameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function parseChecklistMap(raw) {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return { ...raw };
    if (typeof raw === 'string' && raw.trim().startsWith('{')) {
        try {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
        } catch {}
    }
    return {};
}

function getHashPartsFromRaw(raw) {
    if (raw.startsWith('var=')) return { mode: 'var', key: decodeURIComponent(raw.slice(4)), id: '', matrix: false };
    if (raw.startsWith('group=')) return { mode: 'group', key: decodeURIComponent(raw.slice(6)), id: '', matrix: false };
    if (raw.startsWith('set=')) return { mode: 'sets', key: '', id: decodeURIComponent(raw.slice(4)), matrix: false };
    if (raw.startsWith('tab=')) return { mode: 'sets', key: '', id: '', matrix: false, ignored: true };
    const hasMatrix = raw.endsWith('/matrix');
    const clean = hasMatrix ? raw.slice(0, -7) : raw;
    return { mode: 'sets', key: '', id: decodeURIComponent(clean), matrix: hasMatrix };
}

function getViewMode(setObj) {
    const hasChecklist = (setObj?.fields || []).some(f => f.type === 'checklist');
    const saved = localStorage.getItem(`${VIEW_MODE_PREFIX}${setObj.id}`);
    if (saved === 'matrix') return hasChecklist ? 'matrix' : 'table';
    if (saved === 'cards') return 'cards';
    return 'table';
}

function setViewMode(setObj, mode) {
    const clean = mode === 'matrix' ? 'matrix' : mode === 'cards' ? 'cards' : 'table';
    localStorage.setItem(`${VIEW_MODE_PREFIX}${setObj.id}`, clean);
}

function getMatrixField(setObj) {
    const checklistFields = (setObj?.fields || []).filter(f => f.type === 'checklist');
    if (!checklistFields.length) return null;
    const savedKey = localStorage.getItem(`${MATRIX_FIELD_PREFIX}${setObj.id}`);
    return checklistFields.find(f => f.key === savedKey) || checklistFields[0];
}

function setMatrixField(setObj, key) {
    localStorage.setItem(`${MATRIX_FIELD_PREFIX}${setObj.id}`, key);
}

function getEntryThumbUrl(setObj, entry) {
    const imgField = (setObj?.fields || []).find(f => f.type === 'image');
    return imgField ? String(entry?.values?.[imgField.key] || '') : '';
}

function getAllColumnDefs(setObj) {
    return [
        { key: '__slot', label: 'On Air', type: 'slot' },
        ...(setObj.fields || []).map(f => ({ key: f.key, label: f.label, type: f.type, field: f })),
        { key: '__flags', label: 'Flags', type: 'flags' }
    ];
}

function getSavedLayouts(setObjOrId) {
    const setObj = typeof setObjOrId === 'string'
        ? (state.sets || []).find(s => s.id === setObjOrId)
        : setObjOrId;
    if (setObj && Array.isArray(setObj.operatorLayouts)) {
        return setObj.operatorLayouts.filter(l => l && l.name);
    }
    const setId = typeof setObjOrId === 'string' ? setObjOrId : setObj?.id;
    if (!setId) return [];
    try {
        const raw = JSON.parse(localStorage.getItem(`${LAYOUTS_PREFIX}${setId}`) || '[]');
        return Array.isArray(raw) ? raw.filter(l => l && l.name) : [];
    } catch { return []; }
}

async function migrateLocalLayoutsToServer(sets = []) {
    for (const setObj of sets) {
        if (!setObj?.id || migratedLocalLayouts.has(setObj.id)) continue;
        migratedLocalLayouts.add(setObj.id);
        let localList = [];
        try {
            const raw = JSON.parse(localStorage.getItem(`${LAYOUTS_PREFIX}${setObj.id}`) || '[]');
            if (Array.isArray(raw)) localList = raw.filter(l => l && l.name);
        } catch {}
        if (!localList.length) continue;
        const serverList = Array.isArray(setObj.operatorLayouts) ? setObj.operatorLayouts : [];
        const existingNames = new Set(serverList.map(l => l.name));
        const toAdd = localList.filter(l => !existingNames.has(l.name));
        if (toAdd.length) {
            try {
                const res = await api(`/api/variables/sets/${encodeURIComponent(setObj.id)}/layouts`, 'PUT', {
                    layouts: [...serverList, ...toAdd]
                });
                if (Array.isArray(res?.operatorLayouts)) setObj.operatorLayouts = res.operatorLayouts;
                localStorage.removeItem(`${LAYOUTS_PREFIX}${setObj.id}`);
            } catch {
                migratedLocalLayouts.delete(setObj.id);
            }
        } else {
            localStorage.removeItem(`${LAYOUTS_PREFIX}${setObj.id}`);
        }
    }
}

function applySavedLayout(setObj, found) {
    if (!setObj || !found) return;
    saveViewConfig(setObj, {
        order: Array.isArray(found.order) ? found.order : getAllColumnDefs(setObj).map(d => d.key),
        visible: Array.isArray(found.visible) ? found.visible : getAllColumnDefs(setObj).map(d => d.key),
        sort: found.sort || { key: '', dir: '' }
    }, found.name);
    if (found.viewMode) setViewMode(setObj, found.viewMode);
    if (found.matrixField) setMatrixField(setObj, found.matrixField);
    if (found.filterMode && ['all', 'enabled', 'group', 'slotted'].includes(found.filterMode)) {
        filterMode = found.filterMode;
        localStorage.setItem('streampulse_operator_filter', filterMode);
        document.querySelectorAll('[data-op-filter]').forEach(b => b.classList.toggle('active', b.dataset.opFilter === filterMode));
    }
}

function getViewConfig(setObj) {
    const defs = getAllColumnDefs(setObj);
    const validKeys = defs.map(d => d.key);
    try {
        const saved = JSON.parse(localStorage.getItem(`${VIEW_PREFIX}${setObj.id}`) || 'null');
        if (saved && Array.isArray(saved.order) && Array.isArray(saved.visible)) {
            const order = saved.order.filter(k => validKeys.includes(k));
            for (const k of validKeys) if (!order.includes(k)) order.push(k);
            const visible = saved.visible.filter(k => validKeys.includes(k));
            const sort = saved.sort && validKeys.includes(saved.sort.key) ? saved.sort : { key: '', dir: '' };
            activeLayoutName = saved.layoutName || '';
            return { order, visible: visible.length ? visible : [...validKeys], sort };
        }
    } catch {}
    activeLayoutName = '';
    return { order: [...validKeys], visible: [...validKeys], sort: { key: '', dir: '' } };
}

function saveViewConfig(setObj, cfg, layoutName = '') {
    activeLayoutName = layoutName;
    localStorage.setItem(`${VIEW_PREFIX}${setObj.id}`, JSON.stringify({ ...cfg, layoutName }));
}

function setSaveBadge(text, isError = false) {
    const el = document.getElementById('op-save-state');
    if (!el) return;
    clearTimeout(saveBadgeTimer);
    el.textContent = text;
    el.className = `op-pill ${isError ? '' : 'is-ok'}`;
    el.tabIndex = isError ? 0 : -1;
    el.setAttribute('role', isError ? 'button' : 'status');
    el.title = isError ? `${saveError?.message || 'Unsaved edits'}. Review and retry pending edits.` : '';
    el.hidden = false;
    if (!isError && text === 'Saved') {
        saveBadgeTimer = setTimeout(() => { el.hidden = true; }, 1800);
    }
}

function getActiveSet() {
    const sets = state.sets || [];
    if (!sets.length) return null;
    const found = sets.find(s => s.id === activeSetId) || sets[0];
    if (found) {
        if (found.id !== activeSetId) {
            activeSetId = found.id;
            localStorage.setItem(STORAGE_KEY, activeSetId);
        }
        if (getSetIdFromUrl() !== found.id && canSyncVariableHash()) {
            replaceVariableHash(encodeURIComponent(found.id));
        }
    }
    return found;
}

function slotAssignmentsForEntry(setObj, entryId) {
    if ((setObj.slotsCount || 0) === 0) {
        return setObj.activeEntry === entryId ? [0] : [];
    }
    const out = [];
    (setObj.slots || []).forEach((id, idx) => {
        if (id === entryId) out.push(idx + 1);
    });
    return out;
}

function matchesFilter(setObj, entry) {
    const slotted = slotAssignmentsForEntry(setObj, entry.id).length > 0;
    if (filterMode === 'enabled' && entry.enabled === false) return false;
    if (filterMode === 'group' && entry.inGroup === false) return false;
    if (filterMode === 'slotted' && !slotted) return false;
    if (searchQuery) {
        const hay = `${entry.label || ''} ${entry.id || ''} ${Object.values(entry.values || {}).join(' ')}`.toLowerCase();
        if (!hay.includes(searchQuery)) return false;
    }
    return true;
}

function renderFieldCell(entry, f) {
    const val = entry.values?.[f.key] ?? (f.type === 'color' ? '#3b82f6' : f.type === 'toggle' ? 'false' : (f.type === 'counter' || f.type === 'number') ? '0' : '');
    const eid = esc(entry.id);
    const fk = esc(f.key);

    if (f.type === 'toggle') {
        return `<label class="op-check"><input type="checkbox" data-op-entry="${eid}" data-op-key="${fk}" data-op-type="toggle" ${val === 'true' ? 'checked' : ''}><span>${val === 'true' ? 'On' : 'Off'}</span></label>`;
    }
    if (f.type === 'counter' || f.type === 'number') {
        const minAttr = f.min !== '' && f.min != null ? ` min="${esc(f.min)}"` : '';
        const maxAttr = f.max !== '' && f.max != null ? ` max="${esc(f.max)}"` : '';
        const stepVal = f.step !== '' && f.step != null && Number(f.step) > 0 ? Number(f.step) : 1;
        const capHint = f.max !== '' && f.max != null ? `<span style="font-size:.75rem;color:var(--text-muted);white-space:nowrap;font-variant-numeric:tabular-nums;">/${esc(f.max)}</span>` : '';
        return `<div class="op-counter-group">
            <button type="button" class="op-step-btn" data-op-step="${eid}" data-op-key="${fk}" data-op-delta="${-stepVal}" aria-label="Decrement ${esc(f.label)}">-${esc(stepVal)}</button>
            <input type="number"${minAttr}${maxAttr} step="any" class="op-cell-input" data-op-entry="${eid}" data-op-key="${fk}" data-op-type="${esc(f.type)}" value="${esc(val)}">
            ${capHint}
            <button type="button" class="op-step-btn" data-op-step="${eid}" data-op-key="${fk}" data-op-delta="${stepVal}" aria-label="Increment ${esc(f.label)}">+${esc(stepVal)}</button>
        </div>`;
    }
    if (f.type === 'select') {
        const opts = Array.isArray(f.options) ? f.options : [];
        const cur = String(val || '').toLowerCase();
        const activeOpt = opts.find(o => o.value.toLowerCase() === cur);
        return `<div class="op-inline-group">
            ${activeOpt?.color ? `<span style="width:10px;height:10px;border-radius:50%;background:${esc(activeOpt.color)};flex:none;"></span>` : ''}
            <select class="op-cell-input" data-op-entry="${eid}" data-op-key="${fk}" data-op-type="select">
                ${opts.length ? opts.map(o => `<option value="${esc(o.value)}"${o.value.toLowerCase() === cur ? ' selected' : ''}>${esc(o.label || o.value)}</option>`).join('') : '<option value="">No options</option>'}
            </select>
        </div>`;
    }
    if (f.type === 'tags') {
        const opts = Array.isArray(f.options) ? f.options : [];
        const activeSet = new Set((Array.isArray(val) ? val : String(val || '').split(',').map(s => s.trim()).filter(Boolean)).map(s => s.toLowerCase()));
        if (!opts.length) return '<span style="font-size:.75rem;color:var(--text-muted);">No tags</span>';
        return `<div style="display:flex;flex-wrap:wrap;gap:.25rem;">${opts.map(o => {
            const active = activeSet.has(o.value.toLowerCase());
            const style = o.color ? (active ? `background:${esc(o.color)};border-color:${esc(o.color)};color:#fff;` : `border-color:${esc(o.color)}55;`) : '';
            return `<button type="button" class="op-slot-btn${active ? ' active' : ''}" data-op-tag-toggle="${eid}" data-op-key="${fk}" data-op-tag="${esc(o.value)}" aria-pressed="${active}" style="padding:.15rem .45rem;font-size:.72rem;border-radius:999px;${style}">${esc(o.label || o.value)}</button>`;
        }).join('')}</div>`;
    }
    if (f.type === 'color') {
        const hex = /^#[0-9a-f]{6}/i.test(val) ? val.slice(0, 7) : '#3b82f6';
        return `<div class="op-inline-group">
            <input type="color" class="op-color-swatch" data-op-swatch="${eid}" data-op-key="${fk}" value="${esc(hex)}" aria-label="${esc(f.label)} color">
            <input type="text" class="op-cell-input" data-op-entry="${eid}" data-op-key="${fk}" data-op-type="color" value="${esc(val)}" placeholder="#3b82f6">
        </div>`;
    }
    if (f.type === 'image') {
        return `<div class="op-inline-group">
            ${val ? `<img src="${esc(val)}" alt="" class="op-thumb">` : ''}
            <input type="text" class="op-cell-input" data-op-entry="${eid}" data-op-key="${fk}" data-op-type="image" value="${esc(val)}" placeholder="https://... or /assets/...">
            <button type="button" class="op-btn sm" data-op-pick-img="${eid}" data-op-key="${fk}">Assets</button>
        </div>`;
    }
    if (f.type === 'icon') {
        return `<div class="op-inline-group">
            <span class="op-icon-box">${val ? `<i class="${esc(val)}" aria-hidden="true"></i>` : ''}</span>
            <input type="text" class="op-cell-input" data-op-entry="${eid}" data-op-key="${fk}" data-op-type="icon" value="${esc(val)}" placeholder="fa-solid fa-star">
            <button type="button" class="op-btn sm" data-op-pick-icon="${eid}" data-op-key="${fk}">Pick</button>
        </div>`;
    }
    if (f.type === 'list') {
        return `<textarea class="op-cell-textarea" data-op-entry="${eid}" data-op-key="${fk}" data-op-type="list" placeholder="One item per line">${esc(val)}</textarea>`;
    }
    if (f.type === 'ref' || f.type === 'ref_list') {
        return linkControl(f, val, state.sets || [], `class="op-cell-input" data-op-entry="${eid}" data-op-key="${fk}" data-op-type="${f.type}"`);
    }
    if (['date', 'time', 'datetime'].includes(f.type)) {
        return `<input type="${f.type === 'datetime' ? 'datetime-local' : f.type}" class="op-cell-input" data-op-entry="${eid}" data-op-key="${fk}" data-op-type="${f.type}" value="${esc(val)}">`;
    }
    if (f.type === 'duration') {
        return `<input type="text" class="op-cell-input" data-op-entry="${eid}" data-op-key="${fk}" data-op-type="duration" value="${esc(val)}" placeholder="45m or 1:30:00" aria-label="${esc(f.label)}">`;
    }
    if (f.type === 'checklist') {
        const map = parseChecklistMap(entry.values?.[f.key]);
        const activeCount = Object.values(map).filter(v => Number(v) >= 1).length;
        return `<button type="button" class="op-btn sm" data-op-open-matrix="${fk}" data-op-owner="${eid}" title="Open tracker">${activeCount} tracked · Manage</button>`;
    }
    const placeholder = f.type === 'template' ? '@field or {{var.x}}' : f.type === 'font' ? 'Inter, sans-serif' : f.label;
    return `<input type="text" class="op-cell-input" data-op-entry="${eid}" data-op-key="${fk}" data-op-type="${esc(f.type)}" value="${esc(val)}" placeholder="${esc(placeholder)}">`;
}

function renderSlotsCell(setObj, entry) {
    if ((setObj.slotsCount || 0) === 0) {
        const active = setObj.activeEntry === entry.id;
        return `<button type="button" class="op-slot-btn${active ? ' active' : ''}" data-op-assign-slot="0" data-op-entry="${esc(entry.id)}" aria-pressed="${active}" title="${active ? 'Click to deactivate' : 'Click to activate'}">${active ? 'Active' : 'Activate'}</button>`;
    }
    const btns = [];
    for (let i = 0; i < setObj.slotsCount; i++) {
        const sNum = i + 1;
        const active = setObj.slots?.[i] === entry.id;
        const lbl = setObj.slotNames?.[i] ? esc(setObj.slotNames[i]) : `Slot ${sNum}`;
        btns.push(`<button type="button" class="op-slot-btn${active ? ' active' : ''}" data-op-assign-slot="${sNum}" data-op-entry="${esc(entry.id)}" aria-pressed="${active}" title="${active ? `Click to clear ${lbl}` : `Assign to ${lbl}`}">${lbl}</button>`);
    }
    return `<div class="op-slots-wrap">${btns.join('')}</div>`;
}

function sortEntries(setObj, entries, sort) {
    if (!sort?.key || !sort?.dir) return entries;
    const dir = sort.dir === 'desc' ? -1 : 1;
    const def = getAllColumnDefs(setObj).find(d => d.key === sort.key);
    if (!def) return entries;
    return [...entries].sort((a, b) => {
        if (def.key === '__slot') {
            const sa = slotAssignmentsForEntry(setObj, a.id);
            const sb = slotAssignmentsForEntry(setObj, b.id);
            const va = sa.length ? sa[0] : 9999;
            const vb = sb.length ? sb[0] : 9999;
            return (va - vb) * dir;
        }
        if (def.key === '__flags') {
            const va = (a.enabled !== false ? 2 : 0) + (a.inGroup !== false ? 1 : 0);
            const vb = (b.enabled !== false ? 2 : 0) + (b.inGroup !== false ? 1 : 0);
            return (va - vb) * dir;
        }
        const rawA = a.values?.[def.key] ?? '';
        const rawB = b.values?.[def.key] ?? '';
        if (def.type === 'counter' || def.type === 'number') {
            return ((Number(rawA) || 0) - (Number(rawB) || 0)) * dir;
        }
        if (def.type === 'toggle') {
            return ((rawA === 'true' ? 1 : 0) - (rawB === 'true' ? 1 : 0)) * dir;
        }
        if (def.type === 'checklist') {
            const ca = Object.values(parseChecklistMap(rawA)).filter(v => Number(v) >= 1).length;
            const cb = Object.values(parseChecklistMap(rawB)).filter(v => Number(v) >= 1).length;
            return (ca - cb) * dir;
        }
        return String(rawA).localeCompare(String(rawB), undefined, { numeric: true, sensitivity: 'base' }) * dir;
    });
}

function renderColumnToolbar(setObj, viewCfg) {
    const layoutSelect = document.getElementById('op-layout-select');
    const delBtn = document.getElementById('op-del-layout');
    const colsPop = document.getElementById('op-cols-pop');
    const layouts = getSavedLayouts(setObj);
    if (layoutSelect) {
        layoutSelect.innerHTML = `<option value="">Default Layout</option>${layouts.map(l => `<option value="${esc(l.name)}"${l.name === activeLayoutName ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}`;
    }
    if (delBtn) delBtn.hidden = !activeLayoutName || !layouts.some(l => l.name === activeLayoutName);
    if (colsPop) {
        const defsMap = new Map(getAllColumnDefs(setObj).map(d => [d.key, d]));
        const itemsHtml = viewCfg.order.map(key => {
            const def = defsMap.get(key);
            if (!def) return '';
            const checked = viewCfg.visible.includes(key);
            return `<div class="op-col-item" draggable="true" data-op-col-drag="${esc(key)}">
                <span class="op-drag-grip" title="Drag to reorder column" style="display:inline-flex;align-items:center;cursor:grab;color:var(--text-muted);opacity:.7;margin-right:.2rem;"><svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg></span>
                <label style="flex:1;"><input type="checkbox" data-op-col-toggle="${esc(key)}" ${checked ? 'checked' : ''}><span>${esc(def.label)}</span></label>
            </div>`;
        }).join('');
        colsPop.innerHTML = `<div class="op-cols-head"><span>Columns &amp; Order</span><button type="button" class="op-btn sm" id="op-cols-reset">Reset</button></div><div class="op-cols-list">${itemsHtml}</div>`;
    }
}

function renderMatrixView(setObj, host) {
    const checklistFields = (setObj.fields || []).filter(f => f.type === 'checklist');
    const activeField = getMatrixField(setObj);
    if (!activeField) return;
    const targetSet = (state.sets || []).find(s => s.id === activeField.targetSet);
    const roster = setObj.roster || [];
    let colEntries = roster.filter(r => r.enabled !== false);
    if (filterMode === 'slotted') {
        colEntries = colEntries.filter(r => slotAssignmentsForEntry(setObj, r.id).length > 0);
    } else if (filterMode === 'group') {
        colEntries = colEntries.filter(r => r.inGroup !== false);
    } else if (filterMode === 'all' && !colEntries.length) {
        colEntries = roster;
    }

    const targetItems = (targetSet?.roster || []).filter(item => {
        if (!searchQuery) return true;
        return `${item.label || ''} ${item.id || ''}`.toLowerCase().includes(searchQuery);
    });

    const fieldPickerHtml = checklistFields.length > 1
        ? `<label style="display:inline-flex;align-items:center;gap:.4rem;"><span>Field:</span><select id="op-matrix-field" class="op-layout-select">${checklistFields.map(f => `<option value="${esc(f.key)}" ${f.key === activeField.key ? 'selected' : ''}>${esc(f.label)}</option>`).join('')}</select></label>`
        : `<strong>${esc(activeField.label)}</strong>`;

    const barHtml = `<div class="op-matrix-bar">
        <div class="op-matrix-bar-left">
            ${fieldPickerHtml}
            <span>&rarr; ${targetSet ? `${esc(targetSet.name)} (${targetItems.length})` : `Missing target set: ${esc(activeField.targetSet || 'unset')}`}</span>
        </div>
        <div class="op-matrix-bar-left">
            <span>Click / Enter: next level · Right-click / Shift+Enter: previous · 0 = not started</span>
            <button type="button" class="op-btn sm danger" data-op-reset-all>Reset everyone</button>
        </div>
    </div>`;

    if (!targetSet) {
        host.innerHTML = `${barHtml}<div class="op-empty"><p>Target set "${esc(activeField.targetSet || 'unset')}" was not found. Check the field schema in <a href="/placeholders.html#sets" style="color:var(--accent);">Placeholders &amp; Variables</a>.</p></div>`;
        return;
    }
    if (!colEntries.length) {
        host.innerHTML = `${barHtml}<div class="op-empty"><p>No enabled items in this set to display as columns.</p></div>`;
        return;
    }
    if (!targetItems.length) {
        host.innerHTML = `${barHtml}<div class="op-empty"><p>${(targetSet.roster || []).length ? 'No target items match your search.' : `Target set "${esc(targetSet.name)}" has no items yet.`}</p></div>`;
        return;
    }

    const canDragRoster = (setObj.ordering?.mode || 'manual') === 'manual' && !isOperatorShowLocked();
    const colHeads = colEntries.map(col => {
        const slots = slotAssignmentsForEntry(setObj, col.id);
        const slotTag = slots.length
            ? `<span class="op-matrix-slot-tag">${slots[0] === 0 ? 'Active' : `Slot ${slots.join(',')}`}</span>`
            : '';
        return `<th${canDragRoster ? ` data-order-kind="roster" data-order-id="${esc(col.id)}"` : ''}><div class="op-matrix-col-head">${canDragRoster ? renderOrderGrip(col.label || col.id, 'Drag to reorder item') : ''}<span>${esc(col.label || col.id)}</span>${slotTag}<button type="button" class="op-btn sm" data-op-reset-entry="${esc(col.id)}" aria-label="Reset ${esc(col.label)}">Reset</button></div></th>`;
    }).join('');

    const rowsHtml = targetItems.map(item => {
        const maxTier = window.OverlayShared.trackerMax(activeField, item);
        const thumb = getEntryThumbUrl(targetSet, item);
        const rowLabel = `<div class="op-matrix-item">${thumb ? `<img src="${esc(thumb)}" alt="" class="op-thumb">` : ''}<span>${esc(item.label || item.id)}</span></div>`;
        const cells = colEntries.map(col => {
            const map = parseChecklistMap(col.values?.[activeField.key]);
            const level = Math.max(0, Math.min(maxTier, Number(map[item.id]) || 0));
            const title = `${item.label || item.id} — ${col.label || col.id}: ${maxTier > 1 ? `Lv.${level} / ${maxTier}` : (level >= 1 ? 'Active' : 'Inactive')}`;
            return `<td>
                <button type="button"
                    class="op-matrix-cell ${level >= 1 ? 'is-lit' : 'is-dim'}"
                    data-op-matrix-step="1"
                    data-op-entry="${esc(col.id)}"
                    data-op-field="${esc(activeField.key)}"
                    data-op-target="${esc(item.id)}"
                    title="${esc(title)}" aria-label="${esc(title)}">
                    ${item.tiers?.find(tier => tier.level === level)?.image ? `<img class="op-thumb" src="${esc(item.tiers.find(tier => tier.level === level).image)}" alt="">` : level >= 1 ? SVG_CHECK : SVG_DOT}
                    ${maxTier > 1 ? `<span class="op-tier-badge">${esc(item.tiers?.find(tier => tier.level === level)?.label || `Lv.${level}`)}</span>` : ''}
                </button>
            </td>`;
        }).join('');
        return `<tr><td>${rowLabel}</td>${cells}</tr>`;
    }).join('');

    host.innerHTML = `${barHtml}<table class="op-table op-matrix-table">
        <thead><tr><th>${esc(targetSet.name)}</th>${colHeads}</tr></thead>
        <tbody>${rowsHtml}</tbody>
    </table>`;
}

function isOperatorShowLocked() {
    return isUnifiedHost() && document.documentElement.dataset.operatorLock === 'show';
}

function renderCardsView(setObj, visibleEntries, activeCols, host) {
    const showSlots = activeCols.some(c => c.key === '__slot');
    const showFlags = activeCols.some(c => c.key === '__flags');
    const fieldCols = activeCols.filter(c => Boolean(c.field));
    const canDragRoster = (setObj.ordering?.mode || 'manual') === 'manual' && !isOperatorShowLocked();

    const cardsHtml = visibleEntries.map(entry => {
        const slots = slotAssignmentsForEntry(setObj, entry.id);
        const isSlotted = slots.length > 0;
        const isDisabled = entry.enabled === false;
        const thumb = getEntryThumbUrl(setObj, entry);
        const slotLabels = slots.map(sNum => (sNum === 0 ? 'Active' : (setObj.slotNames?.[sNum - 1] || `Slot ${sNum}`)));

        const badgesHtml = [
            isSlotted ? `<span class="op-pill is-live">${esc(slotLabels.join(', '))}</span>` : '',
            isDisabled ? '<span class="op-pill">Disabled</span>' : '',
            entry.inGroup !== false ? '<span class="op-pill is-ok">Group</span>' : ''
        ].filter(Boolean).join('');

        const slotsBlock = showSlots
            ? `<div class="op-entry-card-slots">
                <div class="op-entry-card-micro"><span>On Air</span></div>
                ${renderSlotsCell(setObj, entry)}
            </div>`
            : '';

        const fieldsBlock = fieldCols.length
            ? `<div class="op-entry-card-fields">${fieldCols.map(col => `
                <div class="op-entry-card-field">
                    <div class="op-entry-card-micro">
                        <span>${esc(col.label)}</span>
                        <span style="opacity:.65;font-weight:500;">${esc(col.type)}</span>
                    </div>
                    ${renderFieldCell(entry, col.field)}
                </div>`).join('')}</div>`
            : '';

        const flagsBlock = showFlags
            ? `<div class="op-entry-card-foot">
                <div class="op-switch-col">
                    <label class="op-check" title="Include in rotation"><input type="checkbox" data-op-flag="enabled" data-op-entry="${esc(entry.id)}" ${entry.enabled !== false ? 'checked' : ''}><span>Enabled</span></label>
                    <label class="op-check" title="Include in Group roster"><input type="checkbox" data-op-flag="inGroup" data-op-entry="${esc(entry.id)}" ${entry.inGroup !== false ? 'checked' : ''}><span>Group</span></label>
                </div>
            </div>`
            : '';

        return `<article class="op-entry-card${isSlotted ? ' is-slotted' : ''}${isDisabled ? ' is-disabled' : ''}" data-op-row="${esc(entry.id)}"${canDragRoster ? ` data-order-kind="roster" data-order-id="${esc(entry.id)}"` : ''}>
            <div class="op-entry-card-head">
                <div class="op-entry-card-ident">
                    ${canDragRoster ? renderOrderGrip(entry.label || entry.id, 'Drag to reorder item') : ''}
                    ${thumb ? `<img src="${esc(thumb)}" alt="" class="op-entry-card-thumb">` : ''}
                    <div class="op-entry-card-title-wrap">
                        <div class="op-entry-card-title" data-op-card-title="${esc(entry.id)}">${esc(entry.label || entry.id)}</div>
                        ${badgesHtml ? `<div class="op-entry-card-badges">${badgesHtml}</div>` : ''}
                    </div>
                </div>
                <button type="button" class="op-btn sm danger" data-op-delete="${esc(entry.id)}" title="Remove item" aria-label="Remove ${esc(entry.label || entry.id)}">${SVG_TRASH}</button>
            </div>
            ${slotsBlock}
            ${fieldsBlock}
            ${flagsBlock}
        </article>`;
    }).join('');

    host.innerHTML = `<div class="op-set-cards-grid">${cardsHtml}</div>`;
}

function ensureOperatorOrderControls(sets, setObj) {
    const select = document.getElementById('op-set-select');
    const toolbarLeft = select?.closest('.op-toolbar-left');
    if (!select || !toolbarLeft) return;
    const locked = isOperatorShowLocked();

    let dirWrap = document.getElementById('op-dir-order-wrap');
    if (!dirWrap) {
        dirWrap = document.createElement('div');
        dirWrap.id = 'op-dir-order-wrap';
        dirWrap.className = 'op-cols-wrap';
        dirWrap.innerHTML = `<button type="button" class="op-btn sm" id="op-dir-order-btn" aria-expanded="false" aria-controls="op-dir-order-pop" title="Order Variable Sets">${ORDER_SORT_SVG} Sets</button><div class="op-cols-pop op-order-popover" id="op-dir-order-pop" hidden></div>`;
        select.insertAdjacentElement('afterend', dirWrap);
    }
    const dirPop = document.getElementById('op-dir-order-pop');
    dirWrap.hidden = locked || !sets.length;
    if (dirWrap.hidden && dirPop) {
        dirPop.hidden = true;
        document.getElementById('op-dir-order-btn')?.setAttribute('aria-expanded', 'false');
    } else if (dirPop) {
        dirPop.innerHTML = renderDirectoryOrderPopover(sets, state.setDirectoryOrder);
    }

    let setWrap = document.getElementById('op-set-order-wrap');
    if (!setWrap) {
        setWrap = document.createElement('div');
        setWrap.id = 'op-set-order-wrap';
        setWrap.className = 'op-set-order-inline';
        const viewSeg = document.getElementById('op-view-seg');
        if (viewSeg) viewSeg.insertAdjacentElement('afterend', setWrap);
        else toolbarLeft.appendChild(setWrap);
    }
    setWrap.hidden = locked || !setObj;
    if (!setWrap.hidden && setObj) {
        const setMode = setObj.ordering?.mode || 'manual';
        const showSlotsPop = setMode === 'manual' && (setObj.slotsCount || 0) > 1;
        const wasSlotsOpen = !document.getElementById('op-slot-order-pop')?.hidden;
        setWrap.innerHTML = `${renderOrderModeSelect('set', setMode, 'Current set order')}${showSlotsPop ? `<div class="op-cols-wrap" id="op-slot-order-wrap"><button type="button" class="op-btn sm" id="op-slot-order-btn" aria-expanded="${wasSlotsOpen ? 'true' : 'false'}" aria-controls="op-slot-order-pop" title="Reorder output slots">${ORDER_SORT_SVG} Slots</button><div class="op-cols-pop op-order-popover" id="op-slot-order-pop"${wasSlotsOpen ? '' : ' hidden'}>${renderSlotsOrderPopover(setObj)}</div></div>` : ''}`;
    } else {
        setWrap.innerHTML = '';
    }
}

function renderOperator() {
    const select = document.getElementById('op-set-select');
    const stats = document.getElementById('op-stats');
    const host = document.getElementById('op-table-host');
    const rotBar = document.getElementById('op-rotation-bar');
    if (!select || !host) return;
    const search = document.getElementById('op-search');
    if (search && document.activeElement !== search) search.value = searchQuery;
    document.querySelectorAll('[data-op-filter]').forEach(button => button.classList.toggle('active', button.dataset.opFilter === filterMode));

    const sets = state.sets || [];
    if (!sets.length) {
        ensureOperatorOrderControls([], null);
        select.innerHTML = '<option value="">No variable sets</option>';
        select.disabled = true;
        if (stats) stats.textContent = '0 sets';
        if (rotBar) rotBar.hidden = true;
        host.innerHTML = '<div class="op-empty"><p>No Variable Sets exist yet. Create one in <a href="/placeholders.html#sets" style="color:var(--accent);">Placeholders &amp; Variables</a> first.</p></div>';
        return;
    }

    const setObj = getActiveSet();
    ensureOperatorOrderControls(sets, setObj);
    select.disabled = false;
    select.innerHTML = sets.map(s => `<option value="${esc(s.id)}"${s.id === setObj.id ? ' selected' : ''}>${esc(s.name)} (${(s.roster || []).length})</option>`).join('');

    const roster = setObj.roster || [];
    const fields = setObj.fields || [];
    const hasChecklist = fields.some(f => f.type === 'checklist');
    const viewMode = getViewMode(setObj);
    const viewSeg = document.getElementById('op-view-seg');
    if (viewSeg) {
        viewSeg.hidden = false;
        const matrixBtn = viewSeg.querySelector('[data-op-view="matrix"]');
        if (matrixBtn) matrixBtn.hidden = !hasChecklist;
        viewSeg.querySelectorAll('[data-op-view]').forEach(b => {
            const active = b.dataset.opView === viewMode;
            b.classList.toggle('active', active);
            b.setAttribute('aria-pressed', String(active));
        });
    }
    const viewCfg = getViewConfig(setObj);
    renderColumnToolbar(setObj, viewCfg);
    syncViewUrl(setObj);
    if (fields.some(f => f.type === 'icon')) window.IconPicker?.ensureFont?.();
    if (stats) {
        const baseStats = `${roster.length} items · ${fields.length} fields · ${setObj.slotsCount ? `${setObj.slotsCount} slots` : 'Preset mode'}`;
        const matrixOwner = !hasChecklist ? sets.find(s => s.id !== setObj.id && (s.fields || []).some(f => f.type === 'checklist' && f.targetSet === setObj.id)) : null;
        stats.innerHTML = matrixOwner
            ? `${esc(baseStats)} · <a href="#${encodeURIComponent(matrixOwner.id)}/matrix" style="color:var(--accent);text-decoration:none;font-weight:600;">Open ${esc(matrixOwner.name)} Matrix</a>`
            : esc(baseStats);
    }
    if (rotBar) rotBar.hidden = (setObj.slotsCount || 0) >= 2 || roster.filter(r => r.enabled !== false).length < 2;

    if (hasChecklist && viewMode === 'matrix') {
        renderMatrixView(setObj, host);
        return;
    }

    const visibleEntries = sortEntries(setObj, roster.filter(e => matchesFilter(setObj, e)), viewCfg.sort);
    if (!visibleEntries.length) {
        host.innerHTML = `<div class="op-empty"><p>${roster.length ? 'No items match the current filter.' : 'This Variable Set has no items yet.'}</p><button type="button" class="op-btn primary" id="op-empty-add">Add First Item</button></div>`;
        return;
    }

    const defsMap = new Map(getAllColumnDefs(setObj).map(d => [d.key, d]));
    const activeCols = viewCfg.order.filter(k => viewCfg.visible.includes(k)).map(k => defsMap.get(k)).filter(Boolean);

    if (viewMode === 'cards') {
        renderCardsView(setObj, visibleEntries, activeCols, host);
        return;
    }

    const canDragRoster = (setObj.ordering?.mode || 'manual') === 'manual' && !isOperatorShowLocked();
    const thHtml = (canDragRoster ? '<th class="op-grip-col" aria-label="Reorder"></th>' : '')
        + activeCols.map(col => {
        const isSorted = viewCfg.sort?.key === col.key;
        const icon = isSorted ? (viewCfg.sort.dir === 'asc' ? SVG_SORT_ASC : SVG_SORT_DESC) : SVG_SORT_NONE;
        const typeSuffix = col.field ? ` <span style="opacity:.6;font-weight:500;">(${esc(col.type)})</span>` : '';
        const resetBtn = col.field && ['counter', 'number', 'tags'].includes(col.type)
            ? `<button type="button" class="op-btn sm" data-op-col-reset="${esc(col.key)}" title="Reset all ${esc(col.label)} values" style="padding:.1rem .35rem;font-size:.66rem;margin-left:.3rem;">Reset</button>`
            : '';
        return `<th><div style="display:inline-flex;align-items:center;"><button type="button" class="op-sort-btn${isSorted ? ' active' : ''}" data-op-sort="${esc(col.key)}"><span>${esc(col.label)}${typeSuffix}</span>${icon}</button>${resetBtn}</div></th>`;
    }).join('') + '<th></th>';

    const rowsHtml = visibleEntries.map(entry => {
        const isSlotted = slotAssignmentsForEntry(setObj, entry.id).length > 0;
        const isDisabled = entry.enabled === false;
        const cellsHtml = activeCols.map(col => {
            if (col.key === '__slot') return `<td data-col-label="Live Slot">${renderSlotsCell(setObj, entry)}</td>`;
            if (col.key === '__flags') {
                return `<td data-col-label="Flags"><div class="op-switch-col">
                    <label class="op-check" title="Include in rotation"><input type="checkbox" data-op-flag="enabled" data-op-entry="${esc(entry.id)}" ${entry.enabled !== false ? 'checked' : ''}><span>Enabled</span></label>
                    <label class="op-check" title="Include in Group roster"><input type="checkbox" data-op-flag="inGroup" data-op-entry="${esc(entry.id)}" ${entry.inGroup !== false ? 'checked' : ''}><span>Group</span></label>
                </div></td>`;
            }
            return `<td data-col-label="${esc(col.label)}">${renderFieldCell(entry, col.field)}</td>`;
        }).join('');
        return `<tr class="${isSlotted ? 'is-slotted' : ''} ${isDisabled ? 'is-disabled' : ''}" data-op-row="${esc(entry.id)}"${canDragRoster ? ` data-order-kind="roster" data-order-id="${esc(entry.id)}"` : ''}>
            ${canDragRoster ? `<td class="op-grip-col" data-col-label="Order">${renderOrderGrip(entry.label || entry.id, 'Drag to reorder item')}</td>` : ''}
            ${cellsHtml}
            <td data-col-label="Actions">
                <button type="button" class="op-btn sm danger" data-op-delete="${esc(entry.id)}" title="Remove item" aria-label="Remove item">${SVG_TRASH}</button>
            </td>
        </tr>`;
    }).join('');

    host.innerHTML = `<table class="op-table">
        <thead><tr>${thHtml}</tr></thead>
        <tbody>${rowsHtml}</tbody>
    </table>`;
}

function persistRoster(setObj, step = null) {
    const roster = structuredClone(setObj.roster);
    dirtySets.add(setObj.id);
    writesPending++;
    setSaveBadge('Saving…');
    const saving = saveQueue.then(async () => {
        if (saveError) {
            setSaveBadge('Unsaved — click to retry', true);
            return;
        }
        let baseline = savedRosters.get(setObj.id) || [];
        const base = `/api/variables/sets/${encodeURIComponent(setObj.id)}/entry`;
        const send = async (action, body) => {
            const result = await api(`${base}/${action}`, 'PATCH', body);
            baseline = structuredClone(baseline);
            const id = typeof body.entry === 'object' ? body.entry.id : body.entry;
            const actual = result.roster.find(item => item.id === id);
            const previous = baseline.find(item => item.id === id);
            if (action === 'add') baseline.push(structuredClone(actual));
            else if (action === 'remove') baseline = baseline.filter(item => item.id !== id);
            else if (body.property) previous[body.property] = actual[body.property];
            else {
                previous.values[body.field] = structuredClone(actual.values[body.field]);
                if (body.field === setObj.fields[0]?.key) previous.label = actual.label;
            }
            savedRosters.set(setObj.id, baseline);
        };
        for (const entry of roster) {
            let before = baseline.find(item => item.id === entry.id);
            if (!before) {
                await send('add', { entry });
                continue;
            }
            for (const field of setObj.fields || []) {
                before = baseline.find(item => item.id === entry.id);
                if (!sameValue(before.values?.[field.key], entry.values?.[field.key])) {
                    const stepping = step?.entry === entry.id && step.field === field.key;
                    await send(stepping ? 'step' : 'set', { entry: entry.id, field: field.key,
                        ...(stepping ? { delta: step.delta } : { value: entry.values[field.key] }), expected: before.values?.[field.key] });
                }
            }
            for (const property of ['enabled', 'inGroup']) {
                before = baseline.find(item => item.id === entry.id);
                if (before[property] !== entry[property]) await send('set', { entry: entry.id, property, value: entry[property], expected: before[property] });
            }
        }
        for (const entry of [...baseline]) {
            if (!roster.some(item => item.id === entry.id)) await send('remove', { entry: entry.id, expected: entry });
        }
        if (sameValue(setObj.roster, roster)) dirtySets.delete(setObj.id);
        if (!pendingSave && writesPending === 1) setSaveBadge(dirtySets.size ? 'Unsaved edits' : 'Saved', dirtySets.size > 0);
    }).finally(() => {
        writesPending--;
        if (!writesPending && !pendingSave && !saveError && !dirtySets.size) loadData(true).catch(err => toast(err.message, 'error'));
    });
    saveQueue = saving.catch(err => {
        saveError = err;
        saveError.setId = setObj.id;
        setSaveBadge('Unsaved — click to retry', true);
        toast(`${err.message} Your pending edits are retained. Click the save status to review and retry.`, 'error');
    });
    return saveQueue;
}

function scheduleSave(setObj, immediate = false) {
    dirtySets.add(setObj.id);
    clearTimeout(saveTimer);
    if (pendingSave && pendingSave.id !== setObj.id) persistRoster(pendingSave);
    pendingSave = setObj;
    if (immediate) return flushSaves();
    saveTimer = setTimeout(() => flushSaves(), 280);
}

function rebasePendingRoster(setObj, original, latest) {
    const removed = new Set();
    for (const entry of setObj.roster) {
        const old = original.find(item => item.id === entry.id);
        const current = latest.find(item => item.id === entry.id);
        if (old && !current) {
            if (!sameValue(entry, old)) throw new Error(`"${entry.label}" was removed elsewhere. Copy your pending edits before reloading; retry cannot recreate a removed entry.`);
            removed.add(entry.id);
            continue;
        }
        if (!old && current) throw new Error(`Entry ID "${entry.id}" was created elsewhere. Copy your pending entry before reloading and choose a different ID.`);
        if (!old || !current) continue;
        for (const key of Object.keys(entry.values || {})) {
            if (sameValue(entry.values[key], old.values?.[key])) entry.values[key] = current.values?.[key];
        }
        for (const key of ['enabled', 'inGroup']) if (entry[key] === old[key]) entry[key] = current[key];
    }
    setObj.roster = setObj.roster.filter(entry => !removed.has(entry.id));
    for (const entry of latest) if (!original.some(item => item.id === entry.id) && !setObj.roster.some(item => item.id === entry.id)) setObj.roster.push(entry);
}

async function flushSaves() {
    clearTimeout(saveTimer);
    if (pendingSave) {
        const setObj = pendingSave;
        pendingSave = null;
        persistRoster(setObj);
    }
    await saveQueue;
}

function applyOperatorMode(mode = operatorMode) {
    operatorMode = mode;
    const setsView = document.getElementById('op-sets-view');
    const varsView = document.getElementById('op-vars-view');
    const addBtn = document.getElementById('op-add-entry');
    const backLink = document.getElementById('op-back-link');
    const isSets = mode === 'sets';
    if (setsView) setsView.hidden = !isSets;
    if (varsView) varsView.hidden = isSets;
    if (addBtn) addBtn.hidden = !isSets;
    if (backLink) {
        backLink.href = isSets ? '/placeholders.html#sets' : '/placeholders.html#variables';
        backLink.lastChild.textContent = isSets ? ' Edit Sets & Fields' : ' All Variables';
    }
    document.querySelectorAll('#op-mode-tabs [data-op-mode]').forEach(btn => {
        const active = btn.dataset.opMode === mode;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', String(active));
    });
}

async function loadData(preserveFocus = false) {
    const activeEl = preserveFocus ? document.activeElement : null;
    const setsView = document.getElementById('op-sets-view');
    const orderOpen = !document.getElementById('op-dir-order-pop')?.hidden || !document.getElementById('op-slot-order-pop')?.hidden;
    const interacting = element => setsView?.dataset?.orderDragging === '1'
        || (preserveFocus && orderOpen)
        || element?.dataset?.opEntry
        || element?.dataset?.opSwatch
        || element?.closest?.('#op-table-host')
        || element?.closest?.('#vo-host')
        || element?.closest?.('#op-dir-order-wrap')
        || element?.closest?.('#op-set-order-wrap');
    if (pendingSave || trackerBusy || saveError || writesPending || dirtySets.size) return;
    if (interacting(activeEl)) return;
    await saveQueue;
    const data = await api('/api/variables');
    if (pendingSave || trackerBusy || saveError || writesPending || dirtySets.size) return;
    if (preserveFocus && interacting(document.activeElement)) return;
    state.sets = data.sets || [];
    state.setDirectoryOrder = data.setDirectoryOrder || { mode: 'manual' };
    for (const setObj of state.sets) savedRosters.set(setObj.id, structuredClone(setObj.roster));
    await migrateLocalLayoutsToServer(state.sets);
    if (!appliedInitialLayoutParam) {
        const active = getActiveSet();
        if (active) {
            if (initialLayoutParam) {
                const match = getSavedLayouts(active).find(l => l.name.toLowerCase() === initialLayoutParam.toLowerCase());
                if (match) applySavedLayout(active, match);
            }
            if (['table', 'cards', 'matrix'].includes(initialViewParam)) {
                setViewMode(active, initialViewParam);
            }
            if (['all', 'enabled', 'group', 'slotted'].includes(initialFilterParam)) {
                filterMode = initialFilterParam;
                document.querySelectorAll('[data-op-filter]').forEach(b => b.classList.toggle('active', b.dataset.opFilter === filterMode));
            }
            appliedInitialLayoutParam = true;
        }
    }
    state.variables = data.variables || [];
    updateVariableOperatorData(data.variables || [], data.groups || []);
    applyOperatorMode(operatorMode);
    if (operatorMode === 'sets') renderOperator();
    else renderVariableOperator();
}

function bindEvents() {
    if (isUnifiedHost() && !unifiedUnlocked) return;
    const setsView = document.getElementById('op-sets-view');
    if (setsView) {
        bindSetOrderControls(setsView, getActiveSet, () => loadData(false), {
            beforeChange: async () => {
                if (isOperatorShowLocked()) throw new Error('Ordering is unavailable in Show Mode');
                await flushSaves();
                if (saveError || dirtySets.size) throw new Error('Resolve pending edits before changing ordering');
            },
            onMoveStart: kind => {
                if (kind !== 'roster') return;
                const setObj = getActiveSet();
                if (!setObj) return;
                const viewCfg = getViewConfig(setObj);
                if (viewCfg?.sort?.key) {
                    viewCfg.sort = null;
                    saveViewConfig(setObj, viewCfg);
                }
            }
        });
        setsView.addEventListener('click', event => {
            const dirBtn = event.target.closest('#op-dir-order-btn');
            if (dirBtn) {
                const pop = document.getElementById('op-dir-order-pop');
                if (!pop) return;
                const open = pop.hidden;
                pop.hidden = !open;
                dirBtn.setAttribute('aria-expanded', String(open));
                const slotPop = document.getElementById('op-slot-order-pop');
                if (slotPop) { slotPop.hidden = true; document.getElementById('op-slot-order-btn')?.setAttribute('aria-expanded', 'false'); }
                return;
            }
            const slotBtn = event.target.closest('#op-slot-order-btn');
            if (slotBtn) {
                const pop = document.getElementById('op-slot-order-pop');
                if (!pop) return;
                const open = pop.hidden;
                pop.hidden = !open;
                slotBtn.setAttribute('aria-expanded', String(open));
                const dirPop = document.getElementById('op-dir-order-pop');
                if (dirPop) { dirPop.hidden = true; document.getElementById('op-dir-order-btn')?.setAttribute('aria-expanded', 'false'); }
            }
        });
        document.addEventListener('mousedown', event => {
            const dirPop = document.getElementById('op-dir-order-pop');
            if (dirPop && !dirPop.hidden && !event.target.closest('#op-dir-order-wrap')) {
                dirPop.hidden = true;
                document.getElementById('op-dir-order-btn')?.setAttribute('aria-expanded', 'false');
            }
            const slotPop = document.getElementById('op-slot-order-pop');
            if (slotPop && !slotPop.hidden && !event.target.closest('#op-slot-order-wrap')) {
                slotPop.hidden = true;
                document.getElementById('op-slot-order-btn')?.setAttribute('aria-expanded', 'false');
            }
        });
    }
    document.getElementById('op-mode-tabs')?.addEventListener('click', e => {
        const btn = e.target.closest('[data-op-mode]');
        if (!btn) return;
        const mode = btn.dataset.opMode;
        applyOperatorMode(mode);
        if (mode === 'sets') {
            replaceVariableHash(activeSetId ? encodeURIComponent(activeSetId) : '');
            renderOperator();
        } else {
            setVariableOperatorTarget(mode);
            renderVariableOperator();
            replaceVariableHash(getVariableOperatorHash());
        }
    });
    document.getElementById('op-copy-bookmark')?.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(location.href);
            toast('Bookmark URL copied', 'success');
        } catch {
            toast(location.href, 'info');
        }
    });
    initVariableOperator({
        onReload: loadData,
        onBadge: setSaveBadge,
        onModeSync: (hash, nextMode) => {
            if (nextMode) applyOperatorMode(nextMode);
            replaceVariableHash(hash);
        }
    });
    document.getElementById('op-save-state')?.addEventListener('keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.currentTarget.click();
    });
    document.getElementById('op-save-state')?.addEventListener('click', async () => {
        if (!saveError) return;
        if (!await window.StreamPulse.confirm('Retry Save', `${saveError.message}. Retry your pending cells against the latest saved values? Only your changed cells will be replaced.`, { confirmText: 'Retry' })) return;
        if (!saveError) return;
        try {
            const setObj = state.sets.find(set => set.id === saveError.setId);
            if (!setObj) return;
            const original = savedRosters.get(setObj.id) || [];
            const latest = await api(`/api/variables/sets/${encodeURIComponent(setObj.id)}`);
            // Rebase only untouched cells; pending edits stay visible until explicitly retried.
            rebasePendingRoster(setObj, original, latest.roster);
            savedRosters.set(setObj.id, structuredClone(latest.roster));
            saveError = null;
            await persistRoster(setObj);
            if (!saveError) {
                for (const id of dirtySets) {
                    if (id !== setObj.id) {
                        const dirty = state.sets.find(set => set.id === id);
                        if (dirty) await persistRoster(dirty);
                    }
                }
                if (!document.getElementById('op-table-host')?.contains(document.activeElement)) renderOperator();
            }
        } catch (err) { toast(err.message, 'error'); }
    });
    window.addEventListener('beforeunload', event => {
        if (!saveError && !pendingSave && !writesPending && !dirtySets.size) return;
        event.preventDefault();
        event.returnValue = '';
    });
    document.getElementById('op-set-select')?.addEventListener('change', e => {
        activeSetId = e.target.value;
        localStorage.setItem(STORAGE_KEY, activeSetId);
        replaceVariableHash(activeSetId ? encodeURIComponent(activeSetId) : '');
        renderOperator();
    });

    window.addEventListener('hashchange', () => {
        const next = getHashParts();
        if (next.ignored) return;
        if (next.mode === 'var' || next.mode === 'group') {
            setVariableOperatorTarget(next.mode, next.key);
            applyOperatorMode(next.mode);
            renderVariableOperator();
            return;
        }
        if (next.id) {
            applyOperatorMode('sets');
            if (next.matrix) localStorage.setItem(`${VIEW_MODE_PREFIX}${next.id}`, 'matrix');
            if (next.id !== activeSetId || next.matrix) {
                activeSetId = next.id;
                localStorage.setItem(STORAGE_KEY, activeSetId);
                renderOperator();
            }
        }
    });

    document.getElementById('op-search')?.addEventListener('input', e => {
        searchQuery = e.target.value.trim().toLowerCase();
        localStorage.setItem('streampulse_operator_search', searchQuery);
        renderOperator();
    });

    document.getElementById('op-filter-seg')?.addEventListener('click', e => {
        const btn = e.target.closest('[data-op-filter]');
        if (!btn) return;
        filterMode = btn.dataset.opFilter;
        localStorage.setItem('streampulse_operator_filter', filterMode);
        document.querySelectorAll('[data-op-filter]').forEach(b => b.classList.toggle('active', b === btn));
        renderOperator();
    });

    document.getElementById('op-view-seg')?.addEventListener('click', e => {
        const btn = e.target.closest('[data-op-view]');
        const setObj = getActiveSet();
        if (!btn || !setObj) return;
        setViewMode(setObj, btn.dataset.opView);
        renderOperator();
    });

    const addItem = async () => {
        const setObj = getActiveSet();
        if (!setObj) return;
        const fields = setObj.fields || [];
        const firstKey = fields[0]?.key || 'name';
        const nextNum = (setObj.roster?.length || 0) + 1;
        const values = {};
        for (const f of fields) {
            values[f.key] = f.key === firstKey ? `Item ${nextNum}` : (f.type === 'color' ? '#3b82f6' : f.type === 'toggle' ? 'false' : (f.type === 'counter' || f.type === 'number') ? '0' : '');
        }
        const entry = { id: slugId(`item_${nextNum}_${Date.now()}`), label: values[firstKey] || `Item ${nextNum}`, enabled: true, inGroup: true, values };
        setObj.roster = [...(setObj.roster || []), entry];
        renderOperator();
        await persistRoster(setObj);
        document.querySelector(`[data-op-entry="${CSS.escape(entry.id)}"][data-op-key="${CSS.escape(firstKey)}"]`)?.focus();
    };

    document.getElementById('op-add-entry')?.addEventListener('click', addItem);

    const stepRotation = async dir => {
        const setObj = getActiveSet();
        if (!setObj) return;
        try {
            await api(`/api/variables/sets/${encodeURIComponent(setObj.id)}/rotation/${dir < 0 ? 'prev' : 'next'}`, 'POST', {});
            await loadData(false);
        } catch (err) {
            toast(err.message, 'error');
        }
    };
    document.getElementById('op-rot-prev')?.addEventListener('click', () => stepRotation(-1));
    document.getElementById('op-rot-next')?.addEventListener('click', () => stepRotation(1));

    const colsBtn = document.getElementById('op-cols-btn');
    const colsPop = document.getElementById('op-cols-pop');
    colsBtn?.addEventListener('click', e => {
        e.stopPropagation();
        if (!colsPop) return;
        const next = !colsPop.hidden;
        colsPop.hidden = next;
        colsBtn.setAttribute('aria-expanded', String(!next));
    });
    document.addEventListener('click', e => {
        if (colsPop && !colsPop.hidden && !e.target.closest('.op-cols-wrap')) {
            colsPop.hidden = true;
            colsBtn?.setAttribute('aria-expanded', 'false');
        }
    });
    colsPop?.addEventListener('change', e => {
        const key = e.target.dataset?.opColToggle;
        if (!key) return;
        const setObj = getActiveSet();
        if (!setObj) return;
        const cfg = getViewConfig(setObj);
        const nextVisible = e.target.checked
            ? [...new Set([...cfg.visible, key])]
            : cfg.visible.filter(k => k !== key);
        if (!nextVisible.length) {
            e.target.checked = true;
            return;
        }
        cfg.visible = nextVisible;
        saveViewConfig(setObj, cfg, '');
        renderOperator();
    });
    let draggedColKey = '';
    colsPop?.addEventListener('click', e => {
        const setObj = getActiveSet();
        if (!setObj) return;
        if (e.target.id === 'op-cols-reset') {
            const allKeys = getAllColumnDefs(setObj).map(d => d.key);
            saveViewConfig(setObj, { order: allKeys, visible: allKeys, sort: { key: '', dir: '' } }, '');
            renderOperator();
        }
    });
    colsPop?.addEventListener('dragstart', e => {
        const row = e.target.closest('[data-op-col-drag]');
        if (!row) return;
        draggedColKey = row.dataset.opColDrag || '';
        row.style.opacity = '.45';
        e.dataTransfer?.setData('text/plain', draggedColKey);
    });
    colsPop?.addEventListener('dragover', e => {
        if (!draggedColKey) return;
        const row = e.target.closest('[data-op-col-drag]');
        if (!row || row.dataset.opColDrag === draggedColKey) return;
        e.preventDefault();
        colsPop.querySelectorAll('[data-op-col-drag]').forEach(el => {
            el.style.borderTop = el === row ? '2px solid var(--accent)' : '';
        });
    });
    colsPop?.addEventListener('drop', e => {
        if (!draggedColKey) return;
        const row = e.target.closest('[data-op-col-drag]');
        if (!row) return;
        e.preventDefault();
        const targetKey = row.dataset.opColDrag || '';
        const srcKey = draggedColKey;
        draggedColKey = '';
        colsPop.querySelectorAll('[data-op-col-drag]').forEach(el => { el.style.opacity = ''; el.style.borderTop = ''; });
        const setObj = getActiveSet();
        if (!setObj || !srcKey || !targetKey || srcKey === targetKey) return;
        const cfg = getViewConfig(setObj);
        const fromIdx = cfg.order.indexOf(srcKey);
        const toIdx = cfg.order.indexOf(targetKey);
        if (fromIdx >= 0 && toIdx >= 0) {
            const [moved] = cfg.order.splice(fromIdx, 1);
            cfg.order.splice(toIdx, 0, moved);
            saveViewConfig(setObj, cfg, '');
            renderOperator();
        }
    });
    colsPop?.addEventListener('dragend', () => {
        draggedColKey = '';
        colsPop.querySelectorAll('[data-op-col-drag]').forEach(el => { el.style.opacity = ''; el.style.borderTop = ''; });
    });

    document.getElementById('op-layout-select')?.addEventListener('change', e => {
        const setObj = getActiveSet();
        if (!setObj) return;
        const name = e.target.value;
        if (!name) {
            const allKeys = getAllColumnDefs(setObj).map(d => d.key);
            saveViewConfig(setObj, { order: allKeys, visible: allKeys, sort: { key: '', dir: '' } }, '');
            renderOperator();
            return;
        }
        const found = getSavedLayouts(setObj).find(l => l.name === name);
        if (found) {
            applySavedLayout(setObj, found);
            renderOperator();
        }
    });
    document.getElementById('op-save-layout')?.addEventListener('click', async () => {
        let setObj = getActiveSet();
        if (!setObj) return;
        const name = await window.StreamPulse.prompt('Save Layout', 'Save shared layout preset as:', activeLayoutName || `${setObj.name} View`);
        const clean = String(name || '').trim().slice(0, 40);
        if (!clean) return;
        setObj = state.sets.find(set => set.id === setObj.id);
        if (!setObj) return;
        const cfg = getViewConfig(setObj);
        const viewMode = getViewMode(setObj);
        const matrixField = getMatrixField(setObj)?.key || '';
        const layout = {
            name: clean,
            order: cfg.order,
            visible: cfg.visible,
            sort: cfg.sort,
            viewMode,
            filterMode,
            ...(matrixField ? { matrixField } : {})
        };
        try {
            const res = await api(`/api/variables/sets/${encodeURIComponent(setObj.id)}/layouts`, 'POST', { layout });
            if (Array.isArray(res?.operatorLayouts)) setObj.operatorLayouts = res.operatorLayouts;
            saveViewConfig(setObj, cfg, clean);
            renderOperator();
            toast(`Saved shared layout "${clean}"`, 'success');
        } catch (err) {
            toast(`Failed to save layout: ${err.message}`, 'error');
        }
    });
    document.getElementById('op-del-layout')?.addEventListener('click', async () => {
        const setObj = getActiveSet();
        if (!setObj || !activeLayoutName) return;
        const target = activeLayoutName;
        try {
            const res = await api(`/api/variables/sets/${encodeURIComponent(setObj.id)}/layouts?name=${encodeURIComponent(target)}`, 'DELETE');
            if (Array.isArray(res?.operatorLayouts)) setObj.operatorLayouts = res.operatorLayouts;
            const allKeys = getAllColumnDefs(setObj).map(d => d.key);
            saveViewConfig(setObj, { order: allKeys, visible: allKeys, sort: { key: '', dir: '' } }, '');
            renderOperator();
            toast(`Deleted layout "${target}"`, 'success');
        } catch (err) {
            toast(`Failed to delete layout: ${err.message}`, 'error');
        }
    });

    const host = document.getElementById('op-table-host');
    if (!host) return;
    bindLinkControls(host);
    host.addEventListener('focusout', e => {
        if (trackerBusy) return;
        const related = e.relatedTarget;
        if (related && host.contains(related) && related.closest('button')) return;
        queueMicrotask(() => {
            if (trackerBusy) return;
            loadData(true).catch(err => toast(err.message, 'error'));
        });
    });

    host.addEventListener('input', e => {
        const t = e.target;
        const setObj = getActiveSet();
        if (!setObj) return;

        if (t.dataset.opSwatch) {
            const input = host.querySelector(`[data-op-entry="${CSS.escape(t.dataset.opSwatch)}"][data-op-key="${CSS.escape(t.dataset.opKey)}"]`);
            if (input) input.value = t.value;
            const entry = setObj.roster.find(r => r.id === t.dataset.opSwatch);
            if (entry) {
                entry.values = { ...(entry.values || {}), [t.dataset.opKey]: t.dataset.opType === 'ref_list' ? JSON.parse(t.value) : t.value };
                scheduleSave(setObj, false);
            }
            return;
        }
        if (t.dataset.opEntry && t.dataset.opKey && t.dataset.opType !== 'toggle') {
            const entry = setObj.roster.find(r => r.id === t.dataset.opEntry);
            if (!entry) return;
            entry.values = { ...(entry.values || {}), [t.dataset.opKey]: t.dataset.opType === 'ref_list' ? JSON.parse(t.value) : t.value };
            if (t.dataset.opKey === (setObj.fields?.[0]?.key || 'name')) {
                entry.label = String(t.value || entry.label).trim() || entry.label;
                const cardTitle = host.querySelector(`[data-op-card-title="${CSS.escape(entry.id)}"]`);
                if (cardTitle) cardTitle.textContent = entry.label;
            }
            scheduleSave(setObj, false);
        }
    });

    host.addEventListener('change', e => {
        const t = e.target;
        const setObj = getActiveSet();
        if (!setObj || trackerBusy) return;
        if (t.id === 'op-matrix-field') {
            setMatrixField(setObj, t.value);
            renderOperator();
            return;
        }
        const entry = t.dataset.opEntry ? setObj.roster.find(r => r.id === t.dataset.opEntry) : null;
        if (!entry) return;

        if (t.dataset.opType === 'toggle') {
            entry.values = { ...(entry.values || {}), [t.dataset.opKey]: t.checked ? 'true' : 'false' };
            const span = t.closest('label')?.querySelector('span');
            if (span) span.textContent = t.checked ? 'On' : 'Off';
            scheduleSave(setObj, true);
        } else if (t.dataset.opFlag) {
            entry[t.dataset.opFlag] = t.checked;
            renderOperator();
            scheduleSave(setObj, true);
        } else if (t.dataset.opKey) {
            entry.values = { ...(entry.values || {}), [t.dataset.opKey]: t.dataset.opType === 'ref_list' ? JSON.parse(t.value) : t.value };
            scheduleSave(setObj, true);
        }
    });

    const stepMatrixCell = async (btn, delta = null) => {
        const setObj = getActiveSet();
        if (!setObj || trackerBusy) return;
        const entry = btn.dataset.opEntry;
        const field = btn.dataset.opField;
        const target = btn.dataset.opTarget;
        const body = delta === null ? { entry, field, target } : { entry, field, target, delta };
        setSaveBadge('Saving…');
        trackerBusy = true;
        try {
            await flushSaves();
            if (saveError) throw saveError;
            const res = await api(`/api/variables/sets/${encodeURIComponent(setObj.id)}/checklist/step`, 'POST', body);
            const updated = res?.set || (res?.id ? res : null);
            if (updated) {
                const idx = state.sets.findIndex(s => s.id === updated.id);
                if (idx >= 0) state.sets[idx] = updated;
            }
            setSaveBadge('Saved');
            renderOperator();
        } catch (err) {
            setSaveBadge('Save failed', true);
            toast(err.message, 'error');
        } finally {
            trackerBusy = false;
        }
    };

    host.addEventListener('keydown', e => {
        const btn = e.target.closest('[data-op-matrix-step]');
        if (btn && e.shiftKey && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            stepMatrixCell(btn, -1);
        }
    });
    host.addEventListener('contextmenu', e => {
        const matrixBtn = e.target.closest('[data-op-matrix-step]');
        if (!matrixBtn) return;
        e.preventDefault();
        stepMatrixCell(matrixBtn, -1);
    });

    host.addEventListener('click', async e => {
        const t = e.target;
        if (t.id === 'op-empty-add') { await addItem(); return; }

        const setObj = getActiveSet();
        if (!setObj) return;
        const reset = t.closest('[data-op-reset-entry], [data-op-reset-all]');
        if (reset) {
            if (trackerBusy) return;
            const field = getMatrixField(setObj);
            const entry = reset.dataset.opResetEntry;
            const owner = setObj.roster.find(item => item.id === entry);
            if (!await window.StreamPulse.confirm('Reset Progress', `Reset ${field.label} for ${owner ? owner.label : 'everyone (including hidden entries)'}? This clears current progress.`, { danger: true, confirmText: 'Reset' })) return;
            trackerBusy = true;
            try {
                await flushSaves();
                if (saveError) throw saveError;
                await api(`/api/variables/sets/${encodeURIComponent(setObj.id)}/checklist/reset`, 'POST', { field: field.key, ...(entry ? { entry } : { all: true }) });
                trackerBusy = false;
                await loadData();
                setSaveBadge('Saved');
            } catch (err) {
                toast(err.message, 'error');
            } finally { trackerBusy = false; }
            return;
        }

        const openMatrixBtn = t.closest('[data-op-open-matrix]');
        if (openMatrixBtn) {
            setMatrixField(setObj, openMatrixBtn.dataset.opOpenMatrix);
            setViewMode(setObj, 'matrix');
            renderOperator();
            host.querySelector(`[data-op-matrix-step][data-op-entry="${CSS.escape(openMatrixBtn.dataset.opOwner)}"]`)?.focus();
            return;
        }

        const matrixBtn = t.closest('[data-op-matrix-step]');
        if (matrixBtn) {
            await stepMatrixCell(matrixBtn, null);
            return;
        }

        const sortBtn = t.closest('[data-op-sort]');
        if (sortBtn) {
            const key = sortBtn.dataset.opSort;
            const cfg = getViewConfig(setObj);
            const nextDir = cfg.sort?.key === key ? (cfg.sort.dir === 'asc' ? 'desc' : '') : 'asc';
            cfg.sort = nextDir ? { key, dir: nextDir } : { key: '', dir: '' };
            saveViewConfig(setObj, cfg, activeLayoutName);
            renderOperator();
            return;
        }

        const colReset = t.closest('[data-op-col-reset]');
        if (colReset) {
            const fieldKey = colReset.dataset.opColReset;
            const field = (setObj.fields || []).find(f => f.key === fieldKey);
            if (!field) return;
            if (!await window.StreamPulse.confirm('Reset Column', `Reset "${field.label || field.key}" for all entries in "${setObj.name}"?`, { danger: true, confirmText: 'Reset' })) return;
            try {
                await api(`/api/variables/sets/${encodeURIComponent(setObj.id)}/column/reset`, 'POST', { field: fieldKey });
                await loadData(false);
                toast(`Reset ${field.label || field.key}`, 'success');
            } catch (err) {
                toast(err.message, 'error');
            }
            return;
        }

        const tagBtn = t.closest('[data-op-tag-toggle]');
        if (tagBtn) {
            await flushSaves();
            if (saveError) return;
            const entryId = tagBtn.dataset.opTagToggle;
            const key = tagBtn.dataset.opKey;
            const tagVal = tagBtn.dataset.opTag;
            const entry = setObj.roster.find(r => r.id === entryId);
            if (!entry) return;
            const cur = Array.isArray(entry.values?.[key])
                ? [...entry.values[key]]
                : String(entry.values?.[key] || '').split(',').map(s => s.trim()).filter(Boolean);
            const idx = cur.findIndex(v => v.toLowerCase() === tagVal.toLowerCase());
            if (idx >= 0) cur.splice(idx, 1);
            else cur.push(tagVal);
            entry.values = { ...(entry.values || {}), [key]: cur };
            renderOperator();
            await persistRoster(setObj);
            return;
        }

        const stepBtn = t.closest('[data-op-step]');
        if (stepBtn) {
            await flushSaves();
            if (saveError) return;
            const entryId = stepBtn.dataset.opStep;
            const key = stepBtn.dataset.opKey;
            const delta = Number(stepBtn.dataset.opDelta) || 0;
            const entry = setObj.roster.find(r => r.id === entryId);
            const field = (setObj.fields || []).find(f => f.key === key);
            if (!entry) return;
            let nextNum = (Number(entry.values?.[key]) || 0) + delta;
            if (field?.min != null && Number.isFinite(Number(field.min))) nextNum = Math.max(Number(field.min), nextNum);
            if (field?.max != null && Number.isFinite(Number(field.max))) nextNum = Math.min(Number(field.max), nextNum);
            const next = String(nextNum);
            entry.values = { ...(entry.values || {}), [key]: next };
            const input = host.querySelector(`[data-op-entry="${CSS.escape(entryId)}"][data-op-key="${CSS.escape(key)}"]`);
            if (input) input.value = next;
            await persistRoster(setObj, { entry: entryId, field: key, delta });
            return;
        }

        const pickImg = t.closest('[data-op-pick-img]');
        if (pickImg) {
            const entryId = pickImg.dataset.opPickImg;
            const key = pickImg.dataset.opKey;
            const input = host.querySelector(`[data-op-entry="${CSS.escape(entryId)}"][data-op-key="${CSS.escape(key)}"]`);
            pickImage(input?.value || '', async url => {
                const entry = setObj.roster.find(r => r.id === entryId);
                if (!entry) return;
                entry.values = { ...(entry.values || {}), [key]: url || '' };
                renderOperator();
                await persistRoster(setObj);
            });
            return;
        }

        const pickIcon = t.closest('[data-op-pick-icon]');
        if (pickIcon) {
            const entryId = pickIcon.dataset.opPickIcon;
            const key = pickIcon.dataset.opKey;
            const input = host.querySelector(`[data-op-entry="${CSS.escape(entryId)}"][data-op-key="${CSS.escape(key)}"]`);
            window.IconPicker?.open?.({
                value: input?.value || '',
                onPick: async cls => {
                    const entry = setObj.roster.find(r => r.id === entryId);
                    if (!entry) return;
                    entry.values = { ...(entry.values || {}), [key]: cls || '' };
                    renderOperator();
                    await persistRoster(setObj);
                }
            });
            return;
        }

        const slotBtn = t.closest('[data-op-assign-slot]');
        if (slotBtn) {
            const slot = Number(slotBtn.dataset.opAssignSlot) || 0;
            const entryId = slotBtn.dataset.opEntry;
            const isActive = slotBtn.classList.contains('active');
            try {
                if (isActive) {
                    await api(`/api/variables/sets/${encodeURIComponent(setObj.id)}/clear`, 'POST', { slot });
                } else {
                    await api(`/api/variables/sets/${encodeURIComponent(setObj.id)}/assign`, 'POST', { slot, entry: entryId });
                }
                await loadData(false);
            } catch (err) {
                toast(err.message, 'error');
            }
            return;
        }

        const delBtn = t.closest('[data-op-delete]');
        if (delBtn) {
            const entryId = delBtn.dataset.opDelete;
            try {
                const result = await api(`/api/variables/sets/${encodeURIComponent(setObj.id)}/dependencies?entry=${encodeURIComponent(entryId)}`);
                if (result.dependencies.length) {
                    toast(`Remove references first: ${result.dependencies.map(use => use.label).join('; ')}`, 'error');
                    return;
                }
                if (!await window.StreamPulse.confirm('Remove Entry', `Remove "${setObj.roster.find(entry => entry.id === entryId)?.label || entryId}"?`, { danger: true, confirmText: 'Remove' })) return;
            } catch (err) { toast(err.message, 'error'); return; }
            // A live refresh may have replaced the set while the dialog was open.
            const currentSet = state.sets.find(set => set.id === setObj.id);
            if (!currentSet) return;
            currentSet.roster = (currentSet.roster || []).filter(r => r.id !== entryId);
            renderOperator();
            await persistRoster(currentSet);
        }
    });
}

bindEvents();
if (!isUnifiedHost()) {
    loadData(false).catch(err => toast(err.message, 'error'));
    connectLiveSocket({
        onMessage: msg => {
            if (msg.type === 'variables' || msg.type === 'variables-update' || msg.type === 'status') loadData(true);
        }
    });
}

let unifiedEventsBound = false;
export async function mountUnifiedVariablesOperator() {
    if (!unifiedEventsBound) {
        unifiedUnlocked = true;
        unifiedEventsBound = true;
        bindEvents();
    }
    const next = getHashParts();
    if (!next.ignored) {
        if (next.mode === 'var' || next.mode === 'group') {
            setVariableOperatorTarget(next.mode, next.key);
            applyOperatorMode(next.mode);
        } else if (next.id) {
            operatorMode = 'sets';
            activeSetId = next.id;
            if (next.matrix) localStorage.setItem(`${VIEW_MODE_PREFIX}${next.id}`, 'matrix');
        }
    }
    await loadData(false);
}

export function refreshUnifiedVariablesOperator(preserveFocus = true) {
    return loadData(preserveFocus);
}
