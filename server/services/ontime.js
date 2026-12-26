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
const { mapOntimeSchedule, getCustomValue, normalizeFilterRules, discoverOntimeFields } = require('./ontime-schedule');

const DEFAULT_CONFIG = Object.freeze({
    url: 'http://localhost:4001',
    authToken: '',
    timeZone: '',
    peopleSetId: '',
    filterField: 'System_Original',
    filterContains: 'Break',
    filters: [{ field: 'System_Original', contains: 'Break' }],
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
    const targetMode = raw.targetMode === 'slots' ? 'slots' : 'linked';
    const fields = Array.isArray(raw.fields)
        ? raw.fields
            .filter(f => f && (f.ontimeField || f.roleKey))
            .map(f => ({
                roleKey: cleanStr(f.roleKey || f.targetField || f.ontimeField, 60),
                ontimeField: cleanStr(f.ontimeField || f.roleKey, 80),
                targetField: cleanStr(f.targetField || f.roleKey, 60),
                kind: f.kind === 'text' ? 'text' : 'ref',
                slot: Number.isFinite(Number(f.slot)) ? Math.max(1, Math.min(24, Number(f.slot))) : 0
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
        syncNext: raw.syncNext !== false,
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
            cueOverrides[id] = {
                roles,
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
    return {
        config: {
            url: normalizeBaseUrl(cfg.url ?? DEFAULT_CONFIG.url),
            authToken: cleanStr(cfg.authToken ?? '', 256),
            timeZone: cleanStr(cfg.timeZone ?? '', 64),
            peopleSetId: cleanStr(cfg.peopleSetId ?? '', 80),
            filters,
            filterField: filters[0]?.field || 'System_Original',
            filterContains: filters[0]?.contains || '',
            overlayDelaySeconds: Math.max(0, Math.min(120, Number(cfg.overlayDelaySeconds) || 0)),
            autoAssignEnabled: cfg.autoAssignEnabled !== undefined ? Boolean(cfg.autoAssignEnabled) : true
        },
        mappings,
        cueOverrides,
        personAliases
    };
}

function matchEntryInSet(setObj, rawValue) {
    if (!setObj || !Array.isArray(setObj.roster)) return null;
    const str = cleanStr(rawValue, 160);
    if (!str) return null;
    const lower = str.toLowerCase();
    const slug = lower.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    const enabled = setObj.roster.filter(e => e && e.enabled !== false);
    // 1. Exact ID or slug
    let hit = enabled.find(e => e.id === str || e.id.toLowerCase() === lower || (slug && e.id === slug));
    if (hit) return hit;
    // 2. Exact label (case-insensitive)
    hit = enabled.find(e => String(e.label || '').trim().toLowerCase() === lower);
    if (hit) return hit;
    // 3. Any text field exact match (e.g. Display Name / Volunteer ID / alias)
    hit = enabled.find(e => Object.values(e.values || {}).some(v => typeof v === 'string' && v.trim().toLowerCase() === lower));
    return hit || null;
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
    let lastAppliedCueKey = '';
    let pendingCueKey = '';
    let lastWarnings = [];
    let syncingVariables = false;
    let disposed = false;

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
        clearTimers();
        if (ws) {
            try { ws.removeAllListeners?.(); ws.close(); } catch { /* ignore */ }
            ws = null;
        }
        connected = false;
        pendingCueKey = '';
        if (clearFeed) {
            scheduleFeed?.clear('ontime');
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

    function matchPersonWithAliases(rawName, targetSet) {
        const clean = cleanStr(rawName, 160);
        if (!clean || !targetSet) return { entry: null, via: '' };
        const alias = persisted.personAliases[clean.toLowerCase()];
        if (alias?.entryId) {
            const byAlias = (targetSet.roster || []).find(e => e && e.enabled !== false && e.id === alias.entryId);
            if (byAlias) return { entry: byAlias, via: 'alias' };
        }
        const direct = matchEntryInSet(targetSet, clean);
        if (direct) return { entry: direct, via: 'match' };
        return { entry: null, via: '' };
    }

    function resolveEventFieldValue(event, fieldDef, setsById) {
        if (!event) return { value: '', raw: '', matched: true, overridden: false };
        const override = persisted.cueOverrides[event.id];
        const hasOverride = Boolean(override?.roles && Object.prototype.hasOwnProperty.call(override.roles, fieldDef.roleKey));
        const rawText = hasOverride ? override.roles[fieldDef.roleKey] : getCustomValue(event, fieldDef.ontimeField);
        if (fieldDef.kind === 'text') {
            if (fieldDef.ontimeField === 'title') return { value: hasOverride ? rawText : (event.title || ''), raw: event.title || '', matched: true, overridden: hasOverride };
            if (fieldDef.ontimeField === 'estimate') return { value: hasOverride ? rawText : (event.estimate || ''), raw: event.estimate || '', matched: true, overridden: hasOverride };
            return { value: rawText, raw: rawText, matched: true, overridden: hasOverride };
        }
        // ref kind: resolve entry ID in target catalog (checking global personAliases + direct match)
        if (!rawText) return { value: '', raw: '', matched: true, overridden: hasOverride };
        const targetSet = setsById.get(fieldDef._catalogSetId);
        if (!targetSet) return { value: '', raw: rawText, matched: false, overridden: hasOverride, warning: `Target set "${fieldDef._catalogSetId}" not found` };
        const { entry: hit } = matchPersonWithAliases(rawText, targetSet);
        if (hit) return { value: hit.id, label: hit.label, raw: rawText, matched: true, overridden: hasOverride };
        return { value: '', raw: rawText, matched: false, overridden: hasOverride, warning: `Unmatched "${rawText}" for ${fieldDef.roleKey} in set "${targetSet.name || targetSet.id}"` };
    }

    function enrichEventWithOverrides(event, setsById, peopleSet = null) {
        if (!event) return null;
        const override = persisted.cueOverrides[event.id];
        const ovRoles = override?.roles || {};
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

        const resolveSlotList = (prefix, maxCount, rawArr) => {
            const outNames = [];
            const meta = {};
            for (let i = 1; i <= maxCount; i++) {
                const roleKey = `${prefix}_${i}`;
                const customKey = `${prefix[0].toUpperCase()}${prefix.slice(1)}_${i}`;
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
                const { entry, via } = matchPersonWithAliases(rawName, peopleSet);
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

        return {
            ...event,
            rawPlayers: [...(event.players || [])],
            rawCommentators: [...(event.commentators || [])],
            rawHosts: [...(event.hosts || [])],
            players: playersRes.outNames,
            commentators: commRes.outNames,
            hosts: hostsRes.outNames,
            resolvedRoles: { ...playersRes.meta, ...commRes.meta, ...hostsRes.meta }
        };
    }

    function buildPeopleAudit(events, peopleSet) {
        const byLower = new Map();
        const roleFieldNames = [
            'Player_1', 'Player_2', 'Player_3', 'Player_4', 'Player_5',
            'Commentator_1', 'Commentator_2', 'Commentator_3',
            'Host_1', 'Host_2'
        ];
        for (const rule of persisted.mappings) {
            if (!rule.enabled) continue;
            for (const f of (rule.fields || [])) {
                if (f.kind === 'ref' && f.ontimeField && !roleFieldNames.includes(f.ontimeField)) {
                    roleFieldNames.push(f.ontimeField);
                }
            }
        }
        for (const ev of (events || [])) {
            if (!ev || ev.isBreak) continue;
            const seenInCue = new Set();
            const collectName = raw => {
                const name = cleanStr(raw, 120);
                if (!name) return;
                const key = name.toLowerCase();
                if (!byLower.has(key)) {
                    byLower.set(key, { rawName: name, cueCount: 0, sampleCues: [] });
                }
                if (!seenInCue.has(key)) {
                    seenInCue.add(key);
                    const rec = byLower.get(key);
                    rec.cueCount += 1;
                    if (ev.title && rec.sampleCues.length < 3) rec.sampleCues.push(ev.title);
                }
            };
            for (const fieldName of roleFieldNames) collectName(getCustomValue(ev, fieldName));
            for (const name of (ev.rawPlayers || ev.players || [])) collectName(name);
            for (const name of (ev.rawCommentators || ev.commentators || [])) collectName(name);
            for (const name of (ev.rawHosts || ev.hosts || [])) collectName(name);
        }

        const items = [];
        for (const rec of byLower.values()) {
            const { entry, via } = matchPersonWithAliases(rec.rawName, peopleSet);
            const status = !peopleSet ? 'unlinked' : (entry ? (via === 'alias' ? 'aliased' : 'matched') : 'unmatched');
            items.push({
                rawName: rec.rawName,
                cueCount: rec.cueCount,
                sampleCues: rec.sampleCues,
                status,
                matchedEntryId: entry?.id || '',
                matchedLabel: entry ? (entry.label || entry.id) : '',
                matchedVia: via
            });
        }
        const rank = s => (s === 'unmatched' ? 0 : s === 'aliased' ? 1 : 2);
        items.sort((a, b) => rank(a.status) - rank(b.status) || b.cueCount - a.cueCount || a.rawName.localeCompare(b.rawName));
        return {
            peopleSetId: peopleSet?.id || '',
            peopleSetName: peopleSet ? (peopleSet.name || peopleSet.id) : '',
            totalNames: items.length,
            matchedCount: items.filter(i => i.status === 'matched').length,
            aliasedCount: items.filter(i => i.status === 'aliased').length,
            unmatchedCount: items.filter(i => i.status === 'unmatched').length,
            items
        };
    }

    function applyVariableSetMappings(currentEvent, nextEvent, { force = false } = {}) {
        if (!variablesStore || !isEnabled()) return { applied: false, warnings: [] };
        if (!force && !persisted.config.autoAssignEnabled) return { applied: false, skipped: 'auto-assign-off', warnings: [] };
        const sets = typeof variablesStore.listSets === 'function' ? variablesStore.listSets() : [];
        const setsById = new Map(sets.map(s => [s.id, s]));
        const warnings = [];
        let appliedCount = 0;
        syncingVariables = true;
        try {
            for (const rule of persisted.mappings) {
                if (!rule.enabled) continue;
                const targetSet = setsById.get(rule.targetSetId);
                if (!targetSet) {
                    warnings.push(`Mapping "${rule.name}": Variable Set "${rule.targetSetId}" not found.`);
                    continue;
                }

                if (rule.targetMode === 'linked') {
                    const applyEntry = (entryId, eventObj, slotNum) => {
                        if (!eventObj) return;
                        const patch = {};
                        for (const f of rule.fields) {
                            const schemaField = (targetSet.fields || []).find(sf => sf.key === f.targetField);
                            const catalogSetId = schemaField?.targetSet || targetSet.id;
                            const resolved = resolveEventFieldValue(eventObj, { ...f, _catalogSetId: catalogSetId }, setsById);
                            if (!resolved.matched && resolved.warning) warnings.push(`${eventObj.title || eventObj.id}: ${resolved.warning}`);
                            patch[f.targetField] = resolved.value;
                        }
                        const existing = (targetSet.roster || []).find(e => e.id === entryId);
                        if (existing) {
                            variablesStore.mutateEntry(targetSet.id, 'update', {
                                entry: entryId,
                                patch: { label: eventObj.title || existing.label, values: patch }
                            });
                        } else {
                            const nextRoster = [...(targetSet.roster || []), {
                                id: entryId,
                                label: eventObj.title || entryId,
                                enabled: true,
                                values: patch
                            }];
                            variablesStore.upsertSet(targetSet.id, { roster: nextRoster });
                        }
                        if ((targetSet.slotsCount || 0) >= slotNum) {
                            try { variablesStore.assignSetSlot(targetSet.id, slotNum, entryId); } catch { /* ignore */ }
                        }
                        appliedCount += 1;
                    };

                    if (currentEvent) applyEntry(rule.nowEntryId || 'now', currentEvent, 1);
                    if (rule.syncNext && nextEvent) applyEntry(rule.nextEntryId || 'next', nextEvent, 2);
                } else if (rule.targetMode === 'slots' && currentEvent) {
                    for (const f of rule.fields) {
                        if (!f.slot || f.slot > (targetSet.slotsCount || 0)) continue;
                        const resolved = resolveEventFieldValue(currentEvent, { ...f, _catalogSetId: targetSet.id }, setsById);
                        if (!resolved.matched && resolved.warning) warnings.push(`${currentEvent.title || currentEvent.id}: ${resolved.warning}`);
                        try {
                            if (resolved.value) variablesStore.assignSetSlot(targetSet.id, f.slot, resolved.value);
                            else variablesStore.clearSetSlot(targetSet.id, f.slot);
                            appliedCount += 1;
                        } catch (err) {
                            warnings.push(err.message);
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
        const peopleSet = resolvePeopleSet(sets, setsById);

        const enrichedCurrent = enrichEventWithOverrides(scheduleState.current, setsById, peopleSet);
        const enrichedNext = enrichEventWithOverrides(scheduleState.next, setsById, peopleSet);
        const enrichedUpcoming = (scheduleState.upcoming || []).map(ev => enrichEventWithOverrides(ev, setsById, peopleSet));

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
                current: scheduleFeed.getSnapshot().current,
                next: enrichedNext,
                upcoming: enrichedUpcoming
            });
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
            current: enrichedCurrent,
            next: enrichedNext,
            upcoming: enrichedUpcoming
        });

        if (forceSync || cueChanged) {
            lastAppliedCueKey = cueKey;
            applyVariableSetMappings(enrichedCurrent, enrichedNext, { force: forceSync });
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
            filterContains: persisted.config.filterContains
        });
        return publishFeedAndSync({ forceSync, skipDelay });
    }

    async function fetchRundown({ force = false } = {}) {
        if (!isEnabled()) return null;
        const now = Date.now();
        if (!force && rundownCache && (now - lastRundownAt) < 30000) return rundownCache;
        try {
            const url = `${normalizeBaseUrl(persisted.config.url)}/data/rundowns/current`;
            const res = await doFetch(url, {
                headers: buildHeaders(),
                signal: AbortSignal.timeout(8000)
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            rundownCache = data;
            lastRundownAt = Date.now();
            lastError = '';
            return data;
        } catch (err) {
            lastError = `Rundown fetch failed: ${err.message}`;
            warn('[Ontime]', lastError);
            return rundownCache;
        }
    }

    async function handleRuntimePayload(payload) {
        if (!payload || typeof payload !== 'object') return;
        const prevEventId = runtimeCache?.eventNow?.id || '';
        runtimeCache = { ...runtimeCache, ...payload };
        const nextEventId = runtimeCache?.eventNow?.id || '';
        const needRundown = !rundownCache || (nextEventId && nextEventId !== prevEventId) || (Date.now() - lastRundownAt) > 30000;
        if (needRundown) await fetchRundown({ force: nextEventId !== prevEventId });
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
            void fetchRundown({ force: true }).then(() => recomputeFromCache());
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
                    void fetchRundown({ force: true }).then(() => recomputeFromCache());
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
            if (!ws) connect();
        } else {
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

    function getState() {
        const sets = typeof variablesStore?.listSets === 'function' ? variablesStore.listSets() : [];
        const setsById = new Map(sets.map(s => [s.id, s]));
        const peopleSet = resolvePeopleSet(sets, setsById);
        const allEnriched = (scheduleState.allEvents || []).map(e => enrichEventWithOverrides(e, setsById, peopleSet));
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
            cueOverrides: persisted.cueOverrides,
            personAliases: persisted.personAliases,
            peopleAudit: buildPeopleAudit(allEnriched, peopleSet),
            availableFields: discoverOntimeFields(rundownCache),
            schedule: {
                current: enrichEventWithOverrides(scheduleState.current, setsById, peopleSet),
                next: enrichEventWithOverrides(scheduleState.next, setsById, peopleSet),
                upcoming: (scheduleState.upcoming || []).map(e => enrichEventWithOverrides(e, setsById, peopleSet)),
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
        persisted = normalizePersistedState({ ...persisted, config: nextCfg });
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
        persisted = normalizePersistedState({ ...persisted, mappings: Array.isArray(mappings) ? mappings : [] });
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
        const prev = persisted.cueOverrides[id] || { roles: {}, notes: '' };
        const roles = { ...prev.roles };
        if (override.roles && typeof override.roles === 'object') {
            for (const [k, v] of Object.entries(override.roles)) {
                const ck = cleanStr(k, 60);
                if (!ck) continue;
                const cv = cleanStr(v, 120);
                if (cv === '__reset__') delete roles[ck];
                else roles[ck] = cv;
            }
        }
        if (Object.keys(roles).length === 0 && !cleanStr(override.notes ?? prev.notes, 200)) {
            delete persisted.cueOverrides[id];
        } else {
            persisted.cueOverrides[id] = {
                roles,
                notes: override.notes !== undefined ? cleanStr(override.notes, 200) : (prev.notes || ''),
                updatedAt: Date.now()
            };
        }
        save();
        // If this cue is active right now, sync immediately!
        const isActive = scheduleState.current?.id === id || scheduleState.next?.id === id;
        if (isEnabled()) {
            publishFeedAndSync({ forceSync: isActive, skipDelay: true });
        }
        broadcastToOverlays('ontime-update', getStatus());
        return getState();
    }

    function setPersonAlias(rawName, entryId) {
        const cleanRaw = cleanStr(rawName, 120);
        if (!cleanRaw) throw new Error('Ontime person name is required');
        const key = cleanRaw.toLowerCase();
        const cleanEntry = cleanStr(entryId, 120);
        if (!cleanEntry) {
            delete persisted.personAliases[key];
        } else {
            persisted.personAliases[key] = {
                rawName: cleanRaw,
                entryId: cleanEntry,
                updatedAt: Date.now()
            };
        }
        save();
        if (isEnabled()) {
            publishFeedAndSync({ forceSync: true, skipDelay: true });
        }
        broadcastToOverlays('ontime-update', getStatus());
        return getState();
    }

    function deletePersonAlias(rawName) {
        return setPersonAlias(rawName, '');
    }

    function onVariablesChanged() {
        if (syncingVariables || disposed || !isEnabled()) return;
        if (!scheduleState.allEvents?.length) return;
        publishFeedAndSync({ forceSync: false, skipDelay: true });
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

    function createStarterLineupSet({ peopleSetId, setId = 'lineup', name = 'Marathon Lineup' } = {}) {
        if (!variablesStore) throw new Error('Variables store is not available');
        const sets = variablesStore.listSets();
        const people = sets.find(s => s.id === peopleSetId);
        if (!people) throw new Error(`People Variable Set "${peopleSetId}" not found`);

        const cleanSetId = cleanStr(setId, 40).toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'lineup';
        const fields = [
            { key: 'game', label: 'Game Title', type: 'text' },
            { key: 'system_original', label: 'System (Original)', type: 'text' },
            { key: 'system_tech', label: 'System (Tech)', type: 'text' },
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
                { roleKey: 'game', ontimeField: 'title', targetField: 'game', kind: 'text' },
                { roleKey: 'system_original', ontimeField: 'System_Original', targetField: 'system_original', kind: 'text' },
                { roleKey: 'system_tech', ontimeField: 'System_Tech', targetField: 'system_tech', kind: 'text' },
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
                    const resolved = resolveEventFieldValue(ev, { ...f, _catalogSetId: catalogSetId }, setsById);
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
        await fetchRundown({ force: true });
        recomputeFromCache({ forceSync: false, skipDelay: true });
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
        disconnect,
        getStatus,
        getState,
        updateConfig,
        setMappings,
        setCueOverride,
        deleteCueOverride,
        setPersonAlias,
        deletePersonAlias,
        onVariablesChanged,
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
