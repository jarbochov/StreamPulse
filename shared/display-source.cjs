const DISPLAY_ROW_SCOPES = [
    'all',
    'group',
    'out-group',
    'active',
    'slots',
    'out-slots',
    'group-slots',
    'out-group-slots',
    'disabled',
    'all-including-disabled'
];

const DISPLAY_ROW_SCOPE_OPTIONS = [
    ['all', 'All enabled entries'],
    ['group', 'In Group only'],
    ['out-group', 'Out of Group only'],
    ['active', 'Active entry only'],
    ['slots', 'Live slots only'],
    ['out-slots', 'Not in live slots'],
    ['group-slots', 'In Group live slots'],
    ['out-group-slots', 'Out of Group live slots'],
    ['disabled', 'Disabled entries only'],
    ['all-including-disabled', 'All entries (including disabled)']
];

const ROW_SCOPE_ALIASES = {
    'in-group': 'group',
    ingroup: 'group',
    'not-group': 'out-group',
    outgroup: 'out-group',
    notingroup: 'out-group',
    'not-in-group': 'out-group',
    'not-slots': 'out-slots',
    outslots: 'out-slots',
    'not-in-slots': 'out-slots',
    'not-group-slots': 'out-group-slots',
    outgroupslots: 'out-group-slots',
    'all-disabled': 'all-including-disabled',
    any: 'all-including-disabled'
};

const MEMBER_FILTER_OPS = [
    'equals',
    'not_equals',
    'contains',
    'not_contains',
    'not_empty',
    'empty',
    'gt',
    'lt'
];

const MEMBER_FILTER_OP_OPTIONS = [
    ['equals', 'equals'],
    ['not_equals', 'does not equal'],
    ['contains', 'contains'],
    ['not_contains', 'does not contain'],
    ['not_empty', 'is not empty'],
    ['empty', 'is empty'],
    ['gt', 'greater than (>)'],
    ['lt', 'less than (<)']
];

const cleanKey = value => String(value || '').replace(/[^a-z0-9_-]/gi, '_').slice(0, 60);
const SPECIAL_PATH_SEGMENTS = new Set(['$label', '$role', '$parent', '$id']);
const cleanFieldPath = value => String(value || '')
    .split('.')
    .slice(0, 5)
    .map(part => (SPECIAL_PATH_SEGMENTS.has(part) ? part : cleanKey(part)))
    .filter(Boolean)
    .join('.');

function normalizeRowScope(raw, fallback = 'all', extraAllowed = []) {
    const clean = String(raw || '').trim().toLowerCase();
    if (!clean) return fallback;
    const mapped = ROW_SCOPE_ALIASES[clean] || clean;
    if (DISPLAY_ROW_SCOPES.includes(mapped) || extraAllowed.includes(mapped)) return mapped;
    return fallback;
}

function normalizeMemberSource(input = {}) {
    const src = input && typeof input === 'object' ? input : {};
    const mode = src.mode === 'linked' ? 'linked' : 'catalog';
    const setId = cleanKey(src.setId);
    const selector = /^(active|slot:\d{1,2}|entry:[a-z0-9_-]{1,60})$/.test(src.selector || '') ? src.selector : 'active';
    const path = (Array.isArray(src.path) ? src.path : []).slice(0, 4).map(cleanKey).filter(Boolean);
    const fields = [...new Set((Array.isArray(src.fields) ? src.fields : []).slice(0, 20).map(cleanKey).filter(Boolean))];
    const dedupe = src.dedupe !== false;
    return { mode, setId, selector, path, fields, dedupe, ...(src.roleLabels === 'short' ? { roleLabels: 'short' } : {}) };
}

function normalizeMemberFilters(input = []) {
    if (!Array.isArray(input)) return [];
    return input.slice(0, 12).map(rule => {
        if (!rule || typeof rule !== 'object') return null;
        const field = cleanFieldPath(rule.field);
        if (!field) return null;
        const op = MEMBER_FILTER_OPS.includes(rule.op) ? rule.op : 'equals';
        const value = String(rule.value ?? '').slice(0, 160);
        return { field, op, value };
    }).filter(Boolean);
}

