'use strict';

import { api, esc, toast } from '../shared/client-core.js';
import { OP_ICONS } from './operator-icons.js';
import { registerCardType } from './operator-registry.js';
import { isEditLocked } from './operator-state.js';
import { fetchDisplaysCatalog } from './operator-live-cards.js';

let varsCache = null;

async function fetchVars(force = false) {
    if (varsCache && !force) return varsCache;
    varsCache = await api('/api/variables').catch(() => ({ variables: [], sets: [] }));
    return varsCache;
}

function getFieldDef(set, key) {
    return (set?.fields || []).find(f => f.key === key) || null;
}

function renderTableCellControl(set, entry, col, readOnly) {
    const key = col.field || col.key || '';
    const field = getFieldDef(set, key);
    const val = key === '$label' || key === 'label' || key === '__label'
        ? (entry.label ?? '')
        : (entry.values?.[key] ?? '');
    const type = field?.type || 'text';
    const disabled = readOnly ? 'disabled' : '';
    const attrs = `data-tbl-entry="${esc(entry.id)}" data-tbl-field="${esc(key)}"`;

    if (key === '$label' || key === 'label' || key === '__label') {
        return `<span class="op-tbl-label">${esc(entry.label || entry.id)}</span>`;
    }
    if (type === 'boolean' || type === 'toggle') {
        const checked = val === true || val === 'true' || val === '1' || val === 1;
        return `<button type="button" class="op-btn sm ${checked ? 'primary' : ''}" data-tbl-bool="1" ${attrs} data-tbl-next="${checked ? 'false' : 'true'}" ${disabled} aria-pressed="${checked ? 'true' : 'false'}">${checked ? 'Yes' : 'No'}</button>`;
    }
    if (type === 'counter' || type === 'number') {
        const num = Number(val) || 0;
        const step = Number(field?.step) > 0 ? Number(field.step) : 1;
        return `
            <div class="op-tbl-stepper">
                <button type="button" class="op-btn sm" data-tbl-step="${-step}" ${attrs} ${disabled} title="Decrease by ${step}">-</button>
                <input type="number" class="op-input op-tbl-num" data-tbl-input="number" ${attrs} value="${esc(num)}" step="${esc(step)}" ${field?.min != null ? `min="${esc(field.min)}"` : ''} ${field?.max != null ? `max="${esc(field.max)}"` : ''} ${disabled}>
                <button type="button" class="op-btn sm" data-tbl-step="${step}" ${attrs} ${disabled} title="Increase by ${step}">+</button>
            </div>`;
    }
    if (type === 'select' && Array.isArray(field?.options) && field.options.length) {
        const opts = field.options.map(o => {
            const ov = typeof o === 'string' ? o : (o.value ?? o.label ?? '');
            const ol = typeof o === 'string' ? o : (o.label || o.value || '');
            return `<option value="${esc(ov)}"${String(val) === String(ov) ? ' selected' : ''}>${esc(ol)}</option>`;
        }).join('');
        return `<select class="op-input op-tbl-select" data-tbl-input="select" ${attrs} ${disabled}><option value="">—</option>${opts}</select>`;
    }
    if (type === 'color') {
        const hex = /^#[a-f0-9]{6}/i.test(String(val || '')) ? String(val).slice(0, 7) : '#38bdf8';
        return `<div style="display:flex;align-items:center;gap:4px;"><input type="color" data-tbl-input="color" ${attrs} value="${esc(hex)}" ${disabled} style="width:24px;height:24px;padding:0;border:none;background:none;cursor:pointer;"><input type="text" class="op-input op-tbl-text" data-tbl-input="text" ${attrs} value="${esc(val)}" ${disabled}></div>`;
    }
    if (type === 'image') {
        return val
            ? `<div style="display:flex;align-items:center;gap:6px;"><img src="${esc(val)}" alt="" style="width:22px;height:22px;object-fit:cover;border-radius:4px;"><input type="text" class="op-input op-tbl-text" data-tbl-input="text" ${attrs} value="${esc(val)}" ${disabled}></div>`
            : `<input type="text" class="op-input op-tbl-text" data-tbl-input="text" ${attrs} value="" placeholder="Image URL" ${disabled}>`;
    }
    return `<input type="text" class="op-input op-tbl-text" data-tbl-input="text" ${attrs} value="${esc(val)}" ${disabled}>`;
}

