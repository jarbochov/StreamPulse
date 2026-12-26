'use strict';

const { preserveBindings } = require('./credit-suite-variables.cjs');
const { normalizeNumberAnim } = require('./number-anim.cjs');
const { normalizeTextEffects } = require('./credit-suite-text-effects.cjs');
const { normalizeLayerMotion } = require('./element-motion.cjs');

const COMPOSITE_TYPES = Object.freeze(['text', 'number', 'image', 'icon', 'shape']);

function normalizeComposite(raw = {}, helpers) {
    const { clamp, sanitizeId, sanitizeColor, sanitizeMediaUrl } = helpers;
    const ids = new Set();
    const elements = (Array.isArray(raw.elements) ? raw.elements : []).slice(0, 64).map((input, index) => {
        const e = input && typeof input === 'object' ? input : {};
        let id = sanitizeId(e.id, `element-${index + 1}`);
        if (ids.has(id)) id = `${id}-${index + 1}`;
        while (ids.has(id)) id += '-copy';
        ids.add(id);
        const type = COMPOSITE_TYPES.includes(e.type) ? e.type : 'text';
        const x = clamp(e.x, 0, 99, 10), y = clamp(e.y, 0, 99, 10);
        return preserveBindings(e, {
            id, type, enabled: e.enabled !== false, locked: e.locked === true,
            ...(e.groupId ? { groupId: sanitizeId(e.groupId, ''), groupName: String(e.groupName || 'Group').slice(0, 80) } : {}),
            ...(e.motion ? { motion: normalizeLayerMotion(e.motion) } : {}),
            ...(e.textAnimation ? { textAnimation: {
                type: String(e.textAnimation.type || 'none').slice(0, 32),
                mode: e.textAnimation.mode === 'once' ? 'once' : 'loop',
                delay: clamp(e.textAnimation.delay, 0, 30, 0),
                speed: clamp(e.textAnimation.speed, 0.3, 30, 3),
                intensity: clamp(e.textAnimation.intensity, 10, 100, 50)
            } } : {}),
            name: String(e.name || type).slice(0, 120),
            text: String(e.text ?? '').slice(0, 10000),
            mediaUrl: sanitizeMediaUrl(e.mediaUrl),
            iconClass: String(e.iconClass || 'fa-solid fa-star').replace(/[^a-z0-9\s-]/gi, '').slice(0, 64),
            x, y, width: clamp(e.width, 1, 100 - x, Math.min(80, 100 - x)), height: clamp(e.height, 1, 100 - y, Math.min(20, 100 - y)),
            fontFamily: String(e.fontFamily || '').slice(0, 120),
            fontSize: clamp(e.fontSize, 8, 400, type === 'number' ? 96 : 32),
            fontWeight: String(Math.round(clamp(e.fontWeight, 100, 900, 400) / 100) * 100),
            color: sanitizeColor(e.color, '#FFFFFFFF'),
            align: ['left', 'center', 'right'].includes(e.align) ? e.align : 'center',
            textFit: e.textFit === 'wrap' ? 'wrap' : 'shrink',
            verticalAlign: ['start', 'center', 'end'].includes(e.verticalAlign) ? e.verticalAlign : 'center',
            lineHeight: clamp(e.lineHeight, 0.7, 3, 1.2),
            letterSpacing: clamp(e.letterSpacing, -0.1, 0.5, 0),
            italic: Boolean(e.italic), textShadow: Boolean(e.textShadow),
            ...(e.textEffects ? { textEffects: normalizeTextEffects(e.textEffects, helpers) } : {}),
            opacity: clamp(e.opacity, 0, 1, 1),
            fit: ['contain', 'cover', 'fill'].includes(e.fit) ? e.fit : 'contain',
            bgMode: ['transparent', 'solid', 'gradient'].includes(e.bgMode) ? e.bgMode : 'transparent',
            bgColor: sanitizeColor(e.bgColor, '#111827FF'),
            bgColor2: sanitizeColor(e.bgColor2, '#1E3A5FFF'),
            bgAngle: clamp(e.bgAngle, 0, 360, 135),
            padding: clamp(e.padding, 0, 100, 0),
            radius: clamp(e.radius, 0, 200, 0),
            borderStyle: String(e.borderStyle || 'solid').slice(0, 32),
            borderWidth: clamp(e.borderWidth, 0, 24, 0),
            borderColor: sanitizeColor(e.borderColor, '#FFFFFFFF'),
            borderColor2: sanitizeColor(e.borderColor2, '#38BDF8FF'),
            borderAnim: String(e.borderAnim || 'none').slice(0, 32),
            borderAnimSpeed: clamp(e.borderAnimSpeed, 0.1, 30, 3),
            ...(e.numberAnim ? { numberAnim: normalizeNumberAnim(e.numberAnim) } : {})
        });
    });
    return preserveBindings(raw, {
        canvasWidth: clamp(raw.canvasWidth, 200, 3840, 1200),
        canvasHeight: clamp(raw.canvasHeight, 100, 2160, 540),
        cardWidth: clamp(raw.cardWidth, 10, 100, 100),
        cardAlignX: ['left', 'center', 'right'].includes(raw.cardAlignX) ? raw.cardAlignX : 'center',
        cardAlignY: ['top', 'center', 'bottom'].includes(raw.cardAlignY) ? raw.cardAlignY : 'center',
        elements
    });
}

function defaultComposite() {
    return {
        canvasWidth: 1200, canvasHeight: 540,
        elements: [
            { id: 'label', type: 'text', name: 'Label', text: 'COMMUNITY RAISED', x: 10, y: 12, width: 80, height: 14, fontSize: 32 },
            { id: 'total', type: 'number', name: 'Total', text: '$1,250.00', x: 10, y: 32, width: 80, height: 28, fontSize: 96 },
            { id: 'note', type: 'text', name: 'Thank you', text: 'Thank you for making this possible.', x: 10, y: 70, width: 80, height: 16, fontSize: 28 }
        ]
    };
}

module.exports = { COMPOSITE_TYPES, normalizeComposite, defaultComposite };