function resolveDisplayOwner(sets = [], binding = {}) {
    let set = sets.find(candidate => candidate.id === binding.setId);
    const selector = binding.selector || 'active';
    const id = selector.startsWith('entry:') ? selector.slice(6) : selector.startsWith('slot:') ? set?.slots?.[Number(selector.slice(5)) - 1] : set?.slotsCount > 0 ? set.slots?.[0] : set?.activeEntry;
    let entry = set?.roster?.find(candidate => candidate.id === id && candidate.enabled !== false);
    for (const fieldKey of binding.path || []) {
        const field = set?.fields?.find(candidate => candidate.key === fieldKey && candidate.type === 'ref');
        const nextId = entry?.values?.[fieldKey];
        set = sets.find(candidate => candidate.id === field?.targetSet);
        entry = set?.roster?.find(candidate => candidate.id === nextId && candidate.enabled !== false);
    }
    return { set, entry };
}

function liveSlotIds(set) {
    if (!set) return [];
    const raw = set.slotsCount > 0 ? (Array.isArray(set.slots) ? set.slots : []) : [set.activeEntry];
    return [...new Set(raw.filter(Boolean))];
}

function filterSetEntriesByScope(set, rawScope = 'all', binding = {}, sets = null) {
    if (!set) return [];
    const roster = Array.isArray(set.roster) ? set.roster : [];
    const scope = normalizeRowScope(rawScope, 'all');
    if (scope === 'disabled') {
        return roster.filter(entry => entry && entry.enabled === false);
    }
    if (scope === 'all-including-disabled') {
        return roster.filter(Boolean);
    }
    if (scope === 'active') {
        const list = Array.isArray(sets) && sets.length ? sets : [set];
        const owner = resolveDisplayOwner(list, { ...binding, setId: set.id }).entry;
        return owner ? [owner] : [];
    }
    if (scope === 'slots' || scope === 'group-slots' || scope === 'out-group-slots') {
        const byId = new Map(roster.map(entry => [entry.id, entry]));
        return liveSlotIds(set)
            .map(id => byId.get(id))
            .filter(entry => {
                if (!entry || entry.enabled === false) return false;
                if (scope === 'group-slots') return entry.inGroup !== false;
                if (scope === 'out-group-slots') return entry.inGroup === false;
                return true;
            });
    }
    if (scope === 'out-slots') {
        const slotSet = new Set(liveSlotIds(set));
        return roster.filter(entry => entry && entry.enabled !== false && !slotSet.has(entry.id));
    }
    if (scope === 'group') {
        return roster.filter(entry => entry && entry.enabled !== false && entry.inGroup !== false);
    }
    if (scope === 'out-group') {
        return roster.filter(entry => entry && entry.enabled !== false && entry.inGroup === false);
    }
    return roster.filter(entry => entry && entry.enabled !== false);
}

function resolveRelatedFieldValue(sets = [], set, entry, keyPath, context = {}) {
    if (!entry || !keyPath) return '';
    const pathStr = String(keyPath).trim();
    if (!pathStr) return '';
    if (pathStr === '$id') return entry.id || '';
    if (pathStr === '$label') return entry.label || '';
    if (pathStr === '$role') {
        const role = context.roleLabel ?? entry._roleLabel ?? entry.values?.$role ?? '';
        return String(role ?? '');
    }
    if (pathStr.startsWith('$parent.')) {
        const rest = pathStr.slice(8);
        const setList = Array.isArray(sets) ? sets : [];
        const parentSet = context.parentSet || (entry._parentSetId ? setList.find(s => s && s.id === entry._parentSetId) : null);
        const parentEntry = context.parentEntry || (parentSet && entry._parentEntryId ? parentSet.roster?.find(e => e && e.id === entry._parentEntryId) : null);
        if (parentEntry) return resolveRelatedFieldValue(setList, parentSet, parentEntry, rest, {});
        if (entry.values && Object.hasOwn(entry.values, pathStr)) return entry.values[pathStr] ?? '';
        return '';
    }

    const setList = Array.isArray(sets) ? sets : [];
    const parts = pathStr.split('.').slice(0, 5);
    let curSet = set || null;
    let curEntry = entry;

    for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (!curEntry) return '';
        if (part === '$label') return curEntry.label || '';
        if (part === '$id') return curEntry.id || '';
        const field = curSet?.fields?.find(f => f && f.key === part) || null;
        const rawVal = curEntry.values?.[part];

        if (i < parts.length - 1) {
            if (!field || field.type !== 'ref' || !rawVal) return '';
            curSet = setList.find(s => s && s.id === field.targetSet) || null;
            curEntry = curSet?.roster?.find(e => e && e.id === rawVal) || null;
            continue;
        }

        if (field && ['ref', 'ref_list', 'checklist'].includes(field.type)) {
            const target = setList.find(s => s && s.id === field.targetSet);
            const ids = field.type === 'ref'
                ? (rawVal ? [rawVal] : [])
                : field.type === 'ref_list'
                    ? (Array.isArray(rawVal) ? rawVal : [])
                    : Object.keys(rawVal || {}).filter(k => Number(rawVal[k]) > 0);
            const resolved = ids.map(eid => target?.roster?.find(e => e && e.id === eid)?.label || '').filter(Boolean).join(', ');
            if (resolved) return resolved;
        }
        if (rawVal !== undefined && rawVal !== null) return rawVal;
        if (curEntry[part] !== undefined && curEntry[part] !== null) return curEntry[part];
        if (part === 'name') return curEntry.label || '';
        return '';
    }
    return '';
}

