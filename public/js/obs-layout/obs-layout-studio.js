import { createSourceStatesStudio } from './obs-layout-states.js';
import { bindLayerReordering } from './obs-layout-layers.js';
import { createMotionPlayback, renderMotionPaths } from './obs-layout-motion-view.js';
import { createLiveTransformSync } from './obs-layout-live-sync.js';
import { createPreviewFocus } from './obs-layout-preview-focus.js';
import { createLayoutEntrances, matchesLayoutItem, hasCanvasEntrance, canvasEdgeRect } from './obs-layout-entrances.js';
import { createCanvasDistances } from './obs-layout-distances.js';
import { createMotionCards } from './obs-layout-motion-cards.js';
import { createLayoutDirectionEditor } from './obs-layout-directions.js';
import { createDirectionalPreview } from './obs-layout-direction-preview.js';
import { snapCanvasRect, resizeRectProportionally, snapProportionalRect } from './obs-layout-pixels.js';
import { createSourceSlotsStudio } from './obs-layout-slots.js';
import { createSourceSlotsManager } from './obs-layout-slots-manager.js';
import { esc, showNotice, createLayoutModals } from './obs-layout-modals.js';
import {
    ANCHOR_RATIOS,
    WRITABLE_TRANSFORM_FIELDS,
    computeContentRect,
    computeScaledBorderBoxes,
    getEffectiveSnapBox,
    rectToObsPatch,
    getStagedWritableTransform,
    positionalAlignmentPatch,
    positionalAxes,
    evalLocalEasing,
    evalLocalPathPoint,
    getSavedItemTargetRect,
    computeSnapRect,
    computeResizeSnapRect
} from './obs-layout-geometry.js';
import { renderStageCanvas, renderLayersList } from './obs-layout-stage-renderer.js';

const TAB_STORAGE_KEY = 'sp_obs_layout_top_tab';
const INSP_STORAGE_KEY = 'sp_obs_layout_insp_tab';
let motionCards = null;
const LEFT_TAB_STORAGE_KEY = 'sp_obs_layout_left_tab';
const SCENE_STORAGE_KEY = 'sp_obs_layout_scene';
const CONFIRM_STORAGE_KEY = 'sp_obs_layout_confirm_apply';
const LIVESYNC_STORAGE_KEY = 'sp_obs_layout_live_sync';
const IGNORE_LOCKS_STORAGE_KEY = 'sp_obs_layout_ignore_locks';
const LOCK_ASPECT_STORAGE_KEY = 'sp_obs_layout_lock_aspect';
const BROWSER_REFLOW_STORAGE_KEY = 'sp_obs_layout_browser_reflow';
const RECALL_SLOTS_STORAGE_KEY = 'sp_obs_layout_recall_slots';
const MAX_HISTORY = 40;

let lockAspectRatio = true;
const browserReflowSources = new Set();
try {
    const savedReflow = JSON.parse(localStorage.getItem(BROWSER_REFLOW_STORAGE_KEY) || '[]');
    if (Array.isArray(savedReflow)) savedReflow.forEach(name => { if (typeof name === 'string' && name) browserReflowSources.add(name); });
} catch { /* ignore */ }

function isBrowserSource(item) {
    return Boolean(item && item.inputKind === 'browser_source');
}

function isBrowserReflowEnabled(sourceName) {
    return Boolean(sourceName && browserReflowSources.has(sourceName));
}

function setBrowserReflowEnabled(sourceName, enabled) {
    if (!sourceName) return;
    if (enabled) browserReflowSources.add(sourceName);
    else browserReflowSources.delete(sourceName);
    try { localStorage.setItem(BROWSER_REFLOW_STORAGE_KEY, JSON.stringify([...browserReflowSources])); } catch { /* ignore */ }
}

function applyBrowserReflowToItem(item, targetW, targetH) {
    const w = Math.max(16, Math.min(8192, Math.round(Number(targetW) || item.rect.width || 1920)));
    const h = Math.max(16, Math.min(8192, Math.round(Number(targetH) || item.rect.height || 1080)));
    const tx = item.transform || {};
    const cropX = (Number(tx.cropLeft) || 0) + (Number(tx.cropRight) || 0);
    const cropY = (Number(tx.cropTop) || 0) + (Number(tx.cropBottom) || 0);
    const browserW = Math.max(16, Math.min(8192, w + cropX));
    const browserH = Math.max(16, Math.min(8192, h + cropY));
    item.rect.width = w;
    item.rect.height = h;
    item.transform.sourceWidth = browserW;
    item.transform.sourceHeight = browserH;
    item.transform.boundsType = 'OBS_BOUNDS_NONE';
    delete item.transform.boundsWidth;
    delete item.transform.boundsHeight;
    const signX = (Number(tx.scaleX) || 1) < 0 ? -1 : 1;
    const signY = (Number(tx.scaleY) || 1) < 0 ? -1 : 1;
    item.transform.scaleX = signX;
    item.transform.scaleY = signY;
    const posPatch = rectToObsPatch(item, item.rect);
    const patch = {
        ...posPatch,
        boundsType: 'OBS_BOUNDS_NONE',
        scaleX: signX,
        scaleY: signY
    };
    item.transform.positionX = patch.positionX;
    item.transform.positionY = patch.positionY;
    const browserSize = { width: browserW, height: browserH };
    item._pendingBrowserSize = browserSize;
    return { browserSize, patch };
}

let studioState = null;
let currentScene = '';
let loadedScene = '';
let sceneRequest = null;
let baseWidth = 1920;
let baseHeight = 1080;
let canvasScale = 0.5;
let items = [];
let selectedItemId = null;
let selectedRatio = 'native';
let selectedAnchor = 'c';
let selectedAspectRotation = 0;
let selectedAspectFlipH = false;
let selectedAspectFlipV = false;
let backdropDataUrl = '';
let snapshotSequence = 0;
let dragState = null;
let cpDragState = null;
let cpRenderFrame = null;
let liveSyncTimer = null;
let backdropRefreshTimer = null;
let stageObserver = null;
let historyStack = [];
let historyIndex = -1;
let previewLayoutId = null;
let motionFromLayoutId = "";
let activeLayoutId = null;
let customControlPoint = null;
let itemMotionDrafts = {}; // sourceName -> { pathType, delayMs, waypoints: [{x,y}] }
let motionPathView = null;
let playbackPlan = null;
let previewAnimPositions = null;
let applyingPending = false;
let pendingItemIds = new Set();
const pendingErrors = new Map();
let motionPathDirty = false;
let transformClipboard = null; // sceneItemId -> { left, top, width, height, opacity }
let sourceSlotsStudio = null;
let sourceSlotsManager = null;
let sourceStatesStudio = null;
let sourceStatePreview = null;

const $ = id => document.getElementById(id);
const layoutDirections = createLayoutDirectionEditor({
    api, getContext: () => {
        const to = getTargetLayout();
        return { from: getFromLayout(), to: to && { ...to, transitionType: $('ol-trans-type')?.value || to.transitionType } };
    },
    setState: state => { studioState = { ...studioState, ...state }; renderLayoutsList(); renderInspector(); },
    onDraftChange: () => { stopPreviewPlayback(); playbackPlan = null; applyScrubPercent(Number($('ol-motion-scrub')?.value) || 0); }
});
const previewFocus = createPreviewFocus({
    getScene: () => currentScene, getItems: () => items, getSelected: getSelectedItem,
    hasBackdrop: () => Boolean($('ol-show-backdrop')?.checked && backdropDataUrl),
    changed: () => { renderLayers(); renderCanvas(); }
});
const layoutEntrances = createLayoutEntrances({
    api, getState: () => studioState,
    getContext: () => ({ sceneName: currentScene, item: getSelectedItem() }),
    setState: state => { studioState = { ...studioState, ...state }; renderLayoutsList(); renderInspector(); },
    getCanvas: () => ({ width: baseWidth, height: baseHeight }),
    targetRect: getSavedItemTargetRect, easing: evalLocalEasing,
    notice: showNotice, refreshCanvas: renderCanvas, drawFrame: updatePreviewItem,
    canPreview: item => previewFocus.visible(item),
    preparePreview: () => {
        stopPreviewPlayback();
        sourceStatesStudio?.stopPreview();
        previewLayoutId = null;
        previewAnimPositions = null;
        renderLayoutsList();
    }
});
const canvasDistances = createCanvasDistances({
    toggle: $('ol-show-distances'), canvas: $('ol-canvas'),
    getCanvas: () => ({ width: baseWidth, height: baseHeight, scale: canvasScale }),
    getSelection: () => {
        const item = getSelectedItem();
        if (!item || !previewFocus.visible(item)) return null;
        const state = sourceStatePreview?.sceneItemId === item.sceneItemId ? sourceStatePreview : null;
        const observed = sourceStatesStudio?.editing ? { ...item._origRect, rotation: item._origTransform?.rotation || 0,
            alignment: item._origTransform?.alignment ?? 5 } : null;
        const preview = state || layoutEntrances.previewFor(item) || previewAnimPositions?.[item.sceneItemId] || observed;
        const [ax, ay] = positionalAxes(item.transform || {}, preview?.alignment);
        return { rect: preview || item.rect, rotation: preview?.rotation ?? item.transform?.rotation ?? 0,
            alignment: preview?.alignment ?? item.transform?.alignment ?? 5,
            anchorX: preview?.anchorX ?? ax, anchorY: preview?.anchorY ?? ay };
    }
});

const modals = createLayoutModals({
    onNotice: showNotice,
    onDeleteLayout: async id => {
        const layout = (studioState?.layouts || []).find(l => l.id === id);
        try {
            const res = await api(`/api/obs-layout/layouts/${encodeURIComponent(id)}`, { method: 'DELETE' });
            studioState = { ...studioState, ...res.state };
            if (previewLayoutId === id) {
                previewLayoutId = null;
                itemMotionDrafts = {};
            }
            renderLayoutsList();
            renderCanvas();
            showNotice(`Deleted layout "${layout?.name || id}"`);
        } catch (err) {
            showNotice(err.message);
        }
    }
});
const { openConfirmModal, closeConfirmModal, openDeleteLayoutModal, closeDeleteLayoutModal } = modals;

function updatePendingBar() {
    const bar = $('ol-pending-bar');
    const lbl = $('ol-pending-label');
    const count = pendingItemIds.size;
    if (bar) bar.hidden = count === 0 || Boolean(sourceStatesStudio?.editing);
    const error = pendingErrors.values().next().value;
    if (lbl) lbl.textContent = error ? `OBS rejected the edit: ${error}. Your changes are preserved.` : `${count} source${count === 1 ? "" : "s"} modified (not yet pushed to OBS)`;
}

function markMotionDirty(dirty = true) {
    stopPreviewPlayback();
    motionPathDirty = Boolean(dirty);
    const btn = $('ol-btn-save-path');
    if (btn) btn.textContent = motionPathDirty ? "Save Path *" : "Save Path";
}

async function applyPendingChangesToObs(changes) {
    if (applyingPending || !changes.length) return;
    applyingPending = true;
    $('ol-btn-apply-pending').disabled = true;
    $('ol-btn-discard-pending').disabled = true;
    let applied = 0, failed = 0, cancelled = 0;
    const errors = [];
    try {
        for (const { item, snapshot } of changes) {
            const result = await syncTransform(item, snapshot);
            if (result.applied) applied++;
            else if (result.error) { failed++; errors.push(`${item.sourceName}: ${result.error.message}`); }
            else cancelled++;
        }
    } finally {
        applyingPending = false;
        $('ol-btn-apply-pending').disabled = false;
        $('ol-btn-discard-pending').disabled = false;
        updatePendingBar();
    }
    const summary = `Applied ${applied} source change${applied === 1 ? '' : 's'} to OBS.`;
    showNotice(failed || cancelled ? `${summary} ${failed} failed; ${cancelled} superseded or skipped. Unapplied edits remain staged. ${errors.join(' ')}` : summary);
}

async function api(url, opts = {}) {
    const fetchOpts = {
        headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
        ...opts
    };
    const res = window.StreamPulseAdminAuth?.fetchWithAuthRetry
        ? await window.StreamPulseAdminAuth.fetchWithAuthRetry(url, fetchOpts)
        : await fetch(url, fetchOpts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status, code: data.code });
    return data;
}

function getSelectedItem() {
    return items.find(i => i.sceneItemId === selectedItemId) || null;
}

function isCanvasLocked(item) {
    return Boolean(item?.locked) && !$('ol-ignore-locks')?.checked;
}

function scheduleBackdropRefresh(delayMs = 180) {
    if (!$('ol-show-backdrop')?.checked || !currentScene) return;
    if (backdropRefreshTimer) clearTimeout(backdropRefreshTimer);
    backdropRefreshTimer = setTimeout(() => {
        backdropRefreshTimer = null;
        refreshSnapshot();
    }, delayMs);
}

const syncTransform = createLiveTransformSync({
    send: (item, snapshot) => {
        if (snapshot.sceneName !== currentScene || !items.includes(item)) return { skipped: true };
        if (!snapshot.force && (!$('ol-live-sync').checked || sourceStatesStudio?.editing)) {
            pendingItemIds.add(item.sceneItemId);
            updatePendingBar();
            return { skipped: true };
        }
        return api('/api/obs-layout/transform', {
            method: 'POST',
            body: JSON.stringify({
                sceneName: snapshot.sceneName,
                containerName: snapshot.containerName,
                sceneItemId: item.sceneItemId,
                sourceName: item.sourceName,
                transform: snapshot.patch,
                ...(snapshot.browserSize ? { browserSize: snapshot.browserSize } : {}),
                ...(typeof snapshot.visible === 'boolean' ? { visible: snapshot.visible } : {}),
                ...(typeof snapshot.locked === 'boolean' ? { locked: snapshot.locked } : {})
            })
        });
    },
    acknowledge: (item, snapshot, idle) => {
        const previous = item._origTransform;
        item._origRect = { ...snapshot.rect };
        // Advance the acknowledged base without overwriting newer inspector edits.
        for (const [key, value] of Object.entries(snapshot.patch)) {
            if (item.transform[key] === snapshot.transform[key] || (item._syncRevision === snapshot.revision && item.transform[key] === previous?.[key])) item.transform[key] = value;
        }
        item._origTransform = { ...snapshot.transform, ...snapshot.patch };
        if (snapshot.browserSize) {
            item._origTransform.sourceWidth = snapshot.browserSize.width;
            item._origTransform.sourceHeight = snapshot.browserSize.height;
            if (item._pendingBrowserSize
                && item._pendingBrowserSize.width === snapshot.browserSize.width
                && item._pendingBrowserSize.height === snapshot.browserSize.height) {
                delete item._pendingBrowserSize;
            }
        }
        if (typeof snapshot.visible === 'boolean') item._origVisible = snapshot.visible;
        if (typeof snapshot.locked === 'boolean') item._origLocked = snapshot.locked;
        if (snapshot.sceneName !== currentScene || !items.includes(item)) return;
        const unchanged = Object.keys(snapshot.rect).every(key => item.rect[key] === snapshot.rect[key]) &&
            WRITABLE_TRANSFORM_FIELDS.every(key => item.transform[key] === item._origTransform[key]) &&
            !item._pendingBrowserSize &&
            item.visible === item._origVisible && item.locked === item._origLocked;
        const hadError = pendingErrors.delete(item.sceneItemId);
        if (unchanged) pendingItemIds.delete(item.sceneItemId);
        if (unchanged || hadError) updatePendingBar();
        if (snapshot.refreshBackdrop) scheduleBackdropRefresh(160);
        if (idle && unchanged && snapshot.refreshBackdrop) showNotice(`Live synced ${item.sourceName} to OBS.`);
    },
    fail: (item, snapshot, error) => {
        if (snapshot.sceneName !== currentScene || !items.includes(item)) return;
        pendingItemIds.add(item.sceneItemId);
        pendingErrors.set(item.sceneItemId, error.message);
        updatePendingBar();
        showNotice(`OBS sync error: ${error.message}. Your edit is still staged.`);
    }
});

async function pushTransformNow(item, extraPatch = {}, { refreshBackdrop = false, force = false, includeItemState = false, browserSize = null } = {}) {
    if (!item || !currentScene) return;
    sourceStatesStudio?.stopPreview();
    item.transform = { ...item.transform, ...extraPatch };
    const revision = item._syncRevision = (item._syncRevision || 0) + 1;
    if (!force && !$('ol-live-sync')?.checked) {
        pendingItemIds.add(item.sceneItemId);
        updatePendingBar();
        showNotice(`Staged edit for ${item.sourceName} — click "Apply to OBS" when ready.`);
        return { staged: true };
    }
    const effectiveBrowserSize = browserSize || item._pendingBrowserSize || null;
    return syncTransform(item, {
        sceneName: currentScene, containerName: item.containerName || currentScene,
        patch: { ...getStagedWritableTransform(item), ...extraPatch },
        rect: { ...item.rect }, transform: { ...item.transform }, revision, refreshBackdrop, force,
        ...(effectiveBrowserSize ? { browserSize: { ...effectiveBrowserSize } } : {}),
        ...(includeItemState && item.visible !== item._origVisible ? { visible: item.visible } : {}),
        ...(includeItemState && item.locked !== item._origLocked ? { locked: item.locked } : {})
    });
}

function scheduleLiveSync(item) {
    if (!$('ol-live-sync').checked) return;
    if (liveSyncTimer) return;
    liveSyncTimer = setTimeout(() => {
        liveSyncTimer = null;
        pushTransformNow(item);
    }, 34);
}

function layoutCanvas() {
    const wrap = $('ol-stage-wrap');
    const canvas = $('ol-canvas');
    if (!wrap || !canvas) return;
    const aspect = `${baseWidth} / ${baseHeight}`;
    if (wrap.style.getPropertyValue('--ol-canvas-aspect') !== aspect) wrap.style.setProperty('--ol-canvas-aspect', aspect);
    const pad = 28;
    const availW = Math.max(1, wrap.clientWidth - pad);
    const availH = Math.max(1, wrap.clientHeight - pad);
    canvasScale = Math.min(availW / baseWidth, availH / baseHeight);
    canvas.style.width = `${Math.round(baseWidth * canvasScale)}px`;
    canvas.style.height = `${Math.round(baseHeight * canvasScale)}px`;
    $('ol-readout').textContent = `${baseWidth}×${baseHeight} (${Math.round(canvasScale * 100)}%)`;
    renderCanvas();
}

function getTargetLayout() {
    if (!previewLayoutId || !studioState) return null;
    return (studioState.layouts || []).find(l => l.id === previewLayoutId && l.sceneName === currentScene) || null;
}

function getFromLayout() {
    if (!motionFromLayoutId || !studioState) return null;
    return (studioState.layouts || []).find(l => l.id === motionFromLayoutId && l.sceneName === currentScene) || null;
}

function getStartRectForItem(curItem) {
    const fromL = getFromLayout();
    if (fromL) {
        const saved = (fromL.items || []).find(i => matchesLayoutItem(i, curItem, currentScene));
        if (saved?.transform) return getSavedItemTargetRect(curItem, saved);
    }
    return { ...curItem.rect };
}

function getOrInitItemMotion(sourceName, layout) {
    if (itemMotionDrafts[sourceName]?.autoReversed && layoutDirections.value) delete itemMotionDrafts[sourceName];
    if (!itemMotionDrafts[sourceName]) {
        const saved = (layout?.items || []).find(i => i.sourceName === sourceName);
        const m = saved?.motion || {};
        const hasOwn = Boolean(m.pathType || (Array.isArray(m.waypoints) && m.waypoints.length));
        let pathType = m.pathType || "";
        let transitionType = m.transitionType || "";
        let delayMs = Number(m.delayMs) || 0;
        let waypoints = Array.isArray(m.waypoints) ? m.waypoints.map(p => ({ x: Number(p.x), y: Number(p.y) })) : [];
        let autoReversed = false;

        // If Target (B) has no custom path of its own, auto-reverse From (A) path for seamless B->A symmetry!
        const fromL = getFromLayout();
        if (!hasOwn && fromL && fromL.id !== layout?.id && !layoutDirections.value) {
            const prevItem = (fromL.items || []).find(i => i.sourceName === sourceName);
            const pm = prevItem?.motion || {};
            const prevPt = pm.pathType || (fromL.pathType && fromL.pathType !== "direct" ? fromL.pathType : "");
            const prevWps = Array.isArray(pm.waypoints) ? pm.waypoints : [];
            if (prevPt || prevWps.length) {
                pathType = prevPt === "elbow-hv" ? "elbow-vh" : prevPt === "elbow-vh" ? "elbow-hv" : prevPt;
                transitionType = pm.transitionType || "";
                delayMs = Number(pm.delayMs) || 0;
                waypoints = [...prevWps].reverse().map(p => ({ x: Number(p.x), y: Number(p.y) }));
                autoReversed = true;
            }
        }
        itemMotionDrafts[sourceName] = { transitionType, pathType, delayMs, waypoints, autoReversed };
    }
    return itemMotionDrafts[sourceName];
}

function classifyLayerMotion(curItem, targetLayout) {
    const fromL = getFromLayout();
    const fromSaved = fromL ? (fromL.items || []).find(i => matchesLayoutItem(i, curItem, currentScene)) : null;
    const toSaved = targetLayout ? (targetLayout.items || []).find(i => matchesLayoutItem(i, curItem, currentScene)) : null;
    const startRect = getStartRectForItem(curItem);
    const targetRect = toSaved?.transform ? getSavedItemTargetRect(curItem, toSaved) : { ...startRect };
    const fromVisible = fromSaved ? (fromSaved.visible !== false) : curItem.visible;
    const targetVisible = toSaved ? (toSaved.visible !== false) : fromVisible;
    const posMoved = Math.hypot(targetRect.left - startRect.left, targetRect.top - startRect.top) >= 2;
    const sizeMoved = Math.abs(targetRect.width - startRect.width) + Math.abs(targetRect.height - startRect.height) >= 2;
    let kind = "static";
    if (!fromVisible && targetVisible) kind = "in";
    else if (fromVisible && !targetVisible) kind = "out";
    else if (posMoved || sizeMoved) kind = "move";
    return { kind, startRect, targetRect, fromVisible, targetVisible };
}

function syncCurveChips(containerId, activeVal) {
    const box = $(containerId);
    if (!box) return;
    box.querySelectorAll("[data-path-chip]").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.pathChip === String(activeVal ?? ""));
    });
}

