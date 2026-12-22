const { readRequestBody, sendJson } = require('./helpers');
const { targetKey, normalizeBrowserSize, statePatch, matchesState } = require('../../shared/obs-layout-state.cjs');
const { resolveTarget, findSourceInScene } = require('../services/obs-layout-targets');
const { normalizeSourceState, sameSourceTarget, validateSourceTransitions } = require('../services/obs-source-states');

module.exports = function createSourceStateRoutes({
    obsLayoutService,
    obsService,
    obsBordersService = null,
    motionEngine,
    isObsReady,
    ensureAndPokeAspectFilter = null
}) {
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
    function observeExtras(target) {
        const layoutState = obsLayoutService.getState();
        const aspect = layoutState.sources?.[target.sourceName] || { ratio: 'native', zoom: 1, panX: 0, panY: 0 };
        let border = null;
        if (obsBordersService?.getState) {
            const bState = obsBordersService.getState();
            const assign = bState.assignments?.[target.sourceName] || {};
            const profileId = assign.sceneOverrides?.[target.sceneName] || assign.defaultProfileId || 'none';
            const bgCfg = bState.sourceBackgrounds?.[target.sourceName] || {};
            const sceneBg = bgCfg.sceneOverrides?.[target.sceneName];
            let standby = false;
            if (sceneBg && typeof sceneBg.standby === 'boolean') standby = sceneBg.standby;
            else if (typeof bgCfg.standby === 'boolean') standby = bgCfg.standby;
            else if (profileId && profileId !== 'none') {
                const prof = (bState.profiles || []).find(p => p.id === profileId);
                standby = Boolean(prof?.background?.standby);
            }
            border = { profileId, standby };
        }
        return { aspect, border };
    }
    async function applyBorderForState(state) {
        if (!state.applyMask?.border || !state.border || !obsBordersService) return;
        const { profileId, standby, mode } = state.border;
        const sourceName = state.sourceName;
        const sceneName = state.sceneName;
        if (profileId) {
            obsBordersService.setSourceAssignment({ sourceName, sceneName, profileId });
            if (isObsReady()) {
                try {
                    const fl = await obsService.callRequest('GetSourceFilterList', { sourceName }).catch(() => ({ filters: [] }));
                    const hasBorder = (fl?.filters || []).some(f => f.filterKind === 'streampulse_border_filter' || f.filterName === 'StreamPulse Border');
                    if (profileId === 'none') {
                        if (hasBorder) {
                            await obsService.callRequest('SetSourceFilterSettings', {
                                sourceName,
                                filterName: 'StreamPulse Border',
                                filterSettings: { sync_revision: Date.now() },
                                overlay: true
                            }).catch(() => {});
                        }
                    } else if (!hasBorder) {
                        await obsService.callRequest('CreateSourceFilter', {
                            sourceName,
                            filterName: 'StreamPulse Border',
                            filterKind: 'streampulse_border_filter',
                            filterSettings: { profile_id: 'auto', respect_scene_rules: true, sync_revision: Date.now() }
                        }).catch(() => {});
                    } else {
                        await obsService.callRequest('SetSourceFilterSettings', {
                            sourceName,
                            filterName: 'StreamPulse Border',
                            filterSettings: { profile_id: 'auto', respect_scene_rules: true, sync_revision: Date.now() },
                            overlay: true
                        }).catch(() => {});
                        await obsService.callRequest('SetSourceFilterEnabled', {
                            sourceName,
                            filterName: 'StreamPulse Border',
                            filterEnabled: true
                        }).catch(() => {});
                    }
                } catch { /* Best-effort OBS filter poke; manifest already updated. */ }
            }
        }
        if (typeof standby === 'boolean' && typeof obsBordersService.setBackgroundStandby === 'function') {
            obsBordersService.setBackgroundStandby({
                sourceName,
                sceneName,
                enabled: standby,
                ...(mode ? { mode } : {})
            });
        } else if (mode && typeof obsBordersService.setBackgroundMode === 'function') {
            obsBordersService.setBackgroundMode({ sourceName, sceneName, mode });
        }
        if (typeof obsBordersService.syncResolvedManifest === 'function') {
            obsBordersService.syncResolvedManifest();
        }
    }
    async function observeBrowserSize(sourceName, cache) {
        const name = String(sourceName || '').trim();
        if (!name || !isObsReady()) return null;
        const cacheKey = `inputSettings:${name}`;
        if (cache?.has(cacheKey)) return cache.get(cacheKey);
        try {
            const res = await obsService.callRequest('GetInputSettings', { inputName: name });
            const size = normalizeBrowserSize(res?.inputSettings);
            if (cache) cache.set(cacheKey, size);
            return size;
        } catch {
            if (cache) cache.set(cacheKey, null);
            return null;
        }
    }
    async function observe(target, cache, { includeBrowserSize = false } = {}) {
        if (!isObsReady()) throw new Error('OBS WebSocket is not connected');
        const item = await resolveTarget(obsService, target, cache);
        const data = item.sceneItemTransform ? { sceneItemTransform: item.sceneItemTransform }
            : await obsService.callRequest('GetSceneItemTransform', {
                sceneName: target.containerName || target.sceneName, sceneItemId: item.sceneItemId
            });
        if (!data?.sceneItemTransform) throw new Error('OBS did not return this item transform');
        const extras = observeExtras(target);
        if (includeBrowserSize) {
            extras.browserSize = await observeBrowserSize(target.sourceName, cache);
        }
        return { transform: data.sceneItemTransform, visible: item.sceneItemEnabled !== false, extras };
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
                const includeBrowserSize = choices.some(s => s.applyMask?.browserSize);
                const live = await observe(target, cache, { includeBrowserSize });
                result.activeStateIds = choices.filter(s => matchesState(s, live.transform, live.visible, live.extras)).map(s => s.id);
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
        let currentSceneName = '';
        if (isObsReady()) {
            try {
                const prog = await obsService.callRequest('GetCurrentProgramScene');
                currentSceneName = String(prog?.currentProgramSceneName || prog?.sceneName || '');
            } catch { /* ignore */ }
        }
        return { states, items, currentSceneName, obsConnected: isObsReady(), enabled: true, capabilities: { itemFade } };
    }

    async function resolveCurrentScene() {
        if (!isObsReady()) throw Object.assign(new Error('OBS WebSocket is not connected'), { statusCode: 503 });
        const prog = await obsService.callRequest('GetCurrentProgramScene');
        const name = String(prog?.currentProgramSceneName || prog?.sceneName || '').trim();
        if (!name) throw new Error('Could not determine the current OBS Program scene');
        return name;
    }

    function matchStatesByName(sourceName, stateName, sceneFilter) {
        const src = String(sourceName || '').trim().toLowerCase();
        const nm = String(stateName || '').trim().toLowerCase();
        const scn = sceneFilter && sceneFilter !== 'all' ? String(sceneFilter).trim().toLowerCase() : '';
        return allStates().filter(s =>
            s.sourceName.toLowerCase() === src
            && (!nm || s.name.toLowerCase() === nm)
            && (!scn || s.sceneName.toLowerCase() === scn)
        );
    }

    async function copyStatesToScenes({ ids = [], targetScenes = [], overwrite = false }) {
        if (!isObsReady()) throw Object.assign(new Error('OBS WebSocket is not connected'), { statusCode: 503 });
        const idList = Array.isArray(ids) ? ids.filter(Boolean) : [];
        const scenes = Array.isArray(targetScenes) ? [...new Set(targetScenes.map(s => String(s || '').trim()).filter(Boolean))] : [];
        if (!idList.length) throw new Error('Provide at least one source state ID to copy');
        if (!scenes.length) throw new Error('Select at least one destination scene');
        const originals = idList.map(find);
        const cache = new Map();
        const copied = [];
        const skipped = [];

        for (const targetScene of scenes) {
            const bySource = new Map();
            for (const orig of originals) {
                if (!bySource.has(orig.sourceName)) bySource.set(orig.sourceName, []);
                bySource.get(orig.sourceName).push(orig);
            }
            for (const [sourceName, list] of bySource.entries()) {
                const found = await findSourceInScene(obsService, targetScene, sourceName, cache);
                if (!found) {
                    skipped.push({ sceneName: targetScene, sourceName, reason: 'Source not found in destination scene' });
                    continue;
                }
                const idMap = new Map();
                const savedPairs = [];
                for (const orig of list) {
                    if (orig.sceneName === targetScene && orig.sceneItemId === found.sceneItemId) {
                        skipped.push({ sceneName: targetScene, sourceName, name: orig.name, reason: 'Same scene item' });
                        continue;
                    }
                    const existing = allStates().find(s =>
                        s.sceneName === targetScene
                        && (s.containerName || s.sceneName) === found.containerName
                        && s.sourceName === sourceName
                        && s.sceneItemId === found.sceneItemId
                        && s.name.toLowerCase() === orig.name.toLowerCase()
                    );
                    if (existing && !overwrite) {
                        idMap.set(orig.id, existing.id);
                        skipped.push({ sceneName: targetScene, sourceName, name: orig.name, reason: 'Already exists (overwrite disabled)' });
                        continue;
                    }
                    const payload = {
                        ...orig,
                        id: existing ? existing.id : undefined,
                        sceneName: targetScene,
                        containerName: found.containerName,
                        sceneItemId: found.sceneItemId,
                        transitions: []
                    };
                    const res = obsLayoutService.saveSourceState(payload, existing ? existing.id : undefined);
                    idMap.set(orig.id, res.sourceState.id);
                    savedPairs.push({ orig, created: res.sourceState });
                    copied.push(res.sourceState);
                }
                // Second pass: remap transition rules whose origin was also copied
                for (const { orig, created } of savedPairs) {
                    const remapped = (orig.transitions || [])
                        .map(rule => (idMap.has(rule.fromStateId) ? { ...rule, fromStateId: idMap.get(rule.fromStateId) } : null))
                        .filter(rule => rule && rule.fromStateId !== created.id);
                    if (remapped.length) {
                        const updated = obsLayoutService.saveSourceState({ ...created, transitions: remapped }, created.id);
                        const idx = copied.findIndex(entry => entry.id === created.id);
                        if (idx !== -1 && updated?.sourceState) copied[idx] = updated.sourceState;
                    }
                }
            }
        }
        return { ok: true, copied, skipped, state: obsLayoutService.getState() };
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
                const liveExtras = observeExtras(state);
                const targetCandidates = allStates().filter(candidate => sameSourceTarget(candidate, state));
                if (targetCandidates.some(candidate => candidate.applyMask?.browserSize)) {
                    liveExtras.browserSize = await observeBrowserSize(state.sourceName, null);
                }
                const matches = targetCandidates.filter(candidate => matchesState(candidate, data.sceneItemTransform, visible, liveExtras));
                if (matches.length === 1) selected = state.transitions.find(rule => rule.fromStateId === matches[0].id) || null;
            }
            const motion = selected || state;
            const patch = statePatch(state);
            const hasSceneMotion = state.applyMask.visible || Object.keys(patch).length > 0;
            const aspectDurationMs = motion.transitionType === 'cut' ? 0 : (motion.durationMs ?? state.durationMs ?? 450);
            if (state.applyMask.aspect && state.aspect) {
                obsLayoutService.setSourceAspect(state.sourceName, { ...state.aspect, durationMs: aspectDurationMs });
                if (ensureAndPokeAspectFilter) await ensureAndPokeAspectFilter(state.sourceName);
            }
            if (state.applyMask.border && state.border) {
                await applyBorderForState(state);
            }
            if (state.applyMask.browserSize && state.browserSize) {
                await obsService.callRequest('SetInputSettings', {
                    inputName: state.sourceName,
                    inputSettings: { width: state.browserSize.width, height: state.browserSize.height },
                    overlay: true
                });
            }
            let result = { cancelled: false };
            if (hasSceneMotion) {
                result = await motionEngine.animate([{
                    ...state, token, to: patch, sourceUuid: item.sourceUuid,
                    targetVisible: state.applyMask.visible ? state.visible : undefined,
                    fromVisible: item.sceneItemEnabled !== false,
                    motion: { pathType: motion.pathType, pathCurve: motion.pathCurve, waypoints: motion.waypoints }
                }], { ...state, ...motion, itemLocal: true });
            }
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
        } else if (pathname === `${base}/scenes-for-source` && req.method === 'GET') {
            if (!isObsReady()) throw Object.assign(new Error('OBS WebSocket is not connected'), { statusCode: 503 });
            const rawList = url.searchParams.getAll('sourceName').flatMap(v => String(v || '').split(','))
                .concat(String(url.searchParams.get('sourceNames') || '').split(','));
            const sourceNames = [...new Set(rawList.map(s => s.trim()).filter(Boolean))];
            if (!sourceNames.length) throw new Error('sourceName is required');
            const excludeScene = String(url.searchParams.get('excludeScene') || '').trim();
            const sceneList = await obsService.callRequest('GetSceneList');
            const cache = new Map();
            const scenes = [];
            for (const sc of (sceneList?.scenes || [])) {
                const scName = sc.sceneName;
                if (!scName || scName === excludeScene) continue;
                const matched = [];
                let firstFound = null;
                for (const srcName of sourceNames) {
                    const found = await findSourceInScene(obsService, scName, srcName, cache);
                    if (found) {
                        if (!firstFound) firstFound = found;
                        matched.push(srcName);
                    }
                }
                if (matched.length) {
                    scenes.push({
                        sceneName: scName,
                        containerName: firstFound.containerName,
                        sceneItemId: firstFound.sceneItemId,
                        matchedSources: matched,
                        totalSources: sourceNames.length
                    });
                }
            }
            sendJson(res, { ok: true, sourceName: sourceNames[0], sourceNames, scenes });
        } else if (pathname === `${base}/copy` && req.method === 'POST') {
            const ids = Array.isArray(body.ids) ? body.ids : (body.id ? [body.id] : []);
            const targetScenes = Array.isArray(body.targetScenes) ? body.targetScenes : (body.targetSceneName ? [body.targetSceneName] : []);
            sendJson(res, await copyStatesToScenes({ ids, targetScenes, overwrite: Boolean(body.overwrite) }));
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
            const bySource = !draft && !arg('id') && !arg('a') && Boolean(arg('source'));
            if (draft) {
                if (arg('id') != null) throw new Error('Provide either id or draft, not both');
                state = normalizeSourceState({ ...body.draft, id: body.draft?.id || 'draft', name: body.draft?.name || 'Unsaved source state' });
                validateSourceTransitions(state, allStates());
            } else if (bySource) {
                const sourceName = String(arg('source') || '').trim();
                const rawScene = String(arg('scene') || 'active').trim();
                const scopeAll = rawScene === 'all';
                const targetScene = scopeAll ? 'all' : (rawScene === 'active' || !rawScene ? await resolveCurrentScene() : rawScene);
                if (pathname.endsWith('/apply')) {
                    const stateName = String(arg('name') || '').trim();
                    if (!stateName) throw new Error('Provide state name');
                    const matches = matchStatesByName(sourceName, stateName, targetScene);
                    if (!matches.length) throw Object.assign(new Error(`No state "${stateName}" found for "${sourceName}"${scopeAll ? '' : ` on scene "${targetScene}"`}`), { statusCode: 404 });
                    if (scopeAll && matches.length > 1) {
                        const results = await Promise.all(matches.map(m => apply(m, false, animationMode)));
                        sendJson(res, { ok: true, applied: results.map(r => r.applied).filter(Boolean), count: results.length });
                        return true;
                    }
                    state = matches[0];
                } else if (pathname.endsWith('/toggle')) {
                    const nameA = String(arg('nameA') || '').trim();
                    const nameB = String(arg('nameB') || '').trim();
                    if (!nameA || !nameB) throw new Error('Provide both nameA and nameB');
                    const matchesA = matchStatesByName(sourceName, nameA, targetScene);
                    const matchesB = matchStatesByName(sourceName, nameB, targetScene);
                    const pairs = [];
                    for (const a of matchesA) {
                        const b = matchesB.find(cand => sameSourceTarget(a, cand));
                        if (b && a.id !== b.id) pairs.push([a, b]);
                    }
                    if (!pairs.length) throw Object.assign(new Error(`No matching "${nameA}" / "${nameB}" pair found for "${sourceName}"${scopeAll ? '' : ` on scene "${targetScene}"`}`), { statusCode: 404 });
                    if (scopeAll && pairs.length > 1) {
                        const results = [];
                        for (const [a, b] of pairs) {
                            const live = await observe(a);
                            const chosen = matchesState(a, live.transform, live.visible, live.extras) ? b : a;
                            results.push(await apply(chosen, false, animationMode));
                        }
                        sendJson(res, { ok: true, applied: results.map(r => r.applied).filter(Boolean), count: results.length });
                        return true;
                    }
                    const [a, b] = pairs[0];
                    const live = await observe(a);
                    state = matchesState(a, live.transform, live.visible, live.extras) ? b : a;
                } else {
                    // /cycle by source on active scene, explicit scene, or all scenes
                    if (!['next', 'prev', undefined, null].includes(arg('dir'))) throw new Error('dir must be next or prev');
                    const step = arg('dir') === 'prev' ? -1 : 1;
                    const choices = matchStatesByName(sourceName, '', targetScene);
                    if (!choices.length) throw Object.assign(new Error(`No states found for "${sourceName}"${scopeAll ? '' : ` on scene "${targetScene}"`}`), { statusCode: 404 });
                    if (scopeAll) {
                        const byTarget = new Map();
                        for (const s of choices) {
                            const k = targetKey(s);
                            if (!byTarget.has(k)) byTarget.set(k, []);
                            byTarget.get(k).push(s);
                        }
                        const groups = [...byTarget.values()];
                        let desiredName = '';
                        const liveScene = await resolveCurrentScene().catch(() => '');
                        const liveGroup = liveScene ? groups.find(g => g[0].sceneName === liveScene) : null;
                        if (liveGroup) {
                            const live = await observe(liveGroup[0]);
                            const active = liveGroup.findIndex(s => matchesState(s, live.transform, live.visible, live.extras));
                            const idx = active < 0 ? (step < 0 ? 0 : -1) : active;
                            desiredName = String(liveGroup[(idx + step + liveGroup.length) % liveGroup.length]?.name || '').trim().toLowerCase();
                        }
                        const results = [];
                        for (const group of groups) {
                            let chosen = desiredName
                                ? group.find(s => String(s.name || '').trim().toLowerCase() === desiredName)
                                : null;
                            if (!chosen) {
                                const live = await observe(group[0]);
                                const active = group.findIndex(s => matchesState(s, live.transform, live.visible, live.extras));
                                const idx = active < 0 ? (step < 0 ? 0 : -1) : active;
                                chosen = group[(idx + step + group.length) % group.length];
                            }
                            results.push(await apply(chosen, false, animationMode));
                        }
                        sendJson(res, { ok: true, applied: results.map(r => r.applied).filter(Boolean), count: results.length });
                        return true;
                    }
                    const live = await observe(choices[0]);
                    const active = choices.findIndex(s => matchesState(s, live.transform, live.visible, live.extras));
                    const index = active < 0 ? (step < 0 ? 0 : -1) : active;
                    state = choices[(index + step + choices.length) % choices.length];
                }
            } else if (pathname.endsWith('/toggle')) {
                const a = find(arg('a')), b = find(arg('b'));
                if (a.id === b.id || targetKey(a) !== targetKey(b) || a.sourceName !== b.sourceName) throw new Error('Toggle needs two different states for the same scene item');
                const live = await observe(a);
                state = matchesState(a, live.transform, live.visible, live.extras) ? b : a;
            } else {
                state = find(arg('id'));
                if (pathname.endsWith('/cycle')) {
                    if (!['next', 'prev', undefined, null].includes(arg('dir'))) throw new Error('dir must be next or prev');
                    const choices = allStates().filter(s => targetKey(s) === targetKey(state) && s.sourceName === state.sourceName);
                    const live = await observe(state);
                    const active = choices.findIndex(s => matchesState(s, live.transform, live.visible, live.extras));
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
