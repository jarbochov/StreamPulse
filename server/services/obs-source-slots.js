const crypto = require('crypto');

const FIT_MODES = ['fill', 'fit', 'stretch'];

function normalizeSourceSlot(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('Missing source slot');
    const sceneName = String(raw.sceneName || '').trim().slice(0, 120);
    const slotScene = String(raw.slotScene || '').trim().slice(0, 120);
    const sceneItemId = Number(raw.sceneItemId);
    const name = String(raw.name || slotScene || '').trim().slice(0, 80);
    if (!sceneName || !slotScene || !name || !Number.isInteger(sceneItemId) || sceneItemId < 0) {
        throw new Error('A source slot needs a name, host scene, slot scene and valid scene item ID');
    }
    const id = raw.id || `slot-${crypto.randomBytes(6).toString('hex')}`;
    if (!/^[a-z0-9_-]{1,60}$/i.test(id)) throw new Error('Invalid source slot ID');
    const sources = Array.isArray(raw.sources) ? raw.sources.slice(0, 40).map(value => {
        if (typeof value === 'string') value = { sourceName: value };
        const sourceName = String(value?.sourceName || '').trim().slice(0, 120);
        if (!sourceName) return null;
        return {
            sourceName,
            fit: FIT_MODES.includes(value.fit) ? value.fit : 'fill',
            zoom: Math.max(0.1, Math.min(5, Number(value.zoom) || 1)),
            panX: Math.max(-100, Math.min(100, Number(value.panX) || 0)),
            panY: Math.max(-100, Math.min(100, Number(value.panY) || 0)),
            cropLeft: Math.max(0, Math.round(Number(value.cropLeft) || 0)),
            cropRight: Math.max(0, Math.round(Number(value.cropRight) || 0)),
            cropTop: Math.max(0, Math.round(Number(value.cropTop) || 0)),
            cropBottom: Math.max(0, Math.round(Number(value.cropBottom) || 0))
        };
    }).filter(Boolean) : [];
    if (!sources.length) throw new Error('Add at least one source to this slot');
    const unique = [...new Map(sources.map(source => [source.sourceName, source])).values()];
    const selectedSource = unique.some(source => source.sourceName === raw.selectedSource)
        ? raw.selectedSource : unique[0].sourceName;
    return {
        id, name, sceneName, slotScene, sceneItemId,
        width: Math.max(8, Math.round(Number(raw.width) || 1920)),
        height: Math.max(8, Math.round(Number(raw.height) || 1080)),
        selectedSource,
        sources: unique
    };
}

function slotTransform(slot, source) {
    const width = Math.max(8, Number(slot.width) || 1920);
    const height = Math.max(8, Number(slot.height) || 1080);
    const zoom = Math.max(0.1, Math.min(5, Number(source.zoom) || 1));
    return {
        positionX: width / 2 + (width * (Number(source.panX) || 0) / 100),
        positionY: height / 2 + (height * (Number(source.panY) || 0) / 100),
        alignment: 0,
        boundsAlignment: 0,
        boundsType: source.fit === 'fit' ? 'OBS_BOUNDS_SCALE_INNER'
            : source.fit === 'stretch' ? 'OBS_BOUNDS_STRETCH'
                : 'OBS_BOUNDS_SCALE_OUTER',
        boundsWidth: Math.max(1, Math.round(width * zoom)),
        boundsHeight: Math.max(1, Math.round(height * zoom)),
        cropLeft: source.cropLeft,
        cropRight: source.cropRight,
        cropTop: source.cropTop,
        cropBottom: source.cropBottom
    };
}

module.exports = { FIT_MODES, normalizeSourceSlot, slotTransform };
