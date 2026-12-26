'use strict';

/**
 * Pure Ontime rundown & relative-time calculation helpers.
 *
 * Faithfully preserves real-world marathon scheduling semantics:
 *  - Delay block propagation & skipped cue handling
 *  - linkStart chaining across events and breaks
 *  - Multi-day dayOffset midnight rollovers (>= 86,400,000 ms)
 *  - Break / non-game filtering with promote-next-to-current during breaks
 *  - Frozen countdownReference when paused/stopped vs. live countdown when playing
 */

const DAY_MS = 86400000;

function cleanStr(val, max = 200) {
    return String(val ?? '').trim().slice(0, max);
}

function getMidnightEpochMs(nowMs = Date.now(), timeZone = '') {
    const date = new Date(nowMs);
    if (!timeZone) {
        return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    }
    try {
        const fmt = new Intl.DateTimeFormat('en-US', {
            timeZone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false
        });
        const parts = Object.fromEntries(fmt.formatToParts(date).map(p => [p.type, p.value]));
        const h = Number(parts.hour) % 24;
        const m = Number(parts.minute) || 0;
        const s = Number(parts.second) || 0;
        const elapsedTodayMs = ((h * 3600) + (m * 60) + s) * 1000 + date.getMilliseconds();
        return nowMs - elapsedTodayMs;
    } catch {
        return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    }
}

function extractOrderedEntries(rundown) {
    if (!rundown) return [];
    if (Array.isArray(rundown)) return rundown.filter(Boolean);
    const entries = rundown.entries && typeof rundown.entries === 'object' ? rundown.entries : {};
    if (Array.isArray(rundown.order) && rundown.order.length) {
        return rundown.order.map(id => entries[id]).filter(Boolean);
    }
    return Object.values(entries).filter(Boolean);
}

function getCustomValue(event, fieldName) {
    if (!event || !fieldName) return '';
    const custom = event.custom && typeof event.custom === 'object' ? event.custom : {};
    if (Object.prototype.hasOwnProperty.call(custom, fieldName)) return cleanStr(custom[fieldName], 200);
    const lower = String(fieldName).toLowerCase();
    for (const [k, v] of Object.entries(custom)) {
        if (k.toLowerCase() === lower) return cleanStr(v, 200);
    }
    if (Object.prototype.hasOwnProperty.call(event, fieldName)) return cleanStr(event[fieldName], 200);
    return '';
}

function collectRoleNames(event, prefix, maxCount = 5) {
    const out = [];
    for (let i = 1; i <= maxCount; i++) {
        const val = getCustomValue(event, `${prefix}_${i}`);
        if (val) out.push(val);
    }
    if (!out.length) {
        const plural = getCustomValue(event, `${prefix}s`) || getCustomValue(event, prefix);
        if (plural) {
            for (const part of plural.split(/[,;&]+/)) {
                const s = cleanStr(part, 80);
                if (s) out.push(s);
            }
        }
    }
    return out;
}

function normalizeFilterRules(filters, fallbackField = 'System_Original', fallbackContains = 'Break') {
    if (Array.isArray(filters)) {
        return filters
            .filter(r => r && typeof r === 'object')
            .map(r => ({
                field: cleanStr(r.field, 60) || 'title',
                contains: cleanStr(r.contains, 200)
            }))
            .filter(r => r.field && r.contains)
            .slice(0, 20);
    }
    const field = cleanStr(fallbackField, 60) || 'System_Original';
    const contains = cleanStr(fallbackContains, 200);
    return contains ? [{ field, contains }] : [];
}

function isFilteredEvent(event, filtersOrField = 'System_Original', legacyContains = 'Break') {
    const rules = Array.isArray(filtersOrField)
        ? filtersOrField
        : normalizeFilterRules(null, filtersOrField, legacyContains);
    for (const rule of rules) {
        const terms = String(rule?.contains || '')
            .split(',')
            .map(t => t.trim().toLowerCase())
            .filter(Boolean);
        if (!terms.length) continue;
        const fieldVal = getCustomValue(event, rule.field).toLowerCase();
        if (fieldVal && terms.some(term => fieldVal.includes(term))) return true;
    }
    return false;
}

const isFilteredBreakEvent = isFilteredEvent;

function discoverOntimeFields(rundown) {
    const builtIns = ['title', 'estimate', 'cue', 'note'];
    const customSet = new Set();
    for (const entry of extractOrderedEntries(rundown)) {
        if (!entry || typeof entry !== 'object') continue;
        if (entry.custom && typeof entry.custom === 'object') {
            for (const key of Object.keys(entry.custom)) {
                const k = cleanStr(key, 80);
                if (k) customSet.add(k);
            }
        }
    }
    return {
        builtIns,
        custom: [...customSet].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
        all: [...builtIns, ...[...customSet].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))]
    };
}

function formatDurationEstimate(ms) {
    const totalSec = Math.max(0, Math.round((Number(ms) || 0) / 1000));
    if (!totalSec) return '';
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const pad = n => String(n).padStart(2, '0');
    if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
    return `${pad(m)}:${pad(s)}`;
}

