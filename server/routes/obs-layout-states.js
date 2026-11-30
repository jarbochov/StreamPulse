const { readRequestBody, sendJson } = require('./helpers');
const { targetKey, statePatch, matchesState } = require('../../shared/obs-layout-state.cjs');
const { resolveTarget } = require('../services/obs-layout-targets');
const { normalizeSourceState, sameSourceTarget, validateSourceTransitions } = require('../services/obs-source-states');

module.exports = function createSourceStateRoutes({ obsLayoutService, obsService, motionEngine, isObsReady }) {
    const lastStates = new Map();
    const errors = new Map();
    const record = (map, key, value) => {
        if (!map.has(key) && map.size >= 500) map.delete(map.keys().next().value);
        map.set(key, value);
    };
    const allStates = () => obsLayoutService.getState().sourceStates || [];
    const find = id => {
        const state = allStates().find(s => s.id === id);
        if (!state) throw Object.assign(new Error('Source state not found'), { statusCode: 404 });
        return state;
    };
    async function observe(target, cache) {
        if (!isObsReady()) throw new Error('OBS WebSocket is not connected');
        const item = await resolveTarget(obsService, target, cache);
        const data = item.sceneItemTransform ? { sceneItemTransform: item.sceneItemTransform }
            : await obsService.callRequest('GetSceneItemTransform', {
                sceneName: target.containerName || target.sceneName, sceneItemId: item.sceneItemId
            });
        if (!data?.sceneItemTransform) throw new Error('OBS did not return this item transform');
        return { transform: data.sceneItemTransform, visible: item.sceneItemEnabled !== false };
    }
    async function status({ checkHelper = false } = {}) {
        const states = allStates();
        const groups = new Map();
        const targetKeys = new Set(states.map(targetKey));
        for (const state of states) {
            const key = JSON.stringify([targetKey(state), state.sourceName]);
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(state);
        }
        for (const key of lastStates.keys()) if (!targetKeys.has(key)) lastStates.delete(key);
        for (const key of errors.keys()) if (!targetKeys.has(key)) errors.delete(key);
        const cache = new Map();
        const items = [];
        for (const choices of groups.values()) {
            const target = choices[0];
            const key = targetKey(target);
            const result = {
                sceneName: target.sceneName, containerName: target.containerName,
                sceneItemId: target.sceneItemId, sourceName: target.sourceName,
                activeStateIds: [], lastStateId: lastStates.get(key) || null, error: errors.get(key) || null
            };
            try {
                const live = await observe(target, cache);
                result.activeStateIds = choices.filter(s => matchesState(s, live.transform, live.visible)).map(s => s.id);
                result.status = motionEngine.isActive(target) ? 'transitioning' : result.activeStateIds.length ? 'active' : 'modified';
            } catch (error) {
                result.status = 'unavailable';
                result.error = error.message;
            }
            items.push(result);
        }
        const itemFade = isObsReady() && obsLayoutService.getItemFadeCapability
            ? await obsLayoutService.getItemFadeCapability({ checkHelper })
            : { available: false, reason: 'Connect OBS WebSocket and reload the current streampulse-aspect.lua helper in OBS Tools → Scripts.' };
        return { states, items, obsConnected: isObsReady(), enabled: true, capabilities: { itemFade } };
    }

    async function apply(state, draft = false, animationMode = 'auto') {
        if (!isObsReady()) throw Object.assign(new Error('OBS WebSocket is not connected'), { statusCode: 503 });
        const interrupted = motionEngine.isActive(state);
        const token = motionEngine.reserve(state);
        const key = targetKey(state);
        let selected = null;
        const response = cancelled => ({
            ok: true, applied: cancelled ? null : draft ? true : state.id, cancelled,
            animation: { mode: selected ? 'transition' : 'default', fromStateId: selected?.fromStateId || null },
            ...(draft ? { draft: true } : {})
        });
        try {
            const item = await resolveTarget(obsService, state);
            if (token.cancelled) return response(true);
            if (item.sceneItemLocked) throw new Error('Item is locked in OBS. Unlock it before applying a state.');
            if (!interrupted && animationMode === 'auto' && state.transitions.length) {
                if (obsLayoutService.beforeItemMotion) await obsLayoutService.beforeItemMotion(state);
                if (token.cancelled) return response(true);
                const itemData = { sceneName: state.containerName || state.sceneName, sceneItemId: item.sceneItemId };
                const [data, visibility] = await Promise.all([
                    obsService.callRequest('GetSceneItemTransform', itemData),
                    obsService.callRequest('GetSceneItemEnabled', itemData)
                ]);
                if (token.cancelled) return response(true);
                if (!data?.sceneItemTransform) throw new Error('OBS did not return this item transform');
                const visible = typeof visibility?.sceneItemEnabled === 'boolean' ? visibility.sceneItemEnabled : item.sceneItemEnabled !== false;
                const matches = allStates().filter(candidate => sameSourceTarget(candidate, state)
                    && matchesState(candidate, data.sceneItemTransform, visible));
                if (matches.length === 1) selected = state.transitions.find(rule => rule.fromStateId === matches[0].id) || null;
            }
            const motion = selected || state;
            const result = await motionEngine.animate([{
                ...state, token, to: statePatch(state), sourceUuid: item.sourceUuid,
                targetVisible: state.applyMask.visible ? state.visible : undefined,
                fromVisible: item.sceneItemEnabled !== false,
                motion: { pathType: motion.pathType, pathCurve: motion.pathCurve, waypoints: motion.waypoints }
            }], { ...state, ...motion, itemLocal: true });
            if (!result.cancelled) {
                if (draft) lastStates.delete(key);
                else record(lastStates, key, state.id);
                errors.delete(key);
            }
            return response(result.cancelled);
        } catch (error) {
            if (!token.cancelled) record(errors, key, error.message);
            throw error;
        } finally {
            motionEngine.release(token);
        }
    }

    return async (req, res, url, pathname) => {
        const base = '/api/obs-layout/source-states';
        if (!pathname.startsWith(base)) return false;
        const body = ['POST', 'PATCH'].includes(req.method) ? JSON.parse(await readRequestBody(req, 512 * 1024) || '{}') : {};
        const arg = key => url.searchParams.get(key) ?? body[key];
        if (pathname === `${base}/status` && req.method === 'GET') {
            sendJson(res, await status({ checkHelper: url.searchParams.get('checkHelper') === '1' }));
        } else if (pathname === base && req.method === 'GET') {
            sendJson(res, { states: allStates() });
        } else if (pathname === base && req.method === 'POST') {
            sendJson(res, { ok: true, ...obsLayoutService.saveSourceState(body) });
        } else if (pathname === `${base}/reorder` && req.method === 'POST') {
            sendJson(res, { ok: true, state: obsLayoutService.reorderSourceStates(body.ids) });
        } else if ([`${base}/apply`, `${base}/cycle`, `${base}/toggle`].includes(pathname) && ['GET', 'POST'].includes(req.method)) {
            let state;
            const animationMode = arg('animation') ?? 'auto';
            if (!['auto', 'default'].includes(animationMode)) throw new Error('animation must be auto or default');
            const draft = pathname === `${base}/apply` && req.method === 'POST' && body.draft !== undefined;
            if (draft) {
                if (arg('id') != null) throw new Error('Provide either id or draft, not both');
                state = normalizeSourceState({ ...body.draft, id: body.draft?.id || 'draft', name: body.draft?.name || 'Unsaved source state' });
                validateSourceTransitions(state, allStates());
            } else if (pathname.endsWith('/toggle')) {
                const a = find(arg('a')), b = find(arg('b'));
                if (a.id === b.id || targetKey(a) !== targetKey(b) || a.sourceName !== b.sourceName) throw new Error('Toggle needs two different states for the same scene item');
                const live = await observe(a);
                state = matchesState(a, live.transform, live.visible) ? b : a;
            } else {
                state = find(arg('id'));
                if (pathname.endsWith('/cycle')) {
                    if (!['next', 'prev', undefined, null].includes(arg('dir'))) throw new Error('dir must be next or prev');
                    const choices = allStates().filter(s => targetKey(s) === targetKey(state) && s.sourceName === state.sourceName);
                    const live = await observe(state);
                    const active = choices.findIndex(s => matchesState(s, live.transform, live.visible));
                    const index = active < 0 ? (arg('dir') === 'prev' ? 0 : -1) : active;
                    state = choices[(index + (arg('dir') === 'prev' ? -1 : 1) + choices.length) % choices.length];
                }
            }
            sendJson(res, await apply(state, draft, animationMode));
        } else {
            const match = pathname.match(/^\/api\/obs-layout\/source-states\/([a-z0-9_-]{1,60})$/i);
            if (!match) return false;
            if (req.method === 'PATCH') {
                sendJson(res, { ok: true, ...obsLayoutService.saveSourceState(body, match[1]) });
            } else if (req.method === 'DELETE') {
                sendJson(res, { ok: true, state: obsLayoutService.deleteSourceState(match[1]) });
            } else return false;
        }
        return true;
    };
};
