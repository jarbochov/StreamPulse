'use strict';

/**
 * Pure Variable Set -> Versus Matchup resolver and normalization helpers.
 *
 * Supports both:
 *  - Linked role fields on a parent set (e.g. Lineup Slot 1 -> player_1..player_4 -> People)
 *  - Direct slots, In-Group entries, or All enabled entries from a single set
 */

const VALID_MODES = new Set(['linked', 'slots', 'group', 'all']);

const DEFAULT_VARIABLE_SOURCE = Object.freeze({
    enabled: false,
    setId: '',
    mode: 'linked',
    selector: 'slot:1',
    roleFields: [],
    nameField: '$label',
    tagField: '',
    colorField: '',
    titleField: '',
    phaseField: '',
    detailsField: '',
    estimateField: '',
    autoCount: true,
    resetOnLineupChange: false
});

function cleanKey(value) {
    return String(value || '').trim().slice(0, 80);
}

function normalizeSelector(raw) {
    const str = String(raw || '').trim();
    if (!str || str === 'active') return 'active';
    if (/^slot:[1-9]\d?$/.test(str)) return str;
    if (str.startsWith('entry:') && str.length > 6) return str.slice(0, 96);
    return 'slot:1';
}

function normalizeVariableSource(input = {}, previous = null) {
    const base = previous && typeof previous === 'object' ? { ...DEFAULT_VARIABLE_SOURCE, ...previous } : { ...DEFAULT_VARIABLE_SOURCE };
    const src = input && typeof input === 'object' ? input : {};
    const modeRaw = src.mode !== undefined ? String(src.mode || '').trim().toLowerCase() : base.mode;
    const mode = VALID_MODES.has(modeRaw) ? modeRaw : 'linked';
    const rawRoles = src.roleFields !== undefined ? src.roleFields : base.roleFields;
    const roleFields = Array.isArray(rawRoles)
        ? [...new Set(rawRoles.map(cleanKey).filter(Boolean))].slice(0, 16)
        : [];
    const nameField = src.nameField !== undefined ? (cleanKey(src.nameField) || '$label') : (cleanKey(base.nameField) || '$label');
    return {
        enabled: src.enabled !== undefined ? Boolean(src.enabled) : Boolean(base.enabled),
        setId: src.setId !== undefined ? cleanKey(src.setId) : cleanKey(base.setId),
        mode,
        selector: src.selector !== undefined ? normalizeSelector(src.selector) : normalizeSelector(base.selector),
        roleFields,
        nameField,
        tagField: src.tagField !== undefined ? cleanKey(src.tagField) : cleanKey(base.tagField),
        colorField: src.colorField !== undefined ? cleanKey(src.colorField) : cleanKey(base.colorField),
        titleField: src.titleField !== undefined ? cleanKey(src.titleField) : cleanKey(base.titleField),
        phaseField: src.phaseField !== undefined ? cleanKey(src.phaseField) : cleanKey(base.phaseField),
        detailsField: src.detailsField !== undefined ? cleanKey(src.detailsField) : cleanKey(base.detailsField),
        estimateField: src.estimateField !== undefined ? cleanKey(src.estimateField) : cleanKey(base.estimateField),
        autoCount: src.autoCount !== undefined ? Boolean(src.autoCount) : Boolean(base.autoCount),
        resetOnLineupChange: src.resetOnLineupChange !== undefined ? Boolean(src.resetOnLineupChange) : Boolean(base.resetOnLineupChange)
    };
}

function normalizeHexColor(raw) {
    const str = String(raw || '').trim();
    if (!str) return '';
    const shortMatch = str.match(/^#([0-9a-f]{3})$/i);
    if (shortMatch) {
        const [r, g, b] = shortMatch[1].split('');
        return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
    }
    const longMatch = str.match(/^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i);
    if (longMatch) return `#${longMatch[1]}`.toLowerCase();
    return '';
}

function parseRefList(raw) {
    if (Array.isArray(raw)) return raw.map(v => String(v || '').trim()).filter(Boolean);
    if (typeof raw === 'string' && raw.trim()) {
        try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) return parsed.map(v => String(v || '').trim()).filter(Boolean);
        } catch {
            return raw.split(',').map(v => v.trim()).filter(Boolean);
        }
    }
    return [];
}