function normalizeOntimeEvent(event, { expectedStartMs = null, expectedEndMs = null, isBreak = false, isUpNext = false } = {}) {
    const custom = event.custom && typeof event.custom === 'object' ? { ...event.custom } : {};
    const durationMs = Number.isFinite(Number(event.duration)) ? Math.max(0, Number(event.duration)) : 0;
    const system = getCustomValue(event, 'System_Original') || getCustomValue(event, 'System');
    const systemTech = getCustomValue(event, 'System_Tech');
    const year = getCustomValue(event, 'Release_Year') || getCustomValue(event, 'Year');
    const category = getCustomValue(event, 'Category') || getCustomValue(event, 'Game_Type') || cleanStr(event.note, 120);
    return {
        id: cleanStr(event.id, 80),
        cue: cleanStr(event.cue, 40),
        title: cleanStr(event.title, 160),
        subtitle: category,
        category,
        system,
        systemTech,
        year,
        players: collectRoleNames(event, 'Player', 5),
        commentators: collectRoleNames(event, 'Commentator', 3),
        hosts: collectRoleNames(event, 'Host', 2),
        durationMs,
        estimate: formatDurationEstimate(durationMs),
        timeStartMs: Number.isFinite(Number(event.timeStart)) ? Number(event.timeStart) : 0,
        timeEndMs: Number.isFinite(Number(event.timeEnd)) ? Number(event.timeEnd) : 0,
        dayOffset: Math.max(0, Number(event.dayOffset) || 0),
        expectedStartMs,
        expectedEndMs,
        timeIso: expectedStartMs ? new Date(expectedStartMs).toISOString() : '',
        isBreak,
        isUpNext,
        skip: Boolean(event.skip),
        custom
    };
}

/**
 * Computes normalized current/next/upcoming schedule data from an Ontime rundown
 * and live runtime payload.
 */