function updateShowHideScopeUI() {
    const scope = $("ol-tr-scope")?.value === "layout" ? "layout" : "shared";
    const wrap = $("ol-tr-layout-wrap");
    const banner = $("ol-tr-scope-banner");
    const txt = $("ol-tr-scope-text");
    const btn = $("ol-btn-apply-showhide");
    const selLayoutId = $("ol-tr-target-layout")?.value || "";
    const layoutObj = (studioState?.layouts || []).find(l => l.id === selLayoutId);

    if (wrap) wrap.hidden = scope !== "layout";
    if (banner) banner.classList.toggle("is-layout", scope === "layout");
    if (scope === "layout") {
        if (txt) txt.textContent = layoutObj
            ? `Saved to layout: "${layoutObj.name}"`
            : "Pick a saved layout above (or save one in Layouts)";
        if (btn) btn.textContent = layoutObj ? `Save to "${layoutObj.name}"` : "Save to Layout";
    } else {
        if (txt) txt.textContent = `Saved to scene: "${currentScene || "Current Scene"}" (All layouts)`;
        if (btn) btn.textContent = "Save Scene Rule";
    }
}

function updateMotionModeUI() {
    layoutDirections.render();
    motionCards?.refresh();
    const layout = getTargetLayout();
    const fromL = getFromLayout();
    const sceneLayouts = (studioState?.layouts || []).filter(l => l.sceneName === currentScene);

    const fromSel = $("ol-motion-from-select");
    if (fromSel) {
        fromSel.innerHTML = '<option value="">Current Stage</option>' +
            sceneLayouts.map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join("");
        fromSel.value = fromL ? fromL.id : "";
    }
    const sel = $("ol-motion-target-select");
    if (sel) {
        sel.innerHTML = '<option value="">Pick Layout…</option>' +
            sceneLayouts.map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join("");
        sel.value = layout ? layout.id : "";
    }

    const bar = $("ol-motion-bar");
    if (bar) bar.hidden = !layout;

    const mWrap = $("ol-moving-sources-wrap");
    const mChips = $("ol-moving-sources-chips");
    if (layout) {
        const fromName = fromL ? fromL.name : "Current Stage";
        const classified = [...items].reverse().map(it => ({
            item: it,
            ...classifyLayerMotion(it, layout)
        }));
        const order = { move: 0, in: 1, out: 2, static: 3 };
        classified.sort((a, b) => order[a.kind] - order[b.kind]);
        const activeCount = classified.filter(c => c.kind !== "static").length;

        if ($("ol-motion-summary-pill")) {
            $("ol-motion-summary-pill").textContent = `${activeCount} animated / ${classified.length}`;
        }
        if ($("ol-motion-target-label")) {
            $("ol-motion-target-label").textContent = activeCount > 0
                ? `${fromName} → ${layout.name} (${activeCount} animated)`
                : `${fromName} → ${layout.name} (identical — pick another From/To or move a layer)`;
        }
        if (mWrap && mChips) {
            mWrap.hidden = classified.length === 0;
            mChips.innerHTML = classified.map(c => {
                const isSel = c.item.sceneItemId === selectedItemId;
                const d = getOrInitItemMotion(c.item.sourceName, layout);
                const metaParts = [];
                if (c.kind === "move" && d.pathType) metaParts.push(d.pathType);
                if (d.transitionType) metaParts.push(d.transitionType);
                if (d.delayMs > 0) metaParts.push(`+${d.delayMs}ms`);
                if (d.autoReversed) metaParts.push("rev");
                const pillLabel = c.kind === "move" ? "MOVE" : c.kind === "in" ? "IN" : c.kind === "out" ? "OUT" : "STATIC";
                return `<button type="button" class="ol-motion-layer-row${isSel ? " is-selected" : ""}" data-moving-id="${c.item.sceneItemId}">
                    <span class="ol-state-pill ${c.kind}">${pillLabel}</span>
                    <span class="ol-motion-layer-name" title="${esc(c.item.sourceName)}">${esc(c.item.sourceName)}</span>
                    ${metaParts.length ? `<span class="ol-motion-layer-meta">${esc(metaParts.join(" · "))}</span>` : ""}
                </button>`;
            }).join("");
        }
    } else if (mWrap) {
        mWrap.hidden = true;
    }

    const scenePath = $("ol-path-type")?.value || "direct";
    syncCurveChips("ol-scene-curve-chips", scenePath);
    if ($("ol-curve-wrap")) {
        $("ol-curve-wrap").hidden = !["arc-up", "arc-down", "s-curve"].includes(scenePath);
    }

    const itemBox = $("ol-item-motion-box");
    const cur = getSelectedItem();
    if (!itemBox) return;
    if (!layout || !cur) {
        itemBox.hidden = true;
        return;
    }
    itemBox.hidden = false;
    const cls = classifyLayerMotion(cur, layout);
    const draft = getOrInitItemMotion(cur.sourceName, layout);
    if ($("ol-item-motion-name")) {
        const tag = cls.kind.toUpperCase();
        $("ol-item-motion-name").textContent = `${cur.sourceName} (${tag})`;
    }
    if ($("ol-item-static-hint")) $("ol-item-static-hint").hidden = cls.kind !== "static";
    if ($("ol-item-motion-controls")) $("ol-item-motion-controls").hidden = cls.kind === "static";
    if ($("ol-item-curve-chips")) $("ol-item-curve-chips").hidden = cls.kind !== "move";
    syncCurveChips("ol-item-curve-chips", draft.pathType || "");
    if ($("ol-item-trans-type")) $("ol-item-trans-type").value = draft.transitionType || "";
    if ($("ol-item-delay")) $("ol-item-delay").value = String(draft.delayMs || 0);
    if ($("ol-item-wp-count")) {
        $("ol-item-wp-count").textContent = cls.kind === "move"
            ? (draft.autoReversed ? "Auto-Rev" : `${draft.waypoints.length} pt${draft.waypoints.length === 1 ? "" : "s"}`)
            : cls.kind.toUpperCase();
    }
}

function renderMotionPathOverlay(canvas) {
    const layout = getTargetLayout();
    if (!layout) return;
    const defaultPathType = $("ol-path-type")?.value || layout.pathType || "direct";
    const curve = (Number($("ol-path-curve")?.value) || 28) / 100;
    const paths = [];
    for (const saved of (layout.items || [])) {
        const cur = items.find(i => saved.sceneItemId != null
            ? i.sceneItemId === saved.sceneItemId && (i.containerName || currentScene) === (saved.containerName || currentScene)
            : i.sourceName === saved.sourceName);
        if (!cur || !saved.transform || !previewFocus.visible(cur)) continue;
        const startRect = getStartRectForItem(cur);
        const targetRect = getSavedItemTargetRect(cur, saved);
        const x0 = startRect.left + startRect.width * 0.5;
        const y0 = startRect.top + startRect.height * 0.5;
        const x1 = targetRect.left + targetRect.width * 0.5;
        const y1 = targetRect.top + targetRect.height * 0.5;
        const dist = Math.hypot(x1 - x0, y1 - y0);
        const sizeDiff = Math.abs(targetRect.width - startRect.width) + Math.abs(targetRect.height - startRect.height);
        if (dist < 2 && sizeDiff < 2) continue;

        const draft = getOrInitItemMotion(cur.sourceName, layout);
        paths.push({ id: cur.sceneItemId, name: cur.sourceName, from: startRect, to: targetRect,
            x0, y0, x1, y1, selected: cur.sceneItemId === selectedItemId, showStart: Boolean(getFromLayout()),
            pathType: draft.pathType || defaultPathType, pathCurve: curve, waypoints: draft.waypoints });
    }
    motionPathView = renderMotionPaths(canvas, { width: baseWidth, height: baseHeight, scale: canvasScale, paths, evaluatePath: evalLocalPathPoint });
}

function buildPreviewAnimPlan() {
    const layout = getTargetLayout();
    if (!layout) return null;
    const dur = Math.max(50, Number($("ol-trans-dur")?.value) || layout.durationMs || 450);
    const transType = $("ol-trans-type")?.value || layout.transitionType || "move";
    const defaultPathType = $("ol-path-type")?.value || layout.pathType || "direct";
    const easing = $("ol-easing")?.value || layout.easing || "ease-in-out";
    const curve = (Number($("ol-path-curve")?.value) || 28) / 100;

    const animItems = [];
    let maxEnd = 0;
    for (const saved of (layout.items || [])) {
        const cur = items.find(i => matchesLayoutItem(saved, i, currentScene));
        if (!cur || !saved.transform) continue;
        const fromRect = getStartRectForItem(cur);
        const toRect = getSavedItemTargetRect(cur, saved);
        const draft = getOrInitItemMotion(cur.sourceName, layout);
        const delayMs = Math.max(0, Number(draft.delayMs) || 0);
        const cls = classifyLayerMotion(cur, layout);
        const side = cls.kind === 'in' ? 'show' : cls.kind === 'out' ? 'hide' : null;
        const entrance = side && saved.itemTransition?.scope === 'layout' && saved.itemTransition[side + 'Kind'] === 'canvas_slide' ? saved.itemTransition : null;
        const direction = entrance && (side === 'show'
            ? ({ right: 'left', left: 'right', up: 'down', down: 'up' }[entrance.showDir] || 'left')
            : entrance.hideDir || 'left');
        const endpoint = entrance && canvasEdgeRect(side === 'show' ? cls.targetRect : cls.startRect, direction, baseWidth, baseHeight, saved.transform.rotation || 0);
        const duration = entrance ? entrance[side + 'DurationMs'] ?? 300 : dur;
        const fromSaved = getFromLayout()?.items?.find(saved => matchesLayoutItem(saved, cur, currentScene));
        const sequence = cls.fromVisible && cls.targetVisible && saved.aspect && layoutDirections.value
            && ['move', 'cut'].includes(draft.transitionType || transType) ? createDirectionalPreview({
            item: cur, from: fromSaved, to: saved,
            start: { ...cls.startRect, alignment: fromSaved?.transform?.alignment ?? cur.transform.alignment,
                rotation: fromSaved?.transform?.rotation ?? cur.transform.rotation },
            end: cls.targetRect, rule: layoutDirections.value, moveMs: (draft.transitionType || transType) === 'cut' ? 0 : duration,
            easing, path: { pathType: draft.pathType || defaultPathType, pathCurve: curve,
                waypoints: draft.waypoints?.length ? draft.waypoints : customControlPoint ? [customControlPoint] : [] }
        }) : null;
        maxEnd = Math.max(maxEnd, delayMs + (sequence ? sequence.duration : duration));
        animItems.push({
            sequence,
            id: cur.sceneItemId,
            kind: cls.kind,
            from: entrance && side === 'show' ? endpoint : cls.startRect,
            to: entrance && side === 'hide' ? endpoint : cls.targetRect,
            entrance: Boolean(entrance), duration, easing: entrance?.[side + 'Easing'] || easing,
            transType: draft.transitionType || transType,
            pathType: draft.pathType || defaultPathType,
            waypoints: draft.waypoints,
            delayMs
        });
    }
    return { dur, maxEnd, transType, easing, curve, animItems };
}

function applyScrubPercent(pct) {
    const plan = playbackPlan || buildPreviewAnimPlan();
    if (!plan) return;
    const clamped = Math.min(100, Math.max(0, Number(pct) || 0));
    const elapsed = (clamped / 100) * plan.maxEnd;
    if ($("ol-motion-scrub")) $("ol-motion-scrub").value = String(clamped);
    if ($("ol-motion-scrub-time")) $("ol-motion-scrub-time").textContent = `${Math.round(elapsed)} / ${Math.round(plan.maxEnd)}ms`;

    if (clamped <= 0.01 && !motionFromLayoutId) {
        previewAnimPositions = null;
        renderCanvas();
        return;
    }

    const hadPreview = Boolean(previewAnimPositions);
    previewAnimPositions = {};
    for (const a of plan.animItems) {
        if (a.sequence) {
            previewAnimPositions[a.id] = a.sequence.sample(elapsed - a.delayMs);
            continue;
        }
        const rawT = a.duration ? Math.min(1, Math.max(0, (elapsed - a.delayMs) / a.duration)) : Number(elapsed >= a.delayMs);
        const t = evalLocalEasing(rawT, a.easing || plan.easing);
        let left = a.from.left;
        let top = a.from.top;
        let width = a.from.width;
        let height = a.from.height;
        let opacity = 1;
        const eTrans = a.transType || plan.transType;
        if (a.entrance) {
            left = a.from.left + (a.to.left - a.from.left) * t;
            top = a.from.top + (a.to.top - a.from.top) * t;
            width = a.to.width; height = a.to.height;
            opacity = a.kind === 'out' && rawT >= 1 ? 0 : 1;
        } else if (a.kind === "in") {
            left = a.to.left; top = a.to.top; width = a.to.width; height = a.to.height;
            opacity = eTrans === "cut" ? (rawT > 0 ? 1 : 0) : Math.min(1, Math.max(0, t));
        } else if (a.kind === "out") {
            opacity = eTrans === "cut" ? (rawT >= 1 ? 0 : 1) : Math.min(1, Math.max(0, 1 - t));
        } else if (eTrans === "fade") {
            if (rawT < 0.5) {
                opacity = 1 - evalLocalEasing(rawT * 2, plan.easing);
            } else {
                left = a.to.left; top = a.to.top; width = a.to.width; height = a.to.height;
                opacity = evalLocalEasing((rawT - 0.5) * 2, plan.easing);
            }
        } else if (eTrans === "cut") {
            if (rawT >= 1) { left = a.to.left; top = a.to.top; width = a.to.width; height = a.to.height; }
        } else {
            const cx0 = a.from.left + a.from.width * 0.5;
            const cy0 = a.from.top + a.from.height * 0.5;
            const cx1 = a.to.left + a.to.width * 0.5;
            const cy1 = a.to.top + a.to.height * 0.5;
            const pt = evalLocalPathPoint(cx0, cy0, cx1, cy1, t, {
                pathType: a.pathType,
                pathCurve: plan.curve,
                waypoints: a.waypoints
            });
            width = a.from.width + (a.to.width - a.from.width) * t;
            height = a.from.height + (a.to.height - a.from.height) * t;
            left = pt.x - width * 0.5;
            top = pt.y - height * 0.5;
            if (eTrans === "move-fade") opacity = 1 - 0.65 * Math.sin(rawT * Math.PI);
        }
        previewAnimPositions[a.id] = { left, top, width, height, opacity };
    }
    if (hadPreview) {
        for (const item of items) if (previewAnimPositions[item.sceneItemId]) updatePreviewItem(item, previewAnimPositions[item.sceneItemId]);
    } else renderCanvas();
}

function updatePreviewItem(item, preview) {
    const box = $('ol-canvas')?.querySelector(`[data-id="${Number(item.sceneItemId)}"]`);
    if (!box) return;
    box.style.left = `${preview.left * canvasScale}px`;
    box.style.top = `${preview.top * canvasScale}px`;
    box.style.width = `${Math.max(4, preview.width * canvasScale)}px`;
    box.style.height = `${Math.max(4, preview.height * canvasScale)}px`;
    box.style.opacity = String(preview.opacity ?? 1);
    const [ax, ay] = positionalAxes(item.transform || {}, preview.alignment);
    box.style.transformOrigin = `${(preview.anchorX ?? ax) * 100}% ${(preview.anchorY ?? ay) * 100}%`;
    if (preview.rotation !== undefined) box.style.transform = `rotate(${preview.rotation}deg)`;
    if (preview.visible !== undefined) box.classList.toggle('is-hidden', !preview.visible);
    const boxes = computeScaledBorderBoxes(item, preview);
    const fitted = computeContentRect(item, preview);
    for (const [selector, rect] of [['.ol-border-outer-box', boxes.outer], ['.ol-border-content-box', boxes.content], ['.ol-fit-content-box', fitted]]) {
        const border = box.querySelector(selector);
        if (!border || !rect) continue;
        border.style.left = `${(rect.left - preview.left) * canvasScale}px`;
        border.style.top = `${(rect.top - preview.top) * canvasScale}px`;
        border.style.width = `${Math.max(4, rect.width * canvasScale)}px`;
        border.style.height = `${Math.max(4, rect.height * canvasScale)}px`;
    }
    if (item.sceneItemId === selectedItemId) canvasDistances.refresh();
}

function stopPreviewPlayback() {
    scenePlayback.pause();
}

function playOffAirPreview() {
    if (scenePlayback.playing) { stopPreviewPlayback(); return; }
    scenePlayback.seek(Number($('ol-motion-scrub')?.value) || 0);
    playbackPlan = buildPreviewAnimPlan();
    if (playbackPlan?.animItems.length) scenePlayback.play();
}

const scenePlayback = createMotionPlayback({
    duration: () => playbackPlan?.maxEnd || buildPreviewAnimPlan()?.maxEnd || 0,
    draw: applyScrubPercent,
    onPlaying: playing => { if (!playing) playbackPlan = null; if ($('ol-btn-play-preview')) $('ol-btn-play-preview').textContent = playing ? 'Pause' : 'Play'; }
});

function renderCanvas(snapGuides = []) {
    motionPathView = null;
    renderStageCanvas({
        canvas: $('ol-canvas'),
        items,
        selectedItemId,
        selectedAnchor,
        baseWidth,
        baseHeight,
        canvasScale,
        backdropDataUrl,
        showBackdrop: Boolean($('ol-show-backdrop')?.checked),
        showGuides: Boolean($('ol-show-guides')?.checked),
        showBorders: $('ol-show-borders')?.checked !== false,
        ignoreLocks: Boolean($('ol-ignore-locks')?.checked),
        sourceStatePreview,
        sourceStatesStudio,
        layoutEntrances,
        previewAnimPositions,
        previewLayoutId,
        previewFocus,
        getSelectedItem,
        renderMotionPathOverlay,
        canvasDistances,
        snapGuides
    });
}

function renderLayers() {
    renderLayersList({
        list: $('ol-layer-list'),
        countEl: $('ol-layer-count'),
        items,
        selectedItemId,
        previewFocus
    });
}

function updateGpuCropReadout(item) {
    const badge = $('ol-gpu-crop-aspect');
    if (!badge) return;
    if (!item) { badge.hidden = true; return; }
    const cl = Math.max(0, Math.round(Number($('ol-gpu-crop-left')?.value) || 0));
    const cr = Math.max(0, Math.round(Number($('ol-gpu-crop-right')?.value) || 0));
    const ct = Math.max(0, Math.round(Number($('ol-gpu-crop-top')?.value) || 0));
    const cb = Math.max(0, Math.round(Number($('ol-gpu-crop-bottom')?.value) || 0));
    const rot = selectedAspectRotation || 0;
    if (!cl && !cr && !ct && !cb && !rot && !selectedAspectFlipH && !selectedAspectFlipV) {
        badge.hidden = true;
        return;
    }
    const natW = Math.max(2, Number(item.nativeWidth) || Math.max(2, (Number(item.transform?.sourceWidth) || 1920) - (Number(item.borderPad) || 0) * 2));
    const natH = Math.max(2, Number(item.nativeHeight) || Math.max(2, (Number(item.transform?.sourceHeight) || 1080) - (Number(item.borderPad) || 0) * 2));
    const rawEffW = Math.max(2, natW - cl - cr);
    const rawEffH = Math.max(2, natH - ct - cb);
    const quarter = rot === 90 || rot === 270;
    const effW = quarter ? rawEffH : rawEffW;
    const effH = quarter ? rawEffW : rawEffH;
    const gcd = (a, b) => (b ? gcd(b, a % b) : a);
    const g = gcd(effW, effH);
    const rw = effW / g;
    const rh = effH / g;
    const ratioLabel = (rw <= 32 && rh <= 32) ? `${rw}:${rh}` : `${(effW / effH).toFixed(2)}:1`;
    const tags = [`${effW}×${effH}`, ratioLabel];
    if (rot) tags.push(`${rot}°`);
    if (selectedAspectFlipH) tags.push('H');
    if (selectedAspectFlipV) tags.push('V');
    badge.textContent = tags.join(' · ');
    badge.hidden = false;
}

function syncOrientationButtons() {
    $('ol-aspect-orient-row')?.querySelectorAll('[data-aspect-rot]').forEach(btn => {
        const active = Number(btn.dataset.aspectRot) === selectedAspectRotation;
        btn.classList.toggle('btn-primary', active);
        btn.classList.toggle('btn-secondary', !active);
    });
    const fh = $('ol-aspect-flip-h');
    if (fh) {
        fh.classList.toggle('btn-primary', selectedAspectFlipH);
        fh.classList.toggle('btn-secondary', !selectedAspectFlipH);
        fh.setAttribute('aria-pressed', String(selectedAspectFlipH));
    }
    const fv = $('ol-aspect-flip-v');
    if (fv) {
        fv.classList.toggle('btn-primary', selectedAspectFlipV);
        fv.classList.toggle('btn-secondary', !selectedAspectFlipV);
        fv.setAttribute('aria-pressed', String(selectedAspectFlipV));
    }
}

