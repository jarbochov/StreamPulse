'use strict';

const NUMBER_ANIM_MODES = ['count', 'odometer', 'flip', 'pop', 'fade', 'scramble'];
const NUMBER_ANIM_EASINGS = ['ease-out', 'expo', 'smooth', 'linear'];
const NUMBER_ANIM_DIRECTIONS = ['auto', 'up', 'down'];
const NUMBER_ANIM_DECIMALS = ['auto', '0', '1', '2', '3'];
const NUMBER_ANIM_SEPARATORS = ['auto', 'comma', 'space', 'none'];

const VAR_OR_COLOR_RE = /^(?:#[a-f0-9]{6}(?:[a-f0-9]{2})?|rgba?\([^)]+\)|transparent|\{\{[a-z0-9_.:-]{1,80}\}\}|@[a-z0-9_-]{1,60})$/i;

function clampNum(value, fallback, min, max) {
    const n = Number(value);
    if (!Number.isFinite(n) || value === '' || value === null || value === undefined) return fallback;
    return Math.min(max, Math.max(min, n));
}

function cleanColor(value, fallback) {
    const str = String(value ?? '').trim();
    if (!str) return fallback;
    return VAR_OR_COLOR_RE.test(str) ? str : fallback;
}

function defaultNumberAnim(overrides = {}) {
    return {
        enabled: false,
        mode: 'odometer',
        durationMs: 900,
        easing: 'ease-out',
        direction: 'auto',
        animateOnLoad: false,
        flashOnChange: true,
        flashColor: '#22c55e',
        flashDownColor: '#f43f5e',
        scalePulse: true,
        autoScaleDuration: false,
        decimals: 'auto',
        thousandsSep: 'auto',
        ...overrides
    };
}

function normalizeNumberAnim(input = {}, overrides = {}) {
    const def = defaultNumberAnim(overrides);
    const src = input && typeof input === 'object' ? input : {};
    const decRaw = src.decimals !== undefined && src.decimals !== null ? String(src.decimals) : def.decimals;
    return {
        enabled: src.enabled === true,
        mode: NUMBER_ANIM_MODES.includes(src.mode) ? src.mode : def.mode,
        durationMs: Math.round(clampNum(src.durationMs, def.durationMs, 150, 15000)),
        easing: NUMBER_ANIM_EASINGS.includes(src.easing) ? src.easing : def.easing,
        direction: NUMBER_ANIM_DIRECTIONS.includes(src.direction) ? src.direction : def.direction,
        animateOnLoad: src.animateOnLoad === true,
        flashOnChange: src.flashOnChange !== false,
        flashColor: cleanColor(src.flashColor, def.flashColor),
        flashDownColor: cleanColor(src.flashDownColor, def.flashDownColor),
        scalePulse: src.scalePulse !== false,
        autoScaleDuration: src.autoScaleDuration === true,
        decimals: NUMBER_ANIM_DECIMALS.includes(decRaw) ? decRaw : def.decimals,
        thousandsSep: NUMBER_ANIM_SEPARATORS.includes(src.thousandsSep) ? src.thousandsSep : def.thousandsSep
    };
}

/**
 * Extracts the primary numeric token from formatted text such as:
 *   "$12,450.00" -> { prefix: "$", value: 12450, decimals: 2, sepStyle: "comma", suffix: "" }
 *   "Total: -$1,250.50 USD" -> { prefix: "Total: ", signBeforePrefix: true, currencyPrefix: "$", value: -1250.5, ... }
 *   "42" -> { prefix: "", value: 42, decimals: 0, sepStyle: "none", suffix: "" }
 */
function parseFormattedNumber(input) {
    const text = String(input ?? '');
    // Mask out any unexpanded {{...}} placeholder tokens so digits inside names (e.g. {{var.goal_1}}) are never parsed as numbers.
    const scanText = text.includes('{{') ? text.replace(/\{\{[^{}]*\}\}/g, m => ' '.repeat(m.length)) : text;
    // Match optional negative sign + optional currency symbol + digits (with optional comma/space thousands) + optional decimal.
    // Never consume leading whitespace so prefix ("Total: ") stays exact and colons in labels never falsely trigger time detection.
    const re = /(-?)([$€£¥₹₿₩]?)(-?)(\d{1,3}(?:[,\u00a0 ]\d{3})+|\d+)(?:\.(\d+))?/;
    const match = re.exec(scanText);
    if (!match) {
        return { hasNumber: false, text, prefix: text, suffix: '', value: NaN, decimals: 0, sepStyle: 'none', currency: '', signBeforeCurrency: true };
    }
    const [full, signBefore, currency, signAfter, intRaw, fracRaw = ''] = match;
    const startIdx = match.index;
    const endIdx = startIdx + full.length;
    const nextChar = text[endIdx] || '';
    const prevChar = startIdx > 0 ? text[startIdx - 1] : '';
    // Avoid mis-animating clock times like "12:34" or "05:00" when colon touches digits directly with no currency symbol
    if (!currency && (nextChar === ':' || prevChar === ':')) {
        return { hasNumber: false, text, prefix: text, suffix: '', value: NaN, decimals: 0, sepStyle: 'none', currency: '', signBeforeCurrency: true };
    }

    const isNeg = Boolean(signBefore || signAfter);
    const signBeforeCurrency = Boolean(signBefore) || !signAfter;
    const cleanInt = intRaw.replace(/[,\u00a0 ]/g, '');
    const numericStr = `${isNeg ? '-' : ''}${cleanInt}${fracRaw ? `.${fracRaw}` : ''}`;
    const value = Number(numericStr);
    if (!Number.isFinite(value)) {
        return { hasNumber: false, text, prefix: text, suffix: '', value: NaN, decimals: 0, sepStyle: 'none', currency: '', signBeforeCurrency: true };
    }

    let sepStyle = 'none';
    if (intRaw.includes(',')) sepStyle = 'comma';
    else if (/[ \u00a0]/.test(intRaw)) sepStyle = 'space';

    return {
        hasNumber: true,
        text,
        prefix: text.slice(0, startIdx),
        currency: currency || '',
        signBeforeCurrency,
        suffix: text.slice(endIdx),
        value,
        decimals: fracRaw.length,
        sepStyle,
        rawNumberPart: `${isNeg ? '-' : ''}${intRaw}${fracRaw ? `.${fracRaw}` : ''}`
    };
}

function addThousandsSep(intDigits, sepChar) {
    if (!sepChar) return intDigits;
    return intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, sepChar);
}

