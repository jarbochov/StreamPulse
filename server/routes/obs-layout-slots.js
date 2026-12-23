const { createHash } = require('node:crypto');
const { readRequestBody, sendJson, sendError } = require('./helpers');
const { isAudioOnlyInputKind } = require('../services/obs-source-types');
const { isSceneScanFailure } = require('../services/obs-scene-scan');
const {
    normalizeSourceSlot,
    normalizeSlotSource,
    normalizeSourcePool,
    slotTransform,
    slotTransformDiffers,
    effectiveSlotSource,
    slotInputs,
    slotLinkedAudioInputs,
    slotActiveAudioInputs,
    buildSlotPresentationRules,
    resolveSlotSelectionPlan,
    computeAudioMutePlan
} = require('../services/obs-source-slots');

module.exports = function createSourceSlotRoutes({
    obsLayoutService,
    obsService,
    obsBordersService = null,
    isObsReady,
    slotHideFadeMs = 450
}) {
    const slotTransitionSeq = new Map();
    const pendingHideCancels = new Map();

    function cancelAndBumpSlotSeq(slotId) {
        const next = (slotTransitionSeq.get(slotId) || 0) + 1;
        slotTransitionSeq.set(slotId, next);
        const cancel = pendingHideCancels.get(slotId);
        if (cancel) {
            pendingHideCancels.delete(slotId);
            cancel();
        }
        return next;
    }

    function waitForSlotHideFade(slotIds, seqBySlot) {
        const ms = Math.max(0, Number(slotHideFadeMs) || 0);
        if (ms <= 0 || !slotIds.length) return Promise.resolve();
        return new Promise(resolve => {
            let settled = false;
            const finish = () => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                for (const id of slotIds) {
                    if (pendingHideCancels.get(id) === onCancel) pendingHideCancels.delete(id);
                }
                resolve();
            };
            const onCancel = () => {
                const anyStillActive = slotIds.some(id => slotTransitionSeq.get(id) === seqBySlot.get(id));
                if (!anyStillActive) finish();
            };
            const timer = setTimeout(finish, ms);
            timer.unref?.();
            for (const id of slotIds) pendingHideCancels.set(id, onCancel);
        });
    }
    async function listObsScenes() {
        const res = await obsService.callRequest('GetSceneList');
        return Array.isArray(res?.scenes) ? res.scenes.map(s => s.sceneName).filter(Boolean) : [];
    }

    async function listGlobalAudioInputs() {
        try {
            const res = await obsService.callRequest('GetSpecialInputs');
            return new Set(Object.values(res || {}).map(v => String(v || '').trim()).filter(Boolean));
        } catch {
            return new Set();
        }
    }

    async function ensureSceneExists(sceneName) {
        const scenes = await listObsScenes();
        if (scenes.includes(sceneName)) return { created: false };
        await obsService.callRequest('CreateScene', { sceneName });
        return { created: true };
    }

    const THUMB_TTL_MS = 1500;
    const THUMB_MAX_ENTRIES = 60;
    const thumbnailCache = new Map();

    async function ensureSlotSceneInObs(slot, { pruneRemoved = false } = {}) {
        const { created } = await ensureSceneExists(slot.slotScene);
        const [childrenRes, globalAudio] = await Promise.all([
            obsService.callRequest('GetSceneItemList', { sceneName: slot.slotScene }),
            listGlobalAudioInputs()
        ]);
        const children = childrenRes?.sceneItems || [];
        const inputs = slotInputs(slot);
        const linkedAudio = slotLinkedAudioInputs(slot);
        const configuredNames = new Set([...inputs.map(s => s.sourceName), ...linkedAudio]);
        const existingNames = new Set(children.map(c => c.sourceName));
        const added = [];
        const removed = [];
        const skippedGlobalAudio = [];
        for (const source of inputs) {
            if (existingNames.has(source.sourceName)) continue;
            await obsService.callRequest('CreateSceneItem', {
                sceneName: slot.slotScene,
                sourceName: source.sourceName,
                sceneItemEnabled: false
            });
            added.push(source.sourceName);
            existingNames.add(source.sourceName);
        }
        for (const audioName of linkedAudio) {
            if (existingNames.has(audioName)) continue;
            if (globalAudio.has(audioName)) {
                skippedGlobalAudio.push(audioName);
                continue;
            }
            try {
                await obsService.callRequest('CreateSceneItem', {
                    sceneName: slot.slotScene,
                    sourceName: audioName,
                    sceneItemEnabled: false
                });
                added.push(audioName);
                existingNames.add(audioName);
            } catch {
                // OBS global audio inputs or non-scene-addable inputs cannot be added as scene items; SetInputMute still controls them.
                skippedGlobalAudio.push(audioName);
            }
        }
        if (pruneRemoved) {
            for (const child of children) {
                if (configuredNames.has(child.sourceName)) continue;
                try {
                    await obsService.callRequest('RemoveSceneItem', {
                        sceneName: slot.slotScene,
                        sceneItemId: child.sceneItemId
                    });
                    removed.push(child.sourceName);
                } catch { /* Ignore if already removed in OBS. */ }
            }
        }
        return { created, added, removed, ...(skippedGlobalAudio.length ? { skippedGlobalAudio } : {}) };
    }

    async function inspectSlot(slot) {
        const children = (await obsService.callRequest('GetSceneItemList', { sceneName: slot.slotScene }))?.sceneItems || [];
        const inputs = slotInputs(slot);
        const configuredNames = new Set(inputs.map(source => source.sourceName));
        const matches = new Map();
        for (const child of children) {
            if (!configuredNames.has(child.sourceName)) continue;
            if (matches.has(child.sourceName)) throw new Error(`"${child.sourceName}" appears more than once in slot scene "${slot.slotScene}". Rename or remove the duplicate.`);
            matches.set(child.sourceName, child);
        }
        const missing = inputs.filter(source => !matches.has(source.sourceName)).map(source => source.sourceName);
        if (missing.length) throw new Error(`Slot "${slot.name}" is missing: ${missing.join(', ')}`);
        return { children, matches };
    }

    async function syncSlotLinkedAudioInObs(slot, children, selectedSourceName) {
        // Toggle linked audio scene items inside the slot scene so only the active source's audio
        // (plus any always-on linked audio) appears in the OBS Audio Mixer for scenes using this slot.
        const linkedAudioSet = new Set(slotLinkedAudioInputs(slot));
        if (!linkedAudioSet.size) return;
        const activeAudioSet = slotActiveAudioInputs(slot, selectedSourceName);
        for (const child of children) {
            if (!linkedAudioSet.has(child.sourceName)) continue;
            const wantEnabled = activeAudioSet.has(child.sourceName);
            const currentlyEnabled = child.sceneItemEnabled !== false;
            if (currentlyEnabled === wantEnabled) continue;
            await obsService.callRequest('SetSceneItemEnabled', {
                sceneName: slot.slotScene,
                sceneItemId: child.sceneItemId,
                sceneItemEnabled: wantEnabled
            }).catch(() => {});
        }
    }

    async function disableSlotVisualsInObs(slot, inspected = null) {
        const { matches } = inspected || await inspectSlot(slot);
        for (const [, child] of matches) {
            if (child.sceneItemEnabled === false) continue;
            await obsService.callRequest('SetSceneItemEnabled', {
                sceneName: slot.slotScene,
                sceneItemId: child.sceneItemId,
                sceneItemEnabled: false
            });
        }
    }

    async function applySingleSlotInObs(slot, sourceName, emptyMode = slot.emptyMode, inspected = null) {
        const clean = sourceName === '' ? '' : String(sourceName || '').trim();
        if (clean !== '' && !slot.sources.some(source => source.sourceName === clean)) {
            throw new Error('Selected source is not allowed in this slot');
        }
        const { children, matches } = inspected || await inspectSlot(slot);
        const effectiveSource = effectiveSlotSource({ ...slot, selectedSource: clean, emptyMode });
        if (effectiveSource !== '') {
            const source = clean === '' && emptyMode === 'standby'
                ? normalizeSlotSource({ sourceName: effectiveSource, fit: slot.standbyFit || 'fit' })
                : slot.sources.find(candidate => candidate.sourceName === effectiveSource);
            const selected = matches.get(effectiveSource);
            const nextTransform = slotTransform(slot, source);
            if (slotTransformDiffers(selected.sceneItemTransform, nextTransform)) {
                await obsService.callRequest('SetSceneItemTransform', {
                    sceneName: slot.slotScene,
                    sceneItemId: selected.sceneItemId,
                    sceneItemTransform: nextTransform
                });
            }
            if (selected.sceneItemEnabled === false) {
                await obsService.callRequest('SetSceneItemEnabled', {
                    sceneName: slot.slotScene,
                    sceneItemId: selected.sceneItemId,
                    sceneItemEnabled: true
                });
            }
        }
        for (const [candidateName, child] of matches) {
            if (candidateName === effectiveSource) continue;
            if (child.sceneItemEnabled === false) continue;
            await obsService.callRequest('SetSceneItemEnabled', {
                sceneName: slot.slotScene,
                sceneItemId: child.sceneItemId,
                sceneItemEnabled: false
            });
        }

        await syncSlotLinkedAudioInObs(slot, children, clean);
    }

    async function collectActiveProgramScenes(programScene) {
        const root = String(programScene || '').trim();
        const active = new Set();
        if (!root) return active;
        active.add(root);
        let allScenes;
        try {
            allScenes = new Set(await listObsScenes());
        } catch {
            return active;
        }
        const visitedGroups = new Set();
        let frontier = [{ name: root, isGroup: false }];
        let depth = 0;
        while (frontier.length && depth < 12) {
            depth++;
            const levelResults = await Promise.all(frontier.map(async (node) => {
                try {
                    const items = node.isGroup
                        ? ((await obsService.callRequest('GetGroupSceneItemList', { sceneName: node.name }))?.sceneItems || [])
                        : ((await obsService.callRequest('GetSceneItemList', { sceneName: node.name }))?.sceneItems || []);
                    return { items, error: null };
                } catch (error) {
                    return { items: [], error };
                }
            }));
            const nextFrontier = [];
            for (const { items, error } of levelResults) {
                if (error && isSceneScanFailure(error)) throw error;
                for (const item of items) {
                    if (item.sceneItemEnabled === false) continue;
                    const childName = String(item.sourceName || '').trim();
                    if (!childName) continue;
                    if (item.isGroup) {
                        if (!visitedGroups.has(childName)) {
                            visitedGroups.add(childName);
                            nextFrontier.push({ name: childName, isGroup: true });
                        }
                        continue;
                    }
                    if (!allScenes.has(childName) || active.has(childName)) continue;
                    active.add(childName);
                    // No need to descend inside leaf Slot scenes (they only hold inputs/audio, never host scenes)
                    if (!childName.startsWith('Slot: ')) {
                        nextFrontier.push({ name: childName, isGroup: false });
                    }
                }
            }
            frontier = nextFrontier;
        }
        return active;
    }

    const autoMutedExclusive = new Set();
    const recentSelfMuteWrites = new Map();
    const pipOverrideSlotIds = new Set();
    let pipOverrideScene = '';
    const autoUnmutedExclusive = new Set();
    const pendingDeletedPoolRestores = new Map();
    const pendingSceneRuleRestores = new Map();

    async function applyAudioMutePlan(slots, { currentScene, activeScenes } = {}) {
        let activeScene = currentScene !== undefined
            ? String(currentScene || '').trim()
            : String(obsService.getStatus?.()?.currentProgramScene || '').trim();
        let resolvedActiveScenes = activeScenes;
        const hasFollowAudio = (slots || []).some(sl =>
            (sl.sources || []).some(src => src.audioMode === 'follow' && Array.isArray(src.audioSources) && src.audioSources.length > 0)
        );
        const hasSceneMutes = (slots || []).some(sl => Array.isArray(sl.mutedScenes) && sl.mutedScenes.length > 0);
        const state = obsLayoutService.getState();
        const pools = [...(state.sourcePools || [])];
        const poolIds = new Set(pools.map(pool => pool.id));
        for (const pool of pendingDeletedPoolRestores.values()) {
            if (!poolIds.has(pool.id)) pools.push(pool);
        }
        const sceneAudioRules = [...(state.sceneAudioRules || [])];
        const ruleIds = new Set(sceneAudioRules.map(rule => rule.id));
        for (const rule of pendingSceneRuleRestores.values()) {
            if (!ruleIds.has(rule.id)) sceneAudioRules.push({ ...rule, enabled: false });
        }
        const hasExclusiveAudio = pools.some(p => Array.isArray(p.exclusiveAudioSources) && p.exclusiveAudioSources.length > 0);
        const hasSceneAudioRules = sceneAudioRules.some(r => r && r.enabled !== false);
        const needSceneWalk = (hasFollowAudio && (hasSceneMutes || hasExclusiveAudio)) || hasSceneAudioRules;
        if (!activeScene && needSceneWalk) {
            try {
                const curRes = await obsService.callRequest('GetCurrentProgramScene');
                activeScene = String(curRes?.currentProgramSceneName || '').trim();
            } catch { /* Best-effort fallback if program scene isn't cached yet. */ }
        }
        if (activeScene && pipOverrideScene && activeScene !== pipOverrideScene) {
            pipOverrideSlotIds.clear();
            pipOverrideScene = '';
        }
        if (!resolvedActiveScenes && activeScene && needSceneWalk) {
            resolvedActiveScenes = await collectActiveProgramScenes(activeScene);
        }
        const plan = computeAudioMutePlan(slots, {
            currentScene: activeScene,
            activeScenes: resolvedActiveScenes,
            requireSlotInScene: Boolean((hasExclusiveAudio || hasSceneAudioRules) && resolvedActiveScenes && resolvedActiveScenes.size > 0),
            pipOverrideSlotIds,
            pools,
            sceneAudioRules,
            autoMutedExclusive,
            autoUnmutedExclusive
        });
        const changes = await Promise.all(plan.map(async (entry) => {
            try {
                recentSelfMuteWrites.set(entry.inputName, Date.now());
                await obsService.callRequest('SetInputMute', {
                    inputName: entry.inputName,
                    inputMuted: entry.muted
                });
                if (entry.exclusive && entry.muted) autoMutedExclusive.add(entry.inputName);
                else if (entry.exclusiveRestore && !entry.muted) autoMutedExclusive.delete(entry.inputName);
                if (entry.sceneRule && !entry.muted) autoUnmutedExclusive.add(entry.inputName);
                else if (entry.sceneRuleRestore && entry.muted) autoUnmutedExclusive.delete(entry.inputName);
                return { ...entry, ok: true };
            } catch (error) {
                return { ...entry, ok: false, error: error?.message || 'Failed to set mute' };
            }
        }));
        for (const [id, rule] of pendingSceneRuleRestores) {
            const stillMuted = (rule.muteSources || []).some(name => autoMutedExclusive.has(name));
            const stillUnmuted = (rule.unmuteSources || []).some(name => autoUnmutedExclusive.has(name));
            if (!stillMuted && !stillUnmuted) pendingSceneRuleRestores.delete(id);
        }
        for (const [id, pool] of pendingDeletedPoolRestores) {
            if (!(pool.exclusiveAudioSources || []).some(name => autoMutedExclusive.has(name))) {
                pendingDeletedPoolRestores.delete(id);
            }
        }
        return changes;
    }

    async function handleInputMuteChange(eventData = {}) {
        if (!isObsReady()) return [];
        const inputName = String(eventData?.inputName || '').trim();
        if (!inputName || typeof eventData.inputMuted !== 'boolean') return [];
        const lastWrite = recentSelfMuteWrites.get(inputName) || 0;
        if (Date.now() - lastWrite < 900) return [];

        const st = obsLayoutService.getState();
        const pools = st.sourcePools || [];
        const slots = st.sourceSlots || [];

        if (eventData.inputMuted === true) {
            autoUnmutedExclusive.delete(inputName);
        }

        // Case 1: An exclusive audio input (e.g. Music) was UNMUTED externally -> mute pool slots so nothing fights
        if (eventData.inputMuted === false) {
            const matchingPoolIds = new Set(pools
                .filter(pool => Array.isArray(pool.exclusiveAudioSources) && pool.exclusiveAudioSources.includes(inputName))
                .map(pool => pool.id));
            if (matchingPoolIds.size || autoMutedExclusive.has(inputName)) {
                autoMutedExclusive.delete(inputName);
                let changedAny = false;
                for (const slot of slots) {
                    if (slot.poolId && matchingPoolIds.has(slot.poolId)) {
                        pipOverrideSlotIds.delete(slot.id);
                        if (!slot.audioMuted) {
                            obsLayoutService.setSourceSlotAudio(slot.id, { audioMuted: true });
                            changedAny = true;
                        }
                    }
                }
                if (changedAny) {
                    return applyAudioMutePlan(obsLayoutService.getState().sourceSlots || []);
                }
            }
        }

        // Case 2 & 3: A slot's active Follow audio input (e.g. Elgato Audio) was muted or unmuted externally in OBS/Companion
        const affectedSlots = slots.filter(slot => {
            if (!slot.selectedSource) return false;
            const activeSrc = (slot.sources || []).find(s => s.sourceName === slot.selectedSource);
            return Boolean(
                activeSrc
                && activeSrc.audioMode === 'follow'
                && Array.isArray(activeSrc.audioSources)
                && activeSrc.audioSources.includes(inputName)
            );
        });
        if (!affectedSlots.length) return [];

        const wantMuted = eventData.inputMuted;
        const liveScene = String(obsService.getStatus?.()?.currentProgramScene || '').trim();
        let changedSlot = false;
        for (const slot of affectedSlots) {
            if (!wantMuted && liveScene) {
                pipOverrideScene = liveScene;
                pipOverrideSlotIds.add(slot.id);
            } else if (wantMuted) {
                pipOverrideSlotIds.delete(slot.id);
            }
            if (Boolean(slot.audioMuted) !== wantMuted) {
                obsLayoutService.setSourceSlotAudio(slot.id, { audioMuted: wantMuted });
                changedSlot = true;
            }
            // If user explicitly muted the capture audio in OBS and pool has restoreExclusiveAudio,
            // allow exclusive inputs (like Music) to restore even if server restarted since muting them.
            if (wantMuted && slot.poolId) {
                const pool = pools.find(p => p.id === slot.poolId);
                if (pool?.restoreExclusiveAudio && Array.isArray(pool.exclusiveAudioSources)) {
                    for (const exclName of pool.exclusiveAudioSources) autoMutedExclusive.add(exclName);
                }
            }
        }
        if (!changedSlot && !wantMuted) {
            // Even if slot.audioMuted was already false, re-apply so exclusive audio (Music) mutes cleanly
            return applyAudioMutePlan(obsLayoutService.getState().sourceSlots || []);
        }
        return applyAudioMutePlan(obsLayoutService.getState().sourceSlots || []);
    }

    function hasActiveBorderAssignment(assignment) {
        if (!assignment || typeof assignment !== 'object') return false;
        if (assignment.defaultProfileId && assignment.defaultProfileId !== 'none') return true;
        return Object.values(assignment.sceneOverrides || {}).some(pid => pid && pid !== 'none');
    }

    function slotHasNudgedBorder(slot, nudgedTargets, borderState) {
        if (!slot || !nudgedTargets || nudgedTargets.size === 0) return false;
        if (nudgedTargets.has(slot.slotScene)) return true;
        const wrappers = borderState?.frameSlotWrappers || {};
        for (const [wrapName, childName] of Object.entries(wrappers)) {
            if (!nudgedTargets.has(wrapName)) continue;
            let cur = childName;
            const visited = new Set([wrapName]);
            while (cur && !visited.has(cur)) {
                if (cur === slot.slotScene) return true;
                visited.add(cur);
                cur = wrappers[cur];
            }
        }
        const framePrefix = `Frame: ${slot.name} `;
        for (const target of nudgedTargets) {
            if (target.startsWith(framePrefix)) return true;
        }
        return false;
    }

    async function nudgeSlotBorderFilters(beforeSlots, afterSlots) {
        if (!obsBordersService || !isObsReady()) return { nudgedTargets: new Set(), borderState: null };
        const prevRules = buildSlotPresentationRules(beforeSlots);
        const nextRules = buildSlotPresentationRules(afterSlots);
        const changedScenes = new Set();
        for (const name of new Set([...Object.keys(prevRules), ...Object.keys(nextRules)])) {
            if (prevRules[name] !== nextRules[name]) changedScenes.add(name);
        }
        if (!changedScenes.size) return { nudgedTargets: new Set(), borderState: obsBordersService.getState?.() || null };
        const initialBorderState = obsBordersService.getState?.() || {};
        const initialAssignments = initialBorderState.assignments || {};
        const existingWrappers = initialBorderState.frameSlotWrappers || {};
        const extraWrappers = {};
        for (const sourceName of Object.keys(initialAssignments)) {
            if (!sourceName.startsWith('Frame: ') || existingWrappers[sourceName]) continue;
            try {
                const res = await obsService.callRequest('GetSceneItemList', { sceneName: sourceName });
                const children = Array.isArray(res?.sceneItems) ? res.sceneItems : [];
                if (children.length === 1 && children[0].sourceName) {
                    extraWrappers[sourceName] = children[0].sourceName;
                }
            } catch { /* Not a single-child frame scene or unavailable. */ }
        }
        obsBordersService.syncSlotPresentations?.(afterSlots || [], Object.keys(extraWrappers).length ? extraWrappers : null);
        const borderState = obsBordersService.getState?.() || {};
        const assignments = borderState.assignments || {};
        const frameSlotWrappers = borderState.frameSlotWrappers || {};
        const wrapsChangedScene = wrapperName => {
            const visited = new Set([wrapperName]);
            let childName = frameSlotWrappers[wrapperName];
            while (childName && !visited.has(childName)) {
                if (changedScenes.has(childName)) return true;
                visited.add(childName);
                childName = frameSlotWrappers[childName];
            }
            return false;
        };
        const targets = new Set();
        for (const [sourceName, assignment] of Object.entries(assignments)) {
            if (!hasActiveBorderAssignment(assignment)) continue;
            if (changedScenes.has(sourceName) || wrapsChangedScene(sourceName)) {
                targets.add(sourceName);
            }
        }
        if (!targets.size) return { nudgedTargets: new Set(), borderState };
        const syncRevision = Date.now();
        const nudgedList = await Promise.all([...targets].map(async (sourceName) => {
            try {
                await obsService.callRequest('SetSourceFilterSettings', {
                    sourceName,
                    filterName: 'StreamPulse Border',
                    filterSettings: { sync_revision: syncRevision },
                    overlay: true
                });
                return sourceName;
            } catch {
                return null;
            }
        }));
        return { nudgedTargets: new Set(nudgedList.filter(Boolean)), borderState };
    }

    /**
     * Applies slot transitions in lockstep with StreamPulse Border's master_alpha fade:
     * - Showing/swapping sources enables the target visual source FIRST (while border alpha is 0 if previously hidden),
     *   then nudges the border to fade video + border in together.
     * - Hiding a bordered slot nudges the border FIRST (fading video + border out together over 300ms) and cuts audio
     *   immediately, then disables the child visual source once the frame has reached 0% alpha. Bare slots hide immediately.
     */
    async function applySlotTransitions(beforeSlots, steps, {
        persist = true,
        skipAudio = false,
        fallbackSlot = null,
        preinspectedSlots = null
    } = {}) {
        const seqBySlot = new Map();
        const immediateSteps = [];
        const hidingSteps = [];

        for (const step of steps) {
            const targetSlot = beforeSlots.find(s => s.id === step.slotId) || fallbackSlot;
            if (!targetSlot) continue;
            const seq = cancelAndBumpSlotSeq(targetSlot.id);
            seqBySlot.set(targetSlot.id, seq);
            const clean = step.sourceName === '' ? '' : String(step.sourceName || '').trim();
            const nextEmptyMode = step.emptyMode === 'standby' ? 'standby' : 'hidden';
            const isHidingVisible = clean === '' && nextEmptyMode === 'hidden' && effectiveSlotSource(targetSlot) !== '';
            if (isHidingVisible) {
                hidingSteps.push({ step: { ...step, sourceName: clean, emptyMode: nextEmptyMode }, targetSlot, seq });
            } else {
                immediateSteps.push({ step: { ...step, sourceName: clean, emptyMode: nextEmptyMode }, targetSlot, seq });
            }
        }

        for (const { step, targetSlot } of immediateSteps) {
            await applySingleSlotInObs(targetSlot, step.sourceName, step.emptyMode, preinspectedSlots?.get(targetSlot.id) || null);
        }

        const inspectedHiding = new Map();
        for (const { targetSlot } of hidingSteps) {
            const inspected = preinspectedSlots?.get(targetSlot.id) || await inspectSlot(targetSlot);
            inspectedHiding.set(targetSlot.id, inspected);
            await syncSlotLinkedAudioInObs(targetSlot, inspected.children, '');
        }

        let updatedSlots;
        let nextState;
        const persistableSteps = steps.filter(s => beforeSlots.some(existing => existing.id === s.slotId));
        if (persist && persistableSteps.length) {
            const res = obsLayoutService.setSourceSlotSelections(persistableSteps);
            updatedSlots = res.updatedSlots;
            nextState = res.state;
        } else {
            updatedSlots = steps.map(step => {
                const targetSlot = beforeSlots.find(s => s.id === step.slotId) || fallbackSlot;
                return { ...targetSlot, selectedSource: step.sourceName, emptyMode: step.emptyMode || 'hidden' };
            });
            nextState = obsLayoutService.getState();
        }

        const afterSlots = nextState.sourceSlots || updatedSlots;
        const [{ nudgedTargets, borderState }, audioChanges] = await Promise.all([
            nudgeSlotBorderFilters(beforeSlots, afterSlots),
            skipAudio ? Promise.resolve([]) : applyAudioMutePlan(afterSlots)
        ]);

        if (hidingSteps.length) {
            const deferred = [];
            for (const entry of hidingSteps) {
                if (slotTransitionSeq.get(entry.targetSlot.id) !== entry.seq) continue;
                if (slotHasNudgedBorder(entry.targetSlot, nudgedTargets, borderState)) {
                    deferred.push(entry);
                } else {
                    await disableSlotVisualsInObs(entry.targetSlot, inspectedHiding.get(entry.targetSlot.id));
                }
            }
            if (deferred.length) {
                await waitForSlotHideFade(deferred.map(e => e.targetSlot.id), seqBySlot);
                for (const entry of deferred) {
                    if (slotTransitionSeq.get(entry.targetSlot.id) !== entry.seq) continue;
                    const liveSlot = (obsLayoutService.getState().sourceSlots || []).find(s => s.id === entry.targetSlot.id);
                    if (liveSlot && (liveSlot.selectedSource !== '' || (liveSlot.emptyMode || 'hidden') !== 'hidden')) continue;
                    await disableSlotVisualsInObs(entry.targetSlot);
                }
            }
        }

        return { updatedSlots, audioChanges, state: nextState };
    }

    async function selectSlotSource(slot, sourceName, { persist = true, skipConflict = false, skipAudio = false, emptyMode = 'hidden' } = {}) {
        const currentState = obsLayoutService.getState();
        const allSlots = currentState.sourceSlots || [];
        const allPools = currentState.sourcePools || [];
        const slotInState = allSlots.find(s => s.id === slot.id);
        const plan = slotInState
            ? resolveSlotSelectionPlan(allSlots, slot.id, sourceName, { pools: allPools, skipConflict })
            : [{ slotId: slot.id, sourceName: sourceName === '' ? '' : String(sourceName || '').trim() }];
        if (emptyMode === 'standby' && plan[0].sourceName === '') plan[0].emptyMode = 'standby';

        const { updatedSlots, audioChanges, state: nextState } = await applySlotTransitions(allSlots, plan, {
            persist: Boolean(persist && slotInState),
            skipAudio,
            fallbackSlot: slot
        });
        const primarySlot = updatedSlots.find(s => s.id === slot.id) || updatedSlots[0];
        return {
            sourceSlot: primarySlot,
            updatedSlots,
            audioChanges,
            state: nextState
        };
    }

    function validateSlotSelections(selections) {
        if (!Array.isArray(selections)) throw new Error('Layout slot selections must be an array');
        const allSlots = obsLayoutService.getState().sourceSlots || [];
        const seenSlotIds = new Set();
        const updates = selections.map(selection => {
            const slotId = String(selection?.slotId || '').trim();
            if (!slotId) throw new Error('Layout slot selection is missing a slot ID');
            if (seenSlotIds.has(slotId)) throw new Error(`Layout contains duplicate selections for source slot "${slotId}"`);
            seenSlotIds.add(slotId);
            const slot = allSlots.find(candidate => candidate.id === slotId);
            if (!slot) throw new Error(`Layout references missing source slot "${slotId}"`);
            if (typeof selection.sourceName !== 'string') {
                throw new Error(`Layout selection for slot "${slot.name}" is missing a source name`);
            }
            const sourceName = selection.sourceName.trim();
            if (sourceName && !slot.sources.some(source => source.sourceName === sourceName)) {
                throw new Error(`Source "${sourceName}" is not configured for slot "${slot.name}"`);
            }
            return {
                slotId,
                sourceName,
                emptyMode: selection.emptyMode === 'standby' ? 'standby' : 'hidden',
                ...(typeof selection.audioMuted === 'boolean' ? { audioMuted: selection.audioMuted } : {})
            };
        });
        return { allSlots, updates };
    }

    async function selectSlotSources(selections, { skipAudio = false } = {}) {
        if (!Array.isArray(selections) || !selections.length) {
            return { updatedSlots: [], audioChanges: [], state: obsLayoutService.getState() };
        }
        const { allSlots, updates } = validateSlotSelections(selections);
        const preinspectedSlots = new Map();
        for (const update of updates) {
            const slot = allSlots.find(candidate => candidate.id === update.slotId);
            preinspectedSlots.set(slot.id, await inspectSlot(slot));
        }
        return applySlotTransitions(allSlots, updates, { persist: true, skipAudio, preinspectedSlots });
    }

    async function resolveSharedFrame(slot, profileId, scenes) {
        const assignments = obsBordersService?.getState?.().assignments || {};
        for (const name of scenes) {
            if (!/^Frame: .* \(sp-[a-f0-9]{12}(?:-\d+)?\)$/.test(name)) continue;
            const assignment = assignments[name];
            if ((assignment?.defaultProfileId || 'none') !== profileId
                || Object.keys(assignment?.sceneOverrides || {}).length) continue;
            const items = (await obsService.callRequest('GetSceneItemList', { sceneName: name }))?.sceneItems || [];
            if (items.length === 1 && items[0].sourceName === slot.slotScene) return name;
        }
        const key = createHash('sha256').update(JSON.stringify([slot.id, profileId])).digest('hex').slice(0, 12);
        const label = `Frame: ${slot.name} [${profileId}]`;
        let index = 1;
        let name;
        do {
            const suffix = ` (sp-${key}${index === 1 ? '' : `-${index}`})`;
            name = label.slice(0, 120 - suffix.length) + suffix;
            index++;
        } while (scenes.includes(name));
        return name;
    }

    async function placeSlotInScene({ slot, sceneName, mode = 'bare', frameSceneName = '', borderProfileId = '' }) {
        const hostScene = String(sceneName || '').trim();
        if (!hostScene) throw new Error('Select a host scene first');
        const scenes = await listObsScenes();
        if (!scenes.includes(hostScene)) throw new Error(`Host scene "${hostScene}" does not exist in OBS`);
        if (hostScene === slot.slotScene) throw new Error('Cannot place a slot inside its own slot scene');

        let placedSourceName = slot.slotScene;
        let wrapperCreated = false;
        let borderApplied = false;

        if (mode === 'bordered') {
            const profileId = String(borderProfileId || 'none').trim() || 'none';
            const wrapperName = frameSceneName
                ? String(frameSceneName).trim().slice(0, 120)
                : await resolveSharedFrame(slot, profileId, scenes);
            if (!wrapperName || wrapperName === hostScene || wrapperName === slot.slotScene) {
                throw new Error('Provide a unique frame scene name');
            }
            const createdRes = await ensureSceneExists(wrapperName);
            wrapperCreated = createdRes.created;
            const wrapperItems = (await obsService.callRequest('GetSceneItemList', { sceneName: wrapperName }))?.sceneItems || [];
            if (!wrapperItems.some(item => item.sourceName === slot.slotScene)) {
                const createdItem = await obsService.callRequest('CreateSceneItem', {
                    sceneName: wrapperName,
                    sourceName: slot.slotScene,
                    sceneItemEnabled: true
                });
                if (Number.isInteger(createdItem?.sceneItemId)) {
                    await obsService.callRequest('SetSceneItemTransform', {
                        sceneName: wrapperName,
                        sceneItemId: createdItem.sceneItemId,
                        sceneItemTransform: slotTransform(slot, { fit: 'fill', zoom: 1, panX: 0, panY: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 })
                    }).catch(() => {});
                }
            }
            if (obsBordersService) {
                obsBordersService.registerFrameSlotWrapper?.(wrapperName, slot.slotScene);
            }
            if (profileId !== 'none' && obsBordersService) {
                obsBordersService.setSourceAssignment({
                    sourceName: wrapperName,
                    sceneName: '',
                    profileId
                });
                const fl = await obsService.callRequest('GetSourceFilterList', { sourceName: wrapperName }).catch(() => ({ filters: [] }));
                const hasBorder = (fl?.filters || []).some(f => f.filterKind === 'streampulse_border_filter' || f.filterName === 'StreamPulse Border');
                const borderFilterSettings = {
                    profile_id: 'auto',
                    respect_scene_rules: true,
                    sync_revision: Date.now()
                };
                if (!hasBorder) {
                    await obsService.callRequest('CreateSourceFilter', {
                        sourceName: wrapperName,
                        filterName: 'StreamPulse Border',
                        filterKind: 'streampulse_border_filter',
                        filterSettings: borderFilterSettings
                    });
                } else {
                    await obsService.callRequest('SetSourceFilterSettings', {
                        sourceName: wrapperName,
                        filterName: 'StreamPulse Border',
                        filterSettings: borderFilterSettings,
                        overlay: true
                    });
                    await obsService.callRequest('SetSourceFilterEnabled', {
                        sourceName: wrapperName,
                        filterName: 'StreamPulse Border',
                        filterEnabled: true
                    }).catch(() => {});
                }
                borderApplied = true;
            }
            placedSourceName = wrapperName;
        }

        const hostItems = (await obsService.callRequest('GetSceneItemList', { sceneName: hostScene }))?.sceneItems || [];
        const existingHost = hostItems.find(item => item.sourceName === placedSourceName);
        let sceneItemId = existingHost?.sceneItemId ?? null;
        let alreadyPlaced = Boolean(existingHost);
        if (!existingHost) {
            const added = await obsService.callRequest('CreateSceneItem', {
                sceneName: hostScene,
                sourceName: placedSourceName,
                sceneItemEnabled: true
            });
            sceneItemId = added?.sceneItemId ?? null;
            if (Number.isInteger(sceneItemId)) {
                await obsService.callRequest('SetSceneItemTransform', {
                    sceneName: hostScene,
                    sceneItemId,
                    sceneItemTransform: {
                        positionX: 0,
                        positionY: 0,
                        alignment: 5,
                        boundsType: 'OBS_BOUNDS_SCALE_INNER',
                        boundsAlignment: 0,
                        boundsWidth: Math.max(8, Math.round(Number(slot.width) || 1920)),
                        boundsHeight: Math.max(8, Math.round(Number(slot.height) || 1080))
                    }
                }).catch(() => {});
            }
        }
        return {
            hostScene,
            placedSourceName,
            sceneItemId,
            alreadyPlaced,
            wrapperCreated,
            borderApplied
        };
    }

    async function handleRoutes(req, res, url, pathname) {
        if (!pathname.startsWith('/api/obs-layout/source-slots')
            && !pathname.startsWith('/api/obs-layout/source-pools')
            && !pathname.startsWith('/api/obs-layout/scene-audio-rules')
            && !pathname.startsWith('/api/obs-layout/source-slot-presets')) {
            return false;
        }

        // --- SCENE AUDIO RULES (non-slot scenes) ---
        if (pathname === '/api/obs-layout/scene-audio-rules' && req.method === 'GET') {
            sendJson(res, { sceneAudioRules: obsLayoutService.getState().sceneAudioRules || [] });
            return true;
        }
        if (pathname === '/api/obs-layout/scene-audio-rules' && req.method === 'POST') {
            const body = JSON.parse(await readRequestBody(req, 64 * 1024) || '{}');
            const previous = (obsLayoutService.getState().sceneAudioRules || []).find(rule => rule.id === body.id);
            const result = obsLayoutService.saveSceneAudioRule(body, body.id || '');
            if (result.sceneAudioRule.enabled === false && previous?.enabled !== false && result.sceneAudioRule.restoreOnExit !== false) {
                pendingSceneRuleRestores.set(result.sceneAudioRule.id, previous || result.sceneAudioRule);
            } else if (result.sceneAudioRule.enabled !== false) {
                pendingSceneRuleRestores.delete(result.sceneAudioRule.id);
            }
            let audioChanges = [];
            if (body.syncObs !== false && isObsReady()) {
                audioChanges = await applyAudioMutePlan(result.state.sourceSlots || []);
            }
            sendJson(res, { ok: true, ...result, audioChanges });
            return true;
        }
        if (pathname === '/api/obs-layout/scene-audio-rules' && req.method === 'DELETE') {
            const id = String(url.searchParams.get('id') || '').trim();
            if (!id) { sendError(res, 'Missing scene audio rule id', 400); return true; }
            const removedRule = (obsLayoutService.getState().sceneAudioRules || []).find(rule => rule.id === id);
            const state = obsLayoutService.deleteSceneAudioRule(id);
            if (removedRule && removedRule.restoreOnExit !== false) {
                pendingSceneRuleRestores.set(id, removedRule);
            }
            let audioChanges = [];
            if (isObsReady()) audioChanges = await applyAudioMutePlan(state.sourceSlots || []);
            sendJson(res, { ok: true, state, audioChanges });
            return true;
        }
        if (pathname === '/api/obs-layout/scene-audio-rules/toggle' && ['GET', 'POST'].includes(req.method)) {
            const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 16 * 1024) || '{}') : {
                id: url.searchParams.get('id'),
                enabled: url.searchParams.get('enabled'),
                mode: url.searchParams.get('mode')
            };
            const id = String(body.id || '').trim();
            if (!id) { sendError(res, 'Missing scene audio rule id', 400); return true; }
            const rule = (obsLayoutService.getState().sceneAudioRules || []).find(r => r.id === id);
            if (!rule) { sendError(res, 'Scene audio rule not found', 404); return true; }
            const mode = String(body.mode || '').trim().toLowerCase();
            let nextEnabled = !rule.enabled;
            if (mode === 'enable' || mode === 'on') nextEnabled = true;
            else if (mode === 'disable' || mode === 'off') nextEnabled = false;
            else if (body.enabled !== undefined && body.enabled !== null && body.enabled !== '') {
                nextEnabled = body.enabled === true || body.enabled === 'true' || body.enabled === '1' || body.enabled === 1;
            }
            const result = obsLayoutService.saveSceneAudioRule({ ...rule, enabled: nextEnabled }, rule.id);
            if (nextEnabled) pendingSceneRuleRestores.delete(id);
            else if (rule.restoreOnExit !== false) pendingSceneRuleRestores.set(id, rule);
            let audioChanges = [];
            if (isObsReady()) audioChanges = await applyAudioMutePlan(result.state.sourceSlots || []);
            sendJson(res, { ok: true, ...result, audioChanges });
            return true;
        }

        // --- SOURCE SLOT ROUTING PRESETS ---
        if (pathname === '/api/obs-layout/source-slot-presets' && req.method === 'GET') {
            sendJson(res, { sourceSlotPresets: obsLayoutService.getState().sourceSlotPresets || [] });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slot-presets' && req.method === 'POST') {
            const body = JSON.parse(await readRequestBody(req, 64 * 1024) || '{}');
            const result = obsLayoutService.saveSourceSlotPreset(body, body.id || '');
            sendJson(res, { ok: true, ...result });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slot-presets/apply' && ['GET', 'POST'].includes(req.method)) {
            if (!isObsReady()) { sendError(res, 'OBS WebSocket is not connected', 503); return true; }
            const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 16 * 1024) || '{}') : {
                id: url.searchParams.get('id'),
                skipAudio: url.searchParams.get('skipAudio') === '1'
            };
            const st = obsLayoutService.getState();
            const preset = (st.sourceSlotPresets || []).find(p => p.id === body.id);
            if (!preset) { sendError(res, 'Slot routing preset not found', 404); return true; }
            const allSlots = st.sourceSlots || [];
            const validUpdates = [];
            const skipped = [];
            for (const entry of (preset.assignments || [])) {
                const slot = allSlots.find(s => s.id === entry.slotId);
                if (!slot) { skipped.push({ ...entry, reason: 'Slot no longer exists' }); continue; }
                const targetSrc = entry.sourceName === '' ? '' : String(entry.sourceName || '').trim();
                if (targetSrc !== '' && !slot.sources.some(s => s.sourceName === targetSrc)) {
                    skipped.push({ ...entry, reason: `Source "${targetSrc}" not in slot "${slot.name}"` });
                    continue;
                }
                validUpdates.push({
                    slotId: slot.id,
                    sourceName: targetSrc,
                    emptyMode: entry.emptyMode || 'hidden',
                    audioMuted: Boolean(entry.audioMuted)
                });
            }
            const { updatedSlots, audioChanges, state: nextState } = validUpdates.length
                ? await applySlotTransitions(allSlots, validUpdates, { persist: true, skipAudio: Boolean(body.skipAudio) })
                : { updatedSlots: [], audioChanges: [], state: obsLayoutService.getState() };
            sendJson(res, { ok: true, preset, updatedSlots, skipped, audioChanges, state: nextState });
            return true;
        }
        const presetMatch = pathname.match(/^\/api\/obs-layout\/source-slot-presets\/([a-z0-9_-]{1,60})$/i);
        if (presetMatch && req.method === 'DELETE') {
            const state = obsLayoutService.deleteSourceSlotPreset(presetMatch[1]);
            sendJson(res, { ok: true, state });
            return true;
        }

        // --- SOURCE POOLS ---
        if (pathname === '/api/obs-layout/source-pools' && req.method === 'GET') {
            sendJson(res, { sourcePools: obsLayoutService.getState().sourcePools || [] });
            return true;
        }
        if (pathname === '/api/obs-layout/source-pools' && req.method === 'POST') {
            const body = JSON.parse(await readRequestBody(req, 64 * 1024) || '{}');
            const result = obsLayoutService.saveSourcePool(body, body.id || '');
            pendingDeletedPoolRestores.delete(result.sourcePool.id);
            const syncedSlots = [];
            let audioChanges = [];
            if (body.syncObs !== false && isObsReady()) {
                for (const slot of (result.state.sourceSlots || [])) {
                    if (slot.poolId !== result.sourcePool.id) continue;
                    try {
                        const syncRes = await ensureSlotSceneInObs(slot, { pruneRemoved: true });
                        await applySingleSlotInObs(slot, slot.selectedSource);
                        syncedSlots.push({ slotId: slot.id, slotScene: slot.slotScene, ...syncRes });
                    } catch (error) {
                        syncedSlots.push({ slotId: slot.id, slotScene: slot.slotScene, error: error.message });
                    }
                }
                audioChanges = await applyAudioMutePlan(result.state.sourceSlots || []);
            }
            sendJson(res, { ok: true, ...result, syncedSlots, audioChanges });
            return true;
        }
        if (pathname === '/api/obs-layout/source-pools/toggle-source' && ['GET', 'POST'].includes(req.method)) {
            const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 16 * 1024) || '{}') : {
                poolId: url.searchParams.get('poolId') || url.searchParams.get('id'),
                sourceName: url.searchParams.get('sourceName') || url.searchParams.get('source'),
                disabled: url.searchParams.get('disabled'),
                enabled: url.searchParams.get('enabled'),
                mode: url.searchParams.get('mode')
            };
            const poolId = String(body.poolId || body.id || '').trim();
            const sourceName = String(body.sourceName || body.source || '').trim();
            if (!poolId) { sendError(res, 'Missing poolId', 400); return true; }
            if (!sourceName) { sendError(res, 'Missing sourceName', 400); return true; }
            const pool = (obsLayoutService.getState().sourcePools || []).find(p => p.id === poolId);
            if (!pool) { sendError(res, 'Source pool not found', 404); return true; }
            const targetIdx = (pool.sources || []).findIndex(s => s.sourceName === sourceName);
            if (targetIdx < 0) { sendError(res, `"${sourceName}" is not in pool "${pool.name}"`, 404); return true; }
            const currentDisabled = Boolean(pool.sources[targetIdx].disabled);
            const mode = String(body.mode || '').trim().toLowerCase();
            let nextDisabled = !currentDisabled;
            if (mode === 'disable' || mode === 'disabled' || mode === 'off') nextDisabled = true;
            else if (mode === 'enable' || mode === 'enabled' || mode === 'on') nextDisabled = false;
            else if (body.disabled !== undefined && body.disabled !== null && body.disabled !== '') {
                nextDisabled = body.disabled === true || body.disabled === 'true' || body.disabled === '1' || body.disabled === 1;
            } else if (body.enabled !== undefined && body.enabled !== null && body.enabled !== '') {
                const en = body.enabled === true || body.enabled === 'true' || body.enabled === '1' || body.enabled === 1;
                nextDisabled = !en;
            }
            const nextSources = pool.sources.map((src, idx) => idx === targetIdx ? { ...src, disabled: nextDisabled } : src);
            const result = obsLayoutService.saveSourcePool({ ...pool, sources: nextSources }, pool.id);
            sendJson(res, {
                ok: true,
                poolId: pool.id,
                sourceName,
                disabled: nextDisabled,
                enabled: !nextDisabled,
                ...result
            });
            return true;
        }
        const poolMatch = pathname.match(/^\/api\/obs-layout\/source-pools\/([a-z0-9_-]{1,60})$/i);
        if (poolMatch && req.method === 'DELETE') {
            const removedPool = (obsLayoutService.getState().sourcePools || []).find(pool => pool.id === poolMatch[1]);
            const state = obsLayoutService.deleteSourcePool(poolMatch[1]);
            let audioChanges = [];
            if (removedPool?.restoreExclusiveAudio) {
                pendingDeletedPoolRestores.set(removedPool.id, removedPool);
            }
            if (isObsReady()) audioChanges = await applyAudioMutePlan(state.sourceSlots || []);
            sendJson(res, { ok: true, state, audioChanges });
            return true;
        }

        // --- SOURCE SLOTS ---
        const slots = obsLayoutService.getState().sourceSlots || [];
        if (pathname === '/api/obs-layout/source-slots' && req.method === 'GET') {
            const st = obsLayoutService.getState();
            sendJson(res, {
                sourceSlots: st.sourceSlots || [],
                sourcePools: st.sourcePools || [],
                sourceSlotPresets: st.sourceSlotPresets || []
            });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots/reorder' && req.method === 'POST') {
            const body = JSON.parse(await readRequestBody(req, 32 * 1024) || '{}');
            const state = obsLayoutService.reorderSourceSlots(body.ids);
            sendJson(res, { ok: true, state });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots/audio' && ['GET', 'POST'].includes(req.method)) {
            const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 16 * 1024) || '{}') : {
                id: url.searchParams.get('id') || url.searchParams.get('slotId'),
                mode: url.searchParams.get('mode'),
                muted: url.searchParams.get('muted') ?? url.searchParams.get('audioMuted'),
                scene: url.searchParams.get('scene') || url.searchParams.get('sceneName') || '',
                sceneMuted: url.searchParams.get('sceneMuted') ?? url.searchParams.get('pip')
            };
            const id = String(body.id || body.slotId || '').trim();
            if (!id) { sendError(res, 'Missing slot ID', 400); return true; }
            const slot = slots.find(candidate => candidate.id === id);
            if (!slot) { sendError(res, 'Source slot not found', 404); return true; }

            const parseToggleBool = (val, current) => {
                if (val === undefined || val === null || val === '') return undefined;
                if (typeof val === 'boolean') return val;
                const clean = String(val).trim().toLowerCase();
                if (clean === 'toggle') return !current;
                if (['1', 'true', 'yes', 'on', 'mute', 'muted'].includes(clean)) return true;
                if (['0', 'false', 'no', 'off', 'unmute', 'unmuted'].includes(clean)) return false;
                return undefined;
            };

            const nextMuted = parseToggleBool(body.mode ?? body.muted ?? body.audioMuted, Boolean(slot.audioMuted));
            let nextMutedScenes;
            if (Array.isArray(body.mutedScenes)) {
                nextMutedScenes = body.mutedScenes;
            } else if (body.scene) {
                const targetScene = String(body.scene).trim();
                const currentSet = new Set(Array.isArray(slot.mutedScenes) ? slot.mutedScenes : []);
                const wantSceneMuted = parseToggleBool(body.sceneMuted ?? 'toggle', currentSet.has(targetScene));
                if (wantSceneMuted) currentSet.add(targetScene);
                else if (wantSceneMuted === false) currentSet.delete(targetScene);
                nextMutedScenes = [...currentSet];
            }

            const result = obsLayoutService.setSourceSlotAudio(slot.id, {
                ...(typeof nextMuted === 'boolean' ? { audioMuted: nextMuted } : {}),
                ...(Array.isArray(nextMutedScenes) ? { mutedScenes: nextMutedScenes } : {})
            });
            if (nextMuted === false) {
                const liveScene = String(obsService.getStatus?.()?.currentProgramScene || '').trim();
                if (liveScene) {
                    pipOverrideScene = liveScene;
                    pipOverrideSlotIds.add(slot.id);
                }
            } else if (nextMuted === true) {
                pipOverrideSlotIds.delete(slot.id);
            }
            const audioChanges = isObsReady() ? await applyAudioMutePlan(result.state.sourceSlots || []) : [];
            sendJson(res, { ok: true, ...result, audioChanges });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots/thumbnails' && ['GET', 'POST'].includes(req.method)) {
            if (!isObsReady()) { sendError(res, 'OBS WebSocket is not connected', 503); return true; }
            const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 16 * 1024) || '{}') : {};
            const rawSources = req.method === 'POST' && Array.isArray(body.sources)
                ? body.sources
                : String(url.searchParams.get('sources') || '').split(',');
            const requested = [...new Set(rawSources.map(s => String(s || '').trim()).filter(Boolean))].slice(0, 16);
            const width = Math.max(96, Math.min(480, Math.round(Number(body.width ?? url.searchParams.get('width') ?? 240) || 240)));
            const now = Date.now();
            const thumbnails = {};
            await Promise.all(requested.map(async sourceName => {
                const cacheKey = `${sourceName}::${width}`;
                const cached = thumbnailCache.get(cacheKey);
                if (cached && now - cached.at < THUMB_TTL_MS) {
                    thumbnails[sourceName] = cached.dataUrl;
                    return;
                }
                try {
                    const shot = await obsService.callRequest('GetSourceScreenshot', {
                        sourceName,
                        imageFormat: 'jpeg',
                        imageWidth: width,
                        imageCompressionQuality: 65
                    });
                    const img = typeof shot?.imageData === 'string' && shot.imageData ? shot.imageData : null;
                    if (img) {
                        const dataUrl = img.startsWith('data:') ? img : `data:image/jpeg;base64,${img}`;
                        if (!thumbnailCache.has(cacheKey) && thumbnailCache.size >= THUMB_MAX_ENTRIES) {
                            thumbnailCache.delete(thumbnailCache.keys().next().value);
                        }
                        thumbnailCache.set(cacheKey, { dataUrl, at: now });
                        thumbnails[sourceName] = dataUrl;
                    }
                } catch { /* Source may be offline or screenshot unsupported. */ }
            }));
            sendJson(res, { ok: true, thumbnails, cachedAt: now });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots/obs-catalog' && req.method === 'GET') {
            if (!isObsReady()) { sendError(res, 'OBS WebSocket is not connected', 503); return true; }
            const [scenesRes, inputsRes, globalAudio] = await Promise.all([
                obsService.callRequest('GetSceneList'),
                obsService.callRequest('GetInputList'),
                listGlobalAudioInputs()
            ]);
            const scenes = Array.isArray(scenesRes?.scenes)
                ? scenesRes.scenes.map(s => s.sceneName).filter(Boolean)
                : [];
            const currentProgramScene = String(scenesRes?.currentProgramSceneName || obsService.getStatus?.()?.currentProgramScene || '').trim();
            const inputs = Array.isArray(inputsRes?.inputs)
                ? inputsRes.inputs.map(inp => ({
                    inputName: String(inp.inputName || '').trim(),
                    inputKind: String(inp.inputKind || inp.unversionedInputKind || '').trim(),
                    isAudio: isAudioOnlyInputKind(inp.inputKind || inp.unversionedInputKind)
                })).filter(inp => inp.inputName)
                : [];

            const sceneSet = new Set(scenes);
            const slotSceneSet = new Set(slots.map(s => s.slotScene));
            const nonSlotScenes = scenes.filter(sc => !slotSceneSet.has(sc));

            // Inspect slot scenes, all other OBS scenes (detects both "Frame: ..." and custom-named wrappers), and linked audio mutes
            const linkedAudioNames = new Set();
            for (const p of (obsLayoutService.getState().sourcePools || [])) {
                for (const src of (p.sources || [])) (src.audioSources || []).forEach(a => a && linkedAudioNames.add(a));
            }
            for (const sl of slots) {
                for (const src of (sl.sources || [])) (src.audioSources || []).forEach(a => a && linkedAudioNames.add(a));
            }

            const [slotItemsList, nonSlotItemsList, audioMuteEntries] = await Promise.all([
                Promise.all(slots.map(async sl => {
                    if (!sceneSet.has(sl.slotScene)) return [sl.id, null];
                    try {
                        const r = await obsService.callRequest('GetSceneItemList', { sceneName: sl.slotScene });
                        return [sl.id, Array.isArray(r?.sceneItems) ? r.sceneItems : []];
                    } catch {
                        return [sl.id, null];
                    }
                })),
                Promise.all(nonSlotScenes.map(async sc => {
                    try {
                        const r = await obsService.callRequest('GetSceneItemList', { sceneName: sc });
                        return [sc, Array.isArray(r?.sceneItems) ? r.sceneItems : []];
                    } catch {
                        return [sc, []];
                    }
                })),
                Promise.all([...linkedAudioNames].map(async name => {
                    try {
                        const r = await obsService.callRequest('GetInputMute', { inputName: name });
                        return [name, Boolean(r?.inputMuted)];
                    } catch {
                        return [name, null];
                    }
                }))
            ]);

            const slotItemsMap = new Map(slotItemsList);
            const nonSlotRawItemsMap = new Map(nonSlotItemsList);
            const nonSlotNameItemsList = nonSlotItemsList.map(([sc, items]) => [sc, items.map(i => i.sourceName)]);
            const sceneChildrenMap = new Map(nonSlotNameItemsList);
            // Identify wrapper scenes: either "Frame: *" or any non-slot scene that wraps a slotScene AND is nested inside another scene
            const nestedReferenceCount = new Map();
            for (const [, children] of nonSlotNameItemsList) {
                for (const childName of children) {
                    if (sceneChildrenMap.has(childName)) {
                        nestedReferenceCount.set(childName, (nestedReferenceCount.get(childName) || 0) + 1);
                    }
                }
            }
            const wrapperSceneSet = new Set();
            for (const [sc, children] of nonSlotNameItemsList) {
                const wrapsAnySlot = children.some(c => slotSceneSet.has(c));
                if (sc.startsWith('Frame: ') || (wrapsAnySlot && (nestedReferenceCount.get(sc) || 0) > 0)) {
                    wrapperSceneSet.add(sc);
                }
            }
            const hostItemsList = nonSlotNameItemsList.filter(([sc]) => !sc.startsWith('Slot: ') && !wrapperSceneSet.has(sc));

            // Walk active (enabled) nested scenes inside currentProgramScene so UI reflects nested PiP mutes
            const activeProgramSceneSet = new Set();
            if (currentProgramScene) {
                activeProgramSceneSet.add(currentProgramScene);
                const queue = [currentProgramScene];
                while (queue.length) {
                    const sc = queue.shift();
                    const rawList = nonSlotRawItemsMap.get(sc) || [];
                    for (const item of rawList) {
                        if (item.sceneItemEnabled === false) continue;
                        const childName = String(item.sourceName || '').trim();
                        if (!childName || !sceneSet.has(childName) || activeProgramSceneSet.has(childName)) continue;
                        activeProgramSceneSet.add(childName);
                        queue.push(childName);
                    }
                }
            }

            const audioMutes = Object.fromEntries(audioMuteEntries.filter(([, v]) => v !== null));
            const borderAssignments = obsBordersService?.getState?.()?.assignments || {};
            const slotSync = {};

            for (const sl of slots) {
                const rawItems = slotItemsMap.get(sl.id);
                const sceneExists = sceneSet.has(sl.slotScene) && rawItems !== null;
                const obsSources = sceneExists ? rawItems.map(i => i.sourceName) : [];
                const obsSourceSet = new Set(obsSources);
                const visualNames = slotInputs(sl).map(s => s.sourceName);
                const visualSet = new Set(visualNames);
                const linkedAudioNames = slotLinkedAudioInputs(sl);
                const expectedSceneAudio = linkedAudioNames.filter(name => !globalAudio.has(name));
                const configuredSet = new Set([...visualNames, ...linkedAudioNames]);
                const obsVisibleSources = sceneExists
                    ? rawItems.filter(i => i.sceneItemEnabled !== false && visualSet.has(i.sourceName)).map(i => i.sourceName)
                    : [];
                const missingSources = [...visualNames, ...expectedSceneAudio].filter(n => !obsSourceSet.has(n));
                const extraSources = sceneExists ? obsSources.filter(n => !configuredSet.has(n)) : [];

                const placements = [];
                for (const [hostScene, hostSources] of hostItemsList) {
                    if (hostSources.includes(sl.slotScene)) {
                        placements.push({ sceneName: hostScene, mode: 'bare', sourceName: sl.slotScene });
                    }
                    for (const srcName of hostSources) {
                        if (!wrapperSceneSet.has(srcName)) continue;
                        const children = sceneChildrenMap.get(srcName) || [];
                        if (children.includes(sl.slotScene)) {
                            const assign = borderAssignments[srcName];
                            const profileId = assign?.sceneOverrides?.[hostScene] || assign?.defaultProfileId || '';
                            placements.push({ sceneName: hostScene, mode: 'bordered', sourceName: srcName, borderProfileId: profileId });
                        }
                    }
                }

                let status = 'in_sync';
                let detail = 'All inputs & active source match OBS';
                if (!sceneExists) {
                    status = 'missing_scene';
                    detail = `OBS scene "${sl.slotScene}" not found`;
                } else if (missingSources.length) {
                    status = 'missing_inputs';
                    detail = `Missing in OBS: ${missingSources.join(', ')}`;
                } else if (extraSources.length) {
                    status = 'extra_inputs';
                    detail = `Extra items in OBS: ${extraSources.join(', ')}`;
                } else if (effectiveSlotSource(sl) && (obsVisibleSources.length !== 1 || obsVisibleSources[0] !== effectiveSlotSource(sl))) {
                    status = 'active_mismatch';
                    detail = `OBS shows ${obsVisibleSources.length ? obsVisibleSources.join(', ') : 'nothing'} (expected ${effectiveSlotSource(sl)})`;
                } else if (!effectiveSlotSource(sl) && obsVisibleSources.length > 0) {
                    status = 'active_mismatch';
                    detail = `OBS shows ${obsVisibleSources.join(', ')} (expected ${sl.emptyMode === 'standby' ? 'Standby background' : 'Hidden'})`;
                }

                slotSync[sl.id] = {
                    status,
                    detail,
                    sceneExists,
                    obsSources,
                    obsVisibleSources,
                    missingSources,
                    extraSources,
                    placements
                };
            }

            sendJson(res, {
                connected: true,
                checkedAt: Date.now(),
                currentProgramScene,
                activeProgramScenes: [...activeProgramSceneSet],
                scenes,
                inputs,
                audioInputs: inputs.filter(i => i.isAudio).map(i => i.inputName),
                slotSync,
                audioMutes
            });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots/discover' && req.method === 'GET') {
            if (!isObsReady()) { sendError(res, 'OBS WebSocket is not connected', 503); return true; }
            const slotScene = String(url.searchParams.get('slotScene') || '').trim();
            const sceneName = String(url.searchParams.get('scene') || '').trim();
            const sceneItemIdParam = url.searchParams.get('sceneItemId');
            const sceneItemId = sceneItemIdParam !== null && sceneItemIdParam !== '' ? Number(sceneItemIdParam) : null;
            if (!slotScene) { sendError(res, 'Missing slot scene', 400); return true; }
            if (sceneName && Number.isInteger(sceneItemId)) {
                const hostItems = (await obsService.callRequest('GetSceneItemList', { sceneName }))?.sceneItems || [];
                const host = hostItems.find(item => item.sceneItemId === sceneItemId && item.sourceName === slotScene);
                if (!host) { sendError(res, 'Selected slot scene is no longer present in this scene', 409); return true; }
            }
            const children = (await obsService.callRequest('GetSceneItemList', { sceneName: slotScene }))?.sceneItems || [];
            sendJson(res, {
                sceneName, slotScene, sceneItemId,
                sources: children.map(child => ({ sourceName: child.sourceName, sceneItemId: child.sceneItemId, visible: child.sceneItemEnabled !== false }))
            });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots/provision' && req.method === 'POST') {
            const body = JSON.parse(await readRequestBody(req, 64 * 1024) || '{}');
            if (!isObsReady()) { sendError(res, 'OBS WebSocket is not connected', 503); return true; }
            const pools = obsLayoutService.getState().sourcePools || [];
            const linkedPool = body.poolId ? pools.find(p => p.id === body.poolId) : null;
            if (body.poolId && !linkedPool) { sendError(res, 'Referenced source pool not found', 404); return true; }
            const name = String(body.name || '').trim();
            const slotScene = String(body.slotScene || (name ? `Slot: ${name}` : '')).trim();
            const draftSources = Array.isArray(body.sources) && body.sources.length
                ? body.sources
                : (linkedPool ? linkedPool.sources : []);
            const slot = normalizeSourceSlot({
                ...body,
                name: name || slotScene,
                slotScene,
                poolId: linkedPool ? linkedPool.id : null,
                conflictMode: body.conflictMode || linkedPool?.conflictMode || 'swap',
                sources: draftSources
            });
            const obsProvision = await ensureSlotSceneInObs(slot);
            await applySingleSlotInObs(slot, slot.selectedSource);
            const saved = obsLayoutService.saveSourceSlot(slot, body.id || '');
            let placement = null;
            if (body.placeInScene) {
                placement = await placeSlotInScene({
                    slot: saved.sourceSlot,
                    sceneName: body.placeInScene,
                    mode: body.placementMode === 'bordered' ? 'bordered' : 'bare',
                    frameSceneName: body.frameSceneName || '',
                    borderProfileId: body.borderProfileId || ''
                });
            }
            const audioChanges = await applyAudioMutePlan(saved.state.sourceSlots || []);
            sendJson(res, { ok: true, ...saved, obsProvision, placement, audioChanges });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots/place' && req.method === 'POST') {
            const body = JSON.parse(await readRequestBody(req, 32 * 1024) || '{}');
            if (!isObsReady()) { sendError(res, 'OBS WebSocket is not connected', 503); return true; }
            const slot = slots.find(candidate => candidate.id === body.slotId || candidate.id === body.id);
            if (!slot) { sendError(res, 'Source slot not found', 404); return true; }
            const placement = await placeSlotInScene({
                slot,
                sceneName: body.sceneName,
                mode: body.mode === 'bordered' ? 'bordered' : 'bare',
                frameSceneName: body.frameSceneName || '',
                borderProfileId: body.borderProfileId || ''
            });
            sendJson(res, { ok: true, placement });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots/transition' && req.method === 'POST') {
            const body = JSON.parse(await readRequestBody(req, 16 * 1024) || '{}');
            const id = String(body.id || body.slotId || '').trim();
            if (!id) { sendError(res, 'Missing slot ID', 400); return true; }
            const result = obsLayoutService.setSourceSlotTransition(id, {
                showKind: body.showKind,
                showDurationMs: body.showDurationMs,
                showDir: body.showDir,
                hideKind: body.hideKind,
                hideDurationMs: body.hideDurationMs,
                hideDir: body.hideDir
            });
            sendJson(res, { ok: true, ...result });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots/sync-obs' && req.method === 'POST') {
            const body = JSON.parse(await readRequestBody(req, 16 * 1024) || '{}');
            if (!isObsReady()) { sendError(res, 'OBS WebSocket is not connected', 503); return true; }
            const slot = slots.find(candidate => candidate.id === body.id || candidate.id === body.slotId);
            if (!slot) { sendError(res, 'Source slot not found', 404); return true; }
            const obsProvision = await ensureSlotSceneInObs(slot, { pruneRemoved: true });
            await applySingleSlotInObs(slot, slot.selectedSource);
            const audioChanges = await applyAudioMutePlan(obsLayoutService.getState().sourceSlots || []);
            sendJson(res, { ok: true, slot, obsProvision, audioChanges });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots' && req.method === 'POST') {
            const body = JSON.parse(await readRequestBody(req, 64 * 1024) || '{}');
            if (!isObsReady()) { sendError(res, 'OBS WebSocket is not connected', 503); return true; }
            const previous = slots.find(candidate => candidate.id === body.id);
            const poolId = body.poolId === undefined ? previous?.poolId : body.poolId;
            const pool = (obsLayoutService.getState().sourcePools || []).find(candidate => candidate.id === poolId);
            if (poolId && !pool) throw new Error('Referenced source pool does not exist');
            const slot = normalizeSourceSlot({
                ...previous, ...body,
                conflictMode: pool?.conflictMode || body.conflictMode || previous?.conflictMode,
                sources: body.sources || (poolId === previous?.poolId ? previous?.sources : pool?.sources) || pool?.sources || previous?.sources
            });
            let obsProvision = null;
            if (body.syncObs) {
                obsProvision = await ensureSlotSceneInObs(slot, { pruneRemoved: true });
            } else {
                await inspectSlot(slot);
            }
            await applySingleSlotInObs(slot, slot.selectedSource);
            const result = obsLayoutService.saveSourceSlot(slot, body.id || '');
            await nudgeSlotBorderFilters(slots, result.state.sourceSlots || []);
            const audioChanges = await applyAudioMutePlan(result.state.sourceSlots || []);
            sendJson(res, { ok: true, ...result, obsProvision, audioChanges });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots/swap' && ['GET', 'POST'].includes(req.method)) {
            if (!isObsReady()) { sendError(res, 'OBS WebSocket is not connected', 503); return true; }
            const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 16 * 1024) || '{}') : {
                slotA: url.searchParams.get('slotA') || url.searchParams.get('a'),
                slotB: url.searchParams.get('slotB') || url.searchParams.get('b'),
                skipAudio: url.searchParams.get('skipAudio') === '1'
            };
            const idA = String(body.slotA || body.a || '').trim();
            const idB = String(body.slotB || body.b || '').trim();
            if (!idA || !idB || idA === idB) { sendError(res, 'Pick two different Source Slots to swap', 400); return true; }
            const slotA = slots.find(s => s.id === idA);
            const slotB = slots.find(s => s.id === idB);
            if (!slotA || !slotB) { sendError(res, 'One or both Source Slots were not found', 404); return true; }
            const nextA = slotB.selectedSource || '';
            const nextB = slotA.selectedSource || '';
            if (nextA !== '' && !slotA.sources.some(s => s.sourceName === nextA)) {
                sendError(res, `"${nextA}" is not configured in slot "${slotA.name}"`, 400);
                return true;
            }
            if (nextB !== '' && !slotB.sources.some(s => s.sourceName === nextB)) {
                sendError(res, `"${nextB}" is not configured in slot "${slotB.name}"`, 400);
                return true;
            }
            const { updatedSlots, audioChanges, state: nextState } = await applySlotTransitions(slots, [
                { slotId: slotA.id, sourceName: nextA, emptyMode: slotB.emptyMode || 'hidden' },
                { slotId: slotB.id, sourceName: nextB, emptyMode: slotA.emptyMode || 'hidden' }
            ], { persist: true, skipAudio: Boolean(body.skipAudio) });
            sendJson(res, { ok: true, swapped: [slotA.id, slotB.id], updatedSlots, audioChanges, state: nextState });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots/select' && ['GET', 'POST'].includes(req.method)) {
            if (!isObsReady()) { sendError(res, 'OBS WebSocket is not connected', 503); return true; }
            const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 16 * 1024) || '{}') : {
                id: url.searchParams.get('id'),
                sourceName: url.searchParams.get('sourceName') ?? url.searchParams.get('source') ?? '',
                emptyMode: url.searchParams.get('emptyMode') || 'hidden',
                toggle: url.searchParams.get('toggle') === '1' || url.searchParams.get('toggle') === 'true',
                skipConflict: url.searchParams.get('skipConflict') === '1',
                skipAudio: url.searchParams.get('skipAudio') === '1'
            };
            const slot = slots.find(candidate => candidate.id === body.id);
            if (!slot) { sendError(res, 'Source slot not found', 404); return true; }
            let targetSourceName = body.sourceName === '' ? '' : String(body.sourceName || '').trim();
            const requestedEmptyMode = body.emptyMode === 'standby' ? 'standby' : 'hidden';
            const shouldToggle = body.toggle === true || body.toggle === '1' || body.toggle === 'true';
            if (shouldToggle && targetSourceName === '' && slot.selectedSource === '' && (slot.emptyMode || 'hidden') === requestedEmptyMode) {
                const prev = slot.lastSelectedSource && slot.sources.some(s => s.sourceName === slot.lastSelectedSource && !s.disabled)
                    ? slot.lastSelectedSource
                    : (slot.sources.find(s => !s.disabled)?.sourceName || slot.sources[0]?.sourceName || '');
                targetSourceName = prev;
            }
            const result = await selectSlotSource(slot, targetSourceName, {
                skipConflict: Boolean(body.skipConflict),
                skipAudio: Boolean(body.skipAudio),
                emptyMode: requestedEmptyMode
            });
            sendJson(res, { ok: true, ...result });
            return true;
        }
        if (pathname === '/api/obs-layout/source-slots/cycle' && ['GET', 'POST'].includes(req.method)) {
            if (!isObsReady()) { sendError(res, 'OBS WebSocket is not connected', 503); return true; }
            const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 16 * 1024) || '{}') : {
                id: url.searchParams.get('id'),
                dir: url.searchParams.get('dir') || 'next',
                includeHidden: url.searchParams.get('includeHidden') === '1' || url.searchParams.get('includeHidden') === 'true',
                includeStandby: url.searchParams.get('includeStandby') === '1' || url.searchParams.get('includeStandby') === 'true',
                skipConflict: url.searchParams.get('skipConflict') === '1',
                skipAudio: url.searchParams.get('skipAudio') === '1'
            };
            const slot = slots.find(candidate => candidate.id === body.id || candidate.id === body.slotId);
            if (!slot) { sendError(res, 'Source slot not found', 404); return true; }
            const order = slot.sources.filter(s => !s.disabled).map(s => ({ sourceName: s.sourceName, emptyMode: 'hidden' }));
            if (body.includeHidden) order.push({ sourceName: '', emptyMode: 'hidden' });
            if (body.includeStandby) order.push({ sourceName: '', emptyMode: 'standby' });
            if (!order.length) { sendError(res, 'Slot has no enabled sources to cycle', 400); return true; }
            const curEmpty = slot.selectedSource === '' ? (slot.emptyMode === 'standby' ? 'standby' : 'hidden') : null;
            const curIdx = order.findIndex(item => item.sourceName === slot.selectedSource && (slot.selectedSource !== '' || item.emptyMode === curEmpty));
            const step = String(body.dir || 'next').toLowerCase() === 'prev' ? -1 : 1;
            const nextIdx = curIdx < 0
                ? (step > 0 ? 0 : order.length - 1)
                : (curIdx + step + order.length) % order.length;
            const nextItem = order[nextIdx];
            const result = await selectSlotSource(slot, nextItem.sourceName, {
                skipConflict: Boolean(body.skipConflict),
                skipAudio: Boolean(body.skipAudio),
                emptyMode: nextItem.emptyMode
            });
            sendJson(res, { ok: true, ...result });
            return true;
        }
        const match = pathname.match(/^\/api\/obs-layout\/source-slots\/([a-z0-9_-]{1,60})$/i);
        if (match && req.method === 'DELETE') {
            const targetSlot = slots.find(s => s.id === match[1]);
            let deleteObsScenes = url.searchParams.get('deleteObsScenes') === '1' || url.searchParams.get('deleteObsScenes') === 'true';
            if (!deleteObsScenes) {
                try {
                    const rawBody = await readRequestBody(req, 16 * 1024);
                    if (rawBody) {
                        const parsed = JSON.parse(rawBody);
                        deleteObsScenes = Boolean(parsed?.deleteObsScenes);
                    }
                } catch { /* Optional JSON body on DELETE. */ }
            }
            const state = obsLayoutService.deleteSourceSlot(match[1]);
            const obsDeletedScenes = [];
            if (deleteObsScenes && targetSlot && isObsReady()) {
                const stillUsedByAnotherSlot = (state.sourceSlots || []).some(s => s.slotScene === targetSlot.slotScene);
                if (!stillUsedByAnotherSlot) {
                    try {
                        const scenes = await listObsScenes();
                        // Remove any exclusive Frame wrapper scenes that only wrap this slotScene
                        for (const sc of scenes) {
                            if (sc === targetSlot.slotScene) continue;
                            if (!sc.startsWith('Frame: ')) continue;
                            const items = (await obsService.callRequest('GetSceneItemList', { sceneName: sc }))?.sceneItems || [];
                            if (items.length === 1 && items[0].sourceName === targetSlot.slotScene) {
                                await obsService.callRequest('RemoveScene', { sceneName: sc }).catch(() => {});
                                obsBordersService?.clearSourceAssignment?.(sc);
                                obsDeletedScenes.push(sc);
                            }
                        }
                        if (scenes.includes(targetSlot.slotScene)) {
                            await obsService.callRequest('RemoveScene', { sceneName: targetSlot.slotScene });
                            obsBordersService?.clearSourceAssignment?.(targetSlot.slotScene);
                            obsDeletedScenes.push(targetSlot.slotScene);
                        }
                    } catch { /* Best-effort OBS cleanup; StreamPulse deletion already succeeded. */ }
                }
            }
            sendJson(res, { ok: true, state, obsDeletedScenes });
            return true;
        }
        return false;
    }

    handleRoutes.selectSlotSource = selectSlotSource;
    handleRoutes.selectSlotSources = selectSlotSources;
    handleRoutes.validateSlotSelections = validateSlotSelections;
    handleRoutes.applyAudioMutePlan = applyAudioMutePlan;
    handleRoutes.handleInputMuteChange = handleInputMuteChange;
    handleRoutes.hasPendingExclusiveRestores = () => pendingDeletedPoolRestores.size > 0;
    handleRoutes.hasPendingSceneRuleRestores = () => pendingSceneRuleRestores.size > 0;
    return handleRoutes;
};
