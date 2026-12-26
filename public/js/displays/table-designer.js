import { F, esc, setPath } from './display-form.js';
import { resolveMemberSourceParentSet } from './display-source.js';

export const defaultTable = () => ({
    columns: [{ key: '$label', label: 'Name', width: 2, type: 'text', align: 'left' }],
    showHeader: true, rowHeight: 44, headerHeight: 40, alternateColor: '#ffffff0a',
    sortKey: '', sortDirection: 'asc', rowOrder: [], rowScope: 'all', maxRows: 60,
    memberSource: { mode: 'catalog', setId: '', selector: 'active', path: [], fields: [], dedupe: true },
    memberFilters: []
});

export function tableFieldOptions(sets, set, prefix = '', depth = 0, labelPrefix = '', memberSource = null) {
    if (!set || depth > 3) return [];
    const own = [[`${prefix}$label`, `${labelPrefix}Entry label`], ...(set.fields || []).flatMap(field => {
        const label = `${labelPrefix}${field.label || field.key}`;
        if (field.type === 'ref') return tableFieldOptions(sets, sets.find(candidate => candidate.id === field.targetSet), `${prefix}${field.key}.`, depth + 1, `${label} → `);
        if (['ref_list', 'checklist'].includes(field.type)) return [];
        return [[`${prefix}${field.key}`, label]];
    })];
    if (depth === 0 && memberSource?.mode === 'linked') {
        const parentSet = resolveMemberSourceParentSet(sets, memberSource);
        if (parentSet) {
            const pName = parentSet.name || parentSet.id;
            own.push(['$role', 'Linked Role (e.g. Player 1 / Host 1)']);
            own.push(['$parent.$label', `${pName} → Entry label`]);
            for (const pf of (parentSet.fields || [])) {
                if (!pf || pf.type === 'checklist') continue;
                own.push([`$parent.${pf.key}`, `${pName} → ${pf.label || pf.key}`]);
            }
        }
    }
    return own;
}

const GRIP_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="5" r="1.5"/><circle cx="15" cy="5" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="19" r="1.5"/><circle cx="15" cy="19" r="1.5"/></svg>';

