const {
    resolveDisplayOwner,
    normalizeRowScope,
    normalizeMemberSource,
    normalizeMemberFilters,
    filterSetEntriesByScope,
    resolveRelatedFieldValue,
    resolveRelatedFieldType,
    matchesMemberFilters
} = require('./display-source.cjs');
const { isColorVarExpression } = require('./color-contrast.cjs');

const id = value => String(value || '').replace(/[^a-z0-9_-]/gi, '_').slice(0, 60);
const SPECIAL_SEGMENTS = new Set(['$label', '$role', '$parent', '$id']);
const fieldPath = value => String(value || '')
    .split('.')
    .slice(0, 5)
    .map(part => (SPECIAL_SEGMENTS.has(part) ? part : id(part)))
    .filter(Boolean)
    .join('.');
const bound = (value, fallback, min, max) => Number.isFinite(Number(value)) && value != null && value !== '' ? Math.min(max, Math.max(min, Number(value))) : fallback;

function normalizeDisplayTable(input = {}) {
    const sourceMode = ['schedule', 'manual', 'csv'].includes(input.sourceMode) ? input.sourceMode : 'set';
    const columnKey = value => sourceMode === 'schedule' && /^schedule:(?:standard|custom|role|catalog|builtin):/.test(String(value || ''))
        ? String(value).slice(0, 1000)
        : fieldPath(value);
    const seen = new Set();
    const columns = (Array.isArray(input.columns) ? input.columns : []).slice(0, 12).map(column => {
        const key = columnKey(column.key);
        if (!key || seen.has(key)) throw new Error('Choose a unique field for each table column');
        seen.add(key);
        return {
            key, label: String(column.label || key).slice(0, 80),
            width: bound(column.width, 1, 0.25, 10),
            type: ['text', 'image', 'color', 'toggle'].includes(column.type) ? column.type : 'text',
            align: ['left', 'center', 'right'].includes(column.align) ? column.align : 'left',
            ...(column.contentSource === 'field-label' ? { contentSource: 'field-label' } : {}),
            ...(['full', 'short'].includes(column.valueFormat) ? { valueFormat: column.valueFormat } : {}),
            ...(fieldPath(column.shortField) ? { shortField: fieldPath(column.shortField) } : {})
        };
    });
    if (!columns.length && sourceMode !== 'csv') columns.push({ key: sourceMode === 'schedule' ? 'schedule:standard:title' : sourceMode === 'manual' ? 'column_1' : '$label', label: 'Name', width: 1, type: 'text', align: 'left' });
    const rowIds = new Set();
    const manualRows = sourceMode === 'manual' ? (Array.isArray(input.manualRows) ? input.manualRows : []).slice(0, 200).map((row, index) => {
        const rowId = id(row?.id) || `row_${index + 1}`;
        if (rowIds.has(rowId)) throw new Error('Manual table row IDs must be unique');
        rowIds.add(rowId);
        return {
            id: rowId,
            enabled: row?.enabled !== false,
            values: Object.fromEntries(columns.map(column => [column.key, String(row?.values?.[column.key] ?? '').slice(0, 2000)]))
        };
    }) : [];
    return {
        sourceMode,
        ...(sourceMode === 'csv' ? { csv: {
            mode: input.csv?.mode === 'file' ? 'file' : 'library',
            path: String(input.csv?.path || '').trim().slice(0, 2048),
            headers: input.csv?.headers !== false
        } } : {}),
        scheduleRange: ['current', 'current-upcoming', 'all'].includes(input.scheduleRange) ? input.scheduleRange : 'current-upcoming',
        scheduleIncludeBreaks: input.scheduleIncludeBreaks === true,
        scheduleFilters: (Array.isArray(input.scheduleFilters) ? input.scheduleFilters : []).filter(filter => filter && typeof filter === 'object').slice(0, 12).map(filter => ({
            field: columnKey(filter.field),
            op: ['contains', 'not_contains', 'equals', 'not_equals', 'empty', 'not_empty', 'gt', 'lt'].includes(filter.op) ? filter.op : 'contains',
            value: String(filter.value ?? '').slice(0, 160)
        })).filter(filter => filter.field),
        columns,
        manualRows,
        showHeader: input.showHeader !== false,
        rowHeight: bound(input.rowHeight, 44, 20, 200),
        headerHeight: bound(input.headerHeight, 40, 20, 200),
        alternateColor: (/^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i.test(input.alternateColor || '') || input.alternateColor === 'transparent' || isColorVarExpression(input.alternateColor)) ? String(input.alternateColor).trim() : '#ffffff0a',
        sortKey: columnKey(input.sortKey),
        sortDirection: input.sortDirection === 'desc' ? 'desc' : 'asc',
        rowOrder: [...new Set((Array.isArray(input.rowOrder) ? input.rowOrder : []).slice(0, 200).map(id).filter(Boolean))],
        rowScope: normalizeRowScope(input.rowScope, 'all', ['ordered']),
        maxRows: Math.round(bound(input.maxRows, 60, sourceMode === 'schedule' ? 0 : 1, 200)),
        memberSource: normalizeMemberSource(input.memberSource),
        memberFilters: normalizeMemberFilters(input.memberFilters)
    };
}

