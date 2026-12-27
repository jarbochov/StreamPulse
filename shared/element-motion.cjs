'use strict';

const easing = require('../public/js/motion-easing.js');

const MOTION_EFFECTS = Object.freeze([
    ['none', 'Cut / Appear'], ['fade', 'Fade'], ['slide', 'Slide'], ['swipe', 'Swipe'],
    ['wipe', 'Wipe'], ['zoom', 'Zoom'], ['pop', 'Pop'], ['blur', 'Blur'], ['path', 'Motion Path']
]);
const DIRECTIONS = Object.freeze(['left', 'right', 'up', 'down']);
const finite = (value, min, max, fallback) => Number.isFinite(Number(value)) ? Math.max(min, Math.min(max, Number(value))) : fallback;
const point = (raw, fallback) => ({ x: finite(raw?.x, -200, 200, fallback.x), y: finite(raw?.y, -200, 200, fallback.y) });
const DEFAULT_PATH = Object.freeze([{ x: -30, y: 0 }, { x: -20, y: -15 }, { x: -10, y: -15 }, { x: 0, y: 0 }]);

function normalizeEffect(raw = {}, defaults = {}) {
    const type = MOTION_EFFECTS.some(([id]) => id === raw?.type) ? raw.type : (defaults.type || 'none');
    const fallbackDuration = defaults.durationSec ?? 0.6;
    const rawDuration = raw?.durationSec;
    const durationSec = type === 'none'
        ? 0
        : (rawDuration === '' || rawDuration == null || !(Number(rawDuration) > 0)
            ? fallbackDuration
            : finite(rawDuration, 0.05, 30, fallbackDuration));
    return {
        type,
        direction: DIRECTIONS.includes(raw?.direction) ? raw.direction : (defaults.direction || 'left'),
        durationSec,
        delaySec: type === 'none' ? 0 : finite(raw?.delaySec, 0, 60, 0),
        easing: easing.isEasing(raw?.easing) ? raw.easing : 'quint-out',
        distance: finite(raw?.distance, 0, 200, defaults.distance ?? 25),
        path: DEFAULT_PATH.map((p, index) => point(raw?.path?.[index], p))
    };
}

function normalizeItemMotion(raw = {}) {
    return {
        startMode: ['with-previous', 'after-previous', 'at', 'build'].includes(raw.startMode) ? raw.startMode : 'with-previous',
        atSec: finite(raw.atSec, 0, 3600, 0),
        delaySec: finite(raw.delaySec, 0, 3600, 0),
        buildIndex: Math.round(finite(raw.buildIndex, 1, 64, 1)),
        enter: raw.enter?.type === 'inherit' ? { type: 'inherit' } : normalizeEffect(raw.enter),
        exit: raw.exit?.type === 'inherit' ? { type: 'inherit' } : normalizeEffect(raw.exit),
        emphasis: {
            type: ['none', 'pulse', 'float', 'wave', 'wiggle', 'bounce', 'path'].includes(raw.emphasis?.type) ? raw.emphasis.type : 'none',
            durationSec: finite(raw.emphasis?.durationSec, 0.1, 60, 3),
            delaySec: finite(raw.emphasis?.delaySec, 0, 60, 0),
            intensity: finite(raw.emphasis?.intensity, 0, 100, 25),
            loop: raw.emphasis?.loop === true,
            path: DEFAULT_PATH.map((p, index) => point(raw.emphasis?.path?.[index], p))
        }
    };
}

function normalizeLayerMotion(raw = {}) {
    return normalizeItemMotion({
        ...raw,
        enter: raw.enter || { type: 'inherit' },
        exit: raw.exit || { type: 'inherit' }
    });
}

function bezierPoint(points, progress) {
    const t = Math.max(0, Math.min(1, progress)), u = 1 - t;
    return {
        x: u ** 3 * points[0].x + 3 * u ** 2 * t * points[1].x + 3 * u * t ** 2 * points[2].x + t ** 3 * points[3].x,
        y: u ** 3 * points[0].y + 3 * u ** 2 * t * points[1].y + 3 * u * t ** 2 * points[2].y + t ** 3 * points[3].y
    };
}

function evaluateEffect(effect, progress, { exiting = false, direction, width = 1920, height = 1080 } = {}) {
    const raw = Math.max(0, Math.min(1, progress));
    const p = easing.evaluate(effect.easing, exiting ? 1 - raw : raw), hidden = 1 - p;
    const pose = { opacity: 1, x: 0, y: 0, scale: 1, rotation: 0, blur: 0, clipPath: '' };
    const dir = direction || effect.direction;
    const sign = dir === 'left' || dir === 'up' ? -1 : 1;
    if (['fade', 'slide', 'swipe', 'zoom', 'pop', 'blur', 'path'].includes(effect.type)) pose.opacity = Math.max(0, Math.min(1, p));
    if (effect.type === 'slide' || effect.type === 'swipe') {
        if (dir === 'left' || dir === 'right') pose.x = sign * hidden * width * effect.distance / 100;
        else pose.y = sign * hidden * height * effect.distance / 100;
    }
    if (effect.type === 'wipe' || effect.type === 'swipe') {
        const n = Math.max(0, Math.min(100, hidden * 100)).toFixed(3);
        pose.clipPath = dir === 'left' ? `inset(0 ${n}% 0 0)` : dir === 'right' ? `inset(0 0 0 ${n}%)`
            : dir === 'up' ? `inset(0 0 ${n}% 0)` : `inset(${n}% 0 0 0)`;
    }
    if (effect.type === 'zoom') pose.scale = 0.75 + p * 0.25;
    if (effect.type === 'pop') pose.scale = raw >= 1 ? 1 : 0.6 + easing.evaluate('back-out', exiting ? 1 - raw : raw) * 0.4;
    if (effect.type === 'blur') pose.blur = hidden * 24;
    if (effect.type === 'path') {
        const at = bezierPoint(effect.path, p);
        pose.x = at.x * width / 100;
        pose.y = at.y * height / 100;
    }
    return pose;
}

