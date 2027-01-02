function expression(value) {
    return String(value ?? '').replace(/^var:([a-z0-9_.-]+)(?:\|(.*))?$/i, (_, key, fallback) =>
        `{{${key.startsWith('var.') ? key : `var.${key}`}${fallback === undefined ? '' : `|${fallback}`}}}`);
}

function buildValuesMap(payload = {}) {
    const out = {};
    if (payload?.values && typeof payload.values === 'object') {
        for (const [k, val] of Object.entries(payload.values)) {
            out[k] = val ?? '';
            out[`var.${k}`] = val ?? '';
        }
    }
    const list = Array.isArray(payload?.variables) ? payload.variables : Object.values(payload?.variables || {});
    for (const v of list) {
        if (!v) continue;
        const key = v.key || v.name;
        if (!key) continue;
        const val = v.value ?? '';
        out[key] = val;
        out[`var.${key}`] = val;
        if (v.name && v.name !== key) {
            out[v.name] = val;
            out[`var.${v.name}`] = val;
        }
    }
    const sets = Array.isArray(payload?.sets) ? payload.sets : Object.values(payload?.sets || {});
    for (const s of sets) {
        if (!s?.id) continue;
        const roster = Array.isArray(s.roster) ? s.roster : (Array.isArray(s.entries) ? s.entries : []);
        const slot0 = s.slots?.[0];
        const activeId = typeof slot0 === 'string' ? slot0 : (slot0?.entryId || s.activeEntry || '');
        const entry = roster.find(e => e.id === activeId) || roster[0];
        if (entry?.values) {
            for (const [k, val] of Object.entries(entry.values)) {
                out[`set.${s.id}.${k}`] = val;
            }
        }
        if (entry?.label) out[`set.${s.id}.label`] = entry.label;
    }
    return out;
}

const WS_DOMAIN_PREFIXES = {
    'game-plan': ['plan.'],
    timers: ['timer.'],
    goals: ['goal.'],
    weather: ['weather.'],
    music: ['music.'],
    chat: ['chat.', 'stream.'],
    stream: ['stream.'],
    status: ['stream.', 'music.', 'weather.', 'goal.', 'timer.', 'plan.', 'chat.']
};

export function resolveCreditVariable(value, status = {}, values = {}) {
    const shared = window.OverlayShared;
    const text = expression(value);
    if (shared?.expandVariables) {
        if (/\|(?:lighten|darken|alpha|opacity|hue|saturate|desaturate|mix|contrast)(?::|\||\}\})/i.test(text)) {
            return shared.resolveColorToken(text, status, {});
        }
        const legacy = text.replace(/\{\{\s*(set\.[^|}]+)(?:\|([^}]*))?\s*\}\}/g,
            (_, key, fallback = '') => String(values[key] ?? fallback));
        const expanded = shared.expandVariables(legacy, status, {}, false);
        if (expanded !== '' || !/^var:([a-z0-9_.-]+)$/i.test(String(value))) return expanded;
        const compactKey = String(value).slice(4);
        const fallbackVal = values[compactKey] ?? values[`var.${compactKey}`];
        return fallbackVal !== undefined && fallbackVal !== null ? String(fallbackVal) : '';
    }
    const compact = /^var:([a-z0-9_.-]+)(?:\|(.*))?$/i.exec(String(value));
    if (compact) {
        const found = values[compact[1]] ?? values[`var.${compact[1]}`];
        if (found !== undefined && found !== null && found !== '') return String(found);
    }
    return text.replace(/\{\{\s*([^|}]+?)(?:\|([^}]*))?\s*\}\}/g,
        (_, key, fallback = '') => String(values[key] ?? values[key.replace(/^var\./, '')] ?? fallback));
}

