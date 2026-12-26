'use strict';

/**
 * Opt-in Read-Only Ontime Integration Service for StreamPulse.
 *
 * Design principles:
 *  - Strictly idle when `ontime_enabled` is false (zero sockets, timers, or I/O).
 *  - Read-only towards Ontime: never writes back to Ontime.
 *  - StreamPulse owns per-cue role assignments (auto-seeded from Ontime fields,
 *    editable via searchable Variable Set dropdowns without ever touching Ontime).
 *  - Publishes normalized snapshots to StreamPulse's provider-agnostic Schedule Feed.
 *  - Syncs Variable Sets on cue change (respecting configurable overlayDelaySeconds)
 *    without clobbering manual Operator Mode / Versus tweaks on clock ticks.
 */

const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');
const { normalizeScheduleMetadata, applyScheduleMetadata } = require('./schedule-metadata');
const {
    DEFAULT_FIELD_MAP,
    normalizeFieldMap,
    splitMultiValues,
    mapOntimeSchedule,
    getCustomValue,
    normalizeFilterRules,
    discoverOntimeFields
} = require('./ontime-schedule');
const {
    slugifyId,
    normalizeCatalogLink,
    normalizeCatalogAliases,
    matchEntryInSet,
    matchValueAcrossSetAliases,
    resolveMultiValuesInSet,
    resolveEffectiveCatalogLinks,
    buildCatalogAuditForLink,
    enrichEventWithCatalogs,
    getCatalogOverrideForOntimeField,
    getResolvedEntryIdsForLink
} = require('./ontime-catalogs');

const DEFAULT_CONFIG = Object.freeze({
    url: 'http://localhost:4001',
    authToken: '',
    timeZone: '',
    peopleSetId: '',
    filterField: 'System_Original',
    filterContains: 'Break',
    filters: [{ field: 'System_Original', contains: 'Break' }],
    fieldMap: DEFAULT_FIELD_MAP,
    soonLabel: 'SOON',
    soonThresholdMin: 0,
    overlayDelaySeconds: 0,
    autoAssignEnabled: true
});

function cleanStr(val, max = 200) {
    return String(val ?? '').trim().slice(0, max);
}

