const crypto = require('crypto');
const { writableTransform, normalizeBrowserSize, statePatch, targetKey } = require('../../shared/obs-layout-state.cjs');
const { PATH_TYPES, EASINGS, normalizeAspectConfig } = require('../../shared/obs-layout.cjs');

const BORDER_BG_MODES = ['', 'inherit', 'none', 'solid', 'gradient', 'pattern'];

const sameSourceTarget = (a, b) => targetKey(a) === targetKey(b) && a.sourceName === b.sourceName;

function normalizeStateBorder(raw) {
    if (!raw || typeof raw !== 'object') {
        return { profileId: '', standby: null, mode: '' };
    }
    const profileId = String(raw.profileId || '').trim().slice(0, 80);
    const standby = typeof raw.standby === 'boolean' ? raw.standby : null;
    const mode = BORDER_BG_MODES.includes(String(raw.mode || '')) ? String(raw.mode || '') : '';
    return { profileId, standby, mode };
}

function normalizeSourceState(raw, { tolerateInvalidTransitions = false } = {}) {
    if (!raw || typeof raw !== 'object') throw new Error('Missing source state');
    const sceneName = String(raw.sceneName || '').trim().slice(0, 120);
    const containerName = String(raw.containerName || sceneName).trim().slice(0, 120);
    const sourceName = String(raw.sourceName || '').trim().slice(0, 120);
    const sceneItemId = Number(raw.sceneItemId);
    const name = String(raw.name || '').trim().slice(0, 80);
    if (!sceneName || !containerName || !sourceName || !name || raw.sceneItemId == null || !Number.isInteger(sceneItemId) || sceneItemId < 0) {
        throw new Error('A state needs a name, scene, source and valid scene item ID');
    }
    const id = raw.id || `state-${crypto.randomBytes(6).toString('hex')}`;
    if (!/^[a-z0-9_-]{1,60}$/i.test(id)) throw new Error('Invalid source state ID');
    const applyMask = {
        transform: raw.applyMask?.transform !== false,
        crop: raw.applyMask?.crop !== false,
        visible: raw.applyMask?.visible !== false,
        aspect: raw.applyMask?.aspect === true,
        border: raw.applyMask?.border === true,
        browserSize: raw.applyMask?.browserSize === true
    };
    if (!Object.values(applyMask).some(Boolean)) throw new Error('Select at least one property group');
    const aspect = raw.aspect ? normalizeAspectConfig(raw.aspect) : normalizeAspectConfig();
    const border = normalizeStateBorder(raw.border);
    const browserSize = normalizeBrowserSize(raw.browserSize);
    const state = {
        id, name, sceneName, containerName, sourceName, sceneItemId, applyMask,
        transform: writableTransform(raw.transform),
        visible: raw.visible !== false,
        aspect,
        border,
        browserSize,
        durationMs: Math.max(0, Math.min(3000, Number(raw.durationMs ?? 450) || 0)),
        transitionType: ['cut', 'fade'].includes(raw.transitionType) ? raw.transitionType : 'move',
        easing: EASINGS.includes(raw.easing) ? raw.easing : 'ease-in-out',
        pathType: PATH_TYPES.includes(raw.pathType) ? raw.pathType : 'direct',
        pathCurve: Math.max(-1, Math.min(1, Number(raw.pathCurve ?? 0.28) || 0)),
        waypoints: Array.isArray(raw.waypoints) ? raw.waypoints.slice(0, 6)
            .filter(p => Number.isFinite(p?.x) && Number.isFinite(p?.y)).map(p => ({ x: p.x, y: p.y })) : []
    };
    if (raw.transitions != null && !Array.isArray(raw.transitions) && !tolerateInvalidTransitions) throw new Error('Transitions must be an array');
    const transitions = Array.isArray(raw.transitions) ? raw.transitions : [];
    if (transitions.length > 499 && !tolerateInvalidTransitions) throw new Error('Source state transition limit reached (499)');
    const seen = new Set();
    state.transitions = [];
    for (const rule of transitions.slice(0, 499)) {
        const fromStateId = rule?.fromStateId;
        if (!rule || typeof rule !== 'object' || typeof fromStateId !== 'string'
            || !/^[a-z0-9_-]{1,60}$/i.test(fromStateId) || fromStateId === id || seen.has(fromStateId)) {
            if (tolerateInvalidTransitions) continue;
            throw new Error('Transition origins must be unique, valid and different from the destination');
        }
        seen.add(fromStateId);
        const motion = { ...state, ...rule, transitions: undefined };
        state.transitions.push({
            fromStateId,
            durationMs: Math.max(0, Math.min(3000, Number(motion.durationMs ?? 450) || 0)),
            transitionType: ['cut', 'fade'].includes(motion.transitionType) ? motion.transitionType : 'move',
            easing: EASINGS.includes(motion.easing) ? motion.easing : 'ease-in-out',
            pathType: PATH_TYPES.includes(motion.pathType) ? motion.pathType : 'direct',
            pathCurve: Math.max(-1, Math.min(1, Number(motion.pathCurve ?? 0.28) || 0)),
            waypoints: Array.isArray(motion.waypoints) ? motion.waypoints.slice(0, 6)
                .filter(p => Number.isFinite(p?.x) && Number.isFinite(p?.y)).map(p => ({ x: p.x, y: p.y })) : []
        });
    }
    if (!applyMask.visible && !applyMask.aspect && !applyMask.border && !(applyMask.browserSize && state.browserSize) && !Object.keys(statePatch(state)).length) {
        throw new Error('State has no controlled properties');
    }
    return state;
}

function pruneSourceTransitions(states) {
    const byId = new Map(states.map(state => [state.id, state]));
    for (const state of states) {
        state.transitions = state.transitions.filter(rule => {
            const origin = byId.get(rule.fromStateId);
            return origin && origin.id !== state.id && sameSourceTarget(origin, state);
        });
    }
}

function validateSourceTransitions(state, states) {
    const byId = new Map(states.map(item => [item.id, item]));
    for (const rule of state.transitions) {
        const origin = byId.get(rule.fromStateId);
        if (!origin || origin.id === state.id || !sameSourceTarget(origin, state)) {
            throw new Error('Transition origin must be another saved state for the same scene item and source');
        }
    }
}

module.exports = { normalizeSourceState, sameSourceTarget, pruneSourceTransitions, validateSourceTransitions };
