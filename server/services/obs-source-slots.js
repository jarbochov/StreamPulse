const crypto = require('crypto');

const FIT_MODES = ['fill', 'fit', 'stretch'];
const CONFLICT_MODES = ['swap', 'exclusive', 'allow'];
const AUDIO_MODES = ['follow', 'always-on'];
const SLOT_TRANSITION_KINDS = [
    'none',
    'fade_transition',
    'slide_transition',
    'swipe_transition',
    'fade_to_color_transition',
    'wipe_transition',
    'cut_transition'
];
const SLOT_TRANSITION_DIRS = ['left', 'right', 'up', 'down'];

function normalizeSlotTransition(raw) {
    if (!raw || typeof raw !== 'object') {
        return {
            showKind: 'none',
            showDurationMs: 300,
            showDir: 'right',
            hideKind: 'none',
            hideDurationMs: 300,
            hideDir: 'left'
        };
    }
    const showKind = SLOT_TRANSITION_KINDS.includes(raw.showKind) ? raw.showKind : 'none';
    const hideKind = SLOT_TRANSITION_KINDS.includes(raw.hideKind) ? raw.hideKind : 'none';
    return {
        showKind,
        showDurationMs: Math.max(0, Math.min(3000, Math.round(Number(raw.showDurationMs ?? 300) || 0))),
        showDir: SLOT_TRANSITION_DIRS.includes(raw.showDir) ? raw.showDir : 'right',
        hideKind,
        hideDurationMs: Math.max(0, Math.min(3000, Math.round(Number(raw.hideDurationMs ?? 300) || 0))),
        hideDir: SLOT_TRANSITION_DIRS.includes(raw.hideDir) ? raw.hideDir : 'left'
    };
}

function normalizeSlotSource(raw) {
    if (typeof raw === 'string') raw = { sourceName: raw };
    const sourceName = String(raw?.sourceName || '').trim().slice(0, 120);
    if (!sourceName) return null;
    const rawAudio = Array.isArray(raw.audioSources)
        ? raw.audioSources
        : (typeof raw.audioSource === 'string' && raw.audioSource.trim() ? [raw.audioSource] : []);
    const audioSources = [...new Set(rawAudio
        .map(v => String(v || '').trim().slice(0, 120))
        .filter(Boolean))].slice(0, 16);
    return {
        sourceName,
        fit: FIT_MODES.includes(raw.fit) ? raw.fit : 'fill',
        zoom: Math.max(0.1, Math.min(5, Number(raw.zoom) || 1)),
        panX: Math.max(-100, Math.min(100, Number(raw.panX) || 0)),
        panY: Math.max(-100, Math.min(100, Number(raw.panY) || 0)),
        cropLeft: Math.max(0, Math.round(Number(raw.cropLeft) || 0)),
        cropRight: Math.max(0, Math.round(Number(raw.cropRight) || 0)),
        cropTop: Math.max(0, Math.round(Number(raw.cropTop) || 0)),
        cropBottom: Math.max(0, Math.round(Number(raw.cropBottom) || 0)),
        audioSources,
        audioMode: AUDIO_MODES.includes(raw.audioMode) ? raw.audioMode : 'follow',
        disabled: Boolean(raw.disabled)
    };
}

function normalizeSourcePool(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('Missing source pool');
    const name = String(raw.name || '').trim().slice(0, 80);
    if (!name) throw new Error('A source pool needs a name');
    const id = raw.id || `pool-${crypto.randomBytes(6).toString('hex')}`;
    if (!/^[a-z0-9_-]{1,60}$/i.test(id)) throw new Error('Invalid source pool ID');
    const sources = Array.isArray(raw.sources)
        ? raw.sources.slice(0, 40).map(normalizeSlotSource).filter(Boolean)
        : [];
    if (!sources.length) throw new Error('Add at least one source to this pool');
    const unique = [...new Map(sources.map(source => [source.sourceName, source])).values()];
    const exclusiveAudioSources = [...new Set((Array.isArray(raw.exclusiveAudioSources) ? raw.exclusiveAudioSources : [])
        .map(v => String(v || '').trim().slice(0, 120))
        .filter(Boolean))].slice(0, 16);
    return {
        id,
        name,
        conflictMode: CONFLICT_MODES.includes(raw.conflictMode) ? raw.conflictMode : 'swap',
        exclusiveAudioSources,
        restoreExclusiveAudio: Boolean(raw.restoreExclusiveAudio),
        sources: unique
    };
}

