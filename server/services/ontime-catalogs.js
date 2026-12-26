'use strict';

/**
 * Unified Variable Set Catalog Linkers for Ontime Integration.
 *
 * Allows binding ANY Ontime field or field group (People, Systems, Games, or
 * custom fields) to ANY StreamPulse Variable Set with:
 *  - Auto-matching by ID, slug, label, or any text field value
 *  - Global persistent aliases per catalog linker (backward-compatible with personAliases)
 *  - Automatic logo/image/icon & brand color field detection on the target Variable Set
 *  - Unified audit reports (Matched / Linked Alias / Needs Match) + 1-click entry creation
 *  - Event enrichment (resolved players/hosts/commentators, systemMeta, systemTechMeta,
 *    gameMeta with curated cover art, and custom catalog lookups)
 */

const {
    DEFAULT_FIELD_MAP,
    normalizeFieldMap,
    getFieldListForRole,
    getCustomValue,
    parseFieldList,
    splitMultiValues
} = require('./ontime-schedule');

const VALID_KINDS = ['people', 'systems', 'games', 'tags', 'custom'];

function cleanStr(val, max = 200) {
    return String(val ?? '').trim().slice(0, max);
}

function slugifyId(raw, max = 40) {
    return String(raw || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, max);
}

function defaultFieldsForKind(kind, fieldMap = DEFAULT_FIELD_MAP) {
    const fm = normalizeFieldMap(fieldMap);
    if (kind === 'people') {
        return [
            ...getFieldListForRole(fm, 'player'),
            ...getFieldListForRole(fm, 'commentator'),
            ...getFieldListForRole(fm, 'host')
        ];
    }
    if (kind === 'systems') {
        return [fm.system, fm.systemTech].filter(Boolean);
    }
    if (kind === 'games') {
        return [fm.title || 'title'];
    }
    if (kind === 'tags') {
        return [fm.tags || 'Tags'];
    }
    return [];
}

function defaultNameForKind(kind) {
    if (kind === 'people') return 'People';
    if (kind === 'systems') return 'Systems';
    if (kind === 'games') return 'Games';
    if (kind === 'tags') return 'Tags';
    return 'Custom Catalog';
}

function normalizeCatalogLink(raw = {}, idx = 0, fieldMap = DEFAULT_FIELD_MAP) {
    if (!raw || typeof raw !== 'object') return null;
    const kind = VALID_KINDS.includes(raw.kind) ? raw.kind : 'custom';
    const id = slugifyId(raw.id || (kind !== 'custom' ? kind : `cat_${idx + 1}`), 48) || `cat_${idx + 1}`;
    const name = cleanStr(raw.name, 60) || defaultNameForKind(kind);
    const setId = cleanStr(raw.setId, 80);
    // Respect explicit empty ontimeFields (StreamPulse-owned per-run assignment with no Ontime field!)
    const hasExplicitFields = raw.ontimeFields !== undefined;
    const ontimeFields = hasExplicitFields ? parseFieldList(raw.ontimeFields) : defaultFieldsForKind(kind, fieldMap);
    const multiValue = raw.multiValue !== undefined ? Boolean(raw.multiValue) : kind === 'tags';
    return {
        id,
        name,
        kind,
        setId,
        ontimeFields,
        multiValue,
        syncInGroup: Boolean(raw.syncInGroup),
        syncSlots: Boolean(raw.syncSlots),
        iconField: cleanStr(raw.iconField, 60),
        colorField: cleanStr(raw.colorField, 60),
        enabled: raw.enabled !== false
    };
}

function normalizeCatalogAliases(rawAliases = {}, legacyPersonAliases = {}) {
    const out = {};
    if (rawAliases && typeof rawAliases === 'object') {
        for (const [linkId, bucket] of Object.entries(rawAliases)) {
            const cleanLinkId = slugifyId(linkId, 48);
            if (!cleanLinkId || !bucket || typeof bucket !== 'object') continue;
            const normBucket = {};
            for (const [k, v] of Object.entries(bucket)) {
                const rawName = cleanStr(typeof v === 'string' ? k : (v?.rawName || k), 160);
                const entryId = cleanStr(typeof v === 'string' ? v : v?.entryId, 120);
                if (!rawName || !entryId) continue;
                normBucket[rawName.toLowerCase()] = {
                    rawName,
                    entryId,
                    updatedAt: Number(v?.updatedAt) || Date.now()
                };
            }
            if (Object.keys(normBucket).length) out[cleanLinkId] = normBucket;
        }
    }
    // Merge legacy personAliases into the 'people' bucket if present
    if (legacyPersonAliases && typeof legacyPersonAliases === 'object') {
        const peopleBucket = { ...(out.people || {}) };
        for (const [k, v] of Object.entries(legacyPersonAliases)) {
            const rawName = cleanStr(typeof v === 'string' ? k : (v?.rawName || k), 160);
            const entryId = cleanStr(typeof v === 'string' ? v : v?.entryId, 120);
            if (!rawName || !entryId) continue;
            const lower = rawName.toLowerCase();
            if (!peopleBucket[lower]) {
                peopleBucket[lower] = {
                    rawName,
                    entryId,
                    updatedAt: Number(v?.updatedAt) || Date.now()
                };
            }
        }
        if (Object.keys(peopleBucket).length) out.people = peopleBucket;
    }
    return out;
}