function formatEntryFieldValue(setObj, entry, fieldKey, setsById) {
    if (!entry) return '';
    if (!fieldKey || fieldKey === '$label') return String(entry.label || entry.id || '').trim();
    if (fieldKey === '$id') return String(entry.id || '').trim();
    const field = (setObj?.fields || []).find(f => f.key === fieldKey);
    const raw = entry.values?.[fieldKey];
    if (raw === undefined || raw === null) return '';
    if (!field) return String(raw).trim();
    if (field.type === 'ref') {
        const target = setsById.get(field.targetSet);
        const found = target?.roster?.find(e => e.id === String(raw).trim() && e.enabled !== false);
        return found ? String(found.label || found.id || '').trim() : '';
    }
    if (field.type === 'ref_list') {
        const target = setsById.get(field.targetSet);
        const ids = parseRefList(raw);
        if (!target) return '';
        return ids
            .map(id => target.roster?.find(e => e.id === id && e.enabled !== false))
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
        const list = Array.isArray(raw) ? raw : parseRefList(raw);
        return list
            .map(v => {
                const opt = (field.options || []).find(o => o.value === v || o.label === v);
                return String(opt?.label || v).trim();
            })
            .filter(Boolean)
            .join(', ');
    }
    if (field.type === 'toggle') {
        return raw === true || String(raw).toLowerCase() === 'true' ? 'true' : 'false';
    }
    return String(raw).trim();
}

function resolveSelectedEntry(setObj, selector) {
    if (!setObj || !Array.isArray(setObj.roster)) return null;
    const enabled = setObj.roster.filter(e => e && e.enabled !== false);
    const findEnabled = id => (id ? enabled.find(e => e.id === id) || null : null);
    const sel = normalizeSelector(selector);
    if (sel.startsWith('entry:')) {
        return findEnabled(sel.slice(6));
    }
    if (sel.startsWith('slot:')) {
        const idx = parseInt(sel.slice(5), 10) - 1;
        if (idx >= 0 && Array.isArray(setObj.slots) && idx < setObj.slots.length) {
            return findEnabled(setObj.slots[idx]);
        }
        if (idx === 0 && setObj.activeEntry) return findEnabled(setObj.activeEntry);
        return null;
    }
    // 'active': check rotation entry, then slots[0], then activeEntry, then first enabled
    if (setObj.rotation?.enabled && setObj.rotation.entryId) {
        const rot = findEnabled(setObj.rotation.entryId);
        if (rot) return rot;
    }
    if (Array.isArray(setObj.slots) && setObj.slots[0]) {
        const s0 = findEnabled(setObj.slots[0]);
        if (s0) return s0;
    }
    if (setObj.activeEntry) {
        const act = findEnabled(setObj.activeEntry);
        if (act) return act;
    }
    return enabled[0] || null;
}