function evaluateEmphasis(config, timeSec, width, height) {
    const result = { x: 0, y: 0, scale: 1, rotation: 0 };
    const time = timeSec - config.delaySec;
    if (config.type === 'none' || time < 0 || (!config.loop && time >= config.durationSec && config.type !== 'path')) return result;
    const phase = !config.loop && time >= config.durationSec ? 1 : (time % config.durationSec) / config.durationSec;
    const wave = Math.sin(phase * Math.PI * 2), strength = config.intensity / 100;
    if (config.type === 'pulse') result.scale += wave * strength * 0.12;
    if (config.type === 'float') result.y = wave * height * strength * 0.04;
    if (config.type === 'wave') result.rotation = wave * strength * 8;
    if (config.type === 'wiggle') result.rotation = Math.sin(phase * Math.PI * 8) * strength * 5;
    if (config.type === 'bounce') result.y = -Math.abs(wave) * height * strength * 0.06;
    if (config.type === 'path') {
        const p = bezierPoint(config.path, phase);
        result.x = p.x * width / 100; result.y = p.y * height / 100;
    }
    return result;
}

function solveItemTracks(block, clips = [], layerDefaults = {}) {
    const native = (block.nativeCanvas?.elements || []).filter(item => item.visible !== false)
        .map(item => ({ ...item, id: `native:${item.id}`, native: true }));
    const legacyComposite = block.nativeCanvas?.replacesLegacy === true ? [] : (block.composite?.elements || []).filter(item => item.enabled !== false);
    const items = [...legacyComposite, ...native, ...clips.filter(item => item.enabled !== false)];
    let previous = { startSec: 0, endSec: 0, buildIndex: 0 };
    return items.map(item => {
        const isClip = clips.includes(item);
        const rawMotion = item.motion || (isClip ? { startMode: 'at' } : {});
        const motion = normalizeItemMotion(rawMotion);
        if (!isClip) {
            for (const phase of ['enter', 'exit']) {
                if (!rawMotion[phase] || rawMotion[phase].type === 'inherit') motion[phase] = normalizeEffect(layerDefaults[phase]);
            }
        }
        let buildIndex = 0, startSec = 0;
        if (motion.startMode === 'with-previous' || motion.startMode === 'after-previous') {
            buildIndex = previous.buildIndex;
            startSec = motion.startMode === 'after-previous' ? previous.endSec : previous.startSec;
        } else if (motion.startMode === 'at') startSec = motion.atSec;
        else buildIndex = motion.buildIndex;
        startSec += motion.delaySec;
        const endSec = startSec + motion.enter.delaySec + motion.enter.durationSec;
        const track = { id: item.id, motion, buildIndex, startSec, endSec, isClip, isNative: item.native === true };
        previous = track;
        return track;
    });
}

function evaluateItemTrack(track, cueTime, buildTimes = {}, context = {}) {
    const anchor = track.buildIndex ? buildTimes[track.buildIndex] : 0;
    const start = Number.isFinite(anchor) ? anchor + track.startSec : Infinity;
    const localTime = cueTime - start - track.motion.enter.delaySec;
    const { width = 1200, height = 540 } = context;
    if (localTime < 0) return { visible: false, opacity: 0, x: 0, y: 0, scale: 1, rotation: 0, blur: 0, clipPath: '', animating: false, localTime: 0 };
    const entering = track.motion.enter.durationSec > 0 && localTime < track.motion.enter.durationSec;
    let pose = evaluateEffect(track.motion.enter, entering ? localTime / track.motion.enter.durationSec : 1, { width, height });
    const emphasisTime = localTime - track.motion.enter.durationSec;
    const emphasis = evaluateEmphasis(track.motion.emphasis, emphasisTime, width, height);
    pose.x += emphasis.x; pose.y += emphasis.y; pose.rotation += emphasis.rotation; pose.scale *= emphasis.scale;
    let exiting = false;
    if (context.exitTime !== undefined && context.exitTime >= track.motion.exit.delaySec) {
        const t = context.exitTime - track.motion.exit.delaySec;
        exiting = t < track.motion.exit.durationSec;
        if (track.motion.exit.type !== 'none') {
            const exit = evaluateEffect(track.motion.exit, track.motion.exit.durationSec ? t / track.motion.exit.durationSec : 1, { exiting: true, width, height });
            pose = { ...exit, opacity: pose.opacity * exit.opacity, x: pose.x + exit.x, y: pose.y + exit.y, scale: pose.scale * exit.scale };
            if (t >= track.motion.exit.durationSec) pose.opacity = 0;
        }
    }
    const emphasisActive = track.motion.emphasis.type !== 'none' && emphasisTime >= track.motion.emphasis.delaySec &&
        (track.motion.emphasis.loop || emphasisTime < track.motion.emphasis.delaySec + track.motion.emphasis.durationSec);
    return { ...pose, visible: pose.opacity > 0, localTime: Math.max(0, cueTime - start), animating: entering || exiting || emphasisActive || localTime < 0 };
}

module.exports = { MOTION_EFFECTS, MOTION_EASINGS: easing.options(), DIRECTIONS, DEFAULT_PATH, normalizeEffect, normalizeItemMotion, normalizeLayerMotion, bezierPoint, evaluateEffect, evaluateEmphasis, solveItemTracks, evaluateItemTrack };