function renderInspector() {
    sourceStatesStudio?.updateContext();
    sourceSlotsStudio?.render();
    const item = getSelectedItem();
    $('ol-sel-title').textContent = item ? item.sourceName : 'No Source Selected';
    $('ol-sel-kind').textContent = item ? (item.inputKind || (item.isGroup ? 'Group' : 'Source')) : '—';
    $('ol-sel-position').textContent = item
        ? `${Math.round(item.rect.left)}, ${Math.round(item.rect.top)} · ${Math.round(item.rect.width)}×${Math.round(item.rect.height)} px`
        : 'Select a layer to edit';
    const transformControlIds = [
        'ol-x', 'ol-y', 'ol-w', 'ol-h', 'ol-rot', 'ol-bounds-type', 'ol-positional-alignment',
        'ol-align-left', 'ol-align-ch', 'ol-align-right', 'ol-align-top', 'ol-align-fit', 'ol-align-bottom', 'ol-align-cv',
        'ol-reset-crop'
    ];
    const aspectActionIds = [
        'ol-btn-apply-aspect', 'ol-btn-attach-aspect', 'ol-btn-apply-gpu-crop', 'ol-btn-clear-gpu-crop',
        'ol-btn-auto-crop', 'ol-btn-auto-crop-reset', 'ol-fp-save'
    ];
    if (!item) {
        for (const id of [...transformControlIds, ...aspectActionIds, 'ol-btn-apply-crop', 'ol-crop-left', 'ol-crop-right', 'ol-crop-top', 'ol-crop-bottom']) {
            if ($(id)) $(id).disabled = true;
        }
        if ($('ol-border-readout')) $('ol-border-readout').hidden = true;
        if ($('ol-browser-reflow-wrap')) $('ol-browser-reflow-wrap').hidden = true;
        if ($('ol-gpu-crop-aspect')) $('ol-gpu-crop-aspect').hidden = true;
        if ($('ol-locked-banner')) $('ol-locked-banner').hidden = true;
        const fpList = $('ol-fp-list');
        if (fpList) {
            fpList.querySelectorAll('[data-fp-apply]').forEach(btn => { btn.disabled = true; });
        }
        return;
    }

    const locked = isCanvasLocked(item);
    for (const id of transformControlIds) {
        if ($(id)) $(id).disabled = locked;
    }
    for (const id of aspectActionIds) {
        if ($(id)) $(id).disabled = false;
    }

    $('ol-x').value = Math.round(item.rect.left);
    $('ol-y').value = Math.round(item.rect.top);
    $('ol-w').value = Math.round(item.rect.width);
    $('ol-h').value = Math.round(item.rect.height);
    $('ol-rot').value = Math.round(item.transform?.rotation || 0);
    $('ol-positional-alignment').value = String(item.transform?.alignment ?? 5);
    if ($('ol-bounds-type')) {
        $('ol-bounds-type').value = item.transform?.boundsType || 'OBS_BOUNDS_NONE';
    }

    const browserWrap = $('ol-browser-reflow-wrap');
    if (browserWrap) {
        const isBrowser = isBrowserSource(item);
        browserWrap.hidden = !isBrowser;
        if (isBrowser) {
            const cb = $('ol-browser-reflow');
            if (cb) cb.checked = isBrowserReflowEnabled(item.sourceName);
            const sw = Math.round(Number(item.transform?.sourceWidth) || item.rect.width || 0);
            const sh = Math.round(Number(item.transform?.sourceHeight) || item.rect.height || 0);
            const bw = Math.round(item.rect.width);
            const bh = Math.round(item.rect.height);
            const cropX = (Number(item.transform?.cropLeft) || 0) + (Number(item.transform?.cropRight) || 0);
            const cropY = (Number(item.transform?.cropTop) || 0) + (Number(item.transform?.cropBottom) || 0);
            const effW = Math.max(1, sw - cropX);
            const effH = Math.max(1, sh - cropY);
            const pctX = Math.round((bw / effW) * 100);
            const pctY = Math.round((bh / effH) * 100);
            const scaleText = pctX === pctY ? `${pctX}%` : `${pctX}%×${pctY}%`;
            const hasBounds = (item.transform?.boundsType || 'OBS_BOUNDS_NONE') !== 'OBS_BOUNDS_NONE';
            const alreadyMatched = !hasBounds && Math.abs(effW - bw) <= 1 && Math.abs(effH - bh) <= 1;
            const readout = $('ol-browser-res-readout');
            if (readout) {
                readout.textContent = alreadyMatched
                    ? `Native ${sw}×${sh} (1:1)`
                    : `Native ${sw}×${sh} (${scaleText})`;
            }
            const bakeBtn = $('ol-btn-bake-browser-res');
            if (bakeBtn) {
                bakeBtn.disabled = locked || alreadyMatched;
                bakeBtn.title = alreadyMatched
                    ? 'Browser resolution already matches the current canvas box at 1:1 scale'
                    : `Set Browser Source resolution to ${bw + cropX}×${bh + cropY} and reset scale to 100%`;
            }
        }
    }

    const br = $('ol-border-readout');
    if (br) {
        if (item.hasBorderFilter && item.borderOuterRect) {
            const boxes = computeScaledBorderBoxes(item, item.rect);
            br.hidden = false;
            br.textContent = `StreamPulse Border — Outer: ${Math.round(boxes.outer.width)}×${Math.round(boxes.outer.height)} • Content: ${Math.round(boxes.content?.width || 0)}×${Math.round(boxes.content?.height || 0)}`;
        } else {
            br.hidden = true;
        }
    }

    const modeBadge = $('ol-aspect-mode-badge');
    if (modeBadge) {
        if (item.hasAspectFilter) {
            modeBadge.textContent = 'GPU Filter Active';
            modeBadge.className = 'ol-pill live';
        } else {
            modeBadge.textContent = 'Native OBS Crop';
            modeBadge.className = 'ol-pill warn';
        }
    }

    const cfg = item.aspect || studioState?.sources?.[item.sourceName] || {
        ratio: 'native', resizeMode: 'trim-edges', anchor: 'c', panX: 0, panY: 0, zoom: 1, durationMs: 400
    };
    selectedRatio = cfg.ratio || 'native';
    selectedAnchor = cfg.anchor || 'c';
    selectedAspectRotation = Number(cfg.rotation) || 0;
    selectedAspectFlipH = Boolean(cfg.flipH);
    selectedAspectFlipV = Boolean(cfg.flipV);
    syncOrientationButtons();

    $('ol-ratio-chips').querySelectorAll('[data-ratio]').forEach(btn => {
        btn.classList.toggle('btn-primary', btn.dataset.ratio === selectedRatio);
        btn.classList.toggle('btn-secondary', btn.dataset.ratio !== selectedRatio);
    });
    $('ol-custom-ratio-fields').hidden = selectedRatio !== 'custom';
    $('ol-custom-ratio-help').hidden = selectedRatio !== 'custom';
    for (const [id, value] of [['ol-custom-w', cfg.customW ?? 16], ['ol-custom-h', cfg.customH ?? 9]]) {
        if (document.activeElement !== $(id)) $(id).value = String(value);
    }
    let hasNativePlacementCrop = false;
    for (const side of ['left', 'right', 'top', 'bottom']) {
        const gpuInput = $(`ol-gpu-crop-${side}`);
        const key = `crop${side[0].toUpperCase()}${side.slice(1)}`;
        if (gpuInput && document.activeElement !== gpuInput) gpuInput.value = String(cfg[key] || 0);
        const input = $(`ol-crop-${side}`);
        const nativeVal = Number(item.transform?.[key]) || 0;
        if (nativeVal > 0) hasNativePlacementCrop = true;
        if (input && document.activeElement !== input) input.value = String(nativeVal);
        if (input) input.disabled = isCanvasLocked(item);
    }
    if ($('ol-placement-crop-details') && hasNativePlacementCrop) {
        $('ol-placement-crop-details').open = true;
    }
    updateGpuCropReadout(item);
    const fpList = $('ol-fp-list');
    const fpCount = $('ol-fp-count');
    if (fpList) {
        const allPresets = studioState?.framingPresets || [];
        if (fpCount) fpCount.textContent = String(allPresets.length);
        const xSvg = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg>';
        fpList.innerHTML = allPresets.length
            ? allPresets.map(p => {
                const isActive = p.ratio === cfg.ratio
                    && (p.ratio !== 'custom' || (
                        Math.abs((Number(p.customW) || 16) - (Number(cfg.customW) || 16)) < 0.01
                        && Math.abs((Number(p.customH) || 9) - (Number(cfg.customH) || 9)) < 0.01
                    ))
                    && (p.cropLeft || 0) === (cfg.cropLeft || 0)
                    && (p.cropRight || 0) === (cfg.cropRight || 0)
                    && (p.cropTop || 0) === (cfg.cropTop || 0)
                    && (p.cropBottom || 0) === (cfg.cropBottom || 0)
                    && (p.rotation || 0) === (cfg.rotation || 0)
                    && Boolean(p.flipH) === Boolean(cfg.flipH)
                    && Boolean(p.flipV) === Boolean(cfg.flipV)
                    && Math.abs((p.zoom || 1) - (cfg.zoom || 1)) < 0.01
                    && Math.abs((p.panX || 0) - (cfg.panX || 0)) < 0.5
                    && Math.abs((p.panY || 0) - (cfg.panY || 0)) < 0.5;
                const orientTag = [p.rotation ? `${p.rotation}°` : '', p.flipH ? 'Flip H' : '', p.flipV ? 'Flip V' : ''].filter(Boolean).join(' ');
                const title = `${p.name} — ${p.ratio} · Crop L:${p.cropLeft || 0} R:${p.cropRight || 0} T:${p.cropTop || 0} B:${p.cropBottom || 0}${orientTag ? ` · ${orientTag}` : ''} (applies to ${item.sourceName})`;
                return `<span class="ol-fp-chip${isActive ? ' is-active' : ''}">
                    <button type="button" class="ol-fp-apply" data-fp-apply="${esc(p.id)}" title="${esc(title)}">${esc(p.name)}</button>
                    <button type="button" class="ol-fp-del" data-fp-del="${esc(p.id)}" title="Delete preset ${esc(p.name)}" aria-label="Delete preset ${esc(p.name)}">${xSvg}</button>
                </span>`;
            }).join('')
            : '<div class="ol-state-help" style="margin:0;">Global presets (crop, TATE rotation, flip) reusable on any source in any scene.</div>';
    }
    $('ol-btn-apply-crop').disabled = isCanvasLocked(item);
    $('ol-resize-mode').value = cfg.resizeMode || 'trim-edges';
    $('ol-anchor-grid').querySelectorAll('[data-anchor]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.anchor === selectedAnchor);
    });
    $('ol-pan-x').value = String(cfg.panX ?? 0);
    $('ol-pan-x-val').textContent = String(cfg.panX ?? 0);
    $('ol-pan-y').value = String(cfg.panY ?? 0);
    $('ol-pan-y-val').textContent = String(cfg.panY ?? 0);
    $('ol-zoom').value = String(cfg.zoom ?? 1);
    $('ol-zoom-val').textContent = String(Math.round((cfg.zoom ?? 1) * 100));
    $('ol-duration').value = String(cfg.durationMs ?? 400);
    // Populate Swap With dropdown & clipboard status
    const swapSel = $('ol-swap-target');
    if (swapSel) {
        const prev = swapSel.value;
        const others = items.filter(i => i.sceneItemId !== item.sceneItemId && !isCanvasLocked(i));
        swapSel.innerHTML = '<option value="">Swap with source…</option>' +
            others.map(o => `<option value="${o.sceneItemId}">${esc(o.sourceName)}</option>`).join("");
        if (others.some(o => String(o.sceneItemId) === prev)) swapSel.value = prev;
    }
    const hasClip = Boolean(transformClipboard);
    const clipBadge = $('ol-clip-badge');
    if (clipBadge) {
        clipBadge.textContent = hasClip ? `${transformClipboard.sourceName} (${Math.round(transformClipboard.rect.width)}×${Math.round(transformClipboard.rect.height)})` : "Empty";
        clipBadge.classList.toggle("beta", hasClip);
    }
    [$('ol-btn-paste-tx'), $('ol-btn-paste-pos'), $('ol-btn-paste-size')].forEach(b => {
        if (b) b.disabled = !hasClip || isCanvasLocked(item);
    });
    // Locked layer banner & Attach GPU Filter state
    if ($("ol-locked-banner")) $("ol-locked-banner").hidden = !isCanvasLocked(item);
    const attachBtn = $("ol-btn-attach-aspect");
    if (attachBtn) {
        attachBtn.textContent = item.hasAspectFilter ? "GPU Filter Attached" : "Attach GPU Filter";
        attachBtn.disabled = Boolean(item.hasAspectFilter);
    }

    // Sync per-layer OBS Native Show/Hide Transition controls & explicit layout target
    const sceneLayouts = (studioState?.layouts || []).filter(l => l.sceneName === currentScene);
    const trLayoutSel = $("ol-tr-target-layout");
    if (trLayoutSel) {
        const preferred = previewLayoutId || activeLayoutId || trLayoutSel.value || sceneLayouts[0]?.id || "";
        trLayoutSel.innerHTML = '<option value="">Pick a saved layout…</option>' +
            sceneLayouts.map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join("");
        if (sceneLayouts.some(l => l.id === preferred)) trLayoutSel.value = preferred;
    }
    const chosenLayout = sceneLayouts.find(l => l.id === (trLayoutSel?.value || previewLayoutId || activeLayoutId));
    const layoutItr = chosenLayout ? (chosenLayout.items || []).find(i => matchesLayoutItem(i, item, currentScene))?.itemTransition : null;
    const itr = (layoutItr && layoutItr.scope === "layout")
        ? layoutItr
        : (item.itemTransition || studioState?.itemTransitions?.[`${currentScene}::${item.sourceName}`] || {
            scope: "shared", showKind: "none", showDurationMs: 300, showDir: "right",
            hideKind: "none", hideDurationMs: 300, hideDir: "left"
        });
    const isDirectional = k => k === "slide_transition" || k === "swipe_transition";
    if ($("ol-tr-scope")) $("ol-tr-scope").value = itr.scope === "layout" ? "layout" : "shared";
    if ($("ol-show-tr-kind")) $("ol-show-tr-kind").value = itr.showKind || "none";
    if ($("ol-show-tr-dur")) $("ol-show-tr-dur").value = String(itr.showDurationMs ?? 300);
    if ($("ol-show-tr-dir")) $("ol-show-tr-dir").value = itr.showDir || "right";
    $('ol-show-tr-easing').value = itr.showEasing || 'ease-out';
    if ($("ol-show-tr-dir-wrap")) $("ol-show-tr-dir-wrap").hidden = !isDirectional(itr.showKind);
    if ($("ol-hide-tr-kind")) $("ol-hide-tr-kind").value = itr.hideKind || "none";
    if ($("ol-hide-tr-dur")) $("ol-hide-tr-dur").value = String(itr.hideDurationMs ?? 300);
    if ($("ol-hide-tr-dir")) $("ol-hide-tr-dir").value = itr.hideDir || "left";
    $('ol-hide-tr-easing').value = itr.hideEasing || 'ease-in';
    if ($("ol-hide-tr-dir-wrap")) $("ol-hide-tr-dir-wrap").hidden = !isDirectional(itr.hideKind);
    updateShowHideScopeUI();
    layoutEntrances.refreshControls();
    updateMotionModeUI();
}

function renderLayoutsList() {
    updateMotionModeUI();
    const list = $('ol-layout-list');
    const layouts = (studioState?.layouts || []).filter(l => !currentScene || l.sceneName === currentScene);
    const cnt = $('ol-layouts-count');
    if (cnt) cnt.textContent = String(layouts.length);
    if (!list) return;
    const moreSvg = '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';
    list.innerHTML = layouts.map(l => {
        const isPrev = previewLayoutId === l.id;
        const isActive = activeLayoutId === l.id;
        const hasPerLayoutSH = (l.items || []).some(it => it.itemTransition && it.itemTransition.scope === "layout");
        const hasBrowserRes = (l.items || []).some(it => Boolean(it.browserSize));
        const recallsSlots = l.recallSlots !== false;
        const slotCount = recallsSlots && Array.isArray(l.slotSelections) ? l.slotSelections.length : 0;
        const variantCount = Array.isArray(l.overlayVariants) ? l.overlayVariants.length : 0;
        const meta = `${l.transitionType || "move"} · ${l.pathType || "direct"} · ${l.durationMs ?? 450}ms`;
        return `
        <div class="ol-layout-item${isPrev ? " is-previewing" : ""}${isActive ? " is-active-layout" : ""}">
            <div class="ol-layout-head">
                <strong class="ol-layout-name" title="${esc(l.name)}">${esc(l.name)}</strong>
                <span class="ol-layout-badges">
                    ${isActive ? '<span class="ol-pill live">Active</span>' : ""}
                    ${slotCount ? `<span class="ol-pill beta" title="Also recalls ${slotCount} source slot selection${slotCount === 1 ? "" : "s"}">${slotCount} slot${slotCount === 1 ? "" : "s"}</span>` : ""}
                    ${variantCount ? `<span class="ol-pill beta" title="Also switches ${variantCount} custom overlay layout variant${variantCount === 1 ? "" : "s"}">${variantCount} variant${variantCount === 1 ? "" : "s"}</span>` : ""}
                    ${hasBrowserRes ? '<span class="ol-pill" title="Updates Browser Source resolution when applied">Res</span>' : ""}
                    ${hasPerLayoutSH ? '<span class="ol-pill warn" title="Has independent Show/Hide transitions">S/H</span>' : ""}
                </span>
            </div>
            <div class="ol-layout-meta">${esc(meta)}</div>
            <div class="ol-layout-actions">
                <button type="button" class="btn btn-primary btn-sm" data-apply-layout="${esc(l.id)}">Apply</button>
                <button type="button" class="btn btn-secondary btn-sm" data-preview-layout="${esc(l.id)}">${isPrev ? "Hide Path" : "Path"}</button>
                <button type="button" class="btn btn-secondary btn-sm" data-update-layout="${esc(l.id)}" title="Overwrite with current scene state">Update</button>
                <details class="ol-layout-more">
                    <summary class="ol-icon-btn" title="More layout actions" aria-label="More actions for ${esc(l.name)}">${moreSvg}</summary>
                    <div class="ol-layout-more-menu">
                        <button type="button" data-layout-variants="${esc(l.id)}">Overlay Variants${variantCount ? ` (${variantCount})` : ''}</button>
                        <button type="button" data-toggle-layout-slots="${esc(l.id)}">${slotCount ? 'Leave Slots Unchanged' : 'Recall Source Slots'}</button>
                        <button type="button" data-clone-layout="${esc(l.id)}">Duplicate</button>
                        <button type="button" data-copy-layout="${esc(l.id)}">Copy Companion URL</button>
                        <button type="button" class="is-danger" data-del-layout="${esc(l.id)}">Delete Layout</button>
                    </div>
                </details>
            </div>
        </div>`;
    }).join("") || '<div style="font-size:12px;color:var(--text-muted);">No saved layouts for this scene yet.</div>';
}

function computeSnap(rect, item) {
    return computeSnapRect({
        rect,
        item,
        enabled: Boolean($('ol-snap-edges')?.checked),
        items,
        baseWidth,
        baseHeight,
        isVisible: other => previewFocus.visible(other)
    });
}

function computeResizeSnap(rect, mode, item, proportional = false) {
    return computeResizeSnapRect({
        rect,
        mode,
        item,
        proportional,
        enabled: Boolean($('ol-snap-edges')?.checked),
        items,
        baseWidth,
        baseHeight,
        isVisible: other => previewFocus.visible(other)
    });
}

function cloneItemsSnapshot() {
    return items.map(it => ({
        sceneItemId: it.sceneItemId,
        sourceName: it.sourceName,
        visible: it.visible,
        locked: it.locked,
        rect: { ...it.rect },
        transform: { ...it.transform }
    }));
}

function updateHistoryUI() {
    const undoBtn = $('ol-btn-undo');
    const redoBtn = $('ol-btn-redo');
    const revBtn = $('ol-btn-revert');
    if (undoBtn) undoBtn.disabled = historyIndex <= 0;
    if (redoBtn) redoBtn.disabled = historyIndex < 0 || historyIndex >= historyStack.length - 1;
    if (revBtn) revBtn.disabled = historyIndex <= 0;

    const cnt = $('ol-history-count');
    if (cnt) cnt.textContent = String(Math.max(0, historyStack.length - 1));
    const list = $('ol-history-list');
    if (!list) return;
    if (!historyStack.length) {
        list.innerHTML = '<div style="font-size:11px;color:var(--text-muted);">No edits yet.</div>';
        return;
    }
    list.innerHTML = [...historyStack].map((entry, idx) => ({ entry, idx })).reverse().map(({ entry, idx }) => {
        const cls = idx === historyIndex ? ' is-current' : idx > historyIndex ? ' is-future' : '';
        return `<button type="button" class="ol-history-btn${cls}" data-history-idx="${idx}">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(entry.label)}</span>
            <span style="color:var(--text-muted);flex:none;">${esc(entry.time)}</span>
        </button>`;
    }).join('');
}

function recordHistory(label) {
    const now = new Date();
    const time = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    if (historyIndex < historyStack.length - 1) {
        historyStack = historyStack.slice(0, historyIndex + 1);
    }
    historyStack.push({ label, time, snapshot: cloneItemsSnapshot() });
    if (historyStack.length > MAX_HISTORY) {
        historyStack.shift();
    }
    historyIndex = historyStack.length - 1;
    updateHistoryUI();
}

async function restoreHistoryIndex(targetIdx) {
    if (applyingPending) { showNotice('Wait for the reviewed changes to finish applying before restoring history.'); return; }
    if (sourceStatesStudio?.editing && !await sourceStatesStudio.closeEditor()) return;
    if (targetIdx < 0 || targetIdx >= historyStack.length || targetIdx === historyIndex) return;
    const entry = historyStack[targetIdx];
    if (!entry) return;
    historyIndex = targetIdx;
    const changed = [];
    for (const snap of entry.snapshot) {
        const cur = items.find(i => i.sceneItemId === snap.sceneItemId);
        if (!cur) continue;
        const diff = JSON.stringify(cur.rect) !== JSON.stringify(snap.rect)
            || cur.visible !== snap.visible
            || cur.locked !== snap.locked
            || cur.transform?.alignment !== snap.transform?.alignment
            || cur.transform?.boundsType !== snap.transform?.boundsType
            || cur.transform?.cropLeft !== snap.transform?.cropLeft
            || cur.transform?.cropRight !== snap.transform?.cropRight
            || cur.transform?.cropTop !== snap.transform?.cropTop
            || cur.transform?.cropBottom !== snap.transform?.cropBottom;
        cur.visible = snap.visible;
        cur.locked = snap.locked;
        cur.rect = { ...snap.rect };
        cur.transform = { ...cur.transform, ...snap.transform };
        if (diff) changed.push(cur);
    }
    renderLayers();
    renderInspector();
    renderCanvas();
    updateHistoryUI();
    const results = await Promise.all(changed.map(item => pushTransformNow(item, {}, { refreshBackdrop: true, includeItemState: true })));
    if (results.some(result => result?.error)) {
        showNotice(`Restored "${entry.label}" in the stage, but OBS writes failed. Unapplied changes remain staged for retry.`);
    } else {
        const staged = results.some(result => result?.staged || result?.cancelled);
        showNotice(`Restored: ${entry.label}${staged ? ' (staged — Apply to OBS when ready)' : ''}`);
    }
}