function resolveMatchupFromVariableSets(setsInput, rawSource) {
    const source = normalizeVariableSource(rawSource);
    const sets = Array.isArray(setsInput) ? setsInput : Object.values(setsInput || {});
    const setsById = new Map(sets.filter(s => s && s.id).map(s => [s.id, s]));

    if (!source.setId) {
        return {
            ok: false,
            reason: 'No Variable Set selected.',
            source,
            set: null,
            targetSet: null,
            sourceEntry: null,
            competitors: [],
            title: '',
            phase: '',
            details: '',
            estimate: '',
            snapshotSignature: '',
            lineupSignature: ''
        };
    }

    const sourceSet = setsById.get(source.setId);
    if (!sourceSet) {
        return {
            ok: false,
            reason: `Variable Set "${source.setId}" not found.`,
            source,
            set: null,
            targetSet: null,
            sourceEntry: null,
            competitors: [],
            title: '',
            phase: '',
            details: '',
            estimate: '',
            snapshotSignature: '',
            lineupSignature: ''
        };
    }

    let targetSet = sourceSet;
    let sourceEntry = null;
    let resolvedEntries = [];
    let reason = '';

    if (source.mode === 'linked') {
        const linkableFields = (sourceSet.fields || []).filter(f => (f.type === 'ref' || f.type === 'ref_list') && f.targetSet);
        const chosenFields = source.roleFields.length
            ? source.roleFields.map(k => linkableFields.find(f => f.key === k)).filter(Boolean)
            : linkableFields;
        if (!chosenFields.length) {
            return {
                ok: false,
                reason: `Set "${sourceSet.name || sourceSet.id}" has no Linked Entry fields selected.`,
                source,
                set: sourceSet,
                targetSet: null,
                sourceEntry: null,
                competitors: [],
                title: '',
                phase: '',
                details: '',
                estimate: '',
                snapshotSignature: '',
                lineupSignature: ''
            };
        }
        targetSet = setsById.get(chosenFields[0].targetSet) || null;
        if (!targetSet) {
            return {
                ok: false,
                reason: `Linked target set "${chosenFields[0].targetSet}" not found.`,
                source,
                set: sourceSet,
                targetSet: null,
                sourceEntry: null,
                competitors: [],
                title: '',
                phase: '',
                details: '',
                estimate: '',
                snapshotSignature: '',
                lineupSignature: ''
            };
        }
        sourceEntry = resolveSelectedEntry(sourceSet, source.selector);
        if (!sourceEntry) {
            reason = `No active entry assigned in "${sourceSet.name || sourceSet.id}" for ${source.selector}.`;
        } else {
            const seen = new Set();
            for (const field of chosenFields) {
                const fieldTarget = setsById.get(field.targetSet);
                if (!fieldTarget) continue;
                const rawVal = sourceEntry.values?.[field.key];
                const ids = field.type === 'ref_list'
                    ? parseRefList(rawVal)
                    : (rawVal ? [String(rawVal).trim()] : []);
                for (const id of ids) {
                    if (!id || seen.has(id)) continue;
                    const match = (fieldTarget.roster || []).find(e => e && e.id === id && e.enabled !== false);
                    if (match) {
                        seen.add(id);
                        resolvedEntries.push({ entry: match, catalog: fieldTarget, roleKey: field.key });
                        if (resolvedEntries.length >= 4) break;
                    }
                }
                if (resolvedEntries.length >= 4) break;
            }
            if (!resolvedEntries.length) {
                reason = `No enabled players assigned in "${sourceEntry.label || sourceEntry.id}".`;
            }
        }
    } else if (source.mode === 'slots') {
        const enabledById = new Map((sourceSet.roster || []).filter(e => e && e.enabled !== false).map(e => [e.id, e]));
        const slotIds = Array.isArray(sourceSet.slots) && sourceSet.slots.length
            ? sourceSet.slots
            : (sourceSet.activeEntry ? [sourceSet.activeEntry] : []);
        const seen = new Set();
        for (const id of slotIds) {
            if (!id || seen.has(id)) continue;
            const match = enabledById.get(id);
            if (match) {
                seen.add(id);
                resolvedEntries.push({ entry: match, catalog: sourceSet, roleKey: '' });
                if (resolvedEntries.length >= 4) break;
            }
        }
        if (!resolvedEntries.length) {
            reason = `No live slots assigned in "${sourceSet.name || sourceSet.id}".`;
        }
    } else if (source.mode === 'group') {
        for (const entry of (sourceSet.roster || [])) {
            if (!entry || entry.enabled === false || !entry.inGroup) continue;
            resolvedEntries.push({ entry, catalog: sourceSet, roleKey: '' });
            if (resolvedEntries.length >= 4) break;
        }
        if (!resolvedEntries.length) {
            reason = `No enabled In-Group entries in "${sourceSet.name || sourceSet.id}".`;
        }
    } else {
        for (const entry of (sourceSet.roster || [])) {
            if (!entry || entry.enabled === false) continue;
            resolvedEntries.push({ entry, catalog: sourceSet, roleKey: '' });
            if (resolvedEntries.length >= 4) break;
        }
        if (!resolvedEntries.length) {
            reason = `No enabled entries in "${sourceSet.name || sourceSet.id}".`;
        }
    }

    const competitors = resolvedEntries.map(({ entry, catalog }) => {
        const name = formatEntryFieldValue(catalog, entry, source.nameField, setsById) || String(entry.label || entry.id || '').trim();
        const tag = source.tagField ? formatEntryFieldValue(catalog, entry, source.tagField, setsById) : '';
        const colorRaw = source.colorField ? formatEntryFieldValue(catalog, entry, source.colorField, setsById) : '';
        const color = normalizeHexColor(colorRaw);
        return {
            entryId: entry.id,
            setId: catalog.id,
            name,
            tag,
            color
        };
    });

    const metaEntry = source.mode === 'linked' ? sourceEntry : (resolvedEntries[0]?.entry || null);
    const metaSet = source.mode === 'linked' ? sourceSet : (resolvedEntries[0]?.catalog || sourceSet);
    const title = source.titleField && metaEntry ? formatEntryFieldValue(metaSet, metaEntry, source.titleField, setsById) : '';
    const phase = source.phaseField && metaEntry ? formatEntryFieldValue(metaSet, metaEntry, source.phaseField, setsById) : '';
    const details = source.detailsField && metaEntry ? formatEntryFieldValue(metaSet, metaEntry, source.detailsField, setsById) : '';
    const estimate = source.estimateField && metaEntry ? formatEntryFieldValue(metaSet, metaEntry, source.estimateField, setsById) : '';

    const hasAnyData = competitors.length > 0 || Boolean(title || phase || details || estimate);
    const lineupSignature = competitors.map(c => c.entryId).join('|');
    const snapshotSignature = JSON.stringify({
        setId: source.setId,
        mode: source.mode,
        selector: source.selector,
        autoCount: source.autoCount,
        competitors,
        title,
        phase,
        details,
        estimate
    });

    return {
        ok: hasAnyData,
        reason: hasAnyData ? '' : (reason || 'No matching entries found.'),
        source,
        set: sourceSet,
        targetSet,
        sourceEntry,
        competitors,
        title,
        phase,
        details,
        estimate,
        snapshotSignature,
        lineupSignature
    };
}

module.exports = {
    DEFAULT_VARIABLE_SOURCE,
    VALID_MODES,
    normalizeVariableSource,
    normalizeHexColor,
    formatEntryFieldValue,
    resolveSelectedEntry,
    resolveMatchupFromVariableSets
};