function displayFieldValue(sets, set, entry, path) {
    const cleanPath = String(path || '').trim();
    if (!cleanPath) return { value: '', type: 'text' };
    const setList = Array.isArray(sets) ? sets : [];
    const parentSet = entry?._parentSetId ? setList.find(s => s && s.id === entry._parentSetId) : null;
    const type = resolveRelatedFieldType(setList, set, cleanPath, parentSet);
    const value = resolveRelatedFieldValue(setList, set, entry, cleanPath, { parentSet });
    return { value: value ?? '', type };
}

function buildParentValues(sets, parentSet, parentEntry) {
    if (!parentSet || !parentEntry) return {};
    const out = { '$parent.$label': parentEntry.label || '' };
    for (const field of (parentSet.fields || [])) {
        if (!field || !field.key) continue;
        out[`$parent.${field.key}`] = resolveRelatedFieldValue(sets, parentSet, parentEntry, field.key);
    }
    return out;
}

function resolveLinkedEntries(sets, catalog, sourceSet, sourceEntry, fieldKeys, dedupe = true) {
    if (!catalog || !sourceSet || !sourceEntry) return [];
    const rosterById = new Map((catalog.roster || []).map(e => [e.id, e]));
    const matchingFields = (sourceSet.fields || []).filter(f => f && ['ref', 'ref_list'].includes(f.type) && f.targetSet === catalog.id);
    const effectiveKeys = Array.isArray(fieldKeys) && fieldKeys.length
        ? fieldKeys
        : matchingFields.map(f => f.key);
    const parentValues = buildParentValues(sets, sourceSet, sourceEntry);

    if (dedupe) {
        const collected = new Map();
        for (const key of effectiveKeys) {
            const field = matchingFields.find(f => f.key === key);
            if (!field) continue;
            const roleLabel = field.label || field.key;
            const shortLabel = field.shortLabel || roleLabel;
            const raw = sourceEntry.values?.[key];
            const ids = field.type === 'ref' ? (raw ? [raw] : []) : (Array.isArray(raw) ? raw : []);
            for (const entryId of ids) {
                const entry = rosterById.get(entryId);
                if (!entry) continue;
                let rec = collected.get(entry.id);
                if (!rec) {
                    rec = { entry, roleLabels: [], shortLabels: [] };
                    collected.set(entry.id, rec);
                }
                if (roleLabel && !rec.roleLabels.includes(roleLabel)) rec.roleLabels.push(roleLabel);
                if (shortLabel && !rec.shortLabels.includes(shortLabel)) rec.shortLabels.push(shortLabel);
            }
        }
        return [...collected.values()].map(({ entry, roleLabels, shortLabels }) => {
            const roleStr = roleLabels.join(' · ');
            return {
                ...entry,
                _roleLabel: roleStr,
                _shortRoleLabel: shortLabels.join(' · '),
                _parentSetId: sourceSet.id,
                _parentEntryId: sourceEntry.id,
                values: {
                    ...(entry.values || {}),
                    ...parentValues,
                    $role: roleStr
                }
            };
        });
    }

    const list = [];
    let instanceIdx = 0;
    for (const key of effectiveKeys) {
        const field = matchingFields.find(f => f.key === key);
        if (!field) continue;
        const roleLabel = field.label || field.key;
        const raw = sourceEntry.values?.[key];
        const ids = field.type === 'ref' ? (raw ? [raw] : []) : (Array.isArray(raw) ? raw : []);
        for (const entryId of ids) {
            const entry = rosterById.get(entryId);
            if (!entry) continue;
            instanceIdx += 1;
            list.push({
                ...entry,
                _instanceKey: `${entry.id}__${key}__${instanceIdx}`,
                _roleLabel: roleLabel,
                _shortRoleLabel: field.shortLabel || roleLabel,
                _parentSetId: sourceSet.id,
                _parentEntryId: sourceEntry.id,
                values: {
                    ...(entry.values || {}),
                    ...parentValues,
                    $role: roleLabel
                }
            });
        }
    }
    return list;
}

