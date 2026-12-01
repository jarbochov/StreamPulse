import { createSourceStatesStudio } from './obs-layout-states.js';
import { bindLayerReordering } from './obs-layout-layers.js';
import { createMotionPlayback, renderMotionPaths } from './obs-layout-motion-view.js';
import { createLiveTransformSync } from './obs-layout-live-sync.js';
import { createPreviewFocus } from './obs-layout-preview-focus.js';
import { createLayoutEntrances, matchesLayoutItem, hasCanvasEntrance, canvasEdgeRect } from './obs-layout-entrances.js';
import { createCanvasDistances } from './obs-layout-distances.js';
import { snapCanvasRect } from './obs-layout-pixels.js';
import { createSourceSlotsStudio } from './obs-layout-slots.js';
import { createSourceSlotsManager } from './obs-layout-slots-manager.js';

const ANCHOR_RATIOS = {
    tl: [0, 0], tc: [0.5, 0], tr: [1, 0],
    ml: [0, 0.5], c: [0.5, 0.5], mr: [1, 0.5],
    bl: [0, 1], bc: [0.5, 1], br: [1, 1]
};

const SVG_EYE_ON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
const SVG_EYE_OFF = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
const SVG_LOCK_ON = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
const SVG_LOCK_OFF = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>';
const SVG_GRIP = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="8" cy="5" r="2"/><circle cx="16" cy="5" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="19" r="2"/><circle cx="16" cy="19" r="2"/></svg>';

const TAB_STORAGE_KEY = 'sp_obs_layout_top_tab';
const INSP_STORAGE_KEY = 'sp_obs_layout_insp_tab';
const LEFT_TAB_STORAGE_KEY = 'sp_obs_layout_left_tab';
const SCENE_STORAGE_KEY = 'sp_obs_layout_scene';
const CONFIRM_STORAGE_KEY = 'sp_obs_layout_confirm_apply';
const LIVESYNC_STORAGE_KEY = 'sp_obs_layout_live_sync';
const MAX_HISTORY = 40;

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
let pendingDeleteLayoutId = null;
let pendingConfirmAction = null;
let confirmReturnFocus = null;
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
        const observed = sourceStatesStudio?.editing ? { ...item._origRect, rotation: item._origTransform?.rotation || 0 } : null;
        const preview = state || layoutEntrances.previewFor(item) || previewAnimPositions?.[item.sceneItemId] || observed;
        return { rect: preview || item.rect, rotation: preview?.rotation ?? item.transform?.rotation ?? 0 };
    }
});

function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, ch => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
}

function openDeleteLayoutModal(layout) {
    if (!layout) return;
    pendingDeleteLayoutId = layout.id;
    const modal = $('ol-delete-modal');
    const title = $('ol-delete-modal-title');
    const desc = $('ol-delete-modal-desc');
    if (title) title.textContent = `Delete "${layout.name}"?`;
    if (desc) {
        const sceneInfo = layout.sceneName ? ` in scene "${layout.sceneName}"` : "";
        desc.textContent = `Permanently delete saved layout "${layout.name}"${sceneInfo}? Its saved positions, custom motion paths, and any Bitfocus Companion trigger using its ID will be removed.`;
    }
    if (modal) modal.hidden = false;
    $('ol-delete-cancel')?.focus();
}

function closeDeleteLayoutModal() {
    pendingDeleteLayoutId = null;
    const modal = $('ol-delete-modal');
    if (modal) modal.hidden = true;
}

function openConfirmModal({ title, desc, lines = [], okLabel = "Confirm & Apply", onConfirm }) {
    if ($('ol-live-sync')?.checked || !$('ol-confirm-apply')?.checked) {
        void runConfirmedAction(onConfirm);
        return;
    }
    confirmReturnFocus = document.activeElement;
    pendingConfirmAction = onConfirm || null;
    if ($('ol-confirm-modal-title')) $('ol-confirm-modal-title').textContent = title || "Confirm Changes to OBS?";
    if ($('ol-confirm-modal-desc')) $('ol-confirm-modal-desc').textContent = desc || "Review the changes below before applying to live OBS.";
    if ($('ol-confirm-ok')) $('ol-confirm-ok').textContent = okLabel;
    const ul = $('ol-confirm-modal-list');
    if (ul) {
        ul.innerHTML = lines.map(l => `<li>${esc(l)}</li>`).join("");
        ul.hidden = lines.length === 0;
    }
    const modal = $('ol-confirm-modal');
    if (modal) modal.hidden = false;
    $('ol-pane-stage').inert = true;
    $('ol-pane-setup').inert = true;
    $('ol-confirm-ok')?.focus();
}

function closeConfirmModal() {
    pendingConfirmAction = null;
    const modal = $('ol-confirm-modal');
    if (modal) modal.hidden = true;
    $('ol-pane-stage').inert = false;
    $('ol-pane-setup').inert = false;
    if (confirmReturnFocus?.isConnected) confirmReturnFocus.focus();
    confirmReturnFocus = null;
}

async function runConfirmedAction(action) {
    try { await action?.(); }
    catch (error) { showNotice(`OBS apply error: ${error.message}. Your staged edits have not been discarded.`); }
}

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

function showNotice(msg) {
    const el = $('ol-notice');
    if (!el) return;
    el.textContent = msg;
    const status = $('ol-context-status');
    if (!status) return;
    const text = String(msg).toLowerCase();
    status.classList.remove('is-error', 'is-warning', 'is-success');
    if (/error|failed|could not|cannot|unavailable/.test(text)) status.classList.add('is-error');
    else if (/staged|warning|local|preview|pending|unchanged|locked/.test(text)) status.classList.add('is-warning');
    else if (/applied|saved|synced|updated|restored|discarded/.test(text)) status.classList.add('is-success');
}

async function api(url, opts = {}) {
    const res = await fetch(url, {
        headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
        ...opts
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status });
    return data;
}

function getSelectedItem() {
    return items.find(i => i.sceneItemId === selectedItemId) || null;
}

function computeScaledBorderBoxes(item, rect = item?.rect) {
    const orig = item?._borderBaseRect || item?._origRect;
    if (!item?.hasBorderFilter || !item.borderOuterRect || !orig) {
        return { outer: null, content: null };
    }
    const rx = rect.width / Math.max(1, orig.width);
    const ry = rect.height / Math.max(1, orig.height);
    const mapBox = b => ({
        left: rect.left + (b.left - orig.left) * rx,
        top: rect.top + (b.top - orig.top) * ry,
        width: Math.max(2, b.width * rx),
        height: Math.max(2, b.height * ry)
    });
    return {
        outer: mapBox(item.borderOuterRect),
        content: item.contentRect ? mapBox(item.contentRect) : null
    };
}

