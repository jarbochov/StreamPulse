const crypto = require('crypto');
const { writableTransform, statePatch } = require('../../shared/obs-layout-state.cjs');
const { PATH_TYPES, EASINGS } = require('../../shared/obs-layout.cjs');

function normalizeSourceState(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('Missing source state');
    const sceneName = String(raw.sceneName || '').trim().slice(0, 120);
    const containerName = String(raw.containerName || sceneName).trim().slice(0, 120);
    const sourceName = String(raw.sourceName || '').trim().slice(0, 120);
    const sceneItemId = Number(raw.sceneItemId);
    const name = String(raw.name || '').trim().slice(0, 80);
    if (!sceneName || !containerName || !sourceName || !name || raw.sceneItemId == null || !Number.isInteger(sceneItemId) || sceneItemId < 0) {
        throw new Error('A state needs a name, scene, source and valid scene item ID');
    }
    const id = raw.id || `state-${crypto.randomBytes(6).toString('hex')}`;
    if (!/^[a-z0-9_-]{1,60}$/i.test(id)) throw new Error('Invalid source state ID');
    const applyMask = Object.fromEntries(['transform', 'crop', 'visible'].map(key => [key, raw.applyMask?.[key] !== false]));
    if (!Object.values(applyMask).some(Boolean)) throw new Error('Select at least one property group');
    const state = {
        id, name, sceneName, containerName, sourceName, sceneItemId, applyMask,
        transform: writableTransform(raw.transform),
        visible: raw.visible !== false,
        durationMs: Math.max(0, Math.min(3000, Number(raw.durationMs ?? 450) || 0)),
        transitionType: ['cut', 'fade'].includes(raw.transitionType) ? raw.transitionType : 'move',
        easing: EASINGS.includes(raw.easing) ? raw.easing : 'ease-in-out',
        pathType: PATH_TYPES.includes(raw.pathType) ? raw.pathType : 'direct',
        pathCurve: Math.max(-1, Math.min(1, Number(raw.pathCurve ?? 0.28) || 0)),
        waypoints: Array.isArray(raw.waypoints) ? raw.waypoints.slice(0, 6)
            .filter(p => Number.isFinite(p?.x) && Number.isFinite(p?.y)).map(p => ({ x: p.x, y: p.y })) : []
    };
    if (!applyMask.visible && !Object.keys(statePatch(state)).length) throw new Error('State has no controlled properties');
    return state;
}

module.exports = { normalizeSourceState };