function mapOntimeSchedule(rundown, runtime = {}, options = {}) {
    const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
    const timeZone = cleanStr(options.timeZone, 64);
    const filterField = cleanStr(options.filterField, 60) || 'System_Original';
    const filterContains = options.filterContains !== undefined ? String(options.filterContains) : 'Break';
    const filterRules = normalizeFilterRules(options.filters, filterField, filterContains);

    const timer = runtime?.timer && typeof runtime.timer === 'object' ? runtime.timer : {};
    const playback = cleanStr(timer.playback || runtime?.playback, 24).toLowerCase();
    const eventNowRaw = runtime?.eventNow && typeof runtime.eventNow === 'object' ? runtime.eventNow : null;
    const eventNextRaw = runtime?.eventNext && typeof runtime.eventNext === 'object' ? runtime.eventNext : null;
    const activeId = cleanStr(eventNowRaw?.id || runtime?.currentId, 80);

    const expectedFinishRel = Number.isFinite(Number(timer.expectedFinish)) && Number(timer.expectedFinish) > 0
        ? Number(timer.expectedFinish)
        : null;
    const timerCurrent = Number.isFinite(Number(timer.current)) ? Number(timer.current) : null;
    const countdownActive = playback === 'play' && expectedFinishRel !== null;

    const midnightMs = getMidnightEpochMs(nowMs, timeZone);
    const entries = extractOrderedEntries(rundown);

    // Build chronological timeline with delay propagation, linkStart chaining, and midnight rollovers
    let accumulatedDelay = 0;
    let currentDayOffset = 0;
    let lastTimeOfDay = -1;
    let prevEndTotalMs = null;

    const enrichedEvents = [];
    for (const entry of entries) {
        if (!entry || typeof entry !== 'object') continue;
        if (entry.type === 'delay') {
            accumulatedDelay += Number(entry.duration) || 0;
            continue;
        }
        if (entry.type && entry.type !== 'event') continue;
        if (entry.skip) continue;

        const rawStart = Number(entry.timeStart) || 0;
        const duration = Math.max(0, Number(entry.duration) || 0);
        const explicitDayOffset = Number.isFinite(Number(entry.dayOffset)) ? Math.max(0, Number(entry.dayOffset)) : null;

        let expectedStartRel;
        if (entry.linkStart && prevEndTotalMs !== null) {
            expectedStartRel = prevEndTotalMs;
        } else {
            if (explicitDayOffset !== null) {
                currentDayOffset = Math.max(currentDayOffset, explicitDayOffset);
            } else if (lastTimeOfDay >= 0 && rawStart < lastTimeOfDay) {
                currentDayOffset += 1;
            }
            lastTimeOfDay = rawStart;
            expectedStartRel = (currentDayOffset * DAY_MS) + rawStart + accumulatedDelay;
        }

        // Advance dayOffset if chained start rolled past midnight
        const computedDay = Math.floor(expectedStartRel / DAY_MS);
        if (computedDay > currentDayOffset) currentDayOffset = computedDay;

        const expectedEndRel = expectedStartRel + duration;
        prevEndTotalMs = expectedEndRel;

        const isBreak = isFilteredEvent(entry, filterRules);
        enrichedEvents.push({
            raw: entry,
            id: cleanStr(entry.id, 80),
            expectedStartRel,
            expectedEndRel,
            duration,
            isBreak
        });
    }

    // Anchor live runtime offset when Ontime reports active event + expectedFinish
    let liveOffsetMs = 0;
    const activeIdx = activeId ? enrichedEvents.findIndex(e => e.id === activeId) : -1;
    let countdownReference = nowMs;

    if (activeIdx >= 0) {
        const activeEvt = enrichedEvents[activeIdx];
        const activeStartDayOffset = Math.floor(activeEvt.expectedStartRel / DAY_MS);
        if (expectedFinishRel !== null) {
            // Ontime timer.expectedFinish is ms since midnight; align to active event's day
            let expectedFinishAbsRel = (activeStartDayOffset * DAY_MS) + expectedFinishRel;
            if (expectedFinishAbsRel + (DAY_MS / 2) < activeEvt.expectedEndRel) {
                expectedFinishAbsRel += DAY_MS;
            }
            liveOffsetMs = expectedFinishAbsRel - activeEvt.expectedEndRel;
        } else if (timerCurrent !== null && !countdownActive) {
            // Frozen reference anchored at current event start + elapsed (or start if remaining == duration)
            const elapsedInCue = Math.max(0, activeEvt.duration - Math.max(0, timerCurrent));
            countdownReference = midnightMs + activeEvt.expectedStartRel + elapsedInCue;
        } else if (!countdownActive) {
            countdownReference = midnightMs + activeEvt.expectedStartRel;
        }
    } else if (!countdownActive && enrichedEvents.length) {
        countdownReference = midnightMs + enrichedEvents[0].expectedStartRel;
    }

    const toItem = (evt, extra = {}) => normalizeOntimeEvent(evt.raw, {
        expectedStartMs: midnightMs + evt.expectedStartRel + liveOffsetMs,
        expectedEndMs: midnightMs + evt.expectedEndRel + liveOffsetMs,
        isBreak: evt.isBreak,
        ...extra
    });

    const allEvents = enrichedEvents.map(evt => toItem(evt));
    let rawCurrent = null;
    let displayCurrent = null;
    let upcoming = [];

    if (activeIdx >= 0) {
        rawCurrent = allEvents[activeIdx];
        const afterActive = allEvents.slice(activeIdx + 1).filter(e => !e.isBreak);
        if (rawCurrent.isBreak) {
            // Promote first non-break upcoming cue to displayCurrent ("Up Next")
            if (afterActive.length) {
                displayCurrent = { ...afterActive[0], isUpNext: true };
                upcoming = afterActive.slice(1);
            } else {
                displayCurrent = rawCurrent;
                upcoming = [];
            }
        } else {
            displayCurrent = rawCurrent;
            upcoming = afterActive;
        }
    } else if (eventNowRaw && eventNowRaw.id) {
        const fallbackBreak = isFilteredEvent(eventNowRaw, filterRules);
        rawCurrent = normalizeOntimeEvent(eventNowRaw, { isBreak: fallbackBreak });
        displayCurrent = rawCurrent;
        upcoming = allEvents.filter(e => !e.isBreak && e.id !== rawCurrent.id);
    } else {
        // Nothing running yet — show non-break schedule from start
        const nonBreaks = allEvents.filter(e => !e.isBreak);
        if (eventNextRaw && eventNextRaw.id) {
            const nextIdx = nonBreaks.findIndex(e => e.id === cleanStr(eventNextRaw.id, 80));
            if (nextIdx >= 0) {
                displayCurrent = { ...nonBreaks[nextIdx], isUpNext: true };
                upcoming = nonBreaks.slice(nextIdx + 1);
            } else {
                displayCurrent = nonBreaks[0] ? { ...nonBreaks[0], isUpNext: true } : null;
                upcoming = nonBreaks.slice(1);
            }
        } else {
            displayCurrent = nonBreaks[0] ? { ...nonBreaks[0], isUpNext: true } : null;
            upcoming = nonBreaks.slice(1);
        }
    }

    const timeRemainingMs = timerCurrent !== null ? Math.max(0, timerCurrent) : (displayCurrent?.durationMs || 0);
    const totalDelayMs = accumulatedDelay + liveOffsetMs;

    return {
        playback,
        countdownActive,
        countdownReference,
        delayMs: totalDelayMs,
        timeRemainingMs,
        rawCurrent,
        current: displayCurrent,
        next: upcoming[0] || null,
        upcoming,
        allEvents
    };
}

module.exports = {
    DAY_MS,
    getMidnightEpochMs,
    extractOrderedEntries,
    getCustomValue,
    collectRoleNames,
    normalizeFilterRules,
    isFilteredEvent,
    isFilteredBreakEvent,
    discoverOntimeFields,
    formatDurationEstimate,
    normalizeOntimeEvent,
    mapOntimeSchedule
};
