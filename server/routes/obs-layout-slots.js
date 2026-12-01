const { readRequestBody, sendJson, sendError } = require('./helpers');
const { normalizeSourceSlot, slotTransform } = require('../services/obs-source-slots');

module.exports = function createSourceSlotRoutes({ obsLayoutService, obsService, isObsReady }) {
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

    async function selectSlotSource(slot, sourceName, { persist = true } = {}) {
        if (!slot.sources.some(source => source.sourceName === sourceName)) throw new Error('Selected source is not allowed in this slot');
        const source = slot.sources.find(candidate => candidate.sourceName === sourceName);
        const { matches } = await inspectSlot(slot);
        const selected = matches.get(sourceName);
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
        for (const [candidateName, child] of matches) {
            if (candidateName === sourceName) continue;
            await obsService.callRequest('SetSceneItemEnabled', {
                sceneName: slot.slotScene,
                sceneItemId: child.sceneItemId,
                sceneItemEnabled: false
            });
        }
        const result = persist ? obsLayoutService.setSourceSlotSelection(slot.id, sourceName) : { sourceSlot: { ...slot, selectedSource: sourceName } };
        return result.sourceSlot;
    }

    async function discover(req, res, url, pathname) {
        if (!pathname.startsWith('/api/obs-layout/source-slots')) return false;
        const slots = obsLayoutService.getState().sourceSlots || [];
        if (pathname === '/api/obs-layout/source-slots' && req.method === 'GET') {
            sendJson(res, { sourceSlots: slots });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots/discover' && req.method === 'GET') {
            if (!isObsReady()) { sendError(res, 'OBS WebSocket is not connected', 503); return true; }
            const sceneName = String(url.searchParams.get('scene') || '').trim();
            const sceneItemId = Number(url.searchParams.get('sceneItemId'));
            const slotScene = String(url.searchParams.get('slotScene') || '').trim();
            if (!sceneName || !slotScene || !Number.isInteger(sceneItemId)) { sendError(res, 'Missing scene, slot scene or scene item ID', 400); return true; }
            const hostItems = (await obsService.callRequest('GetSceneItemList', { sceneName }))?.sceneItems || [];
            const host = hostItems.find(item => item.sceneItemId === sceneItemId && item.sourceName === slotScene);
            if (!host) { sendError(res, 'Selected slot scene is no longer present in this scene', 409); return true; }
            const children = (await obsService.callRequest('GetSceneItemList', { sceneName: slotScene }))?.sceneItems || [];
            sendJson(res, {
                sceneName, slotScene, sceneItemId,
                sources: children.map(child => ({ sourceName: child.sourceName, sceneItemId: child.sceneItemId, visible: child.sceneItemEnabled !== false }))
            });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots' && req.method === 'POST') {
            const body = JSON.parse(await readRequestBody(req, 64 * 1024) || '{}');
            if (!isObsReady()) { sendError(res, 'OBS WebSocket is not connected', 503); return true; }
            const slot = normalizeSourceSlot(body);
            await inspectSlot(slot);
            await selectSlotSource(slot, slot.selectedSource, { persist: false });
            const result = obsLayoutService.saveSourceSlot(slot, body.id || '');
            sendJson(res, { ok: true, ...result });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots/select' && ['GET', 'POST'].includes(req.method)) {
            if (!isObsReady()) { sendError(res, 'OBS WebSocket is not connected', 503); return true; }
            const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 16 * 1024) || '{}') : {
                id: url.searchParams.get('id'), sourceName: url.searchParams.get('sourceName')
            };
            const slot = slots.find(candidate => candidate.id === body.id);
            if (!slot) { sendError(res, 'Source slot not found', 404); return true; }
            const sourceSlot = await selectSlotSource(slot, body.sourceName);
            sendJson(res, { ok: true, sourceSlot });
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

    discover.selectSlotSource = selectSlotSource;
    return discover;
};
