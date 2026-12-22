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
    // Unbounded items keep stale bounds sizes in OBS; never replay or compare them.
    if (result.boundsType === 'OBS_BOUNDS_NONE') {
        delete result.boundsWidth;
        delete result.boundsHeight;
    }
    return result;
}

function normalizeBrowserSize(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const width = Math.round(Number(raw.width));
    const height = Math.round(Number(raw.height));
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 16 || height < 16) return null;
    return {
        width: Math.max(16, Math.min(8192, width)),
        height: Math.max(16, Math.min(8192, height))
    };
}

function statePatch(state) {
    const tx = writableTransform(state.transform);
    return Object.fromEntries(Object.entries(tx).filter(([key]) =>
        CROP_KEYS.includes(key) ? state.applyMask.crop : state.applyMask.transform));
}

function matchesState(state, transform, visible, extras = null) {
    if (state.applyMask.visible && state.visible !== visible) return false;
    const txMatch = Object.entries(statePatch(state)).every(([key, value]) => {
        if (typeof value !== 'number') return (transform[key] ?? (key === 'cropToBounds' ? false : undefined)) === value;
        const actual = Number(transform[key] ?? (CROP_KEYS.includes(key) || key === 'rotation' ? 0 : NaN));
        return Number.isFinite(actual) && Math.abs(actual - value) <= (key.startsWith('scale') ? 0.0001 : 0.5);
    });
    if (!txMatch) return false;
    if (state.applyMask?.browserSize && state.browserSize) {
        const liveSize = extras?.browserSize || normalizeBrowserSize({
            width: transform?.sourceWidth,
            height: transform?.sourceHeight
        });
        if (!liveSize) return false;
        if (Math.abs(liveSize.width - state.browserSize.width) > 1) return false;
        if (Math.abs(liveSize.height - state.browserSize.height) > 1) return false;
    }
    if (extras && state.applyMask?.aspect && state.aspect && extras.aspect) {
        const want = state.aspect;
        const live = extras.aspect;
        if (String(want.ratio || 'native') !== String(live.ratio || 'native')) return false;
        if (Math.abs((Number(want.zoom) || 1) - (Number(live.zoom) || 1)) > 0.01) return false;
        if (Math.abs((Number(want.panX) || 0) - (Number(live.panX) || 0)) > 0.5) return false;
        if (Math.abs((Number(want.panY) || 0) - (Number(live.panY) || 0)) > 0.5) return false;
    }
    if (extras && state.applyMask?.border && state.border && extras.border) {
        const want = state.border;
        const live = extras.border;
        if (want.profileId && String(want.profileId) !== String(live.profileId || 'none')) return false;
        if (typeof want.standby === 'boolean' && Boolean(live.standby) !== want.standby) return false;
    }
    return true;
}

module.exports = { TRANSFORM_KEYS, CROP_KEYS, targetKey, writableTransform, normalizeBrowserSize, statePatch, matchesState };