function normalizeBaseUrl(raw) {
    const str = cleanStr(raw, 300).replace(/\/+$/, '');
    if (!str) return 'http://localhost:4001';
    if (!/^https?:\/\//i.test(str)) return `http://${str}`;
    return str;
}

function toWsUrl(httpUrl) {
    return normalizeBaseUrl(httpUrl).replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:') + '/ws';
}

function normalizeMappingRule(raw = {}, idx = 0) {
    if (!raw || typeof raw !== 'object') return null;
    const targetSetId = cleanStr(raw.targetSetId || raw.setId, 80);
    if (!targetSetId) return null;
    const targetMode = ['slots', 'group'].includes(raw.targetMode) ? raw.targetMode : 'linked';
    const fields = Array.isArray(raw.fields)
        ? raw.fields
            .filter(f => f && (f.ontimeField || f.roleKey))
            .map(f => ({
                roleKey: cleanStr(f.roleKey || f.targetField || f.ontimeField, 60),
                ontimeField: cleanStr(f.ontimeField || f.roleKey, 80),
                targetField: cleanStr(f.targetField || f.roleKey, 60),
                kind: ['text', 'ref', 'ref_list', 'tags'].includes(f.kind) ? f.kind : 'ref',
                slot: Number.isFinite(Number(f.slot)) ? Math.max(0, Math.min(24, Number(f.slot))) : 0,
                spread: Boolean(f.spread)
            }))
            .slice(0, 32)
        : [];
    return {
        id: cleanStr(raw.id, 64) || `otm_${Date.now().toString(36)}_${idx}`,
        name: cleanStr(raw.name, 80) || targetSetId,
        enabled: raw.enabled !== false,
        targetMode,
        targetSetId,
        nowEntryId: cleanStr(raw.nowEntryId, 80) || 'now',
        nextEntryId: cleanStr(raw.nextEntryId, 80) || 'next',
        syncNext: Number.isInteger(Number(raw.syncCount)) && Number(raw.syncCount) >= 1
            ? Number(raw.syncCount) > 1
            : raw.syncNext !== false,
        syncCount: Number.isInteger(Number(raw.syncCount)) && Number(raw.syncCount) >= 1
            ? Math.min(24, Number(raw.syncCount))
            : (raw.syncNext === false ? 1 : 2),
        windowSync: raw.windowSync === true || Number(raw.syncCount) > 2,
        managedEntryIds: (Array.isArray(raw.managedEntryIds) ? raw.managedEntryIds : [])
            .slice(0, 22).map(id => slugifyId(id, 24)),
        fields
    };
}

function normalizePersistedState(input = {}) {
    const src = input && typeof input === 'object' ? input : {};
    const cfg = src.config && typeof src.config === 'object' ? src.config : src;
    const mappings = Array.isArray(src.mappings)
        ? src.mappings.map((m, i) => normalizeMappingRule(m, i)).filter(Boolean).slice(0, 20)
        : [];
    const cueOverrides = {};
    if (src.cueOverrides && typeof src.cueOverrides === 'object') {
        for (const [cueId, ov] of Object.entries(src.cueOverrides)) {
            const id = cleanStr(cueId, 80);
            if (!id || !ov || typeof ov !== 'object') continue;
            const roles = {};
            if (ov.roles && typeof ov.roles === 'object') {
                for (const [rk, val] of Object.entries(ov.roles)) {
                    const k = cleanStr(rk, 60);
                    if (k) roles[k] = cleanStr(val, 120);
                }
            }
            const catalogs = {};
            if (ov.catalogs && typeof ov.catalogs === 'object') {
                for (const [ck, val] of Object.entries(ov.catalogs)) {
                    const k = cleanStr(ck, 100);
                    if (!k) continue;
                    if (Array.isArray(val)) {
                        catalogs[k] = val.map(v => cleanStr(v, 120)).filter(Boolean).slice(0, 32);
                    } else {
                        catalogs[k] = cleanStr(val, 120);
                    }
                }
            }
            cueOverrides[id] = {
                roles,
                catalogs,
                metadata: normalizeScheduleMetadata(ov.metadata),
                notes: cleanStr(ov.notes, 200),
                updatedAt: Number(ov.updatedAt) || Date.now()
            };
        }
    }
    const personAliases = {};
    if (src.personAliases && typeof src.personAliases === 'object') {
        for (const [key, val] of Object.entries(src.personAliases)) {
            const rawName = cleanStr(typeof val === 'string' ? key : (val?.rawName || key), 120);
            const entryId = cleanStr(typeof val === 'string' ? val : val?.entryId, 120);
            if (!rawName || !entryId) continue;
            personAliases[rawName.toLowerCase()] = {
                rawName,
                entryId,
                updatedAt: Number(val?.updatedAt) || Date.now()
            };
        }
    }
    const filters = Array.isArray(cfg.filters)
        ? normalizeFilterRules(cfg.filters)
        : normalizeFilterRules(
            null,
            cfg.filterField ?? DEFAULT_CONFIG.filterField,
            cfg.filterContains !== undefined ? cfg.filterContains : DEFAULT_CONFIG.filterContains
        );
    const fieldMap = normalizeFieldMap(cfg.fieldMap);
    const rawLinks = Array.isArray(src.catalogLinks) ? src.catalogLinks : [];
    const seenLinkIds = new Set();
    const catalogLinks = [];
    for (let i = 0; i < rawLinks.length && catalogLinks.length < 20; i++) {
        const norm = normalizeCatalogLink(rawLinks[i], i, fieldMap);
        if (!norm || seenLinkIds.has(norm.id)) continue;
        seenLinkIds.add(norm.id);
        catalogLinks.push(norm);
    }
    const catalogAliases = normalizeCatalogAliases(src.catalogAliases, personAliases);
    // Keep peopleSetId synchronized if a people catalog link specifies a setId
    const peopleLink = catalogLinks.find(l => l.kind === 'people');
    const resolvedPeopleSetCfg = cleanStr(cfg.peopleSetId ?? '', 80) || peopleLink?.setId || '';
    if (peopleLink && !peopleLink.setId && resolvedPeopleSetCfg) {
        peopleLink.setId = resolvedPeopleSetCfg;
    }
    return {
        config: {
            url: normalizeBaseUrl(cfg.url ?? DEFAULT_CONFIG.url),
            authToken: cleanStr(cfg.authToken ?? '', 256),
            timeZone: cleanStr(cfg.timeZone ?? '', 64),
            peopleSetId: resolvedPeopleSetCfg,
            filters,
            filterField: filters[0]?.field || 'System_Original',
            filterContains: filters[0]?.contains || '',
            fieldMap,
            soonLabel: cleanStr(cfg.soonLabel, 32) || 'SOON',
            soonThresholdMin: Math.max(0, Math.min(120, Math.round(Number(cfg.soonThresholdMin) || 0))),
            overlayDelaySeconds: Math.max(0, Math.min(120, Number(cfg.overlayDelaySeconds) || 0)),
            autoAssignEnabled: cfg.autoAssignEnabled !== undefined ? Boolean(cfg.autoAssignEnabled) : true
        },
        mappings,
        catalogLinks,
        catalogAliases,
        cueOverrides,
        personAliases
    };
}

function createOntimeService({
    dataDir,
    isEnabled = () => false,
    variablesStore = null,
    scheduleFeed = null,
    twitchChannelService = null,
    safeWriteFileSync = (p, c) => fs.writeFileSync(p, c, 'utf8'),
    broadcastToOverlays = () => {},
    fetchFn = null,
    createWebSocket = null,
    log = console.log,
    warn = console.warn
} = {}) {
    const filePath = dataDir ? path.join(dataDir, 'ontime.json') : null;
    let persisted = normalizePersistedState({});
    let ws = null;
    let pollTimer = null;
    let reconnectTimer = null;
    let overlayDelayTimer = null;
    let reconnectDelayMs = 2000;
    let connected = false;
    let lastError = '';
    let lastRundownAt = 0;
    let rundownCache = null;
    let runtimeCache = {};
    let scheduleState = mapOntimeSchedule(null, {}, {});
    let rundownRevision = 0;
    let rundownSignature = '';
    let catalogRevision = 0;
    let variableSetsSignature = '';
    let lastAppliedCueKey = '';
    let expandedSignatures = new Map();
    let pendingCueKey = '';
    let lastWarnings = [];
    let syncingVariables = false;
    let disposed = false;
    let enabledState = null;
    let connectionGeneration = 0;
    const pendingFetches = new Set();

    const doFetch = (...args) => (fetchFn || globalThis.fetch)(...args);
    const makeWs = (url, opts) => (createWebSocket ? createWebSocket(url, opts) : new WebSocket(url, opts));

    function load() {
        if (!filePath) return;
        try {
            if (fs.existsSync(filePath)) {
                const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
                persisted = normalizePersistedState(parsed);
            }
        } catch (err) {
            warn('[Ontime] Error reading data/ontime.json:', err.message);
            persisted = normalizePersistedState({});
        }
    }

    function save() {
        if (!filePath) return;
        try {
            safeWriteFileSync(filePath, JSON.stringify(persisted, null, 2));
        } catch (err) {
            warn('[Ontime] Error saving data/ontime.json:', err.message);
        }
    }

    function buildHeaders() {
        const headers = { Accept: 'application/json' };
        if (persisted.config.authToken) {
            headers.Authorization = `Bearer ${persisted.config.authToken}`;
        }
        return headers;
    }

    function clearTimers() {
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
        if (overlayDelayTimer) { clearTimeout(overlayDelayTimer); overlayDelayTimer = null; }
    }

    function disconnect({ clearFeed = false } = {}) {
        connectionGeneration += 1;
        for (const controller of pendingFetches) controller.abort();
        pendingFetches.clear();
        clearTimers();
        if (ws) {
            try { ws.removeAllListeners?.(); ws.close(); } catch { /* ignore */ }
            ws = null;
        }
        connected = false;
        pendingCueKey = '';
        if (clearFeed) {
            rundownCache = null;
            runtimeCache = {};
            lastRundownAt = 0;
            scheduleState = mapOntimeSchedule(null, {}, {});
            lastAppliedCueKey = '';
            expandedSignatures.clear();
            rundownSignature = '';
            lastWarnings = [];
            scheduleFeed?.clear('ontime');
            rundownRevision += 1;
            broadcastToOverlays('schedule-rundown-update', { revision: rundownRevision, enabled: false });
        }
    }

    function resolvePeopleSet(sets, setsById) {
        if (persisted.config.peopleSetId && setsById.has(persisted.config.peopleSetId)) {
            return setsById.get(persisted.config.peopleSetId);
        }
        // Fallback: first ref targetSet used by an active mapping rule
        for (const rule of persisted.mappings) {
            if (!rule.enabled) continue;
            const targetSet = setsById.get(rule.targetSetId);
            if (!targetSet) continue;
            for (const f of (rule.fields || [])) {
                if (f.kind !== 'ref') continue;
                const sf = (targetSet.fields || []).find(item => item.key === f.targetField);
                const catId = rule.targetMode === 'linked' ? (sf?.targetSet || rule.targetSetId) : rule.targetSetId;
                if (setsById.has(catId)) return setsById.get(catId);
            }
        }
        // Fallback: set named People / Volunteers / Runners / Casters
        return sets.find(s => /^(people|volunteers|runners|casters|hosts|talent)$/i.test(String(s.id || ''))
            || /^(people|volunteers|runners|casters|hosts|talent)$/i.test(String(s.name || '').trim())) || null;
    }

    function getEffectiveLinks(sets, setsById) {
        return resolveEffectiveCatalogLinks(persisted, sets, setsById, resolvePeopleSet);
    }

    function resolveEventFieldValue(event, fieldDef, setsById, effectiveLinks = []) {
        if (!event) return { value: '', raw: '', matched: true, overridden: false };
        const override = persisted.cueOverrides[event.id];
        const hasRoleOverride = Boolean(override?.roles && Object.prototype.hasOwnProperty.call(override.roles, fieldDef.roleKey));
        let catOv = !hasRoleOverride
            ? getCatalogOverrideForOntimeField(event, fieldDef.ontimeField, effectiveLinks, persisted.cueOverrides, persisted.config.fieldMap)
            : { hasOverride: false, value: '' };
        const fm = persisted.config.fieldMap;
        const field = fieldDef.ontimeField;
        const lower = String(field || '').toLowerCase();
        const prop = [fm.system.toLowerCase(), 'system', 'system_original'].includes(lower) ? 'system'
            : [fm.systemTech.toLowerCase(), 'systemtech', 'system_tech'].includes(lower) ? 'systemTech'
                : [fm.year.toLowerCase(), 'year'].includes(lower) ? 'year' : '';
        const cueMetadataValue = prop && normalizeScheduleMetadata(override?.metadata)[prop];
        if (!hasRoleOverride && cueMetadataValue) catOv = { hasOverride: true, value: cueMetadataValue };
        const hasOverride = hasRoleOverride || catOv.hasOverride;
        let rawText = hasRoleOverride
            ? override.roles[fieldDef.roleKey]
            : (catOv.hasOverride
                ? (Array.isArray(catOv.value) ? catOv.value.join(', ') : catOv.value)
                : getCustomValue(event, fieldDef.ontimeField));
        if (!hasOverride && event._metadataOverrides) {
            if (prop && event._metadataOverrides[prop]) rawText = event[prop] || '';
        }
        if (fieldDef.kind === 'text') {
            if (fieldDef.ontimeField === 'title') return { value: hasOverride ? (event.title || rawText) : (event.title || ''), raw: event.title || '', matched: true, overridden: hasOverride };
            if (fieldDef.ontimeField === 'estimate') return { value: hasOverride ? rawText : (event.estimate || ''), raw: event.estimate || '', matched: true, overridden: hasOverride };
            return { value: rawText, raw: rawText, matched: true, overridden: hasOverride };
        }
        if (fieldDef.kind === 'tags') {
            const tokens = catOv.hasOverride && Array.isArray(catOv.value) ? catOv.value : splitMultiValues(rawText);
            return { value: tokens, raw: rawText, matched: true, overridden: hasOverride };
        }
        if (fieldDef.kind === 'ref_list') {
            if (catOv.hasOverride && Array.isArray(catOv.value)) {
                return { value: catOv.value, raw: rawText, matched: true, overridden: true };
            }
            if (!rawText) return { value: [], raw: '', matched: true, overridden: hasOverride };
            const targetSet = setsById.get(fieldDef._catalogSetId);
            if (!targetSet) return { value: [], raw: rawText, matched: false, overridden: hasOverride, warning: `Target set "${fieldDef._catalogSetId}" not found` };
            const res = resolveMultiValuesInSet(rawText, targetSet, effectiveLinks, persisted.catalogAliases, persisted.personAliases);
            return {
                value: res.matchedIds,
                labels: res.matchedLabels,
                raw: rawText,
                matched: res.unmatched.length === 0,
                overridden: hasOverride,
                ...(res.unmatched.length ? { warning: `Unmatched ${res.unmatched.join(', ')} for ${fieldDef.roleKey} in set "${targetSet.name || targetSet.id}"` } : {})
            };
        }
        // ref kind: resolve entry ID in target catalog (checking all catalogAliases for that set + direct match)
        if (!rawText) return { value: '', raw: '', matched: true, overridden: hasOverride };
        const targetSet = setsById.get(fieldDef._catalogSetId);
        if (!targetSet) return { value: '', raw: rawText, matched: false, overridden: hasOverride, warning: `Target set "${fieldDef._catalogSetId}" not found` };
        const { entry: hit } = matchValueAcrossSetAliases(rawText, targetSet, effectiveLinks, persisted.catalogAliases, persisted.personAliases);
        if (hit) return { value: hit.id, label: hit.label, raw: rawText, matched: true, overridden: hasOverride };
        return { value: '', raw: rawText, matched: false, overridden: hasOverride, warning: `Unmatched "${rawText}" for ${fieldDef.roleKey} in set "${targetSet.name || targetSet.id}"` };
    }

    function enrichEventWithOverrides(event, setsById, effectiveLinks = []) {
        if (!event) return event;
        const enriched = enrichEventWithCatalogs(event, {
            setsById,
            effectiveLinks,
            cueOverrides: persisted.cueOverrides,
            catalogAliases: persisted.catalogAliases,
            legacyPersonAliases: persisted.personAliases,
            fieldMap: persisted.config.fieldMap
        });
        const gameMetadata = twitchChannelService?.resolveForTitle?.(event.title, event)?.mapping?.metadata || {};
        const cue = persisted.cueOverrides[event.id] || {};
        const cueMetadata = normalizeScheduleMetadata(cue.metadata);
        const effectiveGame = { ...gameMetadata };
        if (Object.hasOwn(cue.catalogs || {}, 'system')) delete effectiveGame.system;
        if (Object.hasOwn(cue.catalogs || {}, 'system_tech')) delete effectiveGame.systemTech;
        if (enriched.gameMeta?.status === 'overridden' && enriched.gameMeta.coverArt) delete effectiveGame.coverArt;
        const metadata = { ...normalizeScheduleMetadata(effectiveGame), ...cueMetadata };
        return { ...applyScheduleMetadata(enriched, metadata), _metadataOverrides: metadata };
    }

    function buildAllCatalogAudits(events, effectiveLinks, setsById) {
        const extraPeopleFields = [];
        for (const rule of persisted.mappings) {
            if (!rule.enabled) continue;
            for (const f of (rule.fields || [])) {
                if (f.kind === 'ref' && f.ontimeField && !extraPeopleFields.includes(f.ontimeField)) {
                    extraPeopleFields.push(f.ontimeField);
                }
            }
        }
        return effectiveLinks.map(link => {
            const targetSet = link.setId ? (setsById.get(link.setId) || null) : null;
            return buildCatalogAuditForLink(
                events,
                link,
                targetSet,
                persisted.catalogAliases,
                persisted.personAliases,
                persisted.config.fieldMap,
                link.kind === 'people' ? extraPeopleFields : []
            );
        });
    }

    function expandedWindowSignatures(rule, set, currentEvent, upcoming) {
        return Array.from({ length: rule.syncCount }, (_, index) => {
            const event = index === 0 ? currentEvent : upcoming[index - 1];
            return JSON.stringify([
                event?.id || '', event?.title || '', event?.estimate || '',
                event ? rule.fields.map(field => getCustomValue(event, field.ontimeField)) : [],
                event?.custom || null, event ? persisted.cueOverrides[event.id] || null : null,
                event?._metadataOverrides || null,
                event?.resolvedRoles || null, event?.resolvedCatalogs || null,
                set?.ordering?.mode || 'manual',
                set?.slots?.[index] || ''
            ]);
        });
    }

    function applyVariableSetMappings(currentEvent, nextEvent, { force = false, upcoming = [], expandedOnly = false } = {}) {
        if (!variablesStore || !isEnabled()) return { applied: false, warnings: [] };
        if (!force && !persisted.config.autoAssignEnabled) return { applied: false, skipped: 'auto-assign-off', warnings: [] };
        const sets = typeof variablesStore.listSets === 'function' ? variablesStore.listSets() : [];
        const setsById = new Map(sets.map(s => [s.id, s]));
        const effectiveLinks = getEffectiveLinks(sets, setsById);
        const warnings = [];
        let appliedCount = 0;
        syncingVariables = true;
        try {
            for (const rule of persisted.mappings) {
                if (!rule.enabled) continue;
                const expanded = rule.targetMode === 'linked' && rule.windowSync;
                if (expandedOnly && !expanded) continue;
                const targetSet = setsById.get(rule.targetSetId);
                if (!targetSet) {
                    warnings.push(`Mapping "${rule.name}": Variable Set "${rule.targetSetId}" not found.`);
                    continue;
                }

                if (rule.targetMode === 'linked') {
                    if (expanded && !rundownCache) {
                        warnings.push(`Mapping "${rule.name}": waiting for the Ontime rundown before syncing lineup slots.`);
                        continue;
                    }
                    if (expanded && !['manual', 'locked'].includes(targetSet.ordering?.mode || 'manual')) {
                        warnings.push(`Mapping "${rule.name}": choose Manual or Locked ordering to keep lineup slots in schedule order.`);
                        continue;
                    }
                    const applyEntry = (entryId, eventObj, slotNum) => {
                        if (!eventObj) return;
                        const patch = {};
                        for (const f of rule.fields) {
                            const schemaField = (targetSet.fields || []).find(sf => sf.key === f.targetField);
                            const effectiveKind = schemaField?.type === 'ref_list'
                                ? 'ref_list'
                                : (schemaField?.type === 'tags' ? 'tags' : (schemaField?.type === 'ref' ? 'ref' : f.kind));
                            const catalogSetId = schemaField?.targetSet || targetSet.id;
                            const resolved = resolveEventFieldValue(eventObj, { ...f, kind: effectiveKind, _catalogSetId: catalogSetId }, setsById, effectiveLinks);
                            if (!resolved.matched && resolved.warning) warnings.push(`${eventObj.title || eventObj.id}: ${resolved.warning}`);
                            patch[f.targetField] = resolved.value;
                        }
                        const existing = variablesStore.listSets().find(s => s.id === targetSet.id)?.roster?.find(e => e.id === entryId);
                        if (existing) {
                            variablesStore.mutateEntry(targetSet.id, 'update', {
                                entry: entryId,
                                patch: { label: eventObj.title || existing.label, values: patch }
                            });
                        } else {
                            variablesStore.mutateEntry(targetSet.id, 'add', {
                                entry: { id: entryId, label: eventObj.title || entryId, enabled: true, values: patch }
                            });
                        }
                        if ((targetSet.slotsCount || 0) >= slotNum) {
                            try { variablesStore.assignSetSlot(targetSet.id, slotNum, entryId); }
                            catch (error) { warnings.push(`Mapping "${rule.name}", slot ${slotNum}: ${error.message}`); }
                        }
                        appliedCount += 1;
                    };

                    if (expanded) {
                        const signatures = expandedWindowSignatures(rule, targetSet, currentEvent, upcoming);
                        const previous = expandedSignatures.get(rule.id) || [];
                        for (let index = 0; index < rule.syncCount; index++) {
                            if (expandedOnly && signatures[index] === previous[index]) continue;
                            const event = index === 0 ? currentEvent : upcoming[index - 1];
                            const entryId = index === 0 ? rule.nowEntryId : index === 1 ? rule.nextEntryId : rule.managedEntryIds[index - 2];
                            const occupied = variablesStore.listSets().find(s => s.id === targetSet.id)?.slots?.[index] || '';
                            if (!entryId) {
                                warnings.push(`Mapping "${rule.name}": slot ${index + 1} has no managed entry ID.`);
                                continue;
                            }
                            if (index >= 2 && occupied && occupied !== entryId) {
                                warnings.push(`Mapping "${rule.name}": slot ${index + 1} is occupied by another entry and was left unchanged.`);
                                continue;
                            }
                            try {
                                if (event) applyEntry(entryId, event, index + 1);
                                else if (occupied === entryId) variablesStore.clearSetSlot(targetSet.id, index + 1);
                            } catch (error) {
                                warnings.push(`Mapping "${rule.name}", slot ${index + 1}: ${error.message}`);
                            }
                        }
                        const updated = variablesStore.listSets().find(s => s.id === targetSet.id);
                        expandedSignatures.set(rule.id, expandedWindowSignatures(rule, updated, currentEvent, upcoming));
                    } else {
                        if (currentEvent) applyEntry(rule.nowEntryId || 'now', currentEvent, 1);
                        if (rule.syncNext && nextEvent) applyEntry(rule.nextEntryId || 'next', nextEvent, 2);
                    }
                } else if (rule.targetMode === 'slots' && currentEvent) {
                    const maxSlots = Number(targetSet.slotsCount) || 0;
                    for (const f of rule.fields) {
                        if (f.spread || f.slot === 0) {
                            // Spread all matched values from one Ontime field across Slots 1..maxSlots (honoring per-cue catalog overrides!)
                            const catOv = getCatalogOverrideForOntimeField(currentEvent, f.ontimeField, effectiveLinks, persisted.cueOverrides, persisted.config.fieldMap);
                            const matchedIds = catOv.hasOverride
                                ? (Array.isArray(catOv.value) ? catOv.value : (catOv.value ? [catOv.value] : []))
                                : (() => {
                                    const rawText = getCustomValue(currentEvent, f.ontimeField);
                                    const res = resolveMultiValuesInSet(rawText, targetSet, effectiveLinks, persisted.catalogAliases, persisted.personAliases);
                                    if (res.unmatched.length) {
                                        warnings.push(`${currentEvent.title || currentEvent.id}: Unmatched ${res.unmatched.join(', ')} in set "${targetSet.name || targetSet.id}"`);
                                    }
                                    return res.matchedIds;
                                })();
                            for (let s = 1; s <= maxSlots; s++) {
                                const entryId = matchedIds[s - 1] || '';
                                try {
                                    if (entryId) variablesStore.assignSetSlot(targetSet.id, s, entryId);
                                    else variablesStore.clearSetSlot(targetSet.id, s);
                                    appliedCount += 1;
                                } catch (err) {
                                    warnings.push(err.message);
                                }
                            }
                            continue;
                        }
                        if (!f.slot || f.slot > maxSlots) continue;
                        const resolved = resolveEventFieldValue(currentEvent, { ...f, _catalogSetId: targetSet.id }, setsById, effectiveLinks);
                        if (!resolved.matched && resolved.warning) warnings.push(`${currentEvent.title || currentEvent.id}: ${resolved.warning}`);
                        try {
                            if (resolved.value) variablesStore.assignSetSlot(targetSet.id, f.slot, resolved.value);
                            else variablesStore.clearSetSlot(targetSet.id, f.slot);
                            appliedCount += 1;
                        } catch (err) {
                            warnings.push(err.message);
                        }
                    }
                } else if (rule.targetMode === 'group' && currentEvent) {
                    // Sync target Variable Set's `inGroup` membership across all matched tokens (honoring per-cue catalog overrides!)
                    const activeIds = new Set();
                    for (const f of rule.fields) {
                        const catOv = getCatalogOverrideForOntimeField(currentEvent, f.ontimeField, effectiveLinks, persisted.cueOverrides, persisted.config.fieldMap);
                        if (catOv.hasOverride) {
                            const vals = Array.isArray(catOv.value) ? catOv.value : (catOv.value ? [catOv.value] : []);
                            for (const id of vals) activeIds.add(id);
                            continue;
                        }
                        const rawText = getCustomValue(currentEvent, f.ontimeField);
                        if (!rawText) continue;
                        const res = resolveMultiValuesInSet(rawText, targetSet, effectiveLinks, persisted.catalogAliases, persisted.personAliases);
                        for (const id of res.matchedIds) activeIds.add(id);
                        if (res.unmatched.length) {
                            warnings.push(`${currentEvent.title || currentEvent.id}: Unmatched ${res.unmatched.join(', ')} in set "${targetSet.name || targetSet.id}"`);
                        }
                    }
                    const nextRoster = (targetSet.roster || []).map(entry => ({
                        ...entry,
                        inGroup: activeIds.has(entry.id)
                    }));
                    variablesStore.upsertSet(targetSet.id, { roster: nextRoster });
                    appliedCount += 1;
                }
            }

            // Direct 1-click auto-sync on Attached Variable Sets (syncInGroup / syncSlots — works even with zero Ontime fields!)
            if (!expandedOnly && currentEvent) {
                for (const link of effectiveLinks) {
                    if (!link || link.enabled === false || !link.setId) continue;
                    if (!link.syncInGroup && !link.syncSlots) continue;
                    const targetSet = setsById.get(link.setId);
                    if (!targetSet) continue;
                    const activeIds = getResolvedEntryIdsForLink(currentEvent, link);
                    if (link.syncInGroup) {
                        const activeSet = new Set(activeIds);
                        const nextRoster = (targetSet.roster || []).map(entry => ({
                            ...entry,
                            inGroup: activeSet.has(entry.id)
                        }));
                        variablesStore.upsertSet(targetSet.id, { roster: nextRoster });
                        appliedCount += 1;
                    }
                    if (link.syncSlots && (Number(targetSet.slotsCount) || 0) > 0) {
                        const maxSlots = Number(targetSet.slotsCount) || 0;
                        for (let s = 1; s <= maxSlots; s++) {
                            const entryId = activeIds[s - 1] || '';
                            try {
                                if (entryId) variablesStore.assignSetSlot(targetSet.id, s, entryId);
                                else variablesStore.clearSetSlot(targetSet.id, s);
                                appliedCount += 1;
                            } catch (err) {
                                warnings.push(err.message);
                            }
                        }
                    }
                }
            }
        } finally {
            syncingVariables = false;
        }

        lastWarnings = warnings;
        return { applied: appliedCount > 0, appliedCount, warnings };
    }

    function publishFeedAndSync({ forceSync = false, skipDelay = false } = {}) {
        const sets = typeof variablesStore?.listSets === 'function' ? variablesStore.listSets() : [];
        const setsById = new Map(sets.map(s => [s.id, s]));
        const effectiveLinks = getEffectiveLinks(sets, setsById);

        const enrichedCurrent = enrichEventWithOverrides(scheduleState.current, setsById, effectiveLinks);
        const enrichedNext = enrichEventWithOverrides(scheduleState.next, setsById, effectiveLinks);
        const enrichedUpcoming = (scheduleState.upcoming || []).map(ev => enrichEventWithOverrides(ev, setsById, effectiveLinks));
        const nextRundownSignature = JSON.stringify([
            (scheduleState.allEvents || []).map(({ expectedStartMs, expectedEndMs, timeIso, ...event }) => [
                event,
                expectedStartMs ? Math.floor(expectedStartMs / 60000) : null,
                expectedEndMs ? Math.floor(expectedEndMs / 60000) : null
            ]),
            persisted.cueOverrides, persisted.catalogAliases, persisted.personAliases,
            persisted.catalogLinks, persisted.config.fieldMap, catalogRevision
        ]);
        const rundownChanged = nextRundownSignature !== rundownSignature;
        if (rundownChanged) {
            rundownSignature = nextRundownSignature;
            rundownRevision += 1;
        }

        const cueKey = enrichedCurrent ? `${enrichedCurrent.id}:${enrichedCurrent.isUpNext ? 'upnext' : 'live'}` : '';
        const delayMs = skipDelay ? 0 : Math.max(0, (Number(persisted.config.overlayDelaySeconds) || 0) * 1000);
        const cueChanged = Boolean(cueKey && cueKey !== lastAppliedCueKey);

        if (!forceSync && cueChanged && delayMs > 0) {
            // Update upcoming schedule immediately, defer active cue / Variable Set push without resetting timer on polls
            scheduleFeed?.setSnapshot('ontime', {
                connected,
                playback: scheduleState.playback,
                countdownActive: scheduleState.countdownActive,
                countdownReference: scheduleState.countdownReference,
                delayMs: scheduleState.delayMs,
                timeRemainingMs: scheduleState.timeRemainingMs,
                soonLabel: persisted.config.soonLabel,
                soonThresholdMin: persisted.config.soonThresholdMin,
                current: scheduleFeed.getSnapshot().current,
                next: enrichedNext,
                upcoming: enrichedUpcoming
            });
            if (rundownChanged) broadcastToOverlays('schedule-rundown-update', { revision: rundownRevision });
            if (pendingCueKey !== cueKey) {
                pendingCueKey = cueKey;
                if (overlayDelayTimer) clearTimeout(overlayDelayTimer);
                overlayDelayTimer = setTimeout(() => {
                    overlayDelayTimer = null;
                    pendingCueKey = '';
                    publishFeedAndSync({ forceSync: true, skipDelay: true });
                }, delayMs);
            }
            return;
        }

        if (overlayDelayTimer && (forceSync || !cueChanged)) {
            clearTimeout(overlayDelayTimer);
            overlayDelayTimer = null;
            pendingCueKey = '';
        }

        const feedSnap = scheduleFeed?.setSnapshot('ontime', {
            connected,
            playback: scheduleState.playback,
            countdownActive: scheduleState.countdownActive,
            countdownReference: scheduleState.countdownReference,
            delayMs: scheduleState.delayMs,
            timeRemainingMs: scheduleState.timeRemainingMs,
            soonLabel: persisted.config.soonLabel,
            soonThresholdMin: persisted.config.soonThresholdMin,
            current: enrichedCurrent,
            next: enrichedNext,
            upcoming: enrichedUpcoming
        });
        if (rundownChanged) broadcastToOverlays('schedule-rundown-update', { revision: rundownRevision });

        const expandedChanged = persisted.config.autoAssignEnabled && persisted.mappings.some(rule => {
            if (!rule.enabled || rule.targetMode !== 'linked' || !rule.windowSync || !rundownCache) return false;
            const set = setsById.get(rule.targetSetId);
            if (!set || !['manual', 'locked'].includes(set.ordering?.mode || 'manual')) return false;
            const previous = expandedSignatures.get(rule.id) || [];
            return expandedWindowSignatures(rule, set, enrichedCurrent, enrichedUpcoming)
                .some((signature, index) => signature !== previous[index]);
        });
        if (forceSync || cueChanged || expandedChanged) {
            lastAppliedCueKey = cueKey;
            applyVariableSetMappings(enrichedCurrent, enrichedNext, {
                force: forceSync, upcoming: enrichedUpcoming, expandedOnly: !forceSync && !cueChanged
            });
            broadcastToOverlays('ontime-update', getStatus());
        }
        return feedSnap;
    }

    function recomputeFromCache({ forceSync = false, skipDelay = false, nowMs = Date.now() } = {}) {
        scheduleState = mapOntimeSchedule(rundownCache, runtimeCache, {
            nowMs,
            timeZone: persisted.config.timeZone,
            filters: persisted.config.filters,
            filterField: persisted.config.filterField,
            filterContains: persisted.config.filterContains,
            fieldMap: persisted.config.fieldMap
        });
        return publishFeedAndSync({ forceSync, skipDelay });
    }

    async function fetchRundown({ force = false } = {}) {
        if (disposed || !isEnabled()) return null;
        const now = Date.now();
        if (!force && rundownCache && (now - lastRundownAt) < 30000) return rundownCache;
        const generation = connectionGeneration;
        const controller = new AbortController();
        pendingFetches.add(controller);
        try {
            const url = `${normalizeBaseUrl(persisted.config.url)}/data/rundowns/current`;
            const res = await doFetch(url, {
                headers: buildHeaders(),
                signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)])
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            if (disposed || !isEnabled() || generation !== connectionGeneration) return null;
            rundownCache = data;
            lastRundownAt = Date.now();
            lastError = '';
            return data;
        } catch (err) {
            if (controller.signal.aborted || disposed || !isEnabled() || generation !== connectionGeneration) return null;
            lastError = `Rundown fetch failed: ${err.message}`;
            warn('[Ontime]', lastError);
            return rundownCache;
        } finally {
            pendingFetches.delete(controller);
        }
    }

    async function handleRuntimePayload(payload) {
        if (disposed || !isEnabled() || !payload || typeof payload !== 'object') return;
        const generation = connectionGeneration;
        const prevEventId = runtimeCache?.eventNow?.id || '';
        runtimeCache = { ...runtimeCache, ...payload };
        const nextEventId = runtimeCache?.eventNow?.id || '';
        const needRundown = !rundownCache || (nextEventId && nextEventId !== prevEventId) || (Date.now() - lastRundownAt) > 30000;
        if (needRundown) await fetchRundown({ force: nextEventId !== prevEventId });
        if (disposed || !isEnabled() || generation !== connectionGeneration) return;
        recomputeFromCache();
    }

    function scheduleReconnect() {
        if (disposed || !isEnabled() || reconnectTimer) return;
        reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            connect();
        }, reconnectDelayMs);
        reconnectDelayMs = Math.min(30000, Math.round(reconnectDelayMs * 1.5));
    }

    function connect() {
        if (disposed || !isEnabled()) return;
        disconnect();
        const generation = connectionGeneration;
        const wsUrl = toWsUrl(persisted.config.url);
        try {
            ws = makeWs(wsUrl, { headers: buildHeaders() });
        } catch (err) {
            lastError = `WebSocket error: ${err.message}`;
            scheduleReconnect();
            return;
        }

        ws.on('open', () => {
            connected = true;
            lastError = '';
            reconnectDelayMs = 2000;
            log(`[Ontime] Connected to ${wsUrl}`);
            try { ws.send(JSON.stringify({ tag: 'poll' })); } catch { /* ignore */ }
            void fetchRundown({ force: true }).then(() => {
                if (!disposed && isEnabled() && generation === connectionGeneration) recomputeFromCache();
            });
            pollTimer = setInterval(() => {
                if (ws && ws.readyState === WebSocket.OPEN) {
                    try { ws.send(JSON.stringify({ tag: 'poll' })); } catch { /* ignore */ }
                }
            }, 2500);
            broadcastToOverlays('ontime-update', getStatus());
        });

        ws.on('message', raw => {
            try {
                const msg = JSON.parse(String(raw));
                const tag = msg?.tag || msg?.type;
                if (tag === 'runtime-data' || tag === 'poll') {
                    void handleRuntimePayload(msg.payload || msg.data || msg);
                } else if (tag === 'rundown-change' || tag === 'refetch') {
                    void fetchRundown({ force: true }).then(() => {
                        if (!disposed && isEnabled() && generation === connectionGeneration) recomputeFromCache();
                    });
                }
            } catch { /* ignore non-JSON frames */ }
        });

        ws.on('close', () => {
            connected = false;
            clearTimers();
            broadcastToOverlays('ontime-update', getStatus());
            scheduleReconnect();
        });

        ws.on('error', err => {
            lastError = err?.message || 'WebSocket connection error';
            connected = false;
        });
    }

    function syncEnabledState() {
        if (disposed) return;
        if (isEnabled()) {
            enabledState = true;
            if (!ws) {
                connect();
                broadcastToOverlays('ontime-update', getStatus());
            }
        } else if (enabledState !== false) {
            enabledState = false;
            disconnect({ clearFeed: true });
        }
    }

    function getStatus() {
        const snap = scheduleFeed ? scheduleFeed.getSnapshot() : null;
        return {
            enabled: Boolean(isEnabled()),
            connected,
            url: persisted.config.url,
            lastError,
            autoAssignEnabled: persisted.config.autoAssignEnabled,
            overlayDelaySeconds: persisted.config.overlayDelaySeconds,
            playback: scheduleState.playback,
            countdownActive: scheduleState.countdownActive,
            current: snap?.provider === 'ontime' ? snap.current : scheduleState.current,
            next: snap?.provider === 'ontime' ? snap.next : scheduleState.next,
            upcomingCount: (scheduleState.upcoming || []).length,
            totalEvents: (scheduleState.allEvents || []).length,
            warningCount: lastWarnings.length,
            warnings: lastWarnings
        };
    }

    function getRundown() {
        const sets = typeof variablesStore?.listSets === 'function' ? variablesStore.listSets() : [];
        const setsById = new Map(sets.map(set => [set.id, set]));
        const links = getEffectiveLinks(sets, setsById);
        const feed = scheduleFeed?.getSnapshot();
        return {
            revision: rundownRevision,
            available: Boolean(rundownCache),
            currentId: feed?.provider === 'ontime' ? (feed.current?.id || '') : '',
            events: (scheduleState.allEvents || []).map(event => enrichEventWithOverrides(event, setsById, links)),
            catalogs: links.filter(link => link.enabled !== false).map(link => ({
                id: link.id, name: link.name, kind: link.kind, setId: link.setId || ''
            }))
        };
    }

    function getState() {
        const sets = typeof variablesStore?.listSets === 'function' ? variablesStore.listSets() : [];
        const setsById = new Map(sets.map(s => [s.id, s]));
        const effectiveLinks = getEffectiveLinks(sets, setsById);
        const peopleLink = effectiveLinks.find(l => l.kind === 'people') || null;
        const peopleSet = peopleLink?.setId ? (setsById.get(peopleLink.setId) || null) : null;
        const allEnriched = (scheduleState.allEvents || []).map(e => enrichEventWithOverrides(e, setsById, effectiveLinks));
        const catalogAudits = buildAllCatalogAudits(allEnriched, effectiveLinks, setsById);
        const peopleAuditRaw = catalogAudits.find(a => a.kind === 'people') || {
            setId: peopleSet?.id || '',
            setName: peopleSet ? (peopleSet.name || peopleSet.id) : '',
            totalValues: 0,
            matchedCount: 0,
            aliasedCount: 0,
            unmatchedCount: 0,
            items: []
        };
        const peopleAudit = {
            peopleSetId: peopleAuditRaw.setId,
            peopleSetName: peopleAuditRaw.setName,
            totalNames: peopleAuditRaw.totalValues,
            matchedCount: peopleAuditRaw.matchedCount,
            aliasedCount: peopleAuditRaw.aliasedCount,
            unmatchedCount: peopleAuditRaw.unmatchedCount,
            items: peopleAuditRaw.items
        };
        return {
            enabled: Boolean(isEnabled()),
            status: getStatus(),
            config: {
                ...persisted.config,
                resolvedPeopleSetId: peopleSet?.id || '',
                authToken: persisted.config.authToken ? '••••••••' : '',
                hasAuthToken: Boolean(persisted.config.authToken)
            },
            mappings: persisted.mappings,
            catalogLinks: effectiveLinks.map(l => ({
                id: l.id,
                name: l.name,
                kind: l.kind,
                setId: l.setId,
                ontimeFields: l.ontimeFields,
                multiValue: Boolean(l.multiValue),
                syncInGroup: Boolean(l.syncInGroup),
                syncSlots: Boolean(l.syncSlots),
                iconField: l.iconField,
                colorField: l.colorField,
                enabled: l.enabled !== false,
                virtual: Boolean(l._virtual)
            })),
            catalogAliases: persisted.catalogAliases,
            catalogAudits,
            cueOverrides: persisted.cueOverrides,
            personAliases: persisted.personAliases,
            peopleAudit,
            availableFields: discoverOntimeFields(rundownCache),
            schedule: {
                current: enrichEventWithOverrides(scheduleState.current, setsById, effectiveLinks),
                next: enrichEventWithOverrides(scheduleState.next, setsById, effectiveLinks),
                upcoming: (scheduleState.upcoming || []).map(e => enrichEventWithOverrides(e, setsById, effectiveLinks)),
                allEvents: allEnriched
            },
            rawCurrent: runtimeCache?.eventNow || scheduleState.rawCurrent || null
        };
    }

    function updateConfig(patch = {}) {
        const prevUrl = persisted.config.url;
        const prevToken = persisted.config.authToken;
        const nextCfg = { ...persisted.config, ...patch };
        if (patch.authToken === '••••••••') nextCfg.authToken = prevToken;
        if (patch.filters === undefined && (patch.filterField !== undefined || patch.filterContains !== undefined)) {
            delete nextCfg.filters;
        }
        let nextCatalogLinks = persisted.catalogLinks;
        if (patch.peopleSetId !== undefined) {
            const cleanPeopleId = cleanStr(patch.peopleSetId, 80);
            const hasPeopleLink = nextCatalogLinks.some(l => l.kind === 'people');
            if (hasPeopleLink) {
                nextCatalogLinks = nextCatalogLinks.map(l => (l.kind === 'people' ? { ...l, setId: cleanPeopleId } : l));
            }
        }
        persisted = normalizePersistedState({ ...persisted, config: nextCfg, catalogLinks: nextCatalogLinks });
        save();
        if (isEnabled() && (persisted.config.url !== prevUrl || persisted.config.authToken !== prevToken)) {
            rundownCache = null;
            lastRundownAt = 0;
            connect();
        } else if (isEnabled()) {
            recomputeFromCache({ skipDelay: true });
        }
        broadcastToOverlays('ontime-update', getStatus());
        return getState();
    }

    function setMappings(mappings) {
        const next = normalizePersistedState({ ...persisted, mappings: Array.isArray(mappings) ? mappings : [] });
        const previous = new Map(persisted.mappings.map(rule => [rule.id, rule]));
        const sets = new Map((variablesStore?.listSets() || []).map(set => [set.id, set]));
        const reserved = new Map([...sets].map(([id, set]) => [id, new Set((set.roster || []).map(entry => entry.id))]));
        for (const rule of persisted.mappings) {
            for (const id of rule.managedEntryIds || []) reserved.get(rule.targetSetId)?.add(id);
        }
        for (const rule of next.mappings) {
            const old = previous.get(rule.id);
            rule.managedEntryIds = old?.targetSetId === rule.targetSetId ? [...old.managedEntryIds] : [];
            if (!rule.enabled || rule.targetMode !== 'linked' || !rule.windowSync) continue;
            const set = sets.get(rule.targetSetId);
            if (!set) throw new Error(`Variable Set "${rule.targetSetId}" not found`);
            if (!['manual', 'locked'].includes(set.ordering?.mode || 'manual')) {
                throw new Error('Choose Manual or Locked ordering on the target set before expanding lineup sync');
            }
            const used = reserved.get(rule.targetSetId);
            while (rule.managedEntryIds.length < rule.syncCount - 2) {
                const position = rule.managedEntryIds.length + 3;
                const base = `ot_${slugifyId(rule.id, 12) || 'lineup'}_${position}`.slice(0, 20);
                let id = base;
                for (let n = 2; used.has(id); n++) id = `${base.slice(0, 21)}_${n}`;
                used.add(id);
                rule.managedEntryIds.push(id);
            }
        }
        syncingVariables = true;
        try {
            for (const rule of next.mappings) {
                const set = sets.get(rule.targetSetId);
                if (set && rule.enabled && rule.targetMode === 'linked' && rule.windowSync && set.slotsCount < rule.syncCount) {
                    sets.set(set.id, variablesStore.upsertSet(set.id, { slotsCount: rule.syncCount }));
                }
                const old = previous.get(rule.id);
                if (!set || !rule.enabled || !old || old.targetSetId !== rule.targetSetId || old.syncCount <= rule.syncCount) continue;
                for (let index = rule.syncCount; index < old.syncCount; index++) {
                    const current = variablesStore.listSets().find(item => item.id === set.id);
                    const ownedId = index === 0 ? old.nowEntryId : index === 1 ? old.nextEntryId : old.managedEntryIds[index - 2];
                    if (current?.slots?.[index] === ownedId) {
                        variablesStore.clearSetSlot(set.id, index + 1);
                    }
                }
            }
        } finally {
            syncingVariables = false;
        }
        persisted = next;
        expandedSignatures = new Map();
        save();
        if (isEnabled()) {
            publishFeedAndSync({ forceSync: false, skipDelay: true });
        }
        broadcastToOverlays('ontime-update', getStatus());
        return getState();
    }

    function setCueOverride(cueId, override = {}) {
        const id = cleanStr(cueId, 80);
        if (!id) throw new Error('Cue ID is required');
        if (override.metadata !== undefined && (!override.metadata || typeof override.metadata !== 'object' || Array.isArray(override.metadata))) throw new Error('Metadata must be an object');
        const prev = persisted.cueOverrides[id] || { roles: {}, catalogs: {}, notes: '' };
        const roles = { ...(prev.roles || {}) };
        const catalogs = { ...(prev.catalogs || {}) };
        const metadata = override.metadata === undefined ? normalizeScheduleMetadata(prev.metadata) : normalizeScheduleMetadata(override.metadata);
        if (override.roles && typeof override.roles === 'object') {
            for (const [k, v] of Object.entries(override.roles)) {
                const ck = cleanStr(k, 60);
                if (!ck) continue;
                const cv = cleanStr(v, 120);
                if (cv === '__reset__') delete roles[ck];
                else roles[ck] = cv;
            }
        }
        if (override.catalogs && typeof override.catalogs === 'object') {
            for (const [k, v] of Object.entries(override.catalogs)) {
                const ck = cleanStr(k, 100);
                if (!ck) continue;
                if (v === '__reset__' || v === null) {
                    delete catalogs[ck];
                } else if (Array.isArray(v)) {
                    catalogs[ck] = v.map(x => cleanStr(x, 120)).filter(Boolean).slice(0, 32);
                } else {
                    catalogs[ck] = cleanStr(v, 120);
                }
            }
        }
        if (Object.keys(roles).length === 0 && Object.keys(catalogs).length === 0 && Object.keys(metadata).length === 0 && !cleanStr(override.notes ?? prev.notes, 200)) {
            delete persisted.cueOverrides[id];
        } else {
            persisted.cueOverrides[id] = {
                roles,
                catalogs,
                metadata,
                notes: override.notes !== undefined ? cleanStr(override.notes, 200) : (prev.notes || ''),
                updatedAt: Date.now()
            };
        }
        save();
        // If this cue is active right now, sync immediately!
        const isActive = scheduleState.current?.id === id || scheduleState.next?.id === id;
        if (isEnabled()) {
            publishFeedAndSync({ forceSync: isActive && (override.metadata === undefined || persisted.config.autoAssignEnabled), skipDelay: true });
        }
        broadcastToOverlays('ontime-update', getStatus());
        return getState();
    }

    function setCatalogLinks(input) {
        let nextLinks;
        if (Array.isArray(input)) {
            nextLinks = input;
        } else if (input && typeof input === 'object' && input.link) {
            const norm = normalizeCatalogLink(input.link, persisted.catalogLinks.length, persisted.config.fieldMap);
            if (!norm) throw new Error('Invalid catalog linker');
            const existingIdx = persisted.catalogLinks.findIndex(l => l.id === norm.id);
            nextLinks = existingIdx >= 0
                ? persisted.catalogLinks.map((l, i) => (i === existingIdx ? norm : l))
                : [...persisted.catalogLinks, norm];
        } else {
            throw new Error('catalogLinks array or link object is required');
        }
        const peopleLink = nextLinks.find(l => l && l.kind === 'people');
        const nextCfg = {
            ...persisted.config,
            ...(peopleLink ? { peopleSetId: cleanStr(peopleLink.setId, 80) } : {})
        };
        persisted = normalizePersistedState({ ...persisted, config: nextCfg, catalogLinks: nextLinks });
        save();
        if (isEnabled()) {
            publishFeedAndSync({ forceSync: true, skipDelay: true });
        }
        broadcastToOverlays('ontime-update', getStatus());
        return getState();
    }

    function deleteCatalogLink(linkId) {
        const id = slugifyId(linkId, 48);
        if (!id) throw new Error('Catalog linker ID is required');
        const removed = persisted.catalogLinks.find(l => l.id === id);
        const nextLinks = persisted.catalogLinks.filter(l => l.id !== id);
        const nextAliases = { ...persisted.catalogAliases };
        delete nextAliases[id];
        const nextCfg = {
            ...persisted.config,
            ...(removed?.kind === 'people' ? { peopleSetId: '' } : {})
        };
        persisted = normalizePersistedState({ ...persisted, config: nextCfg, catalogLinks: nextLinks, catalogAliases: nextAliases });
        save();
        if (isEnabled()) {
            publishFeedAndSync({ forceSync: true, skipDelay: true });
        }
        broadcastToOverlays('ontime-update', getStatus());
        return getState();
    }

    function setCatalogAlias(linkId, rawValue, entryId) {
        const cleanLinkId = slugifyId(linkId || 'people', 48) || 'people';
        const cleanRaw = cleanStr(rawValue, 160);
        if (!cleanRaw) throw new Error('Ontime value is required');
        const key = cleanRaw.toLowerCase();
        const cleanEntry = cleanStr(entryId, 120);
        const nextAliases = { ...persisted.catalogAliases };
        const bucket = { ...(nextAliases[cleanLinkId] || {}) };
        const isPeopleLink = cleanLinkId === 'people' || persisted.catalogLinks.some(l => l.id === cleanLinkId && l.kind === 'people');

        if (!cleanEntry) {
            delete bucket[key];
            if (isPeopleLink) delete persisted.personAliases[key];
        } else {
            const record = { rawName: cleanRaw, entryId: cleanEntry, updatedAt: Date.now() };
            bucket[key] = record;
            if (isPeopleLink) persisted.personAliases[key] = record;
        }
        if (Object.keys(bucket).length) nextAliases[cleanLinkId] = bucket;
        else delete nextAliases[cleanLinkId];
        persisted.catalogAliases = nextAliases;
        save();
        if (isEnabled()) {
            publishFeedAndSync({ forceSync: true, skipDelay: true });
        }
        broadcastToOverlays('ontime-update', getStatus());
        return getState();
    }

    function deleteCatalogAlias(linkId, rawValue) {
        return setCatalogAlias(linkId, rawValue, '');
    }

    function createCatalogEntry({ setId, label, linkId = '', rawValue = '', values = {} } = {}) {
        if (!variablesStore) throw new Error('Variables store is not available');
        const cleanLabel = cleanStr(label || rawValue, 120);
        if (!cleanLabel) throw new Error('Entry label is required');
        const sets = variablesStore.listSets();
        const targetSet = sets.find(s => s.id === cleanStr(setId, 80));
        if (!targetSet) throw new Error(`Variable Set "${setId}" not found`);

        const baseId = slugifyId(cleanLabel, 32) || 'entry';
        const existingIds = new Set((targetSet.roster || []).map(e => e.id));
        let entryId = baseId;
        let suffix = 2;
        while (existingIds.has(entryId)) {
            entryId = `${baseId.slice(0, 26)}_${suffix}`;
            suffix += 1;
        }

        const entryValues = values && typeof values === 'object' ? { ...values } : {};
        const firstTextField = (targetSet.fields || []).find(f => f.type === 'text');
        if (firstTextField && !entryValues[firstTextField.key]) {
            entryValues[firstTextField.key] = cleanLabel;
        }

        syncingVariables = true;
        try {
            variablesStore.mutateEntry(targetSet.id, 'add', {
                entry: {
                    id: entryId,
                    label: cleanLabel,
                    enabled: true,
                    values: entryValues
                }
            });
        } finally {
            syncingVariables = false;
        }

        const cleanRaw = cleanStr(rawValue, 160);
        if (linkId && cleanRaw && cleanRaw.toLowerCase() !== cleanLabel.toLowerCase()) {
            setCatalogAlias(linkId, cleanRaw, entryId);
        } else if (isEnabled()) {
            publishFeedAndSync({ forceSync: true, skipDelay: true });
            broadcastToOverlays('ontime-update', getStatus());
        }

        return {
            entry: { id: entryId, label: cleanLabel, values: entryValues },
            sets: variablesStore.listSets(),
            state: getState()
        };
    }

    function setPersonAlias(rawName, entryId) {
        const peopleLink = persisted.catalogLinks.find(l => l.kind === 'people');
        return setCatalogAlias(peopleLink?.id || 'people', rawName, entryId);
    }

    function deletePersonAlias(rawName) {
        return setPersonAlias(rawName, '');
    }

    function onVariablesChanged(sets = variablesStore?.listSets?.() || []) {
        if (syncingVariables || disposed || !isEnabled()) return;
        if (!scheduleState.allEvents?.length) return;
        const setsSignature = JSON.stringify(sets);
        if (setsSignature === variableSetsSignature) return;
        variableSetsSignature = setsSignature;
        catalogRevision += 1;
        publishFeedAndSync({ forceSync: false, skipDelay: true });
        broadcastToOverlays('ontime-update', getStatus());
    }

    function onGameMetadataChanged(mapping = {}) {
        if (disposed || !isEnabled() || !scheduleState.allEvents?.length) return;
        const matches = event => {
            const title = String(event?.title || '').toLowerCase();
            const pattern = String(mapping.match || '').toLowerCase();
            if (!title || !pattern) return false;
            if (mapping.matchType === 'exact') return title === pattern;
            if (mapping.matchType === 'contains') return title.includes(pattern);
            try { return new RegExp(mapping.match, 'i').test(event.title); } catch { return false; }
        };
        catalogRevision += 1;
        const activeChanged = !mapping.match || matches(scheduleState.current) || matches(scheduleState.next);
        publishFeedAndSync({ forceSync: activeChanged && persisted.config.autoAssignEnabled, skipDelay: true });
        broadcastToOverlays('ontime-update', getStatus());
    }

    function deleteCueOverride(cueId) {
        const id = cleanStr(cueId, 80);
        delete persisted.cueOverrides[id];
        save();
        const isActive = scheduleState.current?.id === id || scheduleState.next?.id === id;
        if (isEnabled()) {
            publishFeedAndSync({ forceSync: isActive, skipDelay: true });
        }
        broadcastToOverlays('ontime-update', getStatus());
        return getState();
    }

    function createStarterLineupSet({ peopleSetId, systemsSetId = '', setId = 'lineup', name = 'Marathon Lineup' } = {}) {
        if (!variablesStore) throw new Error('Variables store is not available');
        const sets = variablesStore.listSets();
        const people = sets.find(s => s.id === peopleSetId);
        if (!people) throw new Error(`People Variable Set "${peopleSetId}" not found`);
        const linkedSystemsId = cleanStr(systemsSetId, 80)
            || persisted.catalogLinks.find(l => l.kind === 'systems' && l.setId)?.setId
            || '';
        const systemsSet = linkedSystemsId ? sets.find(s => s.id === linkedSystemsId) : null;
        const fm = normalizeFieldMap(persisted.config.fieldMap);

        const cleanSetId = cleanStr(setId, 40).toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'lineup';
        const fields = [
            { key: 'game', label: 'Game Title', type: 'text' },
            systemsSet
                ? { key: 'system_original', label: 'System (Original)', type: 'ref', targetSet: systemsSet.id }
                : { key: 'system_original', label: 'System (Original)', type: 'text' },
            systemsSet
                ? { key: 'system_tech', label: 'System (Tech)', type: 'ref', targetSet: systemsSet.id }
                : { key: 'system_tech', label: 'System (Tech)', type: 'text' },
            { key: 'estimate', label: 'Estimate', type: 'text' },
            { key: 'player_1', label: 'Player 1', type: 'ref', targetSet: people.id },
            { key: 'player_2', label: 'Player 2', type: 'ref', targetSet: people.id },
            { key: 'player_3', label: 'Player 3', type: 'ref', targetSet: people.id },
            { key: 'player_4', label: 'Player 4', type: 'ref', targetSet: people.id },
            { key: 'commentator_1', label: 'Commentator 1', type: 'ref', targetSet: people.id },
            { key: 'commentator_2', label: 'Commentator 2', type: 'ref', targetSet: people.id },
            { key: 'host_1', label: 'Host 1', type: 'ref', targetSet: people.id },
            { key: 'host_2', label: 'Host 2', type: 'ref', targetSet: people.id }
        ];
        const createdSet = variablesStore.upsertSet(cleanSetId, {
            name: cleanStr(name, 60) || 'Marathon Lineup',
            slotsCount: 2,
            slotNames: ['Now', 'Next'],
            fields,
            roster: [
                { id: 'now', label: 'Current Run', enabled: true, values: {} },
                { id: 'next', label: 'Up Next', enabled: true, values: {} }
            ],
            slots: ['now', 'next']
        });

        const starterRule = normalizeMappingRule({
            id: `starter_${cleanSetId}`,
            name: `${createdSet.name} (Now & Next)`,
            enabled: true,
            targetMode: 'linked',
            targetSetId: createdSet.id,
            nowEntryId: 'now',
            nextEntryId: 'next',
            syncNext: true,
            fields: [
                { roleKey: 'game', ontimeField: fm.title || 'title', targetField: 'game', kind: 'text' },
                { roleKey: 'system_original', ontimeField: fm.system || 'System_Original', targetField: 'system_original', kind: systemsSet ? 'ref' : 'text' },
                { roleKey: 'system_tech', ontimeField: fm.systemTech || 'System_Tech', targetField: 'system_tech', kind: systemsSet ? 'ref' : 'text' },
                { roleKey: 'estimate', ontimeField: 'estimate', targetField: 'estimate', kind: 'text' },
                { roleKey: 'player_1', ontimeField: 'Player_1', targetField: 'player_1', kind: 'ref' },
                { roleKey: 'player_2', ontimeField: 'Player_2', targetField: 'player_2', kind: 'ref' },
                { roleKey: 'player_3', ontimeField: 'Player_3', targetField: 'player_3', kind: 'ref' },
                { roleKey: 'player_4', ontimeField: 'Player_4', targetField: 'player_4', kind: 'ref' },
                { roleKey: 'commentator_1', ontimeField: 'Commentator_1', targetField: 'commentator_1', kind: 'ref' },
                { roleKey: 'commentator_2', ontimeField: 'Commentator_2', targetField: 'commentator_2', kind: 'ref' },
                { roleKey: 'host_1', ontimeField: 'Host_1', targetField: 'host_1', kind: 'ref' },
                { roleKey: 'host_2', ontimeField: 'Host_2', targetField: 'host_2', kind: 'ref' }
            ]
        });

        const nextMappings = persisted.mappings.filter(m => m.targetSetId !== createdSet.id);
        nextMappings.unshift(starterRule);
        persisted = normalizePersistedState({
            ...persisted,
            config: { ...persisted.config, peopleSetId: persisted.config.peopleSetId || people.id },
            mappings: nextMappings
        });
        save();
        if (isEnabled() && scheduleState.current) {
            publishFeedAndSync({ forceSync: true, skipDelay: true });
        }
        return { set: createdSet, state: getState() };
    }

    async function validateRundown({ lookupTwitch = false } = {}) {
        const sets = typeof variablesStore?.listSets === 'function' ? variablesStore.listSets() : [];
        const setsById = new Map(sets.map(s => [s.id, s]));
        const effectiveLinks = getEffectiveLinks(sets, setsById);
        const events = (scheduleState.allEvents || []).filter(e => !e.isBreak);
        const issues = [];
        let matchedRoles = 0;
        let unmatchedRoles = 0;

        for (const ev of events) {
            for (const rule of persisted.mappings) {
                if (!rule.enabled) continue;
                const targetSet = setsById.get(rule.targetSetId);
                if (!targetSet) continue;
                for (const f of rule.fields) {
                    if (f.kind !== 'ref') continue;
                    const schemaField = (targetSet.fields || []).find(sf => sf.key === f.targetField);
                    const catalogSetId = rule.targetMode === 'linked' ? (schemaField?.targetSet || targetSet.id) : targetSet.id;
                    const resolved = resolveEventFieldValue(ev, { ...f, _catalogSetId: catalogSetId }, setsById, effectiveLinks);
                    if (!resolved.raw) continue;
                    if (resolved.matched) {
                        matchedRoles += 1;
                    } else {
                        unmatchedRoles += 1;
                        issues.push({
                            cueId: ev.id,
                            cueTitle: ev.title,
                            roleKey: f.roleKey,
                            rawValue: resolved.raw,
                            targetSetId: catalogSetId,
                            message: resolved.warning || `Unmatched "${resolved.raw}"`
                        });
                    }
                }
            }
        }

        const twitchReport = twitchChannelService
            ? await twitchChannelService.validateItems(events, { lookupTwitch })
            : null;

        return {
            totalEvents: events.length,
            matchedRoles,
            unmatchedRoles,
            issues,
            twitch: twitchReport
        };
    }

    async function refreshNow() {
        if (!isEnabled()) return getState();
        const generation = connectionGeneration;
        await fetchRundown({ force: true });
        if (!disposed && isEnabled() && generation === connectionGeneration) recomputeFromCache({ forceSync: false, skipDelay: true });
        return getState();
    }

    function resyncActiveCue() {
        if (!isEnabled()) throw new Error('Ontime integration is disabled');
        publishFeedAndSync({ forceSync: true, skipDelay: true });
        return getState();
    }

    // Testing/embedded injection helper (allows pushing mock Ontime rundown + runtime without live socket)
    function ingestSnapshot({ rundown = undefined, runtime = undefined, nowMs = Date.now(), forceSync = false, skipDelay = false } = {}) {
        if (rundown !== undefined) {
            rundownCache = rundown;
            lastRundownAt = nowMs;
        }
        if (runtime !== undefined) {
            runtimeCache = runtime && typeof runtime === 'object' ? { ...runtime } : {};
        }
        return recomputeFromCache({ forceSync, skipDelay, nowMs });
    }

    load();

    return {
        start: () => syncEnabledState(),
        syncEnabledState,
        getRundown,
        disconnect,
        getStatus,
        getState,
        updateConfig,
        setMappings,
        setCatalogLinks,
        deleteCatalogLink,
        setCatalogAlias,
        deleteCatalogAlias,
        createCatalogEntry,
        setCueOverride,
        deleteCueOverride,
        setPersonAlias,
        deletePersonAlias,
        onVariablesChanged,
        onGameMetadataChanged,
        createStarterLineupSet,
        validateRundown,
        refreshNow,
        resyncActiveCue,
        ingestSnapshot,
        reload: () => {
            load();
            if (isEnabled()) recomputeFromCache({ skipDelay: true });
            return getState();
        },
        destroy: () => {
            disposed = true;
            disconnect({ clearFeed: false });
        }
    };
}

module.exports = {
    createOntimeService,
    DEFAULT_CONFIG,
    normalizePersistedState,
    matchEntryInSet
};