function getEffectiveSnapBox(item, rect) {
    const boxes = computeScaledBorderBoxes(item, rect);
    if (boxes.outer) {
        return {
            left: boxes.outer.left,
            top: boxes.outer.top,
            right: boxes.outer.left + boxes.outer.width,
            bottom: boxes.outer.top + boxes.outer.height,
            insetLeft: boxes.outer.left - rect.left,
            insetTop: boxes.outer.top - rect.top,
            insetRight: (rect.left + rect.width) - (boxes.outer.left + boxes.outer.width),
            insetBottom: (rect.top + rect.height) - (boxes.outer.top + boxes.outer.height)
        };
    }
    return {
        left: rect.left,
        top: rect.top,
        right: rect.left + rect.width,
        bottom: rect.top + rect.height,
        insetLeft: 0,
        insetTop: 0,
        insetRight: 0,
        insetBottom: 0
    };
}

function rectToObsPatch(item, rect) {
    const tx = item.transform || {};
    const sw = Math.max(1, Number(tx.sourceWidth) || 1920);
    const sh = Math.max(1, Number(tx.sourceHeight) || 1080);
    const effW = Math.max(1, sw - (Number(tx.cropLeft) || 0) - (Number(tx.cropRight) || 0));
    const effH = Math.max(1, sh - (Number(tx.cropTop) || 0) - (Number(tx.cropBottom) || 0));
    const bits = Number.isFinite(Number(tx.alignment)) ? Number(tx.alignment) : 5;
    const ax = (bits & 1) ? 0 : (bits & 2) ? 1 : 0.5;
    const ay = (bits & 4) ? 0 : (bits & 8) ? 1 : 0.5;
    const hasBounds = String(tx.boundsType || 'OBS_BOUNDS_NONE') !== 'OBS_BOUNDS_NONE' && Number(tx.boundsWidth) > 0 && Number(tx.boundsHeight) > 0;
    const patch = {
        positionX: Number((rect.left + ax * rect.width).toFixed(3)),
        positionY: Number((rect.top + ay * rect.height).toFixed(3))
    };
    if (hasBounds) {
        patch.boundsWidth = Number(Math.max(8, rect.width).toFixed(3));
        patch.boundsHeight = Number(Math.max(8, rect.height).toFixed(3));
    } else {
        const signX = (Number(tx.scaleX) || 1) < 0 ? -1 : 1;
        const signY = (Number(tx.scaleY) || 1) < 0 ? -1 : 1;
        patch.scaleX = signX * (rect.width / effW);
        patch.scaleY = signY * (rect.height / effH);
    }
    if (Number.isFinite(Number(rect.rotation))) {
        patch.rotation = Number(Number(rect.rotation).toFixed(2));
    }
    return patch;
}

const WRITABLE_TRANSFORM_FIELDS = [
    'positionX', 'positionY', 'scaleX', 'scaleY', 'rotation', 'alignment',
    'boundsType', 'boundsAlignment', 'boundsWidth', 'boundsHeight', 'cropToBounds',
    'cropLeft', 'cropRight', 'cropTop', 'cropBottom'
];

