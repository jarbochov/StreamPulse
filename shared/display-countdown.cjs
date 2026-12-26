const { BORDER_STYLES, BORDER_ANIM_TYPES } = require('./border-catalog.cjs');
const { isColorVarExpression } = require('./color-contrast.cjs');

const ANCHORS = ['center', 'top-left', 'top-center', 'top-right', 'middle-left', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right'];
const DIGIT_ANIMATIONS = ['slide-down', 'slide-up', 'flip', 'pop', 'fade', 'none'];
const COLON_STYLES = ['solid', 'blink', 'pulse'];
const ZERO_BEHAVIORS = ['text', 'hold', 'fade-out'];
const ZERO_ANIMATIONS = ['pop', 'pulse', 'flash', 'none'];
const ZERO_SOUNDS = ['none', 'chime', 'bell', 'fanfare', 'pulse'];
const TICK_SOUNDS = ['none', 'soft-tick', 'clock-tick', 'woodblock', 'beep', 'deep-pulse'];
const STAGE_MOTIONS = ['none', 'pulse', 'heartbeat', 'shake', 'glow-breathe'];
const SCALE_EASINGS = ['linear', 'ease-in', 'ease-out', 'ease-in-out'];
const BG_MODES = ['transparent', 'solid', 'gradient', 'glass', 'image'];

const num = (v, fb, min, max) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Math.max(min, Math.min(max, Number(v))) : fb);
const str = (v, fb = '', max = 80) => String(v ?? fb).trim().slice(0, max);
const hexColor = (v, fb = '') => {
    const s = String(v || '').trim();
    if (/^#[0-9a-f]{3,8}$/i.test(s) || s === 'transparent' || isColorVarExpression(s)) return s;
    return fb;
};
const oneOf = (v, list, fb) => (list.includes(v) ? v : fb);

function defaultCountdownStages() {
    return [
        {
            id: 'stage_1',
            label: 'Early Countdown',
            fromSeconds: 600,
            toSeconds: 60,
            startSize: 22,
            endSize: 36,
            textColor: '#f8fafc',
            accentColor: '#38bdf8',
            borderColor: '#38bdf866',
            bgColor: '',
            glowIntensity: 25,
            vignetteOpacity: 0,
            motion: 'none',
            tickSound: 'none'
        },
        {
            id: 'stage_2',
            label: 'Final Minute',
            fromSeconds: 60,
            toSeconds: 10,
            startSize: 36,
            endSize: 64,
            textColor: '#fef3c7',
            accentColor: '#f59e0b',
            borderColor: '#f59e0b99',
            bgColor: '',
            glowIntensity: 55,
            vignetteOpacity: 20,
            motion: 'pulse',
            tickSound: 'soft-tick'
        },
        {
            id: 'stage_3',
            label: 'Final 10 Seconds',
            fromSeconds: 10,
            toSeconds: 0,
            startSize: 64,
            endSize: 96,
            textColor: '#ffffff',
            accentColor: '#ef4444',
            borderColor: '#ef4444cc',
            bgColor: '',
            glowIntensity: 90,
            vignetteOpacity: 55,
            motion: 'heartbeat',
            tickSound: 'beep'
        }
    ];
}

function defaultCountdown() {
    return {
        timerId: '',
        title: '',
        showTimerTitle: false,
        anchor: 'center',
        endAnchor: '',
        glideToCenter: false,
        digitAnimation: 'slide-down',
        digitAnimMs: 340,
        colonStyle: 'solid',
        autoTrimUnits: true,
        padLeadingUnit: false,
        showTenthsUnder: 0,
        showProgressBar: false,
        zeroBehavior: 'text',
        zeroText: 'LIVE NOW!',
        zeroSubtext: '',
        zeroAnimation: 'pop',
        zeroAutoHideSec: 0,
        zeroSound: 'none',
        soundVolume: 65,
        useStageColors: true,
        smoothColorBlend: true,
        scaleEasing: 'ease-in-out',
        previewDurationSec: 600,
        stages: defaultCountdownStages(),
        style: {
            bgMode: 'glass',
            bgColor: '#0f172acc',
            bgImageUrl: '',
            bgImageFit: 'cover',
            bgImageOpacity: 100,
            bgGradientType: 'linear',
            bgGradientAngle: 135,
            bgGradientPosition: 'center',
            bgGradientColors: ['#0f172ae6', '#1e293be6'],
            bgGradientPalette: '',
            bgGradientAnimate: false,
            bgGradientSpeed: 8,
            bgBrightness: 100,
            bgContrast: 100,
            bgSaturation: 100,
            backdropBlur: 12,
            blurOnSurface: false,
            borderWidth: 2,
            borderRadius: 24,
            borderStyle: 'solid',
            borderColor: '#38bdf866',
            borderGlow: { enabled: false, color: '#38bdf8', blur: 16, neon: false, inner: false },
            borderAnimation: { type: 'none', speed: 4, size: 35, color2: '#ffffff', color3: '', mode: 'spotlight', direction: 'cw' },
            shadow: 'medium',
            padding: 28,
            fontFamily: 'Inter',
            fontWeight: '400',
            fontStyle: 'normal',
            textColor: '#ffffff',
            letterSpacing: 0.02,
            textShadow: true,
            textShadowColor: '#00000099',
            textShadowBlur: 18,
            textStrokeWidth: 0,
            textStrokeColor: '#000000cc'
        }
    };
}

function normalizeStage(raw = {}, index = 0) {
    const defaults = defaultCountdownStages();
    const fb = defaults[index] || defaults[defaults.length - 1];
    const fromSeconds = Math.round(num(raw.fromSeconds, fb.fromSeconds, 1, 86400));
    const toSeconds = Math.round(num(raw.toSeconds, fb.toSeconds, 0, Math.max(0, fromSeconds - 1)));
    return {
        id: str(raw.id, `stage_${index + 1}`, 40).replace(/[^a-z0-9_-]/gi, '_') || `stage_${index + 1}`,
        label: str(raw.label, fb.label, 60) || `Stage ${index + 1}`,
        fromSeconds,
        toSeconds: Math.min(toSeconds, Math.max(0, fromSeconds - 1)),
        startSize: Math.round(num(raw.startSize, fb.startSize, 8, 120)),
        endSize: Math.round(num(raw.endSize, fb.endSize, 8, 140)),
        textColor: hexColor(raw.textColor, fb.textColor),
        accentColor: hexColor(raw.accentColor, fb.accentColor),
        borderColor: hexColor(raw.borderColor, ''),
        bgColor: hexColor(raw.bgColor, ''),
        glowIntensity: Math.round(num(raw.glowIntensity, fb.glowIntensity, 0, 100)),
        vignetteOpacity: Math.round(num(raw.vignetteOpacity, fb.vignetteOpacity, 0, 95)),
        motion: oneOf(raw.motion, STAGE_MOTIONS, fb.motion),
        tickSound: oneOf(raw.tickSound, TICK_SOUNDS, fb.tickSound)
    };
}

function normalizeDisplayCountdown(input = {}) {
    const def = defaultCountdown();
    const rawStages = Array.isArray(input.stages) && input.stages.length ? input.stages.slice(0, 6) : def.stages;
    const stages = rawStages.map((st, idx) => normalizeStage(st, idx));
    const rawStyle = input.style && typeof input.style === 'object' ? input.style : {};
    const rawGradColors = Array.isArray(rawStyle.bgGradientColors)
        ? rawStyle.bgGradientColors.map(c => hexColor(c, '')).filter(Boolean).slice(0, 6)
        : [];
    return {
        timerId: str(input.timerId, '', 80),
        title: str(input.title, '', 80),
        showTimerTitle: input.showTimerTitle === true,
        anchor: oneOf(input.anchor, ANCHORS, def.anchor),
        endAnchor: ANCHORS.includes(input.endAnchor) ? input.endAnchor : (input.glideToCenter === true ? 'center' : ''),
        glideToCenter: input.glideToCenter === true || (ANCHORS.includes(input.endAnchor) && input.endAnchor === 'center'),
        digitAnimation: oneOf(input.digitAnimation, DIGIT_ANIMATIONS, def.digitAnimation),
        digitAnimMs: Math.round(num(input.digitAnimMs, def.digitAnimMs, 100, 900)),
        colonStyle: oneOf(input.colonStyle, COLON_STYLES, def.colonStyle),
        autoTrimUnits: input.autoTrimUnits !== false,
        padLeadingUnit: input.padLeadingUnit === true,
        showTenthsUnder: [0, 10, 30, 60].includes(Number(input.showTenthsUnder)) ? Number(input.showTenthsUnder) : 0,
        showProgressBar: input.showProgressBar === true,
        zeroBehavior: oneOf(input.zeroBehavior, ZERO_BEHAVIORS, def.zeroBehavior),
        zeroText: str(input.zeroText, def.zeroText, 80) || def.zeroText,
        zeroSubtext: str(input.zeroSubtext, '', 120),
        zeroAnimation: oneOf(input.zeroAnimation, ZERO_ANIMATIONS, def.zeroAnimation),
        zeroAutoHideSec: Math.round(num(input.zeroAutoHideSec, 0, 0, 120)),
        zeroSound: oneOf(input.zeroSound, ZERO_SOUNDS, def.zeroSound),
        soundVolume: Math.round(num(input.soundVolume, def.soundVolume, 0, 100)),
        useStageColors: input.useStageColors !== false,
        smoothColorBlend: input.smoothColorBlend !== false,
        scaleEasing: oneOf(input.scaleEasing, SCALE_EASINGS, def.scaleEasing),
        previewDurationSec: Math.round(num(input.previewDurationSec, def.previewDurationSec, 10, 7200)),
        stages,
        style: {
            bgMode: oneOf(rawStyle.bgMode, BG_MODES, def.style.bgMode),
            bgColor: hexColor(rawStyle.bgColor, def.style.bgColor),
            bgImageUrl: str(rawStyle.bgImageUrl, '', 500),
            bgImageFit: rawStyle.bgImageFit === 'contain' ? 'contain' : 'cover',
            bgImageOpacity: Math.round(num(rawStyle.bgImageOpacity, 100, 0, 100)),
            bgGradientType: oneOf(rawStyle.bgGradientType, ['linear', 'radial', 'conic'], 'linear'),
            bgGradientAngle: Math.round(num(rawStyle.bgGradientAngle, def.style.bgGradientAngle, 0, 360)),
            bgGradientPosition: oneOf(rawStyle.bgGradientPosition, ['center', 'top', 'bottom', 'left', 'right', 'top left', 'top right', 'bottom left', 'bottom right'], 'center'),
            bgGradientColors: rawGradColors.length >= 2 ? rawGradColors : [...def.style.bgGradientColors],
            bgGradientPalette: str(rawStyle.bgGradientPalette, '', 40),
            bgGradientAnimate: rawStyle.bgGradientAnimate === true,
            bgGradientSpeed: num(rawStyle.bgGradientSpeed, 8, 1, 60),
            bgBrightness: Math.round(num(rawStyle.bgBrightness, 100, 20, 200)),
            bgContrast: Math.round(num(rawStyle.bgContrast, 100, 20, 200)),
            bgSaturation: Math.round(num(rawStyle.bgSaturation, 100, 0, 250)),
            backdropBlur: Math.round(num(rawStyle.backdropBlur, def.style.backdropBlur, 0, 40)),
            blurOnSurface: rawStyle.blurOnSurface === true,
            borderWidth: Math.round(num(rawStyle.borderWidth, def.style.borderWidth, 0, 24)),
            borderRadius: Math.round(num(rawStyle.borderRadius, def.style.borderRadius, 0, 120)),
            borderStyle: BORDER_STYLES.includes(rawStyle.borderStyle) ? rawStyle.borderStyle : 'solid',
            borderColor: hexColor(rawStyle.borderColor, def.style.borderColor),
            borderGlow: {
                enabled: rawStyle.borderGlow?.enabled === true,
                color: hexColor(rawStyle.borderGlow?.color, '#38bdf8'),
                blur: Math.round(num(rawStyle.borderGlow?.blur, 16, 0, 100)),
                neon: rawStyle.borderGlow?.neon === true,
                inner: rawStyle.borderGlow?.inner === true
            },
            borderAnimation: {
                type: BORDER_ANIM_TYPES.includes(rawStyle.borderAnimation?.type) ? rawStyle.borderAnimation.type : 'none',
                speed: num(rawStyle.borderAnimation?.speed, 4, 0.5, 60),
                size: Math.round(num(rawStyle.borderAnimation?.size, 35, 5, 100)),
                color2: hexColor(rawStyle.borderAnimation?.color2, '#ffffff'),
                color3: hexColor(rawStyle.borderAnimation?.color3, ''),
                mode: oneOf(rawStyle.borderAnimation?.mode, ['spotlight', 'two-tone', 'fade-white', 'fade-black', 'rainbow'], 'spotlight'),
                direction: oneOf(rawStyle.borderAnimation?.direction, ['cw', 'ccw', 'alternate'], 'cw')
            },
            shadow: ['none', 'subtle', 'medium', 'crisp', 'dramatic', 'neon'].includes(rawStyle.shadow) ? rawStyle.shadow : def.style.shadow,
            padding: Math.round(num(rawStyle.padding, def.style.padding, 0, 96)),
            fontFamily: str(rawStyle.fontFamily, def.style.fontFamily, 120) || def.style.fontFamily,
            fontWeight: ['400', '500', '600', '700', '800', '900'].includes(String(rawStyle.fontWeight)) ? String(rawStyle.fontWeight) : def.style.fontWeight,
            fontStyle: rawStyle.fontStyle === 'italic' ? 'italic' : 'normal',
            textColor: hexColor(rawStyle.textColor, def.style.textColor),
            letterSpacing: num(rawStyle.letterSpacing, def.style.letterSpacing, -0.06, 0.25),
            textShadow: rawStyle.textShadow !== false,
            textShadowColor: hexColor(rawStyle.textShadowColor, '#00000099'),
            textShadowBlur: Math.round(num(rawStyle.textShadowBlur, 18, 0, 60)),
            textStrokeWidth: num(rawStyle.textStrokeWidth, 0, 0, 8),
            textStrokeColor: hexColor(rawStyle.textStrokeColor, def.style.textStrokeColor)
        }
    };
}

function applyEasing(t, easing) {
    const x = Math.max(0, Math.min(1, t));
    if (easing === 'ease-in') return x * x;
    if (easing === 'ease-out') return 1 - (1 - x) * (1 - x);
    if (easing === 'ease-in-out') return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
    return x;
}

function parseHexRgba(hex) {
    const clean = String(hex || '').replace(/^#/, '');
    if (clean.length === 3 || clean.length === 4) {
        const r = parseInt(clean[0] + clean[0], 16);
        const g = parseInt(clean[1] + clean[1], 16);
        const b = parseInt(clean[2] + clean[2], 16);
        const a = clean.length === 4 ? parseInt(clean[3] + clean[3], 16) / 255 : 1;
        return [r, g, b, a];
    }
    if (clean.length === 6 || clean.length === 8) {
        const r = parseInt(clean.slice(0, 2), 16);
        const g = parseInt(clean.slice(2, 4), 16);
        const b = parseInt(clean.slice(4, 6), 16);
        const a = clean.length === 8 ? parseInt(clean.slice(6, 8), 16) / 255 : 1;
        return [r, g, b, a];
    }
    return null;
}

function lerpHexColor(a, b, t) {
    const ca = parseHexRgba(a);
    const cb = parseHexRgba(b);
    if (!ca) return b || '';
    if (!cb) return a || '';
    const clamped = Math.max(0, Math.min(1, t));
    const r = Math.round(ca[0] + (cb[0] - ca[0]) * clamped);
    const g = Math.round(ca[1] + (cb[1] - ca[1]) * clamped);
    const bl = Math.round(ca[2] + (cb[2] - ca[2]) * clamped);
    const al = ca[3] + (cb[3] - ca[3]) * clamped;
    const toHex = n => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
    return al < 0.996 ? `#${toHex(r)}${toHex(g)}${toHex(bl)}${toHex(Math.round(al * 255))}` : `#${toHex(r)}${toHex(g)}${toHex(bl)}`;
}

/**
 * Evaluate the escalation state at a given remaining time in milliseconds.
 * Stages are ordered from highest `fromSeconds` down to 0.
 */
function evaluateCountdownEscalation(config, remainingMs, totalMs = 0) {
    const cfg = normalizeDisplayCountdown(config);
    const remSec = Math.max(0, Number(remainingMs || 0) / 1000);
    const ordered = [...cfg.stages].sort((a, b) => b.fromSeconds - a.fromSeconds);
    if (!ordered.length) {
        return {
            stageIndex: 0,
            stage: defaultCountdownStages()[0],
            stageProgress: 0,
            overallProgress: 0,
            sizePercent: 30,
            textColor: '#f8fafc',
            accentColor: '#38bdf8',
            borderColor: cfg.style.borderColor,
            bgColor: '',
            glowIntensity: 25,
            vignetteOpacity: 0,
            motion: 'none',
            tickSound: 'none'
        };
    }

    const topSec = Math.max(ordered[0].fromSeconds, Number(totalMs || 0) / 1000 || ordered[0].fromSeconds);
    const overallProgress = topSec > 0 ? Math.max(0, Math.min(1, 1 - remSec / topSec)) : 1;

    let stageIndex = ordered.length - 1;
    for (let i = 0; i < ordered.length; i++) {
        const st = ordered[i];
        if (remSec > st.toSeconds || i === ordered.length - 1) {
            stageIndex = i;
            break;
        }
    }

    const stage = ordered[stageIndex];
    const nextStage = ordered[stageIndex + 1] || null;
    const span = Math.max(0.001, stage.fromSeconds - stage.toSeconds);
    const rawStageProgress = remSec >= stage.fromSeconds
        ? 0
        : remSec <= stage.toSeconds
            ? 1
            : (stage.fromSeconds - remSec) / span;
    const eased = applyEasing(rawStageProgress, cfg.scaleEasing);
    const sizePercent = stage.startSize + (stage.endSize - stage.startSize) * eased;

    // Optional smooth color/glow/vignette blend toward the upcoming stage during the final 35% of the current stage
    let textColor = cfg.useStageColors ? stage.textColor : (cfg.style.textColor || '#ffffff');
    let accentColor = cfg.useStageColors ? stage.accentColor : (cfg.style.textColor || '#ffffff');
    let borderColor = cfg.useStageColors ? (stage.borderColor || cfg.style.borderColor) : cfg.style.borderColor;
    let bgColor = cfg.useStageColors ? (stage.bgColor || '') : '';
    let glowIntensity = cfg.useStageColors ? stage.glowIntensity : 0;
    let vignetteOpacity = cfg.useStageColors ? stage.vignetteOpacity : 0;

    if (cfg.useStageColors && cfg.smoothColorBlend && nextStage && rawStageProgress > 0.65) {
        const blendT = applyEasing((rawStageProgress - 0.65) / 0.35, 'ease-in-out');
        textColor = lerpHexColor(stage.textColor, nextStage.textColor, blendT);
        accentColor = lerpHexColor(stage.accentColor, nextStage.accentColor, blendT);
        borderColor = lerpHexColor(borderColor, nextStage.borderColor || cfg.style.borderColor, blendT);
        if (stage.bgColor && nextStage.bgColor) bgColor = lerpHexColor(stage.bgColor, nextStage.bgColor, blendT);
        glowIntensity = stage.glowIntensity + (nextStage.glowIntensity - stage.glowIntensity) * blendT;
        vignetteOpacity = stage.vignetteOpacity + (nextStage.vignetteOpacity - stage.vignetteOpacity) * blendT;
    }

    return {
        stageIndex,
        stage,
        stageProgress: rawStageProgress,
        overallProgress,
        sizePercent: Math.round(sizePercent * 100) / 100,
        textColor,
        accentColor,
        borderColor,
        bgColor,
        glowIntensity: Math.round(glowIntensity * 10) / 10,
        vignetteOpacity: Math.round(vignetteOpacity * 10) / 10,
        motion: stage.motion,
        tickSound: stage.tickSound
    };
}

/**
 * Format remaining milliseconds into display characters (auto-trimming leading zero units
 * so < 60s renders cleanly as single-number seconds: 59, 10, 9, 8...).
 */
function formatCountdownText(remainingMs, config = {}) {
    const safeMs = Math.max(0, Number(remainingMs) || 0);
    const showTenthsUnder = Number(config.showTenthsUnder) || 0;
    const autoTrim = config.autoTrimUnits !== false;
    const padLead = config.padLeadingUnit === true;
    const showTenths = showTenthsUnder > 0 && safeMs > 0 && safeMs <= showTenthsUnder * 1000;

    // For integer countdown display without tenths, ceil(ms/1000) so 9.9s shows "10" and hits "0" cleanly at 0ms
    const totalSeconds = showTenths ? Math.floor(safeMs / 1000) : Math.ceil(safeMs / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const tenths = Math.floor((safeMs % 1000) / 100);

    const pad2 = n => String(n).padStart(2, '0');
    let main = '';
    if (hours > 0) {
        main = `${padLead ? pad2(hours) : String(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
    } else if (minutes > 0 || !autoTrim) {
        main = `${padLead ? pad2(minutes) : String(minutes)}:${pad2(seconds)}`;
    } else {
        main = padLead ? pad2(seconds) : String(seconds);
    }

    const text = showTenths ? `${main}.${tenths}` : main;
    return {
        text,
        totalSeconds,
        hours,
        minutes,
        seconds,
        tenths,
        showTenths
    };
}

module.exports = {
    ANCHORS,
    DIGIT_ANIMATIONS,
    COLON_STYLES,
    ZERO_BEHAVIORS,
    ZERO_ANIMATIONS,
    ZERO_SOUNDS,
    TICK_SOUNDS,
    STAGE_MOTIONS,
    SCALE_EASINGS,
    BG_MODES,
    defaultCountdownStages,
    defaultCountdown,
    normalizeDisplayCountdown,
    evaluateCountdownEscalation,
    formatCountdownText,
    lerpHexColor
};