function getDisplayRows(sets = [], definition, binding = {}, csvData = null) {
    if (definition.table?.sourceMode === 'manual' || definition.table?.sourceMode === 'csv') {
        const table = definition.table;
        const csv = table.sourceMode === 'csv';
        const set = { id: '', fields: csv ? (csvData?.fields || []) : table.columns.map(column => ({ key: column.key, label: column.label, type: column.type })), roster: csv ? (csvData?.rows || []) : (table.manualRows || []) };
        let entries = set.roster.filter(entry => entry.enabled !== false && matchesMemberFilters([], set, entry, table.memberFilters));
        if (table.sortKey) {
            const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
            entries = [...entries].sort((a, b) => collator.compare(String(a.values?.[table.sortKey] ?? ''), String(b.values?.[table.sortKey] ?? '')) * (table.sortDirection === 'desc' ? -1 : 1));
        }
        return { set, entries: entries.slice(0, table.maxRows || 200) };
    }
    const catalog = sets.find(set => set.id === definition.catalogId);
    if (!catalog) return { set: null, entries: [] };

    const savedSource = definition.kind === 'badge'
        ? definition.badge?.imageGroup?.memberSource
        : definition.kind === 'table'
            ? definition.table?.memberSource
            : null;
    const savedFilters = definition.kind === 'badge'
        ? definition.badge?.imageGroup?.memberFilters
        : definition.kind === 'table'
            ? definition.table?.memberFilters
            : null;

    const safeBinding = binding && typeof binding === 'object' ? binding : {};
    const hasBindingOverride = Boolean(
        safeBinding.setId
        || safeBinding.tracker
        || (Array.isArray(safeBinding.fields) && safeBinding.fields.length)
        || (Array.isArray(safeBinding.path) && safeBinding.path.length)
    );
    const useSavedLinked = !hasBindingOverride && savedSource?.mode === 'linked' && Boolean(savedSource.setId);
    const effectiveBinding = useSavedLinked
        ? {
            setId: savedSource.setId,
            selector: savedSource.selector || 'active',
            path: Array.isArray(savedSource.path) ? savedSource.path : [],
            fields: Array.isArray(savedSource.fields) ? savedSource.fields : []
        }
        : safeBinding;
    const dedupe = useSavedLinked ? (savedSource.dedupe !== false) : true;

    const source = effectiveBinding.setId ? resolveDisplayOwner(sets, effectiveBinding) : { set: catalog };
    let entries;
    const linkedKeys = Array.isArray(effectiveBinding.fields) ? effectiveBinding.fields : [];
    const defaultScope = definition.kind === 'badge'
        ? (definition.badge?.imageGroup?.rowScope || 'all')
        : (definition.table?.rowScope || 'all');
    const effectiveScope = normalizeRowScope(safeBinding.rows || defaultScope, 'all', ['ordered']);
    const includeDisabled = effectiveScope === 'disabled' || effectiveScope === 'all-including-disabled';

    let parentSet = null;
    let parentEntry = null;

    if (effectiveBinding.tracker) {
        const field = source.set?.fields?.find(f => f.key === effectiveBinding.tracker && f.type === 'checklist' && f.targetSet === catalog.id);
        if (!field || !source.entry) return { set: catalog, entries: [] };
        const map = source.entry.values?.[field.key] || {};
        entries = (catalog.roster || []).filter(entry => effectiveBinding.showMode === 'dim' || Number(map[entry.id]) > 0);
    } else if (useSavedLinked || linkedKeys.length) {
        parentSet = source.set || null;
        parentEntry = source.entry || null;
        entries = resolveLinkedEntries(sets, catalog, source.set, source.entry, linkedKeys, dedupe);
    } else if (source.set?.id !== catalog.id) {
        entries = [];
    } else if (effectiveBinding.path?.length || effectiveScope === 'active') {
        const owner = effectiveBinding.setId ? source.entry : resolveDisplayOwner(sets, { ...effectiveBinding, setId: catalog.id }).entry;
        entries = owner ? [owner] : [];
    } else if (effectiveScope === 'ordered') {
        entries = (definition.table?.rowOrder || []).map(eid => catalog.roster?.find(entry => entry.id === eid)).filter(Boolean);
    } else {
        entries = filterSetEntriesByScope(catalog, effectiveScope, effectiveBinding, sets);
    }

    if (!includeDisabled) entries = entries.filter(entry => entry.enabled !== false);

    const effectiveFilters = [
        ...(Array.isArray(savedFilters) ? savedFilters : []),
        ...(Array.isArray(safeBinding.memberFilters) ? safeBinding.memberFilters : [])
    ];
    if (effectiveFilters.length) {
        entries = entries.filter(entry => matchesMemberFilters(sets, catalog, entry, effectiveFilters, {
            parentSet,
            parentEntry,
            roleLabel: entry._roleLabel
        }));
    }

    const order = new Map((definition.table?.rowOrder || []).map((eid, index) => [eid, index]));
    if (order.size && !['slots', 'group-slots', 'out-group-slots', 'ordered'].includes(effectiveScope) && !useSavedLinked && !linkedKeys.length) {
        entries.sort((a, b) => (order.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.id) ?? Number.MAX_SAFE_INTEGER));
    }
    if (definition.table?.sortKey) {
        const compare = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
        entries.sort((a, b) => {
            const av = displayFieldValue(sets, catalog, a, definition.table.sortKey).value;
            const bv = displayFieldValue(sets, catalog, b, definition.table.sortKey).value;
            return compare.compare(String(av), String(bv)) * (definition.table.sortDirection === 'desc' ? -1 : 1);
        });
    }
    if (definition.kind === 'table' && savedSource?.roleLabels === 'short') {
        entries = entries.map(entry => entry._shortRoleLabel
            ? { ...entry, _fullRoleLabel: entry._roleLabel, _roleLabel: entry._shortRoleLabel, values: { ...entry.values, $role: entry._shortRoleLabel } }
            : entry);
    }
    return { set: catalog, entries: entries.slice(0, definition.table?.maxRows || 200) };
}

module.exports = { normalizeDisplayTable, displayFieldValue, getDisplayRows };
