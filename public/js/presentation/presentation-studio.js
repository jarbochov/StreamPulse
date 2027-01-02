import {
    $, esc, ICON, TYPE_META, state, prefs, savePrefs, toast, byId, normalizeLoaded, ensureCurPage, createElementData,
    setSelection, selectedElements, primary, normalizeZ, changed, snapshot, pushHistory,
    updateHistoryUI, undo, redo, registerRenderAll, registerFitView, registerSelectionChange,
    groupSelection, ungroupSelection, boundsOf, visualBoxOf, scaleSnapshot, applyScale,
    setStyleClipboard, getStyleClipboard, uid, MIN_SIZE
} from '../editor/editor-state.js';
import { syncCanvasUI, renderCanvas, renderSelectionUI, showGuides, fitView, zoomAt, initCanvasGestures } from '../editor/editor-canvas.js';
import { renderLayers, updateLayerSelection, registerLayerCallbacks, initLayersAndPages } from '../editor/editor-layers.js';
import { renderProperties, syncGeometryInputs, initInspectorEvents, registerInspectorCallbacks, loadAssetTags } from '../editor/editor-inspector.js';
import { initEditorAssetPicker } from '../editor/editor-asset-picker.js';
import { alignmentOffset, distributionOffsets } from '../editor-geometry.js';
import { itemMotionHtml, bindMotionControls } from '../motion-controls.js';
import { openStudioDialog } from '../studio-dialog.js';
import { createCreditSuiteRenderer } from '../credit-suite/credit-suite-renderer.js';
import { createPresentationTimeline } from './presentation-timeline.js';
import { createPresentationLive } from './presentation-live.js';
import { createPresentationSteps } from './presentation-steps.js';
import { createPresentationActionsUI } from './presentation-actions-ui.js';
import { createPresentationBackgroundUI } from './presentation-background-ui.js';
import { createPresentationDeckSettings } from './presentation-deck-settings.js';
import { createPresentationNotesUI, openNotesPlaceholderPicker, countWordsAndTime } from './presentation-notes-ui.js';
import { renderSlideThumbHtml, slideBgCss, listBuiltinSlideTemplates } from './presentation-filmstrip.js';

