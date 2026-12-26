'use strict';

const { readRequestBody, sendJson, sendError } = require('./helpers');
const { resolveTarget } = require('../services/obs-layout-targets');

const ZERO_CROP = { cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 };
const NATIVE_FRAMING = { ...ZERO_CROP, ratio: 'native', zoom: 1, panX: 0, panY: 0 };

module.exports = function createCropResetRoutes({
    obsLayoutService,
    obsService,
    obsBordersService,
    isObsReady,
    lockFraming,
    resolveFrameWrappers,
    findSourceItemsAcrossScenes,
    resolveNativeSourceDims,
    computeAspectCrop,
    computeAnchoredTransform,
    computeBorderScreenRects,
    animateTransforms,
    slotTransform
}) {
    async function restoreGpuTarget(targetSource, { restoreNative = false, requireExisting = true } = {}) {
        const release = await lockFraming(targetSource);
        try {
            const previous = obsLayoutService.getState().sources?.[targetSource];
            if (!previous) {
                if (requireExisting) throw Object.assign(new Error('No StreamPulse Aspect settings exist for this source'), { statusCode: 404 });
                return null;
            }
            const result = await obsService.callRequest('GetSourceFilterList', { sourceName: targetSource }).catch(() => ({ filters: [] }));
            const filters = Array.isArray(result?.filters) ? result.filters : [];
            const filter = filters.find(f =>
                (f.filterKind === 'streampulse_aspect_filter' || f.filterName === 'StreamPulse Aspect') && f.filterEnabled !== false);
            if (!filter) {
                if (requireExisting) throw Object.assign(new Error('An enabled StreamPulse Aspect filter is required on the selected source'), { statusCode: 409 });
                return null;
            }
            const hasBorderFilter = filters.some(f =>
                (f.filterKind === 'streampulse_border_filter' || f.filterName === 'StreamPulse Border') && f.filterEnabled !== false);
            const patch = restoreNative ? NATIVE_FRAMING : ZERO_CROP;
            let saved;
            try {
                saved = obsLayoutService.setSourceAspect(targetSource, patch);
                await obsService.callRequest('SetSourceFilterSettings', {
                    sourceName: targetSource,
                    filterName: filter.filterName,
                    filterSettings: { sync_revision: Date.now() },
                    overlay: true
                });
            } catch (error) {
                try { obsLayoutService.setSourceAspect(targetSource, previous); } catch { /* best-effort restore */ }
                throw error;
            }

            // Restore OBS scene item transform dimensions back to uncropped native size when
            // trim-edges/auto-crop previously shrank the item box, without touching unrelated native OBS crops.
            const prevHadCropOrRatio = Boolean(
                Number(previous.cropLeft) || Number(previous.cropRight) || Number(previous.cropTop) || Number(previous.cropBottom)
                || (restoreNative && previous.ratio && previous.ratio !== 'native')
            );
            if (prevHadCropOrRatio && findSourceItemsAcrossScenes && resolveNativeSourceDims && computeAspectCrop && computeAnchoredTransform && animateTransforms) {
                try {
                    const slotSceneNames = new Set((obsLayoutService.getState().sourceSlots || []).map(s => s.slotScene));
                    const matches = await findSourceItemsAcrossScenes(targetSource);
                    const borderManifest = hasBorderFilter && obsBordersService ? obsBordersService.syncResolvedManifest() : null;
                    const animEntries = [];
                    for (const { sceneName: sc, containerName, item: it } of matches) {
                        if (slotSceneNames.has(sc)) continue;
                        const txRes = await obsService.callRequest('GetSceneItemTransform', {
                            sceneName: containerName,
                            sceneItemId: it.sceneItemId
                        }).catch(() => null);
                        const curTx = txRes?.sceneItemTransform;
                        if (!curTx || !(Number(curTx.sourceWidth) > 0) || !(Number(curTx.sourceHeight) > 0)) continue;
                        let borderPad = 0;
                        let curBaseW = curTx.sourceWidth;
                        let curBaseH = curTx.sourceHeight;
                        if (hasBorderFilter && obsBordersService && borderManifest && computeBorderScreenRects) {
                            const prof = obsBordersService.resolveManifestProfileForSource(borderManifest, targetSource, sc);
                            const bRects = prof ? computeBorderScreenRects(curTx, prof) : null;
                            if (bRects) {
                                borderPad = bRects.pad;
                                curBaseW = bRects.baseW;
                                curBaseH = bRects.baseH;
                            }
                        }
                        const origDims = resolveNativeSourceDims(targetSource, curBaseW, curBaseH, previous, true);
                        const crop = computeAspectCrop(origDims.w, origDims.h, saved.aspect);
                        const anchored = computeAnchoredTransform(curTx, crop.outW + borderPad * 2, crop.outH + borderPad * 2, {
                            resizeMode: saved.aspect.resizeMode,
                            anchor: saved.aspect.anchor
                        });
                        animEntries.push({
                            sceneName: sc,
                            containerName,
                            sceneItemId: it.sceneItemId,
                            sourceName: targetSource,
                            from: curTx,
                            to: anchored.patch
                        });
                    }
                    if (animEntries.length) {
                        await animateTransforms(animEntries, {
                            durationMs: saved.aspect.durationMs ?? 250,
                            transitionType: 'move',
                            pathType: 'direct',
                            easing: 'ease-in-out'
                        });
                    }
                } catch { /* best-effort box restore */ }
            }

            return { sourceName: targetSource, aspect: saved.aspect, state: saved.state };
        } finally {
            release();
        }
    }

    async function resetPlacementNativeCrop(targetSource, { restoreDimensions = true } = {}) {
        if (!findSourceItemsAcrossScenes) return [];
        const matches = await findSourceItemsAcrossScenes(targetSource);
        const updated = [];
        const animEntries = [];
        for (const { sceneName: sc, containerName, item: it } of matches) {
            const txRes = await obsService.callRequest('GetSceneItemTransform', {
                sceneName: containerName,
                sceneItemId: it.sceneItemId
            }).catch(() => null);
            const curTx = txRes?.sceneItemTransform;
            if (!curTx) continue;
            const hasCrop = ['cropLeft', 'cropRight', 'cropTop', 'cropBottom'].some(k => Number(curTx[k]) > 0);
            if (!hasCrop) continue;
            const patch = { ...ZERO_CROP };
            if (restoreDimensions && computeAnchoredTransform && Number(curTx.sourceWidth) > 0 && Number(curTx.sourceHeight) > 0) {
                const anchored = computeAnchoredTransform(curTx, curTx.sourceWidth, curTx.sourceHeight, {
                    resizeMode: 'trim-edges',
                    anchor: 'c'
                });
                Object.assign(patch, anchored.patch, ZERO_CROP);
            }
            if (animateTransforms) {
                animEntries.push({
                    sceneName: sc,
                    containerName,
                    sceneItemId: it.sceneItemId,
                    sourceName: targetSource,
                    from: curTx,
                    to: patch
                });
            } else {
                await obsService.callRequest('SetSceneItemTransform', {
                    sceneName: containerName,
                    sceneItemId: it.sceneItemId,
                    sceneItemTransform: patch
                });
            }
            updated.push({ sceneName: sc, containerName, sceneItemId: it.sceneItemId, sourceName: targetSource });
        }
        if (animEntries.length && animateTransforms) {
            await animateTransforms(animEntries, { durationMs: 250, transitionType: 'move', pathType: 'direct', easing: 'ease-in-out' });
        }
        return updated;
    }

    return async function handleCropReset(req, res, url, pathname) {
        if (pathname !== '/api/obs-layout/crop/reset' || !['GET', 'POST'].includes(req.method)) return false;
        if (!isObsReady()) {
            sendError(res, 'OBS WebSocket is not connected', 503);
            return true;
        }
        const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 16 * 1024) || '{}') : {};
        const field = name => String(url.searchParams.get(name) ?? body[name] ?? '').trim();
        const mode = field('mode');
        if (!['auto', 'gpu', 'placement', 'slot'].includes(mode)) throw new Error('Choose auto, gpu, placement or slot crop');

        // Smart Auto Reset: mirrors /api/obs-layout/auto-crop target resolution and restores native uncropped framing
        if (mode === 'auto') {
            let slotId = field('slotId');
            const reqSource = field('sourceName') || field('source');
            const restoreNative = !(body.restoreNative === false || url.searchParams.get('restoreNative') === '0');
            const layoutState = obsLayoutService.getState();
            const resetTargets = [];
            let frameTarget = '';
            if (!slotId && reqSource && layoutState.sourceSlots?.length) {
                let slot = layoutState.sourceSlots.find(s => s.slotScene === reqSource);
                if (!slot) {
                    const nested = await obsService.callRequest('GetSceneItemList', { sceneName: reqSource }).catch(() => null);
                    if (nested?.sceneItems?.length === 1) {
                        const candidateSlot = layoutState.sourceSlots.find(s => s.slotScene === nested.sceneItems[0].sourceName);
                        if (candidateSlot) {
                            const knownWrappers = resolveFrameWrappers ? await resolveFrameWrappers(candidateSlot.slotScene).catch(() => []) : [];
                            if (reqSource.startsWith('Frame: ') || knownWrappers.includes(reqSource)) {
                                slot = candidateSlot;
                                frameTarget = reqSource;
                            }
                        }
                    }
                }
                if (slot) slotId = slot.id;
            }

            if (slotId) {
                const slot = (layoutState.sourceSlots || []).find(entry => entry.id === slotId);
                if (!slot) throw Object.assign(new Error('Source Slot not found'), { statusCode: 404 });
                // Pre-validate Slot input target before mutating GPU Aspect filters
                const inputName = field('slotId') ? reqSource || slot.selectedSource : slot.selectedSource;
                let slotResetPlan = null;
                if (inputName && slot.sources.some(s => s.sourceName === inputName)) {
                    const srcCfg = slot.sources.find(s => s.sourceName === inputName);
                    const hasSlotCrop = Object.keys(ZERO_CROP).some(k => Number(srcCfg?.[k]) > 0)
                        || (restoreNative && (Number(srcCfg?.zoom) !== 1 || Number(srcCfg?.panX) || Number(srcCfg?.panY)));
                    if (hasSlotCrop) {
                        const patch = restoreNative ? { ...ZERO_CROP, zoom: 1, panX: 0, panY: 0 } : ZERO_CROP;
                        const item = await resolveTarget(obsService, {
                            sceneName: slot.slotScene, containerName: slot.slotScene, sourceName: inputName
                        });
                        const latest = obsLayoutService.getState().sourceSlots.find(s => s.id === slot.id);
                        const latestInput = latest?.sources.find(s => s.sourceName === inputName);
                        if (!latest || latest.slotScene !== slot.slotScene || !latestInput
                            || Object.keys(patch).some(k => latestInput[k] !== srcCfg[k])) {
                            throw Object.assign(new Error('Source Slot changed during reset; refresh and try again'), { statusCode: 409 });
                        }
                        slotResetPlan = { srcCfg, patch, item };
                    }
                }
                const wrappers = frameTarget ? [frameTarget]
                    : resolveFrameWrappers ? await resolveFrameWrappers(slot.slotScene) : [];
                const gpuCandidates = [...new Set([...wrappers, slot.slotScene])];
                const gpuBackups = [];
                for (const target of gpuCandidates) {
                    const prevAspect = obsLayoutService.getState().sources?.[target]
                        ? { ...obsLayoutService.getState().sources[target] }
                        : null;
                    const r = await restoreGpuTarget(target, { restoreNative, requireExisting: false });
                    if (r) {
                        gpuBackups.push({ target, prevAspect });
                        resetTargets.push({ kind: 'gpu', sourceName: target, aspect: r.aspect });
                    }
                }
                if (slotResetPlan) {
                    const { srcCfg, patch, item } = slotResetPlan;
                    const latest = obsLayoutService.getState().sourceSlots.find(s => s.id === slot.id);
                    const latestInput = latest?.sources.find(s => s.sourceName === inputName);
                    const rollbackGpu = async () => {
                        for (const { target, prevAspect } of gpuBackups) {
                            if (!prevAspect) continue;
                            try {
                                obsLayoutService.setSourceAspect(target, prevAspect);
                            } catch { /* best-effort GPU restore */ }
                        }
                    };
                    if (!latest || latest.slotScene !== slot.slotScene || !latestInput
                        || Object.keys(patch).some(k => latestInput[k] !== srcCfg[k])) {
                        await rollbackGpu();
                        throw Object.assign(new Error('Source Slot changed during reset; refresh and try again'), { statusCode: 409 });
                    }
                    const updatedSources = latest.sources.map(s => s.sourceName === inputName ? { ...s, ...patch } : s);
                    try {
                        const savedSlot = obsLayoutService.saveSourceSlot({ ...latest, sources: updatedSources }, slot.id);
                        const updatedSrc = savedSlot.sourceSlot.sources.find(s => s.sourceName === inputName);
                        await obsService.callRequest('SetSceneItemTransform', {
                            sceneName: slot.slotScene,
                            sceneItemId: item.sceneItemId,
                            sceneItemTransform: slotTransform ? slotTransform(savedSlot.sourceSlot, updatedSrc) : ZERO_CROP
                        });
                    } catch (error) {
                        try {
                            const current = obsLayoutService.getState().sourceSlots.find(s => s.id === slot.id);
                            const input = current?.sources.find(s => s.sourceName === inputName);
                            if (input && Object.keys(patch).every(k => input[k] === patch[k])) {
                                const previous = Object.fromEntries(Object.keys(patch).map(k => [k, srcCfg[k]]));
                                obsLayoutService.saveSourceSlot({
                                    ...current, sources: current.sources.map(s => s.sourceName === inputName ? { ...s, ...previous } : s)
                                }, current.id);
                            }
                        } catch { /* best-effort restore */ }
                        await rollbackGpu();
                        throw error;
                    }
                    resetTargets.push({ kind: 'slot', slotId: slot.id, sourceName: inputName });
                }
                if (!resetTargets.length && reqSource) {
                    const placed = await resetPlacementNativeCrop(reqSource, { restoreDimensions: true });
                    for (const p of placed) resetTargets.push({ kind: 'placement', ...p });
                }
                sendJson(res, {
                    ok: true,
                    mode: 'auto',
                    slotId: slot.id,
                    restoreNative,
                    resetTargets,
                    state: obsLayoutService.getState()
                });
                return true;
            }

            if (!reqSource) throw new Error('Specify a sourceName or slotId to reset crop');
            const wrappers = resolveFrameWrappers ? await resolveFrameWrappers(reqSource).catch(() => []) : [];
            const gpuCandidates = wrappers.length ? [...wrappers, reqSource] : [reqSource];
            for (const target of gpuCandidates) {
                const r = await restoreGpuTarget(target, { restoreNative, requireExisting: false });
                if (r) resetTargets.push({ kind: 'gpu', sourceName: target, aspect: r.aspect });
            }
            if (!resetTargets.length) {
                const placed = await resetPlacementNativeCrop(reqSource, { restoreDimensions: true });
                for (const p of placed) resetTargets.push({ kind: 'placement', ...p });
            }
            sendJson(res, {
                ok: true,
                mode: 'auto',
                sourceName: reqSource,
                restoreNative,
                resetTargets,
                state: obsLayoutService.getState()
            });
            return true;
        }

        if (mode === 'gpu') {
            const reqSource = field('sourceName') || field('source');
            if (!reqSource) throw new Error('Missing sourceName');
            const restoreNative = body.restoreNative === true || url.searchParams.get('restoreNative') === '1';
            const stateSources = obsLayoutService.getState().sources || {};
            const wrappers = resolveFrameWrappers ? await resolveFrameWrappers(reqSource) : [];
            const targets = [...new Set([...wrappers, reqSource])];
            const results = [];
            for (const target of targets) {
                const result = await restoreGpuTarget(target, { restoreNative, requireExisting: !wrappers.length });
                if (result) results.push(result);
            }
            if (!results.length) {
                const hasSettings = targets.some(target => stateSources[target]);
                throw Object.assign(new Error(hasSettings
                    ? 'An enabled StreamPulse Aspect filter is required on the selected source or Frame wrapper'
                    : 'No StreamPulse Aspect settings exist for this source or Frame wrapper'), { statusCode: hasSettings ? 409 : 404 });
            }
            const wasRedirected = results.some(r => r.sourceName !== reqSource);
            sendJson(res, {
                ok: true,
                mode,
                sourceName: results[0].sourceName,
                aspect: results[0].aspect,
                ...(wasRedirected ? { redirectedFrom: reqSource, targets: results.map(({ sourceName, aspect }) => ({ sourceName, aspect })) } : {}),
                state: obsLayoutService.getState()
            });
            return true;
        }

        let sceneName, containerName, sourceName, sceneItemId, slot;
        if (mode === 'slot') {
            const slotId = field('slotId');
            sourceName = field('sourceName');
            slot = (obsLayoutService.getState().sourceSlots || []).find(entry => entry.id === slotId);
            if (!slot) throw Object.assign(new Error('Source Slot not found'), { statusCode: 404 });
            if (!sourceName || !slot.sources.some(source => source.sourceName === sourceName)) {
                throw new Error('Select a configured Source Slot input');
            }
            sceneName = containerName = slot.slotScene;
        } else {
            sceneName = field('sceneName');
            containerName = field('containerName') || sceneName;
            sourceName = field('sourceName');
            const itemId = field('sceneItemId');
            if (!sceneName || !sourceName || !/^\d+$/.test(itemId)) {
                throw new Error('Select a scene, source and exact scene item ID');
            }
            sceneItemId = Number(itemId);
        }
        const item = await resolveTarget(obsService, { sceneName, containerName, sourceName, sceneItemId });
        const current = await obsService.callRequest('GetSceneItemTransform', { sceneName: containerName, sceneItemId: item.sceneItemId });
        if (!current?.sceneItemTransform) throw new Error('Could not read the current OBS scene item transform');
        await obsService.callRequest('SetSceneItemTransform', {
            sceneName: containerName, sceneItemId: item.sceneItemId, sceneItemTransform: ZERO_CROP
        });
        let state;
        if (slot) {
            let latest;
            let saveAttempted = false;
            try {
                latest = (obsLayoutService.getState().sourceSlots || []).find(entry => entry.id === slot.id);
                if (!latest || latest.slotScene !== slot.slotScene || !latest.sources.some(source => source.sourceName === sourceName)) {
                    throw Object.assign(new Error('Source Slot changed during reset; refresh and try again'), { statusCode: 409 });
                }
                const before = slot.sources.find(source => source.sourceName === sourceName);
                const now = latest.sources.find(source => source.sourceName === sourceName);
                if (Object.keys(ZERO_CROP).some(key => before[key] !== now[key])) {
                    throw Object.assign(new Error('Source Slot crop changed during reset; refresh and try again'), { statusCode: 409 });
                }
                const sources = latest.sources.map(source => source.sourceName === sourceName ? { ...source, ...ZERO_CROP } : source);
                saveAttempted = true;
                state = obsLayoutService.saveSourceSlot({ ...latest, sources }, latest.id).state;
            } catch (error) {
                if (saveAttempted) {
                    try { obsLayoutService.saveSourceSlot(latest, latest.id); } catch { /* best-effort restore */ }
                }
                const original = Object.fromEntries(Object.keys(ZERO_CROP).map(key => [key, Number(current.sceneItemTransform[key]) || 0]));
                try {
                    const after = await obsService.callRequest('GetSceneItemTransform', { sceneName: containerName, sceneItemId: item.sceneItemId });
                    if (after?.sceneItemTransform && Object.keys(ZERO_CROP).every(key => !Number(after.sceneItemTransform[key]))) {
                        await obsService.callRequest('SetSceneItemTransform', {
                            sceneName: containerName, sceneItemId: item.sceneItemId, sceneItemTransform: original
                        });
                    }
                } catch { /* OBS may be disconnected */ }
                throw error;
            }
            // If Auto-Crop was applied to this slot's Frame: wrapper (or Slot: scene GPU Aspect filter),
            // also clear that GPU crop so resetting a Source Slot actually undoes Auto-Crop!
            const resetWrapperParam = url.searchParams.get('resetWrapper');
            const shouldResetWrapper = body.resetWrapper !== false && resetWrapperParam !== '0' && resetWrapperParam !== 'false';
            if (shouldResetWrapper) {
                const wrappers = resolveFrameWrappers ? await resolveFrameWrappers(slot.slotScene).catch(() => []) : [];
                for (const target of [...new Set([...wrappers, slot.slotScene])]) {
                    try {
                        const r = await restoreGpuTarget(target, { restoreNative: false, requireExisting: false });
                        if (r?.state) state = r.state;
                    } catch { /* wrapper may not have Aspect filter */ }
                }
            }
        }
        sendJson(res, { ok: true, mode, sceneName, containerName, sourceName, sceneItemId: item.sceneItemId, ...(state ? { state } : {}) });
        return true;
    };
};
