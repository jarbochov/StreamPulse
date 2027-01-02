'use strict';

const { normalizeCueAction } = require('../../shared/credit-suite-presentation.cjs');

const LOG_LIMIT = 50;

function normalizeBaseUrl(raw) {
    const s = String(raw || '').trim().replace(/\/+$/, '');
    if (!s) return 'http://127.0.0.1:8000';
    if (!/^https?:\/\//i.test(s)) return `http://${s}`;
    return s;
}

function parseCompanionLocation(raw) {
    const m = String(raw || '').trim().match(/^(\d+)\s*[/,:.-]\s*(\d+)\s*[/,:.-]\s*(\d+)$/);
    if (!m) return null;
    return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function matchesLifecycleEvent(when, eventType) {
    if (when === 'enter-forward') return eventType === 'enter-forward';
    if (when === 'enter-always') return eventType === 'enter-forward' || eventType === 'enter-back';
    if (when === 'return-back') return eventType === 'return-back' || eventType === 'enter-back';
    if (when === 'exit') return eventType === 'exit';
    return false;
}

function selectDueActions(actions = [], eventType = 'enter-forward') {
    if (!Array.isArray(actions) || !actions.length) return [];
    return actions
        .filter(act => act && act.enabled !== false && matchesLifecycleEvent(act.when || 'enter-forward', eventType))
        .map((act, i) => normalizeCueAction(act, i));
}

function describeCueAction(rawAction) {
    const action = normalizeCueAction(rawAction);
    if (action.name) return action.name;
    const c = action.config || {};
    switch (action.type) {
        case 'companion': {
            const loc = parseCompanionLocation(c.location) || [c.page, c.row, c.column];
            return `Companion ${loc.join('/')} (${c.pressType || 'press'})`;
        }
        case 'obs-layout':
            return `OBS Layout: ${c.layoutId || '(unset)'}`;
        case 'overlay-variant':
            return `Overlay Variant: ${c.overlayId || '(unset)'} -> ${c.variantId || '(unset)'}`;
        case 'overlay-page':
            return `Overlay Page: ${c.overlayId || '(unset)'} (${c.action === 'goto' ? (c.pageId || 'goto') : c.action})`;
        case 'timer':
            return `Timer: ${c.timerId || '(unset)'} (${c.action})`;
        case 'alert':
            return `Alert: ${c.ruleId || '(unset)'}`;
        case 'variable':
            return `Variable: ${c.key || '(unset)'} (${c.mode})`;
        case 'http':
            return `${c.method || 'POST'} ${c.url || '(unset)'}`;
        default:
            return action.type;
    }
}

function createPresentationActionExecutor({
    getCompanionBaseUrl = () => 'http://127.0.0.1:8000',
    applyObsLayout = null,
    setOverlayVariant = null,
    moveOverlayPage = null,
    applyTimerControl = null,
    triggerAlert = null,
    setVariable = null,
    fetchImpl = globalThis.fetch,
    schedule = setTimeout,
    cancel = clearTimeout,
    now = Date.now,
    log = console.log
} = {}) {
    const pendingTimers = new Set();
    const recentLogs = [];

    function recordLog(entry) {
        recentLogs.unshift({ at: new Date(now()).toISOString(), ...entry });
        if (recentLogs.length > LOG_LIMIT) recentLogs.length = LOG_LIMIT;
    }

    async function executeOne(rawAction, meta = {}) {
        const action = normalizeCueAction(rawAction);
        const c = action.config || {};
        const label = describeCueAction(action);
        try {
            let detail = null;
            switch (action.type) {
                case 'companion': {
                    if (typeof fetchImpl !== 'function') throw new Error('HTTP client unavailable');
                    const loc = parseCompanionLocation(c.location) || [c.page, c.row, c.column];
                    const base = normalizeBaseUrl(c.baseUrl || getCompanionBaseUrl());
                    const pressType = ['press', 'down', 'up'].includes(c.pressType) ? c.pressType : 'press';
                    const targetUrl = `${base}/api/location/${loc[0]}/${loc[1]}/${loc[2]}/${pressType}`;
                    const res = await fetchImpl(targetUrl, {
                        method: 'POST',
                        redirect: 'error',
                        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined
                    });
                    if (!res.ok) throw new Error(`Companion returned HTTP ${res.status}`);
                    detail = { status: res.status, url: targetUrl };
                    break;
                }
                case 'obs-layout': {
                    if (!c.layoutId) throw new Error('OBS Layout ID is required');
                    if (typeof applyObsLayout !== 'function') throw new Error('OBS Layout integration is unavailable');
                    detail = await applyObsLayout(c.layoutId, { durationMs: c.durationMs });
                    break;
                }
                case 'overlay-variant': {
                    if (!c.overlayId || !c.variantId) throw new Error('Overlay ID and Variant ID are required');
                    if (typeof setOverlayVariant !== 'function') throw new Error('Custom Overlay service is unavailable');
                    detail = await setOverlayVariant(c.overlayId, c.variantId, {
                        ...(c.transitionMs != null ? { transitionMs: c.transitionMs } : {})
                    });
                    break;
                }
                case 'overlay-page': {
                    if (!c.overlayId) throw new Error('Overlay ID is required');
                    if (typeof moveOverlayPage !== 'function') throw new Error('Custom Overlay service is unavailable');
                    detail = await moveOverlayPage(c.overlayId, c.action || 'goto', { target: c.pageId });
                    break;
                }
                case 'timer': {
                    if (!c.timerId) throw new Error('Timer ID is required');
                    if (typeof applyTimerControl !== 'function') throw new Error('Timer service is unavailable');
                    detail = await applyTimerControl(c.timerId, c.action || 'start', { seconds: c.seconds });
                    break;
                }
                case 'alert': {
                    if (!c.ruleId) throw new Error('Alert rule ID is required');
                    if (typeof triggerAlert !== 'function') throw new Error('Alert engine is unavailable');
                    detail = await triggerAlert(c.ruleId, c.variantId || '');
                    break;
                }
                case 'variable': {
                    if (!c.key) throw new Error('Variable key is required');
                    if (typeof setVariable !== 'function') throw new Error('Variables store is unavailable');
                    detail = await setVariable(c.key, c.value, c.mode || 'set');
                    break;
                }
                case 'http': {
                    if (!/^https?:\/\//i.test(c.url || '')) throw new Error('Webhook URL must start with http:// or https://');
                    if (typeof fetchImpl !== 'function') throw new Error('HTTP client unavailable');
                    const method = ['GET', 'POST', 'PUT'].includes(c.method) ? c.method : 'POST';
                    const headers = { ...(c.headers || {}) };
                    let body;
                    if (method !== 'GET' && c.body) {
                        body = c.body;
                        if (!Object.keys(headers).some(k => k.toLowerCase() === 'content-type')) {
                            headers['Content-Type'] = 'application/json';
                        }
                    }
                    const res = await fetchImpl(c.url, {
                        method,
                        headers,
                        ...(body !== undefined ? { body } : {}),
                        redirect: 'error',
                        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(6000) : undefined
                    });
                    if (!res.ok) throw new Error(`HTTP ${res.status}`);
                    detail = { status: res.status, url: c.url };
                    break;
                }
                default:
                    throw new Error(`Unsupported action type "${action.type}"`);
            }
            const result = { ok: true, id: action.id, type: action.type, label, when: action.when, ...meta, detail };
            recordLog(result);
            return result;
        } catch (err) {
            const msg = err?.name === 'TimeoutError' ? 'Timed out' : (err?.message || String(err));
            const result = { ok: false, id: action.id, type: action.type, label, when: action.when, ...meta, error: msg };
            recordLog(result);
            try { log(`[Presentation] Action failed (${label}): ${msg}`); } catch {}
            return result;
        }
    }

    function dispatch(actions, eventType, meta = {}) {
        const due = selectDueActions(actions, eventType);
        const scheduled = [];
        for (const action of due) {
            const run = () => { void executeOne(action, { ...meta, eventType }); };
            if (action.delayMs > 0) {
                const timerId = schedule(() => {
                    pendingTimers.delete(timerId);
                    run();
                }, action.delayMs);
                timerId?.unref?.();
                pendingTimers.add(timerId);
                scheduled.push({ id: action.id, type: action.type, delayMs: action.delayMs });
            } else {
                run();
                scheduled.push({ id: action.id, type: action.type, delayMs: 0 });
            }
        }
        return scheduled;
    }

    function testAction(rawAction) {
        return executeOne(rawAction, { test: true, eventType: 'test' });
    }

    function cancelPending() {
        for (const timerId of pendingTimers) cancel(timerId);
        pendingTimers.clear();
    }

    function getLogs() {
        return recentLogs.map(entry => ({ ...entry }));
    }

    return {
        dispatch,
        testAction,
        cancelPending,
        getLogs,
        dispose: cancelPending
    };
}

module.exports = {
    createPresentationActionExecutor,
    selectDueActions,
    matchesLifecycleEvent,
    describeCueAction,
    parseCompanionLocation
};
