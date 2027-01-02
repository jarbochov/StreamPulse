import { createCreditSuiteState } from './credit-suite-state.js';
import { mountCreditSuiteBlocks } from './credit-suite-blocks.js';
import { mountCreditSuiteStage } from './credit-suite-stage.js';
import { mountCreditSuiteTimeline } from './credit-suite-timeline.js';
import { mountCreditSuiteInspector } from './credit-suite-inspector.js';
import { mountCreditSuiteContent } from './credit-suite-content.js';
import { mountPresentationPreviewOptions } from './credit-suite-preview-options.js';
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

    const legacyPresentationHashes = new Set(['presentation', 'slide-design', 'presentation-content', 'timing-builds', 'live-operation']);
    if (legacyPresentationHashes.has(location.hash.slice(1).toLowerCase())) {
        location.replace('/tools/presentation-studio.html');
        return;
    }

    const studioShell = document.getElementById('cs-studio-shell');
    const contentView = document.getElementById('cs-content-view');
    const timelineDock = studioShell?.querySelector('.cs-timeline-dock');
    const transportBar = studioShell?.querySelector('.cs-transport-bar');
    const previewOptions = transportBar ? mountPresentationPreviewOptions(transportBar) : null;
    previewOptions?.sync(true);
    const mainViewBtns = document.querySelectorAll('[data-cs-main-view]');
    const viewHashes = { studio: 'credit-design', content: 'credits-content', timing: 'timing-timeline' };
    const routes = {
        credits: 'studio', 'credit-design': 'studio',
        'credits-content': 'content', 'timing-timeline': 'timing'
    };
    let routing = false, routeReady = false;
    const normalLinkClick = event => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
    function writeViewHash(method = 'replaceState') {
        const hash = viewHashes[state.store.studioView] || viewHashes.studio;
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
        if (state.store.studioView === 'live') {
            state.setStudioView('studio');
            return;
        }
        const view = state.store.studioView;
        if (!force && view === lastRenderedView) return;
        lastRenderedView = view;
        const isContent = view === 'content';
        const isTiming = view === 'timing';
        studioShell?.classList.toggle('cs-view-timing', isTiming);
        if (timelineDock) timelineDock.hidden = !isTiming;
        if (studioShell) studioShell.style.display = isContent ? 'none' : 'flex';
        if (contentView) contentView.style.display = isContent ? 'block' : 'none';
        mainViewBtns.forEach(btn => {
            btn.hidden = false;
            btn.classList.toggle('active', btn.dataset.csMainView === view);
            btn.setAttribute('aria-selected', String(btn.dataset.csMainView === view));
            const hash = viewHashes[btn.dataset.csMainView];
            if (hash) btn.setAttribute('href', `#${hash}`);
        });
        if (isContent) {
            previewOptions?.close();
            stageApi.pause();
            contentApi.render();
        } else {
            previewOptions?.sync(true);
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
    function syncTopBar() {
        const s = state.store;
        if (newBtn) newBtn.textContent = '+ New Credits';
        document.title = 'StreamPulse - Credits Studio';
        if (projSelect) {
            const sig = `${s.project?.id || ''}|${(s.projects || []).map(p => `${p.id}:${p.name}`).join('|')}`;
            if (sig !== lastProjSelectSig) {
                lastProjSelectSig = sig;
                projSelect.innerHTML = (s.projects || []).map(p =>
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
            title: 'Switch Project?', content: '<p>Discard unsaved edits and open the other credits project?</p>', accept: 'Discard & Switch'
        })) {
            lastProjSelectSig = '';
            syncTopBar();
            return false;
        }
        await state.selectProject(id, { activate });
        return true;
    }
    projSelect?.addEventListener('change', () => switchProject(projSelect.value));
    function navigateRoute(view) {
        routing = true;
        try {
            state.setStudioView(view);
            return true;
        } finally { routing = false; }
    }
    window.addEventListener('hashchange', () => {
        if (!routeReady) return;
        const hash = location.hash.slice(1).toLowerCase();
        if (legacyPresentationHashes.has(hash)) {
            location.replace('/tools/presentation-studio.html');
            return;
        }
        const view = routes[hash];
        if (view) navigateRoute(view);
        else writeViewHash();
    });

    saveBtn?.addEventListener('click', () => {
        state.saveProject().catch(err => window.StreamPulse.toast(err.message, 'error'));
    });
    undoBtn?.addEventListener('click', () => state.undo());
    redoBtn?.addEventListener('click', () => state.redo());
    exportBtn?.addEventListener('click', () => {
        if (state.store.studioView !== 'studio') state.setStudioView('studio');
        state.setInspectorTab('export');
    });

    async function createProject() {
        const values = await openStudioDialog({
            title: 'New Scrolling Credits',
            content: `${state.store.dirty ? '<p>Unsaved edits will be discarded when creating this project.</p>' : ''}
                <label class="cs-field">Project Name<input name="name" value="New Credit Sequence" required maxlength="120"></label>
                <p class="cs-audio-help">A continuous credit roll with optional timed cards.</p>`,
            accept: 'Create Project'
        });
        if (values?.name?.trim()) {
            await state.createNewProject(values.name.trim(), 'credits').catch(err => {
                window.alert(err.message);
            });
        }
    }
    newBtn?.addEventListener('click', () => createProject());

    dupBtn?.addEventListener('click', () => {
        closeOverflowMenu();
        state.duplicateCurrentProject().catch(err => window.StreamPulse.toast(err.message, 'error'));
    });

    delBtn?.addEventListener('click', async () => {
        closeOverflowMenu();
        if (!state.store.project) return;
        if (!await window.StreamPulse.confirm('Delete Project', `Delete project "${state.store.project.name}"?`, { danger: true, confirmText: 'Delete' })) return;
        state.deleteCurrentProject().catch(err => window.StreamPulse.toast(err.message, 'error'));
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

    jsonImportBtn?.addEventListener('click', async () => {
        closeOverflowMenu();
        if (state.store.dirty && !await window.StreamPulse.confirm('Discard Unsaved Changes', 'Discard unsaved changes and import a JSON project?', { danger: true, confirmText: 'Discard and Import' })) return;
        jsonImportInput?.click();
    });
    jsonImportInput?.addEventListener('change', () => {
        const file = jsonImportInput.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onerror = () => {
            window.StreamPulse.toast('Import failed: could not read file', 'error');
            jsonImportInput.value = '';
        };
        reader.onload = async () => {
            try {
                const parsed = JSON.parse(reader.result);
                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                    throw new Error('JSON file must contain a Graphics & Credits Studio project object');
                }
                if (parsed.mode === 'presentation') {
                    throw new Error('Presentation projects are managed in Presentation Studio (/tools/presentation-studio.html).');
                }
                const engine = window.StreamPulseCreditSuiteEngine;
                const norm = engine.normalizeProject({ ...parsed, mode: 'credits', id: `${parsed.id || 'imported'}-${Date.now().toString(36)}` });
                const res = await fetch('/api/credit-suite/projects', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ project: norm, createNew: true, setActive: !state.store.presentationOnAir && !state.store.graphicLayersOnAir })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Import failed');
                state.store.projects = (data.state.projects || []).filter(p => p.mode !== 'presentation');
                await state.selectProject(data.project.id);
            } catch (err) {
                window.StreamPulse.toast(`Import failed: ${err.message}`, 'error');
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
            state.saveProject().catch(err => window.StreamPulse.toast(err.message, 'error'));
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