const engine = window.StreamPulseCreditSuiteEngine;
const shared = window.OverlayShared || {};
const params = new URLSearchParams(location.search);
const clone = value => JSON.parse(JSON.stringify(value));
let projects = [], slideTemplates = [], project = null, slide = null, saving = false;
let slideReplacesLegacy = false, slideCue = null, savedSlideMeta = '', deckSharedDraft = [];
let cueSubTab = 'cue';
try { cueSubTab = localStorage.getItem('streampulse.presentation-studio.cue-tab') || 'cue'; } catch {}
const CLIPBOARD_KEY = 'streampulse.overlayEditor.clipboard';
let lastCopySlideId = '';
let legacyRenderer = null, timeline = null, slidesSortable = null, livePanel = null, stepsCtrl = null, actionsUI = null, bgUI = null, deckSettingsUI = null, notesUI = null, assetPickerRef = null, studioMode = 'edit';
let liveTransport = null, liveSocket = null, reconnectTimer = 0, liveClosed = false, liveVersion = 0;
const CANVAS_PRESETS = {
    '1920x1080': { width: 1920, height: 1080 },
    '3840x2160': { width: 3840, height: 2160 },
    '1280x720': { width: 1280, height: 720 },
    '1080x1920': { width: 1080, height: 1920 }
};
const isSharedActiveOnSlide = (layer, slideId) => {
    if (!layer?.shared || !slideId) return false;
    return layer.shared.scope !== 'slides' || (Array.isArray(layer.shared.slideIds) && layer.shared.slideIds.includes(slideId));
};
const buildMergedSharedLayers = canvasElements => {
    const currentSlideId = slide?.id || '';
    const activeEdited = (canvasElements || []).filter(el => el && el.shared);
    const editedById = new Map(activeEdited.map(el => [el.id, el]));
    const result = [];
    for (const existing of deckSharedDraft) {
        if (!existing?.id) continue;
        if (editedById.has(existing.id)) {
            result.push(clone(editedById.get(existing.id)));
            editedById.delete(existing.id);
        } else if (!isSharedActiveOnSlide(existing, currentSlideId)) {
            result.push(clone(existing));
        }
    }
    for (const added of editedById.values()) result.push(clone(added));
    return result;
};
const slideMetaKey = () => JSON.stringify({
    replacesLegacy: slideReplacesLegacy,
    title: state.overlay?.name || '',
    cue: slideCue || null,
    sharedLayers: buildMergedSharedLayers(state.overlay?.elements || [])
});
const syncDirty = () => {
    state.dirty = snapshot() !== state.savedSnapshot || slideMetaKey() !== savedSlideMeta;
    updateHistoryUI();
};
const updateLegacyBanner = () => {
    const banner = $('legacy-banner');
    if (banner) banner.hidden = !slide || slideReplacesLegacy;
};
function showLiveStatus() {
    const node = $('presentation-on-air');
    const transportGroup = $('ps-topbar-transport');
    const prevStepBtn = $('top-prev-step');
    const nextStepBtn = $('top-next-step');
    const nextSlideBtn = $('top-next-slide');
    const dot = $('ps-mode-live-dot');
    const onAir = Boolean(liveTransport?.cueId && liveTransport.mode === 'presentation');
    const thisDeckOnAir = Boolean(onAir && liveTransport.projectId === project?.id);
    if (dot) dot.classList.toggle('is-live', onAir);
    if (node) {
        node.classList.toggle('is-live', thisDeckOnAir);
        node.classList.toggle('is-other', onAir && !thisDeckOnAir);
        node.classList.toggle('is-off', !onAir);
        if (!liveTransport) node.textContent = 'Output disconnected';
        else if (!onAir) node.textContent = 'Standby';
        else if (!thisDeckOnAir) node.textContent = `Other presentation on air: ${liveTransport.projectName || liveTransport.projectId}`;
        else node.textContent = `On air: ${liveTransport.cueName || liveTransport.cueId}${liveTransport.playing ? '' : ' (paused)'}`;
    }
    if (transportGroup) transportGroup.hidden = !thisDeckOnAir;
    if (thisDeckOnAir) {
        const doneBuilds = Math.max(0, (liveTransport.buildCount || 0) - (liveTransport.remainingBuilds || 0));
        if (prevStepBtn) prevStepBtn.disabled = !(doneBuilds > 0);
        if (nextStepBtn) nextStepBtn.disabled = !((liveTransport.remainingBuilds || 0) > 0);
        if (nextSlideBtn) nextSlideBtn.disabled = !liveTransport.nextCueId;
    }
    livePanel?.updateStatus(liveTransport);
    renderSlides();
}
function connectLive() {
    if (liveClosed || document.hidden || liveSocket) return;
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${protocol}//${location.host}`);
    liveSocket = socket;
    socket.onopen = async () => {
        const version = liveVersion;
        try {
            const data = await request('/api/credit-suite/cues/status');
            if (liveSocket === socket && version === liveVersion) { liveTransport = data.transport; showLiveStatus(); }
        } catch { if (liveSocket === socket) { liveTransport = null; showLiveStatus(); } }
    };
    socket.onmessage = event => {
        try {
            const message = JSON.parse(event.data);
            if (message.type === 'credit-suite-transport' && message.data?.mode !== 'presentation-layers') {
                liveVersion++; liveTransport = message.data; showLiveStatus();
            } else if (message.type === 'variable-displays-update' && message.data) {
                shared.setDisplayLibrary?.(message.data);
                state.liveStatus.variableDisplays = message.data.displays;
                state.liveStatus.variableDisplaysRevision = message.data.revision;
                renderCanvas();
                renderProperties();
                timeline?.refreshVariables?.();
            } else if (message.type === 'variables-update' && message.data) {
                if (Array.isArray(message.data.variables)) state.liveStatus.customVars = message.data.variables;
                if (Array.isArray(message.data.sets)) state.liveStatus.variableSets = message.data.sets;
                renderCanvas();
                renderProperties();
                timeline?.refreshVariables?.();
            }
        } catch {}
    };
    socket.onclose = () => {
        if (liveSocket !== socket) return;
        liveSocket = null; liveTransport = null; showLiveStatus();
        if (!liveClosed && !document.hidden) reconnectTimer = setTimeout(connectLive, 2000);
    };
}
const error = message => {
    const node = $('presentation-error');
    node.textContent = message || '';
    node.hidden = !message;
};
async function request(url, options) {
    const response = await fetch(url, options);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
    return data;
}
function renderMotion() {
    const root = $('presentation-motion'), element = primary();
    if (!element || selectedElements().length !== 1) {
        root.innerHTML = '<span class="hint">Select one layer to edit its sharing, step entry, and motion.</span>';
        return;
    }
    const slides = (project?.blocks || []).filter(b => b.type !== 'spacer');
    const isShared = Boolean(element.shared);
    const scope = !isShared ? 'this' : (element.shared.scope === 'slides' ? 'slides' : 'all');
    const placement = element.shared?.placement === 'over' ? 'over' : 'under';
    const selectedSlideIds = new Set(isShared ? (element.shared.slideIds || []) : (slide ? [slide.id] : []));
    const shareHtml = `
        <div class="ps-share-card">
            <strong>Slide Persistence</strong>
            <label>Applies to
                <select id="ps-share-scope">
                    <option value="this"${scope === 'this' ? ' selected' : ''}>This slide only</option>
                    <option value="all"${scope === 'all' ? ' selected' : ''}>All slides (persistent)</option>
                    <option value="slides"${scope === 'slides' ? ' selected' : ''}>Selected slides (persistent)</option>
                </select>
            </label>
            ${scope === 'slides' ? `
                <div class="ps-share-slides" role="group" aria-label="Slides sharing this layer">
                    ${slides.map((s, idx) => {
                        const checked = selectedSlideIds.has(s.id);
                        return `<label class="ps-share-slide-pill${checked ? ' is-on' : ''}">
                            <input type="checkbox" data-share-slide="${esc(s.id)}"${checked ? ' checked' : ''}>
                            <span>${idx + 1}. ${esc(s.title || s.id)}</span>
                        </label>`;
                    }).join('')}
                </div>
            ` : ''}
            ${isShared ? `
                <label>Layering
                    <select id="ps-share-placement">
                        <option value="under"${placement === 'under' ? ' selected' : ''}>Behind slide layers</option>
                        <option value="over"${placement === 'over' ? ' selected' : ''}>Above slide layers</option>
                    </select>
                </label>
                <p class="hint" style="margin:0;">Persistent layers stay continuously on screen across assigned slides without restarting video or re-entering.</p>
            ` : ''}
        </div>
    `;
    if (isShared) {
        root.innerHTML = shareHtml;
    } else {
        const motion = engine.normalizeLayerMotion(element.motion);
        const stepList = stepsCtrl?.getStepsList?.() || slideCue?.steps || [];
        root.innerHTML = `${shareHtml}<strong>Layer Entry &amp; Motion</strong><div id="presentation-motion-fields">${itemMotionHtml(motion, { layerDefaults: true, presentationSteps: stepList })}</div>`;
        bindMotionControls(root.querySelector('#presentation-motion-fields'), motion, value => {
            element.motion = engine.normalizeLayerMotion(value);
            if (element.motion.startMode === 'build' && slideCue) {
                const idx = Math.max(1, Number(element.motion.buildIndex) || 1);
                if (!Array.isArray(slideCue.steps)) slideCue.steps = [];
                if (!slideCue.steps.some(s => Number(s.index) === idx)) {
                    slideCue.steps.push(engine.normalizeCueStep({ index: idx, name: `Step ${idx}` }, idx));
                    slideCue.steps.sort((a, b) => a.index - b.index);
                }
                if (slideCue.advance === 'auto') slideCue.advance = 'hold';
                stepsCtrl?.renderToolbar();
            }
            changed(true);
            renderMotion();
            renderLayersWithSharedBadges();
            renderSlides();
            timeline?.refresh(true);
        });
    }
    const reorderSharedZ = () => {
        const under = state.overlay.elements.filter(el => el.shared && el.shared.placement !== 'over');
        const mid = state.overlay.elements.filter(el => !el.shared);
        const over = state.overlay.elements.filter(el => el.shared && el.shared.placement === 'over');
        state.overlay.elements = [...under, ...mid, ...over];
        normalizeZ();
    };
    root.querySelector('#ps-share-scope')?.addEventListener('change', e => {
        const nextScope = e.target.value;
        if (nextScope === 'this') {
            delete element.shared;
            deckSharedDraft = deckSharedDraft.filter(item => item.id !== element.id);
        } else if (nextScope === 'all') {
            element.shared = { scope: 'all', slideIds: [], placement: element.shared?.placement || 'under' };
        } else {
            const ids = element.shared?.slideIds?.length ? [...element.shared.slideIds] : (slide ? [slide.id] : []);
            if (slide && !ids.includes(slide.id)) ids.push(slide.id);
            element.shared = { scope: 'slides', slideIds: ids, placement: element.shared?.placement || 'under' };
        }
        reorderSharedZ();
        renderAll();
        changed(true);
        timeline?.refresh(true);
    });
    root.querySelector('#ps-share-placement')?.addEventListener('change', e => {
        if (!element.shared) return;
        element.shared.placement = e.target.value === 'over' ? 'over' : 'under';
        reorderSharedZ();
        renderAll();
        changed(true);
        timeline?.refresh(true);
    });
    root.querySelectorAll('[data-share-slide]').forEach(cb => {
        cb.addEventListener('change', () => {
            if (!element.shared) return;
            const ids = Array.from(root.querySelectorAll('[data-share-slide]:checked')).map(node => node.dataset.shareSlide);
            if (!ids.length) {
                cb.checked = true;
                toast('Keep at least one slide selected, or switch to "This slide only".', 'info');
                return;
            }
            element.shared.slideIds = ids;
            if (slide && !ids.includes(slide.id)) {
                // Keep layer in deckSharedDraft for the other slides, remove from current slide canvas
                deckSharedDraft = [
                    ...deckSharedDraft.filter(item => item.id !== element.id),
                    clone(element)
                ];
                state.overlay.elements = state.overlay.elements.filter(el => el.id !== element.id);
                state.selectedIds.delete(element.id);
                renderAll();
                changed(true);
                timeline?.refresh(true);
                return;
            }
            cb.closest('.ps-share-slide-pill')?.classList.toggle('is-on', cb.checked);
            renderLayersWithSharedBadges();
            changed(true);
            timeline?.refresh(true);
        });
    });
    stepsCtrl?.renderStepInspectorCard(root);
}
function renderLayersWithSharedBadges() {
    renderLayers();
    const host = $('layers');
    if (!host) return;
    const byElId = new Map((state.overlay?.elements || []).map(el => [el.id, el]));
    host.querySelectorAll('[data-id]').forEach(row => {
        const el = byElId.get(row.dataset.id);
        if (!el?.shared) return;
        const nameNode = row.querySelector('.name, .layer-name') || row;
        if (nameNode.querySelector('.ps-layer-shared-badge')) return;
        const badge = document.createElement('span');
        badge.className = 'ps-layer-shared-badge';
        badge.textContent = el.shared.scope === 'slides'
            ? `Shared · ${(el.shared.slideIds || []).length}`
            : 'Shared · All';
        badge.title = el.shared.scope === 'slides'
            ? `Persistent across ${(el.shared.slideIds || []).length} selected slide(s)`
            : 'Persistent across all slides';
        nameNode.appendChild(badge);
    });
    stepsCtrl?.decorateLayerBadges();
}
function syncStageBackground() {
    const bd = $('backdrop');
    if (!bd || !project) return;
    const bg = slideCue?.background;
    if (!bg || !bg.mode || bg.mode === 'inherit') {
        if (project.background?.type === 'transparent') {
            bd.className = 'bd-checker';
            bd.style.background = '';
        } else {
            bd.className = '';
            bd.style.background = slideBgCss(project.background, null);
        }
        return;
    }
    if (bg.mode === 'transparent') {
        bd.className = 'bd-checker';
        bd.style.background = '';
    } else {
        bd.className = '';
        bd.style.background = slideBgCss(project.background, bg);
    }
}
function renderSlideCue() {
    const root = $('presentation-slide-cue');
    if (!root) return;
    if (!slide || !slideCue) { root.innerHTML = ''; return; }
    const videoOptions = [];
    (state.overlay?.elements || []).forEach(el => {
        if (el.type === 'video' && el.visible !== false) {
            videoOptions.push({ id: `native:${el.id}`, label: `Layer: ${el.name || el.id}` });
        }
    });
    const clips = (project?.audio?.clips || []).filter(clip => clip.kind === 'video' && clip.url);
    clips.forEach(clip => videoOptions.push({ id: clip.id, label: `Clip: ${clip.name || clip.id}` }));
    const advance = slideCue.advance || 'hold';
    const rawTransType = slideCue.transition?.type || 'inherit';
    const transType = rawTransType === 'inherit' ? '' : rawTransType;
    const projTrans = project?.presentation?.transition || { type: 'slide', durationSec: 0.6 };
    const projTransLabel = projTrans.type === 'none'
        ? 'None'
        : `${projTrans.type[0].toUpperCase()}${projTrans.type.slice(1)} · ${Number(projTrans.durationSec ?? 0.6)}s`;
    const transDur = slideCue.transition?.durationSec ?? slideCue.transition?.duration ?? 0.6;
    const totalActions = actionsUI ? actionsUI.countForCue(slideCue) : 0;
    const activeStep = stepsCtrl?.getActiveStep() || 0;
    const activeStepDef = activeStep > 0 ? (slideCue.steps || []).find(s => s.index === activeStep) : null;
    const notesUrl = project ? `/overlays/presentation-notes.html?project=${encodeURIComponent(project.id)}` : '/overlays/presentation-notes.html';

    let tabBody = '';
    if (cueSubTab === 'bg') {
        tabBody = '<div id="ps-bg-tab-mount" style="display:grid;gap:7px;"></div>';
    } else if (cueSubTab === 'notes') {
        const slideStats = countWordsAndTime(slideCue.notes || '');
        tabBody = `
            <div class="ps-notes-inline-bar">
                <button type="button" id="ps-notes-expand-btn" class="primary ps-rail-btn" title="Open large script &amp; notes editor with live placeholder preview">
                    <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>
                    <span>Expand Editor</span>
                </button>
                <button type="button" id="ps-notes-inline-var" class="ps-rail-btn" title="Insert live StreamPulse {{placeholder}}">
                    <span>+ {{Var}}</span>
                </button>
            </div>
            <label>
                <span class="ps-notes-label-row">
                    <span>Slide Script / Notes</span>
                    <small id="ps-notes-inline-stats">${esc(slideStats.label)}</small>
                </span>
                <textarea id="ps-inline-slide-notes" class="ps-cue-notes-area" data-cue="notes" maxlength="20000" placeholder="Talking points, cues [PAUSE], or live {{placeholders}}...">${esc(slideCue.notes || '')}</textarea>
            </label>
            ${activeStepDef ? `
                <label>
                    <span class="ps-notes-label-row">
                        <span>${esc(activeStepDef.name || `Step ${activeStep}`)} Notes</span>
                        <button type="button" id="ps-step-notes-inline-var" class="ps-rail-btn" style="padding:1px 5px;font-size:10px;" title="Insert live {{placeholder}} into step notes">+ {{Var}}</button>
                    </span>
                    <textarea id="ps-inline-step-notes" class="ps-cue-notes-area" style="min-height:64px;" data-cue="stepNotes" maxlength="20000" placeholder="Notes specific to ${esc(activeStepDef.name || `Step ${activeStep}`)}...">${esc(activeStepDef.notes || '')}</textarea>
                </label>
            ` : ''}
            <a class="ps-top-link" style="justify-content:center;" href="${esc(notesUrl)}" target="_blank" rel="noopener">Open Synced Teleprompter</a>
        `;
    } else {
        tabBody = `
            <label>Slide Title<input type="text" data-cue="title" value="${esc(state.overlay?.name || slide.title || '')}" maxlength="80"></label>
            <button type="button" id="ps-open-cue-actions" class="ps-cue-actions-btn">
                <span style="display:inline-flex;align-items:center;gap:6px;">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
                    Show Control Actions
                </span>
                <span class="ps-slide-chip is-act">${totalActions}</span>
            </button>
            <label>Advance Mode
                <select data-cue="advance">
                    <option value="hold"${advance === 'hold' ? ' selected' : ''}>Manual hold</option>
                    <option value="auto"${advance === 'auto' ? ' selected' : ''}>Auto advance</option>
                    <option value="media"${advance === 'media' ? ' selected' : ''}>When video finishes</option>
                </select>
            </label>
            ${advance === 'auto' ? `<label>Dwell (s)<input type="number" data-cue="dwellSec" min="0.5" max="3600" step="0.5" value="${Number(slideCue.dwellSec) || 8}"></label>` : ''}
            ${advance === 'hold' ? `<label>Export Duration (s)<input type="number" data-cue="exportDurationSec" min="0.5" max="3600" step="0.5" value="${Number(slideCue.exportDurationSec) || 8}"></label>` : ''}
            ${advance === 'media' ? `<label>Video Trigger
                <select data-cue="mediaClipId">
                    <option value="">Choose a video layer or clip</option>
                    ${videoOptions.map(opt => `<option value="${esc(opt.id)}"${slideCue.mediaClipId === opt.id ? ' selected' : ''}>${esc(opt.label)}</option>`).join('')}
                </select>
            </label>` : ''}
            <label>Transition
                <select data-cue="transitionType">
                    <option value=""${!transType ? ' selected' : ''}>Inherit deck default (${esc(projTransLabel)})</option>
                    <option value="fade"${transType === 'fade' ? ' selected' : ''}>Fade</option>
                    <option value="slide"${transType === 'slide' ? ' selected' : ''}>Slide</option>
                    <option value="zoom"${transType === 'zoom' ? ' selected' : ''}>Zoom</option>
                    <option value="blur"${transType === 'blur' ? ' selected' : ''}>Blur</option>
                    <option value="wipe"${transType === 'wipe' ? ' selected' : ''}>Wipe</option>
                    <option value="none"${transType === 'none' ? ' selected' : ''}>None</option>
                </select>
            </label>
            ${!transType ? `<button type="button" id="ps-cue-edit-defaults" class="ps-rail-btn" style="align-self:flex-start;">Edit Deck Defaults…</button>` : ''}
            ${transType && transType !== 'none' ? `<label>Transition Duration (s)<input type="number" data-cue="transitionDuration" min="0.05" max="6" step="0.05" value="${transDur}"></label>` : ''}
        `;
    }

    root.innerHTML = `
        <div class="ps-cue-subtabs" role="tablist" aria-label="Slide properties">
            <button type="button" class="ps-cue-subtab${cueSubTab === 'cue' ? ' active' : ''}" data-cue-tab="cue">Cue${totalActions ? ` (${totalActions})` : ''}</button>
            <button type="button" class="ps-cue-subtab${cueSubTab === 'bg' ? ' active' : ''}" data-cue-tab="bg">Background</button>
            <button type="button" class="ps-cue-subtab${cueSubTab === 'notes' ? ' active' : ''}" data-cue-tab="notes">Notes${(slideCue.notes || activeStepDef?.notes) ? ' •' : ''}</button>
        </div>
        ${tabBody}
    `;

    root.querySelectorAll('[data-cue-tab]').forEach(btn => {
        btn.addEventListener('click', () => {
            cueSubTab = btn.dataset.cueTab;
            try { localStorage.setItem('streampulse.presentation-studio.cue-tab', cueSubTab); } catch {}
            renderSlideCue();
        });
    });
    root.querySelector('#ps-open-cue-actions')?.addEventListener('click', () => {
        actionsUI?.open(activeStep > 0 ? `step:${activeStep}` : 'slide');
    });
    root.querySelector('#ps-cue-edit-defaults')?.addEventListener('click', openDeckDefaults);
    if (cueSubTab === 'bg') {
        bgUI?.mountSlideBackgroundTab(root.querySelector('#ps-bg-tab-mount'));
    } else if (cueSubTab === 'notes') {
        root.querySelector('#ps-notes-expand-btn')?.addEventListener('click', () => {
            notesUI?.open(activeStep > 0 ? `step:${activeStep}` : 'slide');
        });
        root.querySelector('#ps-notes-inline-var')?.addEventListener('click', () => {
            openNotesPlaceholderPicker(root.querySelector('#ps-inline-slide-notes'), () => state.liveStatus);
        });
        root.querySelector('#ps-step-notes-inline-var')?.addEventListener('click', () => {
            openNotesPlaceholderPicker(root.querySelector('#ps-inline-step-notes'), () => state.liveStatus);
        });
    }
    root.querySelectorAll('[data-cue]').forEach(input => {
        const eventName = input.tagName === 'SELECT' ? 'change' : 'input';
        input.addEventListener(eventName, () => {
            const key = input.dataset.cue;
            if (key === 'title') {
                state.overlay.name = input.value;
                const titleEl = $('presentation-slides')?.querySelector(`.ps-slide-item[data-slide-id="${CSS.escape(slide.id)}"] .ps-slide-title`);
                if (titleEl) titleEl.textContent = input.value.trim() || slide.id;
            } else if (key === 'notes') {
                slideCue.notes = input.value.slice(0, 20000);
                const statsEl = root.querySelector('#ps-notes-inline-stats');
                if (statsEl) statsEl.textContent = countWordsAndTime(slideCue.notes).label;
                renderSlides();
            } else if (key === 'stepNotes') {
                if (activeStepDef) activeStepDef.notes = input.value.slice(0, 20000);
                renderSlides();
            } else if (key === 'advance') {
                slideCue.advance = input.value;
                if (slideCue.advance === 'media' && !slideCue.mediaClipId && videoOptions.length) {
                    slideCue.mediaClipId = videoOptions[0].id;
                }
                if (slideCue.advance === 'media' && String(slideCue.mediaClipId || '').startsWith('native:')) {
                    const targetEl = (state.overlay?.elements || []).find(el => `native:${el.id}` === slideCue.mediaClipId);
                    if (targetEl && targetEl.video?.loop !== false) {
                        targetEl.video = { ...(targetEl.video || {}), loop: false, autoplay: true };
                        renderProperties();
                    }
                }
                renderSlideCue();
                renderSlides();
            } else if (key === 'dwellSec') {
                slideCue.dwellSec = Math.max(0.5, Number(input.value) || 8);
                renderSlides();
            } else if (key === 'exportDurationSec') {
                slideCue.exportDurationSec = Math.max(0.5, Number(input.value) || 8);
            } else if (key === 'mediaClipId') {
                slideCue.mediaClipId = input.value;
                if (String(slideCue.mediaClipId || '').startsWith('native:')) {
                    const targetEl = (state.overlay?.elements || []).find(el => `native:${el.id}` === slideCue.mediaClipId);
                    if (targetEl && targetEl.video?.loop !== false) {
                        targetEl.video = { ...(targetEl.video || {}), loop: false, autoplay: true };
                        renderProperties();
                    }
                }
            } else if (key === 'transitionType') {
                if (!input.value) slideCue.transition = { type: 'inherit' };
                else slideCue.transition = { ...(slideCue.transition || {}), type: input.value, durationSec: slideCue.transition?.durationSec ?? 0.6 };
                renderSlideCue();
            } else if (key === 'transitionDuration') {
                slideCue.transition = { ...(slideCue.transition || { type: 'fade' }), durationSec: Math.max(0.05, Number(input.value) || 0.6) };
            }
            syncDirty();
            timeline?.refresh();
        });
    });
}
function slideMetaSummary(block) {
    const cue = (slide && block.id === slide.id && slideCue) ? slideCue : (block.cue || {});
    if (cue.advance === 'auto') return `Auto · ${Number(cue.dwellSec) || 8}s`;
    if (cue.advance === 'media') return 'On video end';
    return 'Hold';
}
function renderSlides() {
    const list = $('presentation-slides');
    const count = $('slide-count');
    if (!list || !project) return;
    const slides = project.blocks.filter(block => block.type !== 'spacer');
    if (count) count.textContent = slides.length ? `(${slides.length})` : '';
    const disableDelete = slides.length <= 1;
    list.innerHTML = slides.map((block, index) => {
        const isSelected = slide?.id === block.id;
        const isOnAir = Boolean(liveTransport?.cueId && liveTransport.mode === 'presentation' && liveTransport.projectId === project.id && liveTransport.cueId === block.id);
        const title = isSelected ? ((state.overlay?.name || '').trim() || block.title || block.id) : (block.title || block.id);
        const cue = isSelected && slideCue ? slideCue : (block.cue || {});
        const liveEls = isSelected ? (state.overlay?.elements || []) : null;
        const stepCount = (cue.steps || []).length;
        const actCount = (cue.actions || []).filter(a => a.enabled !== false).length
            + (cue.steps || []).reduce((sum, s) => sum + (s.actions || []).filter(a => a.enabled !== false).length, 0);
        const hasNotes = Boolean((cue.notes || '').trim() || (cue.steps || []).some(s => (s.notes || '').trim()));
        const thumbHtml = renderSlideThumbHtml(project, block, liveEls, cue, isSelected ? (stepsCtrl?.getActiveStep() || 0) : 0);
        return `<div class="ps-slide-item${isSelected ? ' selected' : ''}${isOnAir ? ' is-on-air' : ''}" role="option" aria-selected="${isSelected}" data-slide-id="${esc(block.id)}">
            <div class="ps-slide-left-col">
                <span class="ps-slide-grip" title="Drag to reorder slide">${ICON.grip}</span>
                <span class="ps-slide-num">${index + 1}</span>
            </div>
            <div class="ps-slide-card-body">
                ${thumbHtml}
                <div class="ps-slide-foot">
                    <span class="ps-slide-info">
                        <span class="ps-slide-title">${esc(title)}${isOnAir ? '<span class="ps-slide-live-badge">ON AIR</span>' : ''}</span>
                        <span class="ps-slide-badges">
                            <span class="ps-slide-meta">${esc(slideMetaSummary(block))}</span>
                            ${stepCount ? `<span class="ps-slide-chip">${stepCount} ${stepCount === 1 ? 'Step' : 'Steps'}</span>` : ''}
                            ${actCount ? `<span class="ps-slide-chip is-act" title="${actCount} show-control action(s)"><svg viewBox="0 0 24 24" width="9" height="9" fill="none" stroke="currentColor" stroke-width="2.5"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>${actCount}</span>` : ''}
                            ${hasNotes ? `<span class="ps-slide-chip is-notes" title="Has speaker notes">Notes</span>` : ''}
                        </span>
                    </span>
                    <span class="ps-slide-actions">
                        <button type="button" class="ps-slide-take" data-slide-action="take" title="Take this slide live">Take</button>
                        <button type="button" class="ps-slide-dup" data-slide-action="dup" title="Duplicate slide (preserves Magic Move IDs)" aria-label="Duplicate slide">
                            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                        </button>
                        <button type="button" class="ps-slide-tpl" data-slide-action="save-tpl" title="Save slide as reusable template" aria-label="Save slide as template">
                            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
                        </button>
                        <button type="button" class="ps-slide-del" data-slide-action="del" title="Delete slide" aria-label="Delete slide"${disableDelete ? ' disabled' : ''}>
                            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                        </button>
                    </span>
                </div>
            </div>
        </div>`;
    }).join('');
}
function renderAll() {
    syncCanvasUI();
    const { width, height } = state.overlay.canvas;
    for (const host of [$('legacy-slide'), $('timeline-preview')]) {
        if (host) { host.style.width = `${width}px`; host.style.height = `${height}px`; }
    }
    renderCanvas();
    renderLayersWithSharedBadges();
    renderProperties();
    renderMotion();
    renderSlideCue();
    renderSlides();
    updateLegacyBanner();
    syncDirty();
    timeline?.refresh();
}
function selectChanged() {
    renderSelectionUI();
    updateLayerSelection();
    renderProperties();
    renderMotion();
    timeline?.refresh();
    $('status-info').textContent = primary() ? `${selectedElements().length} layer(s) selected` : 'Select a layer to edit';
}
async function refreshLiveStatus() {
    try {
        const status = await request('/api/status');
        state.liveStatus = { ...state.liveStatus, ...status };
        await shared.loadLiveExtras?.(state.liveStatus, state.overlay?.elements || []);
        await shared.refreshTextSources?.(state.overlay?.elements || []);
        await shared.refreshCsvTables?.(state.liveStatus, state.overlay?.elements || []);
        renderCanvas();
        renderProperties();
        timeline?.refreshVariables?.();
    } catch {}
}
function add(type) {
    timeline?.exitPreview();
    if (state.overlay.elements.length >= 100) return error('A slide can contain at most 100 native layers.');
    const element = createElementData(type);
    const activeStep = stepsCtrl?.getActiveStep?.() || 0;
    element.motion = activeStep > 0
        ? engine.normalizeLayerMotion({ startMode: 'build', buildIndex: activeStep })
        : engine.normalizeLayerMotion();
    state.overlay.elements.push(element);
    normalizeZ();
    renderAll();
    setSelection([element.id]);
    changed(true);
    if (['data-display', 'poll', 'game-list', 'alert'].includes(type)) {
        refreshLiveStatus();
    }
}
function remove() {
    timeline?.exitPreview();
    const targets = new Set(selectedElements().filter(item => !item.locked).map(item => item.id));
    if (!targets.size) return;
    state.overlay.elements = state.overlay.elements.filter(item => !targets.has(item.id));
    state.selectedIds = new Set([...state.selectedIds].filter(id => !targets.has(id)));
    normalizeZ();
    renderAll();
    changed(true);
}
async function savePreset(items) {
    if (items.length > 40) return error('A preset can contain at most 40 layers.');
    const values = await openStudioDialog({ title: 'Save Layer Preset', accept: 'Save',
        content: '<label>Name<input name="name" required maxlength="60"></label><label>Category<input name="category" value="My presets"></label>' });
    if (!values?.name?.trim()) return;
    const box = boundsOf(items);
    const elements = items.map(item => {
        const copy = clone(item);
        delete copy.page; delete copy.zIndex;
        copy.x = Math.round(item.x - box.x); copy.y = Math.round(item.y - box.y); copy.locked = false;
        return copy;
    });
    try {
        await request('/api/overlay-presets', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: uid('preset'), name: values.name.trim(),
                category: values.category?.trim() || 'My presets', width: Math.round(box.w), height: Math.round(box.h), elements }) });
        error('');
    } catch (problem) { error(problem.message); }
}
async function addPreset() {
    try {
        const data = await request('/api/overlay-presets');
        const presets = [...(window.OverlayPresets?.list() || []), ...(Array.isArray(data) ? data : data.presets || [])]
            .filter(item => !item.requires || item.requires !== 'weather' || state.liveStatus.weather?.enabled);
        const values = await openStudioDialog({ title: 'Add Layer Preset', accept: 'Add',
            content: `<label>Preset<select name="id" required><option value="">Choose a preset</option>${presets.map(item => `<option value="${esc(item.id)}">${esc(item.name)}</option>`).join('')}</select></label>` });
        const preset = presets.find(item => item.id === values?.id);
        if (!preset) return;
        if (state.overlay.elements.length + preset.elements.length > 100) return error('A slide can contain at most 100 native layers.');
        const x = (state.overlay.canvas.width - preset.width) / 2, y = (state.overlay.canvas.height - preset.height) / 2;
        const groupMap = new Map(), sharedGroup = uid('group');
        const elements = preset.elements.map(item => {
            const base = createElementData(item.type), copy = { ...base, ...clone(item), style: { ...base.style, ...item.style } };
            copy.id = uid(copy.type); delete copy.page;
            if (preset.builtin || !item.group) copy.group = preset.elements.length > 1 ? sharedGroup : '';
            else {
                if (!groupMap.has(item.group)) groupMap.set(item.group, uid('group'));
                copy.group = groupMap.get(item.group);
            }
            if (copy.group) copy.groupName = item.groupName || preset.name;
            copy.x = Math.round(x + (Number(item.x) || 0)); copy.y = Math.round(y + (Number(item.y) || 0));
            copy.locked = false; copy.visible = true;
            return copy;
        });
        state.overlay.elements.push(...elements); normalizeZ(); renderAll(); setSelection(elements.map(item => item.id)); changed(true);
    } catch (problem) { error(problem.message); }
}
function copySelection() {
    const items = selectedElements();
    if (!items.length) return;
    const payload = items.map(item => {
        const copy = clone(item);
        delete copy.shared;
        return copy;
    });
    try {
        localStorage.setItem(CLIPBOARD_KEY, JSON.stringify(payload));
        lastCopySlideId = slide?.id || '';
        toast(`Copied ${payload.length} layer${payload.length === 1 ? '' : 's'}`, 'info');
    } catch {}
}
function pasteSelection(inPlace = false) {
    let raw = [];
    try { raw = JSON.parse(localStorage.getItem(CLIPBOARD_KEY) || '[]'); } catch {}
    if (!Array.isArray(raw) || !raw.length) return;
    timeline?.exitPreview();
    if (state.overlay.elements.length + raw.length > 100) return error('A slide can contain at most 100 native layers.');
    const sameSlide = !inPlace && lastCopySlideId && lastCopySlideId === (slide?.id || '');
    const offset = sameSlide ? 24 : 0;
    const groups = new Map();
    const pasted = raw.filter(item => item && typeof item === 'object').map(item => {
        const base = createElementData(item.type || 'text');
        const copy = {
            ...base,
            ...clone(item),
            style: { ...base.style, ...(item.style || {}) },
            id: uid(item.type || 'el'),
            x: Math.round((Number(item.x) || 0) + offset),
            y: Math.round((Number(item.y) || 0) + offset),
            locked: false
        };
        delete copy.page;
        delete copy.shared;
        copy.motion = engine.normalizeLayerMotion(copy.motion);
        if (item.group) {
            if (!groups.has(item.group)) groups.set(item.group, uid('group'));
            copy.group = groups.get(item.group);
        }
        return copy;
    });
    if (!pasted.length) return;
    state.overlay.elements.push(...pasted);
    normalizeZ();
    renderAll();
    setSelection(pasted.map(item => item.id));
    changed(true);
    toast(`Pasted ${pasted.length} layer${pasted.length === 1 ? '' : 's'}${sameSlide ? '' : ' in place'}`, 'success');
}
function action(name) {
    if (name === 'paste') return pasteSelection(false);
    const items = selectedElements();
    if (!items.length) return;
    if (name === 'copy') return copySelection();
    if (name === 'delete') return remove();
    if (name === 'group') return groupSelection();
    if (name === 'ungroup') return ungroupSelection();
    if (name === 'preset') return savePreset(items);
    if (name === 'copy-style') {
        setStyleClipboard({ style: clone(items[0].style || {}), mediaFilter: clone(items[0].mediaFilter || null) });
        error('');
        return;
    }
    if (name === 'paste-style') {
        const clip = getStyleClipboard();
        if (!clip) return error('Copy a layer style before pasting.');
        items.filter(item => !item.locked).forEach(item => {
            item.style = { ...item.style, ...clone(clip.style) };
            if (clip.mediaFilter) item.mediaFilter = clone(clip.mediaFilter);
        });
        renderAll(); changed(true); error('');
        return;
    }
    if (name === 'duplicate') {
        if (state.overlay.elements.length + items.length > 100) return error('A slide can contain at most 100 native layers.');
        const groups = new Map();
        const copies = items.map(item => {
            const copy = { ...clone(item), id: uid(item.type), x: item.x + 24, y: item.y + 24, locked: false };
            delete copy.shared;
            if (item.group) {
                if (!groups.has(item.group)) groups.set(item.group, uid('group'));
                copy.group = groups.get(item.group);
            }
            return copy;
        });
        state.overlay.elements.push(...copies);
        normalizeZ();
        renderAll();
        setSelection(copies.map(item => item.id));
    } else if (name === 'lock') {
        const lock = !items.every(item => item.locked);
        items.forEach(item => { item.locked = lock; });
        renderAll();
    } else if (name === 'hide') {
        const show = items.every(item => item.visible === false);
        items.forEach(item => { item.visible = show; });
        renderAll();
    } else if (['front', 'back', 'forward', 'backward'].includes(name)) {
        const ids = new Set(items.map(item => item.id)), elements = state.overlay.elements;
        if (name === 'front') state.overlay.elements = [...elements.filter(item => !ids.has(item.id)), ...elements.filter(item => ids.has(item.id))];
        if (name === 'back') state.overlay.elements = [...elements.filter(item => ids.has(item.id)), ...elements.filter(item => !ids.has(item.id))];
        if (name === 'forward') for (let i = elements.length - 2; i >= 0; i--) {
            if (ids.has(elements[i].id) && !ids.has(elements[i + 1].id)) [elements[i], elements[i + 1]] = [elements[i + 1], elements[i]];
        }
        if (name === 'backward') for (let i = 1; i < elements.length; i++) {
            if (ids.has(elements[i].id) && !ids.has(elements[i - 1].id)) [elements[i], elements[i - 1]] = [elements[i - 1], elements[i]];
        }
        normalizeZ();
        renderAll();
    } else {
        error('This action is not available in Presentation Studio yet.');
        return;
    }
    changed(true);
}
function align(mode) {
    const items = selectedElements().filter(item => !item.locked);
    if (!items.length) return;
    const target = items.length > 1 && prefs.alignTo === 'selection' ? boundsOf(items) : { x: 0, y: 0, w: state.overlay.canvas.width, h: state.overlay.canvas.height };
    items.forEach(item => {
        const offset = alignmentOffset(visualBoxOf(item), target, mode);
        item.x = Math.round(item.x + offset.x);
        item.y = Math.round(item.y + offset.y);
    });
    let guideX = [], guideY = [];
    if (mode === 'left') guideX = [target.x];
    else if (mode === 'center') guideX = [target.x + target.w / 2];
    else if (mode === 'right') guideX = [target.x + target.w];
    else if (mode === 'top') guideY = [target.y];
    else if (mode === 'middle') guideY = [target.y + target.h / 2];
    else if (mode === 'bottom') guideY = [target.y + target.h];
    showGuides(guideX, guideY);
    setTimeout(() => { if (!state.gesture) showGuides(); }, 550);
    renderCanvas(); syncGeometryInputs(); changed(true);
}
function distribute(axis) {
    const items = selectedElements().filter(item => !item.locked);
    if (items.length < 3) return;
    const offsets = distributionOffsets(items.map(visualBoxOf), axis);
    items.forEach((item, index) => { item.x += Math.round(offsets[index].x); item.y += Math.round(offsets[index].y); });
    renderCanvas(); syncGeometryInputs(); changed(true);
}
async function upload(file) {
    const response = await request('/api/custom-overlays/assets', {
        method: 'POST', headers: { 'Content-Type': file.type, 'X-Asset-Name': file.name.replace(/[^\x20-\x7e]+/g, '-') }, body: file
    });
    return response.url;
}
function fitToMedia(element, url, type) {
    return new Promise(resolve => {
        const probe = document.createElement(type === 'video' ? 'video' : 'img');
        let settled = false, timeout;
        const done = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            if (type === 'video') { probe.pause(); probe.removeAttribute('src'); probe.load(); }
            resolve();
        };
        const size = (width, height) => {
            if (width && height && state.overlay.elements.includes(element)) {
                const scale = Math.min(1, 960 / width, 540 / height);
                element.width = Math.max(MIN_SIZE, Math.round(width * scale));
                element.height = Math.max(MIN_SIZE, Math.round(height * scale));
                element.x = Math.round((state.overlay.canvas.width - element.width) / 2);
                element.y = Math.round((state.overlay.canvas.height - element.height) / 2);
            }
            done();
        };
        probe.onerror = done;
        if (type === 'video') {
            probe.preload = 'metadata';
            probe.onloadedmetadata = () => size(probe.videoWidth, probe.videoHeight);
        } else probe.onload = () => size(probe.naturalWidth, probe.naturalHeight);
        probe.src = url;
        timeout = setTimeout(done, 4000);
    });
}
function showLegacy() {
    if (!project || !slide) return;
    const host = $('legacy-slide');
    const slideBg = slideCue?.background;
    const effectiveMode = (slideBg && slideBg.mode && slideBg.mode !== 'inherit')
        ? slideBg.mode
        : (project.background?.type || 'solid');
    const hideLegacy = Boolean(slideReplacesLegacy && effectiveMode === 'transparent');
    if (host) host.hidden = hideLegacy;
    if (hideLegacy) return;
    legacyRenderer ||= createCreditSuiteRenderer(host, {
        interactive: false,
        muteOutput: true,
        getNativeStatus: () => state.liveStatus || {}
    });
    const preview = clone(project);
    preview.blocks = preview.blocks.filter(block => block.id === slide.id);
    preview.blocks.forEach(block => {
        block.cue = clone(slideCue || block.cue || {});
        block.nativeCanvas = slideReplacesLegacy ? { version: 1, replacesLegacy: true, elements: [] } : null;
    });
    legacyRenderer.setProject(preview);
    legacyRenderer.previewCue(slide.id);
}
function setSlide(id) {
    timeline?.exitPreview();
    slide = project?.blocks.find(block => block.id === id && block.type !== 'spacer');
    if (!slide) return;
    slideReplacesLegacy = Boolean(slide.nativeCanvas?.replacesLegacy);
    slideCue = clone(slide.cue || { advance: 'hold', dwellSec: 8, exportDurationSec: 8, transition: null });
    deckSharedDraft = clone(project.sharedLayers || []);
    const activeShared = deckSharedDraft.filter(layer => isSharedActiveOnSlide(layer, slide.id));
    const sharedUnder = activeShared.filter(layer => layer.shared?.placement !== 'over');
    const sharedOver = activeShared.filter(layer => layer.shared?.placement === 'over');
    const slideElements = clone(slide.nativeCanvas?.elements || []);
    const combinedElements = [...sharedUnder, ...slideElements, ...sharedOver];
    state.overlay = normalizeLoaded({
        id: `slide-${slide.id}`, name: slide.title || 'Slide', canvas: { ...project.canvas, background: 'transparent' },
        elements: combinedElements
    });
    // Preserve shared, stepStates, and morphId metadata across normalizeLoaded
    const sharedMetaById = new Map(activeShared.map(layer => [layer.id, clone(layer.shared)]));
    const nativeMetaById = new Map(slideElements.map(el => [el.id, {
        stepStates: el.stepStates ? clone(el.stepStates) : undefined,
        morphId: el.morphId || '',
        motion: el.motion ? clone(el.motion) : undefined
    }]));
    state.overlay.elements.forEach(el => {
        if (sharedMetaById.has(el.id)) el.shared = sharedMetaById.get(el.id);
        const meta = nativeMetaById.get(el.id);
        if (meta) {
            if (meta.stepStates) el.stepStates = meta.stepStates;
            if (meta.morphId) el.morphId = meta.morphId;
            if (meta.motion) el.motion = meta.motion;
        }
    });
    stepsCtrl?.resetForSlide();
    state.selectedIds.clear();
    ensureCurPage();
    state.hist.stack = []; state.hist.index = -1;
    state.savedSnapshot = snapshot();
    savedSlideMeta = slideMetaKey();
    pushHistory(); state.dirty = false;
    syncStageBackground();
    renderAll(); showLegacy(); fitView(true);
    if ((state.overlay?.elements || []).some(el => ['data-display', 'poll', 'game-list', 'alert'].includes(el.type))) {
        refreshLiveStatus();
    }
    const outUrl = `/overlays/credit-suite.html?project=${encodeURIComponent(project.id)}&mediaAuthority=1`;
    const notesUrl = `/overlays/presentation-notes.html?project=${encodeURIComponent(project.id)}`;
    if ($('open-output')) $('open-output').href = outUrl;
    if ($('open-teleprompter-top')) $('open-teleprompter-top').href = notesUrl;
    livePanel?.refresh();
    history.replaceState(null, '', `?project=${encodeURIComponent(project.id)}&slide=${encodeURIComponent(slide.id)}${studioMode === 'live' ? '&mode=live' : ''}`);
}
function updateDeckMenuState() {
    const hasDeck = Boolean(project);
    for (const id of ['deck-settings', 'deck-default-bg', 'rename-presentation', 'duplicate-presentation', 'export-presentation', 'delete-presentation']) {
        const el = $(id);
        if (el) el.disabled = !hasDeck;
    }
    const sel = $('presentation-project');
    if (sel) {
        sel.innerHTML = projects.length
            ? projects.map(item => `<option value="${esc(item.id)}">${esc(item.name)}</option>`).join('')
            : '<option value="">No presentations yet</option>';
        sel.disabled = !projects.length;
        if (project) sel.value = project.id;
    }
}
function setProject(id, preferredSlide) {
    project = projects.find(item => item.id === id) || null;
    updateDeckMenuState();
    showLiveStatus();
    if (!project) {
        slide = null;
        slideCue = null;
        if ($('presentation-slides')) $('presentation-slides').innerHTML = '';
        if ($('presentation-slide-cue')) $('presentation-slide-cue').innerHTML = '';
        if ($('slide-count')) $('slide-count').textContent = '';
        error('No presentation decks yet. Open "Manage Deck → New Presentation Deck…" to create one.');
        return;
    }
    error('');
    const slides = project.blocks.filter(block => block.type !== 'spacer');
    setSlide(slides.find(block => block.id === preferredSlide)?.id || slides[0]?.id);
}
async function discardChanges() {
    if (!state.dirty) return true;
    const result = await openStudioDialog({ title: 'Discard unsaved slide changes?', accept: 'Discard',
        content: '<p>Changes to this slide have not been saved.</p>' });
    return Boolean(result);
}
async function save() {
    if (saving || !project || !slide) return false;
    saving = true; $('save').disabled = true;
    $('presentation-project').disabled = true;
    error('');
    const before = snapshot();
    const targetProject = project.id, targetSlide = slide.id;
    const rawElements = JSON.parse(before).elements;
    const canonicalElements = stepsCtrl ? stepsCtrl.exportCanonicalElements(rawElements) : rawElements;
    const slideOnlyElements = canonicalElements.filter(el => !el.shared);
    const mergedSharedLayers = buildMergedSharedLayers(canonicalElements);
    try {
        const data = await request(`/api/credit-suite/projects/${encodeURIComponent(targetProject)}/slides/${encodeURIComponent(targetSlide)}/canvas`, {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                elements: slideOnlyElements,
                sharedLayers: mergedSharedLayers,
                replacesLegacy: slideReplacesLegacy,
                title: (state.overlay.name || '').trim() || slide.title || 'Slide',
                cue: slideCue
            })
        });
        project = data.project;
        projects = projects.map(item => item.id === project.id ? project : item);
        slide = project.blocks.find(item => item.id === targetSlide);
        deckSharedDraft = clone(project.sharedLayers || []);
        state.savedSnapshot = before;
        savedSlideMeta = slideMetaKey();
        syncDirty();
        renderSlides();
        return !state.dirty;
    } catch (problem) { error(problem.message); return false; }
    finally {
        saving = false; $('save').disabled = false;
        $('presentation-project').disabled = false;
    }
}
async function saveProjectBlocks(nextProject, preferredSlideId) {
    const data = await request(`/api/credit-suite/projects/${encodeURIComponent(nextProject.id)}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextProject)
    });
    project = data.project;
    projects = projects.map(item => item.id === project.id ? project : item);
    setProject(project.id, preferredSlideId);
    error('');
}
async function openDeckDefaults() {
    if (!project) return;
    if (state.dirty && !await save()) return;
    deckSettingsUI?.open();
}
async function renamePresentation() {
    if (!project) return;
    if (state.dirty && !await save()) return;
    const values = await openStudioDialog({
        title: 'Rename Presentation Deck',
        accept: 'Rename',
        content: `<label>Deck Name<input name="name" required maxlength="80" value="${esc(project.name || '')}"></label>`
    });
    if (!values?.name?.trim()) return;
    const next = clone(project);
    next.name = values.name.trim();
    try {
        await saveProjectBlocks(next, slide?.id);
        toast(`Renamed deck to "${next.name}"`, 'success');
    } catch (problem) { error(problem.message); }
}
async function duplicatePresentation() {
    if (!project) return;
    if (state.dirty && !await save()) return;
    try {
        const data = await request(`/api/credit-suite/projects/${encodeURIComponent(project.id)}/duplicate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}'
        });
        const copy = data.project;
        if (copy) {
            projects.push(copy);
            setProject(copy.id);
            toast(`Duplicated deck as "${copy.name}"`, 'success');
        }
        error('');
    } catch (problem) { error(problem.message); }
}
async function deletePresentation() {
    if (!project) return;
    const target = project;
    const slideCount = (target.blocks || []).filter(b => b.type !== 'spacer').length;
    const confirmed = await openStudioDialog({
        title: 'Delete presentation deck?',
        accept: 'Delete Deck',
        content: `<p>Permanently delete <strong>${esc(target.name || target.id)}</strong> (${slideCount} ${slideCount === 1 ? 'slide' : 'slides'})?</p><p class="hint">This cannot be undone. If this deck is currently on air, live output will be cleared.</p>`
    });
    if (!confirmed) return;
    try {
        await request(`/api/credit-suite/projects/${encodeURIComponent(target.id)}`, { method: 'DELETE' });
        projects = projects.filter(item => item.id !== target.id);
        state.dirty = false;
        setProject(projects[0]?.id || '');
        toast(`Deleted deck "${target.name || target.id}"`, 'info');
    } catch (problem) { error(problem.message); }
}
function exportPresentationJson() {
    if (!project) return;
    const payload = clone(project);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(project.id || 'presentation').replace(/[^a-z0-9_-]+/gi, '-')}.presentation.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`Exported "${project.name}"`, 'success');
}
async function importPresentationJson(file) {
    if (!file) return;
    if (!await discardChanges()) return;
    try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('Invalid deck JSON file.');
        }
        const incoming = {
            ...parsed,
            mode: 'presentation',
            name: String(parsed.name || file.name.replace(/\.json$/i, '') || 'Imported Deck').trim().slice(0, 80)
        };
        delete incoming.id;
        const data = await request('/api/credit-suite/projects', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ project: incoming, createNew: true, setActive: false })
        });
        if (data.project) {
            projects.push(data.project);
            setProject(data.project.id);
            toast(`Imported deck "${data.project.name}"`, 'success');
        }
        error('');
    } catch (problem) { error(problem.message || 'Failed to import deck JSON.'); }
}
function initDeckMenu() {
    const wrap = $('deck-menu-wrap');
    const btn = $('deck-menu-btn');
    if (!wrap || !btn) return;
    const close = () => {
        wrap.classList.remove('open');
        btn.setAttribute('aria-expanded', 'false');
    };
    btn.addEventListener('click', event => {
        event.stopPropagation();
        const open = wrap.classList.toggle('open');
        btn.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('click', event => { if (!wrap.contains(event.target)) close(); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && wrap.classList.contains('open')) close(); });
    wrap.querySelectorAll('.ps-deck-menu-item').forEach(item => {
        item.addEventListener('click', () => close());
    });
}
async function createPresentation() {
    if (!await discardChanges()) return;
    const values = await openStudioDialog({
        title: 'New Presentation',
        accept: 'Create',
        content: `<label>Name<input name="name" required maxlength="80" value="New Presentation"></label>
            <label>Canvas<select name="canvas">
                <option value="1920x1080">1080p (1920 x 1080)</option>
                <option value="3840x2160">4K (3840 x 2160)</option>
                <option value="1280x720">720p (1280 x 720)</option>
                <option value="1080x1920">Vertical 9:16 (1080 x 1920)</option>
            </select></label>`
    });
    if (!values?.name?.trim()) return;
    const size = CANVAS_PRESETS[values.canvas] || CANVAS_PRESETS['1920x1080'];
    const slideId = uid('slide');
    const titleEl = createElementData('text');
    titleEl.name = 'Slide Title';
    titleEl.content = values.name.trim();
    titleEl.x = Math.round(size.width * 0.1);
    titleEl.y = Math.round(size.height * 0.4);
    titleEl.width = Math.round(size.width * 0.8);
    titleEl.height = Math.round(size.height * 0.18);
    titleEl.style = { ...titleEl.style, fontSize: 72, textAlign: 'center', color: '#ffffff' };
    titleEl.motion = engine.normalizeLayerMotion();
    try {
        const data = await request('/api/credit-suite/projects', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: values.name.trim(),
                mode: 'presentation',
                canvas: { width: size.width, height: size.height, background: '#0b0e18' },
                blocks: [{
                    id: slideId,
                    type: 'composite',
                    title: 'Slide 1',
                    cue: { advance: 'hold', dwellSec: 8, exportDurationSec: 8 },
                    nativeCanvas: { version: 1, replacesLegacy: true, elements: [titleEl] }
                }]
            })
        });
        projects.push(data.project);
        setProject(data.project.id, slideId);
        error('');
    } catch (problem) { error(problem.message); }
}
async function createSlide() {
    if (!project) return;
    if (state.dirty && !await save()) return;
    const next = clone(project);
    const slides = next.blocks.filter(block => block.type !== 'spacer');
    const newId = uid('slide');
    next.blocks.push({
        id: newId,
        type: 'composite',
        title: `Slide ${slides.length + 1}`,
        cue: { advance: 'hold', dwellSec: 8, exportDurationSec: 8 },
        nativeCanvas: { version: 1, replacesLegacy: true, elements: [] }
    });
    try { await saveProjectBlocks(next, newId); } catch (problem) { error(problem.message); }
}
async function duplicateSlide(targetId = slide?.id) {
    if (!project || !targetId) return;
    if (state.dirty && !await save()) return;
    const next = clone(project);
    const idx = next.blocks.findIndex(block => block.id === targetId);
    if (idx < 0) return;
    const orig = next.blocks[idx];
    // Auto-assign stable morphId on elements so duplicating immediately enables Cross-Slide Magic Move
    if (Array.isArray(orig.nativeCanvas?.elements)) {
        orig.nativeCanvas.elements.forEach((el, i) => {
            if (!el.morphId) {
                const slug = String(el.name || el.type || 'layer').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'layer';
                el.morphId = `${slug}-${i + 1}`;
            }
        });
    }
    const copy = clone(orig);
    copy.id = uid('slide');
    copy.title = `${copy.title || 'Slide'} (Copy)`;
    if (copy.nativeCanvas?.elements) {
        copy.nativeCanvas.elements.forEach(el => { el.id = uid(el.type || 'el'); });
    }
    next.blocks.splice(idx + 1, 0, copy);
    try {
        await saveProjectBlocks(next, copy.id);
        toast('Slide duplicated with Magic Move IDs linked', 'success');
    } catch (problem) { error(problem.message); }
}
async function saveSlideAsTemplate(targetId = slide?.id) {
    if (!project || !targetId) return;
    if (state.dirty && targetId === slide?.id && !await save()) return;
    const target = project.blocks.find(b => b.id === targetId);
    if (!target) return;
    const values = await openStudioDialog({
        title: 'Save Slide as Reusable Template',
        accept: 'Save Template',
        content: `
            <label>Template Name<input name="name" required maxlength="80" value="${esc(target.title || 'Custom Slide')}"></label>
            <label>Category<input name="category" maxlength="40" value="Custom"></label>
        `
    });
    if (!values?.name?.trim()) return;
    try {
        const res = await request('/api/credit-suite/slide-templates', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: values.name.trim(),
                category: values.category?.trim() || 'Custom',
                cue: clone(target.cue || {}),
                elements: clone(target.nativeCanvas?.elements || [])
            })
        });
        slideTemplates = res.templates || slideTemplates;
        toast(`Saved slide template "${values.name.trim()}"`, 'success');
    } catch (problem) { error(problem.message); }
}
async function createSlideFromTemplate(tpl) {
    if (!project || !tpl) return;
    if (state.dirty && !await save()) return;
    const next = clone(project);
    const newId = uid('slide');
    const elements = clone(tpl.elements || []).map(el => ({
        ...el,
        id: uid(el.type || 'el'),
        motion: engine.normalizeLayerMotion(el.motion)
    }));
    next.blocks.push({
        id: newId,
        type: 'composite',
        title: tpl.name || `Slide ${next.blocks.length + 1}`,
        cue: engine.normalizeCue(clone(tpl.cue || {})),
        nativeCanvas: { version: 1, replacesLegacy: true, elements }
    });
    try {
        await saveProjectBlocks(next, newId);
        toast(`Added slide from "${tpl.name}"`, 'success');
    } catch (problem) { error(problem.message); }
}
function openTemplatesDialog() {
    if (!project) return;
    let dialog = document.getElementById('ps-template-dialog');
    if (!dialog) {
        dialog = document.createElement('dialog');
        dialog.id = 'ps-template-dialog';
        dialog.className = 'ps-template-dialog';
        document.body.appendChild(dialog);
        dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
    }
    const render = () => {
        const all = [...slideTemplates, ...listBuiltinSlideTemplates()];
        dialog.innerHTML = `
            <div class="ps-act-modal-head">
                <div>
                    <h3>Slide Templates</h3>
                    <span class="hint">Stamp a starter layout or one of your saved custom slide templates.</span>
                </div>
                <div style="display:flex;gap:6px;">
                    <button type="button" id="ps-tpl-save-current" class="ps-rail-btn">Save Current Slide…</button>
                    <button type="button" id="ps-tpl-close" class="ps-rail-btn">Close</button>
                </div>
            </div>
            <div class="ps-tpl-grid">
                ${all.map(tpl => {
                    const fakeBlock = { id: tpl.id, title: tpl.name, cue: tpl.cue || {}, nativeCanvas: { elements: tpl.elements || [] } };
                    return `<div class="ps-tpl-card">
                        ${renderSlideThumbHtml(project, fakeBlock, tpl.elements || [], tpl.cue || {}, 0)}
                        <div class="ps-tpl-card-foot">
                            <div>
                                <div class="ps-tpl-card-title">${esc(tpl.name)}</div>
                                <div class="ps-tpl-card-cat">${esc(tpl.category || (tpl.builtin ? 'Starter' : 'Custom'))}</div>
                            </div>
                            <div style="display:flex;gap:4px;">
                                ${!tpl.builtin ? `<button type="button" class="ps-rail-btn" data-tpl-del="${esc(tpl.id)}" style="color:var(--danger);" title="Delete template">Del</button>` : ''}
                                <button type="button" class="primary ps-rail-btn" data-tpl-use="${esc(tpl.id)}">Use</button>
                            </div>
                        </div>
                    </div>`;
                }).join('')}
            </div>
        `;
        dialog.querySelector('#ps-tpl-close')?.addEventListener('click', () => dialog.close());
        dialog.querySelector('#ps-tpl-save-current')?.addEventListener('click', async () => {
            dialog.close();
            await saveSlideAsTemplate(slide?.id);
        });
        dialog.querySelectorAll('[data-tpl-use]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const tpl = all.find(t => t.id === btn.dataset.tplUse);
                dialog.close();
                if (tpl) await createSlideFromTemplate(tpl);
            });
        });
        dialog.querySelectorAll('[data-tpl-del]').forEach(btn => {
            btn.addEventListener('click', async () => {
                try {
                    const res = await request(`/api/credit-suite/slide-templates/${encodeURIComponent(btn.dataset.tplDel)}`, { method: 'DELETE' });
                    slideTemplates = res.templates || [];
                    render();
                } catch (problem) { error(problem.message); }
            });
        });
    };
    render();
    if (!dialog.open) dialog.showModal();
}
async function deleteSlide(targetId = slide?.id) {
    if (!project || !targetId) return;
    const slides = project.blocks.filter(block => block.type !== 'spacer');
    if (slides.length <= 1) return error('A presentation must have at least one slide.');
    const target = slides.find(block => block.id === targetId);
    if (!target) return;
    const confirmed = await openStudioDialog({
        title: 'Delete slide?',
        accept: 'Delete',
        content: `<p>Delete "${esc(target.title || target.id)}" from this presentation?</p>`
    });
    if (!confirmed) return;
    if (state.dirty && targetId !== slide?.id && !await save()) return;
    const next = clone(project);
    const idx = next.blocks.findIndex(block => block.id === targetId);
    next.blocks = next.blocks.filter(block => block.id !== targetId);
    const fallback = targetId === slide?.id
        ? next.blocks.filter(block => block.type !== 'spacer')[Math.max(0, idx - 1)]?.id
        : slide?.id;
    try { await saveProjectBlocks(next, fallback); } catch (problem) { error(problem.message); }
}
async function reorderSlides(orderedIds) {
    if (!project || !Array.isArray(orderedIds) || !orderedIds.length) return;
    if (state.dirty && !await save()) { renderSlides(); return; }
    const next = clone(project);
    const byId = new Map(next.blocks.filter(b => b.type !== 'spacer').map(b => [b.id, b]));
    const reordered = orderedIds.map(id => byId.get(id)).filter(Boolean);
    if (reordered.length !== byId.size) { renderSlides(); return; }
    let cursor = 0;
    next.blocks = next.blocks.map(block => (block.type === 'spacer' ? block : reordered[cursor++]));
    try {
        await saveProjectBlocks(next, slide?.id);
    } catch (problem) {
        error(problem.message);
        renderSlides();
    }
}
function initAddMenu() {
    const addMenu = $('add-menu');
    const toggleBtn = $('add-element');
    const searchInput = $('add-element-search');
    const searchClear = $('add-element-search-clear');
    const emptyEl = $('add-element-empty');
    const emptyQuery = $('add-element-empty-query');
    const emptyClear = $('add-element-empty-clear');
    if (!addMenu || !toggleBtn) return;

    const filter = query => {
        const q = (query || '').trim().toLowerCase();
        if (searchClear) searchClear.hidden = !q;
        let visible = 0;
        addMenu.querySelectorAll('.menu-item-btn[data-add]').forEach(btn => {
            const title = btn.querySelector('.menu-item-title')?.textContent?.toLowerCase() || '';
            const desc = btn.querySelector('.menu-item-desc')?.textContent?.toLowerCase() || '';
            const kw = (btn.dataset.keywords || '').toLowerCase();
            const type = (btn.dataset.add || '').toLowerCase();
            const match = !q || title.includes(q) || desc.includes(q) || kw.includes(q) || type.includes(q);
            btn.hidden = !match;
            if (match) visible++;
        });
        addMenu.querySelectorAll('.menu-section').forEach(sec => {
            sec.hidden = !Array.from(sec.querySelectorAll('.menu-item-btn[data-add]')).some(b => !b.hidden);
        });
        addMenu.querySelectorAll('.menu-panel-col').forEach(col => {
            col.hidden = !Array.from(col.querySelectorAll('.menu-section')).some(s => !s.hidden);
        });
        if (emptyEl) emptyEl.hidden = visible > 0;
        if (emptyQuery) emptyQuery.textContent = query || '';
    };
    const close = () => {
        addMenu.classList.remove('open');
        toggleBtn.setAttribute('aria-expanded', 'false');
    };
    toggleBtn.addEventListener('click', event => {
        event.stopPropagation();
        const open = addMenu.classList.toggle('open');
        toggleBtn.setAttribute('aria-expanded', String(open));
        if (open && searchInput) {
            searchInput.value = '';
            filter('');
            requestAnimationFrame(() => searchInput.focus());
        }
    });
    searchInput?.addEventListener('input', () => filter(searchInput.value));
    searchInput?.addEventListener('keydown', event => {
        if (event.key === 'Escape') { close(); toggleBtn.focus(); }
        else if (event.key === 'Enter') {
            const first = Array.from(addMenu.querySelectorAll('.menu-item-btn[data-add]')).find(b => !b.hidden);
            if (first) { event.preventDefault(); first.click(); }
        }
    });
    searchClear?.addEventListener('click', () => { if (searchInput) { searchInput.value = ''; filter(''); searchInput.focus(); } });
    emptyClear?.addEventListener('click', () => { if (searchInput) { searchInput.value = ''; filter(''); searchInput.focus(); } });
    addMenu.querySelectorAll('[data-add]').forEach(btn => {
        btn.addEventListener('click', () => {
            close();
            add(btn.dataset.add);
        });
    });
    $('add-preset')?.addEventListener('click', () => { close(); addPreset(); });
    document.addEventListener('click', event => { if (!addMenu.contains(event.target)) close(); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && addMenu.classList.contains('open')) close(); });
}
function initRailTabs() {
    const key = 'streampulse.presentation-studio.rail-tab';
    const setTab = tab => {
        const active = tab === 'layers' ? 'layers' : 'slides';
        document.querySelectorAll('[data-ps-tab]').forEach(btn => {
            btn.setAttribute('aria-selected', String(btn.dataset.psTab === active));
        });
        const slidesPanel = $('slides-panel');
        const layersPanel = $('layers-panel');
        if (slidesPanel) slidesPanel.hidden = active !== 'slides';
        if (layersPanel) layersPanel.hidden = active !== 'layers';
        try { localStorage.setItem(key, active); } catch {}
    };
    document.querySelectorAll('[data-ps-tab]').forEach(btn => {
        btn.addEventListener('click', () => setTab(btn.dataset.psTab));
    });
    let initial = 'slides';
    try { initial = localStorage.getItem(key) || 'slides'; } catch {}
    setTab(initial);
}
function initSlidesRail() {
    const list = $('presentation-slides');
    if (!list) return;
    list.addEventListener('click', async event => {
        const item = event.target.closest('.ps-slide-item');
        if (!item) return;
        const slideId = item.dataset.slideId;
        const actionBtn = event.target.closest('[data-slide-action]');
        if (actionBtn) {
            event.stopPropagation();
            if (actionBtn.dataset.slideAction === 'take') command('take', { cueId: slideId });
            else if (actionBtn.dataset.slideAction === 'dup') duplicateSlide(slideId);
            else if (actionBtn.dataset.slideAction === 'save-tpl') saveSlideAsTemplate(slideId);
            else if (actionBtn.dataset.slideAction === 'del') deleteSlide(slideId);
            return;
        }
        if (slideId === slide?.id) return;
        if (!await discardChanges()) return;
        setSlide(slideId);
    });
    if (window.Sortable) {
        slidesSortable = window.Sortable.create(list, {
            handle: '.ps-slide-grip',
            animation: 150,
            ghostClass: 'ps-slide-ghost',
            onEnd: () => {
                const orderedIds = Array.from(list.querySelectorAll('.ps-slide-item')).map(el => el.dataset.slideId).filter(Boolean);
                reorderSlides(orderedIds);
            }
        });
    }
}
function convertLegacyToNative() {
    if (!project || !slide || slideReplacesLegacy) return;
    const sourceSlide = {
        ...clone(slide),
        nativeCanvas: { version: 1, replacesLegacy: false, elements: clone(state.overlay.elements) }
    };
    const converted = engine.migrateSlideToNative(project, sourceSlide);
    if (converted.length > 100) return error('Converted slide exceeds the 100-layer limit.');
    slideReplacesLegacy = true;
    const normalized = normalizeLoaded({
        id: state.overlay.id,
        name: state.overlay.name,
        canvas: state.overlay.canvas,
        elements: converted
    });
    state.overlay.elements = normalized.elements;
    normalizeZ();
    state.selectedIds.clear();
    renderAll();
    showLegacy();
    changed(true);
    syncDirty();
    error('');
}
function syncToggles() {
    $('toggle-snap')?.setAttribute('aria-pressed', String(!!prefs.snap));
    if ($('snap-opt-align')) $('snap-opt-align').checked = prefs.snapAlign !== false;
    if ($('snap-opt-spacing')) $('snap-opt-spacing').checked = prefs.snapSpacing !== false;
    if ($('snap-opt-dimensions')) $('snap-opt-dimensions').checked = prefs.snapDimensions !== false;
    $('toggle-grid')?.setAttribute('aria-pressed', String(!!prefs.grid));
    $('toggle-safe')?.setAttribute('aria-pressed', String(!!prefs.safeZones));
    $('toggle-edge-distances')?.setAttribute('aria-pressed', String(!!prefs.edgeDistances));
    $('toggle-live')?.setAttribute('aria-pressed', String(!!prefs.live));
    $('toggle-fx')?.setAttribute('aria-pressed', String(!!prefs.fx));
    $('view-options-btn')?.setAttribute('aria-pressed', String(Boolean(prefs.grid || prefs.safeZones || prefs.edgeDistances)));
    $('safe-zones')?.classList.toggle('on', !!prefs.safeZones);
    if (shared.setEffectsPaused) shared.setEffectsPaused(!prefs.fx);
    if (window.OverlayFilters?.setEffectsPaused) window.OverlayFilters.setEffectsPaused(!prefs.fx);
    if (window.OverlayRetro?.setEffectsPaused) window.OverlayRetro.setEffectsPaused(!prefs.fx);
}
function initGuideAndSnapControls() {
    const snapWrap = $('snap-menu-wrap');
    const viewWrap = $('view-menu-wrap');
    const closePopovers = () => {
        snapWrap?.classList.remove('open');
        $('snap-options-btn')?.setAttribute('aria-expanded', 'false');
        viewWrap?.classList.remove('open');
        $('view-options-btn')?.setAttribute('aria-expanded', 'false');
    };
    $('toggle-snap')?.addEventListener('click', () => { prefs.snap = !prefs.snap; savePrefs(); syncToggles(); });
    $('snap-options-btn')?.addEventListener('click', event => {
        event.stopPropagation();
        viewWrap?.classList.remove('open');
        $('view-options-btn')?.setAttribute('aria-expanded', 'false');
        const open = snapWrap?.classList.toggle('open');
        $('snap-options-btn')?.setAttribute('aria-expanded', String(!!open));
    });
    $('view-options-btn')?.addEventListener('click', event => {
        event.stopPropagation();
        snapWrap?.classList.remove('open');
        $('snap-options-btn')?.setAttribute('aria-expanded', 'false');
        const open = viewWrap?.classList.toggle('open');
        $('view-options-btn')?.setAttribute('aria-expanded', String(!!open));
    });
    document.addEventListener('click', event => {
        if (snapWrap && !snapWrap.contains(event.target)) {
            snapWrap.classList.remove('open');
            $('snap-options-btn')?.setAttribute('aria-expanded', 'false');
        }
        if (viewWrap && !viewWrap.contains(event.target)) {
            viewWrap.classList.remove('open');
            $('view-options-btn')?.setAttribute('aria-expanded', 'false');
        }
    });
    document.addEventListener('keydown', event => { if (event.key === 'Escape') closePopovers(); });
    $('snap-opt-align')?.addEventListener('change', e => { prefs.snapAlign = e.target.checked; savePrefs(); });
    $('snap-opt-spacing')?.addEventListener('change', e => { prefs.snapSpacing = e.target.checked; savePrefs(); });
    $('snap-opt-dimensions')?.addEventListener('change', e => { prefs.snapDimensions = e.target.checked; savePrefs(); });
    $('toggle-grid')?.addEventListener('click', () => { prefs.grid = !prefs.grid; savePrefs(); syncToggles(); syncCanvasUI(); });
    $('toggle-safe')?.addEventListener('click', () => { prefs.safeZones = !prefs.safeZones; savePrefs(); syncToggles(); syncCanvasUI(); });
    $('toggle-edge-distances')?.addEventListener('click', () => { prefs.edgeDistances = !prefs.edgeDistances; savePrefs(); syncToggles(); renderSelectionUI(); });
    $('toggle-fx')?.addEventListener('click', () => { prefs.fx = !prefs.fx; savePrefs(); syncToggles(); });
    $('toggle-live')?.addEventListener('click', () => { prefs.live = !prefs.live; savePrefs(); syncToggles(); renderCanvas(); });
    syncToggles();
}
function setStudioMode(mode) {
    studioMode = mode === 'live' ? 'live' : 'edit';
    document.querySelector('.presentation-studio')?.classList.toggle('is-live-mode', studioMode === 'live');
    document.querySelectorAll('[data-ps-mode]').forEach(btn => {
        btn.setAttribute('aria-selected', String(btn.dataset.psMode === studioMode));
    });
    if (studioMode === 'live') {
        timeline?.exitPreview();
        livePanel?.setActive(true);
        livePanel?.updateStatus(liveTransport);
    } else {
        livePanel?.setActive(false);
        requestAnimationFrame(() => fitView(true));
    }
    try { localStorage.setItem('streampulse.presentation-studio.mode', studioMode); } catch {}
    if (project && slide) {
        history.replaceState(null, '', `?project=${encodeURIComponent(project.id)}&slide=${encodeURIComponent(slide.id)}${studioMode === 'live' ? '&mode=live' : ''}`);
    }
}
async function command(name, extra = {}) {
    if (['arm', 'disarm', 'toggle-arm'].includes(name)) {
        try {
            await request(`/api/credit-suite/cues/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
            error('');
        } catch (problem) { error(problem.message); }
        return;
    }
    if (!project || !slide) return;
    if (['take', 'update'].includes(name) && state.dirty && !await save()) return;
    try {
        await request(`/api/credit-suite/cues/${name}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                projectId: project.id,
                ...(name === 'take' ? { cueId: extra.cueId || slide.id } : { requireLive: true })
            })
        });
        error('');
    } catch (problem) { error(problem.message); }
}
async function init() {
    registerRenderAll(renderAll); registerFitView(fitView); registerSelectionChange(selectChanged);
    registerLayerCallbacks({ onRenderCanvas: renderCanvas, onRenderProperties: renderProperties, onRenderAll: renderAll });
    const assetPicker = initEditorAssetPicker({
        state,
        shared,
        primary,
        byId,
        selectedElements,
        uploadAsset: upload,
        fitToMedia,
        toast,
        onAddImageElement: async asset => {
            timeline?.exitPreview();
            if (state.overlay.elements.length >= 100) return error('A slide can contain at most 100 native layers.');
            const element = createElementData('image', { src: asset.url, name: asset.label || asset.name || 'Image' });
            const activeStep = stepsCtrl?.getActiveStep?.() || 0;
            element.motion = activeStep > 0
                ? engine.normalizeLayerMotion({ startMode: 'build', buildIndex: activeStep })
                : engine.normalizeLayerMotion();
            state.overlay.elements.push(element);
            await fitToMedia(element, asset.url, 'image');
            normalizeZ();
            renderAll();
            setSelection([element.id]);
            changed(true);
            toast(`Imported artwork: ${asset.label || asset.name}`, 'success');
        },
        onApplied: () => {
            renderAll();
            changed(true);
        }
    });
    assetPickerRef = assetPicker;
    actionsUI = createPresentationActionsUI({
        getSlideCue: () => slideCue,
        getSlide: () => slide,
        onChanged: () => {
            syncDirty();
            renderSlideCue();
            renderSlides();
            stepsCtrl?.renderToolbar();
        }
    });
    bgUI = createPresentationBackgroundUI({
        getProject: () => project,
        getSlideCue: () => slideCue,
        openAssetPicker: (opts, onPick) => assetPickerRef?.openAssetPicker(opts, onPick),
        onSlideBackgroundChange: () => {
            syncStageBackground();
            showLegacy();
            syncDirty();
            renderSlides();
        },
        onSaveDeckBackground: async nextDeckBg => {
            if (!project) return;
            if (state.dirty && !await save()) return;
            const next = clone(project);
            next.background = nextDeckBg;
            try {
                await saveProjectBlocks(next, slide?.id);
                toast('Deck default background saved', 'success');
            } catch (problem) { error(problem.message); }
        }
    });
    deckSettingsUI = createPresentationDeckSettings({
        getProject: () => project,
        onOpenDeckBackground: () => bgUI?.openDeckBackgroundDialog(),
        onSaveDeckSettings: async next => {
            try {
                await saveProjectBlocks(next, slide?.id);
                toast('Deck settings saved', 'success');
            } catch (problem) { error(problem.message); }
        }
    });
    notesUI = createPresentationNotesUI({
        getProject: () => project,
        getSlide: () => slide,
        getSlideCue: () => slideCue,
        getStepsList: () => stepsCtrl?.getStepsList?.() || [],
        getActiveStep: () => stepsCtrl?.getActiveStep?.() || 0,
        onChanged: () => {
            syncDirty();
            renderSlideCue();
            renderSlides();
            livePanel?.refresh();
        }
    });
    stepsCtrl = createPresentationSteps({
        toolbarHost: $('presentation-step-bar'),
        getSlideCue: () => slideCue,
        getProject: () => project,
        getSlide: () => slide,
        onRenderAll: renderAll,
        onSyncDirty: () => { syncDirty(); renderSlides(); },
        onOpenActionsForStep: stepIdx => actionsUI?.open(`step:${stepIdx}`),
        onOpenNotesForStep: stepIdx => notesUI?.open(`step:${stepIdx}`)
    });
    registerInspectorCallbacks({
        onRunAction: action, onAlignSelection: align, onDistributeSelection: distribute, onUploadAsset: upload, onFitToMedia: fitToMedia,
        onOpenObsModal: () => error('OBS source linking is not available in Presentation Studio yet.'),
        onRefreshObsSources: async () => error('OBS source linking is not available in Presentation Studio yet.'),
        onSnapObsLayer: async () => error('OBS source linking is not available in Presentation Studio yet.'),
        onOpenAssetDialog: (targetId, onPick) => assetPicker.openAssetPicker(targetId, onPick),
        onScaleSelectionBy: percent => {
            const items = selectedElements(), snaps = scaleSnapshot(items), bounds = boundsOf(items);
            if (!snaps.length || !(percent > 0)) return;
            applyScale(snaps, { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 }, percent / 100, percent / 100);
            renderAll(); changed(true);
        }
    });
    initCanvasGestures({ onSyncGeometry: syncGeometryInputs, onUpdateStatusBar: selectChanged, onRenderProperties: renderProperties, onHideContextMenu: () => {} });
    initLayersAndPages(); initInspectorEvents();
    initAddMenu();
    initDeckMenu();
    initGuideAndSnapControls();
    initRailTabs();
    initSlidesRail();
    timeline = createPresentationTimeline({
        root: $('presentation-timeline'),
        previewHost: $('timeline-preview'),
        getContext: () => ({ project, slide, slideCue, slideReplacesLegacy }),
        getCanonicalElements: () => (stepsCtrl ? stepsCtrl.exportCanonicalElements(state.overlay?.elements || []) : (state.overlay?.elements || [])),
        getLiveStatus: () => state.liveStatus || {},
        getActiveStep: () => stepsCtrl?.getActiveStep?.() || 0,
        getStepsList: () => stepsCtrl?.getStepsList?.() || [],
        onPreviewModeChange: active => {
            document.querySelector('.presentation-studio')?.classList.toggle('is-timeline-preview', active);
        },
        onMotionChange: () => {
            stepsCtrl?.renderToolbar();
            renderMotion();
            renderLayersWithSharedBadges();
            renderSlideCue();
            renderSlides();
            syncDirty();
        }
    });
    livePanel = createPresentationLive({
        root: $('presentation-live-stage'),
        getProject: () => project,
        getSelectedSlide: () => slide,
        getLiveStatus: () => state.liveStatus,
        runCommand: (name, extra) => command(name, extra),
        onError: msg => error(msg)
    });
    document.querySelectorAll('[data-ps-mode]').forEach(btn => {
        btn.addEventListener('click', () => setStudioMode(btn.dataset.psMode));
    });
    $('delete').onclick = remove;
    $('undo').onclick = undo; $('redo').onclick = redo;
    $('save').onclick = save;
    $('deck-settings').onclick = openDeckDefaults;
    if ($('deck-default-bg')) $('deck-default-bg').onclick = () => bgUI?.openDeckBackgroundDialog();
    if ($('rename-presentation')) $('rename-presentation').onclick = renamePresentation;
    if ($('duplicate-presentation')) $('duplicate-presentation').onclick = duplicatePresentation;
    if ($('delete-presentation')) $('delete-presentation').onclick = deletePresentation;
    if ($('export-presentation')) $('export-presentation').onclick = exportPresentationJson;
    if ($('import-presentation')) $('import-presentation').onclick = () => $('import-presentation-file')?.click();
    if ($('copy-output-url')) {
        $('copy-output-url').onclick = async () => {
            if (!project) return;
            const url = `${window.location.origin}/overlays/credit-suite.html?project=${encodeURIComponent(project.id)}&mediaAuthority=1`;
            try {
                await navigator.clipboard.writeText(url);
                toast('Copied OBS Browser Source URL', 'success');
            } catch {
                error('Could not copy URL to clipboard.');
            }
        };
    }
    if ($('import-presentation-file')) {
        $('import-presentation-file').onchange = async e => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) await importPresentationJson(file);
        };
    }
    $('new-presentation').onclick = createPresentation;
    $('new-slide').onclick = createSlide;
    if ($('new-slide-template')) $('new-slide-template').onclick = openTemplatesDialog;
    $('convert-legacy').onclick = convertLegacyToNative;
    $('fit-view').onclick = () => fitView(true);
    $('zoom-in').onclick = () => zoomAt(state.zoom * 1.25);
    $('zoom-out').onclick = () => zoomAt(state.zoom / 1.25);
    if ($('zoom-reset')) $('zoom-reset').onclick = () => zoomAt(1);
    $('take').onclick = () => command('take');
    document.querySelectorAll('[data-command]').forEach(button => { button.onclick = () => command(button.dataset.command); });
    $('presentation-project').onchange = async event => {
        const next = event.target.value;
        if (!await discardChanges()) { event.target.value = project.id; return; }
        setProject(next);
    };
    window.addEventListener('beforeunload', event => { if (state.dirty) { event.preventDefault(); event.returnValue = ''; } });
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            clearTimeout(reconnectTimer);
            liveSocket?.close();
        } else connectLive();
    });
    window.addEventListener('pagehide', () => {
        liveClosed = true;
        clearTimeout(reconnectTimer);
        liveSocket?.close();
        timeline?.destroy();
        livePanel?.destroy();
        stepsCtrl?.destroy();
        actionsUI?.destroy();
        bgUI?.destroy();
        deckSettingsUI?.destroy();
        notesUI?.destroy();
        slidesSortable?.destroy?.();
    });
    window.addEventListener('pageshow', event => { if (event.persisted) { liveClosed = false; connectLive(); } });
    document.addEventListener('keydown', event => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') { event.preventDefault(); save(); return; }
        if (studioMode === 'live') return;
        if (event.target.matches('input, textarea, select, [contenteditable="true"]')) return;
        if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); remove(); }
        else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'c') {
            event.preventDefault(); copySelection();
        } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'v') {
            event.preventDefault(); pasteSelection(event.shiftKey);
        } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
            event.preventDefault();
            if (event.shiftKey) redo(); else undo();
        } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'd') {
            event.preventDefault(); action('duplicate');
        }
    });
    const data = await request('/api/credit-suite');
    projects = (data.projects || []).filter(item => item.mode === 'presentation');
    slideTemplates = Array.isArray(data.slideTemplates) ? data.slideTemplates : [];
    updateDeckMenuState();
    if (!projects.length) {
        error('No presentations yet. Open "Manage Deck → New Presentation Deck…" to create your first presentation.');
        return;
    }
    setProject(projects.find(item => item.id === params.get('project'))?.id || projects[0].id, params.get('slide'));
    let initialMode = params.get('mode');
    if (!initialMode) {
        try { initialMode = localStorage.getItem('streampulse.presentation-studio.mode') || 'edit'; } catch { initialMode = 'edit'; }
    }
    setStudioMode(initialMode);
    connectLive();
    shared.loadAssetFonts?.().then(() => {
        for (const node of state.nodes.values()) node._fitKey = '';
        renderCanvas();
        timeline?.refreshVariables?.();
    }).catch(() => {});
    await refreshLiveStatus();
    loadAssetTags().catch(() => {});
}
init().catch(problem => error(problem.message));
