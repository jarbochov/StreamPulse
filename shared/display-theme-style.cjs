'use strict';

const { normalizeCommonStyle } = require('./display-broadcast.cjs');

function preserveThemeBorder(input = {}) {
    const keys = ['borderStyle', 'borderGlow', 'borderAnimation'];
    if (!keys.some(key => Object.prototype.hasOwnProperty.call(input, key))) return {};
    const normalized = normalizeCommonStyle(input);
    return Object.fromEntries(keys.filter(key => Object.prototype.hasOwnProperty.call(input, key)).map(key => [key, normalized[key]]));
}

function normalizeLegacySurface(input = {}) {
    const style = normalizeCommonStyle(input, { bgMode: 'solid', blur: 0, shadow: 'none' });
    const keys = ['fontWeight', 'bgMode', 'bgGradientTo', 'bgGradientType', 'bgGradientAngle', 'bgGradientAnimate', 'accent', 'blur', 'shadow', 'textShadow'];
    return Object.fromEntries(keys.filter(key => Object.prototype.hasOwnProperty.call(input, key)).map(key => [key, style[key]]));
}

module.exports = { preserveThemeBorder, normalizeLegacySurface };
