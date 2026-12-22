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

function normalizeRowScope(raw, fallback = 'all', extraAllowed = []) {
    const clean = String(raw || '').trim().toLowerCase();
    if (!clean) return fallback;
    const mapped = ROW_SCOPE_ALIASES[clean] || clean;
    if (DISPLAY_ROW_SCOPES.includes(mapped) || extraAllowed.includes(mapped)) return mapped;
    return fallback;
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

module.exports = {
    DISPLAY_ROW_SCOPES,
    DISPLAY_ROW_SCOPE_OPTIONS,
    normalizeRowScope,
    resolveDisplayOwner,
    filterSetEntriesByScope
};