function resolveShortRelatedFieldValue(sets = [], set, entry, keyPath, shortField = '') {
    if (!entry || !keyPath) return '';
    const full = resolveRelatedFieldValue(sets, set, entry, keyPath);
    if (shortField) {
        const alternate = resolveRelatedFieldValue(sets, set, entry, shortField);
        if (alternate !== '' && alternate != null) return alternate;
    }
    if (keyPath === '$role') return entry._shortRoleLabel || full;
    if (String(keyPath).startsWith('$parent.')) {
        const parentSet = sets.find(candidate => candidate.id === entry._parentSetId);
        const parent = parentSet?.roster?.find(candidate => candidate.id === entry._parentEntryId);
        return parent ? resolveShortRelatedFieldValue(sets, parentSet, parent, String(keyPath).slice(8)) : full;
    }
    if (keyPath === '$label') {
        const first = set?.fields?.[0]?.key;
        return (first && String(entry.values?.[first] ?? '') === String(entry.label || '') && entry.shortValues?.[first]) || full;
    }
    const parts = String(keyPath).split('.').slice(0, 5);
    let currentSet = set, currentEntry = entry;
    for (let i = 0; i < parts.length - 1; i++) {
        const field = currentSet?.fields?.find(candidate => candidate.key === parts[i] && candidate.type === 'ref');
        const id = currentEntry?.values?.[parts[i]];
        currentSet = sets.find(candidate => candidate.id === field?.targetSet);
        currentEntry = currentSet?.roster?.find(candidate => candidate.id === id);
        if (!currentEntry) return full;
    }
    const key = parts[parts.length - 1];
    if (key === '$label') return resolveShortRelatedFieldValue(sets, currentSet, currentEntry, '$label');
    const saved = currentEntry?.shortValues?.[key];
    if (saved !== '' && saved != null) return saved;
    const field = currentSet?.fields?.find(candidate => candidate.key === key);
    if (field && ['ref', 'ref_list'].includes(field.type)) {
        const target = sets.find(candidate => candidate && candidate.id === field.targetSet);
        const raw = currentEntry?.values?.[key];
        const ids = field.type === 'ref_list' ? (Array.isArray(raw) ? raw : []) : [raw];
        const labels = ids.map(id => target?.roster?.find(candidate => candidate.id === id))
            .filter(Boolean)
            .map(linked => resolveShortRelatedFieldValue(sets, target, linked, '$label'));
        return labels.join(', ') || full;
    }
    if (field && ['select', 'tags'].includes(field.type)) {
        const raw = currentEntry?.values?.[key];
        const values = Array.isArray(raw) ? raw : [raw];
        return values.filter(value => value != null && value !== '').map(value => {
            const option = (field.options || []).find(item => String(item.value).toLowerCase() === String(value).toLowerCase());
            return option?.shortLabel || option?.label || value;
        }).join(', ') || full;
    }
    return full;
}