async function loadScene(sceneName, { preserveHistory = false, historyLabel = '' } = {}) {
    if (applyingPending) {
        $('ol-scene-select').value = currentScene;
        showNotice('Wait for the reviewed changes to finish applying before switching or reloading the scene.');
        return;
    }
    if (sourceStatesStudio?.editing && !await sourceStatesStudio.closeEditor()) {
        $('ol-scene-select').value = currentScene;
        return;
    }
    if (!sceneName) return;
    layoutEntrances.stopPreview();
    sceneRequest?.abort();
    const request = sceneRequest = new AbortController();
    stopPreviewPlayback();
    sourceStatesStudio?.stopPreview();
    const sceneChanged = sceneName !== currentScene;
    currentScene = sceneName;
    sourceStatesStudio?.updateContext();
    const workspace = document.querySelector('.ol-workspace');
    workspace.inert = true;
    workspace.setAttribute('aria-busy', 'true');
    if (sceneChanged) {
        previewLayoutId = null;
        motionFromLayoutId = '';
        itemMotionDrafts = {};
        markMotionDirty(false);
        activeLayoutId = null;
        customControlPoint = null;
        backdropDataUrl = '';
        snapshotSequence++;
    }
    try {
        const data = await api(`/api/obs-layout/scene?name=${encodeURIComponent(sceneName)}`, { signal: request.signal });
        if (sceneRequest !== request) return false;
        loadedScene = sceneName;
        try { localStorage.setItem(SCENE_STORAGE_KEY, sceneName); } catch { /* ignore */ }
        baseWidth = data.baseWidth || 1920;
        baseHeight = data.baseHeight || 1080;
        items = (data.items || []).map(it => ({ ...it, _origRect: { ...it.rect }, _origTransform: { ...it.transform }, _borderBaseRect: { ...it.rect }, _origVisible: it.visible, _origLocked: it.locked }));
        pendingItemIds.clear();
        pendingErrors.clear();
        updatePendingBar();
        if (!items.some(i => i.sceneItemId === selectedItemId)) {
            selectedItemId = items.length ? items[items.length - 1].sceneItemId : null;
        }
        if (!preserveHistory || sceneChanged || !historyStack.length) {
            historyStack = [];
            historyIndex = -1;
            recordHistory('Initial scene state');
        } else if (historyLabel) {
            recordHistory(historyLabel);
        }
        renderLayers();
        renderLayoutsList();
        renderInspector();
        layoutCanvas();
        if ($('ol-show-backdrop')?.checked) refreshSnapshot();
        return true;
    } catch (error) {
        if (sceneRequest === request) {
            currentScene = loadedScene;
            $('ol-scene-select').value = currentScene;
            sourceStatesStudio?.updateContext();
            showNotice(`Could not load scene: ${error.message}`);
        }
        return false;
    } finally {
        if (sceneRequest === request) {
            sceneRequest = null;
            workspace.inert = false;
            workspace.removeAttribute('aria-busy');
        }
    }
}

async function refreshSnapshot() {
    if (!currentScene) return;
    const sceneName = currentScene;
    const revision = ++snapshotSequence;
    try {
        const res = await api(`/api/obs-layout/screenshot?scene=${encodeURIComponent(sceneName)}`);
        if (currentScene !== sceneName || revision !== snapshotSequence) return;
        backdropDataUrl = res.imageData || '';
        renderCanvas();
    } catch { /* ignore */ }
}

async function applyAspectNow(ratioOverride = null, { replaceCrop = false } = {}) {
    const sel = getSelectedItem();
    if (!sel) return false;
    if (pendingItemIds.size) {
        showNotice('Apply or discard staged scene edits before changing an aspect ratio.');
        renderInspector();
        return false;
    }
    const targetSourceName = sel.sourceName;
    const hasNativeCrop = items.some(item => item.sourceName === targetSourceName
        && ['cropLeft', 'cropRight', 'cropTop', 'cropBottom'].some(key => Number(item.transform?.[key]) > 0));
    if (hasNativeCrop && !replaceCrop) {
        if (!await window.StreamPulse.confirm('Replace Native Crop', `"${targetSourceName}" has existing native OBS cropping. Applying an aspect preset may replace that crop, including its framing. Continue and explicitly allow replacing the native crop? Shared source-level Aspect filters are not independent source states.`, { danger: true, confirmText: 'Replace Crop' })) {
            renderInspector();
            return false;
        }
        replaceCrop = true;
    }
    if (ratioOverride) {
        selectedRatio = ratioOverride;
        $('ol-ratio-chips').querySelectorAll('[data-ratio]').forEach(b => {
            b.classList.toggle('btn-primary', b.dataset.ratio === selectedRatio);
            b.classList.toggle('btn-secondary', b.dataset.ratio !== selectedRatio);
        });
    }
    const customW = $('ol-custom-w').valueAsNumber;
    const customH = $('ol-custom-h').valueAsNumber;
    if (selectedRatio === 'custom' && (!Number.isFinite(customW) || !Number.isFinite(customH)
        || customW < 1 || customW > 8192 || customH < 1 || customH > 8192 || customW / customH < 0.1)) {
        showNotice('Custom width and height must be 1–8192, with width / height at least 0.1.');
        renderInspector();
        return false;
    }
    try {
        const res = await api('/api/obs-layout/aspect', {
            method: 'POST',
            body: JSON.stringify({
                sourceName: targetSourceName,
                ...(replaceCrop ? { replaceCrop: true } : {}),
                ratio: selectedRatio,
                ...(selectedRatio === 'custom' ? { customW, customH } : {}),
                cropLeft: Math.max(0, Math.round(Number($('ol-gpu-crop-left')?.value) || 0)),
                cropRight: Math.max(0, Math.round(Number($('ol-gpu-crop-right')?.value) || 0)),
                cropTop: Math.max(0, Math.round(Number($('ol-gpu-crop-top')?.value) || 0)),
                cropBottom: Math.max(0, Math.round(Number($('ol-gpu-crop-bottom')?.value) || 0)),
                rotation: selectedAspectRotation,
                flipH: selectedAspectFlipH,
                flipV: selectedAspectFlipV,
                resizeMode: $('ol-resize-mode').value,
                anchor: selectedAnchor,
                panX: Number($('ol-pan-x').value) || 0,
                panY: Number($('ol-pan-y').value) || 0,
                zoom: Number($('ol-zoom').value) || 1,
                durationMs: Number($('ol-duration').value) || 0,
                transitionType: $('ol-trans-type')?.value || 'move',
                pathType: $('ol-path-type')?.value || 'direct',
                easing: $('ol-easing')?.value || 'ease-in-out'
            })
        });
        studioState = { ...studioState, ...res.state };
        const note = res.mode === 'gpu-filter'
            ? `Morphed ${targetSourceName} to ${selectedRatio} (GPU Filter)`
            : res.hasBorderFilter
                ? `Cropped ${targetSourceName} to ${selectedRatio} (Native OBS Crop — load streampulse-aspect.lua in OBS Scripts so StreamPulse Border wraps the new shape)`
                : `Cropped ${targetSourceName} to ${selectedRatio} (Native OBS Crop)`;
        showNotice(note);
        await loadScene(currentScene, { preserveHistory: true, historyLabel: `Aspect ${selectedRatio} (${targetSourceName})` });
        return true;
    } catch (err) {
        if (err.status === 409 && !replaceCrop && await window.StreamPulse.confirm('Replace Native Crop', `OBS reports existing native cropping for "${targetSourceName}". Replace that crop and its framing with this aspect preset?`, { danger: true, confirmText: 'Replace Crop' })) {
            return applyAspectNow(ratioOverride, { replaceCrop: true });
        }
        showNotice(err.message);
        renderInspector();
        return false;
    }
}

async function loadAll() {
    try {
        studioState = await api('/api/obs-layout');
        sourceStatesStudio?.setActive(studioState.enabled === true && !document.querySelector('[data-ol-pane="stage"]').hidden);
        sourceStatesStudio?.setStates(studioState.sourceStates || []);
        sourceSlotsManager?.render();
        if (studioState.enabled && studioState.obsConnected) void sourceSlotsManager?.refreshCatalog();
        $('ol-disabled-banner').hidden = studioState.enabled === true;
        $('ol-disconnected-banner').hidden = !studioState.enabled || studioState.obsConnected === true;
        if ($('ol-lua-path') && studioState.luaScriptPath) {
            $('ol-lua-path').textContent = studioState.luaScriptPath;
        }
        const badge = $('ol-obs-ws-badge');
        if (badge) {
            badge.textContent = studioState.obsConnected ? 'OBS Connected' : 'OBS Disconnected';
            badge.classList.toggle('live', studioState.obsConnected === true);
        }
        if (!studioState.enabled || !studioState.obsConnected) {
            renderLayoutsList();
            return;
        }
        const sc = await api('/api/obs-layout/scenes');
        baseWidth = sc.baseWidth || 1920;
        baseHeight = sc.baseHeight || 1080;
        const sel = $('ol-scene-select');
        const slotSceneNames = new Set((studioState?.sourceSlots || []).map(s => s.slotScene));
        const isHelper = name => name.startsWith('Slot: ') || name.startsWith('Frame: ') || slotSceneNames.has(name);
        const regularScenes = (sc.scenes || []).filter(n => !isHelper(n));
        const helperScenes = (sc.scenes || []).filter(n => isHelper(n));
        sel.innerHTML = regularScenes.map(name => `<option value="${esc(name)}">${esc(name)}</option>`).join('')
            + (helperScenes.length
                ? `<optgroup label="StreamPulse Helper Scenes">${helperScenes.map(name => `<option value="${esc(name)}">${esc(name)}</option>`).join('')}</optgroup>`
                : '');
        const remembered = (() => { try { return localStorage.getItem(SCENE_STORAGE_KEY); } catch { return ''; } })();
        const initial = (remembered && sc.scenes.includes(remembered)) ? remembered : (sc.currentProgramScene || regularScenes[0] || sc.scenes[0] || '');
        if (initial) {
            sel.value = initial;
            await loadScene(initial);
        }
    } catch (err) {
        showNotice(err.message);
    }
}

