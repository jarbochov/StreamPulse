'use strict';

function normalizeTextEffects(raw, { clamp, sanitizeColor }) {
    const value = raw && typeof raw === 'object' ? raw : {};
    return {
        outlineEnabled: Boolean(value.outlineEnabled),
        outlineWidth: clamp(value.outlineWidth, 0, 12, 1),
        outlineColor: sanitizeColor(value.outlineColor, '#000000FF'),
        shadowEnabled: Boolean(value.shadowEnabled),
        shadowX: clamp(value.shadowX, -100, 100, 0),
        shadowY: clamp(value.shadowY, -100, 100, 4),
        shadowBlur: clamp(value.shadowBlur, 0, 100, 20),
        shadowColor: sanitizeColor(value.shadowColor, '#000000BF')
    };
}

module.exports = { normalizeTextEffects };
