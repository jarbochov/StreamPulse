'use strict';

const { readRequestBody, sendJson, sendError } = require('./helpers');
const { resolveTarget } = require('../services/obs-layout-targets');

const ZERO_CROP = { cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 };

module.exports = function createCropResetRoutes({ obsLayoutService, obsService, isObsReady, lockFraming }) {
    return async function handleCropReset(req, res, url, pathname) {
        if (pathname !== '/api/obs-layout/crop/reset' || !['GET', 'POST'].includes(req.method)) return false;
        if (!isObsReady()) {
            sendError(res, 'OBS WebSocket is not connected', 503);
            return true;
        }
        const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 16 * 1024) || '{}') : {};
        const field = name => String(url.searchParams.get(name) ?? body[name] ?? '').trim();
        const mode = field('mode');
        if (!['gpu', 'placement', 'slot'].includes(mode)) throw new Error('Choose gpu, placement or slot crop');

        if (mode === 'gpu') {
            const sourceName = field('sourceName') || field('source');
            if (!sourceName) throw new Error('Missing sourceName');
            const release = await lockFraming(sourceName);
            try {
                const previous = obsLayoutService.getState().sources?.[sourceName];
                if (!previous) throw Object.assign(new Error('No StreamPulse Aspect settings exist for this source'), { statusCode: 404 });
                const result = await obsService.callRequest('GetSourceFilterList', { sourceName });
                const filter = (result?.filters || []).find(f =>
                    (f.filterKind === 'streampulse_aspect_filter' || f.filterName === 'StreamPulse Aspect') && f.filterEnabled !== false);
                if (!filter) throw Object.assign(new Error('An enabled StreamPulse Aspect filter is required on the selected source'), { statusCode: 409 });
                let saved;
                try {
                    saved = obsLayoutService.setSourceAspect(sourceName, ZERO_CROP);
                    await obsService.callRequest('SetSourceFilterSettings', {
                        sourceName, filterName: filter.filterName, filterSettings: { sync_revision: Date.now() }, overlay: true
                    });
                } catch (error) {
                    try { obsLayoutService.setSourceAspect(sourceName, previous); } catch { /* best-effort restore */ }
                    throw error;
                }
                sendJson(res, { ok: true, mode, sourceName, aspect: saved.aspect, state: saved.state });
            } finally {
                release();
            }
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
        }
        sendJson(res, { ok: true, mode, sceneName, containerName, sourceName, sceneItemId: item.sceneItemId, ...(state ? { state } : {}) });
        return true;
    };
};
