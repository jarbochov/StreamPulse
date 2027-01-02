'use strict';

const fs = require('fs');
const path = require('path');
const engine = require('../../shared/credit-suite-engine.cjs');
const { createCreditVariableResolver } = require('./credit-suite-variables');
const { createCreditCueTransport } = require('./credit-suite-cues');
const { createCreditMediaAuthority } = require('./credit-suite-media-authority');
const { createCreditGraphicLayers } = require('./credit-suite-layers');
const { createPresentationActionExecutor } = require('./presentation-actions');
const { normalizeOverlayElement } = require('./overlays');

function normalizeProject(raw, index) {
    const project = engine.normalizeProject(raw, index);
    for (const block of project.blocks) {
        if (!block.nativeCanvas) continue;
        const ids = new Set();
        block.nativeCanvas.elements = block.nativeCanvas.elements.map((element, elementIndex) => {
            const normalized = normalizeOverlayElement(element, elementIndex);
            const base = normalized.id;
            let suffix = 2;
            while (ids.has(normalized.id)) normalized.id = `${base.slice(0, 110)}-${suffix++}`;
            ids.add(normalized.id);
            return { ...normalized, motion: engine.normalizeLayerMotion(element.motion) };
        });
    }
    return project;
}

function createCreditSuiteService(options = {}) {
    const dataDir = options.dataDir || path.resolve(__dirname, '../../data');
    const suiteDir = path.join(dataDir, 'credit-suite');
    const statePath = path.join(suiteDir, 'projects.json');
    const exportsDir = path.join(suiteDir, 'exports');

    const onChange = typeof options.onChange === 'function' ? options.onChange : () => {};
    const onTransport = typeof options.onTransport === 'function' ? options.onTransport : () => {};
    const isEnabled = typeof options.isEnabled === 'function' ? options.isEnabled : () => true;
    const getVariablesState = typeof options.getVariablesState === 'function' ? options.getVariablesState : () => ({ variables: [], sets: [] });
    const getSessionData = typeof options.getSessionData === 'function' ? options.getSessionData : () => null;
    const getVariableStatus = typeof options.getVariableStatus === 'function' ? options.getVariableStatus : () => ({});
    const actionExecutor = options.actionExecutor || createPresentationActionExecutor({});
    const resolvedProjects = new WeakMap();
    let playbackProject = null;
    let playbackRevision = 0;

    function resolveProject(project) {
        let cached = resolvedProjects.get(project);
        if (!cached) {
            cached = { expressions: engine.variableExpressions(project), signature: '', resolved: project };
            resolvedProjects.set(project, cached);
        }
        if (!cached.expressions.length) return project;
        const payload = getVariablesState();
        const builtin = engine.expressionDependencies(cached.expressions, payload.variables).some(value => /\{\{\s*(?!var[.:])[a-z]/i.test(value));
        const resolve = createCreditVariableResolver(payload, builtin ? getVariableStatus() : {});
        const signature = JSON.stringify(cached.expressions.map(resolve));
        if (signature !== cached.signature) {
            cached.resolved = engine.resolveProjectVariables(project, resolve);
            cached.signature = signature;
        }
        return cached.resolved;
    }

    let loaded = false;
    let state = {
        activeProjectId: 'cinematic-feature',
        projects: [],
        themes: [],
        compositePresets: [],
        slideTemplates: [],
        revision: 1
    };

    let transport = {
        projectId: 'cinematic-feature',
        playing: false,
        timeSec: 0,
        speedRate: 1,
        startedAtMs: 0,
        seq: 1
    };
    function captureCueProject(project) {
            const captured = JSON.parse(JSON.stringify(project));
            const resolved = resolveProject(project);
            engine.keepPlaybackSettings(captured, resolved);
            const unbind = (owner, matches) => {
                for (const key of Object.keys(owner.variableBindings || {})) if (matches(key)) delete owner.variableBindings[key];
            };
            captured.presentation = resolved.presentation;
            unbind(captured, key => /^(canvas|timing|presentation)\./.test(key));
            captured.blocks.forEach(block => {
                const source = resolved.blocks.find(item => item.id === block.id);
                block.cue = source.cue;
                unbind(block, key => key.startsWith('cue.'));
                for (const element of block.composite?.elements || []) {
                    element.motion = source.composite.elements.find(item => item.id === element.id)?.motion;
                    unbind(element, key => key.startsWith('motion.'));
                }
            });
            captured.tracks.forEach(track => track.clips.forEach(clip => {
                const source = resolved.tracks.find(item => item.id === track.id)?.clips.find(item => item.id === clip.id);
                clip.motion = source?.motion;
                unbind(clip, key => /^(motion\.|audio|video|startSec|durationSec|anchor|timingMode)/.test(key) || (clip.elementType === 'audio' && key === 'mediaUrl'));
            }));
            return captured;
    }
    let mediaAuthority;
    const cues = createCreditCueTransport({
        getProject,
        getRevision: () => state.revision,
        onChange: snapshot => { mediaAuthority?.refresh(); onTransport(snapshot); },
        onCueLifecycle: payload => {
            if (!payload?.actions?.length) return;
            actionExecutor.dispatch(payload.actions, payload.event, {
                scope: payload.scope,
                projectId: payload.projectId,
                cueId: payload.cueId,
                cueName: payload.cueName,
                stepIndex: payload.stepIndex ?? null
            });
        },
        onCancelPendingActions: () => actionExecutor.cancelPending(),
        captureProject: captureCueProject
    });
    mediaAuthority = createCreditMediaAuthority({
        getProjectId: () => cues.snapshot().projectId,
        onEnded: details => cues.mediaEnded(details)
    });
    const graphicLayers = createCreditGraphicLayers({
        getProject,
        getRevision: () => state.revision,
        onChange: onTransport,
        captureProject: captureCueProject
    });

    // Cache solved timeline per (projectId, revision) so status/transport polls do zero redundant math
    const solvedCache = new Map();
    let assetSearchCache = { revision: -1, entries: [] };
    function getAssetSearchEntries() {
        ensureLoaded();
        if (assetSearchCache.revision !== state.revision) {
            const entries = [];
            for (const project of state.projects || []) {
                entries.push({
                    id: `credit-suite:${project.id}`,
                    name: `Credit Suite: ${project.name || project.id}`,
                    text: JSON.stringify(project)
                });
            }
            for (const theme of state.themes || []) {
                entries.push({
                    id: `credit-suite-theme:${theme.id}`,
                    name: `Credit Suite Theme: ${theme.name || theme.id}`,
                    text: JSON.stringify(theme)
                });
            }
            for (const preset of state.compositePresets || []) {
                entries.push({
                    id: `credit-suite-preset:${preset.id}`,
                    name: `Credit Suite Preset: ${preset.name || preset.id}`,
                    text: JSON.stringify(preset)
                });
            }
            for (const tpl of state.slideTemplates || []) {
                entries.push({
                    id: `credit-suite-slide-template:${tpl.id}`,
                    name: `Presentation Slide Template: ${tpl.name || tpl.id}`,
                    text: JSON.stringify(tpl)
                });
            }
            assetSearchCache = { revision: state.revision, entries };
        }
        return assetSearchCache.entries;
    }

    function assetUsers(name, family, matcher) {
        if (!name || typeof matcher !== 'function') return [];
        const users = [];
        for (const entry of getAssetSearchEntries()) {
            if (matcher(entry.text, name, family)) {
                users.push({ id: entry.id, name: entry.name });
            }
        }
        return users;
    }

    function rewriteAssetReferences(oldName, newName, oldFamily, newFamily, rewriter) {
        if (!oldName || !newName || typeof rewriter !== 'function') return false;
        ensureLoaded();
        let changed = false;
        const nextProjects = (state.projects || []).map(project => {
            const before = JSON.stringify(project);
            const after = rewriter(before, oldName, newName, oldFamily, newFamily);
            if (after === before) return project;
            changed = true;
            return JSON.parse(after);
        });
        const nextThemes = (state.themes || []).map(theme => {
            const before = JSON.stringify(theme);
            const after = rewriter(before, oldName, newName, oldFamily, newFamily);
            if (after === before) return theme;
            changed = true;
            return JSON.parse(after);
        });
        const nextPresets = (state.compositePresets || []).map(preset => {
            const before = JSON.stringify(preset);
            const after = rewriter(before, oldName, newName, oldFamily, newFamily);
            if (after === before) return preset;
            changed = true;
            return JSON.parse(after);
        });
        const nextTemplates = (state.slideTemplates || []).map(tpl => {
            const before = JSON.stringify(tpl);
            const after = rewriter(before, oldName, newName, oldFamily, newFamily);
            if (after === before) return tpl;
            changed = true;
            return JSON.parse(after);
        });
        if (!changed) return false;
        state.projects = nextProjects;
        state.themes = nextThemes;
        state.compositePresets = nextPresets;
        state.slideTemplates = nextTemplates;
        state.revision = (state.revision || 0) + 1;
        solvedCache.clear();
        assetSearchCache = { revision: -1, entries: [] };
        saveState();
        onChange(getState());
        return true;
    }
    function getSolvedForProject(proj) {
        if (!proj) return { totalDurationSec: 0, markers: [] };
        const resolved = playbackProject?.id === proj.id && playbackRevision === state.revision ? playbackProject : resolveProject(proj);
        const key = `${proj.id}:${state.revision}:${resolvedProjects.get(proj)?.signature || ''}:${resolved === playbackProject ? 'playback' : ''}`;
        let cached = solvedCache.get(key);
        if (!cached) {
            if (solvedCache.size > 24) solvedCache.clear();
            cached = engine.solveTimeline(resolved);
            solvedCache.set(key, cached);
        }
        return cached;
    }

    function parseOptionalBool(val) {
        if (val === undefined || val === null || val === '') return undefined;
        if (val === true || val === 1 || val === '1' || String(val).toLowerCase() === 'true') return true;
        if (val === false || val === 0 || val === '0' || String(val).toLowerCase() === 'false') return false;
        return undefined;
    }

    function makeNotFoundError(message) {
        const err = new Error(message);
        err.statusCode = 404;
        return err;
    }

    function ensureDirs() {
        fs.mkdirSync(suiteDir, { recursive: true });
        fs.mkdirSync(exportsDir, { recursive: true });
    }

    function saveState() {
        ensureDirs();
        const tmp = `${statePath}.${process.pid}.${Date.now()}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify({
            activeProjectId: state.activeProjectId,
            projects: state.projects,
            themes: state.themes,
            compositePresets: state.compositePresets,
            slideTemplates: state.slideTemplates,
            revision: state.revision
        }, null, 2), 'utf8');
        fs.renameSync(tmp, statePath);
    }

    function loadState() {
        ensureDirs();
        if (fs.existsSync(statePath)) {
            try {
                const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8'));
                const rawProjects = Array.isArray(parsed?.projects) ? parsed.projects : [];
                const projects = rawProjects.length
                    ? rawProjects.map((p, i) => normalizeProject(p, i))
                    : engine.buildDefaultProjects();
                const rawThemes = Array.isArray(parsed?.themes) ? parsed.themes : null;
                const themes = rawThemes
                    ? rawThemes.map((t, i) => engine.normalizeThemePreset(t, i))
                    : engine.buildDefaultThemes();
                const activeId = projects.some(p => p.id === parsed?.activeProjectId)
                    ? parsed.activeProjectId
                    : projects[0].id;
                state = {
                    activeProjectId: activeId,
                    projects,
                    themes,
                    compositePresets: (Array.isArray(parsed?.compositePresets) ? parsed.compositePresets : []).slice(0, 100).map(normalizeCompositePreset),
                    slideTemplates: (Array.isArray(parsed?.slideTemplates) ? parsed.slideTemplates : []).slice(0, 100).map(normalizeSlideTemplate),
                    revision: Number(parsed?.revision) || 1
                };
                transport.projectId = activeId;
                loaded = true;
                return;
            } catch {
                // Preserve corrupted file instead of silently wiping user projects
                try {
                    const backupPath = `${statePath}.corrupt.${Date.now()}`;
                    fs.copyFileSync(statePath, backupPath);
                } catch {}
            }
        }
        const defaults = engine.buildDefaultProjects();
        state = {
            activeProjectId: defaults[0].id,
            projects: defaults,
            themes: engine.buildDefaultThemes(),
            compositePresets: [],
            slideTemplates: [],
            revision: 1
        };
        transport.projectId = defaults[0].id;
        loaded = true;
        saveState();
    }

    function ensureLoaded() {
        if (!loaded) loadState();
    }

    if (isEnabled()) {
        loadState();
    }

    function bumpRevision(eventType = 'state', meta = {}) {
        state.revision = Math.max(state.revision + 1, Date.now());
        solvedCache.clear();
        saveState();
        const isThemeEvent = eventType === 'theme-saved' || eventType === 'theme-deleted' || eventType === 'themes-reset';
        const isPresetEvent = eventType === 'composite-preset-saved' || eventType === 'composite-preset-deleted';
        const isTemplateEvent = eventType === 'slide-template-saved' || eventType === 'slide-template-deleted';
        onChange({
            type: eventType,
            activeProjectId: state.activeProjectId,
            changedProjectId: meta.projectId || '',
            revision: state.revision,
            ...(isThemeEvent ? { themes: state.themes }
                : isPresetEvent ? { compositePresets: state.compositePresets }
                : isTemplateEvent ? { slideTemplates: state.slideTemplates }
                : { projects: state.projects })
        });
    }

    function getCurrentTransportTime() {
        const proj = getProject(transport.projectId) || state.projects[0];
        const solved = getSolvedForProject(proj);
        const dur = solved.totalDurationSec || 0;
        if (!transport.playing) return Math.min(dur || transport.timeSec, Math.max(0, transport.timeSec));
        const elapsed = Math.max(0, (Date.now() - transport.startedAtMs) / 1000) * (transport.speedRate || 1);
        const nextT = transport.timeSec + elapsed;
        if (dur > 0 && nextT >= dur) {
            const effective = playbackProject?.id === proj?.id ? playbackProject : resolveProject(proj);
            if (effective?.timing?.loop || effective?.timing?.endBehavior === 'loop') {
                return nextT % dur;
            }
            // Non-looping playback naturally finished: stop cleanly so Companion & Operator reflect real state
            transport.playing = false;
            transport.timeSec = dur;
            return dur;
        }
        return nextT;
    }

    function getTransportSnapshot() {
        ensureLoaded();
        const proj = getProject(transport.projectId) || state.projects[0];
        if (cues.hasProgram() || proj?.mode === 'presentation') {
            const snapshot = cues.snapshot();
            return { ...snapshot, projectId: snapshot.projectId || proj?.id || '', projectName: snapshot.projectName || proj?.name || '', markers: [] };
        }
        const solved = getSolvedForProject(proj);
        const currentSec = getCurrentTransportTime();
        const dur = solved.totalDurationSec || 0;
        const remainingSec = Math.max(0, dur - currentSec);
        const progressPct = dur > 0 ? Math.min(100, Math.round((currentSec / dur) * 100)) : 0;
        const playState = transport.playing ? 'playing' : (dur > 0 && currentSec >= dur - 0.01 ? 'ended' : 'paused');
        return {
            mode: 'credits',
            projectId: transport.projectId,
            projectName: proj?.name || '',
            playing: transport.playing,
            state: playState,
            timeSec: Number(currentSec.toFixed(3)),
            durationSec: Number(dur.toFixed(3)),
            remainingSec: Number(remainingSec.toFixed(3)),
            progressPct,
            speedRate: transport.speedRate,
            markers: solved.markers || [],
            seq: transport.seq
        };
    }

    function getProject(id) {
        ensureLoaded();
        if (!id) return state.projects.find(p => p.id === state.activeProjectId) || state.projects[0] || null;
        return state.projects.find(p => p.id === id) || null;
    }

    function getState() {
        ensureLoaded();
        return {
            activeProjectId: state.activeProjectId,
            projects: state.projects,
            revision: state.revision,
            transport: getTransportSnapshot(),
            graphicLayers: graphicLayers.snapshot(),
            themes: state.themes,
            compositePresets: state.compositePresets,
            slideTemplates: state.slideTemplates,
            starterThemes: engine.STARTER_THEMES,
            canvasPresets: engine.CANVAS_PRESETS,
            blockTypes: engine.BLOCK_TYPES,
            exportsDir
        };
    }

    function getStatus() {
        ensureLoaded();
        const active = getProject(state.activeProjectId) || state.projects[0];
        const snap = getTransportSnapshot();
        return {
            ...snap,
            activeProjectId: active?.id || '',
            activeProjectName: active?.name || '',
            transportProjectId: snap.projectId || active?.id || '',
            transportProjectName: snap.projectName || active?.name || '',
            projectsCount: state.projects.length,
            playing: snap.playing,
            state: snap.state,
            timeSec: snap.timeSec,
            durationSec: snap.durationSec,
            remainingSec: snap.remainingSec,
            progressPct: snap.progressPct,
            speedRate: snap.speedRate,
            markers: snap.markers,
            revision: state.revision
        };
    }

    function uniqueProjectId(desired, excludeId = null) {
        const base = engine.sanitizeId(desired, 'credits').slice(0, 56);
        let candidate = base;
        let n = 2;
        while (state.projects.some(p => p.id === candidate && p.id !== excludeId)) {
            const suffix = `-${n++}`;
            candidate = `${base.slice(0, 64 - suffix.length)}${suffix}`;
        }
        return candidate;
    }

    function upsertProject(rawProject, { setActive = false, createNew = false } = {}) {
        ensureLoaded();
        const now = new Date().toISOString();
        const existingIdx = createNew ? -1 : state.projects.findIndex(p => p.id === rawProject?.id);
        const existing = existingIdx >= 0 ? state.projects[existingIdx] : null;
        const id = existing
            ? existing.id
            : uniqueProjectId(rawProject?.id || rawProject?.name || `credits-${state.projects.length + 1}`);

        const normalized = normalizeProject({
            ...rawProject,
            id,
            createdAt: existing?.createdAt || now,
            updatedAt: now
        }, state.projects.length);

        if (existingIdx >= 0) {
            state.projects[existingIdx] = normalized;
        } else {
            state.projects.push(normalized);
        }
        if (setActive || !state.activeProjectId) {
            state.activeProjectId = normalized.id;
            transport.projectId = normalized.id;
        }
        bumpRevision('project-saved', { projectId: normalized.id });
        return normalized;
    }

    function duplicateProject(id) {
        const orig = getProject(id);
        if (!orig) throw makeNotFoundError(`Credit project "${id}" not found`);
        const copyId = uniqueProjectId(`${orig.id}-copy`);
        const copy = normalizeProject({
            ...JSON.parse(JSON.stringify(orig)),
            id: copyId,
            name: `${orig.name} (Copy)`,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        }, state.projects.length);
        state.projects.push(copy);
        bumpRevision('project-duplicated', { projectId: copy.id });
        return copy;
    }

    function savePresentationCanvas(projectId, cueId, canvas) {
        if (!canvas || !Array.isArray(canvas.elements) || canvas.elements.length > 100 ||
            canvas.elements.some(element => !element || typeof element !== 'object' || Array.isArray(element))) {
            const error = new Error('Canvas elements must be an array of at most 100 layer objects');
            error.statusCode = 400;
            throw error;
        }
        const existing = getProject(projectId);
        if (!existing || existing.mode !== 'presentation') throw makeNotFoundError('Presentation not found');
        const project = JSON.parse(JSON.stringify(existing));
        const block = project.blocks.find(item => item.id === cueId);
        if (!block || block.type === 'spacer') throw makeNotFoundError('Slide not found');
        block.nativeCanvas = {
            ...(canvas.replacesLegacy === true ? { replacesLegacy: true } : {}),
            elements: canvas.elements
        };
        if (typeof canvas.title === 'string' && canvas.title.trim()) {
            block.title = canvas.title.trim().slice(0, 200);
        }
        if (canvas.cue && typeof canvas.cue === 'object' && !Array.isArray(canvas.cue)) {
            block.cue = engine.normalizeCue({ ...block.cue, ...canvas.cue }, block);
        }
        if (canvas.sharedLayers !== undefined) {
            if (!Array.isArray(canvas.sharedLayers) || canvas.sharedLayers.length > 100 ||
                canvas.sharedLayers.some(element => !element || typeof element !== 'object' || Array.isArray(element))) {
                const error = new Error('Shared layers must be an array of at most 100 layer objects');
                error.statusCode = 400;
                throw error;
            }
            project.sharedLayers = canvas.sharedLayers;
        }
        return upsertProject(project);
    }

    function savePresentationNotes(projectId, cueId, payload = {}) {
        const existing = getProject(projectId);
        if (!existing || existing.mode !== 'presentation') throw makeNotFoundError('Presentation not found');
        const project = JSON.parse(JSON.stringify(existing));
        const block = project.blocks.find(item => item.id === cueId);
        if (!block || block.type === 'spacer') throw makeNotFoundError('Slide not found');
        if (typeof payload.title === 'string') {
            const trimmed = payload.title.trim().slice(0, 200);
            if (trimmed) block.title = trimmed;
        }
        const cue = engine.normalizeCue(block.cue || {}, block);
        if (typeof payload.notes === 'string') {
            cue.notes = payload.notes.slice(0, 20000);
        }
        if (payload.stepNotes && typeof payload.stepNotes === 'object' && !Array.isArray(payload.stepNotes)) {
            if (!Array.isArray(cue.steps)) cue.steps = [];
            for (const [rawIdx, rawText] of Object.entries(payload.stepNotes)) {
                const idx = Number.parseInt(rawIdx, 10);
                if (!Number.isInteger(idx) || idx < 1 || idx > 32) continue;
                const text = String(rawText ?? '').slice(0, 20000);
                const existingStep = cue.steps.find(s => Number(s.index) === idx);
                if (existingStep) {
                    existingStep.notes = text;
                } else {
                    cue.steps.push(engine.normalizeCueStep({ index: idx, name: `Step ${idx}`, notes: text }, idx));
                }
            }
            cue.steps.sort((a, b) => a.index - b.index);
        }
        block.cue = cue;
        const saved = upsertProject(project);
        // Immediately reflect saved speaker notes & title on any connected live teleprompter
        // without bumping programRevision or interrupting on-air OBS visuals/videos.
        cues.syncNotesFromProject(saved);
        return saved;
    }

    function deleteProject(id) {
        ensureLoaded();
        const idx = state.projects.findIndex(p => p.id === id);
        if (idx < 0) throw makeNotFoundError(`Credit project "${id}" not found`);
        if (state.projects.length <= 1) {
            throw new Error('Cannot delete the last remaining Credit Suite project');
        }
        if (cues.snapshot().projectId === id) cues.reset();
        graphicLayers.clearProject(id);
        state.projects.splice(idx, 1);
        let resetTransport = false;
        if (state.activeProjectId === id) {
            state.activeProjectId = state.projects[0].id;
            resetTransport = true;
        }
        if (transport.projectId === id || resetTransport) {
            transport.projectId = state.activeProjectId;
            transport.playing = false;
            transport.timeSec = 0;
            transport.seq++;
            resetTransport = true;
        }
        bumpRevision('project-deleted', { projectId: id });
        if (resetTransport) onTransport(getTransportSnapshot());
        return getState();
    }

    function setActiveProject(id) {
        ensureLoaded();
        if (!id || !String(id).trim()) throw new Error('Project ID is required');
        const proj = state.projects.find(p => p.id === String(id).trim());
        if (!proj) throw makeNotFoundError(`Credit project "${id}" not found`);
        if (proj.mode !== 'presentation') { cues.reset(); graphicLayers.clearAll(); }
        state.activeProjectId = proj.id;
        transport.projectId = proj.id;
        transport.playing = false;
        transport.timeSec = 0;
        transport.seq++;
        bumpRevision('active-changed', { projectId: proj.id });
        onTransport(getTransportSnapshot());
        return proj;
    }

    function controlTransport(action, params = {}) {
        ensureLoaded();
        const requestedId = String(params.projectId || params.project || '').trim();
        const proj = requestedId
            ? state.projects.find(p => p.id === requestedId)
            : (getProject(cues.snapshot().projectId || transport.projectId) || state.projects[0]);
        if (!proj) throw makeNotFoundError(requestedId ? `Credit project "${requestedId}" not found` : 'No Credit Suite project available');
        if (proj.mode === 'presentation') {
            if (action === 'jump') {
                const marker = String(params.marker || params.name || '').trim().toLowerCase();
                const block = proj.blocks.find(block => block.enabled && block.marker?.toLowerCase() === marker);
                if (!block) throw makeNotFoundError(`Marker "${marker}" not found`);
                return cues.control('take', { ...params, projectId: proj.id, cueId: block.id });
            }
            return cues.control(action, { ...params, projectId: proj.id });
        }
        if (cues.hasProgram()) cues.reset();

        if (proj.id !== transport.projectId) {
            transport.projectId = proj.id;
            transport.timeSec = 0;
            transport.playing = false;
            playbackProject = null;
        }
        const command = String(action || '').toLowerCase();
        const current = getCurrentTransportTime();
        const freshPlay = (command === 'play' || command === 'toggle') && !transport.playing &&
            (current === 0 || current >= getSolvedForProject(proj).totalDurationSec);
        if (command === 'restart' || command === 'stop' || freshPlay) {
            playbackProject = command === 'stop' ? null : resolveProject(proj);
            playbackRevision = state.revision;
            solvedCache.clear();
        }
        const solved = getSolvedForProject(proj);

        switch (String(action || '').toLowerCase()) {
            case 'play':
                transport.timeSec = current >= solved.totalDurationSec ? 0 : current;
                transport.playing = true;
                transport.startedAtMs = Date.now();
                break;
            case 'pause':
                transport.timeSec = current;
                transport.playing = false;
                break;
            case 'toggle':
                if (transport.playing) {
                    transport.timeSec = current;
                    transport.playing = false;
                } else {
                    transport.timeSec = current >= solved.totalDurationSec ? 0 : current;
                    transport.playing = true;
                    transport.startedAtMs = Date.now();
                }
                break;
            case 'restart':
                transport.timeSec = 0;
                transport.playing = true;
                transport.startedAtMs = Date.now();
                break;
            case 'stop':
                transport.timeSec = 0;
                transport.playing = false;
                break;
            case 'seek': {
                const t = engine.clamp(params.t ?? params.timeSec ?? params.seconds, 0, solved.totalDurationSec, 0);
                transport.timeSec = t;
                transport.startedAtMs = Date.now();
                const playOpt = parseOptionalBool(params.play);
                if (playOpt !== undefined) transport.playing = playOpt;
                break;
            }
            case 'jump': {
                const want = String(params.marker || params.name || '').trim().toLowerCase();
                if (!want) throw new Error('Marker name is required');
                const hit = (solved.markers || []).find(m => m.name.toLowerCase() === want)
                    || (solved.markers || []).find(m => m.name.toLowerCase().includes(want));
                if (!hit) throw makeNotFoundError(`Marker "${params.marker || ''}" not found`);
                transport.timeSec = hit.timeSec;
                transport.startedAtMs = Date.now();
                const playOpt = parseOptionalBool(params.play);
                if (playOpt !== false) transport.playing = true;
                else transport.playing = false;
                break;
            }
            case 'speed': {
                transport.timeSec = current;
                transport.speedRate = engine.clamp(params.rate ?? params.speed, 0.25, 4, 1);
                transport.startedAtMs = Date.now();
                break;
            }
            default:
                throw new Error(`Unknown transport action "${action}"`);
        }

        transport.seq++;
        const snap = getTransportSnapshot();
        onTransport(snap);
        return snap;
    }

    function listDataSources() {
        const varState = getVariablesState() || {};
        const rawVars = Array.isArray(varState.variables) ? varState.variables : Object.values(varState.variables || {});
        const rawSets = Array.isArray(varState.sets) ? varState.sets : Object.values(varState.sets || {});

        const listVariables = rawVars
            .filter(v => v && (v.type === 'list' || v.type === 'tags' || Array.isArray(v.value) || Array.isArray(v.items)))
            .map(v => ({
                id: v.key || v.id || v.name,
                label: v.label || v.key || v.name,
                count: Array.isArray(v.items) ? v.items.length : (Array.isArray(v.value) ? v.value.length : 0)
            }));

        const variableSets = rawSets.map(s => {
            const entries = Array.isArray(s.roster) ? s.roster : (Array.isArray(s.entries) ? s.entries : []);
            const fields = [
                { key: '_label', label: 'Entry Label' },
                ...(Array.isArray(s.fields) ? s.fields.map(f => ({ key: f.key || f.id || f.name, label: f.label || f.key || f.id })) : [])
            ];
            return {
                id: s.id || s.key || s.name,
                label: s.label || s.name || s.id,
                fields,
                count: entries.length
            };
        });

        const session = getSessionData();
        const sessionCategories = [
            { id: 'all', label: 'All Contributors (Subs, Gifters, Followers, Raiders, Chatters)', count: countSessionCategory(session, 'all') },
            { id: 'subscribers', label: 'Subscribers & Giftees', count: countSessionCategory(session, 'subscribers') },
            { id: 'gifters', label: 'Gift Subbers', count: countSessionCategory(session, 'gifters') },
            { id: 'followers', label: 'Followers', count: countSessionCategory(session, 'followers') },
            { id: 'raiders', label: 'Raiders', count: countSessionCategory(session, 'raiders') },
            { id: 'cheerers', label: 'Cheerers & Supporters', count: countSessionCategory(session, 'cheerers') },
            { id: 'moderators', label: 'Moderators', count: countSessionCategory(session, 'moderators') },
            { id: 'chatters', label: 'Active Chatters', count: countSessionCategory(session, 'chatters') }
        ];

        return { listVariables, variableSets, sessionCategories };
    }

    function extractSessionNames(session, category = 'all') {
        if (!session || typeof session !== 'object') return [];
        const addAll = (set, arr) => {
            if (!Array.isArray(arr)) return;
            for (const item of arr) {
                const name = typeof item === 'string'
                    ? item
                    : (item?.chatname || item?.displayName || item?.display_name || item?.giver || item?.username || item?.user || item?.name || '');
                if (name && String(name).trim()) set.add(String(name).trim());
            }
        };
        const out = new Set();
        const cat = String(category || 'all').toLowerCase();
        if (cat === 'all' || cat === 'subscribers') {
            addAll(out, session.subscribers);
            addAll(out, session.resubs);
            addAll(out, session.subs);
        }
        if (cat === 'all' || cat === 'gifters') {
            addAll(out, session.gifters);
            addAll(out, session.giftSubs);
        }
        if (cat === 'all' || cat === 'followers') {
            addAll(out, session.followers);
        }
        if (cat === 'all' || cat === 'raiders') {
            addAll(out, session.raiders);
            addAll(out, session.raids);
        }
        if (cat === 'all' || cat === 'cheerers') {
            addAll(out, session.cheerers);
            addAll(out, session.bits);
            addAll(out, session.donations);
        }
        if (cat === 'all' || cat === 'moderators') {
            addAll(out, session.moderators);
            if (session.chatters && typeof session.chatters === 'object' && !Array.isArray(session.chatters)) {
                for (const [key, c] of Object.entries(session.chatters)) {
                    if (c && (c.mod || c.isMod || c.moderator || (Array.isArray(c.badges) && c.badges.some(b => /mod/i.test(String(b)))))) {
                        const nm = String(c.chatname || c.displayName || key || '').trim();
                        if (nm) out.add(nm);
                    }
                }
            }
        }
        if (cat === 'all' || cat === 'chatters') {
            if (Array.isArray(session.chatters)) addAll(out, session.chatters);
            else if (session.chatters && typeof session.chatters === 'object') {
                for (const [key, c] of Object.entries(session.chatters)) {
                    const nm = String(c?.chatname || c?.displayName || key || '').trim();
                    if (nm) out.add(nm);
                }
            }
        }
        return [...out].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    }

    function countSessionCategory(session, category) {
        return extractSessionNames(session, category).length;
    }

    function resolveDataSourceEntries(dataSource = {}) {
        const type = dataSource.type || 'manual';
        const varState = getVariablesState() || {};

        if (type === 'list-variable') {
            const rawVars = Array.isArray(varState.variables) ? varState.variables : Object.values(varState.variables || {});
            const found = rawVars.find(v => (v.key || v.id || v.name) === dataSource.sourceId || v.name === dataSource.sourceId);
            if (!found) return [];
            const items = Array.isArray(found.items)
                ? found.items
                : (Array.isArray(found.value) ? found.value : String(found.value || '').split('\n'));
            const seen = new Map();
            return items
                .map(it => {
                    const label = typeof it === 'string' ? it.trim() : String(it?.label || it?.value || it?.name || '').trim();
                    if (!label) return null;
                    const baseKey = `lv-${label.toLowerCase()}`;
                    const occ = (seen.get(baseKey) || 0) + 1;
                    seen.set(baseKey, occ);
                    return { sourceKey: occ > 1 ? `${baseKey}-${occ}` : baseKey, name: label, role: '' };
                })
                .filter(Boolean);
        }

        if (type === 'variable-set') {
            const rawSets = Array.isArray(varState.sets) ? varState.sets : Object.values(varState.sets || {});
            const found = rawSets.find(s => (s.id || s.key || s.name) === dataSource.sourceId);
            const entries = Array.isArray(found?.roster) ? found.roster : (Array.isArray(found?.entries) ? found.entries : []);
            if (!found || !entries.length) return [];
            const nameField = dataSource.field || '_label';
            const roleField = dataSource.roleField || '';
            return entries
                .filter(e => e && e.enabled !== false)
                .map((e, i) => {
                    const vals = e.values || e;
                    const name = nameField === '_label'
                        ? String(e.label ?? e.name ?? '').trim()
                        : String(vals[nameField] ?? e.label ?? e.name ?? '').trim();
                    const role = roleField
                        ? (roleField === '_label' ? String(e.label ?? '').trim() : String(vals[roleField] ?? '').trim())
                        : '';
                    if (!name) return null;
                    return { sourceKey: String(e.id || `vs-${i}`), name, role };
                })
                .filter(Boolean);
        }

        if (type === 'session-credits') {
            const names = extractSessionNames(getSessionData(), dataSource.sessionCategory || 'all');
            return names.map(name => ({ sourceKey: `sess-${name.toLowerCase()}`, name, role: '' }));
        }

        return [];
    }

    /**
     * Conflict-safe refresh of a roster/role-split block from its configured dataSource.
     * Preserves checked state, editedName overrides, and manually-added entries.
     */
    function pullDataSourceForBlock(block) {
        const fresh = resolveDataSourceEntries(block.dataSource);
        if (block.type === 'role-split') {
            const existingByKey = new Map((block.rows || []).map(r => [`${r.role}::${r.name}`.toLowerCase(), r]));
            const nextRows = fresh.map((item, i) => {
                const resolvedRole = item.role || block.title || 'Credit';
                const prev = existingByKey.get(`${resolvedRole}::${item.name}`.toLowerCase())
                    || existingByKey.get(`${item.role}::${item.name}`.toLowerCase());
                return {
                    id: prev?.id || `row-${Date.now()}-${i}`,
                    role: resolvedRole,
                    name: item.name,
                    checked: prev ? prev.checked !== false : true
                };
            });
            return { rows: nextRows, count: nextRows.length };
        }
        const existingByKey = new Map();
        const manualEntries = [];
        for (const n of (block.names || [])) {
            if (n.sourceKey) {
                existingByKey.set(n.sourceKey, n);
            } else {
                existingByKey.set(String(n.name || '').toLowerCase(), n);
                manualEntries.push(n);
            }
        }
        const conflicts = [];
        const matchedManualIds = new Set();
        const nextNames = fresh.map((item, i) => {
            const prev = existingByKey.get(item.sourceKey) || existingByKey.get(item.name.toLowerCase());
            if (prev) {
                if (!prev.sourceKey) matchedManualIds.add(prev.id);
                if (prev.editedName && prev.name !== item.name) {
                    conflicts.push({
                        id: prev.id,
                        oldName: prev.name,
                        newName: item.name,
                        editedName: prev.editedName
                    });
                }
                return {
                    id: prev.id,
                    sourceKey: item.sourceKey,
                    name: item.name,
                    editedName: prev.editedName || '',
                    checked: prev.checked !== false
                };
            }
            return {
                id: `name-${Date.now()}-${i}`,
                sourceKey: item.sourceKey,
                name: item.name,
                editedName: '',
                checked: true
            };
        });
        for (const m of manualEntries) {
            if (!matchedManualIds.has(m.id)) nextNames.push(m);
        }
        return { names: nextNames, conflicts, count: nextNames.length };
    }

    function uniqueThemeId(desired) {
        const base = engine.sanitizeId(desired, 'custom-theme').slice(0, 56);
        let candidate = base;
        let n = 2;
        while (state.themes.some(t => t.id === candidate)) {
            const suffix = `-${n++}`;
            candidate = `${base.slice(0, 64 - suffix.length)}${suffix}`;
        }
        return candidate;
    }

    function upsertTheme(rawTheme, { createNew = false } = {}) {
        ensureLoaded();
        const existingIdx = createNew ? -1 : state.themes.findIndex(t => t.id === rawTheme?.id);
        const id = existingIdx >= 0
            ? state.themes[existingIdx].id
            : uniqueThemeId(rawTheme?.id || rawTheme?.name || `theme-${state.themes.length + 1}`);
        const normalized = engine.normalizeThemePreset({
            ...rawTheme,
            id,
            builtin: existingIdx >= 0 ? Boolean(state.themes[existingIdx].builtin) : false
        }, state.themes.length);
        if (existingIdx >= 0) {
            state.themes[existingIdx] = normalized;
        } else {
            state.themes.push(normalized);
        }
        bumpRevision('theme-saved');
        return normalized;
    }

    function deleteTheme(id) {
        ensureLoaded();
        const idx = state.themes.findIndex(t => t.id === id);
        if (idx < 0) throw makeNotFoundError(`Theme "${id}" not found`);
        state.themes.splice(idx, 1);
        bumpRevision('theme-deleted');
        return state.themes;
    }

    function resetStarterThemes() {
        ensureLoaded();
        const defaults = engine.buildDefaultThemes();
        const defaultIds = new Set(defaults.map(d => d.id));
        const customOnly = state.themes.filter(t => !defaultIds.has(t.id));
        state.themes = [...defaults, ...customOnly];
        bumpRevision('themes-reset');
        return state.themes;
    }

    function normalizeCompositePreset(raw = {}, index = 0) {
        const composite = engine.normalizeBlock({ type: 'composite', composite: raw.composite || {} }).composite;
        return {
            id: engine.sanitizeId(raw.id, `preset-${index + 1}`),
            name: String(raw.name || 'Layer Preset').trim().slice(0, 80) || 'Layer Preset',
            composite
        };
    }

    function createCompositePreset(raw) {
        ensureLoaded();
        if (state.compositePresets.length >= 100) {
            const error = new Error('The layer preset library is full (100 presets).');
            error.statusCode = 400;
            throw error;
        }
        if (!Array.isArray(raw?.composite?.elements) || !raw.composite.elements.length || raw.composite.elements.length > 64) {
            const error = new Error('A preset must contain between 1 and 64 layers.');
            error.statusCode = 400;
            throw error;
        }
        const base = engine.sanitizeId(raw.name, 'layer-preset').slice(0, 48);
        let id = base, suffix = 2;
        while (state.compositePresets.some(preset => preset.id === id)) id = `${base}-${suffix++}`;
        const preset = normalizeCompositePreset({ ...raw, id });
        state.compositePresets.push(preset);
        bumpRevision('composite-preset-saved');
        return preset;
    }

    function deleteCompositePreset(id) {
        ensureLoaded();
        const index = state.compositePresets.findIndex(preset => preset.id === id);
        if (index < 0) throw makeNotFoundError(`Layer preset "${id}" not found`);
        state.compositePresets.splice(index, 1);
        bumpRevision('composite-preset-deleted');
        return state.compositePresets;
    }

    function normalizeSlideTemplate(raw = {}, index = 0) {
        const rawElements = Array.isArray(raw.elements) ? raw.elements.slice(0, 100) : [];
        const ids = new Set();
        const elements = rawElements
            .filter(el => el && typeof el === 'object' && !Array.isArray(el))
            .map((el, elIdx) => {
                const normalized = normalizeOverlayElement(el, elIdx);
                const base = normalized.id;
                let suffix = 2;
                while (ids.has(normalized.id)) normalized.id = `${base.slice(0, 110)}-${suffix++}`;
                ids.add(normalized.id);
                return { ...normalized, motion: engine.normalizeLayerMotion(el.motion) };
            });
        return {
            id: engine.sanitizeId(raw.id, `template-${index + 1}`),
            name: String(raw.name || 'Slide Template').trim().slice(0, 80) || 'Slide Template',
            category: String(raw.category || 'Custom').trim().slice(0, 40) || 'Custom',
            createdAt: raw.createdAt || new Date().toISOString(),
            cue: engine.normalizeCue(raw.cue || {}),
            elements
        };
    }

    function listSlideTemplates() {
        ensureLoaded();
        return state.slideTemplates;
    }

    function createSlideTemplate(raw) {
        ensureLoaded();
        if (state.slideTemplates.length >= 100) {
            const error = new Error('The slide template library is full (100 templates).');
            error.statusCode = 400;
            throw error;
        }
        const base = engine.sanitizeId(raw?.name, 'slide-template').slice(0, 48);
        let id = base, suffix = 2;
        while (state.slideTemplates.some(item => item.id === id)) id = `${base}-${suffix++}`;
        const template = normalizeSlideTemplate({ ...raw, id, createdAt: new Date().toISOString() }, state.slideTemplates.length);
        state.slideTemplates.push(template);
        bumpRevision('slide-template-saved');
        return template;
    }

    function deleteSlideTemplate(id) {
        ensureLoaded();
        const index = state.slideTemplates.findIndex(item => item.id === id);
        if (index < 0) throw makeNotFoundError(`Slide template "${id}" not found`);
        state.slideTemplates.splice(index, 1);
        bumpRevision('slide-template-deleted');
        return state.slideTemplates;
    }

    function resetDefaults() {
        ensureLoaded();
        cues.reset();
        graphicLayers.clearAll();
        const defaults = engine.buildDefaultProjects();
        state.projects = defaults;
        state.activeProjectId = defaults[0].id;
        transport.projectId = defaults[0].id;
        transport.playing = false;
        transport.timeSec = 0;
        transport.seq++;
        bumpRevision('reset-defaults');
        onTransport(getTransportSnapshot());
        return getState();
    }

    function pauseIfDisabled() {
        if (cues.hasProgram()) cues.reset();
        graphicLayers.clearAll();
        if (transport.playing) {
            transport.playing = false;
            transport.timeSec = 0;
            transport.seq++;
            if (loaded) onTransport(getTransportSnapshot());
        }
    }

    function reload() {
        if (!isEnabled() && !loaded) return null;
        cues.reset();
        graphicLayers.clearAll();
        loadState();
        return getState();
    }

    return {
        exportsDir,
        statePath,
        isLoaded: () => loaded,
        getState,
        getStatus,
        getProject,
        resolveProject,
        upsertProject,
        savePresentationCanvas,
        savePresentationNotes,
        duplicateProject,
        deleteProject,
        setActiveProject,
        upsertTheme,
        deleteTheme,
        resetStarterThemes,
        createCompositePreset,
        deleteCompositePreset,
        listSlideTemplates,
        createSlideTemplate,
        deleteSlideTemplate,
        testPresentationAction: action => actionExecutor.testAction(action),
        getPresentationActionLogs: () => actionExecutor.getLogs(),
        controlTransport,
        controlCue: (action, params = {}) => {
            ensureLoaded();
            return cues.control(action, { ...params, projectId: params.projectId || cues.snapshot().projectId || state.activeProjectId });
        },
        completeCueMedia: params => { ensureLoaded(); return mediaAuthority.hasSources() ? cues.snapshot() : cues.mediaEnded(params); },
        registerCueMediaSource: (socket, data) => mediaAuthority.register(socket, data),
        removeCueMediaSource: socket => mediaAuthority.remove(socket),
        completeCueMediaFromSource: (socket, data) => mediaAuthority.ended(socket, data),
        getCueProgram: () => cues.getProgram(),
        getCueRehearsal: () => cues.getRehearsal(),
        getGraphicLayers: () => graphicLayers.snapshot(),
        getGraphicLayerProgram: id => graphicLayers.getProgram(id),
        controlGraphicLayer: (action, params = {}) => {
            ensureLoaded();
            return graphicLayers.control(action, params);
        },
        clearGraphicLayers: () => graphicLayers.clearAll(),
        clearCueOutput: ({ requireLiveProjectId = '' } = {}) => {
            ensureLoaded();
            if (requireLiveProjectId) {
                const current = cues.snapshot();
                if (!current.cueId || current.projectId !== requireLiveProjectId) {
                    throw Object.assign(new Error('This presentation is not on air. Take a slide first.'), { statusCode: 409 });
                }
            }
            const snapshot = cues.clearLive();
            graphicLayers.clearAll();
            return snapshot;
        },
        convertToPresentation: (id, choices) => {
            const project = getProject(id);
            if (!project) throw makeNotFoundError(`Credit project "${id}" not found`);
            return upsertProject(engine.createPresentationCopy(project, choices), { createNew: true });
        },
        dispose: () => { actionExecutor.dispose?.(); mediaAuthority.dispose(); cues.dispose(); graphicLayers.dispose(); },
        getTransportSnapshot,
        pauseIfDisabled,
        listDataSources,
        resolveDataSourceEntries,
        pullDataSourceForBlock,
        generateSrt: id => {
            ensureLoaded();
            const proj = state.projects.find(p => p.id === id);
            if (!proj) throw makeNotFoundError(`Credit project "${id}" not found`);
            return engine.generateSrt(resolveProject(proj));
        },
        resetDefaults,
        reload,
        assetUsers,
        rewriteAssetReferences
    };
}

module.exports = { createCreditSuiteService };