export function createCreditSuiteVariableFeed({ getProject, onChange = () => {}, live = true }) {
    let status = {};
    let values = {};
    let timer = 0;
    let timerIntervalMs = 0;
    let pending = null;
    let destroyed = false;
    let expressions = [];
    let signature = '';
    let ticks = 0;
    let tickingExpressions = [];
    let expressionKey = '';
    let liveExpressions = '';
    let hasBuiltin = false;
    let builtinLoaded = false;
    let nativeElements = [];
    let nativeKey = '';
    const resolved = new Map();

    const resolve = value => {
        if (resolved.size >= 2048 && !resolved.has(value)) resolved.delete(resolved.keys().next().value);
        if (!resolved.has(value)) resolved.set(value, resolveCreditVariable(value, status, values));
        return resolved.get(value);
    };
    function notify(force = false) {
        const next = JSON.stringify(expressions.map(resolve));
        if (!force && signature === next) return;
        signature = next;
        onChange();
    }
    function setPayload(payload) {
        resolved.clear();
        const nextVars = payload?.variables ?? status.customVars ?? [];
        const nextSets = payload?.sets ?? status.variableSets ?? [];
        status = {
            ...status,
            customVars: nextVars,
            variableSets: nextSets,
            modules: {
                ...status.modules,
                variableSets: payload?.variableSetsEnabled !== false,
                variableSettings: payload?.variableSettingsEnabled !== false
            }
        };
        values = buildValuesMap({
            variables: nextVars,
            sets: nextSets,
            values: payload?.values
        });
    }
    async function refresh() {
        if (destroyed || document.hidden) return;
        if (pending) return pending;
        pending = (async () => {
            try {
                const response = await fetch('/api/status', { cache: 'no-store' });
                if (!response.ok || destroyed) return;
                const next = await response.json();
                if (destroyed) return;
                status = { ...status, ...next };
                const raw = liveExpressions || expressions.join(' ');
                await window.OverlayShared?.loadLiveExtras?.(status, [{ content: raw }, ...nativeElements]);
                builtinLoaded = true;
                resolved.clear();
                if (!destroyed) notify(nativeElements.length > 0);
            } catch { /* Optional data sources retain their last good values. */ }
        })().finally(() => { pending = null; });
        return pending;
    }
    function syncTimer(nextIntervalMs) {
        if (timer && timerIntervalMs === nextIntervalMs) return;
        clearInterval(timer);
        timer = 0;
        timerIntervalMs = 0;
        if (!nextIntervalMs || !live || document.hidden || destroyed) return;
        timerIntervalMs = nextIntervalMs;
        ticks = 0;
        timer = setInterval(() => {
            if (document.hidden || destroyed) return;
            if (nextIntervalMs >= 5000 || ++ticks % 5 === 0) refresh();
            if (tickingExpressions.length) {
                tickingExpressions.forEach(value => resolved.delete(value));
                notify();
            }
        }, nextIntervalMs);
    }
    function configure() {
        const project = getProject() || {};
        const projects = Array.isArray(project.projects) ? project.projects : [project];
        nativeElements = projects.flatMap(item => (item?.blocks || []).flatMap(block => block.nativeCanvas?.elements || []));
        const nextNativeKey = JSON.stringify(nativeElements);
        const nativeChanged = nextNativeKey !== nativeKey;
        nativeKey = nextNativeKey;
        expressions = window.StreamPulseCreditSuiteEngine.variableExpressions(project);
        const key = JSON.stringify(expressions);
        const keyChanged = key !== expressionKey;
        if (keyChanged) { resolved.clear(); expressionKey = key; }
        const shared = window.OverlayShared;
        const dependencies = window.StreamPulseCreditSuiteEngine.expressionDependencies(expressions, status.customVars);
        const referenced = expressions.map((value, index) => [value, dependencies[index]]);
        const nextLive = dependencies.join(' ');
        const liveChanged = nextLive !== liveExpressions;
        liveExpressions = nextLive;
        tickingExpressions = referenced.filter(([, text]) => shared?.hasTicking(text)).map(([value]) => value);
        const nextBuiltin = referenced.some(([, text]) => /\{\{\s*(?!var[.:])[a-z]/i.test(text));
        const nativeNeedsPolling = nativeElements.some(element =>
            ['data-display', 'game-list', 'poll', 'alert', 'speaker-badge'].includes(element.type));
        const needsRefresh = (nextBuiltin || nativeNeedsPolling) && (!builtinLoaded || liveChanged || nativeChanged);
        hasBuiltin = nextBuiltin || nativeNeedsPolling;
        if (hasBuiltin && live && !document.hidden) {
            syncTimer(tickingExpressions.length ? 1000 : 5000);
            if (needsRefresh) refresh();
        } else {
            syncTimer(0);
        }
        signature = JSON.stringify(expressions.map(resolve));
    }
    async function handleMessage(message) {
        if (message.type === 'variables-update') {
            if (message.data?.variables) setPayload(message.data);
            else {
                try {
                    const response = await fetch('/api/variables', { cache: 'no-store' });
                    if (response.ok && !destroyed) setPayload(await response.json());
                } catch { return; }
            }
            if (!destroyed) { notify(nativeElements.length > 0); configure(); }
        } else if (message.type === 'external-update' && message.data?.key) {
            const external = { ...(status.external || {}) };
            if (message.data.value === null) delete external[message.data.key];
            else external[message.data.key] = message.data.value;
            status = { ...status, external };
            resolved.clear();
            if (!destroyed) notify(nativeElements.length > 0);
        } else if (message.type === 'update' && hasBuiltin) {
            const hay = liveExpressions || expressions.join(' ');
            if (/\b(chatters|donors|donations|bits|cheerers|gifters|gift_subs|subscribers|subs|followers|raiders|raids)\./i.test(hay)) {
                await refresh();
            }
        } else if (/(?:-update|-snapshot)$/.test(message.type || '') && hasBuiltin) {
            const base = String(message.type).replace(/(?:-update|-snapshot)$/, '');
            const prefixes = WS_DOMAIN_PREFIXES[base] || [`${base.split('-')[0]}.`];
            const hay = liveExpressions || expressions.join(' ');
            const displayEvent = nativeElements.some(element => element.type === 'data-display') &&
                ['variable-displays', 'multiplayer-bingo', 'schedule-feed', 'poll-tournament'].includes(base);
            const planEvent = base === 'game-plan' && nativeElements.some(element => element.type === 'game-list');
            if (displayEvent || planEvent || prefixes.some(prefix => hay.includes(prefix))) await refresh();
        }
    }
    const onVisible = () => {
        if (document.hidden) { syncTimer(0); }
        else if (live && hasBuiltin) {
            syncTimer(tickingExpressions.length ? 1000 : 5000);
            refresh();
        }
    };
    document.addEventListener('visibilitychange', onVisible);
    return {
        resolve, setPayload, configure, refresh, handleMessage,
        getStatus: () => status,
        destroy() {
            destroyed = true;
            syncTimer(0);
            document.removeEventListener('visibilitychange', onVisible);
        }
    };
}