/**
 * Formats a numeric value using the parsed structure and user numberAnim config.
 * Returns { full, prefix, numberText, suffix } so the renderer can keep prefix/suffix rock-steady
 * and animate only the numeric characters.
 */
function formatAnimatedNumber(value, parsed, cfg = {}) {
    const safeVal = Number.isFinite(Number(value)) ? Number(value) : 0;
    const decimals = cfg.decimals && cfg.decimals !== 'auto'
        ? Math.max(0, Math.min(3, Number(cfg.decimals) || 0))
        : (parsed?.decimals ?? 0);

    const sepMode = cfg.thousandsSep && cfg.thousandsSep !== 'auto'
        ? cfg.thousandsSep
        : (parsed?.sepStyle || 'none');
    const sepChar = sepMode === 'comma' ? ',' : sepMode === 'space' ? ' ' : '';

    const isNeg = safeVal < 0;
    const absVal = Math.abs(safeVal);
    // Avoid "-0" / "-0.00"
    const fixed = absVal.toFixed(decimals);
    const isZero = Number(fixed) === 0;
    const [intPart, fracPart] = fixed.split('.');
    const groupedInt = addThousandsSep(intPart, sepChar);
    const unsignedNum = fracPart !== undefined ? `${groupedInt}.${fracPart}` : groupedInt;

    const sign = isNeg && !isZero ? '-' : '';
    const currency = parsed?.currency || '';
    const basePrefix = parsed?.prefix || '';
    const suffix = parsed?.suffix || '';

    let prefix;
    let numberText;
    if (parsed?.signBeforeCurrency === false && currency) {
        prefix = `${basePrefix}${currency}`;
        numberText = `${sign}${unsignedNum}`;
    } else {
        prefix = `${basePrefix}${sign}${currency}`;
        numberText = unsignedNum;
    }

    return {
        full: `${prefix}${numberText}${suffix}`,
        prefix,
        numberText,
        suffix
    };
}

function evaluateNumberEasing(name, t) {
    const x = Math.max(0, Math.min(1, Number(t) || 0));
    if (name === 'linear') return x;
    if (name === 'expo') return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);
    if (name === 'smooth') return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    // default 'ease-out' (cubic)
    return 1 - Math.pow(1 - x, 3);
}

/**
 * Computes effective duration in ms, optionally scaling slightly for small vs large deltas
 * so a +1 bump feels snappy while a +$500 jump gets the full dramatic roll.
 */
function resolveNumberDurationMs(cfg, fromVal, toVal) {
    const base = Math.max(150, Math.min(15000, Number(cfg?.durationMs) || 900));
    if (!cfg?.autoScaleDuration) return base;
    const delta = Math.abs((Number(toVal) || 0) - (Number(fromVal) || 0));
    if (delta <= 0) return base;
    if (delta <= 1) return Math.min(base, Math.max(180, Math.round(base * 0.42)));
    if (delta < 10) return Math.min(base, Math.max(220, Math.round(base * 0.62)));
    if (delta < 100) return Math.min(base, Math.max(260, Math.round(base * 0.82)));
    return base;
}

module.exports = {
    NUMBER_ANIM_MODES,
    NUMBER_ANIM_EASINGS,
    NUMBER_ANIM_DIRECTIONS,
    NUMBER_ANIM_DECIMALS,
    NUMBER_ANIM_SEPARATORS,
    defaultNumberAnim,
    normalizeNumberAnim,
    parseFormattedNumber,
    formatAnimatedNumber,
    evaluateNumberEasing,
    resolveNumberDurationMs
};