export function createTableDesigner(root, context) {
    function render() {
        const draft = context.getDraft(), set = context.getSets().find(set => set.id === draft.catalogId);
        draft.table ||= defaultTable();
        const table = draft.table, choices = tableFieldOptions(context.getSets(), set, '', 0, '', table.memberSource);
        root.innerHTML = `
            <div class="builder-card-heading"><div><h3>Table columns</h3><p class="display-muted">Choose fields, including linked entry fields. Drag columns to reorder.</p></div><button class="btn btn-sm" type="button" data-table-add${table.columns.length >= 12 ? ' disabled' : ''}>Add column</button></div>
            <div id="table-column-editor">${table.columns.map((column, index) => `
                <fieldset class="table-column" data-column="${index}" draggable="true"><legend style="display:inline-flex;align-items:center;gap:6px;"><span class="table-drag-grip" title="Drag to reorder column" style="cursor:grab;display:inline-flex;align-items:center;color:var(--text-muted);">${GRIP_SVG}</span>Column ${index + 1}</legend>
                    <div class="control-grid">${F.select('key', 'Field', column.key, choices.some(([key]) => key === column.key) ? choices : [...choices, [column.key, `${column.key} (unavailable)`]])}
                    ${F.text('label', 'Header label', column.label)}
                    ${F.number('width', 'Relative width', column.width, { min: .2, max: 12, step: .1 })}
                    ${F.select('type', 'Cell type', column.type, [['text', 'Text'], ['image', 'Image'], ['color', 'Color'], ['toggle', 'Toggle']])}
                    ${F.select('align', 'Alignment', column.align, [['left', 'Left'], ['center', 'Center'], ['right', 'Right']])}</div>
                    <div class="bar"><button class="btn btn-sm" type="button" data-table-remove aria-label="Remove column ${index + 1}"${table.columns.length === 1 ? ' disabled' : ''}>Remove</button></div>
                </fieldset>`).join('')}</div>
            <details class="sect" open><summary>Rows &amp; header</summary><div class="control-grid">
                ${F.check('showHeader', 'Show column header', table.showHeader)}
                ${F.number('rowHeight', 'Row height', table.rowHeight, { min: 20, max: 200 })}
                ${F.number('headerHeight', 'Header height', table.headerHeight, { min: 20, max: 200 })}
                ${F.number('maxRows', 'Maximum rows', table.maxRows, { min: 1, max: 200 })}
                ${F.color('alternateColor', 'Alternating row color', table.alternateColor)}
                ${F.select('sortKey', 'Sort rows', table.sortKey, [['', 'Manual / source order'], ...choices])}
                ${F.select('sortDirection', 'Sort direction', table.sortDirection, [['asc', 'Ascending'], ['desc', 'Descending']])}
            </div><p class="display-muted">Configure default rows, linked Variable Set source, or filter rules in Step 1 above; individual placements can still override them.</p>
            <div class="table-row-order" aria-label="Manual row order">${orderedEntries(set, table).map(entry => `<div class="table-row-item" draggable="true" data-row="${esc(entry.id)}" style="display:flex;align-items:center;gap:8px;cursor:grab;"><span class="table-drag-grip" title="Drag to reorder row" style="cursor:grab;display:inline-flex;align-items:center;color:var(--text-muted);">${GRIP_SVG}</span><span>${esc(entry.label || entry.id)}</span></div>`).join('')}</div></details>`;
    }
    function orderedEntries(set, table) {
        const byId = new Map((set?.roster || []).map(entry => [entry.id, entry]));
        return [...new Set([...(table.rowOrder || []), ...byId.keys()])].map(id => byId.get(id)).filter(Boolean);
    }
    root.addEventListener('input', event => {
        const input = event.target.closest('[data-path]');
        if (!input) return;
        const table = context.getDraft().table;
        const column = input.closest('[data-column]');
        const value = input.type === 'checkbox' ? input.checked : input.dataset.kind === 'number' ? Number(input.value) : input.value;
        setPath(column ? table.columns[Number(column.dataset.column)] : table, input.dataset.path, value);
        if (input.type === 'color') input.closest('.color-field').querySelector('.color-text').value = value;
        context.onChange();
    });
    root.addEventListener('change', event => {
        const input = event.target.closest('select[data-path]');
        if (!input) return;
        const column = input.closest('[data-column]');
        setPath(column ? context.getDraft().table.columns[Number(column.dataset.column)] : context.getDraft().table, input.dataset.path, input.value);
        context.onChange();
    });
    root.addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button) return;
        const draft = context.getDraft(), table = draft.table;
        const column = button.closest('[data-column]'), index = Number(column?.dataset.column);
        if (button.hasAttribute('data-table-add')) {
            if (table.columns.length >= 12) return;
            const choices = tableFieldOptions(context.getSets(), context.getSets().find(set => set.id === draft.catalogId), '', 0, '', table.memberSource);
            const [key, label] = choices.find(([key]) => !table.columns.some(column => column.key === key)) || ['$label', 'Name'];
            table.columns.push({ key, label, width: 1, type: 'text', align: 'left' });
        } else if (button.hasAttribute('data-table-remove')) {
            if (table.columns.length > 1) table.columns.splice(index, 1);
        } else return;
        context.onChange();
        render();
    });
    let dragState = null;
    const clearDragVisuals = () => {
        root.querySelectorAll('.table-column, .table-row-item').forEach(el => {
            el.style.opacity = '';
            el.style.outline = '';
            el.style.borderTop = '';
        });
    };
    root.addEventListener('dragstart', event => {
        if (event.target.closest('input, select, textarea, button')) {
            event.preventDefault();
            return;
        }
        const colEl = event.target.closest('.table-column[data-column]');
        const rowEl = event.target.closest('.table-row-item[data-row]');
        if (colEl) {
            dragState = { kind: 'column', index: Number(colEl.dataset.column) };
            colEl.style.opacity = '0.5';
            event.dataTransfer?.setData('text/plain', String(dragState.index));
        } else if (rowEl) {
            dragState = { kind: 'row', id: rowEl.dataset.row };
            rowEl.style.opacity = '0.5';
            event.dataTransfer?.setData('text/plain', dragState.id);
        }
        if (dragState && event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
    });
    root.addEventListener('dragover', event => {
        if (!dragState) return;
        if (dragState.kind === 'column') {
            const target = event.target.closest('.table-column[data-column]');
            if (!target || Number(target.dataset.column) === dragState.index) return;
            event.preventDefault();
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
            root.querySelectorAll('.table-column').forEach(el => { el.style.outline = ''; });
            target.style.outline = '2px solid var(--accent, #38bdf8)';
        } else if (dragState.kind === 'row') {
            const target = event.target.closest('.table-row-item[data-row]');
            if (!target || target.dataset.row === dragState.id) return;
            event.preventDefault();
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
            root.querySelectorAll('.table-row-item').forEach(el => { el.style.borderTop = ''; });
            target.style.borderTop = '2px solid var(--accent, #38bdf8)';
        }
    });
    root.addEventListener('dragleave', event => {
        const target = event.target.closest('.table-column, .table-row-item');
        if (target && !target.contains(event.relatedTarget)) {
            target.style.outline = '';
            target.style.borderTop = '';
        }
    });
    root.addEventListener('drop', event => {
        if (!dragState) return;
        const draft = context.getDraft(), table = draft.table;
        if (dragState.kind === 'column') {
            const target = event.target.closest('.table-column[data-column]');
            const fromIdx = dragState.index;
            const toIdx = target ? Number(target.dataset.column) : -1;
            clearDragVisuals();
            dragState = null;
            if (!target || fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
            event.preventDefault();
            const [moved] = table.columns.splice(fromIdx, 1);
            table.columns.splice(toIdx, 0, moved);
            context.onChange();
            render();
        } else if (dragState.kind === 'row') {
            const target = event.target.closest('.table-row-item[data-row]');
            const fromId = dragState.id;
            const toId = target?.dataset.row;
            clearDragVisuals();
            dragState = null;
            if (!target || !fromId || !toId || fromId === toId) return;
            event.preventDefault();
            const rows = orderedEntries(context.getSets().find(set => set.id === draft.catalogId), table).map(entry => entry.id);
            const fromIdx = rows.indexOf(fromId);
            const toIdx = rows.indexOf(toId);
            if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
            const [moved] = rows.splice(fromIdx, 1);
            rows.splice(toIdx, 0, moved);
            table.rowOrder = rows;
            context.onChange();
            render();
        }
    });
    root.addEventListener('dragend', () => {
        clearDragVisuals();
        dragState = null;
    });
    return { render };
}
