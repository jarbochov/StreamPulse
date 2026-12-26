'use strict';

const STANDARD_FIELDS = [
    ['title', 'Title'], ['cue', 'Cue'], ['subtitle', 'Subtitle'], ['category', 'Category'],
    ['system', 'System'], ['systemTech', 'System tech'], ['year', 'Year'],
    ['estimate', 'Estimate'], ['players', 'Players'], ['hosts', 'Hosts'],
    ['commentators', 'Commentators'], ['tags', 'Tags'], ['coverArt', 'Cover art'],
    ['expectedStartMs', 'Expected start'], ['expectedEndMs', 'Expected end']
];
const scheduleCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const encode = value => encodeURIComponent(String(value || ''));
function decode(value) {
    try { return decodeURIComponent(value || ''); } catch { return ''; }
}

function scheduleFieldOptions(rundown = {}, sets = []) {
    rundown ||= {};
    const options = STANDARD_FIELDS.map(([key, label]) => [`schedule:standard:${key}`, label]);
    const events = Array.isArray(rundown.events) ? rundown.events : [];
    const custom = new Set(), roles = new Set(), catalogs = new Set(), catalogFields = new Map();
    for (const event of events) {
        Object.keys(event.custom || {}).forEach(key => custom.add(key));
        Object.keys(event.resolvedRoles || {}).forEach(key => roles.add(key));
        Object.entries(event.resolvedCatalogs || {}).forEach(([key, value]) => {
            if (value && !Array.isArray(value) && !('entryId' in value) && !('label' in value)) {
                if (!catalogFields.has(key)) catalogFields.set(key, new Set());
                Object.keys(value).forEach(field => catalogFields.get(key).add(field));
            } else catalogs.add(key);
        });
    }
    for (const key of [...custom].sort()) options.push([`schedule:custom:${encode(key)}`, `Custom: ${key}`]);
    const links = Array.isArray(rundown.catalogs) ? rundown.catalogs : [];
    const people = links.find(link => link.kind === 'people');
    const addLinked = (type, key, label, setId) => {
        options.push([`schedule:${type}:${encode(key)}:label`, `${label}: Name`]);
        const set = sets.find(item => item.id === setId);
        for (const field of set?.fields || []) {
            if (['ref', 'ref_list', 'checklist'].includes(field.type)) continue;
            options.push([`schedule:${type}:${encode(key)}:${encode(field.key)}`, `${label}: ${field.label || field.key}`]);
        }
    };
    for (const key of [...roles].sort()) addLinked('role', key, key, people?.setId);
    for (const key of [...catalogs].sort()) {
        const link = links.find(item => item.id === key);
        addLinked('catalog', key, link?.name || key, link?.setId);
    }
    for (const [key, fields] of catalogFields) {
        const link = links.find(item => item.id === key);
        for (const field of [...fields].sort()) addLinked('catalog', `${key}:${field}`, `${link?.name || key} / ${field}`, link?.setId);
    }
    for (const kind of ['games', 'systems']) {
        const link = links.find(item => item.kind === kind);
        if (link) addLinked('builtin', kind, link.name || kind, link.setId);
    }
    return options;
}

function scheduleRows(rundown = {}, feed = {}, range = 'current-upcoming', includeBreaks = false) {
    rundown ||= {};
    feed ||= {};
    const events = Array.isArray(rundown.events) ? rundown.events : [];
    const currentId = feed.provider === 'ontime' ? feed.current?.id : rundown.currentId;
    const index = events.findIndex(event => event.id === currentId);
    let rows = range === 'all' ? events : range === 'current'
        ? (index < 0 ? [] : [events[index]])
        : events.slice(Math.max(index, 0));
    if (!includeBreaks) rows = rows.filter(event => !event.isBreak);
    return rows;
}

function scheduleFieldValue(event, path, rundown = {}, sets = []) {
    rundown ||= {};
    const [, kind, encodedKey, encodedField] = String(path || '').split(':');
    const key = decode(encodedKey);
    if (kind === 'standard') {
        const value = event?.[key];
        if (key === 'expectedStartMs' || key === 'expectedEndMs') {
            return value ? new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
        }
        return Array.isArray(value) ? value.join(', ') : value ?? '';
    }
    if (kind === 'custom') return event?.custom?.[key] ?? '';
    const links = Array.isArray(rundown.catalogs) ? rundown.catalogs : [];
    const catalogKey = kind === 'catalog' ? links.find(item => item.id === key)?.id : null;
    const catalogLink = kind === 'catalog' && !catalogKey ? links.find(item => key.startsWith(`${item.id}:`)) : null;
    const link = kind === 'role' ? links.find(item => item.kind === 'people')
        : kind === 'builtin' ? links.find(item => item.kind === key)
            : links.find(item => item.id === key) || catalogLink;
    const meta = kind === 'role' ? event?.resolvedRoles?.[key]
        : kind === 'builtin' ? (key === 'games' ? event?.gameMeta : event?.systemMeta)
            : catalogLink ? event?.resolvedCatalogs?.[catalogLink.id]?.[key.slice(catalogLink.id.length + 1)]
                : event?.resolvedCatalogs?.[key];
    const field = decode(encodedField);
    const set = sets.find(item => item.id === link?.setId);
    return (Array.isArray(meta) ? meta : [meta]).filter(Boolean).map(item => {
        if (field === 'label') return item.label || item.raw || '';
        const entry = set?.roster?.find(candidate => candidate.id === item.entryId);
        return entry?.values?.[field] ?? '';
    }).filter(value => value !== '').join(', ');
}

function matchesScheduleFilters(event, filters, rundown, sets) {
    return (filters || []).every(filter => {
        const value = String(scheduleFieldValue(event, filter.field, rundown, sets)).trim().toLowerCase();
        const expected = String(filter.value ?? '').trim().toLowerCase();
        if (filter.op === 'empty') return !value.trim();
        if (filter.op === 'not_empty') return Boolean(value.trim());
        if (filter.op === 'equals') return value === expected;
        if (filter.op === 'not_equals') return value !== expected;
        if (filter.op === 'not_contains') return !value.includes(expected);
        if (filter.op === 'gt') return Number.isFinite(Number(value)) && Number.isFinite(Number(expected)) && Number(value) > Number(expected);
        if (filter.op === 'lt') return Number.isFinite(Number(value)) && Number.isFinite(Number(expected)) && Number(value) < Number(expected);
        return value.includes(expected);
    });
}

function sortScheduleRows(rows, field, direction, rundown, sets) {
    const timeField = ['schedule:standard:expectedStartMs', 'schedule:standard:expectedEndMs'].includes(field);
    const key = timeField ? field.slice('schedule:standard:'.length) : '';
    const value = event => {
        if (timeField) return event?.[key] != null && event[key] !== '' && Number.isFinite(Number(event[key])) ? Number(event[key]) : null;
        return String(scheduleFieldValue(event, field, rundown, sets));
    };
    const sign = direction === 'desc' ? -1 : 1;
    return [...rows].sort((a, b) => {
        const left = value(a), right = value(b);
        if (timeField && (left === null || right === null)) return left === right ? 0 : left === null ? 1 : -1;
        return sign * (typeof left === 'number' && typeof right === 'number'
            ? left - right : scheduleCollator.compare(String(left), String(right)));
    });
}

module.exports = { scheduleFieldOptions, scheduleRows, scheduleFieldValue, matchesScheduleFilters, sortScheduleRows };
