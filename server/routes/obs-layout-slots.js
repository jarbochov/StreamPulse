const { readRequestBody, sendJson, sendError } = require('./helpers');
const {
    normalizeSourceSlot,
    normalizeSourcePool,
    slotTransform,
    resolveSlotSelectionPlan,
    computeAudioMutePlan
} = require('../services/obs-source-slots');

const AUDIO_KIND_HINTS = [
    'wasapi_', 'coreaudio_', 'pulse_', 'alsa_', 'jack_', 'sck_audio', 'mac_sck_audio', 'audio'
];
const SP_SEPARATOR_SCENE = '--- StreamPulse ---';

function looksLikeAudioKind(kind = '') {
    const lower = String(kind || '').toLowerCase();
    return AUDIO_KIND_HINTS.some(hint => lower.includes(hint));
}

module.exports = function createSourceSlotRoutes({ obsLayoutService, obsService, obsBordersService = null, isObsReady }) {
    async function listObsScenes() {
        const res = await obsService.callRequest('GetSceneList');
        return Array.isArray(res?.scenes) ? res.scenes.map(s => s.sceneName).filter(Boolean) : [];
    }

    async function ensureSceneExists(sceneName, { underSeparator = true } = {}) {
        const scenes = await listObsScenes();
        if (scenes.includes(sceneName)) return { created: false, separatorCreated: false };
        let separatorCreated = false;
        if (underSeparator && sceneName !== SP_SEPARATOR_SCENE && !scenes.includes(SP_SEPARATOR_SCENE)) {
            await obsService.callRequest('CreateScene', { sceneName: SP_SEPARATOR_SCENE });
            separatorCreated = true;
        }
        await obsService.callRequest('CreateScene', { sceneName });
        return { created: true, separatorCreated };
    }

    async function ensureSlotSceneInObs(slot) {
        const { created } = await ensureSceneExists(slot.slotScene);
        const children = (await obsService.callRequest('GetSceneItemList', { sceneName: slot.slotScene }))?.sceneItems || [];
        const existingNames = new Set(children.map(c => c.sourceName));
        const added = [];
        for (const source of slot.sources) {
            if (existingNames.has(source.sourceName)) continue;
            await obsService.callRequest('CreateSceneItem', {
                sceneName: slot.slotScene,
                sourceName: source.sourceName,
                sceneItemEnabled: false
            });
            added.push(source.sourceName);
            existingNames.add(source.sourceName);
        }
        return { created, added };
    }

    async function inspectSlot(slot) {
        const children = (await obsService.callRequest('GetSceneItemList', { sceneName: slot.slotScene }))?.sceneItems || [];
        const matches = new Map();
        for (const child of children) {
            if (!slot.sources.some(source => source.sourceName === child.sourceName)) continue;
            if (matches.has(child.sourceName)) throw new Error(`"${child.sourceName}" appears more than once in slot scene "${slot.slotScene}". Rename or remove the duplicate.`);
            matches.set(child.sourceName, child);
        }
        const missing = slot.sources.filter(source => !matches.has(source.sourceName)).map(source => source.sourceName);
        if (missing.length) throw new Error(`Slot "${slot.name}" is missing: ${missing.join(', ')}`);
        return { children, matches };
    }

    async function applySingleSlotInObs(slot, sourceName) {
        const clean = sourceName === '' ? '' : String(sourceName || '').trim();
        if (clean !== '' && !slot.sources.some(source => source.sourceName === clean)) {
            throw new Error('Selected source is not allowed in this slot');
        }
        const { matches } = await inspectSlot(slot);
        if (clean !== '') {
            const source = slot.sources.find(candidate => candidate.sourceName === clean);
            const selected = matches.get(clean);
            await obsService.callRequest('SetSceneItemTransform', {
                sceneName: slot.slotScene,
                sceneItemId: selected.sceneItemId,
                sceneItemTransform: slotTransform(slot, source)
            });
            await obsService.callRequest('SetSceneItemEnabled', {
                sceneName: slot.slotScene,
                sceneItemId: selected.sceneItemId,
                sceneItemEnabled: true
            });
        }
        for (const [candidateName, child] of matches) {
            if (candidateName === clean) continue;
            await obsService.callRequest('SetSceneItemEnabled', {
                sceneName: slot.slotScene,
                sceneItemId: child.sceneItemId,
                sceneItemEnabled: false
            });
        }
    }

    async function applyAudioMutePlan(slots) {
        const plan = computeAudioMutePlan(slots);
        const changes = [];
        for (const entry of plan) {
            try {
                await obsService.callRequest('SetInputMute', {
                    inputName: entry.inputName,
                    inputMuted: entry.muted
                });
                changes.push({ ...entry, ok: true });
            } catch (error) {
                changes.push({ ...entry, ok: false, error: error?.message || 'Failed to set mute' });
            }
        }
        return changes;
    }

    async function selectSlotSource(slot, sourceName, { persist = true, skipConflict = false, skipAudio = false } = {}) {
        const currentState = obsLayoutService.getState();
        const allSlots = currentState.sourceSlots || [];
        const allPools = currentState.sourcePools || [];
        const slotInState = allSlots.find(s => s.id === slot.id);
        const plan = slotInState
            ? resolveSlotSelectionPlan(allSlots, slot.id, sourceName, { pools: allPools, skipConflict })
            : [{ slotId: slot.id, sourceName: sourceName === '' ? '' : String(sourceName || '').trim() }];

        for (const step of plan) {
            const targetSlot = allSlots.find(s => s.id === step.slotId) || slot;
            await applySingleSlotInObs(targetSlot, step.sourceName);
        }

        let updatedSlots;
        let nextState;
        if (persist && slotInState) {
            const res = obsLayoutService.setSourceSlotSelections(plan);
            updatedSlots = res.updatedSlots;
            nextState = res.state;
        } else {
            updatedSlots = plan.map(step => {
                const targetSlot = allSlots.find(s => s.id === step.slotId) || slot;
                return { ...targetSlot, selectedSource: step.sourceName };
            });
            nextState = currentState;
        }

        const audioChanges = skipAudio ? [] : await applyAudioMutePlan(nextState.sourceSlots || updatedSlots);
        const primarySlot = updatedSlots.find(s => s.id === slot.id) || updatedSlots[0];
        return {
            sourceSlot: primarySlot,
            updatedSlots,
            audioChanges,
            state: nextState
        };
    }

    async function placeSlotInScene({ slot, sceneName, mode = 'bare', frameSceneName = '', borderProfileId = '' }) {
        const hostScene = String(sceneName || '').trim();
        if (!hostScene) throw new Error('Select a host scene first');
        const scenes = await listObsScenes();
        if (!scenes.includes(hostScene)) throw new Error(`Host scene "${hostScene}" does not exist in OBS`);
        if (hostScene === slot.slotScene) throw new Error('Cannot place a slot inside its own slot scene');

        let placedSourceName = slot.slotScene;
        let wrapperCreated = false;
        let borderApplied = false;

        if (mode === 'bordered') {
            const wrapperName = String(frameSceneName || `Frame: ${slot.name} (${hostScene})`).trim().slice(0, 120);
            if (!wrapperName || wrapperName === hostScene || wrapperName === slot.slotScene) {
                throw new Error('Provide a unique frame scene name');
            }
            const createdRes = await ensureSceneExists(wrapperName);
            wrapperCreated = createdRes.created;
            const wrapperItems = (await obsService.callRequest('GetSceneItemList', { sceneName: wrapperName }))?.sceneItems || [];
            if (!wrapperItems.some(item => item.sourceName === slot.slotScene)) {
                const createdItem = await obsService.callRequest('CreateSceneItem', {
                    sceneName: wrapperName,
                    sourceName: slot.slotScene,
                    sceneItemEnabled: true
                });
                if (Number.isInteger(createdItem?.sceneItemId)) {
                    await obsService.callRequest('SetSceneItemTransform', {
                        sceneName: wrapperName,
                        sceneItemId: createdItem.sceneItemId,
                        sceneItemTransform: slotTransform(slot, { fit: 'fill', zoom: 1, panX: 0, panY: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 })
                    }).catch(() => {});
                }
            }
            if (borderProfileId && borderProfileId !== 'none' && obsBordersService) {
                obsBordersService.setSourceAssignment({
                    sourceName: wrapperName,
                    sceneName: '',
                    profileId: borderProfileId
                });
                const fl = await obsService.callRequest('GetSourceFilterList', { sourceName: wrapperName }).catch(() => ({ filters: [] }));
                const hasBorder = (fl?.filters || []).some(f => f.filterKind === 'streampulse_border_filter' || f.filterName === 'StreamPulse Border');
                const borderFilterSettings = {
                    profile_id: 'auto',
                    respect_scene_rules: true,
                    sync_revision: Date.now()
                };
                if (!hasBorder) {
                    await obsService.callRequest('CreateSourceFilter', {
                        sourceName: wrapperName,
                        filterName: 'StreamPulse Border',
                        filterKind: 'streampulse_border_filter',
                        filterSettings: borderFilterSettings
                    });
                } else {
                    await obsService.callRequest('SetSourceFilterSettings', {
                        sourceName: wrapperName,
                        filterName: 'StreamPulse Border',
                        filterSettings: borderFilterSettings,
                        overlay: true
                    });
                    await obsService.callRequest('SetSourceFilterEnabled', {
                        sourceName: wrapperName,
                        filterName: 'StreamPulse Border',
                        filterEnabled: true
                    }).catch(() => {});
                }
                borderApplied = true;
            }
            placedSourceName = wrapperName;
        }

        const hostItems = (await obsService.callRequest('GetSceneItemList', { sceneName: hostScene }))?.sceneItems || [];
        const existingHost = hostItems.find(item => item.sourceName === placedSourceName);
        let sceneItemId = existingHost?.sceneItemId ?? null;
        let alreadyPlaced = Boolean(existingHost);
        if (!existingHost) {
            const added = await obsService.callRequest('CreateSceneItem', {
                sceneName: hostScene,
                sourceName: placedSourceName,
                sceneItemEnabled: true
            });
            sceneItemId = added?.sceneItemId ?? null;
        }
        return {
            hostScene,
            placedSourceName,
            sceneItemId,
            alreadyPlaced,
            wrapperCreated,
            borderApplied
        };
    }

    async function handleRoutes(req, res, url, pathname) {
        if (!pathname.startsWith('/api/obs-layout/source-slots') && !pathname.startsWith('/api/obs-layout/source-pools')) {
            return false;
        }

        // --- SOURCE POOLS ---
        if (pathname === '/api/obs-layout/source-pools' && req.method === 'GET') {
            sendJson(res, { sourcePools: obsLayoutService.getState().sourcePools || [] });
            return true;
        }
        if (pathname === '/api/obs-layout/source-pools' && req.method === 'POST') {
            const body = JSON.parse(await readRequestBody(req, 64 * 1024) || '{}');
            const result = obsLayoutService.saveSourcePool(body, body.id || '');
            const syncedSlots = [];
            if (body.syncObs !== false && isObsReady()) {
                for (const slot of (result.state.sourceSlots || [])) {
                    if (slot.poolId !== result.sourcePool.id) continue;
                    try {
                        const syncRes = await ensureSlotSceneInObs(slot);
                        syncedSlots.push({ slotId: slot.id, slotScene: slot.slotScene, ...syncRes });
                    } catch (error) {
                        syncedSlots.push({ slotId: slot.id, slotScene: slot.slotScene, error: error.message });
                    }
                }
            }
            sendJson(res, { ok: true, ...result, syncedSlots });
            return true;
        }
        const poolMatch = pathname.match(/^\/api\/obs-layout\/source-pools\/([a-z0-9_-]{1,60})$/i);
        if (poolMatch && req.method === 'DELETE') {
            const state = obsLayoutService.deleteSourcePool(poolMatch[1]);
            sendJson(res, { ok: true, state });
            return true;
        }

        // --- SOURCE SLOTS ---
        const slots = obsLayoutService.getState().sourceSlots || [];
        if (pathname === '/api/obs-layout/source-slots' && req.method === 'GET') {
            sendJson(res, {
                sourceSlots: slots,
                sourcePools: obsLayoutService.getState().sourcePools || []
            });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots/obs-catalog' && req.method === 'GET') {
            if (!isObsReady()) { sendError(res, 'OBS WebSocket is not connected', 503); return true; }
            const [scenesRes, inputsRes] = await Promise.all([
                obsService.callRequest('GetSceneList'),
                obsService.callRequest('GetInputList')
            ]);
            const scenes = Array.isArray(scenesRes?.scenes)
                ? scenesRes.scenes.map(s => s.sceneName).filter(Boolean)
                : [];
            const inputs = Array.isArray(inputsRes?.inputs)
                ? inputsRes.inputs.map(inp => ({
                    inputName: String(inp.inputName || '').trim(),
                    inputKind: String(inp.inputKind || inp.unversionedInputKind || '').trim(),
                    isAudio: looksLikeAudioKind(inp.inputKind || inp.unversionedInputKind)
                })).filter(inp => inp.inputName)
                : [];

            const sceneSet = new Set(scenes);
            const slotSceneSet = new Set(slots.map(s => s.slotScene));
            const isHelperScene = name => name === SP_SEPARATOR_SCENE || name.startsWith('Slot: ') || name.startsWith('Frame: ') || slotSceneSet.has(name);
            const hostScenes = scenes.filter(sc => !isHelperScene(sc));
            const frameScenes = scenes.filter(sc => sc.startsWith('Frame: '));

            // Inspect slot scenes, frame wrappers, host scenes, and linked audio mutes in parallel
            const linkedAudioNames = new Set();
            for (const p of (obsLayoutService.getState().sourcePools || [])) {
                for (const src of (p.sources || [])) (src.audioSources || []).forEach(a => a && linkedAudioNames.add(a));
            }
            for (const sl of slots) {
                for (const src of (sl.sources || [])) (src.audioSources || []).forEach(a => a && linkedAudioNames.add(a));
            }

            const [slotItemsList, frameItemsList, hostItemsList, audioMuteEntries] = await Promise.all([
                Promise.all(slots.map(async sl => {
                    if (!sceneSet.has(sl.slotScene)) return [sl.id, null];
                    try {
                        const r = await obsService.callRequest('GetSceneItemList', { sceneName: sl.slotScene });
                        return [sl.id, Array.isArray(r?.sceneItems) ? r.sceneItems : []];
                    } catch {
                        return [sl.id, null];
                    }
                })),
                Promise.all(frameScenes.map(async fn => {
                    try {
                        const r = await obsService.callRequest('GetSceneItemList', { sceneName: fn });
                        return [fn, (r?.sceneItems || []).map(i => i.sourceName)];
                    } catch {
                        return [fn, []];
                    }
                })),
                Promise.all(hostScenes.map(async hs => {
                    try {
                        const r = await obsService.callRequest('GetSceneItemList', { sceneName: hs });
                        return [hs, (r?.sceneItems || []).map(i => i.sourceName)];
                    } catch {
                        return [hs, []];
                    }
                })),
                Promise.all([...linkedAudioNames].map(async name => {
                    try {
                        const r = await obsService.callRequest('GetInputMute', { inputName: name });
                        return [name, Boolean(r?.inputMuted)];
                    } catch {
                        return [name, null];
                    }
                }))
            ]);

            const slotItemsMap = new Map(slotItemsList);
            const frameChildrenMap = new Map(frameItemsList);
            const audioMutes = Object.fromEntries(audioMuteEntries.filter(([, v]) => v !== null));
            const borderAssignments = obsBordersService?.getState?.()?.assignments || {};
            const slotSync = {};

            for (const sl of slots) {
                const rawItems = slotItemsMap.get(sl.id);
                const sceneExists = sceneSet.has(sl.slotScene) && rawItems !== null;
                const obsSources = sceneExists ? rawItems.map(i => i.sourceName) : [];
                const obsSourceSet = new Set(obsSources);
                const configuredSet = new Set((sl.sources || []).map(s => s.sourceName));
                const obsVisibleSources = sceneExists
                    ? rawItems.filter(i => i.sceneItemEnabled !== false && configuredSet.has(i.sourceName)).map(i => i.sourceName)
                    : [];
                const missingSources = (sl.sources || []).map(s => s.sourceName).filter(n => !obsSourceSet.has(n));

                const placements = [];
                for (const [hostScene, hostSources] of hostItemsList) {
                    if (hostSources.includes(sl.slotScene)) {
                        placements.push({ sceneName: hostScene, mode: 'bare', sourceName: sl.slotScene });
                    }
                    for (const srcName of hostSources) {
                        if (!srcName.startsWith('Frame: ')) continue;
                        const children = frameChildrenMap.get(srcName) || [];
                        if (children.includes(sl.slotScene)) {
                            const assign = borderAssignments[srcName];
                            const profileId = assign?.sceneOverrides?.[hostScene] || assign?.defaultProfileId || '';
                            placements.push({ sceneName: hostScene, mode: 'bordered', sourceName: srcName, borderProfileId: profileId });
                        }
                    }
                }

                let status = 'in_sync';
                let detail = 'All inputs & active source match OBS';
                if (!sceneExists) {
                    status = 'missing_scene';
                    detail = `OBS scene "${sl.slotScene}" not found`;
                } else if (missingSources.length) {
                    status = 'missing_inputs';
                    detail = `Missing in OBS: ${missingSources.join(', ')}`;
                } else if (sl.selectedSource && (obsVisibleSources.length !== 1 || obsVisibleSources[0] !== sl.selectedSource)) {
                    status = 'active_mismatch';
                    detail = `OBS shows ${obsVisibleSources.length ? obsVisibleSources.join(', ') : 'nothing'} (expected ${sl.selectedSource})`;
                } else if (!sl.selectedSource && obsVisibleSources.length > 0) {
                    status = 'active_mismatch';
                    detail = `OBS shows ${obsVisibleSources.join(', ')} (expected Hidden)`;
                }

                slotSync[sl.id] = {
                    status,
                    detail,
                    sceneExists,
                    obsSources,
                    obsVisibleSources,
                    missingSources,
                    placements
                };
            }

            sendJson(res, {
                connected: true,
                checkedAt: Date.now(),
                scenes,
                inputs,
                audioInputs: inputs.filter(i => i.isAudio).map(i => i.inputName),
                slotSync,
                audioMutes
            });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots/discover' && req.method === 'GET') {
            if (!isObsReady()) { sendError(res, 'OBS WebSocket is not connected', 503); return true; }
            const slotScene = String(url.searchParams.get('slotScene') || '').trim();
            const sceneName = String(url.searchParams.get('scene') || '').trim();
            const sceneItemIdParam = url.searchParams.get('sceneItemId');
            const sceneItemId = sceneItemIdParam !== null && sceneItemIdParam !== '' ? Number(sceneItemIdParam) : null;
            if (!slotScene) { sendError(res, 'Missing slot scene', 400); return true; }
            if (sceneName && Number.isInteger(sceneItemId)) {
                const hostItems = (await obsService.callRequest('GetSceneItemList', { sceneName }))?.sceneItems || [];
                const host = hostItems.find(item => item.sceneItemId === sceneItemId && item.sourceName === slotScene);
                if (!host) { sendError(res, 'Selected slot scene is no longer present in this scene', 409); return true; }
            }
            const children = (await obsService.callRequest('GetSceneItemList', { sceneName: slotScene }))?.sceneItems || [];
            sendJson(res, {
                sceneName, slotScene, sceneItemId,
                sources: children.map(child => ({ sourceName: child.sourceName, sceneItemId: child.sceneItemId, visible: child.sceneItemEnabled !== false }))
            });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots/provision' && req.method === 'POST') {
            const body = JSON.parse(await readRequestBody(req, 64 * 1024) || '{}');
            if (!isObsReady()) { sendError(res, 'OBS WebSocket is not connected', 503); return true; }
            const pools = obsLayoutService.getState().sourcePools || [];
            const linkedPool = body.poolId ? pools.find(p => p.id === body.poolId) : null;
            if (body.poolId && !linkedPool) { sendError(res, 'Referenced source pool not found', 404); return true; }
            const name = String(body.name || '').trim();
            const slotScene = String(body.slotScene || (name ? `Slot: ${name}` : '')).trim();
            const draftSources = Array.isArray(body.sources) && body.sources.length
                ? body.sources
                : (linkedPool ? linkedPool.sources : []);
            const slot = normalizeSourceSlot({
                ...body,
                name: name || slotScene,
                slotScene,
                poolId: linkedPool ? linkedPool.id : null,
                conflictMode: body.conflictMode || linkedPool?.conflictMode || 'swap',
                sources: draftSources
            });
            const obsProvision = await ensureSlotSceneInObs(slot);
            await applySingleSlotInObs(slot, slot.selectedSource);
            const saved = obsLayoutService.saveSourceSlot(slot, body.id || '');
            let placement = null;
            if (body.placeInScene) {
                placement = await placeSlotInScene({
                    slot: saved.sourceSlot,
                    sceneName: body.placeInScene,
                    mode: body.placementMode === 'bordered' ? 'bordered' : 'bare',
                    frameSceneName: body.frameSceneName || '',
                    borderProfileId: body.borderProfileId || ''
                });
            }
            sendJson(res, { ok: true, ...saved, obsProvision, placement });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots/place' && req.method === 'POST') {
            const body = JSON.parse(await readRequestBody(req, 32 * 1024) || '{}');
            if (!isObsReady()) { sendError(res, 'OBS WebSocket is not connected', 503); return true; }
            const slot = slots.find(candidate => candidate.id === body.slotId || candidate.id === body.id);
            if (!slot) { sendError(res, 'Source slot not found', 404); return true; }
            const placement = await placeSlotInScene({
                slot,
                sceneName: body.sceneName,
                mode: body.mode === 'bordered' ? 'bordered' : 'bare',
                frameSceneName: body.frameSceneName || '',
                borderProfileId: body.borderProfileId || ''
            });
            sendJson(res, { ok: true, placement });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots/transition' && req.method === 'POST') {
            const body = JSON.parse(await readRequestBody(req, 16 * 1024) || '{}');
            const id = String(body.id || body.slotId || '').trim();
            if (!id) { sendError(res, 'Missing slot ID', 400); return true; }
            const result = obsLayoutService.setSourceSlotTransition(id, {
                showKind: body.showKind,
                showDurationMs: body.showDurationMs,
                showDir: body.showDir,
                hideKind: body.hideKind,
                hideDurationMs: body.hideDurationMs,
                hideDir: body.hideDir
            });
            sendJson(res, { ok: true, ...result });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots/sync-obs' && req.method === 'POST') {
            const body = JSON.parse(await readRequestBody(req, 16 * 1024) || '{}');
            if (!isObsReady()) { sendError(res, 'OBS WebSocket is not connected', 503); return true; }
            const slot = slots.find(candidate => candidate.id === body.id || candidate.id === body.slotId);
            if (!slot) { sendError(res, 'Source slot not found', 404); return true; }
            const obsProvision = await ensureSlotSceneInObs(slot);
            await applySingleSlotInObs(slot, slot.selectedSource);
            sendJson(res, { ok: true, slot, obsProvision });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots' && req.method === 'POST') {
            const body = JSON.parse(await readRequestBody(req, 64 * 1024) || '{}');
            if (!isObsReady()) { sendError(res, 'OBS WebSocket is not connected', 503); return true; }
            const slot = normalizeSourceSlot(body);
            if (body.syncObs) {
                await ensureSlotSceneInObs(slot);
            } else {
                await inspectSlot(slot);
            }
            await applySingleSlotInObs(slot, slot.selectedSource);
            const result = obsLayoutService.saveSourceSlot(slot, body.id || '');
            sendJson(res, { ok: true, ...result });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots/select' && ['GET', 'POST'].includes(req.method)) {
            if (!isObsReady()) { sendError(res, 'OBS WebSocket is not connected', 503); return true; }
            const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 16 * 1024) || '{}') : {
                id: url.searchParams.get('id'),
                sourceName: url.searchParams.get('sourceName') ?? url.searchParams.get('source') ?? '',
                skipConflict: url.searchParams.get('skipConflict') === '1',
                skipAudio: url.searchParams.get('skipAudio') === '1'
            };
            const slot = slots.find(candidate => candidate.id === body.id);
            if (!slot) { sendError(res, 'Source slot not found', 404); return true; }
            const result = await selectSlotSource(slot, body.sourceName, {
                skipConflict: Boolean(body.skipConflict),
                skipAudio: Boolean(body.skipAudio)
            });
            sendJson(res, { ok: true, ...result });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots/cycle' && ['GET', 'POST'].includes(req.method)) {
            if (!isObsReady()) { sendError(res, 'OBS WebSocket is not connected', 503); return true; }
            const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 16 * 1024) || '{}') : {
                id: url.searchParams.get('id'),
                dir: url.searchParams.get('dir') || 'next',
                includeHidden: url.searchParams.get('includeHidden') === '1' || url.searchParams.get('includeHidden') === 'true',
                skipConflict: url.searchParams.get('skipConflict') === '1',
                skipAudio: url.searchParams.get('skipAudio') === '1'
            };
            const slot = slots.find(candidate => candidate.id === body.id || candidate.id === body.slotId);
            if (!slot) { sendError(res, 'Source slot not found', 404); return true; }
            const order = slot.sources.map(s => s.sourceName);
            if (body.includeHidden) order.push('');
            if (!order.length) { sendError(res, 'Slot has no configured sources to cycle', 400); return true; }
            const curIdx = order.indexOf(slot.selectedSource);
            const step = String(body.dir || 'next').toLowerCase() === 'prev' ? -1 : 1;
            const nextIdx = curIdx < 0
                ? (step > 0 ? 0 : order.length - 1)
                : (curIdx + step + order.length) % order.length;
            const result = await selectSlotSource(slot, order[nextIdx], {
                skipConflict: Boolean(body.skipConflict),
                skipAudio: Boolean(body.skipAudio)
            });
            sendJson(res, { ok: true, ...result });
            return true;
        }
        const match = pathname.match(/^\/api\/obs-layout\/source-slots\/([a-z0-9_-]{1,60})$/i);
        if (match && req.method === 'DELETE') {
            const state = obsLayoutService.deleteSourceSlot(match[1]);
            sendJson(res, { ok: true, state });
            return true;
        }
        return false;
    }

    handleRoutes.selectSlotSource = selectSlotSource;
    handleRoutes.applyAudioMutePlan = applyAudioMutePlan;
    return handleRoutes;
};