function matchEntryInSet(setObj, rawValue) {
    if (!setObj || !Array.isArray(setObj.roster)) return null;
    const str = cleanStr(rawValue, 160);
    if (!str) return null;
    const lower = str.toLowerCase();
    const unhashed = lower.replace(/^#+/, '').trim();
    const slug = slugifyId(unhashed || lower, 60);
    const enabled = setObj.roster.filter(e => e && e.enabled !== false);
    // 1. Exact ID or slug (handling optional leading # for tags like #speedrun -> speedrun)
    let hit = enabled.find(e => e.id === str || e.id.toLowerCase() === lower || (unhashed && e.id.toLowerCase() === unhashed) || (slug && e.id === slug));
    if (hit) return hit;
    // 2. Exact label (case-insensitive, with or without leading #)
    hit = enabled.find(e => {
        const lbl = String(e.label || '').trim().toLowerCase();
        return lbl === lower || (unhashed && lbl.replace(/^#+/, '').trim() === unhashed);
    });
    if (hit) return hit;
    // 3. Any text field exact match (e.g. Display Name / Short Code / Alias / Hashtag)
    hit = enabled.find(e => Object.values(e.values || {}).some(v => {
        if (typeof v !== 'string') return false;
        const val = v.trim().toLowerCase();
        return val === lower || (unhashed && val.replace(/^#+/, '').trim() === unhashed);
    }));
    return hit || null;
}

function resolveCatalogFieldMeta(setObj, link = {}) {
    if (!setObj || !Array.isArray(setObj.fields)) {
        return { iconField: '', iconFieldType: '', colorField: '' };
    }
    const fields = setObj.fields;
    let iconFieldObj = link.iconField
        ? fields.find(f => f.key === link.iconField)
        : null;
    if (!iconFieldObj) {
        const mediaFields = fields.filter(f => f.type === 'image' || f.type === 'icon');
        iconFieldObj = mediaFields.find(f => /(logo|icon|cover|art|box|avatar|image|badge|emblem)/i.test(f.key))
            || mediaFields[0]
            || null;
    }
    let colorFieldObj = link.colorField
        ? fields.find(f => f.key === link.colorField)
        : null;
    if (!colorFieldObj) {
        colorFieldObj = fields.find(f => f.type === 'color') || null;
    }
    return {
        iconField: iconFieldObj?.key || '',
        iconFieldType: iconFieldObj?.type || '',
        colorField: colorFieldObj?.key || ''
    };
}

function extractEntryMeta(entry, setObj, link = {}) {
    if (!entry) return null;
    const { iconField, iconFieldType, colorField } = resolveCatalogFieldMeta(setObj, link);
    const values = entry.values && typeof entry.values === 'object' ? entry.values : {};
    const icon = iconField ? cleanStr(values[iconField], 500) : '';
    const color = colorField ? cleanStr(values[colorField], 40) : '';
    return {
        entryId: entry.id,
        label: entry.label || entry.id,
        icon,
        iconType: icon ? (iconFieldType === 'icon' ? 'icon' : 'image') : '',
        color
    };
}

function matchCatalogValue(rawValue, link, targetSet, catalogAliases = {}, legacyPersonAliases = {}) {
    const clean = cleanStr(rawValue, 160);
    if (!clean || !targetSet) return { entry: null, via: '' };
    const lower = clean.toLowerCase();
    const linkBucket = link?.id ? catalogAliases[link.id] : null;
    const alias = linkBucket?.[lower] || (link?.kind === 'people' ? legacyPersonAliases[lower] : null);
    if (alias?.entryId) {
        const byAlias = (targetSet.roster || []).find(e => e && e.enabled !== false && e.id === alias.entryId);
        if (byAlias) return { entry: byAlias, via: 'alias' };
    }
    const direct = matchEntryInSet(targetSet, clean);
    if (direct) return { entry: direct, via: 'match' };
    return { entry: null, via: '' };
}

function matchValueAcrossSetAliases(rawValue, targetSet, catalogLinks = [], catalogAliases = {}, legacyPersonAliases = {}) {
    const clean = cleanStr(rawValue, 160);
    if (!clean || !targetSet) return { entry: null, via: '' };
    const lower = clean.toLowerCase();
    for (const link of catalogLinks) {
        if (!link || !link.enabled || link.setId !== targetSet.id) continue;
        const alias = catalogAliases[link.id]?.[lower];
        if (alias?.entryId) {
            const byAlias = (targetSet.roster || []).find(e => e && e.enabled !== false && e.id === alias.entryId);
            if (byAlias) return { entry: byAlias, via: 'alias' };
        }
    }
    const legacy = legacyPersonAliases[lower];
    if (legacy?.entryId) {
        const byAlias = (targetSet.roster || []).find(e => e && e.enabled !== false && e.id === legacy.entryId);
        if (byAlias) return { entry: byAlias, via: 'alias' };
    }
    const direct = matchEntryInSet(targetSet, clean);
    if (direct) return { entry: direct, via: 'match' };
    return { entry: null, via: '' };
}

function resolveMultiValuesInSet(rawValue, targetSet, catalogLinks = [], catalogAliases = {}, legacyPersonAliases = {}) {
    const tokens = splitMultiValues(rawValue);
    const matchedIds = [];
    const matchedLabels = [];
    const unmatched = [];
    const seenIds = new Set();
    for (const token of tokens) {
        const { entry } = matchValueAcrossSetAliases(token, targetSet, catalogLinks, catalogAliases, legacyPersonAliases);
        if (entry) {
            if (!seenIds.has(entry.id)) {
                seenIds.add(entry.id);
                matchedIds.push(entry.id);
                matchedLabels.push(entry.label || entry.id);
            }
        } else {
            unmatched.push(token);
        }
    }
    return { tokens, matchedIds, matchedLabels, unmatched };
}

function detectDefaultSetForKind(kind, sets) {
    const patterns = {
        people: /^(people|volunteers|runners|casters|hosts|talent|players)$/i,
        systems: /^(systems|consoles|platforms|hardware)$/i,
        games: /^(games|titles|runs|library)$/i,
        tags: /^(tags|hashtags|categories|badges|labels)$/i
    };
    const re = patterns[kind];
    if (!re) return null;
    return sets.find(s => re.test(String(s.id || '')) || re.test(String(s.name || '').trim())) || null;
}

function resolveEffectiveCatalogLinks(persisted, sets, setsById, resolveLegacyPeopleSet) {
    const fm = normalizeFieldMap(persisted.config?.fieldMap);
    const savedLinks = Array.isArray(persisted.catalogLinks) ? persisted.catalogLinks : [];
    const result = savedLinks.map(l => ({ ...l, ontimeFields: [...(l.ontimeFields || [])] }));

    // Ensure a 'people' linker is always present (synthesized seamlessly from legacy peopleSetId / auto-detect)
    let peopleLink = result.find(l => l.kind === 'people');
    if (!peopleLink) {
        const legacySet = resolveLegacyPeopleSet(sets, setsById);
        peopleLink = normalizeCatalogLink({
            id: 'people',
            name: 'People',
            kind: 'people',
            setId: persisted.config?.peopleSetId || legacySet?.id || '',
            ontimeFields: defaultFieldsForKind('people', fm),
            enabled: true
        }, 0, fm);
        peopleLink._virtual = true;
        result.unshift(peopleLink);
    } else if (!peopleLink.setId) {
        const legacySet = resolveLegacyPeopleSet(sets, setsById);
        if (legacySet) peopleLink.setId = legacySet.id;
    }
    return result;
}

function extractFieldValuesFromEvent(event, fieldName, fm, { multiValue = false } = {}) {
    const cleanField = cleanStr(fieldName, 80);
    if (!cleanField || !event) return [];
    const lower = cleanField.toLowerCase();
    const wrap = v => (v ? (multiValue ? splitMultiValues(v) : [v]) : []);
    if (lower === 'title' || lower === fm.title.toLowerCase()) {
        return wrap(event.rawTitle || event.title || getCustomValue(event, cleanField));
    }
    if (lower === 'system' || lower === fm.system.toLowerCase()) {
        return wrap(event.rawSystem || event.system || getCustomValue(event, cleanField));
    }
    if (lower === 'systemtech' || lower === 'system_tech' || lower === fm.systemTech.toLowerCase()) {
        return wrap(event.rawSystemTech || event.systemTech || getCustomValue(event, cleanField));
    }
    if (lower === 'year' || lower === fm.year.toLowerCase()) {
        return wrap(event.year || getCustomValue(event, cleanField));
    }
    if (lower === 'category' || lower === 'subtitle' || lower === fm.category.toLowerCase()) {
        return wrap(event.category || event.subtitle || getCustomValue(event, cleanField));
    }
    if (lower === 'tags' || lower === (fm.tags || 'tags').toLowerCase()) {
        const raw = getCustomValue(event, cleanField);
        if (raw) return wrap(raw);
        if (Array.isArray(event.rawTags) && event.rawTags.length) return event.rawTags;
        if (Array.isArray(event.tags) && event.tags.length) return event.tags;
        return [];
    }
    return wrap(getCustomValue(event, cleanField));
}

function buildCatalogAuditForLink(events, link, targetSet, catalogAliases, legacyPersonAliases, fieldMap, extraRoleFields = []) {
    const fm = normalizeFieldMap(fieldMap);
    const byLower = new Map();
    const fieldList = [...new Set([...(link.ontimeFields || []), ...extraRoleFields])].filter(Boolean);

    for (const ev of (events || [])) {
        if (!ev || ev.isBreak) continue;
        const seenInCue = new Set();
        const collectVal = raw => {
            const val = cleanStr(raw, 160);
            if (!val) return;
            const key = val.toLowerCase();
            if (!byLower.has(key)) {
                byLower.set(key, { rawValue: val, cueCount: 0, sampleCues: [] });
            }
            if (!seenInCue.has(key)) {
                seenInCue.add(key);
                const rec = byLower.get(key);
                rec.cueCount += 1;
                if (ev.title && rec.sampleCues.length < 3) rec.sampleCues.push(ev.title);
            }
        };

        for (const fieldName of fieldList) {
            for (const v of extractFieldValuesFromEvent(ev, fieldName, fm, { multiValue: Boolean(link.multiValue) })) collectVal(v);
        }
        if (link.kind === 'people') {
            for (const name of (ev.rawPlayers || ev.players || [])) collectVal(name);
            for (const name of (ev.rawCommentators || ev.commentators || [])) collectVal(name);
            for (const name of (ev.rawHosts || ev.hosts || [])) collectVal(name);
        }
    }

    const fieldMeta = resolveCatalogFieldMeta(targetSet, link);
    const items = [];
    for (const rec of byLower.values()) {
        const { entry, via } = matchCatalogValue(rec.rawValue, link, targetSet, catalogAliases, legacyPersonAliases);
        const meta = entry ? extractEntryMeta(entry, targetSet, link) : null;
        const status = !targetSet ? 'unlinked' : (entry ? (via === 'alias' ? 'aliased' : 'matched') : 'unmatched');
        items.push({
            rawValue: rec.rawValue,
            rawName: rec.rawValue, // backward-compatible alias for peopleAudit consumers
            cueCount: rec.cueCount,
            sampleCues: rec.sampleCues,
            status,
            matchedEntryId: meta?.entryId || '',
            matchedLabel: meta?.label || '',
            matchedIcon: meta?.icon || '',
            matchedIconType: meta?.iconType || '',
            matchedColor: meta?.color || '',
            matchedVia: via
        });
    }

    const rank = s => (s === 'unmatched' ? 0 : s === 'aliased' ? 1 : 2);
    items.sort((a, b) => rank(a.status) - rank(b.status) || b.cueCount - a.cueCount || a.rawValue.localeCompare(b.rawValue));

    return {
        id: link.id,
        name: link.name,
        kind: link.kind,
        setId: targetSet?.id || link.setId || '',
        setName: targetSet ? (targetSet.name || targetSet.id) : '',
        ontimeFields: link.ontimeFields || [],
        multiValue: Boolean(link.multiValue),
        iconField: fieldMeta.iconField,
        iconFieldType: fieldMeta.iconFieldType,
        colorField: fieldMeta.colorField,
        enabled: link.enabled !== false,
        totalValues: items.length,
        matchedCount: items.filter(i => i.status === 'matched').length,
        aliasedCount: items.filter(i => i.status === 'aliased').length,
        unmatchedCount: items.filter(i => i.status === 'unmatched').length,
        items
    };
}

function enrichEventWithCatalogs(event, {
    setsById,
    effectiveLinks = [],
    cueOverrides = {},
    catalogAliases = {},
    legacyPersonAliases = {},
    fieldMap = DEFAULT_FIELD_MAP
}) {
    if (!event) return null;
    const fm = normalizeFieldMap(fieldMap);
    const override = cueOverrides[event.id];
    const ovRoles = override?.roles || {};
    const ovCatalogs = override?.catalogs || {};

    const peopleLink = effectiveLinks.find(l => l.kind === 'people' && l.enabled !== false) || null;
    const peopleSet = peopleLink?.setId ? (setsById.get(peopleLink.setId) || null) : null;

    const findEntryById = id => {
        if (!id) return null;
        if (peopleSet) {
            const hit = (peopleSet.roster || []).find(e => e && e.id === id);
            if (hit) return hit;
        }
        for (const set of setsById.values()) {
            const hit = (set.roster || []).find(e => e && e.id === id);
            if (hit) return hit;
        }
        return null;
    };

    const resolveSlotList = (roleKind, maxCount, rawArr) => {
        const outNames = [];
        const meta = {};
        const configuredFields = getFieldListForRole(fm, roleKind);
        for (let i = 1; i <= maxCount; i++) {
            const roleKey = `${roleKind}_${i}`;
            const customKey = configuredFields[i - 1] || `${roleKind[0].toUpperCase()}${roleKind.slice(1)}_${i}`;
            const rawName = getCustomValue(event, customKey) || (rawArr[i - 1] || '');
            const hasOv = Object.prototype.hasOwnProperty.call(ovRoles, roleKey);
            if (hasOv) {
                const ovVal = ovRoles[roleKey];
                if (!ovVal) {
                    meta[roleKey] = { raw: rawName, entryId: '', label: '', status: 'cleared' };
                    continue;
                }
                const entry = findEntryById(ovVal);
                const label = entry ? (entry.label || entry.id) : ovVal;
                outNames.push(label);
                meta[roleKey] = { raw: rawName, entryId: entry?.id || ovVal, label, status: 'overridden' };
                continue;
            }
            if (!rawName) continue;
            const { entry, via } = matchCatalogValue(rawName, peopleLink, peopleSet, catalogAliases, legacyPersonAliases);
            if (entry) {
                const label = entry.label || entry.id;
                outNames.push(label);
                meta[roleKey] = { raw: rawName, entryId: entry.id, label, status: via === 'alias' ? 'aliased' : 'matched' };
            } else {
                outNames.push(rawName);
                meta[roleKey] = { raw: rawName, entryId: '', label: rawName, status: peopleSet ? 'unmatched' : 'raw' };
            }
        }
        return { outNames, meta };
    };

    const playersRes = resolveSlotList('player', 5, event.players || []);
    const commRes = resolveSlotList('commentator', 3, event.commentators || []);
    const hostsRes = resolveSlotList('host', 2, event.hosts || []);

    // Resolve Systems, Games, and Custom Catalog Linkers
    let resolvedSystem = event.system || '';
    let resolvedSystemTech = event.systemTech || '';
    let resolvedTitle = event.title || '';
    let coverArt = event.coverArt || '';
    let systemMeta = null;
    let systemTechMeta = null;
    let gameMeta = null;
    const rawTags = Array.isArray(event.tags) ? [...event.tags] : [];
    let resolvedTags = [...rawTags];
    let tagsMeta = [];
    const resolvedCatalogs = {};

    for (const link of effectiveLinks) {
        if (!link || link.enabled === false || link.kind === 'people') continue;
        const targetSet = link.setId ? setsById.get(link.setId) : null;
        if (!targetSet) continue;

        if (link.kind === 'systems') {
            const lowerFields = (link.ontimeFields || []).map(f => f.toLowerCase());
            const wantsSystem = !lowerFields.length
                || lowerFields.includes(fm.system.toLowerCase())
                || lowerFields.includes('system')
                || lowerFields.includes('system_original');
            const wantsTech = !lowerFields.length
                || lowerFields.includes(fm.systemTech.toLowerCase())
                || lowerFields.includes('system_tech')
                || lowerFields.includes('systemtech');

            if (Object.prototype.hasOwnProperty.call(ovCatalogs, 'system')) {
                const ovId = cleanStr(ovCatalogs.system, 120);
                if (!ovId) {
                    resolvedSystem = '';
                    systemMeta = null;
                } else {
                    const entry = (targetSet.roster || []).find(e => e && e.id === ovId);
                    if (entry) {
                        const meta = extractEntryMeta(entry, targetSet, link);
                        resolvedSystem = meta.label;
                        systemMeta = { ...meta, raw: event.system, status: 'overridden' };
                    } else {
                        resolvedSystem = ovId;
                    }
                }
            } else if (wantsSystem && event.system) {
                const { entry, via } = matchCatalogValue(event.system, link, targetSet, catalogAliases, legacyPersonAliases);
                if (entry) {
                    const meta = extractEntryMeta(entry, targetSet, link);
                    resolvedSystem = meta.label;
                    systemMeta = { ...meta, raw: event.system, status: via === 'alias' ? 'aliased' : 'matched' };
                }
            }

            if (Object.prototype.hasOwnProperty.call(ovCatalogs, 'system_tech')) {
                const ovId = cleanStr(ovCatalogs.system_tech, 120);
                if (!ovId) {
                    resolvedSystemTech = '';
                    systemTechMeta = null;
                } else {
                    const entry = (targetSet.roster || []).find(e => e && e.id === ovId);
                    if (entry) {
                        const meta = extractEntryMeta(entry, targetSet, link);
                        resolvedSystemTech = meta.label;
                        systemTechMeta = { ...meta, raw: event.systemTech, status: 'overridden' };
                    } else {
                        resolvedSystemTech = ovId;
                    }
                }
            } else if (wantsTech && event.systemTech) {
                const { entry, via } = matchCatalogValue(event.systemTech, link, targetSet, catalogAliases, legacyPersonAliases);
                if (entry) {
                    const meta = extractEntryMeta(entry, targetSet, link);
                    resolvedSystemTech = meta.label;
                    systemTechMeta = { ...meta, raw: event.systemTech, status: via === 'alias' ? 'aliased' : 'matched' };
                }
            }
        } else if (link.kind === 'games') {
            if (Object.prototype.hasOwnProperty.call(ovCatalogs, 'game')) {
                const ovId = cleanStr(ovCatalogs.game, 120);
                const entry = ovId ? (targetSet.roster || []).find(e => e && e.id === ovId) : null;
                if (entry) {
                    const meta = extractEntryMeta(entry, targetSet, link);
                    resolvedTitle = meta.label;
                    gameMeta = {
                        entryId: meta.entryId,
                        label: meta.label,
                        coverArt: meta.iconType === 'image' ? meta.icon : '',
                        color: meta.color,
                        raw: event.title,
                        status: 'overridden'
                    };
                    if (gameMeta.coverArt) coverArt = gameMeta.coverArt;
                }
            } else if (event.title) {
                const { entry, via } = matchCatalogValue(event.title, link, targetSet, catalogAliases, legacyPersonAliases);
                if (entry) {
                    const meta = extractEntryMeta(entry, targetSet, link);
                    resolvedTitle = meta.label;
                    gameMeta = {
                        entryId: meta.entryId,
                        label: meta.label,
                        coverArt: meta.iconType === 'image' ? meta.icon : '',
                        color: meta.color,
                        raw: event.title,
                        status: via === 'alias' ? 'aliased' : 'matched'
                    };
                    if (gameMeta.coverArt) coverArt = gameMeta.coverArt;
                }
            }
        } else if (link.kind === 'tags') {
            const ovKey = Object.prototype.hasOwnProperty.call(ovCatalogs, 'tags')
                ? 'tags'
                : (Object.prototype.hasOwnProperty.call(ovCatalogs, link.id) ? link.id : '');
            if (ovKey) {
                const ovIds = Array.isArray(ovCatalogs[ovKey]) ? ovCatalogs[ovKey] : splitMultiValues(ovCatalogs[ovKey]);
                const outLabels = [];
                const outMeta = [];
                for (const id of ovIds) {
                    const entry = (targetSet.roster || []).find(e => e && e.id === id);
                    if (entry) {
                        const meta = extractEntryMeta(entry, targetSet, link);
                        outLabels.push(meta.label);
                        outMeta.push({ ...meta, raw: meta.label, status: 'overridden' });
                    }
                }
                resolvedTags = outLabels;
                tagsMeta = outMeta;
                resolvedCatalogs[link.id] = outMeta;
            } else {
                const vals = [];
                for (const fName of (link.ontimeFields || [])) {
                    vals.push(...extractFieldValuesFromEvent(event, fName, fm, { multiValue: link.multiValue !== false }));
                }
                if (vals.length) {
                    const seenLabels = new Set();
                    const outLabels = [];
                    const outMeta = [];
                    for (const rawVal of vals) {
                        const { entry, via } = matchCatalogValue(rawVal, link, targetSet, catalogAliases, legacyPersonAliases);
                        if (entry) {
                            const meta = extractEntryMeta(entry, targetSet, link);
                            if (!seenLabels.has(meta.entryId)) {
                                seenLabels.add(meta.entryId);
                                outLabels.push(meta.label);
                                outMeta.push({ ...meta, raw: rawVal, status: via === 'alias' ? 'aliased' : 'matched' });
                            }
                        } else if (!seenLabels.has(rawVal.toLowerCase())) {
                            seenLabels.add(rawVal.toLowerCase());
                            outLabels.push(rawVal);
                            outMeta.push({ entryId: '', label: rawVal, icon: '', iconType: '', color: '', raw: rawVal, status: 'unmatched' });
                        }
                    }
                    resolvedTags = outLabels;
                    tagsMeta = outMeta;
                    resolvedCatalogs[link.id] = outMeta;
                }
            }
        } else {
            // Custom attached Variable Set: works BOTH with zero Ontime fields (StreamPulse-owned per-run assignment)
            // AND with optional Ontime field(s) for auto-matching!
            const fields = link.ontimeFields || [];
            if (!fields.length) {
                if (Object.prototype.hasOwnProperty.call(ovCatalogs, link.id)) {
                    const ovVal = ovCatalogs[link.id];
                    if (link.multiValue) {
                        const ovIds = Array.isArray(ovVal) ? ovVal : splitMultiValues(ovVal);
                        resolvedCatalogs[link.id] = ovIds
                            .map(id => {
                                const entry = (targetSet.roster || []).find(e => e && e.id === id);
                                return entry ? { ...extractEntryMeta(entry, targetSet, link), raw: id, status: 'overridden' } : null;
                            })
                            .filter(Boolean);
                    } else {
                        const ovId = cleanStr(ovVal, 120);
                        const entry = ovId ? (targetSet.roster || []).find(e => e && e.id === ovId) : null;
                        if (entry) resolvedCatalogs[link.id] = { ...extractEntryMeta(entry, targetSet, link), raw: ovId, status: 'overridden' };
                    }
                }
            } else {
                const entries = {};
                for (const fName of fields) {
                    const ovKey = Object.prototype.hasOwnProperty.call(ovCatalogs, `${link.id}:${fName}`)
                        ? `${link.id}:${fName}`
                        : (fields.length === 1 && Object.prototype.hasOwnProperty.call(ovCatalogs, link.id) ? link.id : '');
                    if (ovKey) {
                        const ovVal = ovCatalogs[ovKey];
                        if (link.multiValue) {
                            const ovIds = Array.isArray(ovVal) ? ovVal : splitMultiValues(ovVal);
                            entries[fName] = ovIds.map(id => {
                                const entry = (targetSet.roster || []).find(e => e && e.id === id);
                                if (entry) return { ...extractEntryMeta(entry, targetSet, link), raw: id, status: 'overridden' };
                                return { entryId: '', label: id, icon: '', iconType: '', color: '', raw: id, status: 'overridden' };
                            });
                        } else {
                            const ovId = cleanStr(ovVal, 120);
                            const entry = ovId ? (targetSet.roster || []).find(e => e && e.id === ovId) : null;
                            entries[fName] = entry
                                ? { ...extractEntryMeta(entry, targetSet, link), raw: ovId, status: 'overridden' }
                                : { entryId: '', label: '', icon: '', iconType: '', color: '', raw: '', status: 'cleared' };
                        }
                        continue;
                    }
                    const vals = extractFieldValuesFromEvent(event, fName, fm, { multiValue: Boolean(link.multiValue) });
                    if (!vals.length) continue;
                    if (link.multiValue) {
                        entries[fName] = vals.map(rawVal => {
                            const { entry, via } = matchCatalogValue(rawVal, link, targetSet, catalogAliases, legacyPersonAliases);
                            if (entry) {
                                const meta = extractEntryMeta(entry, targetSet, link);
                                return { ...meta, raw: rawVal, status: via === 'alias' ? 'aliased' : 'matched' };
                            }
                            return { entryId: '', label: rawVal, icon: '', iconType: '', color: '', raw: rawVal, status: 'unmatched' };
                        });
                    } else {
                        const rawVal = vals[0];
                        const { entry, via } = matchCatalogValue(rawVal, link, targetSet, catalogAliases, legacyPersonAliases);
                        if (entry) {
                            const meta = extractEntryMeta(entry, targetSet, link);
                            entries[fName] = { ...meta, raw: rawVal, status: via === 'alias' ? 'aliased' : 'matched' };
                        } else {
                            entries[fName] = { entryId: '', label: rawVal, icon: '', iconType: '', color: '', raw: rawVal, status: 'unmatched' };
                        }
                    }
                }
                if (Object.keys(entries).length) resolvedCatalogs[link.id] = entries;
            }
        }
    }

    return {
        ...event,
        rawTitle: event.title || '',
        title: resolvedTitle,
        rawSystem: event.system || '',
        system: resolvedSystem,
        rawSystemTech: event.systemTech || '',
        systemTech: resolvedSystemTech,
        rawTags,
        tags: resolvedTags,
        ...(tagsMeta.length ? { tagsMeta } : {}),
        rawPlayers: [...(event.players || [])],
        rawCommentators: [...(event.commentators || [])],
        rawHosts: [...(event.hosts || [])],
        players: playersRes.outNames,
        commentators: commRes.outNames,
        hosts: hostsRes.outNames,
        ...(coverArt ? { coverArt } : {}),
        ...(systemMeta ? { systemMeta } : {}),
        ...(systemTechMeta ? { systemTechMeta } : {}),
        ...(gameMeta ? { gameMeta } : {}),
        ...(Object.keys(resolvedCatalogs).length ? { resolvedCatalogs } : {}),
        resolvedRoles: { ...playersRes.meta, ...commRes.meta, ...hostsRes.meta }
    };
}

function getCatalogOverrideForOntimeField(event, ontimeField, effectiveLinks = [], cueOverrides = {}, fieldMap = DEFAULT_FIELD_MAP) {
    if (!event || !ontimeField) return { hasOverride: false, value: '' };
    const ovCatalogs = cueOverrides[event.id]?.catalogs;
    if (!ovCatalogs || typeof ovCatalogs !== 'object') return { hasOverride: false, value: '' };
    const fm = normalizeFieldMap(fieldMap);
    const lower = cleanStr(ontimeField, 80).toLowerCase();

    if ((lower === fm.system.toLowerCase() || lower === 'system' || lower === 'system_original') && Object.prototype.hasOwnProperty.call(ovCatalogs, 'system')) {
        return { hasOverride: true, value: ovCatalogs.system };
    }
    if ((lower === fm.systemTech.toLowerCase() || lower === 'system_tech' || lower === 'systemtech') && Object.prototype.hasOwnProperty.call(ovCatalogs, 'system_tech')) {
        return { hasOverride: true, value: ovCatalogs.system_tech };
    }
    if ((lower === fm.title.toLowerCase() || lower === 'title') && Object.prototype.hasOwnProperty.call(ovCatalogs, 'game')) {
        return { hasOverride: true, value: ovCatalogs.game };
    }
    if ((lower === (fm.tags || 'tags').toLowerCase() || lower === 'tags') && Object.prototype.hasOwnProperty.call(ovCatalogs, 'tags')) {
        return { hasOverride: true, value: ovCatalogs.tags };
    }
    for (const link of effectiveLinks) {
        if (!link || link.kind === 'people') continue;
        if (lower === link.id.toLowerCase() || lower === `catalog:${link.id.toLowerCase()}`) {
            if (Object.prototype.hasOwnProperty.call(ovCatalogs, link.id)) {
                return { hasOverride: true, value: ovCatalogs[link.id] };
            }
        }
        for (const fName of (link.ontimeFields || [])) {
            if (fName.toLowerCase() === lower) {
                const key = `${link.id}:${fName}`;
                if (Object.prototype.hasOwnProperty.call(ovCatalogs, key)) {
                    return { hasOverride: true, value: ovCatalogs[key] };
                }
            }
        }
    }
    return { hasOverride: false, value: '' };
}

function getResolvedEntryIdsForLink(enrichedEvent, link) {
    if (!enrichedEvent || !link) return [];
    const ids = [];
    const add = id => { if (id && !ids.includes(id)) ids.push(id); };
    if (link.kind === 'people') {
        for (const role of Object.values(enrichedEvent.resolvedRoles || {})) add(role?.entryId);
        return ids;
    }
    if (link.kind === 'systems') {
        add(enrichedEvent.systemMeta?.entryId);
        add(enrichedEvent.systemTechMeta?.entryId);
        return ids;
    }
    if (link.kind === 'games') {
        add(enrichedEvent.gameMeta?.entryId);
        return ids;
    }
    if (link.kind === 'tags') {
        for (const t of (enrichedEvent.tagsMeta || [])) add(t?.entryId);
        return ids;
    }
    const res = enrichedEvent.resolvedCatalogs?.[link.id];
    if (!res) return ids;
    if (Array.isArray(res)) {
        for (const item of res) add(item?.entryId);
    } else if (res.entryId) {
        add(res.entryId);
    } else if (typeof res === 'object') {
        for (const val of Object.values(res)) {
            if (Array.isArray(val)) for (const item of val) add(item?.entryId);
            else add(val?.entryId);
        }
    }
    return ids;
}

module.exports = {
    VALID_KINDS,
    slugifyId,
    defaultFieldsForKind,
    defaultNameForKind,
    normalizeCatalogLink,
    normalizeCatalogAliases,
    matchEntryInSet,
    resolveCatalogFieldMeta,
    extractEntryMeta,
    matchCatalogValue,
    matchValueAcrossSetAliases,
    resolveMultiValuesInSet,
    detectDefaultSetForKind,
    resolveEffectiveCatalogLinks,
    buildCatalogAuditForLink,
    enrichEventWithCatalogs,
    getCatalogOverrideForOntimeField,
    getResolvedEntryIdsForLink
};