function normalizeSceneAudioRule(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('Missing scene audio rule');
    const name = String(raw.name || '').trim().slice(0, 80);
    if (!name) throw new Error('A scene audio rule needs a name');
    const id = raw.id || `scene-audio-${crypto.randomBytes(6).toString('hex')}`;
    if (!/^[a-z0-9_-]{1,60}$/i.test(id)) throw new Error('Invalid scene audio rule ID');
    const scenes = [...new Set((Array.isArray(raw.scenes) ? raw.scenes : [])
        .map(v => String(v || '').trim().slice(0, 120))
        .filter(Boolean))].slice(0, 40);
    if (!scenes.length) throw new Error('Select at least one scene for this rule');
    const muteSources = [...new Set((Array.isArray(raw.muteSources) ? raw.muteSources : [])
        .map(v => String(v || '').trim().slice(0, 120))
        .filter(Boolean))].slice(0, 24);
    const unmuteSources = [...new Set((Array.isArray(raw.unmuteSources) ? raw.unmuteSources : [])
        .map(v => String(v || '').trim().slice(0, 120))
        .filter(Boolean))].slice(0, 24);
    if (!muteSources.length && !unmuteSources.length) {
        throw new Error('Select at least one audio input to mute or unmute');
    }
    return {
        id,
        name,
        scenes,
        muteSources,
        unmuteSources,
        restoreOnExit: raw.restoreOnExit !== false,
        enabled: raw.enabled !== false
    };
}

function normalizeSourceSlot(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('Missing source slot');
    const slotScene = String(raw.slotScene || '').trim().slice(0, 120);
    const name = String(raw.name || slotScene || '').trim().slice(0, 80);
    if (!slotScene || !name) {
        throw new Error('A source slot needs a name and an OBS slot scene');
    }
    const id = raw.id || `slot-${crypto.randomBytes(6).toString('hex')}`;
    if (!/^[a-z0-9_-]{1,60}$/i.test(id)) throw new Error('Invalid source slot ID');
    const poolId = raw.poolId ? String(raw.poolId).trim().slice(0, 60) : null;
    if (poolId && !/^[a-z0-9_-]{1,60}$/i.test(poolId)) throw new Error('Invalid source pool ID');
    const sources = Array.isArray(raw.sources)
        ? raw.sources.slice(0, 40).map(normalizeSlotSource).filter(Boolean)
        : [];
    if (!sources.length) throw new Error('Add at least one source to this slot');
    const unique = [...new Map(sources.map(source => [source.sourceName, source])).values()];
    const rawSelected = raw.selectedSource === '' ? '' : String(raw.selectedSource || '').trim();
    const selectedSource = rawSelected === ''
        ? ''
        : (unique.some(source => source.sourceName === rawSelected)
            ? rawSelected
            : (unique.find(source => !source.disabled)?.sourceName || unique[0].sourceName));
    const rawLastSelected = String(raw.lastSelectedSource || '').trim();
    const lastSelectedSource = selectedSource !== ''
        ? selectedSource
        : (rawLastSelected && unique.some(source => source.sourceName === rawLastSelected) ? rawLastSelected : '');
    const sceneName = String(raw.sceneName || '').trim().slice(0, 120);
    const standbySource = String(raw.standbySource || '').trim().slice(0, 120);
    if (standbySource === slotScene) throw new Error('A slot cannot use itself as its standby source');
    const sceneItemId = Number.isInteger(Number(raw.sceneItemId)) && raw.sceneItemId !== null && raw.sceneItemId !== '' && Number(raw.sceneItemId) >= 0
        ? Number(raw.sceneItemId)
        : null;
    const mutedScenes = [...new Set((Array.isArray(raw.mutedScenes) ? raw.mutedScenes : [])
        .map(v => String(v || '').trim().slice(0, 120))
        .filter(Boolean))].slice(0, 60);
    return {
        id,
        name,
        slotScene,
        poolId,
        conflictMode: CONFLICT_MODES.includes(raw.conflictMode) ? raw.conflictMode : 'swap',
        ...(sceneName ? { sceneName } : {}),
        ...(sceneItemId !== null ? { sceneItemId } : {}),
        width: Math.max(8, Math.round(Number(raw.width) || 1920)),
        height: Math.max(8, Math.round(Number(raw.height) || 1080)),
        selectedSource,
        lastSelectedSource,
        emptyMode: raw.emptyMode === 'standby' ? 'standby' : 'hidden',
        standbySource,
        standbyFit: FIT_MODES.includes(raw.standbyFit) ? raw.standbyFit : 'fit',
        audioMuted: Boolean(raw.audioMuted),
        mutedScenes,
        transition: normalizeSlotTransition(raw.transition),
        sources: unique
    };
}

