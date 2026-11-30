const TRANSFORM_KEYS = ['positionX', 'positionY', 'scaleX', 'scaleY', 'rotation', 'alignment', 'boundsType', 'boundsAlignment', 'boundsWidth', 'boundsHeight', 'cropToBounds'];
const CROP_KEYS = ['cropLeft', 'cropRight', 'cropTop', 'cropBottom'];

function targetKey(item) {
    return JSON.stringify([item.sceneName, item.containerName || item.sceneName, item.sceneItemId]);
}

function writableTransform(raw = {}) {
    const result = {};
    for (const key of [...TRANSFORM_KEYS, ...CROP_KEYS]) {
        if (raw[key] === undefined || raw[key] === null) continue;
        if (key === 'boundsType') {
            if (/^OBS_BOUNDS_(NONE|STRETCH|SCALE_INNER|SCALE_OUTER|SCALE_TO_WIDTH|SCALE_TO_HEIGHT|MAX_ONLY)$/.test(raw[key])) result[key] = raw[key];
        } else if (key === 'cropToBounds') {
            if (typeof raw[key] === 'boolean') result[key] = raw[key];
        } else if (Number.isFinite(Number(raw[key]))) {
            const value = Number(raw[key]);
            // OBS reports zero unused bounds, but rejects bounds below 1 in write requests.
            if ((key === 'boundsWidth' || key === 'boundsHeight') && value < 1) continue;
            result[key] = CROP_KEYS.includes(key) ? Math.max(0, Math.round(value))
                : ['alignment', 'boundsAlignment'].includes(key) ? Math.max(0, Math.round(value)) : value;
        }
    }
    return result;
}

function statePatch(state) {
    const tx = writableTransform(state.transform);
    return Object.fromEntries(Object.entries(tx).filter(([key]) =>
        CROP_KEYS.includes(key) ? state.applyMask.crop : state.applyMask.transform));
}

function matchesState(state, transform, visible) {
    if (state.applyMask.visible && state.visible !== visible) return false;
    return Object.entries(statePatch(state)).every(([key, value]) => {
        if (typeof value !== 'number') return (transform[key] ?? (key === 'cropToBounds' ? false : undefined)) === value;
        const actual = Number(transform[key] ?? (CROP_KEYS.includes(key) || key === 'rotation' ? 0 : NaN));
        return Number.isFinite(actual) && Math.abs(actual - value) <= (key.startsWith('scale') ? 0.0001 : 0.5);
    });
}

module.exports = { TRANSFORM_KEYS, CROP_KEYS, targetKey, writableTransform, statePatch, matchesState };