async function switchLeftTab(tab) {
    const valid = ['layers', 'states', 'layouts', 'history'].includes(tab) ? tab : 'layers';
    if (valid !== 'states' && sourceStatesStudio?.editing && !await sourceStatesStudio.closeEditor()) return;
    layoutEntrances.stopPreview();
    if (valid !== 'states') sourceStatesStudio?.stopPreview();
    try { localStorage.setItem(LEFT_TAB_STORAGE_KEY, valid); } catch { /* ignore */ }
    document.querySelectorAll('[data-left-tab]').forEach(b => {
        const on = b.dataset.leftTab === valid;
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.querySelectorAll('[data-left-pane]').forEach(p => {
        p.hidden = p.dataset.leftPane !== valid;
    });
}

function switchTopTab(tab) {
    const valid = ['stage', 'slots', 'setup'].includes(tab) ? tab : 'stage';
    layoutEntrances.stopPreview();
    try { localStorage.setItem(TAB_STORAGE_KEY, valid); } catch { /* ignore */ }
    document.querySelectorAll('[data-ol-tab]').forEach(btn => {
        const on = btn.dataset.olTab === valid;
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.querySelectorAll('[data-ol-pane]').forEach(pane => {
        pane.hidden = pane.dataset.olPane !== valid;
    });
    if ($('ol-tab-notice')) $('ol-tab-notice').hidden = valid === 'stage' || !$('ol-tab-notice-text')?.textContent;
    if (valid === 'stage') layoutCanvas();
    else stopPreviewPlayback();
    if (valid === 'slots') void sourceSlotsManager?.refreshCatalog();
    sourceSlotsManager?.setActive?.(valid === 'slots');
    sourceStatesStudio?.setActive(valid === 'stage' && studioState?.enabled === true);
}

function switchInspectorTab(tab) {
    // Layout timing moved from the retired Scene tab into Motion.
    const wanted = tab === 'scene' ? 'motion' : tab;
    const valid = ['transform', 'aspect', 'motion'].includes(wanted) ? wanted : 'transform';
    layoutEntrances.stopPreview();
    try { localStorage.setItem(INSP_STORAGE_KEY, valid); } catch { /* ignore */ }
    document.querySelectorAll('[data-insp-tab]').forEach(btn => {
        const on = btn.dataset.inspTab === valid;
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.querySelectorAll('[data-insp-pane]').forEach(pane => {
        pane.hidden = pane.dataset.inspPane !== valid;
    });
}

function renderLiveSyncState() {
    const live = Boolean($('ol-live-sync')?.checked);
    $('ol-sync-mode-label').textContent = live ? 'Live Sync' : 'Staged';
    $('ol-sync-mode-help').textContent = live ? 'Edits update OBS' : 'Apply when ready';
    $('ol-confirm-control').hidden = live;
    $('ol-confirm-apply').disabled = live;
    if (!live && liveSyncTimer !== null) { clearTimeout(liveSyncTimer); liveSyncTimer = null; }
}

function bindEvents() {
    motionCards = createMotionCards({ $ });
    document.querySelectorAll('[data-mobile-panel-toggle]').forEach(button => {
        button.addEventListener('click', () => {
            const panel = button.closest('.ol-panel');
            const collapsed = panel.classList.toggle('is-mobile-collapsed');
            button.setAttribute('aria-expanded', String(!collapsed));
            button.querySelector('span').textContent = collapsed ? 'Expand' : 'Collapse';
        });
    });
    document.querySelector('.ol-source-inspector')?.addEventListener('focusin', event => {
        if (event.target.matches('input, select')) layoutEntrances.stopPreview();
        if (sourceStatePreview && !sourceStatesStudio?.editing && event.target.matches('input, select')) switchLeftTab('layers');
    });
    document.querySelectorAll('[data-ol-tab]').forEach(btn => {
        btn.addEventListener('click', () => switchTopTab(btn.dataset.olTab));
    });
    document.querySelectorAll('[data-insp-tab]').forEach(btn => {
        btn.addEventListener('click', () => switchInspectorTab(btn.dataset.inspTab));
    });
    document.querySelectorAll('[data-left-tab]').forEach(btn => {
        btn.addEventListener('click', () => switchLeftTab(btn.dataset.leftTab));
    });
    $('ol-btn-open-layouts-tab')?.addEventListener('click', () => switchLeftTab('layouts'));
    $('ol-state-browse')?.addEventListener('click', () => {
        switchLeftTab('states');
        sourceStatesStudio?.showSelected();
    });
    bindLayerReordering($('ol-layer-list'), {
        getItems: () => items,
        getScene: () => currentScene,
        notice: showNotice,
        reorder: async payload => {
            await api('/api/obs-layout/transform', { method: 'POST', body: JSON.stringify(payload) });
            if (currentScene !== payload.sceneName) return;
            const item = items.find(candidate => candidate.sceneItemId === payload.sceneItemId);
            if (!item) return;
            sourceStatesStudio?.stopPreview();
            const previousIndex = item.sceneItemIndex ?? items.indexOf(item);
            for (const candidate of items) {
                const index = candidate.sceneItemIndex ?? items.indexOf(candidate);
                if (candidate === item) candidate.sceneItemIndex = payload.sceneItemIndex;
                else if (index > previousIndex && index <= payload.sceneItemIndex) candidate.sceneItemIndex = index - 1;
                else if (index < previousIndex && index >= payload.sceneItemIndex) candidate.sceneItemIndex = index + 1;
            }
            items.sort((a, b) => a.sceneItemIndex - b.sceneItemIndex);
            recordHistory(`Reorder ${item.sourceName}`);
            renderLayers();
            renderCanvas();
            scheduleBackdropRefresh(140);
        }
    });

    // Quick Unlock button in Inspector
    $('ol-btn-quick-unlock')?.addEventListener('click', async () => {
        const sel = getSelectedItem();
        if (!sel || !sel.locked) return;
        sel.locked = false;
        await api('/api/obs-layout/transform', {
            method: 'POST',
            body: JSON.stringify({ sceneName: currentScene, sceneItemId: sel.sceneItemId, locked: false })
        }).catch(() => {});
        recordHistory(`Unlock ${sel.sourceName}`);
        renderLayers();
        renderInspector();
        renderCanvas();
    });

    // Per-layer OBS Native Show / Hide Transitions with crystal-clear Scope & Layout ownership
    const syncDirVisibility = () => {
        layoutEntrances.refreshControls();
    };
    $('ol-show-tr-kind')?.addEventListener('change', syncDirVisibility);
    $('ol-hide-tr-kind')?.addEventListener('change', syncDirVisibility);
    $('ol-tr-scope')?.addEventListener('change', () => updateShowHideScopeUI());
    $('ol-tr-target-layout')?.addEventListener('change', () => {
        const sel = getSelectedItem();
        const layoutId = $('ol-tr-target-layout')?.value;
        const layout = (studioState?.layouts || []).find(l => l.id === layoutId);
        const savedTr = sel && layout ? (layout.items || []).find(i => matchesLayoutItem(i, sel, currentScene))?.itemTransition : null;
        if (savedTr) {
            if ($('ol-show-tr-kind')) $('ol-show-tr-kind').value = savedTr.showKind || 'none';
            if ($('ol-show-tr-dur')) $('ol-show-tr-dur').value = String(savedTr.showDurationMs ?? 300);
            if ($('ol-show-tr-dir')) $('ol-show-tr-dir').value = savedTr.showDir || 'right';
            $('ol-show-tr-easing').value = savedTr.showEasing || 'ease-out';
            if ($('ol-hide-tr-kind')) $('ol-hide-tr-kind').value = savedTr.hideKind || 'none';
            if ($('ol-hide-tr-dur')) $('ol-hide-tr-dur').value = String(savedTr.hideDurationMs ?? 300);
            if ($('ol-hide-tr-dir')) $('ol-hide-tr-dir').value = savedTr.hideDir || 'left';
            $('ol-hide-tr-easing').value = savedTr.hideEasing || 'ease-in';
            syncDirVisibility();
        }
        updateShowHideScopeUI();
    });

    $('ol-btn-apply-showhide')?.addEventListener('click', async () => {
        const sel = getSelectedItem();
        if (!sel || !currentScene) return;
        const scope = $('ol-tr-scope')?.value === 'layout' ? 'layout' : 'shared';
        const payload = {
            sceneName: currentScene,
            sourceName: sel.sourceName,
            scope,
            showKind: $('ol-show-tr-kind')?.value || 'none',
            showDurationMs: Number($('ol-show-tr-dur')?.value) || 0,
            showDir: $('ol-show-tr-dir')?.value || 'right',
            hideKind: $('ol-hide-tr-kind')?.value || 'none',
            hideDurationMs: Number($('ol-hide-tr-dur')?.value) || 0,
            hideDir: $('ol-hide-tr-dir')?.value || 'left'
        };
        try {
            const res = await api('/api/obs-layout/item-transition', {
                method: 'POST',
                body: JSON.stringify(payload)
            });
            studioState = { ...studioState, ...res.state };
            sel.itemTransition = res.transition;

            showNotice(`Saved shared Scene Show/Hide transition for ${sel.sourceName} in "${currentScene}".`);
        } catch (err) {
            showNotice(err.message);
        }
    });

    $('ol-btn-test-showhide')?.addEventListener('click', async () => {
        const sel = getSelectedItem();
        if (!sel || !currentScene) return;
        const hideDur = Math.max(250, Number($('ol-hide-tr-dur')?.value) || 300);
        const origVis = sel.visible;
        try {
            await api('/api/obs-layout/transform', {
                method: 'POST',
                body: JSON.stringify({ sceneName: currentScene, sceneItemId: sel.sceneItemId, visible: !origVis })
            });
            setTimeout(async () => {
                await api('/api/obs-layout/transform', {
                    method: 'POST',
                    body: JSON.stringify({ sceneName: currentScene, sceneItemId: sel.sceneItemId, visible: origVis })
                }).catch(() => {});
            }, hideDur + 350);
            showNotice(`Testing Show/Hide transition on ${sel.sourceName}…`);
        } catch (err) {
            showNotice(err.message);
        }
    });

    $('ol-scene-select').addEventListener('change', e => loadScene(e.target.value));
    $('ol-btn-refresh').addEventListener('click', () => {
        if (pendingItemIds.size) {
            openConfirmModal({
                title: 'Discard Staged Changes?',
                desc: `Discard ${pendingItemIds.size} staged source change${pendingItemIds.size === 1 ? '' : 's'} and reload "${currentScene}" from live OBS?`,
                okLabel: 'Discard & Reload',
                danger: true,
                onConfirm: () => loadScene(currentScene)
            });
            return;
        }
        loadScene(currentScene);
    });
    $('ol-btn-undo')?.addEventListener('click', () => restoreHistoryIndex(historyIndex - 1));
    $('ol-btn-redo')?.addEventListener('click', () => restoreHistoryIndex(historyIndex + 1));
    $('ol-btn-revert')?.addEventListener('click', () => restoreHistoryIndex(0));

    $('ol-history-list')?.addEventListener('click', e => {
        const btn = e.target.closest('[data-history-idx]');
        if (!btn) return;
        restoreHistoryIndex(Number(btn.dataset.historyIdx));
    });

    // Unified Keyboard Shortcuts matching Custom Overlay Editor (editor-main.js)
    document.addEventListener('keydown', async e => {
        if (!$('ol-confirm-modal').hidden) {
            if (e.key === 'Escape') { e.preventDefault(); closeConfirmModal(); }
            if (e.key === 'Tab') {
                e.preventDefault();
                const next = document.activeElement === $('ol-confirm-ok') ? $('ol-confirm-cancel') : $('ol-confirm-ok');
                next.focus();
            }
            return;
        }
        if (sourceStatesStudio?.editing) {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); $('ol-state-form').requestSubmit(); }
            if (e.key === 'Escape') { e.preventDefault(); if (!sourceStatesStudio.dismissPreview()) sourceStatesStudio.closeEditor(); }
            return;
        }
        if (sourceStatePreview && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
            e.preventDefault();
            showNotice('Use the state pencil to edit its pose, or Layers to resume scene staging.');
            return;
        }
        const pointHandle = e.target.closest?.('[data-motion-owner="layout"][data-cp-index]');
        if (pointHandle && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Delete', 'Backspace'].includes(e.key)) {
            e.preventDefault();
            const draft = itemMotionDrafts[pointHandle.dataset.cpSource];
            const index = Number(pointHandle.dataset.cpIndex);
            if (!draft?.waypoints[index]) return;
            if (e.key === 'Delete' || e.key === 'Backspace') {
                draft.waypoints.splice(index, 1);
                if (!draft.waypoints.length) draft.pathType = 'direct';
                renderCanvas();
            } else {
                const step = e.shiftKey ? 10 : 1;
                draft.waypoints[index].x += e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
                draft.waypoints[index].y += e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
                motionPathView?.updatePath(Number(pointHandle.dataset.cpItemId), { waypoints: draft.waypoints });
            }
            markMotionDirty(true);
            return;
        }
        const mod = e.ctrlKey || e.metaKey;
        const key = String(e.key || '').toLowerCase();
        const typing = Boolean(e.target?.matches && e.target.matches('input:not([type="range"]):not([type="checkbox"]):not([type="color"]), textarea, select'));

        if (mod && key === 's') {
            e.preventDefault();
            if (previewLayoutId && motionPathDirty) {
                $('ol-btn-save-path')?.click();
            } else if (pendingItemIds.size > 0) {
                $('ol-btn-apply-pending')?.click();
            }
            return;
        }
        if (typing) return;

        if (e.key === 'Escape') {
            if (modals.dismissTopModal()) return;
            if (previewLayoutId) { $('ol-btn-exit-path')?.click(); return; }
            selectedItemId = null;
            renderLayers();
            renderInspector();
            renderCanvas();
            return;
        }
        if (mod && key === 'z') {
            e.preventDefault();
            if (e.shiftKey) restoreHistoryIndex(historyIndex + 1);
            else restoreHistoryIndex(historyIndex - 1);
            return;
        }
        if (mod && key === 'y') {
            e.preventDefault();
            restoreHistoryIndex(historyIndex + 1);
            return;
        }
        if (mod && (e.altKey || e.shiftKey) && key === 'c') {
            e.preventDefault();
            copySelectedTransform();
            return;
        }
        if (mod && (e.altKey || e.shiftKey) && key === 'v') {
            e.preventDefault();
            pasteTransformToSelected('full');
            return;
        }
        if (mod && (e.key === ']' || e.key === '[')) {
            const sel = getSelectedItem();
            if (!sel || !items.length) return;
            e.preventDefault();
            if (pendingItemIds.size) {
                showNotice('Apply or discard staged scene edits before changing layer order.');
                return;
            }
            const position = items.indexOf(sel);
            const target = items[e.key === ']'
                ? (e.shiftKey ? items.length - 1 : Math.min(items.length - 1, position + 1))
                : (e.shiftKey ? 0 : Math.max(0, position - 1))];
            const curIdx = Number(sel.sceneItemIndex ?? position);
            const nextIdx = Number(target.sceneItemIndex ?? items.indexOf(target));
            if (nextIdx !== curIdx) {
                await api('/api/obs-layout/transform', {
                    method: 'POST',
                    body: JSON.stringify({ sceneName: currentScene, sceneItemId: sel.sceneItemId, sceneItemIndex: nextIdx })
                }).catch(() => {});
                await loadScene(currentScene, { preserveHistory: true, historyLabel: `Reorder ${sel.sourceName}` });
            }
            return;
        }
        if (e.key === ' ' && previewLayoutId && !e.target?.closest?.('button, a, summary')) {
            e.preventDefault();
            playOffAirPreview();
            return;
        }
        if (e.key.startsWith('Arrow')) {
            const sel = getSelectedItem();
            if (!sel || isCanvasLocked(sel)) return;
            const step = e.shiftKey ? 10 : 1;
            if (e.key === 'ArrowLeft') sel.rect.left -= step;
            else if (e.key === 'ArrowRight') sel.rect.left += step;
            else if (e.key === 'ArrowUp') sel.rect.top -= step;
            else if (e.key === 'ArrowDown') sel.rect.top += step;
            else return;
            sel.rect = snapCanvasRect(sel.rect);
            e.preventDefault();
            renderCanvas();
            renderInspector();
            recordHistory(`Nudge ${sel.sourceName}`);
            await pushTransformNow(sel, {}, { refreshBackdrop: true });
        }
    });

    $('ol-btn-snapshot').addEventListener('click', () => {
        $('ol-show-backdrop').checked = true;
        refreshSnapshot();
    });
    $('ol-show-backdrop').addEventListener('change', () => {
        if ($('ol-show-backdrop').checked && !backdropDataUrl) refreshSnapshot();
        else renderCanvas();
    });
    $('ol-show-guides')?.addEventListener('change', () => renderCanvas());
    $('ol-show-borders')?.addEventListener('change', () => renderCanvas());
    $('ol-ignore-locks')?.addEventListener('change', () => {
        const on = Boolean($('ol-ignore-locks')?.checked);
        try { localStorage.setItem(IGNORE_LOCKS_STORAGE_KEY, on ? '1' : '0'); } catch { /* ignore */ }
        renderInspector();
        renderCanvas();
        showNotice(on
            ? 'Ignoring OBS locks on canvas — locked layers can be moved or resized here without unlocking them in OBS.'
            : 'Respecting OBS locks on canvas.');
    });
    $('ol-live-sync')?.addEventListener('change', () => {
        renderLiveSyncState();
        const live = Boolean($('ol-live-sync')?.checked);
        try { localStorage.setItem(LIVESYNC_STORAGE_KEY, live ? '1' : '0'); } catch { /* ignore */ }
        showNotice(live ? `Live Sync enabled for "${currentScene || 'the selected scene'}". Unlocked layer edits update that scene; motion previews stay local-only.` : 'Live Sync disabled. Layer edits are staged until you apply them.');
    });
    $('ol-confirm-apply')?.addEventListener('change', () => {
        const on = Boolean($('ol-confirm-apply')?.checked);
        try { localStorage.setItem(CONFIRM_STORAGE_KEY, on ? '1' : '0'); } catch { /* ignore */ }
    });

    $('ol-bounds-type')?.addEventListener('change', async () => {
        const sel = getSelectedItem();
        if (!sel || isCanvasLocked(sel)) return;
        const boundsType = $('ol-bounds-type').value;
        sel.transform.boundsType = boundsType;
        const extra = { boundsType };
        if (boundsType !== 'OBS_BOUNDS_NONE') {
            extra.boundsWidth = Number(Math.max(8, sel.rect.width).toFixed(3));
            extra.boundsHeight = Number(Math.max(8, sel.rect.height).toFixed(3));
            sel.transform.boundsWidth = extra.boundsWidth;
            sel.transform.boundsHeight = extra.boundsHeight;
        }
        renderCanvas();
        renderInspector();
        recordHistory(`Bounds ${sel.sourceName}`);
        const res = await pushTransformNow(sel, extra, { refreshBackdrop: true });
        if (!res?.staged) {
            await loadScene(currentScene, { preserveHistory: true });
        }
    });

    $('ol-btn-copy-lua')?.addEventListener('click', () => {
        navigator.clipboard?.writeText($('ol-lua-path').textContent || '');
        showNotice('Copied Lua script path to clipboard.');
    });

    // Layer grips own pointer gestures; other controls keep normal selection behavior.
    $('ol-layer-list').addEventListener('click', async e => {
        if (e.target.closest('[data-layer-grip]')) return;
        const row = e.target.closest('[data-layer-id]');
        if (!row) return;
        const id = Number(row.dataset.layerId);
        const item = items.find(i => i.sceneItemId === id);
        if (!item) return;
        const actBtn = e.target.closest('[data-act]');
        if (actBtn) {
            const act = actBtn.dataset.act;
            if (act === 'vis') {
                if (item._visibilityPending) return;
                const layout = layoutEntrances.visibilityLayoutFor(item);
                if (layout && !studioState.features?.canvasEdgeVisibility) { showNotice('Restart StreamPulse to enable canvas-edge animations from layer eye buttons.'); return; }
                const sceneName = currentScene, previous = item.visible, visible = !previous;
                layoutEntrances.stopPreview();
                item.visible = visible; item._visibilityPending = true;
                renderLayers(); renderCanvas();
                try {
                    await api('/api/obs-layout/transform', {
                        method: 'POST',
                        body: JSON.stringify({ sceneName, containerName: item.containerName || sceneName, sceneItemId: id,
                            sourceName: item.sourceName, visible, ...(layout ? { visibilityLayoutId: layout.id } : {}) })
                    });
                    if (currentScene === sceneName && items.includes(item)) {
                        item._origVisible = visible;
                        recordHistory(`${visible ? 'Show' : 'Hide'} ${item.sourceName}`);
                        scheduleBackdropRefresh(140);
                    }
                } catch (error) {
                    if (currentScene === sceneName && items.includes(item)) {
                        item.visible = previous;
                        showNotice(error.message);
                    }
                } finally {
                    item._visibilityPending = false;
                    if (currentScene === sceneName && items.includes(item)) { renderLayers(); renderCanvas(); }
                }
            } else if (act === 'lock') {
                item.locked = !item.locked;
                await api('/api/obs-layout/transform', {
                    method: 'POST',
                    body: JSON.stringify({ sceneName: currentScene, sceneItemId: id, locked: item.locked })
                }).catch(() => {});
                recordHistory(`${item.locked ? 'Lock' : 'Unlock'} ${item.sourceName}`);
                renderLayers();
                renderCanvas();
            }
            return;
        }
        selectedItemId = id;
        renderLayers();
        renderInspector();
        renderCanvas();
    });

    // Double-click a waypoint handle to remove it
    $('ol-canvas').addEventListener('dblclick', e => {
        const cpEl = e.target.closest('[data-cp-source]');
        if (!cpEl) return;
        e.preventDefault();
        const sName = cpEl.dataset.cpSource;
        const idx = Number(cpEl.dataset.cpIndex);
        const draft = itemMotionDrafts[sName];
        if (draft && Array.isArray(draft.waypoints)) {
            draft.waypoints.splice(idx, 1);
            if (!draft.waypoints.length && draft.pathType === "custom") draft.pathType = "direct";
            markMotionDirty(true);
            updateMotionModeUI();
            renderCanvas();
            showNotice(`Removed bend handle from ${sName}`);
        }
    });

    // Right-click a waypoint handle to remove it
    $('ol-canvas').addEventListener('contextmenu', e => {
        const cpEl = e.target.closest('[data-cp-source]');
        if (!cpEl) return;
        e.preventDefault();
        const sName = cpEl.dataset.cpSource;
        const idx = Number(cpEl.dataset.cpIndex);
        const draft = itemMotionDrafts[sName];
        if (draft && Array.isArray(draft.waypoints) && draft.waypoints.length > 1) {
            draft.waypoints.splice(idx, 1);
            updateMotionModeUI();
            renderCanvas();
            showNotice(`Removed waypoint ${idx + 1} from ${sName}`);
        }
    });

    // Canvas drag, resize & Per-Source Multi-Waypoint Custom Path dragging
    $('ol-canvas').addEventListener('pointerdown', e => {
        layoutEntrances.stopPreview();
        if (sourceStatePreview && !sourceStatesStudio?.editing) {
            showNotice('Showing the applied OBS pose. Use the state pencil to edit it, or Layers to resume scene staging.');
            return;
        }
        stopPreviewPlayback();
        const cpEl = e.target.closest('[data-cp-source]');
        if (cpEl && e.button === 0) {
            e.preventDefault();
            const sName = cpEl.dataset.cpSource;
            const wpIndex = Number(cpEl.dataset.cpIndex);
            const cpItemId = Number(cpEl.dataset.cpItemId);
            if (Number.isFinite(cpItemId) && cpItemId !== selectedItemId) {
                selectedItemId = cpItemId;
                renderLayers();
                renderInspector();
            }
            const draft = itemMotionDrafts[sName];
            const wp = draft?.waypoints?.[wpIndex];
            if (!wp) return;
            cpDragState = {
                sourceName: sName,
                sceneItemId: cpItemId,
                wpIndex,
                startX: e.clientX,
                startY: e.clientY,
                orig: { x: wp.x, y: wp.y }
            };
            window.addEventListener('pointermove', onCpPointerMove);
            window.addEventListener('pointerup', onCpPointerUp, { once: true });
            return;
        }
        const curveEl = e.target.closest('.ol-curve-hit');
        if (curveEl && e.button === 0) {
            e.preventDefault();
            const layout = getTargetLayout();
            if (!layout) return;
            const sName = curveEl.dataset.curveSource;
            const itemId = Number(curveEl.dataset.curveItemId);
            if (Number.isFinite(itemId)) selectedItemId = itemId;
            const canvasRect = $('ol-canvas').getBoundingClientRect();
            const gx = Math.round(Math.max(0, Math.min(baseWidth, (e.clientX - canvasRect.left) / canvasScale)));
            const gy = Math.round(Math.max(0, Math.min(baseHeight, (e.clientY - canvasRect.top) / canvasScale)));
            const draft = getOrInitItemMotion(sName, layout);
            draft.pathType = "custom";
            // Grab nearest existing handle if within 36px, else insert a new bend handle right where grabbed!
            let wpIndex = draft.waypoints.findIndex(w => Math.hypot(w.x - gx, w.y - gy) <= 36);
            if (wpIndex < 0) {
                if (draft.waypoints.length >= 6) draft.waypoints[draft.waypoints.length - 1] = { x: gx, y: gy };
                else draft.waypoints.push({ x: gx, y: gy });
                wpIndex = draft.waypoints.length - 1;
            }
            markMotionDirty(true);
            renderLayers();
            renderInspector();
            renderCanvas();
            cpDragState = {
                sourceName: sName,
                sceneItemId: itemId,
                wpIndex,
                startX: e.clientX,
                startY: e.clientY,
                orig: { x: draft.waypoints[wpIndex].x, y: draft.waypoints[wpIndex].y }
            };
            window.addEventListener('pointermove', onCpPointerMove);
            window.addEventListener('pointerup', onCpPointerUp, { once: true });
            return;
        }
        const ghostEl = e.target.closest('[data-ghost-id]');
        if (ghostEl) {
            selectedItemId = Number(ghostEl.dataset.ghostId);
            renderLayers();
            renderInspector();
            renderCanvas();
            return;
        }
        const box = e.target.closest('.ol-item-box');
        if (!box) return;
        const id = Number(box.dataset.id);
        const item = items.find(i => i.sceneItemId === id);
        if (!item) return;
        selectedItemId = id;
        renderLayers();
        renderInspector();
        renderCanvas();
        if (isCanvasLocked(item)) { showNotice(`${item.sourceName} is locked in OBS. Enable "Ignore Locks" or unlock it in Layers before moving or resizing it.`); return; }
        if (previewLayoutId) { showNotice('Motion preview is local-only. Choose Exit Path Mode before live layer editing.'); return; }
        const handle = e.target.closest('.ol-handle');
        const cropMode = Boolean(handle && e.altKey);
        const aspectCfg = studioState?.sources?.[item.sourceName] || {};
        const origCrop = cropMode
            ? (item.hasAspectFilter
                ? {
                    cropLeft: Number(aspectCfg.cropLeft) || 0,
                    cropRight: Number(aspectCfg.cropRight) || 0,
                    cropTop: Number(aspectCfg.cropTop) || 0,
                    cropBottom: Number(aspectCfg.cropBottom) || 0
                }
                : {
                    cropLeft: Number(item.transform?.cropLeft) || 0,
                    cropRight: Number(item.transform?.cropRight) || 0,
                    cropTop: Number(item.transform?.cropTop) || 0,
                    cropBottom: Number(item.transform?.cropBottom) || 0
                })
            : null;
        const rawSrcW = Math.max(2, Number(item.transform?.sourceWidth) || Math.round(item.rect.width) || 1920);
        const rawSrcH = Math.max(2, Number(item.transform?.sourceHeight) || Math.round(item.rect.height) || 1080);
        const pad2 = (Number(item.borderPad) || 0) * 2;
        const srcW = item.hasAspectFilter
            ? Math.max(2, Number(item.nativeWidth) || (Math.max(2, rawSrcW - pad2) + (origCrop ? origCrop.cropLeft + origCrop.cropRight : 0)))
            : rawSrcW;
        const srcH = item.hasAspectFilter
            ? Math.max(2, Number(item.nativeHeight) || (Math.max(2, rawSrcH - pad2) + (origCrop ? origCrop.cropTop + origCrop.cropBottom : 0)))
            : rawSrcH;
        dragState = {
            item,
            mode: handle ? handle.dataset.h : 'move',
            cropMode,
            origCrop,
            nextCrop: origCrop ? { ...origCrop } : null,
            srcW,
            srcH,
            startX: e.clientX,
            startY: e.clientY,
            orig: { ...item.rect }
        };
        if (cropMode) {
            const selectedBox = $('ol-canvas')?.querySelector(`.ol-item-box[data-id="${item.sceneItemId}"]`);
            if (selectedBox) selectedBox.classList.add('is-cropping');
        }
        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp, { once: true });
    });

    function onCpPointerMove(e) {
        if (!cpDragState) return;
        const dx = (e.clientX - cpDragState.startX) / canvasScale;
        const dy = (e.clientY - cpDragState.startY) / canvasScale;
        const draft = itemMotionDrafts[cpDragState.sourceName];
        if (draft?.waypoints?.[cpDragState.wpIndex]) {
            draft.waypoints[cpDragState.wpIndex] = {
                x: Math.round(Math.max(0, Math.min(baseWidth, cpDragState.orig.x + dx))),
                y: Math.round(Math.max(0, Math.min(baseHeight, cpDragState.orig.y + dy)))
            };
        }
        if (cpRenderFrame === null) cpRenderFrame = requestAnimationFrame(() => {
            cpRenderFrame = null;
            if (cpDragState && motionPathView) motionPathView.updatePath(cpDragState.sceneItemId, { waypoints: draft?.waypoints || [] });
        });
    }

    function onCpPointerUp() {
        window.removeEventListener('pointermove', onCpPointerMove);
        if (cpRenderFrame !== null) cancelAnimationFrame(cpRenderFrame);
        cpRenderFrame = null;
        if (cpDragState) {
            markMotionDirty(true);
            const wp = itemMotionDrafts[cpDragState.sourceName]?.waypoints?.[cpDragState.wpIndex];
            if (wp) showNotice(`Moved ${cpDragState.sourceName} waypoint ${cpDragState.wpIndex + 1} to (${wp.x}, ${wp.y}) — click Save Path to persist.`);
            motionPathView?.updatePath(cpDragState.sceneItemId, { waypoints: itemMotionDrafts[cpDragState.sourceName]?.waypoints || [] });
        }
        cpDragState = null;
    }

    function onPointerMove(e) {
        if (!dragState) return;
        const { item, mode, startX, startY, orig } = dragState;
        const dx = (e.clientX - startX) / canvasScale;
        const dy = (e.clientY - startY) / canvasScale;
        if (!dx && !dy && !dragState.moved) return;
        dragState.moved = true;
        let next = { ...orig };

        if (mode === 'move') {
            next.left = orig.left + dx;
            next.top = orig.top + dy;
            const snapped = computeSnap(next, item);
            next.left = snapped.left;
            next.top = snapped.top;
            item.rect = snapCanvasRect(next);
            renderCanvas(snapped.guides);
        } else if (dragState.cropMode && dragState.origCrop) {
            const oc = dragState.origCrop;
            const effW = Math.max(16, dragState.srcW - oc.cropLeft - oc.cropRight);
            const effH = Math.max(16, dragState.srcH - oc.cropTop - oc.cropBottom);
            const pxPerCanvasX = effW / Math.max(1, orig.width);
            const pxPerCanvasY = effH / Math.max(1, orig.height);
            const nc = { ...oc };
            if (mode.includes('w')) {
                const maxL = dragState.srcW - oc.cropRight - 16;
                nc.cropLeft = Math.max(0, Math.min(maxL, Math.round(oc.cropLeft + dx * pxPerCanvasX)));
                const deltaCanvas = (nc.cropLeft - oc.cropLeft) / pxPerCanvasX;
                next.left = Math.round(orig.left + deltaCanvas);
                next.width = Math.max(16, Math.round(orig.width - deltaCanvas));
            }
            if (mode.includes('e')) {
                const maxR = dragState.srcW - nc.cropLeft - 16;
                nc.cropRight = Math.max(0, Math.min(maxR, Math.round(oc.cropRight - dx * pxPerCanvasX)));
                const deltaCanvas = (nc.cropRight - oc.cropRight) / pxPerCanvasX;
                next.width = Math.max(16, Math.round(orig.width - deltaCanvas));
            }
            if (mode.includes('n')) {
                const maxT = dragState.srcH - oc.cropBottom - 16;
                nc.cropTop = Math.max(0, Math.min(maxT, Math.round(oc.cropTop + dy * pxPerCanvasY)));
                const deltaCanvas = (nc.cropTop - oc.cropTop) / pxPerCanvasY;
                next.top = Math.round(orig.top + deltaCanvas);
                next.height = Math.max(16, Math.round(orig.height - deltaCanvas));
            }
            if (mode.includes('s')) {
                const maxB = dragState.srcH - nc.cropTop - 16;
                nc.cropBottom = Math.max(0, Math.min(maxB, Math.round(oc.cropBottom - dy * pxPerCanvasY)));
                const deltaCanvas = (nc.cropBottom - oc.cropBottom) / pxPerCanvasY;
                next.height = Math.max(16, Math.round(orig.height - deltaCanvas));
            }
            dragState.nextCrop = nc;
            item.rect = next;
            renderCanvas([]);
            const selectedBox = $('ol-canvas')?.querySelector(`.ol-item-box[data-id="${item.sceneItemId}"]`);
            if (selectedBox) selectedBox.classList.add('is-cropping');
            showNotice(`Crop ${item.sourceName} — L:${nc.cropLeft} R:${nc.cropRight} T:${nc.cropTop} B:${nc.cropBottom} (release to apply)`);
            renderInspector();
            return;
        } else {
            const keepAspect = lockAspectRatio ? !e.shiftKey : Boolean(e.shiftKey);
            if (keepAspect) {
                next = resizeRectProportionally(orig, dx, dy, mode);
                const snapped = computeResizeSnap(next, mode, item, true);
                const hasV = snapped.guides.some(g => g.axis === 'v');
                const hasH = snapped.guides.some(g => g.axis === 'h');
                item.rect = snapProportionalRect(orig, snapped.rect, mode, { v: hasV, h: hasH });
                const guides = hasV && hasH
                    ? snapped.guides.filter(g => g.axis === 'v')
                    : snapped.guides;
                renderCanvas(guides);
            } else {
                if (mode.includes('e')) next.width = Math.max(16, orig.width + dx);
                if (mode.includes('s')) next.height = Math.max(16, orig.height + dy);
                if (mode.includes('w')) {
                    next.width = Math.max(16, orig.width - dx);
                    next.left = orig.left + (orig.width - next.width);
                }
                if (mode.includes('n')) {
                    next.height = Math.max(16, orig.height - dy);
                    next.top = orig.top + (orig.height - next.height);
                }
                const snapped = computeResizeSnap(next, mode, item);
                item.rect = snapCanvasRect(snapped.rect, mode);
                renderCanvas(snapped.guides);
            }
        }
        renderInspector();
        const deferBrowserReflow = mode !== 'move' && !dragState.cropMode && isBrowserSource(item) && isBrowserReflowEnabled(item.sourceName);
        if (!deferBrowserReflow) scheduleLiveSync(item);
    }

    async function onPointerUp() {
        window.removeEventListener('pointermove', onPointerMove);
        if (liveSyncTimer !== null) { clearTimeout(liveSyncTimer); liveSyncTimer = null; }
        if (!dragState) return;
        const { item, mode, cropMode, nextCrop, moved, orig } = dragState;
        dragState = null;
        renderCanvas([]);
        if (cropMode && moved && nextCrop) {
            if (item.hasAspectFilter) {
                if (pendingItemIds.size) {
                    item.rect = { ...orig };
                    renderCanvas();
                    renderInspector();
                    showNotice('Apply or discard staged scene edits before GPU-cropping a source.');
                    return;
                }
                for (const [id, val] of [['ol-gpu-crop-left', nextCrop.cropLeft], ['ol-gpu-crop-right', nextCrop.cropRight], ['ol-gpu-crop-top', nextCrop.cropTop], ['ol-gpu-crop-bottom', nextCrop.cropBottom]]) {
                    if ($(id)) $(id).value = String(val);
                }
                try {
                    const currentAspect = item.aspect || studioState?.sources?.[item.sourceName] || {};
                    const res = await api('/api/obs-layout/aspect', {
                        method: 'POST',
                        body: JSON.stringify({
                            sourceName: item.sourceName,
                            ratio: 'native',
                            resizeMode: $('ol-resize-mode')?.value || currentAspect.resizeMode || 'trim-edges',
                            anchor: selectedAnchor || currentAspect.anchor || 'c',
                            replaceCrop: true,
                            ...nextCrop,
                            durationMs: 0
                        })
                    });
                    studioState = { ...studioState, ...res.state };
                    showNotice(`Cropped ${item.sourceName} via GPU filter (L:${nextCrop.cropLeft} R:${nextCrop.cropRight} T:${nextCrop.cropTop} B:${nextCrop.cropBottom})`);
                    await loadScene(currentScene, { preserveHistory: true, historyLabel: `Crop ${item.sourceName}` });
                } catch (err) {
                    showNotice(`Crop failed: ${err.message}`);
                    await loadScene(currentScene, { preserveHistory: true });
                }
                return;
            }
            Object.assign(item.transform, nextCrop);
            const nextRectPatch = rectToObsPatch(item, item.rect);
            const combined = { ...nextRectPatch, ...nextCrop };
            Object.assign(item.transform, combined);
            renderCanvas();
            renderInspector();
            recordHistory(`Crop ${item.sourceName}`);
            await pushTransformNow(item, combined, { refreshBackdrop: true });
            showNotice(`Cropped ${item.sourceName} placement (L:${nextCrop.cropLeft} R:${nextCrop.cropRight} T:${nextCrop.cropTop} B:${nextCrop.cropBottom})`);
            return;
        }
        if (moved && mode !== 'move' && isBrowserSource(item) && isBrowserReflowEnabled(item.sourceName)) {
            const { browserSize, patch } = applyBrowserReflowToItem(item, item.rect.width, item.rect.height);
            renderCanvas();
            renderInspector();
            recordHistory(`Reflow ${item.sourceName} (${browserSize.width}×${browserSize.height})`);
            await pushTransformNow(item, patch, { refreshBackdrop: true, browserSize });
            return;
        }
        recordHistory(`${mode === 'move' ? 'Move' : 'Resize'} ${item.sourceName}`);
        await pushTransformNow(item, {}, { refreshBackdrop: true });
    }

    function renderAspectLockButton() {
        const btn = $('ol-lock-aspect');
        if (!btn) return;
        btn.classList.toggle('is-locked', lockAspectRatio);
        btn.setAttribute('aria-pressed', String(lockAspectRatio));
        btn.title = lockAspectRatio
            ? 'Aspect ratio locked — hold Shift while dragging a handle to temporarily free-resize'
            : 'Aspect ratio unlocked — hold Shift while dragging a handle to scale proportionally';
    }

    $('ol-lock-aspect')?.addEventListener('click', () => {
        lockAspectRatio = !lockAspectRatio;
        try { localStorage.setItem(LOCK_ASPECT_STORAGE_KEY, lockAspectRatio ? '1' : '0'); } catch { /* ignore */ }
        renderAspectLockButton();
        showNotice(lockAspectRatio
            ? 'Aspect lock enabled — resize handles keep proportions (hold Shift to free-resize).'
            : 'Aspect lock disabled — resize handles stretch freely (hold Shift to lock proportions).');
    });

    $('ol-positional-alignment').addEventListener('change', async () => {
        const item = getSelectedItem();
        if (!item || isCanvasLocked(item)) return;
        const { rect, ...patch } = positionalAlignmentPatch(item, Number($('ol-positional-alignment').value));
        item.rect = rect;
        Object.assign(item.transform, patch);
        renderCanvas();
        renderInspector();
        recordHistory(`Alignment ${item.sourceName}`);
        await pushTransformNow(item, patch, { refreshBackdrop: true });
    });

    // Numeric inspector inputs
    ['ol-x', 'ol-y', 'ol-w', 'ol-h', 'ol-rot'].forEach(id => {
        $(id).addEventListener('change', async () => {
            const sel = getSelectedItem();
            if (!sel || isCanvasLocked(sel)) return;
            const key = { 'ol-x': 'left', 'ol-y': 'top', 'ol-w': 'width', 'ol-h': 'height', 'ol-rot': 'rotation' }[id];
            let value = $(id).valueAsNumber;
            if (!Number.isFinite(value)) return;
            if (key !== 'rotation') value = Math.round(value);
            if (key === 'width' || key === 'height') value = Math.max(8, value);
            const prevW = sel.rect.width;
            const prevH = sel.rect.height;
            sel.rect[key] = value;
            $(id).value = String(value);
            if (lockAspectRatio && prevW > 0 && prevH > 0) {
                const ratio = prevW / prevH;
                if (key === 'width') {
                    sel.rect.height = Math.max(8, Math.round(value / ratio));
                    $('ol-h').value = String(sel.rect.height);
                } else if (key === 'height') {
                    sel.rect.width = Math.max(8, Math.round(value * ratio));
                    $('ol-w').value = String(sel.rect.width);
                }
            }
            if (key === 'rotation') sel.transform.rotation = value;
            if ((key === 'width' || key === 'height') && isBrowserSource(sel) && isBrowserReflowEnabled(sel.sourceName)) {
                const { browserSize, patch } = applyBrowserReflowToItem(sel, sel.rect.width, sel.rect.height);
                renderCanvas();
                renderInspector();
                recordHistory(`Reflow ${sel.sourceName} (${browserSize.width}×${browserSize.height})`);
                await pushTransformNow(sel, patch, { refreshBackdrop: true, browserSize });
                return;
            }
            renderCanvas();
            renderInspector();
            recordHistory(`Edit ${sel.sourceName}`);
            await pushTransformNow(sel, {}, { refreshBackdrop: true });
        });
    });

    $('ol-browser-reflow')?.addEventListener('change', () => {
        const sel = getSelectedItem();
        if (!sel || !isBrowserSource(sel)) return;
        const on = Boolean($('ol-browser-reflow').checked);
        setBrowserReflowEnabled(sel.sourceName, on);
        showNotice(on
            ? `Browser reflow enabled for "${sel.sourceName}" — resizing updates its OBS width & height on release and captures resolution in layouts and new states.`
            : `Browser reflow disabled for "${sel.sourceName}" — resizing scales the OBS transform normally.`);
    });

    $('ol-btn-bake-browser-res')?.addEventListener('click', async () => {
        const sel = getSelectedItem();
        if (!sel || !isBrowserSource(sel) || isCanvasLocked(sel)) return;
        const { browserSize, patch } = applyBrowserReflowToItem(sel, sel.rect.width, sel.rect.height);
        renderCanvas();
        renderInspector();
        recordHistory(`Match Browser Res ${sel.sourceName} (${browserSize.width}×${browserSize.height})`);
        await pushTransformNow(sel, patch, { refreshBackdrop: true, browserSize });
        showNotice(`Set "${sel.sourceName}" browser resolution to ${browserSize.width}×${browserSize.height} at 100% scale.`);
    });

    // Full 6-way Canvas Align (border-aware!) + Fit + Reset Crop
    async function alignSelected(kind) {
        const sel = getSelectedItem();
        if (!sel || isCanvasLocked(sel)) return;
        const eff = getEffectiveSnapBox(sel, sel.rect);
        const effW = eff.right - eff.left;
        const effH = eff.bottom - eff.top;
        if (kind === 'left') sel.rect.left = -eff.insetLeft;
        else if (kind === 'ch') sel.rect.left = (baseWidth - effW) / 2 - eff.insetLeft;
        else if (kind === 'right') sel.rect.left = baseWidth - effW - eff.insetLeft;
        else if (kind === 'top') sel.rect.top = -eff.insetTop;
        else if (kind === 'cv') sel.rect.top = (baseHeight - effH) / 2 - eff.insetTop;
        else if (kind === 'bottom') sel.rect.top = baseHeight - effH - eff.insetTop;
        else if (kind === 'fit') {
            sel.rect.left = 0; sel.rect.top = 0; sel.rect.width = baseWidth; sel.rect.height = baseHeight;
        }
        if (['left', 'ch', 'right', 'fit'].includes(kind)) sel.rect.left = Math.round(sel.rect.left);
        if (['top', 'cv', 'bottom', 'fit'].includes(kind)) sel.rect.top = Math.round(sel.rect.top);
        if (kind === 'fit' && isBrowserSource(sel) && isBrowserReflowEnabled(sel.sourceName)) {
            const { browserSize, patch } = applyBrowserReflowToItem(sel, sel.rect.width, sel.rect.height);
            renderCanvas();
            renderInspector();
            recordHistory(`Fit & Reflow ${sel.sourceName} (${browserSize.width}×${browserSize.height})`);
            await pushTransformNow(sel, patch, { refreshBackdrop: true, browserSize });
            return;
        }
        renderCanvas();
        renderInspector();
        recordHistory(`Align ${kind.toUpperCase()} ${sel.sourceName}`);
        await pushTransformNow(sel, {}, { refreshBackdrop: true });
    }

    $('ol-align-left')?.addEventListener('click', () => alignSelected('left'));
    $('ol-align-ch')?.addEventListener('click', () => alignSelected('ch'));
    $('ol-align-right')?.addEventListener('click', () => alignSelected('right'));
    $('ol-align-top')?.addEventListener('click', () => alignSelected('top'));
    $('ol-align-cv')?.addEventListener('click', () => alignSelected('cv'));
    $('ol-align-bottom')?.addEventListener('click', () => alignSelected('bottom'));
    $('ol-align-fit')?.addEventListener('click', () => alignSelected('fit'));

    $('ol-reset-crop')?.addEventListener('click', async () => {
        const sel = getSelectedItem();
        if (!sel || isCanvasLocked(sel)) return;
        const resetPatch = { cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 };
        const nextTx = { ...getStagedWritableTransform(sel), ...resetPatch };
        sel.transform = { ...sel.transform, ...nextTx };
        sel.rect = getSavedItemTargetRect(sel, { transform: nextTx });
        renderCanvas();
        renderInspector();
        recordHistory(`Reset Placement Crop ${sel.sourceName}`);
        const res = await pushTransformNow(sel, resetPatch, { refreshBackdrop: true });
        if (!res?.staged) {
            await loadScene(currentScene, { preserveHistory: true });
        }
    });

    function copySelectedTransform() {
        const sel = getSelectedItem();
        if (!sel) return;
        transformClipboard = {
            sourceName: sel.sourceName,
            rect: { ...sel.rect },
            rotation: Number(sel.transform?.rotation) || 0,
            boundsType: sel.transform?.boundsType || 'OBS_BOUNDS_NONE'
        };
        renderInspector();
        showNotice(`Copied transform from ${sel.sourceName} (${Math.round(sel.rect.width)}×${Math.round(sel.rect.height)})`);
    }

    async function pasteTransformToSelected(mode = 'full') {
        const sel = getSelectedItem();
        if (!sel || isCanvasLocked(sel) || !transformClipboard) return;
        const extra = {};
        if (mode === 'full' || mode === 'pos') {
            sel.rect.left = transformClipboard.rect.left;
            sel.rect.top = transformClipboard.rect.top;
        }
        if (mode === 'full' || mode === 'size') {
            sel.rect.width = transformClipboard.rect.width;
            sel.rect.height = transformClipboard.rect.height;
        }
        if (mode === 'full') {
            sel.rect.rotation = transformClipboard.rotation;
            sel.transform.rotation = transformClipboard.rotation;
            sel.transform.boundsType = transformClipboard.boundsType;
            extra.boundsType = transformClipboard.boundsType;
            if (transformClipboard.boundsType !== 'OBS_BOUNDS_NONE') {
                extra.boundsWidth = Number(Math.max(8, sel.rect.width).toFixed(3));
                extra.boundsHeight = Number(Math.max(8, sel.rect.height).toFixed(3));
            }
        }
        renderCanvas();
        renderInspector();
        recordHistory(`Paste ${mode} (${transformClipboard.sourceName} → ${sel.sourceName})`);
        await pushTransformNow(sel, extra, { refreshBackdrop: true });
    }

    $('ol-btn-copy-tx')?.addEventListener('click', () => copySelectedTransform());
    $('ol-btn-paste-tx')?.addEventListener('click', () => pasteTransformToSelected('full'));
    $('ol-btn-paste-pos')?.addEventListener('click', () => pasteTransformToSelected('pos'));
    $('ol-btn-paste-size')?.addEventListener('click', () => pasteTransformToSelected('size'));

    $('ol-btn-swap-tx')?.addEventListener('click', async () => {
        const sel = getSelectedItem();
        const partnerId = Number($('ol-swap-target')?.value);
        const partner = items.find(i => i.sceneItemId === partnerId);
        if (!sel || !partner || isCanvasLocked(sel) || isCanvasLocked(partner)) return;
        const rectA = { ...sel.rect };
        const rectB = { ...partner.rect };
        const rotA = Number(sel.transform?.rotation) || 0;
        const rotB = Number(partner.transform?.rotation) || 0;
        const btA = sel.transform?.boundsType || 'OBS_BOUNDS_NONE';
        const btB = partner.transform?.boundsType || 'OBS_BOUNDS_NONE';
        const baA = Number(sel.transform?.boundsAlignment) || 0;
        const baB = Number(partner.transform?.boundsAlignment) || 0;

        sel.rect = rectB;
        sel.rect.rotation = rotB;
        sel.transform.rotation = rotB;
        sel.transform.boundsType = btB;
        sel.transform.boundsAlignment = baB;

        partner.rect = rectA;
        partner.rect.rotation = rotA;
        partner.transform.rotation = rotA;
        partner.transform.boundsType = btA;
        partner.transform.boundsAlignment = baA;

        const extraSel = { boundsType: btB, boundsAlignment: baB };
        if (btB !== 'OBS_BOUNDS_NONE') {
            extraSel.boundsWidth = Number(Math.max(8, sel.rect.width).toFixed(3));
            extraSel.boundsHeight = Number(Math.max(8, sel.rect.height).toFixed(3));
            sel.transform.boundsWidth = extraSel.boundsWidth;
            sel.transform.boundsHeight = extraSel.boundsHeight;
        }
        const extraPartner = { boundsType: btA, boundsAlignment: baA };
        if (btA !== 'OBS_BOUNDS_NONE') {
            extraPartner.boundsWidth = Number(Math.max(8, partner.rect.width).toFixed(3));
            extraPartner.boundsHeight = Number(Math.max(8, partner.rect.height).toFixed(3));
            partner.transform.boundsWidth = extraPartner.boundsWidth;
            partner.transform.boundsHeight = extraPartner.boundsHeight;
        }

        renderCanvas();
        renderInspector();
        recordHistory(`Swap ${sel.sourceName} ↔ ${partner.sourceName}`);
        await pushTransformNow(sel, extraSel, { refreshBackdrop: false });
        await pushTransformNow(partner, extraPartner, { refreshBackdrop: true });
        showNotice(`Swapped ${sel.sourceName} ↔ ${partner.sourceName}${$('ol-live-sync')?.checked ? " in OBS" : " (staged — click Apply to OBS)"}`);
    });

    // Custom needs dimensions before applying; presets retain their immediate behavior.
    $('ol-ratio-chips').addEventListener('click', e => {
        const btn = e.target.closest('[data-ratio]');
        if (!btn) return;
        if (btn.dataset.ratio === 'custom') {
            selectedRatio = 'custom';
            $('ol-ratio-chips').querySelectorAll('[data-ratio]').forEach(b => {
                b.classList.toggle('btn-primary', b === btn);
                b.classList.toggle('btn-secondary', b !== btn);
            });
            $('ol-custom-ratio-fields').hidden = false;
            $('ol-custom-ratio-help').hidden = false;
            return;
        }
        applyAspectNow(btn.dataset.ratio);
    });

    function persistSourceAspectPrefs(patch) {
        const sel = getSelectedItem();
        if (!sel) return;
        const base = sel.aspect || studioState?.sources?.[sel.sourceName] || {
            ratio: selectedRatio, resizeMode: $('ol-resize-mode')?.value || 'trim-edges', anchor: selectedAnchor, panX: 0, panY: 0, zoom: 1, durationMs: 400
        };
        const merged = { ...base, ...patch };
        sel.aspect = merged;
        if (!studioState) studioState = { sources: {} };
        if (!studioState.sources) studioState.sources = {};
        studioState.sources[sel.sourceName] = merged;
        void api('/api/obs-layout/aspect', {
            method: 'POST',
            body: JSON.stringify({ sourceName: sel.sourceName, saveOnly: true, ...patch })
        }).then(res => {
            if (res?.state) studioState = { ...studioState, ...res.state };
        }).catch(() => {});
    }

    $('ol-resize-mode').addEventListener('change', () => {
        persistSourceAspectPrefs({ resizeMode: $('ol-resize-mode').value });
    });

    $('ol-anchor-grid').addEventListener('click', e => {
        const btn = e.target.closest('[data-anchor]');
        if (!btn) return;
        selectedAnchor = btn.dataset.anchor;
        $('ol-anchor-grid').querySelectorAll('[data-anchor]').forEach(b => b.classList.toggle('active', b === btn));
        persistSourceAspectPrefs({ anchor: selectedAnchor });
        renderCanvas();
    });

    $('ol-pan-x').addEventListener('input', () => { $('ol-pan-x-val').textContent = $('ol-pan-x').value; });
    $('ol-pan-y').addEventListener('input', () => { $('ol-pan-y-val').textContent = $('ol-pan-y').value; });
    $('ol-zoom').addEventListener('input', () => { $('ol-zoom-val').textContent = String(Math.round(Number($('ol-zoom').value) * 100)); });

    $('ol-btn-attach-aspect').addEventListener('click', async () => {
        const sel = getSelectedItem();
        if (!sel) return;
        if (pendingItemIds.size) {
            showNotice('Apply or discard staged scene edits before attaching the GPU filter.');
            return;
        }
        try {
            await api('/api/obs-layout/aspect/attach', {
                method: 'POST',
                body: JSON.stringify({ sourceName: sel.sourceName })
            });
            showNotice(`Attached StreamPulse Aspect GPU filter to ${sel.sourceName}`);
            await loadScene(currentScene, { preserveHistory: true });
        } catch (err) {
            showNotice(`Could not attach GPU filter (load streampulse-aspect.lua in OBS Tools -> Scripts first): ${err.message}`);
        }
    });

    $('ol-btn-apply-aspect').addEventListener('click', () => applyAspectNow());
    $('ol-btn-apply-gpu-crop')?.addEventListener('click', () => applyAspectNow());
    for (const side of ['left', 'right', 'top', 'bottom']) {
        const el = $(`ol-gpu-crop-${side}`);
        if (!el) continue;
        el.addEventListener('input', () => {
            selectedRatio = 'native';
            $('ol-ratio-chips')?.querySelectorAll('[data-ratio]').forEach(b => {
                b.classList.toggle('btn-primary', b.dataset.ratio === 'native');
                b.classList.toggle('btn-secondary', b.dataset.ratio !== 'native');
            });
            if ($('ol-custom-ratio-fields')) $('ol-custom-ratio-fields').hidden = true;
            if ($('ol-custom-ratio-help')) $('ol-custom-ratio-help').hidden = true;
            updateGpuCropReadout(getSelectedItem());
        });
        el.addEventListener('keydown', e => {
            if (e.key === 'Enter') {
                e.preventDefault();
                void applyAspectNow();
            }
        });
    }
    $('ol-btn-clear-gpu-crop')?.addEventListener('click', () => {
        for (const side of ['left', 'right', 'top', 'bottom']) {
            if ($(`ol-gpu-crop-${side}`)) $(`ol-gpu-crop-${side}`).value = '0';
        }
        selectedRatio = 'native';
        selectedAspectRotation = 0;
        selectedAspectFlipH = false;
        selectedAspectFlipV = false;
        syncOrientationButtons();
        updateGpuCropReadout(getSelectedItem());
        void applyAspectNow();
    });
    $('ol-aspect-orient-row')?.addEventListener('click', e => {
        const rotBtn = e.target.closest('[data-aspect-rot]');
        if (rotBtn) {
            selectedAspectRotation = Number(rotBtn.dataset.aspectRot) || 0;
            syncOrientationButtons();
            updateGpuCropReadout(getSelectedItem());
            void applyAspectNow();
            return;
        }
        if (e.target.closest('#ol-aspect-flip-h')) {
            selectedAspectFlipH = !selectedAspectFlipH;
            syncOrientationButtons();
            updateGpuCropReadout(getSelectedItem());
            void applyAspectNow();
            return;
        }
        if (e.target.closest('#ol-aspect-flip-v')) {
            selectedAspectFlipV = !selectedAspectFlipV;
            syncOrientationButtons();
            updateGpuCropReadout(getSelectedItem());
            void applyAspectNow();
        }
    });

    async function runAutoCrop({ resetFirst = false } = {}) {
        const sel = getSelectedItem();
        if (!sel) return;
        if (pendingItemIds.size) {
            showNotice('Apply or discard staged scene edits before running Auto-Crop.');
            return;
        }
        const btn = $(resetFirst ? 'ol-btn-auto-crop-reset' : 'ol-btn-auto-crop');
        if (btn) btn.disabled = true;
        showNotice(`Scanning live frame from ${sel.sourceName} for black bars…`);
        try {
            const res = await api('/api/obs-layout/auto-crop', {
                method: 'POST',
                body: JSON.stringify({
                    sourceName: sel.sourceName,
                    sceneName: currentScene,
                    sceneItemId: sel.sceneItemId,
                    resetFirst
                })
            });
            if (res.state) studioState = { ...studioState, ...res.state };
            for (const [id, val] of [['ol-gpu-crop-left', res.cropLeft], ['ol-gpu-crop-right', res.cropRight], ['ol-gpu-crop-top', res.cropTop], ['ol-gpu-crop-bottom', res.cropBottom]]) {
                if ($(id)) $(id).value = String(val ?? 0);
            }
            updateGpuCropReadout(sel);
            const resolvedName = res.resolvedSourceName || sel.sourceName;
            const via = res.mode === 'gpu'
                ? 'StreamPulse Aspect GPU filter'
                : res.mode === 'slot'
                    ? 'slot input framing'
                    : (res.hasBorderFilter
                        ? 'OBS placement crop (load streampulse-aspect.lua so StreamPulse Border wraps the cropped shape)'
                        : 'OBS placement crop');
            showNotice(res.detectedBars
                ? `Auto-cropped ${resolvedName} via ${via}: ${res.activeWidth}×${res.activeHeight} (L:${res.cropLeft} R:${res.cropRight} T:${res.cropTop} B:${res.cropBottom})`
                : `No black bars detected on ${resolvedName} (${res.activeWidth}×${res.activeHeight}).`);
            await loadScene(currentScene, { preserveHistory: true, historyLabel: `Auto-Crop ${resolvedName}` });
        } catch (err) {
            showNotice(`Auto-Crop failed: ${err.message}`);
        } finally {
            if (btn) btn.disabled = false;
        }
    }
    $('ol-btn-auto-crop')?.addEventListener('click', () => runAutoCrop({ resetFirst: false }));
    $('ol-btn-auto-crop-reset')?.addEventListener('click', () => runAutoCrop({ resetFirst: true }));

    const saveFramingPresetFromInspector = async () => {
        const sel = getSelectedItem();
        const name = $('ol-fp-name')?.value.trim();
        if (!sel || !name) {
            showNotice('Select a source and enter a preset name (e.g. Sega Saturn).');
            return;
        }
        try {
            const res = await api('/api/obs-layout/framing-presets', {
                method: 'POST',
                body: JSON.stringify({
                    sourceName: sel.sourceName,
                    name,
                    ratio: selectedRatio,
                    customW: Number($('ol-custom-w')?.value) || 16,
                    customH: Number($('ol-custom-h')?.value) || 9,
                    cropLeft: Math.max(0, Math.round(Number($('ol-gpu-crop-left')?.value) || 0)),
                    cropRight: Math.max(0, Math.round(Number($('ol-gpu-crop-right')?.value) || 0)),
                    cropTop: Math.max(0, Math.round(Number($('ol-gpu-crop-top')?.value) || 0)),
                    cropBottom: Math.max(0, Math.round(Number($('ol-gpu-crop-bottom')?.value) || 0)),
                    rotation: selectedAspectRotation,
                    flipH: selectedAspectFlipH,
                    flipV: selectedAspectFlipV,
                    panX: Number($('ol-pan-x')?.value) || 0,
                    panY: Number($('ol-pan-y')?.value) || 0,
                    zoom: Number($('ol-zoom')?.value) || 1,
                    resizeMode: $('ol-resize-mode')?.value || 'trim-edges',
                    anchor: selectedAnchor,
                    durationMs: Number($('ol-duration')?.value) || 400
                })
            });
            studioState = { ...studioState, ...res.state };
            if ($('ol-fp-name')) $('ol-fp-name').value = '';
            renderInspector();
            showNotice(`Saved framing preset "${res.preset.name}".`);
        } catch (err) {
            showNotice(`Could not save framing preset: ${err.message}`);
        }
    };
    $('ol-fp-save')?.addEventListener('click', saveFramingPresetFromInspector);
    $('ol-fp-name')?.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
            e.preventDefault();
            void saveFramingPresetFromInspector();
        }
    });

    $('ol-fp-list')?.addEventListener('click', async e => {
        const applyBtn = e.target.closest('[data-fp-apply]');
        if (applyBtn) {
            const id = applyBtn.dataset.fpApply;
            const sel = getSelectedItem();
            if (!sel) {
                showNotice('Select a source on the stage before applying a framing preset.');
                return;
            }
            if (pendingItemIds.size) {
                showNotice('Apply or discard staged scene edits before applying a framing preset.');
                return;
            }
            try {
                const apply = replaceCrop => api('/api/obs-layout/framing-presets/apply', {
                    method: 'POST', body: JSON.stringify({ id, sourceName: sel.sourceName, ...(replaceCrop ? { replaceCrop: true } : {}) })
                });
                let res;
                try {
                    res = await apply(false);
                } catch (err) {
                    if (err.status !== 409 || !/native OBS crop/i.test(err.message)) throw err;
                    if (!await window.StreamPulse.confirm('Replace Native Crop', 'This source has native OBS cropping in one or more scenes. Replace that crop and its framing with this preset?', { danger: true, confirmText: 'Replace Crop' })) return;
                    res = await apply(true);
                }
                studioState = { ...studioState, ...res.state };
                const appliedTo = res.targetSource || sel.sourceName || res.preset.sourceName;
                showNotice(`Applied "${res.preset.name}" to ${appliedTo} (${res.mode === 'gpu-filter' ? 'GPU filter' : 'native crop'}).`);
                await loadScene(currentScene, { preserveHistory: true, historyLabel: `Framing: ${res.preset.name}` });
            } catch (err) {
                showNotice(`Could not apply framing preset: ${err.message}`);
            }
            return;
        }
        const delBtn = e.target.closest('[data-fp-del]');
        if (delBtn) {
            const id = delBtn.dataset.fpDel;
            const preset = (studioState?.framingPresets || []).find(p => p.id === id);
            openConfirmModal({
                title: `Delete Framing Preset "${preset?.name || 'Preset'}"?`,
                desc: 'Companion triggers referencing this framing preset ID will stop working. Current source crops in OBS are unaffected.',
                okLabel: 'Delete Preset',
                danger: true,
                onConfirm: async () => {
                    try {
                        const res = await api(`/api/obs-layout/framing-presets/${encodeURIComponent(id)}`, { method: 'DELETE' });
                        studioState = { ...studioState, ...res.state };
                        renderInspector();
                        showNotice(`Removed framing preset "${preset?.name || id}".`);
                    } catch (err) {
                        showNotice(`Could not remove framing preset: ${err.message}`);
                    }
                }
            });
        }
    });
    $('ol-btn-apply-crop').addEventListener('click', async () => {
        const item = getSelectedItem();
        if (!item || isCanvasLocked(item)) return;
        const patch = {};
        for (const side of ['left', 'right', 'top', 'bottom']) {
            const value = $(`ol-crop-${side}`).valueAsNumber;
            if (!Number.isInteger(value) || value < 0) {
                showNotice('Crop values must be non-negative whole pixels.');
                return;
            }
            patch[`crop${side[0].toUpperCase()}${side.slice(1)}`] = value;
        }
        const tx = getStagedWritableTransform(item);
        const srcW = Number(item.transform.sourceWidth);
        const srcH = Number(item.transform.sourceHeight);
        if (patch.cropLeft + patch.cropRight >= srcW
            || patch.cropTop + patch.cropBottom >= srcH
            || !(srcW > 0 && srcH > 0)) {
            showNotice('Crop must leave at least one source pixel in each dimension.');
            return;
        }
        const prevCl = Number(tx.cropLeft) || 0;
        const prevCr = Number(tx.cropRight) || 0;
        const prevCt = Number(tx.cropTop) || 0;
        const prevCb = Number(tx.cropBottom) || 0;
        const next = { ...tx, ...patch };
        // On bounded items, shrink/shift bounds proportionally so cropping trims inward at 1:1 scale instead of zooming in
        if (tx.boundsType && tx.boundsType !== 'OBS_BOUNDS_NONE' && Number(tx.boundsWidth) > 0 && Number(tx.boundsHeight) > 0) {
            const prevEffW = Math.max(1, srcW - prevCl - prevCr);
            const prevEffH = Math.max(1, srcH - prevCt - prevCb);
            const nextEffW = Math.max(1, srcW - patch.cropLeft - patch.cropRight);
            const nextEffH = Math.max(1, srcH - patch.cropTop - patch.cropBottom);
            const sx = item.rect.width / prevEffW;
            const sy = item.rect.height / prevEffH;
            const trimmedRect = {
                left: item.rect.left + (patch.cropLeft - prevCl) * sx,
                top: item.rect.top + (patch.cropTop - prevCt) * sy,
                width: Math.max(8, nextEffW * sx),
                height: Math.max(8, nextEffH * sy)
            };
            Object.assign(next, rectToObsPatch(item, trimmedRect));
        }
        item.rect = getSavedItemTargetRect(item, { transform: next });
        item.transform = { ...item.transform, ...next };
        renderCanvas();
        renderInspector();
        recordHistory(`Crop ${item.sourceName}`);
        await pushTransformNow(item, next, { refreshBackdrop: true });
    });

    // Motion & Path controls
    $('ol-moving-sources-chips')?.addEventListener('click', e => {
        const btn = e.target.closest('[data-moving-id]');
        if (!btn) return;
        selectedItemId = Number(btn.dataset.movingId);
        renderLayers();
        renderInspector();
        renderCanvas();
    });

    $('ol-motion-from-select')?.addEventListener('change', () => {
        stopPreviewPlayback();
        motionFromLayoutId = $('ol-motion-from-select').value || "";
        scenePlayback.seek(0);
        updateMotionModeUI();
        renderCanvas();
    });

    $('ol-btn-swap-ab')?.addEventListener('click', () => {
        if (!previewLayoutId) return;
        stopPreviewPlayback();
        const prevTo = previewLayoutId;
        const prevFrom = motionFromLayoutId;
        if (prevFrom) {
            previewLayoutId = prevFrom;
            motionFromLayoutId = prevTo;
            itemMotionDrafts = {};
            const nextToLayout = (studioState?.layouts || []).find(l => l.id === previewLayoutId);
            if (nextToLayout) {
                if ($('ol-trans-type') && nextToLayout.transitionType) $('ol-trans-type').value = nextToLayout.transitionType;
                if ($('ol-path-type') && nextToLayout.pathType) $('ol-path-type').value = nextToLayout.pathType;
                if ($('ol-easing') && nextToLayout.easing) $('ol-easing').value = nextToLayout.easing;
                if ($('ol-trans-dur') && Number.isFinite(Number(nextToLayout.durationMs))) $('ol-trans-dur').value = nextToLayout.durationMs;
            }
            renderLayoutsList();
            scenePlayback.seek(0);
            renderCanvas();
        } else {
            showNotice("Pick a saved layout in From (Start A) to swap A ↔ B.");
        }
    });

    $('ol-motion-scrub')?.addEventListener('input', () => {
        stopPreviewPlayback();
        scenePlayback.seek(Number($('ol-motion-scrub').value) || 0);
    });

    $('ol-scene-curve-chips')?.addEventListener('click', e => {
        const btn = e.target.closest('[data-path-chip]');
        if (!btn) return;
        const pt = btn.dataset.pathChip || "direct";
        if ($('ol-path-type')) $('ol-path-type').value = pt;
        markMotionDirty(true);
        updateMotionModeUI();
        if (previewLayoutId) renderCanvas();
    });

    $('ol-item-curve-chips')?.addEventListener('click', e => {
        const btn = e.target.closest('[data-path-chip]');
        if (!btn) return;
        const layout = getTargetLayout();
        const sel = getSelectedItem();
        if (!layout || !sel) return;
        const draft = getOrInitItemMotion(sel.sourceName, layout);
        draft.pathType = btn.dataset.pathChip || "";
        if (draft.pathType === "custom" && !draft.waypoints.length) {
            const saved = (layout.items || []).find(i => i.sourceName === sel.sourceName);
            if (saved?.transform) {
                const sR = getStartRectForItem(sel);
                const tR = getSavedItemTargetRect(sel, saved);
                draft.waypoints = [{
                    x: Math.round((sR.left + sR.width * 0.5 + tR.left + tR.width * 0.5) * 0.5),
                    y: Math.round(Math.max(50, (sR.top + sR.height * 0.5 + tR.top + tR.height * 0.5) * 0.5 - 100))
                }];
            }
        }
        markMotionDirty(true);
        updateMotionModeUI();
        renderCanvas();
    });

    $('ol-motion-target-select')?.addEventListener('change', () => {
        stopPreviewPlayback();
        previewLayoutId = $('ol-motion-target-select').value || null;
        itemMotionDrafts = {};
        const layout = getTargetLayout();
        if (layout) {
            if ($('ol-trans-type') && layout.transitionType) $('ol-trans-type').value = layout.transitionType;
            if ($('ol-path-type') && layout.pathType) $('ol-path-type').value = layout.pathType;
            if ($('ol-easing') && layout.easing) $('ol-easing').value = layout.easing;
            if ($('ol-trans-dur') && layout.durationMs !== undefined) $('ol-trans-dur').value = String(layout.durationMs);
        }
        renderLayoutsList();
        renderCanvas();
    });

    $('ol-item-trans-type')?.addEventListener('change', () => {
        const layout = getTargetLayout();
        const sel = getSelectedItem();
        if (!layout || !sel) return;
        const draft = getOrInitItemMotion(sel.sourceName, layout);
        draft.transitionType = $('ol-item-trans-type').value || "";
        draft.autoReversed = false;
        markMotionDirty(true);
        updateMotionModeUI();
    });

    $('ol-item-delay')?.addEventListener('input', () => {
        const layout = getTargetLayout();
        const sel = getSelectedItem();
        if (!layout || !sel) return;
        const draft = getOrInitItemMotion(sel.sourceName, layout);
        draft.delayMs = Math.max(0, Math.min(2000, Number($('ol-item-delay').value) || 0));
        markMotionDirty(true);
    });

    $('ol-btn-play-preview')?.addEventListener('click', () => {
        sourceStatesStudio?.stopPreview();
        playOffAirPreview();
    });

    $('ol-btn-reset-wp')?.addEventListener('click', () => {
        stopPreviewPlayback();
        const layout = getTargetLayout();
        const sel = getSelectedItem();
        if (!layout || !sel) return;
        const draft = getOrInitItemMotion(sel.sourceName, layout);
        draft.waypoints = [];
        if (draft.pathType === "custom") draft.pathType = "direct";
        updateMotionModeUI();
        renderCanvas();
        showNotice(`Reset curve for ${sel.sourceName}`);
    });

    $('ol-btn-save-path')?.addEventListener('click', async () => {
        const layout = getTargetLayout();
        if (!layout) return;
        const updatedItems = (layout.items || []).map(it => {
            const draft = itemMotionDrafts[it.sourceName];
            return {
                ...it,
                motion: draft ? {
                    transitionType: draft.transitionType || null,
                    pathType: draft.pathType || null,
                    delayMs: Math.max(0, Number(draft.delayMs) || 0),
                    waypoints: Array.isArray(draft.waypoints) ? draft.waypoints : []
                } : (it.motion || null)
            };
        });
        try {
            const res = await api('/api/obs-layout/layouts', {
                method: 'POST',
                body: JSON.stringify({
                    ...layout,
                    durationMs: Number($('ol-trans-dur')?.value) || layout.durationMs || 450,
                    transitionType: $('ol-trans-type')?.value || layout.transitionType || 'move',
                    pathType: $('ol-path-type')?.value || layout.pathType || 'direct',
                    pathCurve: (Number($('ol-path-curve')?.value) || 28) / 100,
                    easing: $('ol-easing')?.value || layout.easing || 'ease-in-out',
                    items: updatedItems
                })
            });
            studioState = { ...studioState, ...res.state };
            markMotionDirty(false);
            renderLayoutsList();
            showNotice(`Saved custom motion paths to "${layout.name}"`);
        } catch (err) {
            showNotice(err.message);
        }
    });

    $('ol-btn-exit-path')?.addEventListener('click', () => {
        stopPreviewPlayback();
        previewLayoutId = null;
        motionFromLayoutId = "";
        previewAnimPositions = null;
        itemMotionDrafts = {};
        renderLayoutsList();
        renderCanvas();
    });

    $('ol-path-curve')?.addEventListener('input', () => {
        $('ol-path-curve-val').textContent = $('ol-path-curve').value;
        if (previewLayoutId) renderCanvas();
    });
    $('ol-path-type')?.addEventListener('change', () => {
        const pt = $('ol-path-type').value;
        if ($('ol-curve-wrap')) $('ol-curve-wrap').hidden = pt === 'direct' || pt === 'custom';
        if (previewLayoutId) renderCanvas();
    });
    $('ol-trans-type')?.addEventListener('change', () => {
        stopPreviewPlayback();
        layoutDirections.render(true);
        playbackPlan = null;
        if (previewLayoutId) renderCanvas();
    });
    for (const id of ['ol-trans-dur', 'ol-trans-type', 'ol-easing', 'ol-path-type', 'ol-path-curve']) {
        $(id)?.addEventListener('input', stopPreviewPlayback);
    }

    function captureCurrentSlotSelections() {
        const placedSlotIds = new Set();
        for (const it of items) {
            if (it.slotId) placedSlotIds.add(it.slotId);
            if (it.wrappedSlotId) placedSlotIds.add(it.wrappedSlotId);
        }
        return (studioState?.sourceSlots || [])
            .filter(slot => placedSlotIds.has(slot.id) || items.some(it => it.sourceName === slot.slotScene))
            .map(slot => ({
                slotId: slot.id,
                sourceName: slot.selectedSource,
                ...(slot.emptyMode === 'standby' ? { emptyMode: 'standby' } : {}),
                audioMuted: Boolean(slot.audioMuted)
            }));
    }

    async function saveCurrentLayoutSnapshot(name, existingId = null) {
        if (!name || !currentScene) return;
        const prevLayout = (studioState?.layouts || []).find(layout => layout.id === existingId);
        const recallSlots = prevLayout
            ? prevLayout.recallSlots !== false
            : ($('ol-layout-recall-slots')?.checked !== false);
        const layoutItems = items.map(it => {
            const prevItem = prevLayout?.items?.find(saved => matchesLayoutItem(saved, it, currentScene));
            const shouldSaveBrowserSize = isBrowserSource(it) && (isBrowserReflowEnabled(it.sourceName) || Boolean(it._pendingBrowserSize) || Boolean(prevItem?.browserSize));
            const browserSize = shouldSaveBrowserSize
                ? (it._pendingBrowserSize
                    ? { ...it._pendingBrowserSize }
                    : {
                        width: Math.max(16, Math.min(8192, Math.round(Number(it.transform?.sourceWidth) || it.rect.width || 1920))),
                        height: Math.max(16, Math.min(8192, Math.round(Number(it.transform?.sourceHeight) || it.rect.height || 1080)))
                    })
                : null;
            return {
                sourceName: it.sourceName,
                sceneItemId: it.sceneItemId,
                containerName: it.containerName || currentScene,
                visible: it.visible,
                transform: getStagedWritableTransform(it),
                ...(browserSize ? { browserSize } : {}),
                aspect: it.aspect || studioState?.sources?.[it.sourceName] || null,
                itemTransition: (() => {
                    const previous = prevItem?.itemTransition;
                    if (previous?.scope === 'layout') return previous;
                    const tr = it.itemTransition || studioState?.itemTransitions?.[`${currentScene}::${it.sourceName}`];
                    return tr && tr.scope === 'layout' ? tr : null;
                })()
            };
        });
        const res = await api('/api/obs-layout/layouts', {
            method: 'POST',
            body: JSON.stringify({
                ...(existingId ? { id: existingId } : {}),
                name,
                sceneName: currentScene,
                durationMs: Number($('ol-trans-dur')?.value) || 450,
                transitionType: $('ol-trans-type')?.value || 'move',
                pathType: $('ol-path-type')?.value || 'direct',
                pathCurve: (Number($('ol-path-curve')?.value) || 28) / 100,
                pathControlPoint: $('ol-path-type')?.value === 'custom' ? customControlPoint : null,
                easing: $('ol-easing')?.value || 'ease-in-out',
                items: layoutItems,
                recallSlots,
                slotSelections: recallSlots ? captureCurrentSlotSelections() : []
            })
        });
        studioState = { ...studioState, ...res.state };
        renderLayoutsList();
        renderInspector();
        return res;
    }

    // Saved Layout Snapshots (Save Points)
    const saveLayoutFromInput = async () => {
        const name = $('ol-layout-name').value.trim();
        if (!name || !currentScene) return;
        try {
            await saveCurrentLayoutSnapshot(name);
            $('ol-layout-name').value = '';
            showNotice(`Saved layout snapshot "${name}"`);
        } catch (err) {
            showNotice(err.message);
        }
    };
    $('ol-btn-save-layout').addEventListener('click', saveLayoutFromInput);
    $('ol-layout-recall-slots')?.addEventListener('change', () => {
        try { localStorage.setItem(RECALL_SLOTS_STORAGE_KEY, $('ol-layout-recall-slots').checked ? '1' : '0'); } catch { /* ignore */ }
    });
    $('ol-layout-name')?.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
            e.preventDefault();
            void saveLayoutFromInput();
        }
    });
    document.addEventListener('click', e => {
        document.querySelectorAll('.ol-layout-more[open]').forEach(details => {
            if (!details.contains(e.target)) details.open = false;
        });
    });

    $('ol-layout-list')?.addEventListener('click', async e => {
        const moreDetails = e.target.closest('.ol-layout-more');
        if (moreDetails && e.target.closest('.ol-layout-more-menu button')) {
            moreDetails.open = false;
        }
        const applyBtn = e.target.closest('[data-apply-layout]');
        if (applyBtn) {
            const id = applyBtn.dataset.applyLayout;
            const layout = (studioState?.layouts || []).find(l => l.id === id);
            if (layout?.items.some(item => hasCanvasEntrance(item.itemTransition)) && studioState?.features?.canvasEdgeAnimations !== true) {
                showNotice('Restart StreamPulse to load canvas-edge animation support before applying this layout.');
                return;
            }
            const payload = {
                id,
                durationMs: Number($('ol-trans-dur')?.value),
                transitionType: $('ol-trans-type')?.value || 'move',
                pathType: $('ol-path-type')?.value || 'direct',
                pathCurve: (Number($('ol-path-curve')?.value) || 28) / 100,
                easing: $('ol-easing')?.value || 'ease-in-out'
            };
            openConfirmModal({
                title: `Apply "${layout?.name || "Layout"}" to Live OBS?`,
                desc: `This will animate "${currentScene}" in live OBS using your current transition settings.`,
                lines: [
                    `Transition: ${payload.transitionType} · Path: ${payload.pathType}`,
                    `Duration: ${payload.durationMs}ms · Easing: ${payload.easing}`
                ],
                okLabel: "Confirm & Apply to OBS",
                onConfirm: async () => {
                    try {
                        await api('/api/obs-layout/layouts/apply', {
                            method: 'POST',
                            body: JSON.stringify(payload)
                        });
                        activeLayoutId = id;
                        showNotice(`Applied layout "${layout?.name || id}" (${payload.transitionType} · ${payload.pathType} · ${payload.durationMs}ms)`);
                        await loadScene(currentScene, { preserveHistory: true, historyLabel: `Layout: ${layout?.name || id}` });
                    } catch (err) {
                        showNotice(err.message);
                    }
                }
            });
            return;
        }
        const prevBtn = e.target.closest('[data-preview-layout]');
        if (prevBtn) {
            sourceStatesStudio?.stopPreview();
            stopPreviewPlayback();
            const id = prevBtn.dataset.previewLayout;
            previewLayoutId = previewLayoutId === id ? null : id;
            if (previewLayoutId) switchInspectorTab('motion');
            const layout = (studioState?.layouts || []).find(l => l.id === previewLayoutId);
            if (layout) {
                if ($('ol-trans-type') && layout.transitionType) $('ol-trans-type').value = layout.transitionType;
                if ($('ol-path-type') && layout.pathType) $('ol-path-type').value = layout.pathType;
                if ($('ol-easing') && layout.easing) $('ol-easing').value = layout.easing;
                if ($('ol-trans-dur') && layout.durationMs !== undefined) $('ol-trans-dur').value = String(layout.durationMs);
                if (layout.pathControlPoint) customControlPoint = { ...layout.pathControlPoint };
                if ($('ol-curve-wrap')) $('ol-curve-wrap').hidden = (layout.pathType === 'direct' || layout.pathType === 'custom');
            }
            renderLayoutsList();
            renderCanvas();
            return;
        }
        const updateBtn = e.target.closest('[data-update-layout]');
        if (updateBtn) {
            const layout = (studioState?.layouts || []).find(l => l.id === updateBtn.dataset.updateLayout);
            if (layout) {
                try {
                    await saveCurrentLayoutSnapshot(layout.name, layout.id);
                    showNotice(`Updated layout "${layout.name}" with current scene state`);
                } catch (err) {
                    showNotice(err.message);
                }
            }
            return;
        }
        const variantsBtn = e.target.closest('[data-layout-variants]');
        if (variantsBtn) {
            const layout = (studioState?.layouts || []).find(l => l.id === variantsBtn.dataset.layoutVariants);
            if (layout) openLayoutOverlayVariantsModal(layout);
            return;
        }
        const toggleSlotsBtn = e.target.closest('[data-toggle-layout-slots]');
        if (toggleSlotsBtn) {
            const layout = (studioState?.layouts || []).find(l => l.id === toggleSlotsBtn.dataset.toggleLayoutSlots);
            if (layout) {
                const currentlyRecalling = layout.recallSlots !== false && Array.isArray(layout.slotSelections) && layout.slotSelections.length > 0;
                const nextRecall = !currentlyRecalling;
                const nextSelections = nextRecall
                    ? (layout.slotSelections?.length ? layout.slotSelections : captureCurrentSlotSelections())
                    : [];
                try {
                    const res = await api('/api/obs-layout/layouts', {
                        method: 'POST',
                        body: JSON.stringify({
                            ...layout,
                            recallSlots: nextRecall,
                            slotSelections: nextSelections
                        })
                    });
                    studioState = { ...studioState, ...res.state };
                    renderLayoutsList();
                    showNotice(nextRecall
                        ? `"${layout.name}" will now recall ${nextSelections.length} Source Slot selection${nextSelections.length === 1 ? '' : 's'} when applied.`
                        : `"${layout.name}" will leave Source Slots unchanged when applied.`);
                } catch (err) {
                    showNotice(err.message);
                }
            }
            return;
        }
        const cloneBtn = e.target.closest('[data-clone-layout]');
        if (cloneBtn) {
            const layout = (studioState?.layouts || []).find(l => l.id === cloneBtn.dataset.cloneLayout);
            if (layout) {
                try {
                    const clone = { ...layout, id: undefined, name: `${layout.name} (Copy)` };
                    const res = await api('/api/obs-layout/layouts', {
                        method: 'POST',
                        body: JSON.stringify(clone)
                    });
                    studioState = { ...studioState, ...res.state };
                    renderLayoutsList();
                    showNotice(`Cloned "${layout.name}"`);
                } catch (err) {
                    showNotice(err.message);
                }
            }
            return;
        }
        const copyBtn = e.target.closest('[data-copy-layout]');
        if (copyBtn) {
            const url = `${window.location.origin}/api/obs-layout/layouts/apply?id=${encodeURIComponent(copyBtn.dataset.copyLayout)}`;
            navigator.clipboard?.writeText(url);
            showNotice('Copied Bitfocus Companion layout trigger URL.');
            return;
        }
        const delBtn = e.target.closest('[data-del-layout]');
        if (delBtn) {
            const layout = (studioState?.layouts || []).find(l => l.id === delBtn.dataset.delLayout);
            if (layout) openDeleteLayoutModal(layout);
        }
    });

    // Staged Pending Changes Bar & Confirm Modal handlers
    $('ol-btn-apply-pending')?.addEventListener('click', () => {
        if (applyingPending) return;
        const changes = items.filter(item => pendingItemIds.has(item.sceneItemId)).map(item => ({
            item,
            snapshot: {
                sceneName: currentScene, containerName: item.containerName || currentScene,
                patch: getStagedWritableTransform(item), rect: { ...item.rect }, transform: { ...item.transform },
                revision: item._syncRevision || 0, force: true, refreshBackdrop: true,
                ...(item._pendingBrowserSize ? { browserSize: { ...item._pendingBrowserSize } } : {}),
                ...(item.visible !== item._origVisible ? { visible: item.visible } : {}),
                ...(item.locked !== item._origLocked ? { locked: item.locked } : {})
            }
        }));
        if (!changes.length) return;
        const names = changes.map(({ item, snapshot }) => `${item.sourceName} (${Math.round(snapshot.rect.left)}, ${Math.round(snapshot.rect.top)} · ${Math.round(snapshot.rect.width)}×${Math.round(snapshot.rect.height)}${snapshot.browserSize ? ` · Browser ${snapshot.browserSize.width}×${snapshot.browserSize.height}` : ''})`);
        openConfirmModal({
            title: `Apply ${names.length} Staged Change${names.length === 1 ? "" : "s"} to OBS?`,
            desc: `Push these staged transforms to live OBS scene "${currentScene}".`,
            lines: names,
            okLabel: "Confirm & Apply to OBS",
            onConfirm: () => applyPendingChangesToObs(changes)
        });
    });

    $('ol-btn-discard-pending')?.addEventListener('click', () => {
        for (const it of items) {
            if (!pendingItemIds.has(it.sceneItemId)) continue;
            if (it._origRect) it.rect = { ...it._origRect };
            if (it._origTransform) it.transform = { ...it._origTransform };
            if (it._origVisible !== undefined) it.visible = it._origVisible;
            if (it._origLocked !== undefined) it.locked = it._origLocked;
            delete it._pendingBrowserSize;
        }
        pendingItemIds.clear();
        pendingErrors.clear();
        updatePendingBar();
        renderLayers();
        renderInspector();
        renderCanvas();
        showNotice("Discarded staged draft changes.");
    });

    modals.bindModalEvents();

    if (typeof ResizeObserver === 'function' && $('ol-stage-wrap')) {
        stageObserver = new ResizeObserver(() => layoutCanvas());
        stageObserver.observe($('ol-stage-wrap'));
        window.addEventListener('pagehide', event => {
            stageObserver?.disconnect();
            if (backdropRefreshTimer) clearTimeout(backdropRefreshTimer);
            if (liveSyncTimer) clearTimeout(liveSyncTimer);
            liveSyncTimer = null;
            if (cpRenderFrame !== null) cancelAnimationFrame(cpRenderFrame);
            cpRenderFrame = null; cpDragState = null;
            window.removeEventListener('pointermove', onCpPointerMove);
            window.removeEventListener('pointerup', onCpPointerUp);
            scenePlayback.pause();
            if (!event.persisted) { scenePlayback.dispose(); layoutDirections.dispose(); }
        });
        window.addEventListener('pageshow', event => { if (event.persisted) { stageObserver?.observe($('ol-stage-wrap')); layoutCanvas(); } });
    }
}