// ============================================================
// 1. LIVE TABLE EDITOR CARD
// ============================================================
async function renderTableCard(el, card) {
    if (el.contains(document.activeElement) && ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
        return; // Don't clobber active inline edit
    }
    const displayId = card.config?.displayId || '';
    const [dispRes, varsRes] = await Promise.all([fetchDisplaysCatalog(Boolean(el._opDisplayDirty)), fetchVars()]);
    el._opDisplayDirty = false;
    const display = (dispRes.displays || []).find(d => d.id === displayId && d.kind === 'table');
    if (!display) {
        el.innerHTML = '<div style="color:var(--text-muted);font-size:.8rem;">Saved Table display not found.</div>';
        return;
    }
    if (display.table?.sourceMode === 'schedule') {
        const status = await api('/api/ontime/status');
        if (!status.enabled) {
            el._opTableMeta = null;
            el.innerHTML = '<p style="color:var(--text-muted);font-size:.8rem;">Ontime is disabled. This saved table will resume when Ontime is enabled.</p>';
            return;
        }
        if (display.table?.sourceMode === 'csv') {
            const shared = window.OverlayShared;
            const status = el._opCsvStatus ||= { variableDisplays: [], csvTables: {} };
            status.variableDisplays = [display];
            await shared.refreshCsvTables(status, [{ type: 'data-display', display: { displayId } }]);
            const snapshot = status.csvTables[displayId];
            const error = shared.csvSourceError(display.table.csv, status);
            const rows = shared.getDisplayRows([], display, {}, snapshot).entries;
            const columns = display.table.columns || [];
            el._opTableMeta = null;
            el.innerHTML = `<p style="color:var(--text-muted);font-size:.8rem;">${error ? esc(`${error}${snapshot ? ' Showing last loaded rows.' : ''}`) : 'Read-only CSV. Edit the source file to update rows.'}</p>
                <div class="op-tbl-scroll" style="overflow-x:auto;border:1px solid var(--border);border-radius:8px;"><table class="op-live-table" style="width:100%;border-collapse:collapse;font-size:.78rem;">
                <thead><tr>${columns.map(column => `<th style="padding:6px 8px;text-align:left;">${esc(column.label)}</th>`).join('')}</tr></thead>
                <tbody>${rows.map(row => `<tr>${columns.map(column => `<td style="padding:5px 8px;">${esc(row.values?.[column.key] ?? '')}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${columns.length || 1}">No matching CSV rows.</td></tr>`}</tbody></table></div>`;
            return;
        }
        const [rundownRes, feedRes] = await Promise.all([api('/api/ontime/rundown'), api('/api/schedule/feed')]);
        const rundown = rundownRes.rundown;
        const shared = window.OverlayShared;
        const cfg = display.table;
        let rows = shared.scheduleRows(rundown, feedRes.schedule, cfg.scheduleRange, cfg.scheduleIncludeBreaks);
        const sets = varsRes.sets || [];
        rows = rows.filter(row => shared.matchesScheduleFilters(row, cfg.scheduleFilters, rundown, sets));
        if (cfg.sortKey) {
            const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
            rows = [...rows].sort((a, b) => collator.compare(
                String(shared.scheduleFieldValue(a, cfg.sortKey, rundown, sets)),
                String(shared.scheduleFieldValue(b, cfg.sortKey, rundown, sets))
            ) * (cfg.sortDirection === 'desc' ? -1 : 1));
        }
        if (cfg.maxRows > 0) rows = rows.slice(0, cfg.maxRows);
        const columns = cfg.columns || [];
        el._opTableMeta = null;
        el.innerHTML = `<p style="color:var(--text-muted);font-size:.8rem;">Read-only Ontime schedule. Edit the rundown in Ontime or adjust mappings in <a href="/tools/ontime.html" target="_blank" rel="noopener">Ontime Studio</a>.</p>
            <div class="op-tbl-scroll" style="overflow-x:auto;border:1px solid var(--border);border-radius:8px;"><table class="op-live-table" style="width:100%;border-collapse:collapse;font-size:.78rem;">
            <thead><tr>${columns.map(column => `<th style="padding:6px 8px;text-align:left;">${esc(column.label)}</th>`).join('')}</tr></thead>
            <tbody>${rows.map(row => `<tr>${columns.map(column => `<td style="padding:5px 8px;">${esc(shared.scheduleFieldValue(row, column.key, rundown, sets))}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${columns.length || 1}">No matching schedule events.</td></tr>`}</tbody></table></div>`;
        return;
    }
    if (display.table?.sourceMode === 'manual') {
        const readOnly = isEditLocked();
        const cols = display.table.columns || [];
        const rows = display.table.manualRows || [];
        el._opTableMeta = { displayId, manual: true };
        el.innerHTML = `<p style="color:var(--text-muted);font-size:.8rem;">Edit manual values live. Add, remove, reorder, and filter rows in Display Library.</p>
            <div class="op-tbl-scroll" style="overflow-x:auto;border:1px solid var(--border);border-radius:8px;"><table class="op-live-table" style="width:100%;border-collapse:collapse;font-size:.78rem;">
            <thead><tr><th>On</th>${cols.map(col => `<th style="padding:6px 8px;text-align:left;">${esc(col.label)}</th>`).join('')}</tr></thead>
            <tbody>${rows.map(row => `<tr><td><button type="button" class="op-btn sm ${row.enabled !== false ? 'primary' : ''}" data-manual-row-toggle="${esc(row.id)}" data-manual-enabled="${row.enabled !== false ? '0' : '1'}" ${readOnly ? 'disabled' : ''}>${row.enabled !== false ? 'On' : 'Off'}</button></td>${cols.map(col => `<td style="padding:5px 8px;"><input class="op-input op-tbl-text" type="text" maxlength="2000" data-manual-row="${esc(row.id)}" data-manual-field="${esc(col.key)}" value="${esc(row.values?.[col.key] ?? '')}" ${readOnly ? 'disabled' : ''}></td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length + 1}">No rows. Add rows in Display Library.</td></tr>`}</tbody></table></div>`;
        return;
    }
    const setId = display.catalogId || display.table?.setId || '';
    const set = (varsRes.sets || []).find(s => s.id === setId);
    if (!set) {
        el.innerHTML = '<div style="color:var(--text-muted);font-size:.8rem;">No Variable Set linked to this table display. Bind one in Display Library.</div>';
        return;
    }
    const readOnly = isEditLocked();
    const ui = el._opTableUi || (el._opTableUi = { query: '', showDisabled: true });
    const cols = Array.isArray(display.table?.columns) && display.table.columns.length
        ? display.table.columns.filter(c => c && (c.field || c.key))
        : [{ field: 'label', label: 'Name' }, ...(set.fields || []).slice(0, 5).map(f => ({ field: f.key, label: f.label || f.key }))];

    const roster = Array.isArray(set.roster) ? set.roster : [];
    const q = ui.query.trim().toLowerCase();
    const visibleRows = roster.filter(entry => {
        if (!ui.showDisabled && entry.enabled === false) return false;
        if (!q) return true;
        if (String(entry.label || '').toLowerCase().includes(q)) return true;
        return Object.values(entry.values || {}).some(v => String(v ?? '').toLowerCase().includes(q));
    });

    el._opTableMeta = { setId: set.id, displayId };
    el.innerHTML = `
        <div class="op-tbl-wrap" style="display:grid;gap:.45rem;">
            <div style="display:flex;align-items:center;gap:.4rem;flex-wrap:wrap;justify-content:space-between;">
                <input type="search" class="op-input" data-tbl-search="1" value="${esc(ui.query)}" placeholder="Filter ${roster.length} rows…" style="flex:1;min-width:130px;max-width:240px;">
                <div style="display:flex;align-items:center;gap:.35rem;flex-wrap:wrap;">
                    <span style="font-size:.72rem;color:var(--text-muted);">${visibleRows.length}/${roster.length} rows</span>
                    <button type="button" class="op-btn sm ${ui.showDisabled ? 'primary' : ''}" data-tbl-toggle-disabled="1" title="Show/hide disabled rows">${ui.showDisabled ? 'All' : 'Active Only'}</button>
                    <a class="op-btn sm" href="/placeholders.html#sets" target="_blank" rel="noopener" title="Manage columns and rows in Variable Sets">Schema</a>
                </div>
            </div>
            <div class="op-tbl-scroll" style="overflow-x:auto;border:1px solid var(--border);border-radius:8px;">
                <table class="op-live-table" style="width:100%;border-collapse:collapse;font-size:.78rem;">
                    <thead>
                        <tr style="background:var(--bg-inset);text-align:left;">
                            <th style="padding:6px 8px;width:44px;font-size:.7rem;text-transform:uppercase;letter-spacing:.04em;color:var(--text-muted);">On</th>
                            ${cols.map(c => `<th style="padding:6px 8px;font-size:.7rem;text-transform:uppercase;letter-spacing:.04em;color:var(--text-muted);white-space:nowrap;">${esc(c.label || c.field || c.key)}</th>`).join('')}
                        </tr>
                    </thead>
                    <tbody>
                        ${visibleRows.length ? visibleRows.map(entry => {
                            const isEnabled = entry.enabled !== false;
                            return `
                                <tr style="border-top:1px solid var(--border);${isEnabled ? '' : 'opacity:.52;'}">
                                    <td style="padding:5px 8px;">
                                        <button type="button" class="op-btn sm ${isEnabled ? 'primary' : ''}" data-tbl-row-toggle="${esc(entry.id)}" data-tbl-enabled="${isEnabled ? '0' : '1'}" ${readOnly ? 'disabled' : ''} title="${isEnabled ? 'Disable row' : 'Enable row'}">${isEnabled ? 'On' : 'Off'}</button>
                                    </td>
                                    ${cols.map(col => `<td style="padding:5px 8px;vertical-align:middle;">${renderTableCellControl(set, entry, col, readOnly)}</td>`).join('')}
                                </tr>`;
                        }).join('') : `<tr><td colspan="${cols.length + 1}" style="padding:12px;text-align:center;color:var(--text-muted);">No matching rows.</td></tr>`}
                    </tbody>
                </table>
            </div>
        </div>`;
}

registerCardType({
    type: 'table-display',
    moduleId: 'displays',
    label: 'Live Table Editor',
    description: 'Edit Variable Set table rows, counters, toggles, and dropdowns live in Operator Mode.',
    iconSvg: OP_ICONS.board,
    isEnabled: () => true,
    async getPickerItems() {
        const res = await fetchDisplaysCatalog(true);
        return (res.displays || [])
            .filter(d => d.kind === 'table')
            .map(d => ({
                title: d.name,
                subtitle: `${(d.table?.columns || []).length || 0} columns`,
                defaultTitle: d.name,
                config: { displayId: d.id }
            }));
    },
    mount(el, card) {
        const refresh = () => renderTableCard(el, card).catch(err => { el.textContent = err.message; });
        const onClick = async e => {
            const meta = el._opTableMeta;
            const ui = el._opTableUi || (el._opTableUi = { query: '', showDisabled: true });
            const manualToggle = e.target.closest('[data-manual-row-toggle]');
            if (manualToggle && meta?.manual && !isEditLocked()) {
                try {
                    await api(`/api/variable-displays/${encodeURIComponent(meta.displayId)}/table/row`, 'POST', { row: manualToggle.dataset.manualRowToggle, enabled: manualToggle.dataset.manualEnabled === '1' });
                    el._opDisplayDirty = true;
                    refresh();
                } catch (err) { toast(err?.message || 'Could not update table row', 'error'); }
                return;
            }
            if (e.target.closest('[data-tbl-toggle-disabled]')) {
                ui.showDisabled = !ui.showDisabled;
                refresh();
                return;
            }
            if (isEditLocked() || !meta?.setId) return;
            try {
                const rowToggle = e.target.closest('[data-tbl-row-toggle]');
                if (rowToggle) {
                    await api(`/api/variables/sets/${encodeURIComponent(meta.setId)}/entry/toggle`, 'POST', {
                        entry: rowToggle.dataset.tblRowToggle,
                        enabled: rowToggle.dataset.tblEnabled === '1'
                    });
                    await fetchVars(true);
                    refresh();
                    return;
                }
                const boolBtn = e.target.closest('[data-tbl-bool]');
                if (boolBtn) {
                    await api(`/api/variables/sets/${encodeURIComponent(meta.setId)}/entry/set`, 'POST', {
                        entry: boolBtn.dataset.tblEntry,
                        field: boolBtn.dataset.tblField,
                        value: boolBtn.dataset.tblNext
                    });
                    await fetchVars(true);
                    refresh();
                    return;
                }
                const stepBtn = e.target.closest('[data-tbl-step]');
                if (stepBtn) {
                    await api(`/api/variables/sets/${encodeURIComponent(meta.setId)}/entry/step`, 'POST', {
                        entry: stepBtn.dataset.tblEntry,
                        field: stepBtn.dataset.tblField,
                        delta: Number(stepBtn.dataset.tblStep) || 1
                    });
                    await fetchVars(true);
                    refresh();
                }
            } catch (err) {
                toast(err?.message || 'Could not update table cell', 'error');
            }
        };
        const onChange = async e => {
            const meta = el._opTableMeta;
            const manual = e.target.closest('[data-manual-row][data-manual-field]');
            if (manual && meta?.manual && !isEditLocked()) {
                try {
                    await api(`/api/variable-displays/${encodeURIComponent(meta.displayId)}/table/row`, 'POST', { row: manual.dataset.manualRow, field: manual.dataset.manualField, value: manual.value });
                    el._opDisplayDirty = true;
                } catch (err) { toast(err?.message || 'Could not save cell value', 'error'); }
                return;
            }
            const input = e.target.closest('[data-tbl-input]');
            if (!input || isEditLocked() || !meta?.setId) return;
            try {
                await api(`/api/variables/sets/${encodeURIComponent(meta.setId)}/entry/set`, 'POST', {
                    entry: input.dataset.tblEntry,
                    field: input.dataset.tblField,
                    value: input.value
                });
                await fetchVars(true);
                refresh();
            } catch (err) {
                toast(err?.message || 'Could not save cell value', 'error');
            }
        };
        const onInput = e => {
            const search = e.target.closest('[data-tbl-search]');
            if (!search) return;
            const ui = el._opTableUi || (el._opTableUi = { query: '', showDisabled: true });
            ui.query = search.value;
            const caret = search.selectionStart;
            renderTableCard(el, card).then(() => {
                const nextSearch = el.querySelector('[data-tbl-search]');
                if (nextSearch) {
                    nextSearch.focus();
                    if (caret != null) nextSearch.setSelectionRange(caret, caret);
                }
            }).catch(() => {});
        };
        el.addEventListener('click', onClick);
        el.addEventListener('change', onChange);
        el.addEventListener('input', onInput);
        el._opRefresh = refresh;
        el._opCleanup = () => {
            el.removeEventListener('click', onClick);
            el.removeEventListener('change', onChange);
            el.removeEventListener('input', onInput);
        };
        refresh();
    },
    onSocket(el, card, type) {
        if (['variables', 'variables-update', 'variable-displays', 'variable-displays-update', 'schedule-feed-update', 'schedule-rundown-update', 'ontime-update'].includes(type)) {
            varsCache = null;
            if (type === 'variable-displays' || type === 'variable-displays-update') el._opDisplayDirty = true;
            el._opRefresh?.();
        }
    },
    unmount(el) { el._opCleanup?.(); }
});

// ============================================================
// 2. LIVE INVENTORY GRID CARD
// ============================================================
async function renderInventoryCard(el, card) {
    const displayId = card.config?.displayId || '';
    const [dispRes, varsRes] = await Promise.all([fetchDisplaysCatalog(), fetchVars()]);
    const display = (dispRes.displays || []).find(d => d.id === displayId && d.kind === 'inventory');
    if (!display) {
        el.innerHTML = '<div style="color:var(--text-muted);font-size:.8rem;">Saved Inventory display not found.</div>';
        return;
    }
    const sets = varsRes.sets || [];
    const catalog = sets.find(s => s.id === display.catalogId);
    if (!catalog) {
        el.innerHTML = '<div style="color:var(--text-muted);font-size:.8rem;">No catalog Variable Set linked to this Inventory display.</div>';
        return;
    }

    // Find any owner sets that have a checklist field targeting this catalog
    const trackerLinks = [];
    for (const s of sets) {
        for (const f of s.fields || []) {
            if (f.type === 'checklist' && f.targetSet === catalog.id) {
                for (const owner of s.roster || []) {
                    trackerLinks.push({ setId: s.id, setName: s.name, fieldKey: f.key, fieldLabel: f.label || f.key, entryId: owner.id, entryLabel: owner.label || owner.id, map: owner.values?.[f.key] || {}, maxLevel: Math.max(1, Number(f.maxLevel) || 1) });
                }
            }
        }
    }

    const ui = el._opInvUi || (el._opInvUi = { linkIdx: 0 });
    if (ui.linkIdx >= trackerLinks.length) ui.linkIdx = 0;
    const activeLink = trackerLinks[ui.linkIdx] || null;
    const readOnly = isEditLocked();
    const members = new Map((catalog.roster || []).map(item => [item.id, item]));
    const sections = (display.sections || []).map(sec => ({
        title: sec.title || '',
        items: (sec.items || []).map(p => members.get(p.itemId)).filter(Boolean)
    })).filter(s => s.items.length);

    el._opInvMeta = { catalogId: catalog.id, activeLink };
    el.innerHTML = `
        <div style="display:grid;gap:.55rem;">
            <div style="display:flex;align-items:center;gap:.4rem;flex-wrap:wrap;justify-content:space-between;">
                ${trackerLinks.length ? `
                    <select class="op-input" data-inv-owner="1" style="flex:1;min-width:140px;max-width:260px;">
                        ${trackerLinks.map((lnk, i) => `<option value="${i}"${i === ui.linkIdx ? ' selected' : ''}>${esc(lnk.entryLabel)} · ${esc(lnk.fieldLabel)}</option>`).join('')}
                    </select>
                ` : `<span style="font-size:.74rem;color:var(--text-muted);">Direct Catalog Mode (${catalog.roster?.length || 0} items)</span>`}
                ${activeLink && !readOnly ? '<button type="button" class="op-btn sm" data-inv-reset="1">Reset</button>' : ''}
            </div>
            ${sections.length ? sections.map(sec => `
                <div style="display:grid;gap:.35rem;">
                    ${sec.title ? `<div style="font-size:.7rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:var(--text-muted);">${esc(sec.title)}</div>` : ''}
                    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:.35rem;">
                        ${sec.items.map(item => {
                            const lvl = activeLink ? (Number(activeLink.map?.[item.id]) || 0) : (item.enabled !== false ? 1 : 0);
                            const isOn = lvl > 0;
                            const img = item.values?.[display.imageField || 'image'] || '';
                            const lbl = item.values?.[display.labelField || 'name'] || item.label || item.id;
                            return `
                                <button type="button" class="op-btn ${isOn ? 'primary' : ''}" data-inv-item="${esc(item.id)}" data-inv-on="${isOn ? '1' : '0'}" ${readOnly ? 'disabled' : ''} style="display:flex;flex-direction:column;align-items:center;gap:4px;padding:7px 6px;text-align:center;min-height:60px;${isOn ? '' : 'opacity:.6;'}">
                                    ${img ? `<img src="${esc(img)}" alt="" style="width:28px;height:28px;object-fit:contain;">` : ''}
                                    <span style="font-size:.72rem;line-height:1.15;word-break:break-word;">${esc(lbl)}</span>
                                    ${activeLink && activeLink.maxLevel > 1 && lvl > 0 ? `<span style="font-size:.66rem;opacity:.85;">Lv.${lvl}</span>` : ''}
                                </button>`;
                        }).join('')}
                    </div>
                </div>
            `).join('') : '<div style="color:var(--text-muted);font-size:.8rem;">No items placed in this Inventory display yet.</div>'}
        </div>`;
}

registerCardType({
    type: 'inventory-display',
    moduleId: 'displays',
    label: 'Inventory Grid Control',
    description: 'Toggle Inventory items or step levels live for any tracked owner or catalog.',
    iconSvg: OP_ICONS.board,
    isEnabled: () => true,
    async getPickerItems() {
        const res = await fetchDisplaysCatalog(true);
        return (res.displays || [])
            .filter(d => d.kind === 'inventory')
            .map(d => ({
                title: d.name,
                subtitle: `${(d.sections || []).reduce((n, s) => n + (s.items?.length || 0), 0)} items`,
                defaultTitle: d.name,
                config: { displayId: d.id }
            }));
    },
    mount(el, card) {
        const refresh = () => renderInventoryCard(el, card).catch(err => { el.textContent = err.message; });
        const onChange = e => {
            const sel = e.target.closest('[data-inv-owner]');
            if (!sel) return;
            const ui = el._opInvUi || (el._opInvUi = { linkIdx: 0 });
            ui.linkIdx = Number(sel.value) || 0;
            refresh();
        };
        const onClick = async e => {
            if (isEditLocked()) return;
            const meta = el._opInvMeta;
            if (!meta) return;
            try {
                if (e.target.closest('[data-inv-reset]') && meta.activeLink) {
                    const lnk = meta.activeLink;
                    await api(`/api/variables/sets/${encodeURIComponent(lnk.setId)}/checklist/reset`, 'POST', {
                        entry: lnk.entryId,
                        field: lnk.fieldKey,
                        all: true
                    });
                    await fetchVars(true);
                    refresh();
                    toast('Reset inventory items', 'info');
                    return;
                }
                const btn = e.target.closest('[data-inv-item]');
                if (!btn) return;
                const itemId = btn.dataset.invItem;
                if (meta.activeLink) {
                    const lnk = meta.activeLink;
                    if (lnk.maxLevel > 1) {
                        const cur = Number(lnk.map?.[itemId]) || 0;
                        const next = cur >= lnk.maxLevel ? 0 : cur + 1;
                        await api(`/api/variables/sets/${encodeURIComponent(lnk.setId)}/checklist/set`, 'POST', {
                            entry: lnk.entryId,
                            field: lnk.fieldKey,
                            target: itemId,
                            value: next
                        });
                    } else {
                        await api(`/api/variables/sets/${encodeURIComponent(lnk.setId)}/checklist/toggle`, 'POST', {
                            entry: lnk.entryId,
                            field: lnk.fieldKey,
                            target: itemId
                        });
                    }
                } else if (meta.catalogId) {
                    await api(`/api/variables/sets/${encodeURIComponent(meta.catalogId)}/entry/toggle`, 'POST', {
                        entry: itemId,
                        enabled: btn.dataset.invOn !== '1'
                    });
                }
                await fetchVars(true);
                refresh();
            } catch (err) {
                toast(err?.message || 'Could not update inventory item', 'error');
            }
        };
        el.addEventListener('change', onChange);
        el.addEventListener('click', onClick);
        el._opRefresh = refresh;
        el._opCleanup = () => {
            el.removeEventListener('change', onChange);
            el.removeEventListener('click', onClick);
        };
        refresh();
    },
    onSocket(el, card, type) {
        if (['variables', 'variables-update', 'variable-displays', 'variable-displays-update'].includes(type)) {
            varsCache = null;
            el._opRefresh?.();
        }
    },
    unmount(el) { el._opCleanup?.(); }
});

// ============================================================
// 3. LIVE BADGE SWITCHER CARD
// ============================================================
async function renderBadgeCard(el, card) {
    const displayId = card.config?.displayId || '';
    const [dispRes, varsRes] = await Promise.all([fetchDisplaysCatalog(), fetchVars()]);
    const display = (dispRes.displays || []).find(d => d.id === displayId && d.kind === 'badge');
    if (!display) {
        el.innerHTML = '<div style="color:var(--text-muted);font-size:.8rem;">Saved Badge display not found.</div>';
        return;
    }
    const set = (varsRes.sets || []).find(s => s.id === display.catalogId);
    if (!set) {
        el.innerHTML = '<div style="color:var(--text-muted);font-size:.8rem;">No Variable Set bound to this Badge display.</div>';
        return;
    }
    const readOnly = isEditLocked();
    const ui = el._opBadgeUi || (el._opBadgeUi = { slot: 1 });
    const slots = Math.max(1, Number(set.slotCount) || 1);
    if (ui.slot > slots) ui.slot = 1;
    const assignedId = set.slots?.[String(ui.slot)] || set.activeEntryId || '';
    const roster = (set.roster || []).filter(e => e.enabled !== false);
    const activeEntry = roster.find(e => e.id === assignedId) || null;

    el._opBadgeMeta = { setId: set.id, slot: ui.slot };
    el.innerHTML = `
        <div style="display:grid;gap:.5rem;">
            <div style="display:flex;align-items:center;gap:.4rem;flex-wrap:wrap;justify-content:space-between;">
                <div style="display:flex;align-items:center;gap:.35rem;">
                    ${slots > 1 ? `
                        <select class="op-input" data-bdg-slot="1" style="width:auto;">
                            ${Array.from({ length: slots }, (_, i) => `<option value="${i + 1}"${ui.slot === i + 1 ? ' selected' : ''}>Slot ${i + 1}</option>`).join('')}
                        </select>
                    ` : ''}
                    <span style="font-size:.78rem;font-weight:700;">${esc(activeEntry ? (activeEntry.label || activeEntry.id) : 'None assigned')}</span>
                </div>
                <div style="display:flex;gap:.3rem;">
                    <button type="button" class="op-btn sm" data-bdg-act="prev" ${readOnly ? 'disabled' : ''}>Prev</button>
                    <button type="button" class="op-btn sm primary" data-bdg-act="next" ${readOnly ? 'disabled' : ''}>Next</button>
                </div>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:.3rem;">
                ${roster.map(entry => {
                    const isCur = entry.id === assignedId;
                    return `<button type="button" class="op-btn sm ${isCur ? 'primary' : ''}" data-bdg-pick="${esc(entry.id)}" ${readOnly ? 'disabled' : ''}>${esc(entry.label || entry.id)}</button>`;
                }).join('')}
            </div>
        </div>`;
}

registerCardType({
    type: 'badge-display',
    moduleId: 'displays',
    label: 'Badge Entry Switcher',
    description: 'Switch or cycle the live Variable Set entry shown on a saved Badge display.',
    iconSvg: OP_ICONS.board,
    isEnabled: () => true,
    async getPickerItems() {
        const res = await fetchDisplaysCatalog(true);
        return (res.displays || [])
            .filter(d => d.kind === 'badge')
            .map(d => ({
                title: d.name,
                subtitle: d.catalogId ? `Set: ${d.catalogId}` : 'Badge display',
                defaultTitle: d.name,
                config: { displayId: d.id }
            }));
    },
    mount(el, card) {
        const refresh = () => renderBadgeCard(el, card).catch(err => { el.textContent = err.message; });
        const onChange = e => {
            const sel = e.target.closest('[data-bdg-slot]');
            if (!sel) return;
            const ui = el._opBadgeUi || (el._opBadgeUi = { slot: 1 });
            ui.slot = Math.max(1, Number(sel.value) || 1);
            refresh();
        };
        const onClick = async e => {
            if (isEditLocked()) return;
            const meta = el._opBadgeMeta;
            if (!meta?.setId) return;
            try {
                const act = e.target.closest('[data-bdg-act]');
                if (act) {
                    await api(`/api/variables/sets/${encodeURIComponent(meta.setId)}/${act.dataset.bdgAct}`, 'POST', { slot: meta.slot });
                    await fetchVars(true);
                    refresh();
                    return;
                }
                const pick = e.target.closest('[data-bdg-pick]');
                if (pick) {
                    await api(`/api/variables/sets/${encodeURIComponent(meta.setId)}/assign`, 'POST', {
                        slot: meta.slot,
                        entry: pick.dataset.bdgPick
                    });
                    await fetchVars(true);
                    refresh();
                }
            } catch (err) {
                toast(err?.message || 'Could not switch badge entry', 'error');
            }
        };
        el.addEventListener('change', onChange);
        el.addEventListener('click', onClick);
        el._opRefresh = refresh;
        el._opCleanup = () => {
            el.removeEventListener('change', onChange);
            el.removeEventListener('click', onClick);
        };
        refresh();
    },
    onSocket(el, card, type) {
        if (['variables', 'variables-update', 'variable-displays', 'variable-displays-update'].includes(type)) {
            varsCache = null;
            el._opRefresh?.();
        }
    },
    unmount(el) { el._opCleanup?.(); }
});
