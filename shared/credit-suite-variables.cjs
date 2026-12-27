'use strict';

const { variableKey } = require('./variable-paths.cjs');

const BLOCKED = new Set(['__proto__', 'prototype', 'constructor', 'id', 'type', 'elementType', 'layer', 'createdAt', 'updatedAt', 'variableBindings', 'dataSource', 'anchorBlockId', 'sourceKey']);
const TOKEN = /\{\{[^{}]+\}\}|^var:[a-z0-9_.-]+(?:\|.*)?$/i;

function bindingPath(object, path) {
    const parts = String(path).split('.');
    if (parts.length > 5 || parts.some(key => BLOCKED.has(key))) return null;
    let owner = object;
    for (const key of parts.slice(0, -1)) {
        if (!owner || !Object.hasOwn(owner, key) || Array.isArray(owner[key])) return null;
        owner = owner[key];
    }
    const key = parts.at(-1);
    return owner && Object.hasOwn(owner, key) && ['string', 'number', 'boolean'].includes(typeof owner[key]) ? { owner, key } : null;
}

function preserveBindings(raw, normalized) {
    const bindings = {};
    for (const [path, token] of Object.entries(raw?.variableBindings || {}).slice(0, 256)) {
        if (typeof token !== 'string' || token.length > 2048 || !TOKEN.test(token) || !bindingPath(normalized, path)) continue;
        bindings[path] = token;
    }
    if (Object.keys(bindings).length) normalized.variableBindings = bindings;
    return normalized;
}

function isVariableValue(value) {
    return typeof value === 'string' && TOKEN.test(value);
}

function hasTimingBindings(clip) {
    return Object.keys(clip.variableBindings || {}).some(path =>
        /^(startSec|durationSec|timingMode|anchorOffsetSec|anchorSpanBlocks|audioStartSec|audioRate)$/.test(path));
}

function coerceValue(value, fallback) {
    if (value === '' || value === null || value === undefined || (typeof value === 'string' && !value.trim())) return fallback;
    if (typeof fallback === 'number') {
        const number = Number(value);
        return Number.isFinite(number) ? number : fallback;
    }
    if (typeof fallback === 'boolean') {
        if (/^(true|1|yes|on)$/i.test(String(value).trim())) return true;
        if (/^(false|0|no|off)$/i.test(String(value).trim())) return false;
        return fallback;
    }
    return String(value);
}

function splitPlaceholderRoster(text) {
    const raw = String(text ?? '').trim();
    if (!raw) return [];
    const parts = raw.includes('\n') ? raw.split(/\r?\n/) : raw.split(',');
    return parts.map(s => s.trim()).filter(Boolean).slice(0, 1000);
}

function resolveProjectVariables(raw, resolve, normalize) {
    const project = JSON.parse(JSON.stringify(raw));
    function visit(object) {
        if (!object || typeof object !== 'object') return;
        if (object.type === 'roster' && object.dataSource?.type === 'placeholder' && isVariableValue(object.dataSource.expression)) {
            const names = splitPlaceholderRoster(resolve(object.dataSource.expression));
            object.names = names.map((name, i) => ({
                id: `ph-${i + 1}`,
                name,
                editedName: '',
                checked: true,
                sourceKey: 'placeholder'
            }));
        }
        for (const [key, value] of Object.entries(object)) {
            if (BLOCKED.has(key)) continue;
            if (isVariableValue(value)) object[key] = resolve(value);
            else if (value && typeof value === 'object') visit(value);
        }
        for (const [path, token] of Object.entries(object.variableBindings || {})) {
            const target = bindingPath(object, path);
            if (target) target.owner[target.key] = coerceValue(resolve(token), target.owner[target.key]);
        }
    }
    visit(project);
    return normalize(project);
}

function variableExpressions(project) {
    const found = new Set();
    function visit(object) {
        if (!object || typeof object !== 'object') return;
        if (object.type === 'roster' && object.dataSource?.type === 'placeholder' && isVariableValue(object.dataSource.expression)) {
            found.add(object.dataSource.expression);
        }
        for (const [key, value] of Object.entries(object)) {
            if (key !== 'variableBindings' && BLOCKED.has(key)) continue;
            if (isVariableValue(value)) found.add(value);
            else if (value && typeof value === 'object') visit(value);
        }
    }
    visit(project);
    return [...found];
}

function expressionDependencies(expressions, variables = []) {
    const templates = (Array.isArray(variables) ? variables : Object.values(variables)).filter(variable => variable.type === 'template');
    return expressions.map(expression => {
        let text = expression.replace(/^var:/, 'var.');
        const visited = new Set();
        for (let depth = 0; depth < 3; depth++) {
            for (const variable of templates) {
                if (!visited.has(variable) && text.includes(`var.${variableKey(variable)}`)) {
                    visited.add(variable);
                    text += ` ${variable.value || ''}`;
                }
            }
        }
        return text;
    });
}

function keepPlaybackSettings(next, previous) {
    next.canvas = previous.canvas;
    next.timing = previous.timing;
    const copy = (target, source, keys) => {
        if (!source) return;
        for (const key of keys) target[key] = source[key];
    };
    const media = ['mediaAutoplay', 'mediaLoop', 'mediaMuted', 'mediaVolume', 'mediaStartSec', 'mediaRate'];
    copy(next.background, previous.background, media);
    for (const block of next.blocks) {
        copy(block, previous.blocks.find(item => item.id === block.id), [
            'duration', 'transitionIn', 'transitionOut', 'transitionSec', 'transitionInSec', 'transitionOutSec', ...media
        ]);
    }
    for (const track of next.tracks) {
        const old = previous.tracks.find(item => item.id === track.id);
        for (const clip of track.clips) {
            const prior = old?.clips.find(item => item.id === clip.id);
            const keys = Object.keys(clip).filter(key => /^(audio|video)/.test(key));
            copy(clip, prior, [...keys, 'timingMode', 'startSec', 'durationSec', 'anchorOffsetSec', 'anchorSpanBlocks', 'enterSec', 'exitSec', 'slideshowIntervalSec']);
            if (clip.elementType === 'audio' && prior) clip.mediaUrl = prior.mediaUrl;
        }
    }
    return next;
}

module.exports = { bindingPath, preserveBindings, isVariableValue, hasTimingBindings, coerceValue, resolveProjectVariables, variableExpressions, expressionDependencies, keepPlaybackSettings };
