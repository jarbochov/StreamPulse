/**
 * StreamPulse Credit Suite — Reactive Studio State, History, & API Client
 */

import { createCreditSuiteVariableFeed } from './credit-suite-variables.js';

const PREFS_KEY = 'streampulse.credit-suite.prefs';

function loadPrefs() {
    try {
        return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {};
    } catch {
        return {};
    }
}

function savePrefs(patch) {
    try {
        const cur = loadPrefs();
        localStorage.setItem(PREFS_KEY, JSON.stringify({ ...cur, ...patch }));
    } catch {}
}

export function createCreditSuiteState() {
    const prefs = loadPrefs();
    const listeners = new Set();

    let localMutationSeq = 0;
    let inFlightSave = null;
    let lastUndoGroup = '';
    let lastUndoAt = 0;
    let varFetchTimer = null;

    const store = {
        projects: [],
        themes: [],
        activeProjectId: '',
        presentationOnAir: false,
        graphicLayersOnAir: false,
        project: null,
        solved: null,
        capabilities: null,
        dataSources: { listVariables: [], variableSets: [], sessionCategories: [] },
        variablesMap: {},
        fontVariables: [],
        assets: [],
        assetFonts: [],
        selection: { kind: null, id: null, trackId: null },
        compositeKeyboardTarget: false,
        selectedClipIds: new Set(),
        studioView: ['content', 'timing', 'live'].includes(prefs.studioView) ? prefs.studioView : 'studio',
        outlinerTab: ['tracks', 'layers'].includes(prefs.outlinerTab) ? prefs.outlinerTab : 'blocks',
        inspectorTab: ['selected', 'theme', 'export'].includes(prefs.inspectorTab) ? prefs.inspectorTab : 'selected',
        backdrop: ['checker', 'dark', 'light'].includes(prefs.backdrop) ? prefs.backdrop : 'checker',
        showGuides: prefs.showGuides !== undefined ? Boolean(prefs.showGuides) : true,
        timelineZoom: Number(prefs.timelineZoom) || 18, // px per second
        dirty: false,
        saving: false,
        activeExportJob: null,
        exportOptions: {
            format: 'mp4',
            fps: 'project',
            scale: '1',
            transparent: false,
            includeAudio: true,
            chromaColor: '#00ff00'
        },
        undoStack: [],
        redoStack: [],
        styleClipboard: null,
        ws: null
    };
    const variableFeed = createCreditSuiteVariableFeed({
        getProject: () => store.project,
        onChange: () => emit('variables')
    });

    function emit(reason = 'change') {
        if (['init', 'project', 'project-structure', 'project-switched', 'audio-mix'].includes(reason)) variableFeed.configure();
        for (const fn of listeners) {
            try { fn(reason, store); } catch (err) { console.error('[CreditSuite listener]', err); }
        }
    }

    function subscribe(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
    }

    function clone(obj) {
        return JSON.parse(JSON.stringify(obj));
    }

    function findClipTrackId(clipId) {
        for (const tr of (store.project?.tracks || [])) {
            if ((tr.clips || []).some(c => c.id === clipId)) return tr.id;
        }
        return null;
    }

    function reconcileSelection() {
        const p = store.project;
        if (!p) {
            store.selection = { kind: null, id: null, trackId: null };
            store.selectedClipIds = new Set();
            return;
        }
        const existingClipIds = new Set();
        for (const tr of (p.tracks || [])) {
            for (const c of (tr.clips || [])) existingClipIds.add(c.id);
        }
        if (store.selectedClipIds.size) {
            store.selectedClipIds = new Set([...store.selectedClipIds].filter(id => existingClipIds.has(id)));
        }
        const sel = store.selection;
        if (sel.kind === 'block') {
            if (!(p.blocks || []).some(b => b.id === sel.id)) {
                store.selection = { kind: null, id: null, trackId: null };
            }
        } else if (sel.kind === 'clip') {
            const tid = findClipTrackId(sel.id);
            if (!tid) {
                if (store.selectedClipIds.size) {
                    const fallbackId = [...store.selectedClipIds][0];
                    store.selection = { kind: 'clip', id: fallbackId, trackId: findClipTrackId(fallbackId) };
                } else {
                    store.selection = { kind: null, id: null, trackId: null };
                }
            } else if (sel.trackId !== tid) {
                store.selection = { kind: 'clip', id: sel.id, trackId: tid };
            }
        }
    }

    function pushUndoSnapshot(undoGroup = '') {
        if (!store.project) return;
        const now = Date.now();
        if (undoGroup && undoGroup === lastUndoGroup && now - lastUndoAt < 650 && store.undoStack.length) {
            lastUndoAt = now;
            return;
        }
        lastUndoGroup = undoGroup;
        lastUndoAt = now;
        store.undoStack.push(clone(store.project));
        if (store.undoStack.length > 40) store.undoStack.shift();
        store.redoStack = [];
    }

    function mutateProject(mutator, { reason = 'project', recordUndo = true, undoGroup = '' } = {}) {
        if (!store.project) return;
        if (recordUndo) pushUndoSnapshot(undoGroup);
        mutator(store.project);
        reconcileSelection();
        localMutationSeq++;
        store.dirty = true;
        emit(reason);
    }

    function undo() {
        if (!store.undoStack.length || !store.project) return false;
        lastUndoGroup = '';
        store.redoStack.push(clone(store.project));
        store.project = store.undoStack.pop();
        reconcileSelection();
        localMutationSeq++;
        store.dirty = true;
        emit('project-structure');
        return true;
    }

    function redo() {
        if (!store.redoStack.length || !store.project) return false;
        lastUndoGroup = '';
        store.undoStack.push(clone(store.project));
        store.project = store.redoStack.pop();
        reconcileSelection();
        localMutationSeq++;
        store.dirty = true;
        emit('project-structure');
        return true;
    }

    function setSelection(kind, id, trackId = null, { composite = false } = {}) {
        const resolvedTrackId = kind === 'clip' ? (trackId || findClipTrackId(id)) : null;
        store.selection = { kind, id, trackId: resolvedTrackId };
        store.compositeKeyboardTarget = kind === 'block' && composite;
        store.selectedClipIds = kind === 'clip' && id ? new Set([id]) : new Set();
        if (kind) {
            store.inspectorTab = 'selected';
            savePrefs({ inspectorTab: 'selected' });
        }
        emit('selection');
    }

    function toggleClipSelection(id, trackId = null) {
        if (!id) return;
        const next = new Set(store.selectedClipIds);
        if (next.has(id)) {
            next.delete(id);
        } else {
            next.add(id);
        }
        store.selectedClipIds = next;
        if (next.size === 0) {
            store.selection = { kind: null, id: null, trackId: null };
        } else {
            const primary = next.has(id) ? id : [...next][next.size - 1];
            const primaryTrackId = primary === id ? (trackId || findClipTrackId(id)) : findClipTrackId(primary);
            store.selection = { kind: 'clip', id: primary, trackId: primaryTrackId };
            store.inspectorTab = 'selected';
        }
        emit('selection');
    }

    function setClipSelectionSet(ids) {
        const next = new Set(ids || []);
        store.selectedClipIds = next;
        if (next.size === 0) {
            store.selection = { kind: null, id: null, trackId: null };
        } else {
            const first = [...next][0];
            store.selection = { kind: 'clip', id: first, trackId: findClipTrackId(first) };
        }
        emit('selection');
    }

    function setStudioView(view) {
        const next = ['content', 'timing', 'live'].includes(view) ? view : 'studio';
        if (store.studioView === next) return;
        store.studioView = next;
        savePrefs({ studioView: store.studioView });
        emit('studio-view');
    }

    function setOutlinerTab(tab) {
        store.outlinerTab = ['tracks', 'layers'].includes(tab) ? tab : 'blocks';
        savePrefs({ outlinerTab: store.outlinerTab });
        emit('outliner-ui');
    }

    function setInspectorTab(tab) {
        store.inspectorTab = ['selected', 'theme', 'export'].includes(tab) ? tab : 'selected';
        savePrefs({ inspectorTab: store.inspectorTab });
        emit('inspector-tab');
    }

    function setBackdrop(mode) {
        store.backdrop = ['checker', 'dark', 'light'].includes(mode) ? mode : 'checker';
        savePrefs({ backdrop: store.backdrop });
        emit('ui');
    }

    function setShowGuides(on) {
        store.showGuides = Boolean(on);
        savePrefs({ showGuides: store.showGuides });
        emit('ui');
    }

    function setTimelineZoom(pxPerSec) {
        store.timelineZoom = Math.max(6, Math.min(80, Number(pxPerSec) || 18));
        savePrefs({ timelineZoom: store.timelineZoom });
        emit('timeline-zoom');
    }

    function setSolved(solved) {
        store.solved = solved;
        emit('solved');
    }

    function getSelectedBlock() {
        if (store.selection.kind !== 'block' || !store.project) return null;
        return (store.project.blocks || []).find(b => b.id === store.selection.id) || null;
    }

    function getSelectedClip() {
        if (store.selection.kind !== 'clip' || !store.project) return null;
        for (const tr of (store.project.tracks || [])) {
            const c = (tr.clips || []).find(item => item.id === store.selection.id);
            if (c) return { track: tr, clip: c };
        }
        return null;
    }

    function flattenVariables(data) {
        const out = {};
        if (data?.values && typeof data.values === 'object') {
            for (const [k, val] of Object.entries(data.values)) {
                out[k] = val ?? '';
                out[`var.${k}`] = val ?? '';
            }
        }
        const list = Array.isArray(data?.variables) ? data.variables : Object.values(data?.variables || {});
        for (const v of list) {
            if (!v) continue;
            const key = v.key || v.name;
            if (!key) continue;
            const val = v.value ?? '';
            out[key] = val;
            out[`var.${key}`] = val;
            if (v.name && v.name !== key) {
                out[v.name] = val;
                out[`var.${v.name}`] = val;
            }
        }
        const sets = Array.isArray(data?.sets) ? data.sets : Object.values(data?.sets || {});
        for (const s of sets) {
            if (!s || !s.id) continue;
            const roster = Array.isArray(s.roster) ? s.roster : (Array.isArray(s.entries) ? s.entries : []);
            const slot0 = s.slots?.[0];
            const activeId = typeof slot0 === 'string' ? slot0 : (slot0?.entryId || s.activeEntry || '');
            const entry = roster.find(e => e.id === activeId) || roster[0];
            if (entry?.values) {
                for (const [k, val] of Object.entries(entry.values)) {
                    out[`set.${s.id}.${k}`] = val;
                }
            }
            if (entry?.label) out[`set.${s.id}.label`] = entry.label;
        }
        return out;
    }

    function extractFontVariables(data) {
        const list = Array.isArray(data?.variables) ? data.variables : Object.values(data?.variables || {});
        const out = [];
        const seen = new Set();
        for (const v of list) {
            if (!v || v.type !== 'font' || v.hidden || v.setId) continue;
            const key = String(v.key || v.name || '').trim();
            if (!key || seen.has(key.toLowerCase())) continue;
            seen.add(key.toLowerCase());
            const label = v.group ? `${v.group} / ${v.name || key}` : (v.name || key);
            out.push({ key, token: `var:${key}`, label, value: String(v.value || '').trim() });
        }
        return out;
    }

    function syncAssetFontsFromAssets(assetsList) {
        const seen = new Set();
        const fonts = [];
        for (const a of (Array.isArray(assetsList) ? assetsList : [])) {
            if (!a || a.kind !== 'font') continue;
            const family = String(a.family || a.label || (a.name ? a.name.replace(/\.[a-z0-9]+$/i, '') : '')).replace(/['"]/g, '').trim();
            if (!family) continue;
            const k = family.toLowerCase();
            if (seen.has(k)) continue;
            seen.add(k);
            fonts.push({ family, url: a.url || '', name: a.name || family });
        }
        store.assetFonts = fonts;
    }

    const creditsOnly = list => (list || []).filter(p => p && p.mode !== 'presentation');

    async function loadInitial() {
        const [suiteRes, dsRes, varRes, assetsRes] = await Promise.all([
            fetch('/api/credit-suite'),
            fetch('/api/credit-suite/data-sources').catch(() => null),
            fetch('/api/variables').catch(() => null),
            fetch('/api/custom-overlays/assets').catch(() => null)
        ]);
        const suiteData = await suiteRes.json();
        store.projects = creditsOnly(suiteData.projects);
        store.compositePresets = Array.isArray(suiteData.compositePresets) ? suiteData.compositePresets : [];
        store.compositePresetRevision = suiteData.revision || 0;
        store.themes = Array.isArray(suiteData.themes)
            ? suiteData.themes
            : (window.StreamPulseCreditSuiteEngine?.buildDefaultThemes?.() || []);
        store.capabilities = suiteData.capabilities || null;
        store.presentationOnAir = suiteData.transport?.mode === 'presentation' && Boolean(suiteData.transport.cueId);
        store.graphicLayersOnAir = Boolean(suiteData.graphicLayers?.layers?.length);
        const preferred = prefs.activeProjectId && store.projects.some(p => p.id === prefs.activeProjectId)
            ? prefs.activeProjectId
            : (store.projects.some(p => p.id === suiteData.activeProjectId) ? suiteData.activeProjectId : (store.projects[0]?.id || ''));
        store.activeProjectId = preferred;
        const active = store.projects.find(p => p.id === preferred) || store.projects[0];
        store.project = active ? clone(active) : null;
        store.dirty = false;
        store.undoStack = [];
        store.redoStack = [];
        if (store.project?.blocks?.length) {
            store.selection = { kind: 'block', id: store.project.blocks[0].id, trackId: null };
        }

        if (dsRes?.ok) store.dataSources = await dsRes.json();
        if (varRes?.ok) {
            const vData = await varRes.json();
            store.variablesMap = flattenVariables(vData);
            store.fontVariables = extractFontVariables(vData);
            variableFeed.setPayload({ ...vData, values: { ...store.variablesMap, ...vData.values } });
        }
        if (assetsRes?.ok) {
            const aData = await assetsRes.json();
            store.assets = Array.isArray(aData) ? aData : (aData.assets || []);
            syncAssetFontsFromAssets(store.assets);
        }
        try { await window.OverlayShared?.loadAssetFonts?.(true); } catch {}
        emit('init');
    }

    async function selectProject(id, { activate = true } = {}) {
        const found = store.projects.find(p => p.id === id);
        if (!found) return;
        lastUndoGroup = '';
        store.activeProjectId = found.id;
        store.project = clone(found);
        store.dirty = false;
        store.undoStack = [];
        store.redoStack = [];
        store.selectedClipIds = new Set();
        store.selection = found.blocks?.[0]
            ? { kind: 'block', id: found.blocks[0].id, trackId: null }
            : { kind: null, id: null, trackId: null };
        savePrefs({ activeProjectId: found.id });
        try {
            if (!activate || found.mode === 'presentation' || store.presentationOnAir || store.graphicLayersOnAir) { emit('project-switched'); return; }
            const res = await fetch('/api/credit-suite/activate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ projectId: found.id })
            });
            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                throw new Error(data.error || `Request failed (${res.status})`);
            }
        } catch (err) {
            window.StreamPulse?.toast?.(`"${found.name}" is open here but is not active in the overlay: ${err.message}`, 'error');
        }
        emit('project-switched');
    }

    async function saveProject() {
        if (!store.project) return null;
        if (inFlightSave) return inFlightSave;
        const seqAtStart = localMutationSeq;
        const projSnapshot = clone(store.project);
        store.saving = true;
        emit('save-status');
        inFlightSave = (async () => {
            try {
                const res = await fetch(`/api/credit-suite/projects/${encodeURIComponent(projSnapshot.id)}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ project: projSnapshot, setActive: projSnapshot.mode !== 'presentation' && !store.presentationOnAir && !store.graphicLayersOnAir })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Save failed');
                store.projects = data.state?.projects ? creditsOnly(data.state.projects) : store.projects;
                if (localMutationSeq === seqAtStart && store.project?.id === data.project?.id) {
                    store.project = clone(data.project);
                    store.dirty = false;
                }
                emit('saved');
                return data.project;
            } finally {
                store.saving = false;
                inFlightSave = null;
                emit('save-status');
            }
        })();
        return inFlightSave;
    }

    async function createNewProject(name = 'New Credit Sequence', mode = 'credits') {
        const engine = window.StreamPulseCreditSuiteEngine;
        const fresh = engine.normalizeProject({
            name, mode,
            ...(mode === 'presentation' ? { background: { type: 'transparent' } } : {}),
            blocks: mode === 'presentation' ? [
                { id: `slide-${Date.now()}-1`, type: 'composite', presentation: 'card', title: 'Opening Slide', composite: engine.defaultComposite() },
                { id: `slide-${Date.now()}-2`, type: 'featured', presentation: 'card', title: 'THANK YOU', subtitle: 'Hold until Next Slide', content: name }
            ] : [
                { id: `blk-${Date.now()}-1`, type: 'featured', presentation: 'card', title: name.toUpperCase(), subtitle: 'Opening Card', duration: 4 },
                { id: `blk-${Date.now()}-2`, type: 'role-split', presentation: 'crawl', title: 'Credits', rows: [{ id: 'r1', role: 'Director', name: 'Your Name', checked: true }] }
            ]
        });
        const res = await fetch('/api/credit-suite/projects', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ project: fresh, createNew: true, setActive: mode !== 'presentation' && !store.presentationOnAir && !store.graphicLayersOnAir })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Create failed');
        lastUndoGroup = '';
        store.projects = creditsOnly(data.state.projects);
        store.activeProjectId = data.project.id;
        store.project = clone(data.project);
        store.dirty = false;
        store.undoStack = [];
        store.redoStack = [];
        store.selectedClipIds = new Set();
        savePrefs({ activeProjectId: data.project.id });
        store.selection = data.project.blocks?.[0]
            ? { kind: 'block', id: data.project.blocks[0].id, trackId: null }
            : { kind: null, id: null, trackId: null };
        emit('project-switched');
        return data.project;
    }

    async function duplicateCurrentProject() {
        if (!store.project) return null;
        if (store.dirty) await saveProject();
        const res = await fetch(`/api/credit-suite/projects/${encodeURIComponent(store.project.id)}/duplicate`, {
            method: 'POST'
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Duplicate failed');
        store.projects = creditsOnly(data.state.projects);
        await selectProject(data.project.id);
        return data.project;
    }

    async function deleteCurrentProject() {
        if (!store.project) return null;
        const res = await fetch(`/api/credit-suite/projects/${encodeURIComponent(store.project.id)}`, {
            method: 'DELETE'
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Delete failed');
        store.projects = creditsOnly(data.state.projects);
        await selectProject(
            store.projects.some(p => p.id === data.state.activeProjectId) ? data.state.activeProjectId : store.projects[0]?.id
        );
        return data.state;
    }

    async function saveTheme(theme, { createNew = false } = {}) {
        const res = await fetch('/api/credit-suite/themes', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ theme, createNew })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to save theme');
        store.themes = data.themes || store.themes;
        emit('themes');
        return data.theme;
    }

    async function updateTheme(id, theme) {
        const res = await fetch(`/api/credit-suite/themes/${encodeURIComponent(id)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ theme })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to update theme');
        store.themes = data.themes || store.themes;
        emit('themes');
        return data.theme;
    }

    async function deleteTheme(id) {
        const res = await fetch(`/api/credit-suite/themes/${encodeURIComponent(id)}`, { method: 'DELETE' });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to delete theme');
        store.themes = data.themes || store.themes;
        emit('themes');
        return store.themes;
    }

    async function resetThemes() {
        const res = await fetch('/api/credit-suite/themes/reset', { method: 'POST' });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to restore themes');
        store.themes = data.themes || store.themes;
        emit('themes');
        return store.themes;
    }

    async function pullDataSource(block) {
        const res = await fetch('/api/credit-suite/data-sources/pull', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ block })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Data source pull failed');
        return data;
    }

    async function sendRemoteTransport(action, params = {}) {
        const res = await fetch(`/api/credit-suite/${encodeURIComponent(action)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ projectId: store.project?.id, ...params })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `Transport "${action}" failed`);
        return data;
    }

    async function startExport(opts) {
        if (!store.project) return null;
        if (store.dirty || inFlightSave) await saveProject();
        const res = await fetch('/api/credit-suite/export', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ projectId: store.project.id, ...opts })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Export failed to start');
        store.activeExportJob = data.job;
        emit('export');
        return data.job;
    }

    async function cancelExport() {
        if (!store.activeExportJob?.id) return;
        const res = await fetch(`/api/credit-suite/export/${encodeURIComponent(store.activeExportJob.id)}`, {
            method: 'DELETE'
        });
        const data = await res.json().catch(() => ({}));
        if (data.job) store.activeExportJob = data.job;
        emit('export');
    }

    async function refreshAssets() {
        try {
            const res = await fetch('/api/custom-overlays/assets', { cache: 'no-store' });
            if (res.ok) {
                const aData = await res.json();
                store.assets = Array.isArray(aData) ? aData : (aData.assets || []);
                syncAssetFontsFromAssets(store.assets);
                try { await window.OverlayShared?.loadAssetFonts?.(true); } catch {}
                emit('fonts');
            }
        } catch {}
    }

    function connectWs() {
        if (store.ws && (store.ws.readyState === WebSocket.OPEN || store.ws.readyState === WebSocket.CONNECTING)) return;
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${proto}//${window.location.host}`);
        store.ws = ws;
        emit('connection');
        ws.onopen = () => {
            fetch('/api/credit-suite/layer-presets').then(response => response.ok ? response.json() : null).then(data => {
                if (!data || !Array.isArray(data.presets) || data.revision < (store.compositePresetRevision || 0)) return;
                store.compositePresets = data.presets;
                store.compositePresetRevision = data.revision || 0;
                emit('outliner-ui');
            }).catch(() => {});
        };
        ws.onmessage = ev => {
            try {
                const msg = JSON.parse(ev.data);
                if (msg.type === 'credit-suite-transport' && msg.data?.mode === 'presentation-layers') store.graphicLayersOnAir = Boolean(msg.data.layers?.length);
                else if (msg.type === 'credit-suite-transport') store.presentationOnAir = msg.data?.mode === 'presentation' && Boolean(msg.data.cueId);
                if (msg.type !== 'variables-update') variableFeed.handleMessage(msg);
                if (msg.type === 'credit-suite-update' && Array.isArray(msg.data?.compositePresets)
                    && msg.data.revision >= (store.compositePresetRevision || 0)) {
                    store.compositePresets = msg.data.compositePresets;
                    store.compositePresetRevision = msg.data.revision;
                    emit('outliner-ui');
                }
                if (msg.type === 'credit-suite-export-progress' && msg.data) {
                    if (!store.activeExportJob || store.activeExportJob.id === msg.data.id) {
                        store.activeExportJob = msg.data;
                        emit('export');
                    }
                } else if (msg.type === 'variables-update') {
                    clearTimeout(varFetchTimer);
                    varFetchTimer = setTimeout(() => {
                        fetch('/api/variables')
                            .then(r => r.ok ? r.json() : null)
                            .then(d => {
                                if (d) {
                                    store.variablesMap = flattenVariables(d);
                                    store.fontVariables = extractFontVariables(d);
                                    variableFeed.setPayload({ ...d, values: { ...store.variablesMap, ...d.values } });
                                    variableFeed.configure();
                                    emit('variables');
                                }
                            })
                            .catch(() => {});
                    }, 220);
                }
            } catch {}
        };
        ws.onclose = () => {
            if (store.ws !== ws) return;
            store.ws = null;
            setTimeout(() => {
                if (!store.ws) connectWs();
            }, 3500);
        };
    }

    const CLIP_STYLE_KEYS = [
        'fontFamily', 'fontSize', 'fontWeight', 'textAlign', 'letterSpacing',
        'italic', 'underline', 'uppercase', 'textShadow', 'textEffects',
        'textColor', 'iconColor', 'fillColor', 'fillColor2', 'fillGradient', 'fillAngle',
        'borderStyle', 'borderWidth', 'borderRadius', 'borderAnim', 'borderAnimSpeed',
        'borderColor', 'borderColor2', 'shadow',
        'filterBrightness', 'filterContrast', 'filterSaturate', 'filterBlur', 'filterGrayscale',
        'opacity', 'numberAnim'
    ];

    function copySelectedStyle() {
        const block = getSelectedBlock();
        if (block) {
            const engine = window.StreamPulseCreditSuiteEngine;
            const normStyle = engine?.normalizeBlockStyle ? engine.normalizeBlockStyle(block.style || {}) : clone(block.style || {});
            store.styleClipboard = {
                kind: 'block',
                sourceLabel: String(block.title || block.type || 'Block').slice(0, 48),
                style: clone(normStyle),
                padding: {
                    paddingTop: block.paddingTop ?? '',
                    paddingBottom: block.paddingBottom ?? '',
                    paddingH: block.paddingH ?? ''
                },
                variableBindings: Object.fromEntries(Object.entries(block.variableBindings || {}).filter(([path]) =>
                    path.startsWith('style.') || ['paddingTop', 'paddingBottom', 'paddingH'].includes(path)))
            };
            emit('clipboard');
            return store.styleClipboard;
        }
        const selClip = getSelectedClip();
        if (selClip?.clip) {
            const c = selClip.clip;
            const clipStyle = {};
            for (const k of CLIP_STYLE_KEYS) {
                if (c[k] !== undefined) clipStyle[k] = c[k];
            }
            store.styleClipboard = {
                kind: 'clip',
                sourceLabel: String(c.name || c.elementType || 'Clip').slice(0, 48),
                clipStyle: clone(clipStyle),
                variableBindings: Object.fromEntries(Object.entries(c.variableBindings || {}).filter(([path]) => CLIP_STYLE_KEYS.includes(path.split('.')[0])))
            };
            emit('clipboard');
            return store.styleClipboard;
        }
        return null;
    }

    function pasteStyleToSelection() {
        const cb = store.styleClipboard;
        if (!cb || !store.project) return null;
        const engine = window.StreamPulseCreditSuiteEngine;
        const applyBindings = (target, kind) => {
            const current = target.variableBindings || {};
            for (const path of Object.keys(current)) {
                if (kind === 'block' ? path.startsWith('style.') || /^padding(Top|Bottom|H)$/.test(path) : CLIP_STYLE_KEYS.includes(path.split('.')[0])) delete current[path];
            }
            const aliases = {
                headingFont: 'fontFamily', contentFont: 'fontFamily', headingSize: 'fontSize', contentSize: 'fontSize',
                headingWeight: 'fontWeight', contentWeight: 'fontWeight', headingColor: 'textColor', contentColor: 'textColor',
                align: 'textAlign', bgColor: 'fillColor', bgRadius: 'borderRadius'
            };
            const reverse = { fontFamily: 'contentFont', fontSize: 'contentSize', fontWeight: 'contentWeight', textColor: 'contentColor', textAlign: 'align', fillColor: 'bgColor', borderRadius: 'bgRadius' };
            for (const [path, token] of Object.entries(cb.variableBindings || {})) {
                let destination = path;
                if (cb.kind !== kind) {
                    if (kind === 'clip') {
                        if (!path.startsWith('style.')) continue;
                        const key = path.slice(6);
                        destination = aliases[key] || key;
                    } else destination = `style.${reverse[path] || path}`;
                }
                if (engine.bindingPath(target, destination)) current[destination] = token;
            }
            target.variableBindings = current;
        };

        const block = getSelectedBlock();
        if (block) {
            mutateProject(p => {
                const target = p.blocks.find(b => b.id === block.id);
                if (!target) return;
                if (cb.kind === 'block') {
                    target.style = engine?.normalizeBlockStyle
                        ? engine.normalizeBlockStyle(clone(cb.style || {}))
                        : clone(cb.style || {});
                    target.paddingTop = cb.padding?.paddingTop ?? '';
                    target.paddingBottom = cb.padding?.paddingBottom ?? '';
                    target.paddingH = cb.padding?.paddingH ?? '';
                } else if (cb.kind === 'clip' && cb.clipStyle) {
                    const cs = cb.clipStyle;
                    const nextStyle = { ...(target.style || {}) };
                    if (cs.fontFamily !== undefined) {
                        nextStyle.headingFont = cs.fontFamily;
                        nextStyle.contentFont = cs.fontFamily;
                    }
                    if (cs.fontWeight) nextStyle.headingWeight = cs.fontWeight;
                    if (cs.textAlign) nextStyle.align = cs.textAlign;
                    if (cs.letterSpacing !== undefined) nextStyle.letterSpacing = cs.letterSpacing;
                    if (cs.italic !== undefined) nextStyle.italic = Boolean(cs.italic);
                    if (cs.underline !== undefined) nextStyle.underline = Boolean(cs.underline);
                    if (cs.uppercase !== undefined) nextStyle.uppercase = cs.uppercase ? true : '';
                    if (cs.textShadow !== undefined) nextStyle.textShadow = Boolean(cs.textShadow);
                    if (cs.textEffects) nextStyle.textEffects = clone(cs.textEffects);
                    else delete nextStyle.textEffects;
                    if (cs.textColor) {
                        nextStyle.headingColor = cs.textColor;
                        nextStyle.contentColor = cs.textColor;
                    }
                    if (cs.iconColor) nextStyle.iconColor = cs.iconColor;
                    if (cs.fillColor) {
                        nextStyle.bgColor = cs.fillColor;
                        if (!(nextStyle.bgOpacity > 0)) nextStyle.bgOpacity = 0.75;
                    }
                    if (cs.borderRadius !== undefined) nextStyle.bgRadius = cs.borderRadius;
                    if (cs.borderStyle !== undefined) nextStyle.borderStyle = cs.borderStyle;
                    if (cs.borderWidth !== undefined) nextStyle.borderWidth = cs.borderWidth;
                    if (cs.borderColor) nextStyle.borderColor = cs.borderColor;
                    if (cs.borderColor2) nextStyle.borderColor2 = cs.borderColor2;
                    if (cs.borderAnim !== undefined) nextStyle.borderAnim = cs.borderAnim;
                    if (cs.borderAnimSpeed !== undefined) nextStyle.borderAnimSpeed = cs.borderAnimSpeed;
                    if (cs.opacity !== undefined) nextStyle.opacity = Math.max(0.05, Number(cs.opacity) || 1);
                    if (cs.numberAnim) nextStyle.numberAnim = clone(cs.numberAnim);
                    else delete nextStyle.numberAnim;
                    target.style = engine?.normalizeBlockStyle ? engine.normalizeBlockStyle(nextStyle) : nextStyle;
                }
                applyBindings(target, 'block');
            }, { reason: 'project-structure' });
            return { applied: 1, sourceLabel: cb.sourceLabel };
        }

        const selClip = getSelectedClip();
        if (selClip?.clip) {
            const targetIds = store.selectedClipIds && store.selectedClipIds.size > 0
                ? new Set(store.selectedClipIds)
                : new Set([selClip.clip.id]);
            let count = 0;
            mutateProject(p => {
                for (const tr of (p.tracks || [])) {
                    for (const c of (tr.clips || [])) {
                        if (!targetIds.has(c.id)) continue;
                        count++;
                        if (cb.kind === 'clip' && cb.clipStyle) {
                            if (!cb.clipStyle.textEffects) delete c.textEffects;
                            if (!cb.clipStyle.numberAnim) delete c.numberAnim;
                            for (const k of CLIP_STYLE_KEYS) {
                                if (cb.clipStyle[k] !== undefined) c[k] = typeof cb.clipStyle[k] === 'object' ? clone(cb.clipStyle[k]) : cb.clipStyle[k];
                            }
                        } else if (cb.kind === 'block' && cb.style) {
                            const bs = cb.style;
                            if (bs.headingFont || bs.contentFont) c.fontFamily = bs.headingFont || bs.contentFont;
                            if (bs.headingWeight || bs.contentWeight) c.fontWeight = bs.headingWeight || bs.contentWeight;
                            if (bs.align) c.textAlign = bs.align;
                            if (bs.letterSpacing !== undefined) c.letterSpacing = bs.letterSpacing;
                            c.italic = Boolean(bs.italic);
                            c.underline = Boolean(bs.underline);
                            c.uppercase = bs.uppercase === true;
                            c.textShadow = Boolean(bs.textShadow);
                            if (bs.textEffects) c.textEffects = clone(bs.textEffects);
                            else delete c.textEffects;
                            if (bs.headingColor || bs.contentColor) c.textColor = bs.headingColor || bs.contentColor;
                            if (bs.iconColor) c.iconColor = bs.iconColor;
                            if (bs.bgColor && Number(bs.bgOpacity) > 0) c.fillColor = bs.bgColor;
                            if (bs.bgRadius !== undefined) c.borderRadius = bs.bgRadius;
                            c.borderStyle = bs.borderStyle || 'none';
                            c.borderWidth = Number(bs.borderWidth) || 0;
                            if (bs.borderColor) c.borderColor = bs.borderColor;
                            if (bs.borderColor2) c.borderColor2 = bs.borderColor2;
                            c.borderAnim = bs.borderAnim || 'none';
                            c.borderAnimSpeed = Number(bs.borderAnimSpeed) || 3;
                            if (bs.opacity !== undefined) c.opacity = Number(bs.opacity);
                            if (bs.numberAnim) c.numberAnim = clone(bs.numberAnim);
                            else delete c.numberAnim;
                        }
                        applyBindings(c, 'clip');
                    }
                }
            }, { reason: 'project-structure' });
            return count ? { applied: count, sourceLabel: cb.sourceLabel } : null;
        }

        return null;
    }

    function disconnectWs() {
        clearTimeout(varFetchTimer);
        variableFeed.destroy();
        const ws = store.ws;
        store.ws = null;
        if (ws) {
            ws.onclose = null;
            try { ws.close(); } catch {}
        }
    }

    return {
        store,
        variableFeed,
        subscribe,
        emit,
        mutateProject,
        undo,
        redo,
        setSelection,
        toggleClipSelection,
        setClipSelectionSet,
        setStudioView,
        setOutlinerTab,
        setInspectorTab,
        setBackdrop,
        setShowGuides,
        setTimelineZoom,
        setSolved,
        getSelectedBlock,
        getSelectedClip,
        copySelectedStyle,
        pasteStyleToSelection,
        loadInitial,
        selectProject,
        saveProject,
        createNewProject,
        duplicateCurrentProject,
        deleteCurrentProject,
        saveTheme,
        updateTheme,
        deleteTheme,
        resetThemes,
        pullDataSource,
        sendRemoteTransport,
        startExport,
        cancelExport,
        refreshAssets,
        connectWs,
        disconnectWs
    };
}