function effectiveSlotSource(slot) {
    return slot.selectedSource || (slot.emptyMode === 'standby' ? slot.standbySource || '' : '');
}

function slotInputs(slot) {
    const sources = [...slot.sources];
    if (slot.standbySource && !sources.some(source => source.sourceName === slot.standbySource)) {
        sources.push(normalizeSlotSource({ sourceName: slot.standbySource, fit: slot.standbyFit || 'fit' }));
    }
    return sources;
}

/**
 * Unique linked audio input names configured on a slot's sources that are not already
 * present among its visual inputs (or standby source).
 */
function slotLinkedAudioInputs(slot) {
    const visualNames = new Set(slotInputs(slot).map(s => s.sourceName));
    const audioNames = new Set();
    for (const source of (slot.sources || [])) {
        for (const audioName of (source.audioSources || [])) {
            if (!audioName || visualNames.has(audioName)) continue;
            audioNames.add(audioName);
        }
    }
    return [...audioNames];
}

/**
 * Linked audio scene items that should have sceneItemEnabled=true inside the slot scene
 * for a given selected visual source (`always-on` audio stays enabled; `follow` audio
 * is enabled only for the active visual source so OBS Audio Mixer stays uncluttered).
 */
function slotActiveAudioInputs(slot, selectedSource = slot.selectedSource) {
    const visualNames = new Set(slotInputs(slot).map(s => s.sourceName));
    const active = new Set();
    for (const source of (slot.sources || [])) {
        const isActiveSource = selectedSource !== '' && source.sourceName === selectedSource;
        const shouldEnable = source.audioMode === 'always-on' || isActiveSource;
        if (!shouldEnable) continue;
        for (const audioName of (source.audioSources || [])) {
            if (!audioName || visualNames.has(audioName)) continue;
            active.add(audioName);
        }
    }
    return active;
}

