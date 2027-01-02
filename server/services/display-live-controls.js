// Live controls for Display Library kinds whose values live in Variables, Variable Sets or Timers.
// Nothing is stored here: reads resolve the current source and writes go through its owning service.
const { resolveCounterRows } = require('../../shared/display-counter.cjs');
const { resolveMeterRows } = require('../../shared/display-meter.cjs');
const { resolveTickerItems } = require('../../shared/display-ticker.cjs');
const { normalizeLeaderboard, normalizeKpiStrip } = require('../../shared/display-competition.cjs');
const { filterSetEntriesByScope } = require('../../shared/display-source.cjs');
const { trackerMax } = require('../../shared/variable-links.cjs');

const MAX_LIST_ITEMS = 200;
const NUMERIC_TYPES = ['number', 'counter'];
const DURATION_KEYS = ['durationMs', 'days', 'hours', 'minutes', 'seconds'];
const LIVE_ACTIONS = {
    counter: ['step', 'set', 'reset'],
    meter: ['step', 'set', 'full', 'zero', 'reset'],
    leaderboard: ['step', 'set', 'reset'],
    'kpi-strip': ['step', 'set', 'reset'],
    inventory: ['toggle', 'set', 'step', 'reset'],
    badge: ['next', 'prev', 'assign', 'clear'],
    ticker: ['add', 'remove', 'clear'],
    countdown: ['start', 'pause', 'resume', 'toggle', 'reset', 'add', 'subtract', 'set']
};

const text = value => String(value ?? '').trim();
const isBlank = value => text(value) === '';
const isTrue = value => ['1', 'true', 'yes', 'on'].includes(text(value).toLowerCase());
const isNumeric = item => NUMERIC_TYPES.includes(item?.type);

function finite(value, name) {
    const number = Number(value);
    if (isBlank(value) || typeof value === 'boolean' || !Number.isFinite(number)) throw new Error(`${name} must be a number`);
    return number;
}

function pick(items, selector, noun, ids = item => [item.id]) {
    const wanted = text(selector);
    const exact = items.find(item => ids(item).includes(wanted));
    if (exact) return exact;
    const lower = wanted.toLowerCase();
    const named = items.filter(item => text(item.label).toLowerCase() === lower);
    if (named.length > 1) throw new Error(`More than one ${noun} is labelled "${wanted}"; use its ID`);
    if (!named.length) throw new Error(`${noun[0].toUpperCase()}${noun.slice(1)} "${wanted}" not found`);
    return named[0];
}

