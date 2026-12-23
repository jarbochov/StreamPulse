function expression(value) {
    return String(value ?? '').replace(/^var:([a-z0-9_.-]+)(?:\|(.*))?$/i, (_, key, fallback) =>
        `{{${key.startsWith('var.') ? key : `var.${key}`}${fallback === undefined ? '' : `|${fallback}`}}}`);
}

export function resolveCreditVariable(value, status = {}, values = {}) {
    const shared = window.OverlayShared;
    const compact = /^var:([a-z0-9_.-]+)(?:\|(.*))?$/i.exec(String(value));
    if (compact) {
        const found = values[compact[1]] ?? values[`var.${compact[1]}`];
        if (found !== undefined && found !== null && found !== '') return String(found);
    }
    const text = expression(value);
    if (shared?.expandVariables) {
        if (/\|(?:lighten|darken|alpha|opacity|hue|saturate|desaturate|mix|contrast)(?::|\||\}\})/i.test(text)) {
            return shared.resolveColorToken(text, status, {});
        }
        const legacy = text.replace(/\{\{\s*(set\.[^|}]+)(?:\|([^}]*))?\s*\}\}/g,
            (_, key, fallback = '') => String(values[key] ?? fallback));
        return shared.expandVariables(legacy, status, {}, false);
    }
    return text.replace(/\{\{\s*([^|}]+?)(?:\|([^}]*))?\s*\}\}/g,
        (_, key, fallback = '') => String(values[key] ?? values[key.replace(/^var\./, '')] ?? fallback));
}

export function createCreditSuiteVariableFeed({ getProject, onChange = () => {}, live = true }) {
    let status = {};
    let values = {};
    let timer = 0;
    let pending = null;
    let destroyed = false;
    let expressions = [];
    let signature = '';
    let ticks = 0;
    let tickingExpressions = [];
    let expressionKey = '';
    let liveExpressions = '';
    const resolved = new Map();

    const resolve = value => {
        if (resolved.size >= 2048 && !resolved.has(value)) resolved.delete(resolved.keys().next().value);
        if (!resolved.has(value)) resolved.set(value, resolveCreditVariable(value, status, values));
        return resolved.get(value);
    };
    function notify() {
        const next = JSON.stringify(expressions.map(resolve));
        if (signature === next) return;
        signature = next;
        onChange();
    }
    function setPayload(payload) {
        resolved.clear();
        status = {
            ...status,
            customVars: payload.variables || status.customVars || [],
            variableSets: payload.sets || status.variableSets || [],
            modules: {
                ...status.modules,
                variableSets: payload.variableSetsEnabled !== false,
                variableSettings: payload.variableSettingsEnabled !== false
            }
        };
        values = payload.values || values;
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
                await window.OverlayShared?.loadLiveExtras?.(status, [{ content: raw }]);
                resolved.clear();
                if (!destroyed) notify();
            } catch { /* Optional data sources retain their last good values. */ }
        })().finally(() => { pending = null; });
        return pending;
    }
    function configure() {
        expressions = window.StreamPulseCreditSuiteEngine.variableExpressions(getProject() || {});
        const key = JSON.stringify(expressions);
        if (key !== expressionKey) { resolved.clear(); expressionKey = key; }
        clearInterval(timer);
        timer = 0;
        const shared = window.OverlayShared;
        const dependencies = window.StreamPulseCreditSuiteEngine.expressionDependencies(expressions, status.customVars);
        const referenced = expressions.map((value, index) => [value, dependencies[index]]);
        liveExpressions = dependencies.join(' ');
        tickingExpressions = referenced.filter(([, text]) => shared?.hasTicking(text)).map(([value]) => value);
        const builtin = referenced.some(([, text]) => /\{\{\s*(?!var[.:])[a-z]/i.test(text));
        if (builtin && live && !document.hidden) {
            timer = setInterval(() => {
                if (document.hidden || destroyed) return;
                if (++ticks % 5 === 0) refresh();
                if (tickingExpressions.length) {
                    tickingExpressions.forEach(value => resolved.delete(value));
                    notify();
                }
            }, 1000);
            refresh();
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
            if (!destroyed) { notify(); configure(); }
        } else if (/(?:-update|-snapshot)$/.test(message.type || '') && expressions.length) {
            // Status fetches are coalesced; never poll unreferenced live domains.
            const domain = String(message.type).split('-')[0];
            if (expressions.some(value => value.includes(`${domain}.`))) await refresh();
        }
    }
    const onVisible = () => {
        if (document.hidden) { clearInterval(timer); timer = 0; }
        else { configure(); refresh(); }
    };
    document.addEventListener('visibilitychange', onVisible);
    return {
        resolve, setPayload, configure, refresh, handleMessage,
        getStatus: () => status,
        destroy() {
            destroyed = true;
            clearInterval(timer);
            document.removeEventListener('visibilitychange', onVisible);
        }
    };
}
