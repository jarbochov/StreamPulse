const { isDeepStrictEqual } = require('node:util');

const MODES = ['manual', 'recent', 'name', 'locked'];

function reconcile(saved, current) {
    const valid = new Set(current);
    const result = [...new Set((Array.isArray(saved) ? saved : []).filter(id => valid.has(id)))];
    for (const id of current) if (!result.includes(id)) result.push(id);
    return result;
}

function byOrder(items, ids, key) {
    const rank = new Map(ids.map((id, index) => [id, index]));
    return items.sort((a, b) => rank.get(key(a)) - rank.get(key(b)));
}

function isSafeTimestamp(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER - 1000;
}

function ensure(set, previous = null, options = {}) {
    const source = set.ordering || previous?.ordering || {};
    const rosterIds = set.roster.map(entry => entry.id);
    const oldIds = Array.isArray(source.slotIds)
        ? source.slotIds.map(id => (typeof id === 'string' || typeof id === 'number' ? String(id).trim() : ''))
        : [];
    const slotIds = [];
    let serial = 1;
    for (let i = 0; i < set.slotsCount; i++) {
        let id = oldIds[i];
        if (!id || slotIds.includes(id)) {
            while (oldIds.includes(`slot_${serial}`) || slotIds.includes(`slot_${serial}`)) serial++;
            id = `slot_${serial++}`;
        }
        slotIds.push(id);
    }
    const edited = {};
    for (const [key, val] of Object.entries(source.edited || {})) {
        if (isSafeTimestamp(val)) edited[key] = val;
    }
    const before = new Map((previous?.roster || []).map(entry => [entry.id, entry]));
    const maxExisting = Object.values(edited).reduce((max, value) => Math.max(max, value), 0);
    const now = Math.min(Number.MAX_SAFE_INTEGER - 1000, Math.max(Date.now(), maxExisting + 1));
    for (const entry of set.roster) {
        if (!options.preserveEdited && previous && !isDeepStrictEqual(before.get(entry.id), entry)) edited[entry.id] = now;
        if (!isSafeTimestamp(edited[entry.id])) edited[entry.id] = 0;
    }
    for (const id of Object.keys(edited)) if (!rosterIds.includes(id)) delete edited[id];
    set.ordering = {
        mode: MODES.includes(source.mode) ? source.mode : 'manual',
        manualRoster: reconcile(source.manualRoster, rosterIds),
        slotIds,
        manualSlots: reconcile(source.manualSlots, slotIds),
        edited
    };
    return set.ordering;
}

function reorderSlots(set, indices) {
    for (const key of ['slots', 'slotNames', 'slotQueues']) {
        const values = set[key] || [];
        set[key] = indices.map(index => values[index] ?? (key === 'slotQueues' ? [] : ''));
    }
    const ids = set.ordering.slotIds;
    set.ordering.slotIds = indices.map(index => ids[index]);
}

function apply(set) {
    const order = ensure(set);
    if (order.mode === 'locked') return;
    if (order.mode === 'manual') {
        byOrder(set.roster, order.manualRoster, entry => entry.id);
        const ids = order.slotIds;
        reorderSlots(set, order.manualSlots.map(id => ids.indexOf(id)));
        return;
    }
    const compare = order.mode === 'name'
        ? (a, b) => String(a.label || a.id).localeCompare(String(b.label || b.id), undefined, { sensitivity: 'base', numeric: true })
        : (a, b) => (order.edited[b.id] || 0) - (order.edited[a.id] || 0);
    set.roster.sort(compare);
    const entries = new Map(set.roster.map(entry => [entry.id, entry]));
    const indices = order.slotIds.map((_, index) => index);
    indices.sort((a, b) => {
        const first = entries.get(set.slots?.[a]);
        const second = entries.get(set.slots?.[b]);
        if (!first || !second) return first ? -1 : second ? 1 : 0;
        return compare(first, second);
    });
    reorderSlots(set, indices);
}

function setMode(set, mode) {
    if (!MODES.includes(mode)) throw new Error('Unknown ordering mode');
    const order = ensure(set);
    order.mode = mode;
    apply(set);
}

function move(set, kind, from, to) {
    const order = ensure(set);
    if (order.mode !== 'manual') throw new Error('Choose Manual ordering before dragging');
    const ids = kind === 'roster' ? set.roster.map(entry => entry.id)
        : kind === 'slots' ? [...order.slotIds] : null;
    if (!ids) throw new Error('Unknown ordering type');
    const fromIndex = ids.indexOf(String(from));
    const toIndex = ids.indexOf(String(to));
    if (fromIndex < 0 || toIndex < 0) throw new Error('Item no longer exists; refresh and retry');
    ids.splice(toIndex, 0, ids.splice(fromIndex, 1)[0]);
    if (kind === 'roster') order.manualRoster = ids;
    else order.manualSlots = ids;
    apply(set);
}

module.exports = { MODES, ensure, apply, setMode, move, reconcile };