module.exports = function createDisplayLiveControls({ getVariables = () => null, getTimers = () => null, getScheduleRundown = () => null } = {}) {
    const variables = () => {
        const service = getVariables();
        if (!service) throw new Error('Variables are unavailable');
        return service;
    };
    const timers = () => {
        const service = getTimers();
        if (!service) throw new Error('Timers are unavailable');
        return service;
    };
    const status = () => ({ customVars: variables().list(), variableSets: variables().listSets() });
    const findSet = id => variables().listSets().find(set => set.id === id) || null;
    const requireSet = (id, missing) => {
        if (!id) throw new Error(missing);
        const set = findSet(id);
        if (!set) throw new Error(`Variable Set "${id}" not found`);
        return set;
    };
    const variableProblem = name => {
        if (!name) return 'No variable is bound';
        const variable = variables().list().find(item => item.name === name);
        if (!variable) return `Variable "${name}" not found`;
        if (variable.setId) return `"${name}" is read-only here because it comes from Variable Set "${variable.setId}"`;
        if (!isNumeric(variable)) return `"${name}" is not a Number variable`;
        return '';
    };

    function changeVariable(name, action, payload) {
        const problem = variableProblem(name);
        if (problem) throw new Error(problem);
        if (action === 'reset') variables().change(name, 'reset');
        else if (action === 'set') variables().change(name, 'set', finite(payload.value, 'value'));
        else variables().change(name, 'increment', isBlank(payload.delta) ? undefined : finite(payload.delta, 'delta'));
    }

    function numericField(set, key) {
        const field = (set.fields || []).find(item => item.key === key);
        if (!field) throw new Error(key ? `Field "${key}" not found in Variable Set "${set.id}"` : `Variable Set "${set.id}" has no numeric field`);
        if (!isNumeric(field)) throw new Error(`Field "${key}" is not numeric`);
        return field;
    }

    function changeEntries(setId, fieldKey, entryIds, action, payload) {
        const set = requireSet(setId, 'No Variable Set is bound');
        const field = numericField(set, fieldKey);
        if (action === 'step') {
            const delta = isBlank(payload.delta) ? undefined : finite(payload.delta, 'delta');
            variables().mutateEntry(set.id, 'step', { entry: entryIds[0], field: field.key, delta });
            return;
        }
        const raw = action === 'reset' ? Number(field.min ?? 0) : finite(payload.value, 'value');
        const value = String(Math.min(field.max ?? Infinity, Math.max(field.min ?? -Infinity, raw)));
        const targets = new Set(entryIds);
        // One roster write keeps a multi-row reset to a single save and broadcast.
        const roster = globalThis.structuredClone(set.roster);
        for (const entry of roster) if (targets.has(entry.id)) entry.values = { ...entry.values, [field.key]: value };
        variables().upsertSet(set.id, { roster });
    }

    function selectTargets(items, selector, action, payload, noun, ids) {
        if (!items.length) throw new Error(`This display has no ${noun} to control`);
        if (!isBlank(selector)) return [pick(items, selector, noun, ids)];
        if (action === 'reset' && isTrue(payload.all)) return items;
        if (items.length === 1) return items;
        throw new Error(`Choose a ${noun}${action === 'reset' ? ' or pass all=1' : ''}`);
    }

    const resolveRows = display => (display.kind === 'meter' ? resolveMeterRows : resolveCounterRows)(display, {}, status());
    const numericRows = {
        state(display) {
            return { rows: resolveRows(display).map(row => ({
                id: row.kind === 'variable' ? row.variableName : row.entryId,
                label: row.label,
                source: row.kind,
                value: row.value,
                min: row.min,
                max: row.max,
                cap: row.cap,
                ...(display.kind === 'meter' ? { percent: Math.round(row.pct) } : {}),
                writable: row.kind === 'variable'
                    ? !variableProblem(row.variableName)
                    : isNumeric(findSet(row.setId)?.fields?.find(field => field.key === row.valueField))
            })) };
        },
        apply(display, action, payload) {
            const rows = selectTargets(resolveRows(display), payload.row, action, payload, 'row', row => [row.variableName, row.entryId].filter(Boolean));
            const change = action === 'full' || action === 'zero' ? 'set' : action;
            const values = action === 'full' ? { value: rows[0].cap } : action === 'zero' ? { value: 0 } : payload;
            const names = rows.filter(row => row.kind === 'variable').map(row => row.variableName);
            const problem = names.map(variableProblem).find(Boolean);
            if (problem) throw new Error(problem);
            for (const name of names) changeVariable(name, change, values);
            const entries = rows.filter(row => row.kind === 'set-entry');
            if (entries.length) changeEntries(entries[0].setId, entries[0].valueField, entries.map(row => row.entryId), change, values);
        }
    };

    function leaderboardSource(display) {
        const cfg = normalizeLeaderboard(display.leaderboard);
        const set = cfg.setId ? findSet(cfg.setId) : null;
        const field = cfg.scoreField || (set?.fields || []).find(isNumeric)?.key || '';
        const ranked = filterSetEntriesByScope(set, cfg.rowScope, {}, variables().listSets());
        return { cfg, set, field, ranked };
    }
    const leaderboard = {
        state(display) {
            const { cfg, set, field, ranked } = leaderboardSource(display);
            const rows = ranked.map(entry => ({ id: entry.id, label: entry.label || entry.id, score: Number(entry.values?.[field]) || 0 }))
                .sort((a, b) => (cfg.sortDir === 'asc' ? a.score - b.score : b.score - a.score));
            return { setId: set?.id || '', field, rows: rows.slice(0, cfg.maxRows).map((row, index) => ({ rank: index + 1, ...row })) };
        },
        apply(display, action, payload) {
            const { cfg, field, ranked } = leaderboardSource(display);
            const set = requireSet(cfg.setId, 'No Variable Set is bound to this leaderboard');
            // Entries outside the visible ranks can still be scored so they can climb into view.
            const pool = isBlank(payload.entry) ? ranked : set.roster || [];
            const targets = selectTargets(pool, payload.entry, action, payload, 'entry');
            changeEntries(set.id, field, targets.map(entry => entry.id), action, payload);
        }
    };

    const kpiStrip = {
        state(display) {
            const all = variables().list();
            return { items: normalizeKpiStrip(display.kpiStrip).items.map(item => {
                const base = { id: item.id, label: item.label, sourceType: item.sourceType };
                if (item.sourceType === 'variable') {
                    const variable = all.find(entry => entry.name === item.variableName);
                    return { ...base, variableName: item.variableName, value: variable?.value ?? null, writable: !variableProblem(item.variableName) };
                }
                if (item.sourceType === 'timer') {
                    const service = getTimers();
                    const timer = item.timerId ? service?.getTimer(item.timerId) : null;
                    const snapshot = timer ? service.buildTimerSnapshot(timer) : null;
                    return { ...base, timerId: item.timerId, value: snapshot?.formattedRemaining ?? snapshot?.formattedElapsed ?? null, writable: false };
                }
                return { ...base, value: item.valueTemplate, writable: false };
            }) };
        },
        apply(display, action, payload) {
            const items = normalizeKpiStrip(display.kpiStrip).items;
            const pool = isBlank(payload.item) ? items.filter(item => item.sourceType === 'variable' && !variableProblem(item.variableName)) : items;
            const targets = selectTargets(pool, payload.item, action, payload, 'item', item => [item.id]);
            for (const item of targets) {
                if (item.sourceType !== 'variable') throw new Error(`"${item.label}" is read-only because its source is a ${item.sourceType}`);
            }
            for (const name of new Set(targets.map(item => item.variableName))) changeVariable(name, action, payload);
        }
    };

    function inventorySource(display) {
        const catalog = display.catalogId ? findSet(display.catalogId) : null;
        const placed = new Set((display.sections || []).flatMap(section => (section.items || []).map(item => item.itemId)));
        const items = (catalog?.roster || []).filter(entry => placed.has(entry.id)).map(entry => ({
            id: entry.id,
            label: text(entry.values?.[display.labelField || 'name']) || entry.label || entry.id,
            entry
        }));
        const trackers = catalog ? variables().listSets().flatMap(set => (set.fields || [])
            .filter(field => field.type === 'checklist' && field.targetSet === catalog.id)
            .map(field => ({ set, field }))) : [];
        return { catalog, items, trackers };
    }
    function inventoryOwner(trackers, payload) {
        const matches = trackers.filter(({ set, field }) => (isBlank(payload.set) || set.id === text(payload.set))
            && (isBlank(payload.field) || field.key === text(payload.field)));
        if (!matches.length) throw new Error('No matching Tracker field is linked to this catalog');
        if (matches.length > 1) {
            throw new Error(`Choose a tracker with set and field: ${matches.map(({ set, field }) => `${set.id}.${field.key}`).join(', ')}`);
        }
        const { set, field } = matches[0];
        if (!isBlank(payload.owner)) return { set, field, owner: pick(set.roster || [], payload.owner, 'owner') };
        const slot = resolveSlot(set, payload.slot);
        const ownerId = set.slotsCount > 0 ? set.slots?.[slot - 1] : set.activeEntry;
        const owner = (set.roster || []).find(entry => entry.id === ownerId);
        if (!owner) throw new Error(`Choose an owner; Variable Set "${set.id}" has no live entry${set.slotsCount > 0 ? ` in slot ${slot}` : ''}`);
        return { set, field, owner };
    }
    const inventory = {
        state(display, payload) {
            const { catalog, items, trackers } = inventorySource(display);
            let selected = null;
            if (trackers.length) try { selected = inventoryOwner(trackers, payload); } catch { /* No single live owner; levels stay null. */ }
            const levels = selected?.owner.values?.[selected.field.key] || {};
            return {
                mode: trackers.length ? 'tracker' : 'catalog',
                catalogId: catalog?.id || '',
                setId: selected?.set.id || '',
                field: selected?.field.key || '',
                owner: selected?.owner.id || '',
                trackers: trackers.map(({ set, field }) => ({ setId: set.id, field: field.key })),
                items: items.map(({ id, label, entry }) => ({
                    id,
                    label,
                    level: trackers.length ? (selected ? Number(levels[id]) || 0 : null) : Number(entry.enabled !== false),
                    maxLevel: trackers.length ? (selected ? trackerMax(selected.field, entry) : null) : 1
                }))
            };
        },
        apply(display, action, payload) {
            const { catalog, items, trackers } = inventorySource(display);
            if (!catalog) requireSet(display.catalogId, 'No catalog Variable Set is bound to this inventory');
            if (!trackers.length) {
                if (action === 'step' || action === 'reset') throw new Error(`"${action}" needs a Tracker field linked to this catalog; only toggle and set are available`);
                const [item] = selectTargets(items, payload.item, action, payload, 'item');
                if (action === 'toggle') variables().toggleSetEntry(catalog.id, item.id);
                else {
                    if (!['0', '1', 'true', 'false'].includes(text(payload.value))) throw new Error('value must be 0 or 1 when the catalog has no Tracker field');
                    variables().toggleSetEntry(catalog.id, item.id, isTrue(payload.value));
                }
                return;
            }
            const { set, field, owner } = inventoryOwner(trackers, payload);
            const options = { entry: owner.id, field: field.key };
            if (action === 'reset') {
                variables().resetChecklist(set.id, options);
                return;
            }
            const [item] = selectTargets(items, payload.item, action, payload, 'item');
            options.target = item.id;
            if (action === 'toggle') variables().toggleChecklist(set.id, options);
            else if (action === 'step') variables().stepChecklist(set.id, { ...options, delta: isBlank(payload.delta) ? 1 : finite(payload.delta, 'delta') });
            else variables().setChecklist(set.id, { ...options, value: payload.value });
        }
    };

    // Returns a 1-based slot. Unknown names are rejected because the store would fall back to slot 1.
    function resolveSlot(set, raw) {
        const wanted = text(raw) || '1';
        if (!(set.slotsCount > 0)) {
            if (wanted !== '1') throw new Error(`Variable Set "${set.id}" has one active entry, not slots`);
            return 1;
        }
        const named = (set.slotNames || []).findIndex(name => name && name.toLowerCase() === wanted.toLowerCase());
        const slot = named >= 0 ? named + 1 : Number(wanted);
        if (!Number.isInteger(slot) || slot < 1 || slot > set.slotsCount) throw new Error(`Slot must be 1..${set.slotsCount}`);
        return slot;
    }
    const badge = {
        state(display) {
            const set = display.catalogId ? findSet(display.catalogId) : null;
            const ids = !set ? [] : set.slotsCount > 0 ? Array.from({ length: set.slotsCount }, (_, i) => set.slots?.[i] || '') : [set.activeEntry || ''];
            return { setId: set?.id || '', slots: ids.map((id, index) => {
                const entry = (set.roster || []).find(item => item.id === id);
                return { slot: index + 1, name: set.slotNames?.[index] || '', entry: entry?.id || '', label: entry?.label || '' };
            }) };
        },
        apply(display, action, payload) {
            const set = requireSet(display.catalogId, 'No Variable Set is bound to this badge');
            const slot = resolveSlot(set, payload.slot);
            if (action === 'clear') variables().clearSetSlot(set.id, slot);
            else if (action === 'assign') {
                if (isBlank(payload.entry)) throw new Error('Choose an entry');
                variables().assignSetSlot(set.id, slot, pick(set.roster || [], payload.entry, 'entry').id);
            } else {
                if (!(set.roster || []).some(entry => entry.enabled !== false)) throw new Error(`Variable Set "${set.id}" has no enabled entries`);
                variables().cycleSetSlot(set.id, slot, action === 'next' ? 1 : -1);
            }
        }
    };

    const tickerList = cfg => (cfg.sourceMode === 'list'
        ? variables().list().find(item => item.name === cfg.listVariable && item.type === 'list' && !item.setId) : null);
    const ticker = {
        state(display) {
            const cfg = display.ticker || {};
            const list = tickerList(cfg);
            const items = list ? list.items || [] : resolveTickerItems(display, {}, { ...status(), scheduleRundown: getScheduleRundown() }).map(item => item.text);
            return {
                sourceMode: cfg.sourceMode || 'list',
                variableName: cfg.sourceMode === 'list' ? cfg.listVariable || '' : '',
                writable: Boolean(list),
                items: items.map((item, index) => ({ index, text: String(item) }))
            };
        },
        apply(display, action, payload) {
            const cfg = display.ticker || {};
            if (cfg.sourceMode !== 'list') throw new Error(`This ticker is read-only because its headlines come from ${cfg.sourceMode === 'set' ? 'a Variable Set' : 'the schedule'}`);
            if (!cfg.listVariable) throw new Error('No List variable is bound to this ticker');
            const list = tickerList(cfg);
            if (!list) throw new Error(`List variable "${cfg.listVariable}" not found`);
            let items = [...(list.items || [])];
            if (action === 'add') {
                const line = text(payload.text);
                if (!line) throw new Error('text is required');
                if (items.length >= MAX_LIST_ITEMS) throw new Error(`A List variable holds up to ${MAX_LIST_ITEMS} items`);
                items.push(line);
            } else if (action === 'remove') {
                const index = finite(payload.index, 'index');
                if (!Number.isInteger(index) || index < 0 || index >= items.length) throw new Error(`No headline at index ${index}`);
                if (!isBlank(payload.text) && text(items[index]) !== text(payload.text)) throw new Error('Headlines changed; refresh and try again');
                items.splice(index, 1);
            } else items = [];
            variables().set(list.name, { type: 'list', items });
        }
    };

    const countdown = {
        state(display) {
            const timerId = display.countdown?.timerId || '';
            const service = getTimers();
            const timer = timerId ? service?.getTimer(timerId) : null;
            if (!timer) return { timerId, timer: null };
            const snapshot = service.buildTimerSnapshot(timer);
            return { timerId, timer: {
                label: snapshot.label,
                kind: snapshot.kind,
                state: snapshot.state,
                remainingMs: snapshot.remainingMs ?? null,
                totalMs: snapshot.totalMs ?? null,
                formatted: snapshot.formattedRemaining ?? snapshot.formattedElapsed
            } };
        },
        apply(display, action, payload) {
            const timerId = display.countdown?.timerId || '';
            if (!timerId) throw new Error('No timer is bound to this countdown');
            const timer = timers().getTimer(timerId);
            if (!timer) throw new Error(`Timer "${timerId}" not found`);
            if (timer.kind !== 'countdown') throw new Error(`Timer "${timerId}" is a stopwatch, not a countdown`);
            const durations = {};
            for (const key of DURATION_KEYS) {
                if (isBlank(payload[key])) continue;
                durations[key] = finite(payload[key], key);
                if (durations[key] < 0) throw new Error(`${key} must not be negative`);
            }
            let control = { add: 'add_time', subtract: 'subtract_time', set: 'set_time' }[action] || action;
            // An idle timer may hold an adjusted time; resume keeps it, while start restores the full duration.
            if (action === 'toggle') control = timer.state === 'running' ? 'pause' : timer.state === 'completed' ? 'start' : 'resume';
            timers().applyTimerControl(timer, control, durations);
        }
    };

    const handlers = {
        counter: numericRows, meter: numericRows, leaderboard, 'kpi-strip': kpiStrip, inventory, badge, ticker, countdown
    };

    return {
        supports: kind => Object.hasOwn(handlers, kind),
        getState: (display, payload = {}) => handlers[display.kind].state(display, payload),
        apply(display, action, payload = {}) {
            const actions = LIVE_ACTIONS[display.kind];
            if (!actions.includes(action)) throw new Error(`Unsupported action "${action}" for ${display.kind}. Use ${actions.join(', ')}`);
            handlers[display.kind].apply(display, action, payload);
            return handlers[display.kind].state(display, payload);
        }
    };
};