function getStagedWritableTransform(item) {
    const transform = Object.fromEntries(WRITABLE_TRANSFORM_FIELDS
        .filter(key => item.transform?.[key] !== undefined)
        .map(key => [key, item.transform[key]]));
    const original = item._origRect;
    const rect = item.rect;
    if (!original || !rect) return transform;
    const moved = rect.left !== original.left || rect.top !== original.top;
    const resized = rect.width !== original.width || rect.height !== original.height;
    if (moved || resized) {
        const patch = rectToObsPatch(item, rect);
        transform.positionX = patch.positionX;
        transform.positionY = patch.positionY;
        if (resized) {
            for (const key of ['scaleX', 'scaleY', 'boundsWidth', 'boundsHeight']) {
                if (patch[key] !== undefined) transform[key] = patch[key];
            }
        }
    }
    return transform;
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
        if (typeof snapshot.visible === 'boolean') item._origVisible = snapshot.visible;
        if (typeof snapshot.locked === 'boolean') item._origLocked = snapshot.locked;
        if (snapshot.sceneName !== currentScene || !items.includes(item)) return;
        const unchanged = Object.keys(snapshot.rect).every(key => item.rect[key] === snapshot.rect[key]) &&
            WRITABLE_TRANSFORM_FIELDS.every(key => item.transform[key] === item._origTransform[key]) &&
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

async function pushTransformNow(item, extraPatch = {}, { refreshBackdrop = false, force = false, includeItemState = false } = {}) {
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
    return syncTransform(item, {
        sceneName: currentScene, containerName: item.containerName || currentScene,
        patch: { ...getStagedWritableTransform(item), ...extraPatch },
        rect: { ...item.rect }, transform: { ...item.transform }, revision, refreshBackdrop, force,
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
    const availW = Math.max(260, wrap.clientWidth - pad);
    const availH = Math.max(200, wrap.clientHeight - pad);
    canvasScale = Math.min(availW / baseWidth, availH / baseHeight);
    canvas.style.width = `${Math.round(baseWidth * canvasScale)}px`;
    canvas.style.height = `${Math.round(baseHeight * canvasScale)}px`;
    $('ol-readout').textContent = `${baseWidth}×${baseHeight} (${Math.round(canvasScale * 100)}%)`;
    renderCanvas();
}

function evalLocalEasing(t, easing = "ease-in-out") {
    const x = Math.min(1, Math.max(0, Number(t) || 0));
    if (easing === "linear") return x;
    if (easing === "ease-in") return x * x * x;
    if (easing === "ease-out") return 1 - Math.pow(1 - x, 3);
    if (easing === "overshoot") {
        const c1 = 1.70158;
        const c3 = c1 + 1;
        return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
    }
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function evalLocalPathPoint(x0, y0, x1, y1, t, { pathType = "direct", pathCurve = 0.28, waypoints = null } = {}) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (pathType === "direct" || dist < 1) return { x: x0 + dx * t, y: y0 + dy * t };
    if (pathType === "elbow-hv" || pathType === "elbow-vh") {
        const ax = Math.abs(dx);
        const ay = Math.abs(dy);
        const total = Math.max(1, ax + ay);
        const ct = Math.min(1, Math.max(0, t));
        if (pathType === "elbow-hv") {
            const split = ax / total;
            if (split <= 0.001) return { x: x1, y: y0 + dy * ct };
            if (split >= 0.999) return { x: x0 + dx * ct, y: y1 };
            if (ct <= split) return { x: x0 + dx * (ct / split), y: y0 };
            return { x: x1, y: y0 + dy * ((ct - split) / (1 - split)) };
        }
        const split = ay / total;
        if (split <= 0.001) return { x: x0 + dx * ct, y: y1 };
        if (split >= 0.999) return { x: x1, y: y0 + dy * ct };
        if (ct <= split) return { x: x0, y: y0 + dy * (ct / split) };
        return { x: x0 + dx * ((ct - split) / (1 - split)), y: y1 };
    }
    if (pathType === "arc-up" || pathType === "arc-down") {
        const dir = pathType === "arc-up" ? -1 : 1;
        const midX = (x0 + x1) * 0.5;
        const midY = (y0 + y1) * 0.5 + dir * Math.max(40, dist * Math.abs(pathCurve));
        const u = 1 - t;
        return { x: u * u * x0 + 2 * u * t * midX + t * t * x1, y: u * u * y0 + 2 * u * t * midY + t * t * y1 };
    }
    if (pathType === "s-curve") {
        const off = Math.max(40, dist * Math.abs(pathCurve));
        const c1x = x0 + dx * 0.35;
        const c1y = y0 - off;
        const c2x = x0 + dx * 0.65;
        const c2y = y1 + off;
        const u = 1 - t;
        return {
            x: u * u * u * x0 + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x1,
            y: u * u * u * y0 + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y1
        };
    }
    if (pathType === "custom" && Array.isArray(waypoints) && waypoints.length) {
        let work = [{ x: x0, y: y0 }, ...waypoints, { x: x1, y: y1 }];
        while (work.length > 1) {
            const next = [];
            for (let i = 0; i < work.length - 1; i++) {
                next.push({
                    x: work[i].x + (work[i + 1].x - work[i].x) * t,
                    y: work[i].y + (work[i + 1].y - work[i].y) * t
                });
            }
            work = next;
        }
        return work[0];
    }
    return { x: x0 + dx * t, y: y0 + dy * t };
}

function getTargetLayout() {
    if (!previewLayoutId || !studioState) return null;
    return (studioState.layouts || []).find(l => l.id === previewLayoutId && l.sceneName === currentScene) || null;
}

function getFromLayout() {
    if (!motionFromLayoutId || !studioState) return null;
    return (studioState.layouts || []).find(l => l.id === motionFromLayoutId && l.sceneName === currentScene) || null;
}

function getSavedItemTargetRect(curItem, savedItem) {
    const t = savedItem?.transform || {};
    const tx = curItem.transform || {};
    const sw = Math.max(1, Number(tx.sourceWidth) || 1920);
    const sh = Math.max(1, Number(tx.sourceHeight) || 1080);
    const effW = Math.max(1, sw - (Number(t.cropLeft ?? tx.cropLeft) || 0) - (Number(t.cropRight ?? tx.cropRight) || 0));
    const effH = Math.max(1, sh - (Number(t.cropTop ?? tx.cropTop) || 0) - (Number(t.cropBottom ?? tx.cropBottom) || 0));
    const hasBounds = String(t.boundsType || tx.boundsType || "OBS_BOUNDS_NONE") !== "OBS_BOUNDS_NONE" && Number(t.boundsWidth) > 0 && Number(t.boundsHeight) > 0;
    const width = hasBounds
        ? Number(t.boundsWidth)
        : (Number.isFinite(Number(t.scaleX)) ? Math.abs(Number(t.scaleX)) * effW : curItem.rect.width);
    const height = hasBounds
        ? Number(t.boundsHeight)
        : (Number.isFinite(Number(t.scaleY)) ? Math.abs(Number(t.scaleY)) * effH : curItem.rect.height);
    const bits = Number.isFinite(Number(t.alignment ?? tx.alignment)) ? Number(t.alignment ?? tx.alignment) : 5;
    const ax = (bits & 1) ? 0 : (bits & 2) ? 1 : 0.5;
    const ay = (bits & 4) ? 0 : (bits & 8) ? 1 : 0.5;
    const left = (Number.isFinite(Number(t.positionX)) ? Number(t.positionX) : curItem.rect.left + ax * curItem.rect.width) - ax * width;
    const top = (Number.isFinite(Number(t.positionY)) ? Number(t.positionY) : curItem.rect.top + ay * curItem.rect.height) - ay * height;
    return { left, top, width, height };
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
        if (!hasOwn && fromL && fromL.id !== layout?.id) {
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
    let maxEnd = dur;
    for (const saved of (layout.items || [])) {
        const cur = items.find(i => matchesLayoutItem(saved, i, currentScene));
        if (!cur || !saved.transform) continue;
        const fromRect = getStartRectForItem(cur);
        const toRect = getSavedItemTargetRect(cur, saved);
        const draft = getOrInitItemMotion(cur.sourceName, layout);
        const delayMs = Math.max(0, Number(draft.delayMs) || 0);
        maxEnd = Math.max(maxEnd, delayMs + dur);
        const cls = classifyLayerMotion(cur, layout);
        const side = cls.kind === 'in' ? 'show' : cls.kind === 'out' ? 'hide' : null;
        const entrance = side && saved.itemTransition?.scope === 'layout' && saved.itemTransition[side + 'Kind'] === 'canvas_slide' ? saved.itemTransition : null;
        const direction = entrance && (side === 'show'
            ? ({ right: 'left', left: 'right', up: 'down', down: 'up' }[entrance.showDir] || 'left')
            : entrance.hideDir || 'left');
        const endpoint = entrance && canvasEdgeRect(side === 'show' ? cls.targetRect : cls.startRect, direction, baseWidth, baseHeight, saved.transform.rotation || 0);
        const duration = entrance ? entrance[side + 'DurationMs'] ?? 300 : dur;
        maxEnd = Math.max(maxEnd, delayMs + duration);
        animItems.push({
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
    if (preview.rotation !== undefined) box.style.transform = `rotate(${preview.rotation}deg)`;
    if (preview.visible !== undefined) box.classList.toggle('is-hidden', !preview.visible);
    const boxes = computeScaledBorderBoxes(item, preview);
    for (const [selector, rect] of [['.ol-border-outer-box', boxes.outer], ['.ol-border-content-box', boxes.content]]) {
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
    const canvas = $('ol-canvas');
    if (!canvas) return;
    previewFocus.render();
    canvas.innerHTML = '';

    if (!sourceStatePreview && !previewAnimPositions && $('ol-show-backdrop').checked && backdropDataUrl) {
        const img = document.createElement('img');
        img.className = 'ol-backdrop-img';
        img.src = backdropDataUrl;
        img.alt = '';
        canvas.appendChild(img);
    }

    if ($('ol-show-guides')?.checked) {
        const staticGuides = [
            { axis: 'v', pos: baseWidth / 3, center: false },
            { axis: 'v', pos: baseWidth / 2, center: true },
            { axis: 'v', pos: (baseWidth * 2) / 3, center: false },
            { axis: 'h', pos: baseHeight / 3, center: false },
            { axis: 'h', pos: baseHeight / 2, center: true },
            { axis: 'h', pos: (baseHeight * 2) / 3, center: false }
        ];
        for (const sg of staticGuides) {
            const gl = document.createElement('div');
            gl.className = `ol-canvas-guide ${sg.axis}${sg.center ? ' is-center' : ''}`;
            if (sg.axis === 'v') gl.style.left = `${sg.pos * canvasScale}px`;
            else gl.style.top = `${sg.pos * canvasScale}px`;
            canvas.appendChild(gl);
        }
    }

    const showBorders = $('ol-show-borders')?.checked !== false;

    items.forEach((item, idx) => {
        if (!previewFocus.visible(item)) return;
        const stateSim = sourceStatePreview?.sceneItemId === item.sceneItemId ? sourceStatePreview : null;
        const observed = sourceStatesStudio?.editing ? { ...item._origRect, visible: item._origVisible, rotation: item._origTransform?.rotation || 0 } : null;
        const sim = stateSim || layoutEntrances.previewFor(item) || previewAnimPositions?.[item.sceneItemId] || observed;
        const r = sim || item.rect;
        const box = document.createElement('div');
        const hasBorder = Boolean(item.hasBorderFilter && item.borderOuterRect);
        box.className = `ol-item-box${item.sceneItemId === selectedItemId ? ' is-selected' : ''}${!(sim?.visible ?? item.visible) ? ' is-hidden' : ''}${item.locked ? ' is-locked' : ''}${hasBorder && showBorders ? ' has-border' : ''}`;
        box.dataset.id = String(item.sceneItemId);
        box.style.left = `${r.left * canvasScale}px`;
        box.style.top = `${r.top * canvasScale}px`;
        box.style.width = `${Math.max(4, r.width * canvasScale)}px`;
        box.style.height = `${Math.max(4, r.height * canvasScale)}px`;
        box.style.zIndex = String(10 + idx);
        if (sim && sim.opacity !== undefined) box.style.opacity = String(sim.opacity);
        if (sim?.rotation ?? item.transform?.rotation) {
            box.style.transform = `rotate(${sim?.rotation ?? item.transform.rotation}deg)`;
        }

        const label = document.createElement('div');
        label.className = 'ol-item-label';
        label.textContent = item.sourceName;
        box.appendChild(label);

        if (hasBorder && showBorders) {
            const boxes = computeScaledBorderBoxes(item, r);
            if (boxes.outer) {
                const ob = document.createElement('div');
                ob.className = 'ol-border-outer-box';
                ob.style.left = `${(boxes.outer.left - r.left) * canvasScale}px`;
                ob.style.top = `${(boxes.outer.top - r.top) * canvasScale}px`;
                ob.style.width = `${Math.max(4, boxes.outer.width * canvasScale)}px`;
                ob.style.height = `${Math.max(4, boxes.outer.height * canvasScale)}px`;
                const tag = document.createElement('span');
                tag.className = 'ol-border-outer-tag';
                tag.textContent = 'Border';
                ob.appendChild(tag);
                box.appendChild(ob);
            }
            if (boxes.content) {
                const cb = document.createElement('div');
                cb.className = 'ol-border-content-box';
                cb.style.left = `${(boxes.content.left - r.left) * canvasScale}px`;
                cb.style.top = `${(boxes.content.top - r.top) * canvasScale}px`;
                cb.style.width = `${Math.max(4, boxes.content.width * canvasScale)}px`;
                cb.style.height = `${Math.max(4, boxes.content.height * canvasScale)}px`;
                box.appendChild(cb);
            }
        }

        if (item.sceneItemId === selectedItemId && !item.locked && !sourceStatesStudio?.editing && !sourceStatePreview && !previewLayoutId) {
            ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].forEach(h => {
                const hd = document.createElement('div');
                hd.className = 'ol-handle';
                hd.dataset.h = h;
                box.appendChild(hd);
            });
            const [ax, ay] = ANCHOR_RATIOS[selectedAnchor] || [0.5, 0.5];
            const dot = document.createElement('div');
            dot.className = 'ol-anchor-dot';
            dot.style.left = `${ax * 100}%`;
            dot.style.top = `${ay * 100}%`;
            box.appendChild(dot);
        }
        canvas.appendChild(box);
    });

    motionPathView = null;
    if (sourceStatesStudio?.editing) { if (previewFocus.visible(getSelectedItem())) sourceStatesStudio.renderOverlay(canvas); }
    else renderMotionPathOverlay(canvas);

    for (const g of snapGuides) {
        const line = document.createElement('div');
        line.className = `ol-snap-guide ${g.axis}`;
        if (g.axis === 'v') line.style.left = `${g.pos * canvasScale}px`;
        else line.style.top = `${g.pos * canvasScale}px`;
        canvas.appendChild(line);
    }
    canvasDistances.refresh();
}

function renderLayers() {
    const list = $('ol-layer-list');
    if (!list) return;
    previewFocus.render();
    if ($('ol-layer-count')) $('ol-layer-count').textContent = String(items.length);
    const ordered = [...items].reverse();
    list.innerHTML = ordered.map(it => {
        const tags = [];
        if (it.hasBorderFilter) tags.push('<span class="ol-mini-tag border">Border</span>');
        if (it.hasAspectFilter) tags.push('<span class="ol-mini-tag aspect">GPU Aspect</span>');
        else if (it.aspect && it.aspect.ratio && it.aspect.ratio !== 'native') tags.push(`<span class="ol-mini-tag aspect">${esc(it.aspect.ratio)}</span>`);
        if (it.rect?.hasBounds) tags.push('<span class="ol-mini-tag bounds">Bounds</span>');
        return `
        <div class="ol-layer-row${it.sceneItemId === selectedItemId ? ' is-selected' : ''}${!it.visible ? ' is-hidden' : ''}" data-layer-id="${it.sceneItemId}">
            <div class="ol-layer-top">
                <button type="button" class="ol-layer-grip" data-layer-grip aria-label="Drag to reorder ${esc(it.sourceName)}" title="Drag to reorder">${SVG_GRIP}</button>
                <button type="button" class="ol-icon-btn${it.visible ? ' is-active' : ''}" data-act="vis" title="Toggle visibility in OBS; uses saved canvas-edge rules from the layout selected in Motion" aria-label="Toggle visibility in OBS"${it._visibilityPending ? ' disabled' : ''}>${it.visible ? SVG_EYE_ON : SVG_EYE_OFF}</button>
                <span class="ol-layer-name" title="${esc(it.sourceName)}">${esc(it.sourceName)}</span>
                ${previewFocus.button(it)}
                <button type="button" class="ol-icon-btn${it.locked ? ' is-active' : ''}" data-act="lock" title="Toggle Lock">${it.locked ? SVG_LOCK_ON : SVG_LOCK_OFF}</button>
            </div>
            ${tags.length ? `<div class="ol-layer-tags">${tags.join('')}</div>` : ''}
        </div>`;
    }).join('') || '<div style="font-size:12px;color:var(--text-muted);">No sources in this scene.</div>';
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
    if (!item) return;

    $('ol-x').value = Math.round(item.rect.left);
    $('ol-y').value = Math.round(item.rect.top);
    $('ol-w').value = Math.round(item.rect.width);
    $('ol-h').value = Math.round(item.rect.height);
    $('ol-rot').value = Math.round(item.transform?.rotation || 0);
    if ($('ol-bounds-type')) {
        $('ol-bounds-type').value = item.transform?.boundsType || 'OBS_BOUNDS_NONE';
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
        ratio: 'native', resizeMode: 'lock-width', anchor: 'c', panX: 0, panY: 0, zoom: 1, durationMs: 400
    };
    selectedRatio = cfg.ratio || 'native';
    selectedAnchor = cfg.anchor || 'c';

    $('ol-ratio-chips').querySelectorAll('[data-ratio]').forEach(btn => {
        btn.classList.toggle('btn-primary', btn.dataset.ratio === selectedRatio);
        btn.classList.toggle('btn-secondary', btn.dataset.ratio !== selectedRatio);
    });
    $('ol-resize-mode').value = cfg.resizeMode || 'lock-width';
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
        const others = items.filter(i => i.sceneItemId !== item.sceneItemId && !i.locked);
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
        if (b) b.disabled = !hasClip || item.locked;
    });
    // Locked layer banner & Attach GPU Filter state
    if ($("ol-locked-banner")) $("ol-locked-banner").hidden = !item.locked;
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
    list.innerHTML = layouts.map(l => {
        const isPrev = previewLayoutId === l.id;
        const isActive = activeLayoutId === l.id;
        const hasPerLayoutSH = (l.items || []).some(it => it.itemTransition && it.itemTransition.scope === "layout");
        const meta = `${l.transitionType || "move"} · ${l.pathType || "direct"} · ${l.durationMs ?? 450}ms`;
        return `
        <div class="ol-layout-item${isPrev ? " is-previewing" : ""}${isActive ? " is-active-layout" : ""}">
            <div class="ol-layout-head">
                <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(l.name)}">${esc(l.name)}</strong>
                <span style="display:inline-flex;gap:3px;align-items:center;flex:none;">
                    ${isActive ? '<span class="ol-pill live">Active</span>' : ""}
                    ${hasPerLayoutSH ? '<span class="ol-pill warn" title="Has independent Show/Hide transitions">S/H</span>' : ""}
                    <span class="ol-pill">${esc(meta)}</span>
                </span>
            </div>
            <div class="ol-layout-actions">
                <button type="button" class="btn btn-primary btn-sm" data-apply-layout="${esc(l.id)}">Apply</button>
                <button type="button" class="btn btn-secondary btn-sm" data-preview-layout="${esc(l.id)}">${isPrev ? "Hide Path" : "Path"}</button>
                <button type="button" class="btn btn-secondary btn-sm" data-update-layout="${esc(l.id)}" title="Overwrite with current scene state">Update</button>
                <button type="button" class="btn btn-secondary btn-sm" data-clone-layout="${esc(l.id)}">Clone</button>
                <button type="button" class="btn btn-secondary btn-sm" data-copy-layout="${esc(l.id)}" title="Copy Bitfocus Companion URL">URL</button>
                <button type="button" class="btn btn-danger btn-sm" data-del-layout="${esc(l.id)}">Delete</button>
            </div>
        </div>`;
    }).join("") || '<div style="font-size:12px;color:var(--text-muted);">No saved layouts for this scene yet.</div>';
}

function collectSnapTargets(excludeItemId) {
    const xTargets = [0, baseWidth / 3, baseWidth / 2, (baseWidth * 2) / 3, baseWidth];
    const yTargets = [0, baseHeight / 3, baseHeight / 2, (baseHeight * 2) / 3, baseHeight];
    for (const other of items) {
        if (other.sceneItemId === excludeItemId || !other.visible || !previewFocus.visible(other)) continue;
        const box = getEffectiveSnapBox(other, other.rect);
        xTargets.push(box.left, (box.left + box.right) / 2, box.right);
        yTargets.push(box.top, (box.top + box.bottom) / 2, box.bottom);
    }
    return { xTargets, yTargets };
}

function findNearest(val, targets, tol = 10) {
    let best = null;
    let bestDist = tol;
    for (const t of targets) {
        const d = Math.abs(val - t);
        if (d <= bestDist) {
            bestDist = d;
            best = t;
        }
    }
    return best;
}

function computeSnap(rect, item) {
    if (!$('ol-snap-edges').checked) return { left: rect.left, top: rect.top, guides: [] };
    const { xTargets, yTargets } = collectSnapTargets(item.sceneItemId);
    const guides = [];
    let left = rect.left;
    let top = rect.top;

    const eff = getEffectiveSnapBox(item, rect);
    const xChecks = [
        { val: eff.left, apply: t => { left = t - eff.insetLeft; } },
        { val: (eff.left + eff.right) / 2, apply: t => { left = t - (eff.insetLeft + (eff.right - eff.left) / 2); } },
        { val: eff.right, apply: t => { left = t + eff.insetRight - rect.width; } }
    ];
    for (const c of xChecks) {
        const hit = findNearest(c.val, xTargets);
        if (hit !== null) {
            c.apply(hit);
            guides.push({ axis: 'v', pos: hit });
            break;
        }
    }

    const yChecks = [
        { val: eff.top, apply: t => { top = t - eff.insetTop; } },
        { val: (eff.top + eff.bottom) / 2, apply: t => { top = t - (eff.insetTop + (eff.bottom - eff.top) / 2); } },
        { val: eff.bottom, apply: t => { top = t + eff.insetBottom - rect.height; } }
    ];
    for (const c of yChecks) {
        const hit = findNearest(c.val, yTargets);
        if (hit !== null) {
            c.apply(hit);
            guides.push({ axis: 'h', pos: hit });
            break;
        }
    }

    return { left, top, guides };
}

function computeResizeSnap(rect, mode, item) {
    if (!$('ol-snap-edges').checked) return { rect, guides: [] };
    const { xTargets, yTargets } = collectSnapTargets(item.sceneItemId);
    const guides = [];
    const out = { ...rect };
    const eff = getEffectiveSnapBox(item, out);

    if (mode.includes('e')) {
        const hit = findNearest(eff.right, xTargets);
        if (hit !== null && (hit + eff.insetRight) - out.left >= 16) {
            out.width = (hit + eff.insetRight) - out.left;
            guides.push({ axis: 'v', pos: hit });
        }
    } else if (mode.includes('w')) {
        const right = out.left + out.width;
        const hit = findNearest(eff.left, xTargets);
        if (hit !== null && right - (hit - eff.insetLeft) >= 16) {
            out.left = hit - eff.insetLeft;
            out.width = right - out.left;
            guides.push({ axis: 'v', pos: hit });
        }
    }
    if (mode.includes('s')) {
        const hit = findNearest(eff.bottom, yTargets);
        if (hit !== null && (hit + eff.insetBottom) - out.top >= 16) {
            out.height = (hit + eff.insetBottom) - out.top;
            guides.push({ axis: 'h', pos: hit });
        }
    } else if (mode.includes('n')) {
        const bottom = out.top + out.height;
        const hit = findNearest(eff.top, yTargets);
        if (hit !== null && bottom - (hit - eff.insetTop) >= 16) {
            out.top = hit - eff.insetTop;
            out.height = bottom - out.top;
            guides.push({ axis: 'h', pos: hit });
        }
    }
    return { rect: out, guides };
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
    if (sourceStatesStudio?.editing && !sourceStatesStudio.closeEditor()) return;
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
    if (sourceStatesStudio?.editing && !sourceStatesStudio.closeEditor()) {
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
    if (!sel) return;
    const hasNativeCrop = items.some(item => item.sourceName === sel.sourceName
        && ['cropLeft', 'cropRight', 'cropTop', 'cropBottom'].some(key => Number(item.transform?.[key]) > 0));
    if (hasNativeCrop && !replaceCrop) {
        if (!window.confirm(`"${sel.sourceName}" has existing native OBS cropping. Applying an aspect preset may replace that crop, including its framing. Continue and explicitly allow replacing the native crop? Shared source-level Aspect filters are not independent source states.`)) return;
        replaceCrop = true;
    }
    if (ratioOverride) {
        selectedRatio = ratioOverride;
        $('ol-ratio-chips').querySelectorAll('[data-ratio]').forEach(b => {
            b.classList.toggle('btn-primary', b.dataset.ratio === selectedRatio);
            b.classList.toggle('btn-secondary', b.dataset.ratio !== selectedRatio);
        });
    }
    try {
        const res = await api('/api/obs-layout/aspect', {
            method: 'POST',
            body: JSON.stringify({
                sourceName: sel.sourceName,
                sceneName: currentScene,
                ...(replaceCrop ? { replaceCrop: true } : {}),
                ratio: selectedRatio,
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
            ? `Morphed ${sel.sourceName} to ${selectedRatio} (GPU Filter)`
            : res.hasBorderFilter
                ? `Cropped ${sel.sourceName} to ${selectedRatio} (Native OBS Crop — load streampulse-aspect.lua in OBS Scripts so StreamPulse Border wraps the new shape)`
                : `Cropped ${sel.sourceName} to ${selectedRatio} (Native OBS Crop)`;
        showNotice(note);
        await loadScene(currentScene, { preserveHistory: true, historyLabel: `Aspect ${selectedRatio} (${sel.sourceName})` });
    } catch (err) {
        if (err.status === 409 && !replaceCrop && window.confirm(`OBS reports existing native cropping for "${sel.sourceName}". Replace that crop and its framing with this aspect preset?`)) {
            return applyAspectNow(ratioOverride, { replaceCrop: true });
        }
        showNotice(err.message);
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
        sel.innerHTML = (sc.scenes || []).map(name => `<option value="${esc(name)}">${esc(name)}</option>`).join('');
        const remembered = (() => { try { return localStorage.getItem(SCENE_STORAGE_KEY); } catch { return ''; } })();
        const initial = (remembered && sc.scenes.includes(remembered)) ? remembered : (sc.currentProgramScene || sc.scenes[0] || '');
        if (initial) {
            sel.value = initial;
            await loadScene(initial);
        }
    } catch (err) {
        showNotice(err.message);
    }
}

function switchLeftTab(tab) {
    const valid = ['layers', 'states', 'layouts', 'history'].includes(tab) ? tab : 'layers';
    if (valid !== 'states' && sourceStatesStudio?.editing && !sourceStatesStudio.closeEditor()) return;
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
    if (valid === 'stage') layoutCanvas();
    else stopPreviewPlayback();
    if (valid === 'slots') void sourceSlotsManager?.refreshCatalog();
    sourceStatesStudio?.setActive(valid === 'stage' && studioState?.enabled === true);
}

function switchInspectorTab(tab) {
    const valid = ['transform', 'aspect', 'motion', 'slot', 'scene'].includes(tab) ? tab : 'transform';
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
    if (valid === 'slot') void sourceSlotsStudio?.refresh();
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
            items = items.filter(candidate => candidate !== item);
            items.splice(Math.min(payload.sceneItemIndex, items.length), 0, item);
            items.forEach((candidate, index) => { candidate.sceneItemIndex = index; });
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
        if (pendingItemIds.size && !window.confirm(`Discard ${pendingItemIds.size} staged source change${pendingItemIds.size === 1 ? '' : 's'} and reload "${currentScene}" from live OBS?`)) {
            showNotice('Sync cancelled. Your staged scene changes are still preserved.');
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
            if (pendingDeleteLayoutId) { closeDeleteLayoutModal(); return; }
            if (pendingConfirmAction) { closeConfirmModal(); return; }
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
            const curIdx = Number(sel.sceneItemIndex ?? items.indexOf(sel));
            const nextIdx = e.key === ']'
                ? (e.shiftKey ? items.length - 1 : Math.min(items.length - 1, curIdx + 1))
                : (e.shiftKey ? 0 : Math.max(0, curIdx - 1));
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
            if (!sel || sel.locked) return;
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
        if (!sel || sel.locked) return;
        const boundsType = $('ol-bounds-type').value;
        sel.transform.boundsType = boundsType;
        const extra = { boundsType };
        if (boundsType !== 'OBS_BOUNDS_NONE') {
            extra.boundsWidth = Number(Math.max(8, sel.rect.width).toFixed(3));
            extra.boundsHeight = Number(Math.max(8, sel.rect.height).toFixed(3));
        }
        await pushTransformNow(sel, extra, { refreshBackdrop: true });
        await loadScene(currentScene, { preserveHistory: true, historyLabel: `Bounds ${sel.sourceName}` });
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
        if (item.locked) { showNotice(`${item.sourceName} is locked in OBS. Unlock it in Layers before moving or resizing it.`); return; }
        if (previewLayoutId) { showNotice('Motion preview is local-only. Choose Exit Path Mode before live layer editing.'); return; }
        const handle = e.target.closest('.ol-handle');
        dragState = {
            item,
            mode: handle ? handle.dataset.h : 'move',
            startX: e.clientX,
            startY: e.clientY,
            orig: { ...item.rect }
        };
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
        renderInspector();
        scheduleLiveSync(item);
    }

    async function onPointerUp() {
        window.removeEventListener('pointermove', onPointerMove);
        if (liveSyncTimer !== null) { clearTimeout(liveSyncTimer); liveSyncTimer = null; }
        if (!dragState) return;
        const { item, mode } = dragState;
        dragState = null;
        renderCanvas([]);
        recordHistory(`${mode === 'move' ? 'Move' : 'Resize'} ${item.sourceName}`);
        await pushTransformNow(item, {}, { refreshBackdrop: true });
    }



    // Numeric inspector inputs
    ['ol-x', 'ol-y', 'ol-w', 'ol-h', 'ol-rot'].forEach(id => {
        $(id).addEventListener('change', async () => {
            const sel = getSelectedItem();
            if (!sel || sel.locked) return;
            const key = { 'ol-x': 'left', 'ol-y': 'top', 'ol-w': 'width', 'ol-h': 'height', 'ol-rot': 'rotation' }[id];
            let value = $(id).valueAsNumber;
            if (!Number.isFinite(value)) return;
            if (key !== 'rotation') value = Math.round(value);
            if (key === 'width' || key === 'height') value = Math.max(8, value);
            sel.rect[key] = value;
            $(id).value = String(value);
            if (key === 'rotation') sel.transform.rotation = value;
            renderCanvas();
            recordHistory(`Edit ${sel.sourceName}`);
            await pushTransformNow(sel, {}, { refreshBackdrop: true });
        });
    });

    // Full 6-way Canvas Align (border-aware!) + Fit + Reset Crop
    async function alignSelected(kind) {
        const sel = getSelectedItem();
        if (!sel || sel.locked) return;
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
        if (!sel || sel.locked) return;
        await pushTransformNow(sel, { cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 }, { refreshBackdrop: true });
        await loadScene(currentScene, { preserveHistory: true, historyLabel: `Reset Crop ${sel.sourceName}` });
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
        if (!sel || sel.locked || !transformClipboard) return;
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
        if (!sel || !partner || sel.locked || partner.locked) return;
        const rectA = { ...sel.rect };
        const rectB = { ...partner.rect };
        const rotA = Number(sel.transform?.rotation) || 0;
        const rotB = Number(partner.transform?.rotation) || 0;
        const btA = sel.transform?.boundsType || 'OBS_BOUNDS_NONE';
        const btB = partner.transform?.boundsType || 'OBS_BOUNDS_NONE';

        sel.rect = rectB;
        sel.rect.rotation = rotB;
        sel.transform.rotation = rotB;
        sel.transform.boundsType = btB;

        partner.rect = rectA;
        partner.rect.rotation = rotA;
        partner.transform.rotation = rotA;
        partner.transform.boundsType = btA;

        renderCanvas();
        renderInspector();
        recordHistory(`Swap ${sel.sourceName} ↔ ${partner.sourceName}`);
        await pushTransformNow(sel, { boundsType: btB }, { refreshBackdrop: false });
        await pushTransformNow(partner, { boundsType: btA }, { refreshBackdrop: true });
        showNotice(`Swapped ${sel.sourceName} ↔ ${partner.sourceName}${$('ol-live-sync')?.checked ? " in OBS" : " (staged — click Apply to OBS)"}`);
    });

    // Aspect ratio controls — clicking a ratio chip applies immediately!
    $('ol-ratio-chips').addEventListener('click', e => {
        const btn = e.target.closest('[data-ratio]');
        if (!btn) return;
        applyAspectNow(btn.dataset.ratio);
    });

    $('ol-anchor-grid').addEventListener('click', e => {
        const btn = e.target.closest('[data-anchor]');
        if (!btn) return;
        selectedAnchor = btn.dataset.anchor;
        $('ol-anchor-grid').querySelectorAll('[data-anchor]').forEach(b => b.classList.toggle('active', b === btn));
        renderCanvas();
    });

    $('ol-pan-x').addEventListener('input', () => { $('ol-pan-x-val').textContent = $('ol-pan-x').value; });
    $('ol-pan-y').addEventListener('input', () => { $('ol-pan-y-val').textContent = $('ol-pan-y').value; });
    $('ol-zoom').addEventListener('input', () => { $('ol-zoom-val').textContent = String(Math.round(Number($('ol-zoom').value) * 100)); });

    $('ol-btn-attach-aspect').addEventListener('click', async () => {
        const sel = getSelectedItem();
        if (!sel) return;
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
            scenePlayback.seek(0);
            renderLayoutsList();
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

    $('ol-item-path-type')?.addEventListener('change', () => {
        const layout = getTargetLayout();
        const sel = getSelectedItem();
        if (!layout || !sel) return;
        const draft = getOrInitItemMotion(sel.sourceName, layout);
        draft.pathType = $('ol-item-path-type').value || "";
        markMotionDirty(true);
        updateMotionModeUI();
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

    $('ol-btn-add-wp')?.addEventListener('click', () => {
        const layout = getTargetLayout();
        const sel = getSelectedItem();
        if (!layout || !sel) return;
        const saved = (layout.items || []).find(i => i.sourceName === sel.sourceName);
        if (!saved) return;
        const draft = getOrInitItemMotion(sel.sourceName, layout);
        draft.pathType = "custom";
        if (draft.waypoints.length >= 6) {
            showNotice("Maximum 6 waypoints per source.");
            return;
        }
        const targetRect = getSavedItemTargetRect(sel, saved);
        const x0 = sel.rect.left + sel.rect.width * 0.5;
        const y0 = sel.rect.top + sel.rect.height * 0.5;
        const x1 = targetRect.left + targetRect.width * 0.5;
        const y1 = targetRect.top + targetRect.height * 0.5;
        const last = draft.waypoints.length ? draft.waypoints[draft.waypoints.length - 1] : { x: x0, y: y0 };
        draft.waypoints.push({
            x: Math.round((last.x + x1) * 0.5),
            y: Math.round(Math.max(40, (last.y + y1) * 0.5 - 80))
        });
        markMotionDirty(true);
        updateMotionModeUI();
        renderCanvas();
        showNotice(`Added waypoint ${draft.waypoints.length} for ${sel.sourceName} — drag it on stage!`);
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
    for (const id of ['ol-trans-dur', 'ol-trans-type', 'ol-easing', 'ol-path-type', 'ol-path-curve']) {
        $(id)?.addEventListener('input', stopPreviewPlayback);
    }

    async function saveCurrentLayoutSnapshot(name, existingId = null) {
        if (!name || !currentScene) return;
        const layoutItems = items.map(it => ({
            sourceName: it.sourceName,
            sceneItemId: it.sceneItemId,
            containerName: it.containerName || currentScene,
            visible: it.visible,
            transform: getStagedWritableTransform(it),
            aspect: it.aspect || studioState?.sources?.[it.sourceName] || null,
            itemTransition: (() => {
                const previous = (studioState?.layouts || []).find(layout => layout.id === existingId)?.items.find(saved => matchesLayoutItem(saved, it, currentScene))?.itemTransition;
                if (previous?.scope === 'layout') return previous;
                const tr = it.itemTransition || studioState?.itemTransitions?.[`${currentScene}::${it.sourceName}`];
                return tr && tr.scope === 'layout' ? tr : null;
            })()
        }));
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
                slotSelections: (() => {
                    const placedSlotIds = new Set();
                    for (const it of items) {
                        if (it.slotId) placedSlotIds.add(it.slotId);
                        if (it.wrappedSlotId) placedSlotIds.add(it.wrappedSlotId);
                    }
                    return (studioState?.sourceSlots || [])
                        .filter(slot => placedSlotIds.has(slot.id) || items.some(it => it.sourceName === slot.slotScene))
                        .filter(slot => slot.selectedSource)
                        .map(slot => ({ slotId: slot.id, sourceName: slot.selectedSource }));
                })()
            })
        });
        studioState = { ...studioState, ...res.state };
        renderLayoutsList();
        renderInspector();
        return res;
    }

    // Saved Layout Snapshots (Save Points)
    $('ol-btn-save-layout').addEventListener('click', async () => {
        const name = $('ol-layout-name').value.trim();
        if (!name || !currentScene) return;
        try {
            await saveCurrentLayoutSnapshot(name);
            $('ol-layout-name').value = '';
            showNotice(`Saved layout snapshot "${name}"`);
        } catch (err) {
            showNotice(err.message);
        }
    });

    $('ol-layout-list')?.addEventListener('click', async e => {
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
                ...(item.visible !== item._origVisible ? { visible: item.visible } : {}),
                ...(item.locked !== item._origLocked ? { locked: item.locked } : {})
            }
        }));
        if (!changes.length) return;
        const names = changes.map(({ item, snapshot }) => `${item.sourceName} (${Math.round(snapshot.rect.left)}, ${Math.round(snapshot.rect.top)} · ${Math.round(snapshot.rect.width)}×${Math.round(snapshot.rect.height)})`);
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
        }
        pendingItemIds.clear();
        pendingErrors.clear();
        updatePendingBar();
        renderLayers();
        renderInspector();
        renderCanvas();
        showNotice("Discarded staged draft changes.");
    });

    $('ol-confirm-cancel')?.addEventListener('click', () => closeConfirmModal());
    $('ol-confirm-modal')?.addEventListener('click', e => {
        if (e.target === $('ol-confirm-modal')) closeConfirmModal();
    });
    $('ol-confirm-ok')?.addEventListener('click', async () => {
        const fn = pendingConfirmAction;
        closeConfirmModal();
        await runConfirmedAction(fn);
    });


    // Delete confirmation modal handlers
    $('ol-delete-cancel')?.addEventListener('click', () => closeDeleteLayoutModal());
    $('ol-delete-modal')?.addEventListener('click', e => {
        if (e.target === $('ol-delete-modal')) closeDeleteLayoutModal();
    });

    $('ol-delete-confirm')?.addEventListener('click', async () => {
        const id = pendingDeleteLayoutId;
        if (!id) return;
        const layout = (studioState?.layouts || []).find(l => l.id === id);
        closeDeleteLayoutModal();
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
    });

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
            if (!event.persisted) scenePlayback.dispose();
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
        const transform = { ...item._origTransform, ...body.transform };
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
    getContext: () => ({ sceneName: currentScene, item: getSelectedItem() }),
    getState: () => studioState || { sourceSlots: [], sourcePools: [] },
    setState: next => {
        studioState = { ...studioState, ...next };
        renderLayoutsList();
        renderInspector();
        sourceSlotsManager?.render();
    },
    refreshScene: () => loadScene(currentScene, { preserveHistory: true }),
    getCanvasSize: () => ({ width: baseWidth, height: baseHeight }),
    openSlotsManager: () => switchTopTab('slots')
});
sourceSlotsManager = createSourceSlotsManager({
    api,
    notice: showNotice,
    getContext: () => ({ sceneName: currentScene, item: getSelectedItem() }),
    getState: () => studioState || { sourceSlots: [], sourcePools: [] },
    setState: next => {
        studioState = { ...studioState, ...next };
        renderLayoutsList();
        renderInspector();
        sourceSlotsStudio?.render();
        sourceSlotsManager?.render();
    },
    refreshScene: () => loadScene(currentScene, { preserveHistory: true }),
    getCanvasSize: () => ({ width: baseWidth, height: baseHeight })
});
bindEvents();
switchTopTab((() => { try { return localStorage.getItem(TAB_STORAGE_KEY); } catch { return 'stage'; } })());
switchInspectorTab((() => { try { return localStorage.getItem(INSP_STORAGE_KEY); } catch { return 'transform'; } })());
switchLeftTab((() => { try { return localStorage.getItem(LEFT_TAB_STORAGE_KEY); } catch { return 'layers'; } })());
loadAll();