function buildSlotPresentationRules(slots = []) {
    return Object.fromEntries(slots.map(slot => [
        slot.slotScene,
        slot.selectedSource ? 0 : slot.emptyMode !== 'standby' ? 1 : slot.standbySource ? 3 : 2
    ]));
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

function resolveEffectiveConflictMode(slot, pools = []) {
    if (slot.poolId) {
        const pool = pools.find(p => p.id === slot.poolId);
        if (pool && CONFLICT_MODES.includes(pool.conflictMode)) return pool.conflictMode;
    }
    return CONFLICT_MODES.includes(slot.conflictMode) ? slot.conflictMode : 'swap';
}

/**
 * Computes the ordered set of slot updates needed when selecting `nextSourceName`
 * in `targetSlotId`, applying Swap / Exclusive / Allow conflict rules across peer slots.
 */
function resolveSlotSelectionPlan(slots, targetSlotId, nextSourceName, { pools = [], skipConflict = false } = {}) {
    const target = slots.find(s => s.id === targetSlotId);
    if (!target) throw Object.assign(new Error('Source slot not found'), { statusCode: 404 });
    const cleanNext = nextSourceName === '' ? '' : String(nextSourceName || '').trim();
    if (cleanNext !== '' && !target.sources.some(s => s.sourceName === cleanNext)) {
        throw new Error('Selected source is not allowed in this slot');
    }
    const updates = [{ slotId: target.id, sourceName: cleanNext }];
    if (skipConflict || cleanNext === '') return updates;

    const mode = resolveEffectiveConflictMode(target, pools);
    if (mode === 'allow') return updates;

    const peers = slots.filter(candidate => {
        if (candidate.id === target.id) return false;
        if (candidate.selectedSource !== cleanNext) return false;
        if (target.poolId) return candidate.poolId === target.poolId;
        return candidate.sources.some(s => s.sourceName === cleanNext);
    });

    if (!peers.length) return updates;

    if (mode === 'swap') {
        const previousSource = target.selectedSource || '';
        const primaryPeer = peers[0];
        const canSwap = previousSource !== ''
            && previousSource !== cleanNext
            && primaryPeer.sources.some(s => s.sourceName === previousSource);
        updates.push({ slotId: primaryPeer.id, sourceName: canSwap ? previousSource : '' });
        for (const extraPeer of peers.slice(1)) {
            updates.push({ slotId: extraPeer.id, sourceName: '' });
        }
    } else if (mode === 'exclusive') {
        for (const peer of peers) {
            updates.push({ slotId: peer.id, sourceName: '' });
        }
    }
    return updates;
}

/**
 * Computes the desired mute state for all `follow` audio sources linked to slot inputs.
 * Active, unmuted selections win over inactive/muted ones; `always-on` or unlinked audio is left untouched.
 * Slots with `audioMuted: true` or whose `mutedScenes` matches `currentScene` or any enabled nested scene
 * in `activeScenes` do not unmute their audio.
 */
function computeAudioMutePlan(slots, { activeSlotIds = null, currentScene = '', activeScenes = null, requireSlotInScene = false, pipOverrideSlotIds = null, pools = null, sceneAudioRules = null, autoMutedExclusive = null, autoUnmutedExclusive = null } = {}) {
    const activeSet = activeSlotIds ? new Set(activeSlotIds) : null;
    const sceneSet = new Set();
    if (activeScenes) {
        for (const sc of activeScenes) {
            const name = String(sc || '').trim();
            if (name) sceneSet.add(name);
        }
    }
    const cleanScene = String(currentScene || '').trim();
    if (cleanScene) sceneSet.add(cleanScene);

    const managedAudio = new Set();
    const shouldUnmute = new Set();
    const livePools = new Set();

    for (const slot of (slots || [])) {
        const slotIsActive = !activeSet || activeSet.has(slot.id);
        const slotVisibleInScene = !requireSlotInScene || !activeScenes || !slot.slotScene || sceneSet.has(slot.slotScene);
        const pipOverridden = Boolean(pipOverrideSlotIds && pipOverrideSlotIds.has(slot.id));
        const mutedInScene = Boolean(!pipOverridden && sceneSet.size && Array.isArray(slot.mutedScenes) && slot.mutedScenes.some(sc => sceneSet.has(sc)));
        const slotCarriesAudio = slotIsActive && slotVisibleInScene && !slot.audioMuted && !mutedInScene;
        for (const source of (slot.sources || [])) {
            if (source.audioMode !== 'follow') continue;
            const audioList = Array.isArray(source.audioSources) ? source.audioSources.filter(Boolean) : [];
            for (const audioName of audioList) {
                managedAudio.add(audioName);
                if (slotCarriesAudio && slot.selectedSource === source.sourceName) {
                    shouldUnmute.add(audioName);
                    if (slot.poolId) livePools.add(slot.poolId);
                }
            }
        }
    }

    const plan = [];
    const plannedNames = new Set();
    for (const audioName of managedAudio) {
        plan.push({ inputName: audioName, muted: !shouldUnmute.has(audioName) });
        plannedNames.add(audioName);
    }

    // Mutually exclusive audio rules on Source Pools (e.g. Music vs Capture Pool)
    const exclusiveMute = new Set();
    const exclusiveRestore = new Set();
    for (const pool of (Array.isArray(pools) ? pools : [])) {
        const list = Array.isArray(pool?.exclusiveAudioSources) ? pool.exclusiveAudioSources.filter(Boolean) : [];
        if (!list.length) continue;
        if (livePools.has(pool.id)) {
            for (const exclName of list) {
                exclusiveMute.add(exclName);
            }
        } else if (pool.restoreExclusiveAudio && autoMutedExclusive) {
            for (const exclName of list) {
                if (autoMutedExclusive.has(exclName)) exclusiveRestore.add(exclName);
            }
        }
    }
    // Standalone scene-level audio rules (for non-slot scenes like resizable app captures)
    const sceneRuleMuteRestore = new Set();
    for (const rule of (Array.isArray(sceneAudioRules) ? sceneAudioRules : [])) {
        if (!rule) continue;
        const ruleScenes = Array.isArray(rule.scenes) ? rule.scenes : [];
        const isActive = rule.enabled !== false && sceneSet.size > 0 && ruleScenes.some(sc => sceneSet.has(sc));
        if (isActive) {
            for (const unmuteName of (Array.isArray(rule.unmuteSources) ? rule.unmuteSources : [])) {
                if (!unmuteName) continue;
                shouldUnmute.add(unmuteName);
                exclusiveRestore.delete(unmuteName);
                sceneRuleMuteRestore.delete(unmuteName);
                if (plannedNames.has(unmuteName)) {
                    const existing = plan.find(p => p.inputName === unmuteName);
                    if (existing) {
                        existing.muted = false;
                        existing.sceneRule = rule.id;
                    }
                } else {
                    plan.push({ inputName: unmuteName, muted: false, sceneRule: rule.id });
                    plannedNames.add(unmuteName);
                }
            }
            for (const muteName of (Array.isArray(rule.muteSources) ? rule.muteSources : [])) {
                if (!muteName) continue;
                exclusiveMute.add(muteName);
            }
        } else if (rule.restoreOnExit !== false) {
            if (autoMutedExclusive) {
                for (const muteName of (Array.isArray(rule.muteSources) ? rule.muteSources : [])) {
                    if (muteName && autoMutedExclusive.has(muteName)) exclusiveRestore.add(muteName);
                }
            }
            if (autoUnmutedExclusive) {
                for (const unmuteName of (Array.isArray(rule.unmuteSources) ? rule.unmuteSources : [])) {
                    if (unmuteName && autoUnmutedExclusive.has(unmuteName) && !shouldUnmute.has(unmuteName)) {
                        sceneRuleMuteRestore.add(unmuteName);
                    }
                }
            }
        }
    }
    for (const exclName of exclusiveMute) {
        exclusiveRestore.delete(exclName);
        const existing = plan.find(p => p.inputName === exclName);
        if (existing) {
            existing.muted = true;
            existing.exclusive = true;
            delete existing.sceneRule;
            delete existing.sceneRuleRestore;
        } else {
            plan.push({ inputName: exclName, muted: true, exclusive: true });
            plannedNames.add(exclName);
        }
    }
    for (const exclName of exclusiveRestore) {
        if (!plannedNames.has(exclName)) {
            plan.push({ inputName: exclName, muted: false, exclusiveRestore: true });
            plannedNames.add(exclName);
        }
    }
    for (const restoreMuteName of sceneRuleMuteRestore) {
        if (!shouldUnmute.has(restoreMuteName) && !plannedNames.has(restoreMuteName)) {
            plan.push({ inputName: restoreMuteName, muted: true, sceneRuleRestore: true });
            plannedNames.add(restoreMuteName);
        }
    }

    return plan;
}

function normalizeSlotPreset(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('Missing slot routing preset');
    const name = String(raw.name || '').trim().slice(0, 80);
    if (!name) throw new Error('A slot routing preset needs a name');
    const id = raw.id || `slot-preset-${crypto.randomBytes(6).toString('hex')}`;
    if (!/^[a-z0-9_-]{1,60}$/i.test(id)) throw new Error('Invalid slot preset ID');
    const description = String(raw.description || '').trim().slice(0, 200);
    const rawAssignments = Array.isArray(raw.assignments) ? raw.assignments : [];
    const seen = new Set();
    const assignments = [];
    for (const entry of rawAssignments.slice(0, 100)) {
        const slotId = String(entry?.slotId || '').trim().slice(0, 60);
        if (!slotId || seen.has(slotId)) continue;
        seen.add(slotId);
        const sourceName = entry?.sourceName === '' ? '' : String(entry?.sourceName || '').trim().slice(0, 120);
        assignments.push({
            slotId,
            sourceName,
            ...(entry.emptyMode === 'standby' ? { emptyMode: 'standby' } : {}),
            ...(typeof entry.audioMuted === 'boolean' ? { audioMuted: entry.audioMuted } : {})
        });
    }
    return { id, name, description, assignments };
}

function slotTransformDiffers(current, next) {
    if (!current || typeof current !== 'object') return true;
    const numKeys = ['positionX', 'positionY', 'boundsWidth', 'boundsHeight', 'cropLeft', 'cropRight', 'cropTop', 'cropBottom'];
    for (const key of numKeys) {
        const cur = Number(current[key]);
        const nxt = Number(next[key]);
        if (!Number.isFinite(cur) || Math.abs(cur - nxt) > 0.5) return true;
    }
    if (Number(current.alignment) !== Number(next.alignment)) return true;
    if (Number(current.boundsAlignment) !== Number(next.boundsAlignment)) return true;
    if (String(current.boundsType || '') !== String(next.boundsType || '')) return true;
    return false;
}

module.exports = {
    FIT_MODES,
    CONFLICT_MODES,
    AUDIO_MODES,
    SLOT_TRANSITION_KINDS,
    SLOT_TRANSITION_DIRS,
    normalizeSlotTransition,
    normalizeSlotSource,
    normalizeSourcePool,
    normalizeSceneAudioRule,
    normalizeSourceSlot,
    effectiveSlotSource,
    slotInputs,
    slotLinkedAudioInputs,
    slotActiveAudioInputs,
    buildSlotPresentationRules,
    normalizeSlotPreset,
    slotTransform,
    slotTransformDiffers,
    resolveEffectiveConflictMode,
    resolveSlotSelectionPlan,
    computeAudioMutePlan
};
