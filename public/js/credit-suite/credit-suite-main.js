import { createCreditSuiteState } from './credit-suite-state.js';
import { mountCreditSuiteBlocks } from './credit-suite-blocks.js';
import { mountCreditSuiteStage } from './credit-suite-stage.js';
import { mountCreditSuiteTimeline } from './credit-suite-timeline.js';
import { mountCreditSuiteInspector } from './credit-suite-inspector.js';
import { mountCreditSuiteContent } from './credit-suite-content.js';
import { mountCreditPresentationStudio } from './credit-suite-presentation-studio.js';
import { compositeSelection, removeCompositeLayers } from './credit-suite-composite.js';
import { openStudioDialog } from '../studio-dialog.js';

function esc(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function initCreditSuiteStudio() {
    const state = createCreditSuiteState();
    let timelineApi = null;

    const stageApi = mountCreditSuiteStage({
        state,
        onTimeTick: frame => {
            timelineApi?.updatePlayhead(frame.timeSec);
        }
    });

    const blocksApi = mountCreditSuiteBlocks({
        state,
        seekToTime: t => stageApi.seek(t)
    });

    timelineApi = mountCreditSuiteTimeline({
        state,
        stage: stageApi,
        blocksApi
    });

    mountCreditSuiteInspector({ state, stage: stageApi });
    const contentApi = mountCreditSuiteContent({ state, blocksApi });
    mountCreditPresentationStudio({ state, stage: stageApi });

    const studioShell = document.getElementById('cs-studio-shell');
    const contentView = document.getElementById('cs-content-view');
    const mainViewBtns = document.querySelectorAll('[data-cs-main-view]');
    const viewHashes = {
        credits: { studio: 'credit-design', content: 'credits-content', timing: 'timing-timeline' },
        presentation: { studio: 'slide-design', content: 'presentation-content', timing: 'timing-builds', live: 'live-operation' }
    };
    const routes = {
        credits: ['credits', 'studio'], 'credit-design': ['credits', 'studio'],
        'credits-content': ['credits', 'content'], 'timing-timeline': ['credits', 'timing'],
        presentation: ['presentation', 'studio'], 'slide-design': ['presentation', 'studio'],
        'presentation-content': ['presentation', 'content'], 'timing-builds': ['presentation', 'timing'],
        'live-operation': ['presentation', 'live']
    };
    let routing = false, routeReady = false;
    const normalLinkClick = event => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
    function writeViewHash(method = 'replaceState') {
        const mode = state.store.project?.mode === 'presentation' ? 'presentation' : 'credits';
        const hash = viewHashes[mode][state.store.studioView] || viewHashes[mode].studio;
        if (location.hash !== `#${hash}`) history[method](null, '', `#${hash}`);
    }
    mainViewBtns.forEach(btn => {
        btn.addEventListener('click', event => {
            if (!normalLinkClick(event)) return;
            event.preventDefault();
            routing = true;
            state.setStudioView(btn.dataset.csMainView);
            routing = false;
            writeViewHash('pushState');
        });
    });

    let lastRenderedView = '';
    function syncMainView(force = false) {
        const presentation = state.store.project?.mode === 'presentation';
        if (!presentation && state.store.studioView === 'live') {
            state.setStudioView('studio');
            return;
        }
        const view = state.store.studioView;
        const signature = `${presentation}:${view}`;
        if (!force && signature === lastRenderedView) return;
        lastRenderedView = signature;
        const isContent = view === 'content';
        studioShell?.classList.toggle('cs-view-timing', presentation && view === 'timing');
        studioShell?.classList.toggle('cs-view-live', presentation && view === 'live');
        if (studioShell) studioShell.style.display = isContent ? 'none' : 'flex';
        if (contentView) contentView.style.display = isContent ? 'block' : 'none';
        mainViewBtns.forEach(btn => {
            btn.hidden = !presentation && btn.dataset.csMainView === 'live';
            btn.classList.toggle('active', btn.dataset.csMainView === view);
            btn.setAttribute('aria-selected', String(btn.dataset.csMainView === view));
            const hash = viewHashes[presentation ? 'presentation' : 'credits'][btn.dataset.csMainView];
            if (hash) btn.setAttribute('href', `#${hash}`);
        });
        const studioLabel = document.querySelector('[data-cs-main-view="studio"] [data-cs-view-label]');
        if (studioLabel) studioLabel.textContent = presentation ? 'Slide Design' : 'Credit Design';
        const timingLabel = document.querySelector('[data-cs-timing-label]');
        if (timingLabel) timingLabel.textContent = presentation ? 'Timing & Builds' : 'Timing & Timeline';
        if (isContent) {
            stageApi.pause();
            contentApi.render();
        } else {
            stageApi.flushIfStale?.();
        }
    }

    const projSelect = document.getElementById('cs-project-select');
    const dirtyPill = document.getElementById('cs-dirty-pill');
    const saveBtn = document.getElementById('cs-btn-save');
    const undoBtn = document.getElementById('cs-btn-undo');
    const redoBtn = document.getElementById('cs-btn-redo');
    const newBtn = document.getElementById('cs-btn-new');
    const moreBtn = document.getElementById('cs-btn-proj-more');
    const overflowMenu = document.getElementById('cs-proj-overflow-menu');
    const dupBtn = document.getElementById('cs-btn-dup');
    const delBtn = document.getElementById('cs-btn-del');
    const exportBtn = document.getElementById('cs-btn-open-export');
    const jsonExportBtn = document.getElementById('cs-btn-json-export');
    const jsonImportInput = document.getElementById('cs-json-import');
    const jsonImportBtn = document.getElementById('cs-btn-json-import');

    function closeOverflowMenu() {
        overflowMenu?.classList.remove('open');
        moreBtn?.setAttribute('aria-expanded', 'false');
    }

    moreBtn?.addEventListener('click', ev => {
        ev.stopPropagation();
        const isOpen = overflowMenu?.classList.toggle('open');
        moreBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    });
    document.addEventListener('click', ev => {
        if (overflowMenu?.classList.contains('open') && !ev.target.closest('.cs-overflow-wrap')) {
            closeOverflowMenu();
        }
    });

    let lastProjSelectSig = '';
    let modeProjects = {};
    try { modeProjects = JSON.parse(localStorage.getItem('streampulse.credit-suite.libraries') || '{}') || {}; } catch {}
    const projectMode = project => project?.mode === 'presentation' ? 'presentation' : 'credits';
    function syncTopBar() {
        const s = state.store;
        const mode = projectMode(s.project);
        document.querySelectorAll('[data-cs-project-mode]').forEach(button => {
            const active = button.dataset.csProjectMode === mode;
            button.classList.toggle('active', active); button.setAttribute('aria-selected', String(active));
        });
        document.getElementById('cs-mode-description').textContent = mode === 'presentation'
            ? 'Slides and item builds. Preview locally, then Take to OBS.'
            : 'Continuous rolls and timed credit cards. Use a copy to create presentation slides.';
        const presentationStudio = document.getElementById('cs-open-presentation-studio');
        if (presentationStudio) {
            presentationStudio.hidden = mode !== 'presentation';
            const slide = s.selection.kind === 'block' ? `&slide=${encodeURIComponent(s.selection.id)}` : '';
            presentationStudio.href = `/tools/presentation-studio.html?project=${encodeURIComponent(s.project?.id || '')}${slide}`;
        }
        document.getElementById('cs-btn-presentation-copy').hidden = mode === 'presentation';
        newBtn.textContent = mode === 'presentation' ? '+ New Presentation' : '+ New Credits';
        document.title = `StreamPulse - Graphics & Credits Studio - ${mode === 'presentation' ? 'Presentation' : 'Scrolling Credits'}`;
        if (s.project && modeProjects[mode] !== s.project.id) {
            modeProjects[mode] = s.project.id;
            try { localStorage.setItem('streampulse.credit-suite.libraries', JSON.stringify(modeProjects)); } catch {}
        }
        if (projSelect) {
            const sig = `${s.project?.id || ''}|${(s.projects || []).map(p => `${p.id}:${p.name}`).join('|')}`;
            if (sig !== lastProjSelectSig) {
                lastProjSelectSig = sig;
                projSelect.innerHTML = (s.projects || []).filter(p => projectMode(p) === mode).map(p =>
                    `<option value="${esc(p.id)}" ${p.id === s.project?.id ? 'selected' : ''}>${esc(p.name)}</option>`
                ).join('');
            }
        }
        if (dirtyPill) {
            if (s.saving) {
                dirtyPill.textContent = 'Saving...';
                dirtyPill.className = 'cs-pill dirty';
            } else if (s.dirty) {
                dirtyPill.textContent = 'Unsaved Changes';
                dirtyPill.className = 'cs-pill dirty';
            } else {
                dirtyPill.textContent = 'Saved';
                dirtyPill.className = 'cs-pill saved';
            }
        }
        if (undoBtn) undoBtn.disabled = !s.undoStack.length;
        if (redoBtn) redoBtn.disabled = !s.redoStack.length;
        if (delBtn) delBtn.disabled = (s.projects || []).length <= 1;
    }

    async function switchProject(id, { activate = true } = {}) {
        if (state.store.dirty && !await openStudioDialog({
            title: 'Switch Project?', content: '<p>Discard unsaved edits and open the other project? This does not convert your project or take a presentation live.</p>', accept: 'Discard & Switch'
        })) {
            lastProjSelectSig = '';
            syncTopBar();
            return false;
        }
        await state.selectProject(id, { activate });
        return true;
    }
    projSelect?.addEventListener('change', () => switchProject(projSelect.value));
    async function navigateRoute([mode, view], { createIfMissing = false } = {}) {
        routing = true;
        try {
            if (mode !== projectMode(state.store.project)) {
                const projects = state.store.projects.filter(project => projectMode(project) === mode);
                const target = projects.find(project => project.id === modeProjects[mode]) || projects[0];
                if (target) {
                    if (!await switchProject(target.id, { activate: false })) return false;
                } else if (createIfMissing) {
                    await createProject(mode);
                } else {
                    document.dispatchEvent(new CustomEvent('cs-presentation-error', { detail: `No saved ${mode === 'presentation' ? 'presentation' : 'credits project'} is available for this link.` }));
                    return false;
                }
                if (mode !== projectMode(state.store.project)) return false;
            }
            state.setStudioView(view);
            return true;
        } finally { routing = false; }
    }
    document.querySelectorAll('[data-cs-project-mode]').forEach(button => button.addEventListener('click', async event => {
        if (!normalLinkClick(event)) return;
        event.preventDefault();
        const mode = button.dataset.csProjectMode;
        if (mode === projectMode(state.store.project)) return;
        if (await navigateRoute([mode, 'studio'], { createIfMissing: true })) writeViewHash('pushState');
    }));
    window.addEventListener('hashchange', async () => {
        if (!routeReady) return;
        const route = routes[location.hash.slice(1).toLowerCase()];
        if (route && !await navigateRoute(route)) writeViewHash();
    });

    saveBtn?.addEventListener('click', () => {
        state.saveProject().catch(err => window.alert(err.message));
    });
    undoBtn?.addEventListener('click', () => state.undo());
    redoBtn?.addEventListener('click', () => state.redo());
    exportBtn?.addEventListener('click', () => {
        if (state.store.studioView !== 'studio') state.setStudioView('studio');
        state.setInspectorTab('export');
    });

    async function createProject(mode = projectMode(state.store.project)) {
        const values = await openStudioDialog({
            title: mode === 'presentation' ? 'New Presentation' : 'New Scrolling Credits',
            content: `${state.store.dirty ? '<p>Unsaved edits will be discarded when creating this project.</p>' : ''}
                <label class="cs-field">Project Name<input name="name" value="${mode === 'presentation' ? 'New Presentation' : 'New Credit Sequence'}" required maxlength="120"></label>
                <p class="cs-audio-help">${mode === 'presentation' ? 'Starts with a transparent background for graphics over video. Add a Lower Third from Add Slide, or choose a project background for full-screen output. Play Slide previews locally; Take Selected controls OBS.' : 'A continuous credit roll with optional timed cards. Existing credit projects remain in Scrolling Credits; Make Presentation Copy preserves the original.'}</p>`,
            accept: 'Create Project'
        });
        if (values?.name?.trim()) {
            await state.createNewProject(values.name.trim(), mode).catch(err => {
                document.dispatchEvent(new CustomEvent('cs-presentation-error', { detail: err.message }));
            });
        }
    }
    newBtn?.addEventListener('click', () => createProject());

    dupBtn?.addEventListener('click', () => {
        closeOverflowMenu();
        state.duplicateCurrentProject().catch(err => window.alert(err.message));
    });

    delBtn?.addEventListener('click', () => {
        closeOverflowMenu();
        if (!state.store.project) return;
        if (!window.confirm(`Delete project "${state.store.project.name}"?`)) return;
        state.deleteCurrentProject().catch(err => window.alert(err.message));
    });

    jsonExportBtn?.addEventListener('click', () => {
        closeOverflowMenu();
        if (!state.store.project) return;
        const blob = new Blob([JSON.stringify(state.store.project, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${state.store.project.id || 'credit-suite'}.json`;
        a.click();
        URL.revokeObjectURL(url);
    });

    jsonImportBtn?.addEventListener('click', () => {
        closeOverflowMenu();
        if (state.store.dirty && !window.confirm('Discard unsaved changes and import a JSON project?')) return;
        jsonImportInput?.click();
    });
    jsonImportInput?.addEventListener('change', () => {
        const file = jsonImportInput.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onerror = () => {
            window.alert('Import failed: could not read file');
            jsonImportInput.value = '';
        };
        reader.onload = async () => {
            try {
                const parsed = JSON.parse(reader.result);
                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                    throw new Error('JSON file must contain a Graphics & Credits Studio project object');
                }
                const engine = window.StreamPulseCreditSuiteEngine;
                const norm = engine.normalizeProject({ ...parsed, id: `${parsed.id || 'imported'}-${Date.now().toString(36)}` });
                const res = await fetch('/api/credit-suite/projects', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ project: norm, createNew: true, setActive: true })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Import failed');
                state.store.projects = data.state.projects;
                await state.selectProject(data.project.id);
            } catch (err) {
                window.alert(`Import failed: ${err.message}`);
            }
            jsonImportInput.value = '';
        };
        reader.readAsText(file);
    });

    function isAnyModalOpen() {
        return Boolean(
            document.querySelector('.mp-backdrop, .ip-backdrop, .cs-modal-backdrop:not([hidden])')
            || document.querySelector('.cs-studio-dialog[open]')
            || document.getElementById('cs-bulk-modal')?.classList.contains('open')
        );
    }

    // Global Keyboard Shortcuts
    window.addEventListener('keydown', ev => {
        const tag = (ev.target?.tagName || '').toLowerCase();
        const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select' || ev.target?.isContentEditable;
        if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 's') {
            ev.preventDefault();
            state.saveProject().catch(err => window.alert(err.message));
            return;
        }
        if (isAnyModalOpen()) {
            if (ev.key === 'Escape') {
                document.getElementById('cs-bulk-modal')?.classList.remove('open');
            }
            return;
        }
        if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'z' && !isTyping) {
            ev.preventDefault();
            if (ev.shiftKey) state.redo();
            else state.undo();
            return;
        }
        if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'y' && !isTyping) {
            ev.preventDefault();
            state.redo();
            return;
        }
        if ((ev.metaKey || ev.ctrlKey) && ev.altKey && !isTyping && state.store.studioView === 'studio') {
            if (ev.code === 'KeyC') {
                ev.preventDefault();
                state.copySelectedStyle();
                return;
            }
            if (ev.code === 'KeyV') {
                ev.preventDefault();
                state.pasteStyleToSelection();
                return;
            }
        }
        const layerEditing = ['studio', 'timing'].includes(state.store.studioView) &&
            state.store.compositeKeyboardTarget && state.store.selection.kind === 'block';
        const checkbox = tag === 'input' && ev.target.type === 'checkbox';
        if ((ev.key === 'Delete' || ev.key === 'Backspace') && layerEditing && (!isTyping || checkbox)) {
            const block = state.getSelectedBlock();
            if (block?.type === 'composite') {
                ev.preventDefault();
                removeCompositeLayers(state, block.id, compositeSelection(block, state).map(item => item.id));
                return;
            }
        }
        if (isTyping || state.store.studioView !== 'studio') return;
        const isInteractiveTarget = tag === 'button' || tag === 'a' || tag === 'summary' || ev.target?.getAttribute?.('role') === 'button';
        if (ev.key === 'Delete' || ev.key === 'Backspace') {
            if (state.store.selectedClipIds && state.store.selectedClipIds.size > 1) {
                ev.preventDefault();
                const ids = new Set(state.store.selectedClipIds);
                state.mutateProject(p => {
                    for (const tr of p.tracks) {
                        tr.clips = tr.clips.filter(c => !ids.has(c.id));
                    }
                }, { reason: 'project-structure' });
                state.setSelection(null, null);
                return;
            }
            const sel = state.store.selection;
            if (sel.kind === 'block' && sel.id) {
                ev.preventDefault();
                state.mutateProject(p => {
                    p.blocks = p.blocks.filter(b => b.id !== sel.id);
                }, { reason: 'project-structure' });
                state.setSelection(null, null);
                return;
            }
            if (sel.kind === 'clip' && sel.id) {
                ev.preventDefault();
                state.mutateProject(p => {
                    for (const tr of p.tracks) {
                        tr.clips = tr.clips.filter(c => c.id !== sel.id);
                    }
                }, { reason: 'project-structure' });
                state.setSelection(null, null);
                return;
            }
        }
        if (ev.code === 'Space' && !isInteractiveTarget) {
            ev.preventDefault();
            stageApi.togglePlay();
        } else if (ev.key === 'ArrowLeft') {
            ev.preventDefault();
            stageApi.pause();
            stageApi.seek(Math.max(0, stageApi.getTime() - (ev.shiftKey ? 5 : 0.5)));
        } else if (ev.key === 'ArrowRight') {
            ev.preventDefault();
            stageApi.pause();
            stageApi.seek(stageApi.getTime() + (ev.shiftKey ? 5 : 0.5));
        }
    });

    window.addEventListener('beforeunload', ev => {
        if (state.store.dirty) {
            ev.preventDefault();
            ev.returnValue = '';
        }
    });

    window.addEventListener('pagehide', () => {
        state.disconnectWs();
        stageApi.destroy();
        timelineApi?.destroy?.();
    });

    state.subscribe(reason => {
        syncTopBar();
        if (['studio-view', 'init', 'project-switched'].includes(reason)) {
            syncMainView(reason === 'init');
            if (routeReady && !routing && reason !== 'init') writeViewHash();
        }
    });

    state.loadInitial()
        .then(async () => {
            routeReady = true;
            const route = routes[location.hash.slice(1).toLowerCase()];
            if (route) await navigateRoute(route);
            else if (!location.hash) writeViewHash();
            syncTopBar();
            syncMainView(true);
            state.connectWs();
        })
        .catch(err => console.error('[Credit Suite Init]', err));
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCreditSuiteStudio);
} else {
    initCreditSuiteStudio();
}