// Restore persisted Live Sync & Confirm Apply preferences
(() => {
    try {
        const savedConfirm = localStorage.getItem(CONFIRM_STORAGE_KEY);
        if (savedConfirm !== null && $('ol-confirm-apply')) $('ol-confirm-apply').checked = savedConfirm === '1';
        const savedLive = localStorage.getItem(LIVESYNC_STORAGE_KEY);
        if (savedLive !== null && $('ol-live-sync')) $('ol-live-sync').checked = savedLive === '1';
        const savedIgnoreLocks = localStorage.getItem(IGNORE_LOCKS_STORAGE_KEY);
        if (savedIgnoreLocks !== null && $('ol-ignore-locks')) $('ol-ignore-locks').checked = savedIgnoreLocks === '1';
        const savedRecallSlots = localStorage.getItem(RECALL_SLOTS_STORAGE_KEY);
        if (savedRecallSlots !== null && $('ol-layout-recall-slots')) $('ol-layout-recall-slots').checked = savedRecallSlots === '1';
        const savedLockAspect = localStorage.getItem(LOCK_ASPECT_STORAGE_KEY);
        lockAspectRatio = savedLockAspect === null ? true : savedLockAspect === '1';
        const lockBtn = $('ol-lock-aspect');
        if (lockBtn) {
            lockBtn.classList.toggle('is-locked', lockAspectRatio);
            lockBtn.setAttribute('aria-pressed', String(lockAspectRatio));
            lockBtn.title = lockAspectRatio
                ? 'Aspect ratio locked — hold Shift while dragging a handle to temporarily free-resize'
                : 'Aspect ratio unlocked — hold Shift while dragging a handle to scale proportionally';
        }
        $('ol-confirm-apply').disabled = Boolean($('ol-live-sync')?.checked);
        renderLiveSyncState();
    } catch { /* ignore */ }
})();
sourceStatesStudio = createSourceStatesStudio({
    api,
    notice: showNotice,
    confirm: openConfirmModal,
    isLive: () => Boolean($('ol-live-sync')?.checked),
    selectTarget: async state => {
        if (state.sceneName !== currentScene) {
            if (pendingItemIds.size) { showNotice('Apply or discard staged scene changes before opening a state in another scene.'); return false; }
            await loadScene(state.sceneName);
            $('ol-scene-select').value = currentScene;
            if (currentScene !== state.sceneName) return false;
        }
        const item = items.find(candidate => candidate.sceneItemId === state.sceneItemId && candidate.sourceName === state.sourceName && (candidate.containerName || currentScene) === (state.containerName || state.sceneName));
        if (!item) { showNotice('This state’s target is unavailable. Use All scene sources to rebind it to an existing layer.'); return false; }
        selectedItemId = item.sceneItemId;
        renderLayers(); renderInspector(); renderCanvas();
        return true;
    },
    showObservedPose: applied => {
        const item = getSelectedItem();
        const observed = applied?.sceneName === currentScene
            ? items.find(candidate => candidate.sceneItemId === applied.sceneItemId && candidate.sourceName === applied.sourceName && (candidate.containerName || currentScene) === (applied.containerName || applied.sceneName))
            : item;
        sourceStatePreview = observed ? {
            sceneItemId: observed.sceneItemId, ...observed._origRect,
            rotation: observed._origTransform?.rotation || 0, visible: observed._origVisible,
            opacity: observed._origVisible ? 1 : 0
        } : null;
        renderCanvas();
        return item ? { transform: { ...item._origTransform }, visible: item._origVisible } : null;
    },
    rectToTransform: (transform, rect) => rectToObsPatch({ transform }, rect),
    acknowledgePose: body => {
        if (body.sceneName !== currentScene) return;
        const item = items.find(candidate => candidate.sceneItemId === body.sceneItemId && candidate.sourceName === body.sourceName && (candidate.containerName || currentScene) === (body.containerName || body.sceneName));
        if (!item) return;
        const transform = {
            ...item._origTransform,
            ...body.transform,
            ...(body.browserSize ? { sourceWidth: body.browserSize.width, sourceHeight: body.browserSize.height } : {})
        };
        const rect = getSavedItemTargetRect(item, { transform });
        item._origTransform = transform;
        item._origRect = rect;
        if (typeof body.visible === 'boolean') item._origVisible = body.visible;
        if (!pendingItemIds.has(item.sceneItemId)) {
            item.transform = { ...transform };
            item.rect = { ...rect };
            item.visible = item._origVisible;
        }
        if (!sourceStatesStudio?.editing) { renderLayers(); renderInspector(); renderCanvas(); }
    },
    getContext: () => ({ sceneName: currentScene, item: getSelectedItem() }),
    getSourceAspect: sourceName => studioState?.sources?.[sourceName] || null,
    isBrowserReflowEnabled,
    getCanvas: () => ({ element: $('ol-canvas'), width: baseWidth, height: baseHeight, scale: canvasScale }),
    refreshCanvas: renderCanvas,
    onEditorOpen: () => {
        stopPreviewPlayback();
        previewAnimPositions = null;
        previewLayoutId = null;
        switchLeftTab('states');
        renderLayoutsList();
        updatePendingBar();
    },
    onEditorClose: updatePendingBar,
    captureTransform: getStagedWritableTransform,
    getTargetRect: (item, transform) => getSavedItemTargetRect(item, { transform }),
    easing: evalLocalEasing,
    path: evalLocalPathPoint,
    setPreview: preview => {
        if (!preview && !sourceStatePreview) return;
        if (preview && !sourceStatePreview) {
            stopPreviewPlayback();
            previewAnimPositions = null;
            previewLayoutId = null;
            renderLayoutsList();
        }
        const previous = sourceStatePreview;
        sourceStatePreview = preview;
        const box = preview && $('ol-canvas')?.querySelector(`[data-id="${Number(preview.sceneItemId)}"]`);
        if (!preview || !previous || !box) {
            renderCanvas();
            return;
        }
        updatePreviewItem(getSelectedItem(), preview);
    }
});
sourceSlotsStudio = createSourceSlotsStudio({
    api,
    notice: showNotice,
    confirm: openConfirmModal,
    getContext: () => ({ sceneName: currentScene, item: getSelectedItem() }),
    getState: () => studioState || { sourceSlots: [], sourcePools: [], sourceSlotPresets: [] },
    setState: next => {
        studioState = { ...studioState, ...next };
        renderLayoutsList();
        renderInspector();
        sourceSlotsManager?.render();
    },
    refreshScene: () => loadScene(currentScene, { preserveHistory: true }),
    refreshBackdrop: () => { if ($('ol-show-backdrop')?.checked) scheduleBackdropRefresh(160); },
    getCanvasSize: () => ({ width: baseWidth, height: baseHeight }),
    openSlotsManager: () => switchTopTab('slots')
});
sourceSlotsManager = createSourceSlotsManager({
    api,
    notice: showNotice,
    confirm: openConfirmModal,
    getContext: () => ({ sceneName: currentScene, item: getSelectedItem() }),
    getState: () => studioState || { sourceSlots: [], sourcePools: [], sourceSlotPresets: [] },
    setState: next => {
        studioState = { ...studioState, ...next };
        renderLayoutsList();
        renderInspector();
        sourceSlotsStudio?.render();
        sourceSlotsManager?.render();
    },
    refreshScene: () => loadScene(currentScene, { preserveHistory: true }),
    getCanvasSize: () => ({ width: baseWidth, height: baseHeight }),
    inspectSlotOnStage: async (sceneName, sourceName) => {
        switchTopTab('stage');
        if (sceneName && sceneName !== currentScene) {
            await loadScene(sceneName);
            if ($('ol-scene-select')) $('ol-scene-select').value = currentScene;
        }
        const match = items.find(it => it.sourceName === sourceName);
        if (match) {
            selectedItemId = match.sceneItemId;
            renderLayers();
            renderInspector();
            renderCanvas();
            switchInspectorTab('transform');
        }
    }
});
async function openLayoutOverlayVariantsModal(layout) {
    let overlays = [];
    try {
        const res = await fetch('/api/custom-overlays', { cache: 'no-store' });
        const list = res.ok ? await res.json() : [];
        overlays = (Array.isArray(list) ? list : []).filter(o => o?.variants?.enabled && Array.isArray(o.variants.items) && o.variants.items.length > 0);
    } catch {
        overlays = [];
    }

    const existing = $('ol-variants-modal');
    if (existing) existing.remove();

    let draft = (Array.isArray(layout.overlayVariants) ? layout.overlayVariants : []).map(b => ({ ...b }));
    const overlayById = new Map(overlays.map(o => [o.id, o]));

    const backdrop = document.createElement('div');
    backdrop.id = 'ol-variants-modal';
    backdrop.className = 'modal-backdrop open';
    backdrop.style.cssText = 'position:fixed;inset:0;z-index:1200;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.62);padding:16px;';

    const renderBody = () => {
        const boundIds = new Set(draft.map(b => b.overlayId));
        const available = overlays.filter(o => !boundIds.has(o.id));
        const rowsHtml = draft.length
            ? draft.map((b, i) => {
                const ov = overlayById.get(b.overlayId);
                const vItems = ov?.variants?.items || [{ id: b.variantId, name: b.variantId }];
                return `<div style="display:grid;grid-template-columns:1fr 140px 100px auto;gap:8px;align-items:center;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--bg-inset);">
                    <div style="min-width:0;">
                        <div style="font-weight:600;font-size:13px;">${esc(ov?.name || b.overlayId)}</div>
                        <div style="font-size:11px;color:var(--text-muted);">${esc(b.overlayId)}</div>
                    </div>
                    <select class="form-input" data-ov-var-idx="${i}" aria-label="Target variant">
                        ${vItems.map(v => `<option value="${esc(v.id)}"${v.id === b.variantId ? ' selected' : ''}>${esc(v.name)}</option>`).join('')}
                    </select>
                    <input type="number" class="form-input" data-ov-ms-idx="${i}" min="0" max="5000" step="20" placeholder="Inherit" title="Override morph duration in ms (blank = inherit layout duration)" value="${b.transitionMs ?? ''}">
                    <button type="button" class="btn btn-secondary btn-sm" data-ov-rm-idx="${i}" title="Remove binding">Remove</button>
                </div>`;
            }).join('')
            : '<div style="font-size:12px;color:var(--text-muted);padding:10px 0;">No Custom Overlay variants bound to this layout yet.</div>';

        backdrop.innerHTML = `<div class="modal-card" style="width:min(620px,100%);max-height:85vh;overflow:auto;background:var(--bg-card);border:1px solid var(--border);border-radius:12px;padding:18px;display:flex;flex-direction:column;gap:14px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;">
                <div>
                    <h3 style="margin:0;font-size:16px;">Overlay Variants — ${esc(layout.name)}</h3>
                    <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">Automatically morph Custom Overlay layout variants in sync with this OBS Layout transition.</div>
                </div>
                <button type="button" class="btn btn-secondary btn-sm" id="ol-vm-close">Close</button>
            </div>
            <div style="display:flex;flex-direction:column;gap:8px;">${rowsHtml}</div>
            ${available.length ? `<div style="display:flex;gap:8px;align-items:center;padding-top:4px;border-top:1px solid var(--border);">
                <select id="ol-vm-add-ov" class="form-input" style="flex:1;">
                    ${available.map(o => `<option value="${esc(o.id)}">${esc(o.name)} (${o.variants.items.length} variants)</option>`).join('')}
                </select>
                <button type="button" class="btn btn-secondary btn-sm" id="ol-vm-add-btn">+ Add Overlay</button>
            </div>` : (overlays.length ? '' : '<div style="font-size:12px;color:var(--text-muted);padding:8px 10px;border:1px dashed var(--border);border-radius:8px;">No Custom Overlays have Layout Variants enabled yet. Open a Custom Overlay in the editor and turn on <strong>Layout Variants</strong> in the Pages panel.</div>')}
            <div style="display:flex;justify-content:flex-end;gap:8px;padding-top:6px;border-top:1px solid var(--border);">
                <button type="button" class="btn btn-secondary btn-sm" id="ol-vm-cancel">Cancel</button>
                <button type="button" class="btn btn-primary btn-sm" id="ol-vm-save">Save Bindings</button>
            </div>
        </div>`;
    };

    renderBody();
    document.body.appendChild(backdrop);

    backdrop.addEventListener('change', e => {
        if (e.target.dataset.ovVarIdx !== undefined) {
            const idx = Number(e.target.dataset.ovVarIdx);
            if (draft[idx]) draft[idx].variantId = e.target.value;
        } else if (e.target.dataset.ovMsIdx !== undefined) {
            const idx = Number(e.target.dataset.ovMsIdx);
            if (draft[idx]) {
                const raw = e.target.value.trim();
                if (raw === '') delete draft[idx].transitionMs;
                else draft[idx].transitionMs = Math.max(0, Math.min(5000, Math.round(Number(raw) || 0)));
            }
        }
    });

    backdrop.addEventListener('click', async e => {
        if (e.target === backdrop || e.target.id === 'ol-vm-close' || e.target.id === 'ol-vm-cancel') {
            backdrop.remove();
            return;
        }
        if (e.target.dataset.ovRmIdx !== undefined) {
            draft.splice(Number(e.target.dataset.ovRmIdx), 1);
            renderBody();
            return;
        }
        if (e.target.id === 'ol-vm-add-btn') {
            const ovId = backdrop.querySelector('#ol-vm-add-ov')?.value;
            const ov = overlayById.get(ovId);
            if (ov) {
                draft.push({ overlayId: ov.id, variantId: ov.variants.items[0]?.id || 'default' });
                renderBody();
            }
            return;
        }
        if (e.target.id === 'ol-vm-save') {
            try {
                const res = await api(`/api/obs-layout/layouts/${encodeURIComponent(layout.id)}/overlay-variants`, {
                    method: 'POST',
                    body: JSON.stringify({ overlayVariants: draft })
                });
                studioState = { ...studioState, ...res.state };
                renderLayoutsList();
                backdrop.remove();
                showNotice(`Saved ${draft.length} overlay variant binding${draft.length === 1 ? '' : 's'} for "${layout.name}"`);
            } catch (err) {
                showNotice(err.message);
            }
        }
    });
}

bindEvents();
switchTopTab((() => { try { return localStorage.getItem(TAB_STORAGE_KEY); } catch { return 'stage'; } })());
switchInspectorTab((() => { try { return localStorage.getItem(INSP_STORAGE_KEY); } catch { return 'transform'; } })());
switchLeftTab((() => { try { return localStorage.getItem(LEFT_TAB_STORAGE_KEY); } catch { return 'layers'; } })());
loadAll();