function resolveRelatedFieldLabel(sets = [], set, entry, keyPath, short = false) {
    const parts = String(keyPath || '').split('.').slice(0, 5);
    if (parts[0] === '$role') return short ? (entry?._shortRoleLabel || entry?._roleLabel || '') : (entry?._roleLabel || '');
    if (parts[0] === '$parent') {
        set = sets.find(candidate => candidate && candidate.id === entry?._parentSetId);
        parts.shift();
    }
    if (parts.length === 1 && parts[0] === '$label') parts[0] = set?.fields?.[0]?.key || '';
    let field;
    for (let i = 0; i < parts.length; i++) {
        field = set?.fields?.find(candidate => candidate && candidate.key === parts[i]);
        if (!field) return '';
        if (i < parts.length - 1) set = sets.find(candidate => candidate && candidate.id === field.targetSet);
    }
    return short ? (field?.shortLabel || field?.label || '') : (field?.label || '');
}

function formatDisplaySetText(definition, role, sets, set, entry, key, full) {
    const format = definition?.textFormats?.[role];
    if (format === 'short') return String(resolveShortRelatedFieldValue(sets, set, entry, key) || full || '');
    if (format === 'field-label' || format === 'short-field-label') {
        return resolveRelatedFieldLabel(sets, set, entry, key, format === 'short-field-label');
    }
    return String(full ?? '');
}

function resolveRelatedFieldType(sets = [], set, keyPath, parentSet = null) {
    const pathStr = String(keyPath || '').trim();
    if (!pathStr) return 'text';
    if (pathStr === '$role' || pathStr === '$label' || pathStr === '$id') return 'text';
    if (pathStr.startsWith('$parent.')) {
        return resolveRelatedFieldType(sets, parentSet, pathStr.slice(8), null);
    }
    const setList = Array.isArray(sets) ? sets : [];
    const parts = pathStr.split('.').slice(0, 5);
    let curSet = set || null;
    for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (part === '$label' || part === '$id') return 'text';
        const field = curSet?.fields?.find(f => f && f.key === part) || null;
        if (!field) return 'text';
        if (i < parts.length - 1) {
            if (field.type !== 'ref') return 'text';
            curSet = setList.find(s => s && s.id === field.targetSet) || null;
            continue;
        }
        return field.type || 'text';
    }
    return 'text';
}

function matchesMemberFilters(sets = [], catalog, entry, filters = [], context = {}) {
    if (!Array.isArray(filters) || !filters.length) return true;
    for (const rule of filters) {
        if (!rule || !rule.field) continue;
        const raw = resolveRelatedFieldValue(sets, catalog, entry, rule.field, context);
        const actualStr = String(raw ?? '').trim();
        const actualLower = actualStr.toLowerCase();
        const targetStr = String(rule.value ?? '').trim();
        const targetLower = targetStr.toLowerCase();
        const op = rule.op || 'equals';
        if (op === 'not_empty') {
            if (!actualStr) return false;
        } else if (op === 'empty') {
            if (actualStr) return false;
        } else if (op === 'equals') {
            if (actualLower !== targetLower) return false;
        } else if (op === 'not_equals') {
            if (actualLower === targetLower) return false;
        } else if (op === 'contains') {
            if (!actualLower.includes(targetLower)) return false;
        } else if (op === 'not_contains') {
            if (actualLower.includes(targetLower)) return false;
        } else if (op === 'gt') {
            const a = Number(actualStr), b = Number(targetStr);
            if (!Number.isFinite(a) || !Number.isFinite(b) || !(a > b)) return false;
        } else if (op === 'lt') {
            const a = Number(actualStr), b = Number(targetStr);
            if (!Number.isFinite(a) || !Number.isFinite(b) || !(a < b)) return false;
        }
    }
    return true;
}

module.exports = {
    DISPLAY_ROW_SCOPES,
    DISPLAY_ROW_SCOPE_OPTIONS,
    MEMBER_FILTER_OPS,
    MEMBER_FILTER_OP_OPTIONS,
    normalizeRowScope,
    normalizeMemberSource,
    normalizeMemberFilters,
    resolveDisplayOwner,
    filterSetEntriesByScope,
    resolveRelatedFieldValue,
    resolveShortRelatedFieldValue,
    resolveRelatedFieldLabel,
    formatDisplaySetText,
    resolveRelatedFieldType,
    matchesMemberFilters
};
