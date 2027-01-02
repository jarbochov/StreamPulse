/**
 * StreamPulse Custom Overlay Editor — Main Controller & Entry Point
 */

import {
    $, esc, clamp, state, prefs, savePrefs, snapshot, pushHistory, flushHistory,
    undo, redo, restore, updateHistoryUI, setSelection, groupSelection, ungroupSelection,
    normalizeZ, normalizeLoaded, ensureCurPage, defaultPages, pagesOn, statesModeOn, byId,
    selectedElements, primary, visibleElements, withGroups, boundsOf, boxOf,
    visualBoxOf, scaleSnapshot, applyScale, uid, createElementData, toast,
    changed, registerRenderAll, registerFitView, registerSelectionChange,
    registerStatusBar, params, initialId, LIMITS, MIN_SIZE, ICON, TEXT_TYPES,
    liveSignature, effectiveLiveStatus, displayName, setStyleClipboard, getStyleClipboard,
    serializeOverlayForSave, extractElementState, resetElementPageState, previewAlertElement, alertLookSelection,
    applyEditorVariablesUpdate
} from './editor-state.js';

import {
    stage, applyView, zoomAt, fitView, toLogical, syncCanvasUI,
    renderCanvas, renderSelectionUI, showGuides, initCanvasGestures,
    tickPlaceholders
} from './editor-canvas.js';

import {
    renderLayers, renderPageBar, updateLayerSelection, setRailTab,
    initLayersAndPages, registerLayerCallbacks, duplicatePage, deletePage,
    switchEditPage, livePage, refreshLivePage, setLiveState, refreshLiveVariant, setLiveVariantState
} from './editor-layers.js';
import {
    renderSetsPanel, refreshVariableSetsPanel, initSetsPanel, registerSetsCallbacks
} from './editor-sets.js';

import {
    renderSettings, renderProperties, syncGeometryInputs, refreshNumericControls,
    initInspectorEvents, registerInspectorCallbacks, loadAssetTags, libraryAssets as inspectorAssets
} from './editor-inspector.js';
import { loadStylePresets } from './editor-style-presets.js';
import { alignmentOffset, distributionOffsets } from '../editor-geometry.js';
import { handleSpeakerMeter, clearSpeakerMeters } from './editor-speakers.js';
import { openImageCropper } from '../image-cropper.js';
import { refreshDisplaySourceStatus } from './editor-display.js';

const shared = window.OverlayShared || {};
window.editorState = state;

// ---- Status Bar -------------------------------------------------------------------
export function updateStatusBar() {
    const items = selectedElements();
    let text = 'Nothing selected';
    if (items.length === 1) {
        const b = boxOf(items[0]);
        text = `${displayName(items[0])} — X ${Math.round(b.x)}  Y ${Math.round(b.y)}  ·  ${Math.round(b.w)} × ${Math.round(b.h)}${items[0].locked ? '  ·  locked' : ''}`;
    } else if (items.length > 1) {
        text = `${items.length} elements selected`;
    }
    const statusEl = $('status-info');
    if (statusEl) statusEl.textContent = text;
}

// ---- Selection Change Callback ----------------------------------------------------
function onSelectionChange({ light = false } = {}) {
    renderSelectionUI();
    updateLayerSelection();
    updateStatusBar();
    if (!light) renderProperties();
}

// ---- Scale Selection By -----------------------------------------------------------
export function scaleSelectionBy(percent) {
    const items = selectedElements(), snaps = scaleSnapshot(items);
    if (!snaps.length || !(percent > 0)) return;
    const b = boundsOf(items), f = percent / 100;
    applyScale(snaps, { x: b.x + b.w / 2, y: b.y + b.h / 2 }, f, f);
    renderCanvas();
    renderSelectionUI();
    changed(true);
    renderProperties();
    updateStatusBar();
}

// ---- Selection & Action Helpers ---------------------------------------------------
export function addElement(type, overrides = {}) {
    if (type === 'obs-frame' && state.obs?.sceneSyncEnabled === false) return;
    if (type === 'data-display' && state.liveStatus?.modules?.variableSets === false) return;
    const el = createElementData(type, overrides);
    state.overlay.elements.push(el);
    normalizeZ();
    renderCanvas();
    renderLayers();
    setSelection([el.id]);
    changed(true);
    if (type === 'data-display') {
        refreshLiveStatus().then(() => { renderCanvas(); renderProperties(); });
    }
    return el;
}

export function deleteSelection() {
    const targets = selectedElements().filter(el => !el.locked);
    if (!targets.length) {
        if (state.selectedIds.size) toast('Locked layers can’t be deleted. Unlock them first.', 'warn');
        return;
    }
    const ids = new Set(targets.map(el => el.id));
    state.overlay.elements = state.overlay.elements.filter(el => !ids.has(el.id));
    state.selectedIds = new Set([...state.selectedIds].filter(id => !ids.has(id)));
    normalizeZ();
    renderCanvas();
    renderLayers();
    renderProperties();
    updateStatusBar();
    changed(true);
}

export function duplicateSelection(source = selectedElements()) {
    if (!source.length) return;
    const groupMap = new Map();
    const clones = source.map(el => {
        const copy = JSON.parse(JSON.stringify(el));
        copy.id = uid(el.type);
        if (el.group) {
            if (!groupMap.has(el.group)) groupMap.set(el.group, uid('group'));
            copy.group = groupMap.get(el.group);
        }
        copy.x += 24;
        copy.y += 24;
        copy.name = el.name ? `${el.name} copy` : '';
        copy.locked = false;
        copy._baseState = extractElementState(copy);
        return copy;
    });
    state.overlay.elements.push(...clones);
    normalizeZ();
    renderCanvas();
    renderLayers();
    setSelection(clones.map(c => c.id));
    changed(true);
}

export function copySelection() {
    const items = selectedElements();
    if (!items.length) return;
    try {
        localStorage.setItem('streampulse.overlayEditor.clipboard', JSON.stringify(items));
        toast(`Copied ${items.length} element${items.length > 1 ? 's' : ''}`, 'info', 1200);
    } catch {}
}

export function pasteClipboard() {
    try {
        const items = JSON.parse(localStorage.getItem('streampulse.overlayEditor.clipboard') || '[]');
        if (items.length) {
            duplicateSelection(items.map(item => (pagesOn() && item.page !== '*' ? { ...item, page: state.curPage } : item)));
        }
    } catch {}
}

export function reorder(direction) {
    const sel = new Set(state.selectedIds), arr = state.overlay.elements;
    if (!sel.size) return;
    if (direction === 'front') state.overlay.elements = [...arr.filter(e => !sel.has(e.id)), ...arr.filter(e => sel.has(e.id))];
    else if (direction === 'back') state.overlay.elements = [...arr.filter(e => sel.has(e.id)), ...arr.filter(e => !sel.has(e.id))];
    else if (direction === 'forward') {
        for (let i = arr.length - 2; i >= 0; i--) {
            if (sel.has(arr[i].id) && !sel.has(arr[i + 1].id)) [arr[i], arr[i + 1]] = [arr[i + 1], arr[i]];
        }
    } else {
        for (let i = 1; i < arr.length; i++) {
            if (sel.has(arr[i].id) && !sel.has(arr[i - 1].id)) [arr[i], arr[i - 1]] = [arr[i - 1], arr[i]];
        }
    }
    normalizeZ();
    renderCanvas();
    renderLayers();
    changed(true);
}

export function copySelectionStyle() {
    const items = selectedElements();
    if (!items[0]) return;
    const primaryEl = previewAlertElement(items[0]);
    setStyleClipboard({
        style: JSON.parse(JSON.stringify(primaryEl.style || {})),
        mediaFilter: primaryEl.mediaFilter ? JSON.parse(JSON.stringify(primaryEl.mediaFilter)) : null
    });
    toast('Style copied (borders, filters, gradients & shadows)', 'info', 1200);
}

export function pasteSelectionStyle() {
    const clip = getStyleClipboard();
    if (!clip) {
        toast('No style copied yet (use Copy Style first)', 'warn', 1500);
        return;
    }
    const items = selectedElements().filter(el => !el.locked);
    if (!items.length) return;
    items.forEach(el => {
        const look = (el.alert?.looks || []).find(l => l.id === alertLookSelection.get(el.id));
        const target = look || el;
        const style = JSON.parse(JSON.stringify(clip.style));
        if (look) delete style.rotate;
        target.style = { ...target.style, ...style };
        if (clip.mediaFilter) {
            target.mediaFilter = JSON.parse(JSON.stringify(clip.mediaFilter));
        }
    });
    renderCanvas();
    renderProperties();
    changed(true);
    toast(`Style pasted to ${items.length} element${items.length > 1 ? 's' : ''}`, 'ok', 1200);
}

export function runAction(act) {
    const items = selectedElements();
    if (!items.length) return;
    if (act === 'delete') deleteSelection();
    else if (act === 'duplicate') duplicateSelection();
    else if (act === 'copy-style') copySelectionStyle();
    else if (act === 'paste-style') pasteSelectionStyle();
    else if (act === 'preset') openSavePreset();
    else if (act === 'group') groupSelection();
    else if (act === 'ungroup') ungroupSelection();
    else if (['front', 'forward', 'backward', 'back'].includes(act)) reorder(act);
    else if (act === 'lock') {
        const next = !items.every(el => el.locked);
        items.forEach(el => { el.locked = next; });
        renderLayers();
        renderCanvas();
        renderProperties();
        updateStatusBar();
        changed(true);
    } else if (act === 'hide') {
        const next = items.every(el => el.visible === false);
        items.forEach(el => { el.visible = next; });
        renderLayers();
        renderCanvas();
        renderProperties();
        changed(true);
    }
}

export function alignSelection(mode) {
    const items = selectedElements().filter(el => !el.locked);
    if (!items.length) return;
    const relative = items.length > 1 && prefs.alignTo === 'selection'
        ? boundsOf(items)
        : { x: 0, y: 0, w: state.overlay.canvas.width, h: state.overlay.canvas.height };
    for (const el of items) {
        const b = visualBoxOf(el);
        const offset = alignmentOffset(b, relative, mode);
        el.x += offset.x;
        el.y += offset.y;
        el.x = Math.round(el.x);
        el.y = Math.round(el.y);
    }
    let guideX = [], guideY = [];
    if (mode === 'left') guideX = [relative.x];
    else if (mode === 'center') guideX = [relative.x + relative.w / 2];
    else if (mode === 'right') guideX = [relative.x + relative.w];
    else if (mode === 'top') guideY = [relative.y];
    else if (mode === 'middle') guideY = [relative.y + relative.h / 2];
    else if (mode === 'bottom') guideY = [relative.y + relative.h];
    showGuides(guideX, guideY);
    clearTimeout(alignSelection._timer);
    alignSelection._timer = setTimeout(() => showGuides(), 800);
    renderCanvas();
    syncGeometryInputs();
    updateStatusBar();
    changed(true);
}

export function distributeSelection(axis) {
    const items = selectedElements().filter(el => !el.locked);
    if (items.length < 3) return;
    const offsets = distributionOffsets(items.map(visualBoxOf), axis);
    items.forEach((el, index) => {
        el.x += Math.round(offsets[index].x);
        el.y += Math.round(offsets[index].y);
    });
    renderCanvas();
    syncGeometryInputs();
    changed(true);
}

// ---- Asset Uploads & Drag-and-Drop -------------------------------------------------
const UPLOAD_TYPES = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
    mp4: 'video/mp4', webm: 'video/webm', ogg: 'video/ogg',
    ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2',
    txt: 'text/plain', md: 'text/markdown', markdown: 'text/markdown'
};

export async function uploadAsset(file) {
    const type = UPLOAD_TYPES[(file.name.split('.').pop() || '').toLowerCase()] || file.type;
    const isVideo = String(type || '').startsWith('video/');
    const maxBytes = isVideo ? 1024 * 1024 * 1024 : 100 * 1024 * 1024;
    if (file.size > maxBytes) throw new Error(`That file is larger than the ${isVideo ? '1 GB' : '100 MB'} limit.`);
    if (!Object.values(UPLOAD_TYPES).includes(type)) {
        throw new Error(`${file.name}: only PNG, JPEG, GIF, WebP, SVG, MP4, WebM, OGG, TTF, OTF, WOFF, WOFF2, TXT and MD files are supported.`);
    }
    let response;
    try {
        response = await fetch('/api/custom-overlays/assets', {
            method: 'POST',
            headers: { 'Content-Type': type, 'X-Asset-Name': file.name.replace(/[^\x20-\x7e]+/g, '-') },
            body: file
        });
    } catch {
        throw new Error('Upload failed. Is the StreamPulse server running?');
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Asset upload failed');
    return data.url;
}

export function fitToMedia(el, url, type) {
    return new Promise(resolve => {
        const probe = document.createElement(type === 'video' ? 'video' : 'img');
        let settled = false;
        const done = () => {
            if (settled) return;
            settled = true;
            if (type === 'video') {
                try { probe.pause(); probe.removeAttribute('src'); probe.load(); } catch {}
            }
            resolve();
        };
        probe.onerror = done;
        const onSize = (w, h) => {
            if (!w || !h) return done();
            const scale = Math.min(1, 960 / w, 540 / h);
            el.width = Math.max(MIN_SIZE, Math.round(w * scale));
            el.height = Math.max(MIN_SIZE, Math.round(h * scale));
            el.x = Math.round((state.overlay.canvas.width - el.width) / 2);
            el.y = Math.round((state.overlay.canvas.height - el.height) / 2);
            done();
        };
        if (type === 'video') {
            probe.preload = 'metadata';
            probe.onloadedmetadata = () => onSize(probe.videoWidth, probe.videoHeight);
        } else {
            probe.onload = () => onSize(probe.naturalWidth, probe.naturalHeight);
        }
        probe.src = url;
        setTimeout(done, 4000);
    });
}

export async function addMediaFiles(files, point) {
    for (const file of files) {
        try {
            const type = file.type.startsWith('video/') ? 'video' : 'image';
            const url = await uploadAsset(file);
            const el = createElementData(type, { src: url });
            await fitToMedia(el, url, type);
            if (point) {
                el.x = Math.round(point.x - el.width / 2);
                el.y = Math.round(point.y - el.height / 2);
            }
            state.overlay.elements.push(el);
            normalizeZ();
            renderCanvas();
            renderLayers();
            setSelection([el.id]);
            changed(true);
        } catch (error) {
            toast(error.message, 'error', 5000);
        }
    }
}

// ---- Asset Picker Dialog ----------------------------------------------------------
const assetDialog = $('asset-dialog'), assetGrid = $('asset-grid'), assetSearch = $('asset-search');
let libraryAssets = [], pickerTarget = null, pickerOnPick = null, assetBrowser = null, slideBrowser = null;
let pickerSession = 0;

export function renderAssetGrid() {
    const el = state.overlay.elements.find(item => item.id === pickerTarget);
    if (!el || !assetGrid) return;
    if (shared.cleanupMedia) shared.cleanupMedia(assetGrid);
    const query = assetSearch ? assetSearch.value.trim().toLowerCase() : '';
    const wanted = TEXT_TYPES.has(el.type) ? 'text' : el.type === 'video' ? 'video' : 'image';
    const current = TEXT_TYPES.has(el.type) ? el.source?.path : el.type === 'alert' ? el.alert?.sampleImage : el.src;
    const pool = libraryAssets.filter(asset => asset.kind === wanted);
    const matches = assetBrowser ? assetBrowser.filter(pool) : pool.filter(asset => asset.label.toLowerCase().includes(query));
    assetGrid.innerHTML = matches.length
        ? matches.map(asset => `
            <div class="asset-tile" data-url="${esc(asset.url)}" ${asset.url === current ? 'aria-current="true"' : ''} title="${esc(asset.label)}" role="button" tabindex="0">
                <span class="thumb">
                    ${asset.kind === 'text' ? '<span style="font-size:2rem">¶</span>' : asset.kind === 'video' ? `<video src="${esc(asset.url)}" muted preload="none"></video>` : `<img src="${esc(asset.url)}" loading="lazy" decoding="async" alt="">`}
                    <span class="asset-tile-actions">
                        <a class="asset-tile-act" href="${esc(asset.url)}" download="${esc(asset.name || asset.label)}" title="Download file to computer" onclick="event.stopPropagation()"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg></a>
                        ${asset.kind === 'image' ? `<button type="button" class="asset-tile-act crop-act" data-url="${esc(asset.url)}" data-name="${esc(asset.name)}" title="Crop &amp; edit image" onclick="event.stopPropagation()"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6.13 1L6 16a2 2 0 0 0 2 2h15"/><path d="M1 6.13L16 6a2 2 0 0 1 2 2v15"/></svg></button>` : ''}
                    </span>
                </span>
                <span class="cap">${esc(asset.label)}</span>
            </div>`).join('')
        : `<p class="hint">No ${wanted} assets${pool.length ? ' match these filters' : ' uploaded yet — use the Upload field'}.</p>`;
}

export async function openAssetPicker(targetId, onPick = null) {
    const el = targetId ? byId(targetId) : primary();
    if (!el || !['image', 'video', 'pattern', 'alert', 'speaker-badge', ...TEXT_TYPES].includes(el.type)) return;
    if (!assetBrowser) {
        const { mountAssetBrowser } = await import('../asset-browser.js');
        assetBrowser = mountAssetBrowser({ search: assetSearch, key: 'overlay-assets', onChange: renderAssetGrid });
    }
    pickerTarget = el.id;
    const session = ++pickerSession;
    pickerOnPick = typeof onPick === 'function' ? onPick : null;
    if (typeof window !== 'undefined' && typeof openImageCropper === 'function') window.openImageCropper = openImageCropper;
    const titleEl = $('asset-title');
    if (titleEl) titleEl.textContent = TEXT_TYPES.has(el.type) ? 'Choose a text or Markdown file' : `Choose ${el.type === 'video' ? 'a video' : 'an image'}`;
    if (assetGrid) {
        if (shared.cleanupMedia) shared.cleanupMedia(assetGrid);
        assetGrid.innerHTML = '<p class="hint">Loading…</p>';
    }
    if (assetDialog) assetDialog.showModal();
    try {
        const response = await fetch('/api/custom-overlays/assets', { cache: 'no-store' });
        if (!response.ok) throw new Error();
        const assets = await response.json();
        if (session !== pickerSession) return;
        libraryAssets = assets;
        renderAssetGrid();
    } catch {
        if (session !== pickerSession) return;
        if (assetGrid) assetGrid.innerHTML = '<p class="hint">Could not load assets. Is the StreamPulse server running?</p>';
    }
}

// ---- Slideshow Picker Dialog ------------------------------------------------------
const slideDialog = $('slide-dialog'), slideGrid = $('slide-grid');
let slidePicked = new Set(), slideShown = [];

export function renderSlideGrid() {
    const el = state.overlay.elements.find(item => item.id === pickerTarget);
    if (!el || !slideGrid) return;
    if (shared.cleanupMedia) shared.cleanupMedia(slideGrid);
    const kinds = el.slideshow?.kinds || 'image';
    const pool = libraryAssets.filter(asset => kinds === 'both' ? ['image', 'video'].includes(asset.kind) : asset.kind === (kinds === 'video' ? 'video' : 'image'));
    const query = $('slide-search')?.value.trim().toLowerCase() || '';
    slideShown = slideBrowser ? slideBrowser.filter(pool) : pool.filter(asset => asset.label.toLowerCase().includes(query));
    slideGrid.innerHTML = slideShown.length
        ? slideShown.map(asset => `<button type="button" class="asset-tile" data-name="${esc(asset.name)}" aria-pressed="${slidePicked.has(asset.name)}" title="${esc(asset.label)}"><span class="thumb">${asset.kind === 'video' ? `<video src="${esc(asset.url)}" muted preload="none"></video>` : `<img src="${esc(asset.url)}" loading="lazy" decoding="async" alt="">`}</span><span class="cap">${esc(asset.label)}</span></button>`).join('')
        : '<p class="hint">Nothing here. Upload in the Asset Library, or change the filter.</p>';
    if ($('slide-picked')) $('slide-picked').textContent = `${slidePicked.size} selected`;
}

export async function openSlidePicker() {
    const el = primary();
    if (!el || el.type !== 'slideshow') return;
    if (!slideBrowser) {
        const { mountAssetBrowser } = await import('../asset-browser.js');
        slideBrowser = mountAssetBrowser({ search: $('slide-search'), key: 'overlay-slideshows', onChange: renderSlideGrid });
    }
    pickerTarget = el.id;
    slidePicked = new Set(el.slideshow?.files || []);
    if (slideGrid) {
        if (shared.cleanupMedia) shared.cleanupMedia(slideGrid);
        slideGrid.innerHTML = '<p class="hint">Loading…</p>';
    }
    if (slideDialog) slideDialog.showModal();
    await loadAssetTags();
    libraryAssets = inspectorAssets;
    renderSlideGrid();
}

// ---- Presets System ---------------------------------------------------------------
const presetDialog = $('preset-dialog'), presetSaveDialog = $('preset-save-dialog');
let userPresets = [], presetCategory = 'All';

async function loadUserPresets() {
    try {
        const response = await fetch('/api/overlay-presets', { cache: 'no-store' });
        userPresets = response.ok ? await response.json() : [];
    } catch {
        userPresets = [];
    }
}

const allPresets = () => [...(window.OverlayPresets?.list() || []), ...userPresets];
const presetAvailable = preset => !preset.requires || (preset.requires === 'weather' ? state.liveStatus.weather?.enabled : true);

function presetThumb(preset) {
    const parts = preset.elements.map(el => {
        const s = el.style || {};
        const rect = `x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}"`;
        if (el.type === 'cutout') {
            const rx = el.cutout?.shape === 'circle' ? Math.min(el.width, el.height) / 2 : (s.borderRadius || 0);
            return `<rect ${rect} rx="${rx}" fill="rgba(6,182,212,0.12)" stroke="#38bdf8" stroke-dasharray="10 6" stroke-width="2.5"/>`;
        }
        if (el.type === 'shape') {
            const fill = s.shape === 'ellipse' || s.background === 'transparent' ? (s.fill && s.background !== 'transparent' ? s.fill : s.background) : s.background;
            const stroke = s.borderWidth ? `stroke="${esc(s.borderColor)}" stroke-width="${s.borderWidth}"` : '';
            return s.shape === 'ellipse'
                ? `<ellipse cx="${el.x + el.width / 2}" cy="${el.y + el.height / 2}" rx="${el.width / 2}" ry="${el.height / 2}" fill="${esc(fill)}" ${stroke}/>`
                : `<rect ${rect} rx="${s.borderRadius || 0}" fill="${esc(fill)}" ${stroke}/>`;
        }
        if (el.type === 'icon') {
            const cx = el.x + el.width / 2, cy = el.y + el.height / 2, r = Math.min(el.width, el.height) * 0.35;
            return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${esc(s.color || '#fff')}" opacity="0.85"/>`;
        }
        if (el.type === 'text' || el.type === 'random-text' || el.type === 'markdown') {
            const size = Math.min(s.fontSize || 24, el.height);
            const anchor = s.textAlign === 'center' ? 'middle' : s.textAlign === 'right' ? 'end' : 'start';
            const x = s.textAlign === 'center' ? el.x + el.width / 2 : s.textAlign === 'right' ? el.x + el.width : el.x;
            const y = s.verticalAlign === 'top' ? el.y + size * 0.6 : el.y + el.height / 2;
            const label = String(shared.expandVariables ? shared.expandVariables(String(el.content ?? '').split('\n')[0], state.liveStatus, {}, true) : el.content || '').slice(0, 60);
            return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${s.fontWeight || 400}" fill="${esc(s.color || '#fff')}" text-anchor="${anchor}" dominant-baseline="middle" font-family="sans-serif">${esc(label)}</text>`;
        }
        if (el.type === 'progress') {
            return `<rect ${rect} rx="${el.height / 2}" fill="rgba(255,255,255,0.25)"/><rect x="${el.x}" y="${el.y}" width="${el.width * 0.6}" height="${el.height}" rx="${el.height / 2}" fill="${esc(s.color || '#3fb950')}"/>`;
        }
        if (el.type === 'poll') {
            const color = esc(el.poll?.accent || '#a78bfa');
            return `<rect ${rect} rx="10" fill="${esc(s.background || '#111827')}"/><text x="${el.x + 10}" y="${el.y + 24}" font-size="14" fill="${esc(s.color || '#fff')}" font-family="sans-serif">Poll question</text>${[0.75, 0.5, 0.25].map((width, i) => `<rect x="${el.x + 10}" y="${el.y + 44 + i * 28}" width="${(el.width - 20) * width}" height="12" rx="6" fill="${color}"/>`).join('')}`;
        }
        return `<rect ${rect} fill="rgba(128,128,128,0.25)" stroke="#8b949e" stroke-dasharray="6 4" stroke-width="2"/>`;
    }).join('');
    return `<svg viewBox="-8 -8 ${preset.width + 16} ${preset.height + 16}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><g>${parts}</g></svg>`;
}

export function renderPresets() {
    const query = $('preset-search')?.value.trim().toLowerCase() || '';
    const available = allPresets().filter(presetAvailable);
    const categories = ['All', ...new Set(available.map(preset => preset.category))];
    if (!categories.includes(presetCategory)) presetCategory = 'All';
    if ($('preset-cats')) {
        $('preset-cats').innerHTML = categories.map(name => `<button type="button" data-cat="${esc(name)}" aria-pressed="${name === presetCategory}">${esc(name)}</button>`).join('');
    }
    const matches = available.filter(preset => (presetCategory === 'All' || preset.category === presetCategory) && `${preset.name} ${preset.category} ${preset.description || ''}`.toLowerCase().includes(query));
    if ($('preset-grid')) {
        $('preset-grid').innerHTML = matches.length
            ? matches.map(preset => `<div class="preset-card-wrap" style="position:relative"><button type="button" class="preset-card" data-preset-id="${esc(preset.id)}" style="width:100%"><span class="thumb">${presetThumb(preset)}</span><span class="cap"><strong>${esc(preset.name)}</strong><small>${esc(preset.description || `${preset.elements.length} element${preset.elements.length > 1 ? 's' : ''}`)}</small></span></button>${preset.builtin ? '' : `<button type="button" class="del danger" data-del-preset="${esc(preset.id)}" title="Delete this preset" aria-label="Delete preset ${esc(preset.name)}">×</button>`}</div>`).join('')
            : '<p class="hint">No presets match.</p>';
    }
    const hidden = allPresets().some(preset => !presetAvailable(preset));
    if ($('preset-note')) {
        $('preset-note').hidden = !hidden;
        if (hidden) $('preset-note').textContent = 'Weather presets are hidden because weather is turned off. Enable it in the Config Editor to use them.';
    }
}

export async function openPresets() {
    if ($('preset-search')) $('preset-search').value = '';
    await loadUserPresets();
    renderPresets();
    presetDialog?.showModal();
}

export function placePreset(preset) {
    const sharedGroup = uid('group');
    const groupMap = new Map();
    const originX = Math.round(state.overlay.canvas.width / 2 - preset.width / 2);
    const originY = Math.round(state.overlay.canvas.height / 2 - preset.height / 2);
    const made = preset.elements.map((def, index) => {
        const copy = JSON.parse(JSON.stringify(def));
        const base = createElementData(copy.type);
        delete copy.page; delete copy.id;
        const el = Object.assign(base, copy, { style: { ...base.style, ...copy.style } });
        if (copy.progress) el.progress = { ...base.progress, ...copy.progress };
        if (copy.cutout) el.cutout = { ...base.cutout, ...copy.cutout };
        if (copy.mediaFilter) el.mediaFilter = JSON.parse(JSON.stringify(copy.mediaFilter));
        el.id = uid(el.type);
        el.x = originX + (Number(copy.x) || 0);
        el.y = originY + (Number(copy.y) || 0);
        el.locked = false;
        el.visible = true;
        el.zIndex = state.overlay.elements.length + index;
        if (preset.builtin) {
            el.group = preset.elements.length > 1 ? sharedGroup : '';
            el.groupName = preset.elements.length > 1 ? preset.name : '';
        } else if (copy.group) {
            if (!groupMap.has(copy.group)) groupMap.set(copy.group, uid('group'));
            el.group = groupMap.get(copy.group);
            el.groupName = copy.groupName || preset.name;
        } else {
            el.group = preset.elements.length > 1 ? sharedGroup : '';
            el.groupName = preset.elements.length > 1 ? preset.name : '';
        }
        return el;
    });
    state.overlay.elements.push(...made);
    normalizeZ();
    renderCanvas();
    renderLayers();
    setSelection(made.map(el => el.id));
    changed(true);
    toast(preset.elements.length === 1 ? `Added “${preset.name}”. Customize it in Properties.` : `Added prefab “${preset.name}” (${preset.elements.length} layers).`, 'info', 3500);
}

export function openSavePreset() {
    const items = selectedElements();
    if (!items.length) { toast('Select the elements to save first.', 'warn'); return; }
    const defaultName = items.find(el => el.groupName)?.groupName || (items.length === 1 ? items[0].name : '') || '';
    if ($('preset-name')) $('preset-name').value = defaultName;
    if ($('preset-category-list')) {
        $('preset-category-list').innerHTML = [...new Set(['My Prefabs', 'My presets', 'Camera & Frames', 'Lower Thirds', 'Stream', ...userPresets.map(preset => preset.category)])].map(name => `<option value="${esc(name)}">`).join('');
    }
    presetSaveDialog?.showModal();
    $('preset-name')?.focus();
    $('preset-name')?.select();
}

export async function saveSelectionAsPreset() {
    const items = selectedElements();
    const name = $('preset-name')?.value.trim();
    if (!items.length || !name) { toast('Give the preset a name.', 'warn'); return; }
    const box = boundsOf(items);
    const elements = items.map(el => {
        const copy = JSON.parse(JSON.stringify(el));
        delete copy.page;
        delete copy.zIndex;
        copy.x = Math.round(el.x - box.x);
        copy.y = Math.round(el.y - box.y);
        copy.locked = false;
        return copy;
    });
    const id = `preset-${Date.now().toString(36)}`;
    try {
        const response = await fetch('/api/overlay-presets', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                id, name,
                category: $('preset-category')?.value.trim() || 'My presets',
                width: Math.round(box.w),
                height: Math.round(box.h),
                elements
            })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not save the preset');
        presetSaveDialog?.close();
        toast(`Saved preset “${name}”. Find it under Add element → Presets.`, 'info', 3500);
    } catch (error) {
        toast(error.message, 'error', 5000);
    }
}

// ---- Canvas Context Menu ----------------------------------------------------------
const ctxMenu = $('canvas-ctx-menu');
export function hideContextMenu() {
    if (ctxMenu) {
        ctxMenu.classList.remove('open');
        ctxMenu.innerHTML = '';
    }
}

// ---- Server Overlay Synchronization -----------------------------------------------
function applyServerOverlay(data) {
    const next = normalizeLoaded(data);
    state.overlay = next;
    ensureCurPage();
    state.savedSnapshot = snapshot();
    state.selectedIds = new Set([...state.selectedIds].filter(id => byId(id)));
}

export async function save() {
    if (state.saving) return;
    flushHistory();
    if (!state.overlay.name.trim()) {
        state.overlay.name = state.overlay.id;
        $('overlay-name').value = state.overlay.id;
    }
    normalizeZ();
    state.saving = true;
    $('save').disabled = true;
    $('save').textContent = 'Saving…';
    try {
        if (state.isNew) {
            let taken = [];
            try {
                taken = (await (await fetch('/api/custom-overlays', { cache: 'no-store' })).json()).map(o => o.id);
            } catch { /* server will reject a clash */ }
            const base = (state.overlay.name || 'overlay').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'overlay';
            let id = base, n = 2;
            while (taken.includes(id)) id = `${base}-${n++}`;
            state.overlay.id = id;
        }
        const url = state.isNew ? '/api/custom-overlays' : `/api/custom-overlays/${encodeURIComponent(state.overlay.id)}`;
        const payload = serializeOverlayForSave();
        const submittedSnapshot = snapshot();
        let response;
        try {
            response = await fetch(url, {
                method: state.isNew ? 'POST' : 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
        } catch {
            throw new Error('Could not reach the StreamPulse server. Your changes are still here — try again.');
        }
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || `Save failed (${response.status})`);
        if (state.isNew) {
            state.isNew = false;
            history.replaceState(null, '', `?id=${encodeURIComponent(data.id)}`);
        }
        const hasNewerEdits = snapshot() !== submittedSnapshot;
        if (hasNewerEdits) {
            // Acknowledge the saved revision without replacing edits made during the request.
            state.overlay.id = data.id;
            state.overlay.revision = data.revision;
            state.overlay.updatedAt = data.updatedAt;
            state.savedSnapshot = submittedSnapshot;
        } else {
            applyServerOverlay(data);
        }
        pushHistory();
        renderAll();
        toast(`Saved revision ${state.overlay.revision}. Live overlays updated.${hasNewerEdits ? ' Newer edits are still unsaved.' : ''}`, 'success');
        if (!hasNewerEdits && state.obs?.sceneSyncEnabled !== false && state.obs?.connected && state.obs?.syncOnSave !== false) {
            syncObsState(state.curPage);
        }
    } catch (error) {
        toast(error.message, 'error', 6000);
    } finally {
        state.saving = false;
        $('save').disabled = false;
        $('save').textContent = 'Save & Push Live';
        updateHistoryUI();
    }
}

// ---- OBS WebSocket Bridge (Beta) --------------------------------------------------
export function renderObsStatusUI() {
    const enabled = Boolean(state.obs?.enabled) && state.obs?.sceneSyncEnabled !== false;
    const available = enabled && (!pagesOn() || statesModeOn());
    const topBtn = $('btn-obs-modal');
    if (topBtn) topBtn.hidden = !available;
    const addObsBtn = document.querySelector('[data-add="obs-frame"]');
    if (addObsBtn) addObsBtn.hidden = !available;
    if (!enabled) $('obs-dialog')?.close();
    const dot = $('obs-top-dot');
    if (dot) {
        dot.classList.toggle('is-connected', !!state.obs.connected);
        dot.classList.toggle('is-connecting', !state.obs.connected && !!state.obs.connecting);
        dot.classList.toggle('is-error', !state.obs.connected && !state.obs.connecting && !!state.obs.lastError);
    }
    const st = $('obs-dialog-status');
    if (st) {
        st.classList.toggle('is-connected', !!state.obs.connected);
        st.classList.toggle('is-error', !state.obs.connected && !!state.obs.lastError);
        if (state.obs.connected) {
            st.textContent = `Connected${state.obs.obsVersion ? ` · OBS ${state.obs.obsVersion}` : ''}`;
        } else if (state.obs.connecting) {
            st.textContent = 'Connecting…';
        } else if (state.obs.lastError) {
            st.textContent = `Error: ${state.obs.lastError}`;
        } else {
            st.textContent = state.obs.enabled ? 'Disconnected' : 'Disabled';
        }
    }
    const cap = $('obs-dialog-capabilities');
    if (cap) {
        if (state.obs.connected) {
            cap.hidden = false;
            cap.innerHTML = `<strong>Active Scene:</strong> ${esc(state.obs.currentProgramScene || 'Unknown')} &nbsp;·&nbsp; <strong>Move Plugin:</strong> ${state.obs.movePluginAvailable ? '<span style="color:#34d399">Detected (Hardware Filter Available)</span>' : 'Not installed (Using Built-in 60fps WebSocket Stream)'}`;
        } else if (state.obs.lastError) {
            cap.hidden = false;
            cap.innerHTML = `<span style="color:#f87171">${esc(state.obs.lastError)}</span>`;
        } else {
            cap.hidden = true;
            cap.innerHTML = '';
        }
    }
}

export async function refreshObsStatus(fetchSources = false) {
    try {
        const wasEnabled = Boolean(state.obs?.enabled) && state.obs?.sceneSyncEnabled !== false;
        const res = await fetch('/api/obs/status', { cache: 'no-store' });
        if (res.ok) {
            const st = await res.json();
            Object.assign(state.obs, st);
        }
        if (state.obs.sceneSyncEnabled !== false && state.obs.connected && (fetchSources || !state.obs.sources.length)) {
            const srcRes = await fetch('/api/obs/sources', { cache: 'no-store' });
            if (srcRes.ok) {
                const srcData = await srcRes.json();
                state.obs.scenes = srcData.scenes || [];
                state.obs.sources = srcData.sources || [];
                if (srcData.currentProgramScene) state.obs.currentProgramScene = srcData.currentProgramScene;
            }
        }
        renderObsStatusUI();
        if ((Boolean(state.obs?.enabled) && state.obs?.sceneSyncEnabled !== false) !== wasEnabled) {
            renderLayers();
            renderPageBar();
            renderProperties();
        }
    } catch { /* ignore */ }
}

export async function openObsModal() {
    if (state.obs?.sceneSyncEnabled === false) return;
    await refreshObsStatus(true);
    if ($('obs-cfg-enabled')) $('obs-cfg-enabled').checked = !!state.obs.enabled;
    if ($('obs-cfg-host')) $('obs-cfg-host').value = state.obs.host || '127.0.0.1';
    if ($('obs-cfg-port')) $('obs-cfg-port').value = String(state.obs.port || 4455);
    if ($('obs-cfg-password')) {
        $('obs-cfg-password').value = '';
        $('obs-cfg-password').placeholder = state.obs.hasPassword ? '•••••••• (Saved — leave blank to keep)' : 'Leave blank if authentication is disabled in OBS';
        if (!$('obs-cfg-clear-password')) {
            const label = document.createElement('label');
            label.className = 'row';
            label.style.gridColumn = '1 / -1';
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.id = 'obs-cfg-clear-password';
            label.append(checkbox, document.createTextNode(' Clear saved OBS password'));
            $('obs-cfg-password').parentElement.after(label);
        }
        $('obs-cfg-clear-password').checked = false;
    }
    if ($('obs-cfg-engine')) $('obs-cfg-engine').value = state.obs.motionEngine || 'auto';
    if ($('obs-cfg-sync-save')) $('obs-cfg-sync-save').checked = state.obs.syncOnSave !== false;
    renderObsStatusUI();
    $('obs-dialog')?.showModal();
}

export async function saveAndConnectObs() {
    if (state.obs?.sceneSyncEnabled === false) return;
    const btn = $('obs-save-connect');
    if (btn) { btn.disabled = true; btn.textContent = 'Connecting…'; }
    try {
        const payload = {
            enabled: !!$('obs-cfg-enabled')?.checked,
            host: $('obs-cfg-host')?.value.trim() || '127.0.0.1',
            port: Number($('obs-cfg-port')?.value) || 4455,
            motionEngine: $('obs-cfg-engine')?.value || 'auto',
            syncOnSave: $('obs-cfg-sync-save')?.checked !== false
        };
        const pw = $('obs-cfg-password')?.value || '';
        if ($('obs-cfg-clear-password')?.checked) payload.password = '';
        else if (pw) payload.password = pw;
        const res = await fetch('/api/obs/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not save OBS settings');
        if ($('obs-cfg-password')) $('obs-cfg-password').value = '';
        if ($('obs-cfg-clear-password')) $('obs-cfg-clear-password').checked = false;
        if (data.status) Object.assign(state.obs, data.status);
        await refreshObsStatus(true);
        if ($('obs-cfg-password')) {
            $('obs-cfg-password').placeholder = state.obs.hasPassword ? '•••••••• (Saved — leave blank to keep)' : 'Leave blank if authentication is disabled in OBS';
        }
        renderProperties();
        renderPageBar();
        if (state.obs.connected) {
            toast('OBS WebSocket connected', 'success', 2400);
        } else if (state.obs.enabled) {
            toast(state.obs.lastError ? `OBS: ${state.obs.lastError}` : 'OBS settings saved (waiting for OBS)', 'warn', 3500);
        } else {
            toast('OBS WebSocket disabled', 'info', 2000);
        }
    } catch (err) {
        toast(err.message, 'error', 4000);
    } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Save & Connect'; }
    }
}

export async function syncObsState(pageId) {
    if (pagesOn() && !statesModeOn()) return { ok: true, synced: 0, results: [], skipped: true };
    if (state.obs?.sceneSyncEnabled === false) return { ok: false, error: 'OBS Scene Sync module is disabled.' };
    if (!state.obs?.connected) return { ok: false, error: 'Connect to OBS WebSocket first.' };
    const hasLinked = state.overlay.elements.some(el => el.obsLink?.enabled && el.obsLink?.sourceName);
    if (!hasLinked) return { ok: false, error: 'No linked OBS sources in this overlay.' };
    try {
        const payload = serializeOverlayForSave();
        const res = await fetch('/api/obs/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                overlay: payload,
                pageId: pageId || state.curPage
            })
        });
        const data = await res.json().catch(() => ({}));
        const failed = data.results?.find(item => !item.ok);
        if (!res.ok || data.ok !== true || failed) {
            return { ...data, ok: false, error: data.error || failed?.reason || 'Could not sync active state to OBS' };
        }
        return data;
    } catch (err) {
        return { ok: false, error: err.message || 'Could not sync active state to OBS' };
    }
}

export async function snapObsLayer(el) {
    if (state.obs?.sceneSyncEnabled === false) return;
    if (!el?.obsLink?.enabled || !el.obsLink.sourceName?.trim()) {
        toast('Enter an OBS Source Name first.', 'warn', 2500);
        return;
    }
    if (!state.obs?.connected) {
        toast('Connect to OBS WebSocket first.', 'warn', 2500);
        openObsModal();
        return;
    }
    try {
        const payload = serializeOverlayForSave();
        const singleOverlay = {
            ...payload,
            elements: payload.elements.filter(item => item.id === el.id)
        };
        const res = await fetch('/api/obs/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                overlay: singleOverlay,
                pageId: state.curPage,
                instant: true
            })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.ok === false) {
            throw new Error(data.error || data.reason || 'Could not sync OBS source');
        }
        const firstErr = (data.results || []).find(r => !r.ok);
        if (firstErr) throw new Error(firstErr.reason || `Source "${el.obsLink.sourceName}" not found in OBS scene`);
        toast(`Snapped OBS source “${el.obsLink.sourceName}” to layer box`, 'success', 2200);
    } catch (err) {
        toast(err.message, 'error', 4000);
    }
}

// ---- Master Render ----------------------------------------------------------------
export function renderAll() {
    renderObsStatusUI();
    if ($('overlay-name')) $('overlay-name').value = state.overlay.name;
    renderSettings();
    renderPageBar();
    renderSetsPanel();
    syncCanvasUI();
    renderCanvas();
    renderLayers();
    renderProperties();
    updateStatusBar();
    updateHistoryUI();
}

// ---- Live Status & Alert Preview --------------------------------------------------
function refreshLiveInspector() {
    refreshNumericControls();
    refreshDisplaySourceStatus();
}

export async function refreshLiveStatus() {
    try {
        const response = await fetch('/api/status', { cache: 'no-store' });
        if (!response.ok) return;
        const before = liveSignature();
        const displayRevision = state.liveStatus?.variableDisplaysRevision;
        const prevSets = state.liveStatus?.variableSets;
        state.liveStatus = {
            ...(await response.json()),
            ...(Array.isArray(prevSets) ? { variableSets: prevSets } : {})
        };
        const vsEnabled = state.liveStatus?.modules?.variableSets !== false;
        const tabSets = $('tab-sets');
        if (tabSets) tabSets.hidden = !vsEnabled;
        if ($('menu-add-data-display')) $('menu-add-data-display').hidden = !vsEnabled;
        if (!vsEnabled && prefs.railTab === 'sets') setRailTab('layers');
        if (shared.loadLiveExtras) await shared.loadLiveExtras(state.liveStatus, state.overlay.elements);
        if (state.overlay.elements.some(el => el.type === 'data-display') && displayRevision !== state.liveStatus.variableDisplaysRevision) renderProperties();
        if (liveSignature() !== before) {
            if (prefs.live) renderCanvas();
            refreshLiveInspector();
        }
    } catch {}
}

let pendingHiddenSync = false;
let hiddenBuffersReleased = false;
let hiddenIdleTimer = 0;

function setupEditorVisibilityIdle() {
    if (typeof document === 'undefined') return;
    window.addEventListener('sp-editor-live-refresh', () => {
        if (prefs.live && !document.hidden) {
            renderCanvas();
            refreshLiveInspector();
        }
    });
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            shared.setEffectsPaused?.(true);
            document.querySelectorAll('#canvas video').forEach(v => {
                if (!v.paused) { v._pausedByHidden = true; v.pause(); }
            });
            clearTimeout(hiddenIdleTimer);
            hiddenIdleTimer = setTimeout(() => {
                if (!document.hidden) return;
                hiddenBuffersReleased = true;
                document.querySelectorAll('#canvas canvas').forEach(c => {
                    if (c.width || c.height) { c.width = 0; c.height = 0; }
                });
            }, 10000);
        } else {
            clearTimeout(hiddenIdleTimer);
            hiddenIdleTimer = 0;
            shared.setEffectsPaused?.(false);
            document.querySelectorAll('#canvas video').forEach(v => {
                if (v._pausedByHidden) {
                    delete v._pausedByHidden;
                    v.play?.().catch(() => {});
                }
            });
            if (hiddenBuffersReleased || pendingHiddenSync) {
                hiddenBuffersReleased = false;
                pendingHiddenSync = false;
                renderCanvas();
                refreshLiveInspector();
                refreshVariableSetsPanel();
                refreshLiveStatus();
            }
        }
    });
}

export function connectAlertPreview() {
    setupEditorVisibilityIdle();
    const refreshSavedDisplays = () => {
        if (!prefs.live) return;
        for (const element of state.overlay.elements || []) {
            if (element.type !== 'data-display') continue;
            const node = state.nodes.get(element.id);
            if (node) shared.renderVariableDisplay?.(node, element, effectiveLiveStatus());
        }
    };
    const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}`);
    socket.addEventListener('message', event => {
        if (typeof event.data === 'string' && !event.data.includes('"alert') && !event.data.includes('"poll-update"') && !event.data.includes('"subathon-poll-update"') && !event.data.includes('"custom-overlay-page"') && !event.data.includes('"custom-overlay-variant"') && !event.data.includes('"obs-status"') && !event.data.includes('"obs-audio-meter"') && !event.data.includes('"variables-update"') && !event.data.includes('"variable-displays-update"')) return;
        let message; try { message = JSON.parse(event.data); } catch { return; }
        if (message.type === 'obs-audio-meter') {
            if (!document.hidden) handleSpeakerMeter(message.data);
            return;
        }
        if (message.type === 'obs-status' && message.data) {
            const wasEnabled = state.obs.sceneSyncEnabled;
            Object.assign(state.obs, message.data);
            if (!state.obs.connected || state.obs.speakerBadgesEnabled === false) clearSpeakerMeters();
            renderObsStatusUI();
            if (wasEnabled !== state.obs.sceneSyncEnabled) {
                renderLayers();
                renderPageBar();
                renderProperties();
            }
            if (state.obs.sceneSyncEnabled !== false && message.data.connected && !state.obs.sources.length) {
                refreshObsStatus(true);
            }
            return;
        }
        if (message.type === 'custom-overlay-page' && message.data?.id === state.overlay?.id) {
            setLiveState(message.data);
            return;
        }
        if (message.type === 'custom-overlay-variant' && message.data?.id === state.overlay?.id) {
            setLiveVariantState(message.data);
            return;
        }
        if (message.type === 'variable-displays-update' && message.data) {
            shared.setDisplayLibrary(message.data);
            state.liveStatus.variableDisplays = message.data.displays;
            state.liveStatus.variableDisplaysRevision = message.data.revision;
            if (document.hidden) { pendingHiddenSync = true; refreshSavedDisplays(); return; }
            renderCanvas();
            renderProperties();
            return;
        }
        if (message.type === 'variables-update' && message.data) {
            const before = liveSignature();
            const rotated = applyEditorVariablesUpdate(message.data);
            refreshSavedDisplays();
            const vsEnabled = message.data.variableSetsEnabled !== false;
            if (!vsEnabled && prefs.railTab === 'sets') setRailTab('layers');
            if (document.hidden) {
                pendingHiddenSync = true;
                return;
            }
            if (rotated) {
                refreshLiveInspector();
                return;
            }
            if (liveSignature() !== before) {
                if (prefs.live) renderCanvas();
                refreshLiveInspector();
            }
            refreshVariableSetsPanel();
            return;
        }
        if (message.type === 'poll-update') {
            state.liveStatus.poll = message.data;
            if (document.hidden) {
                pendingHiddenSync = true;
                return;
            }
            if (prefs.live) renderCanvas();
            return;
        }
        if (message.type === 'subathon-poll-update') {
            state.liveStatus.subathon = { ...(state.liveStatus.subathon || {}), poll: message.data };
            if (document.hidden) {
                pendingHiddenSync = true;
                return;
            }
            if (prefs.live) renderCanvas();
            return;
        }
        if (message.type === 'alert-skip' || message.type === 'alert-clear') {
            for (const node of state.nodes.values()) if (node._alertHandle) node._alertHandle.stop();
            return;
        }
        if (message.type !== 'alert') return;
        for (const el of state.overlay.elements) {
            const node = state.nodes.get(el.id);
            if (el.type !== 'alert' || !node || el.visible === false) continue;
            const mode = el.alert?.alertMode || (el.alert?.triggers?.length ? 'selected' : 'all');
            const only = el.alert?.triggers || [];
            if (mode === 'selected' && (!only.length || !only.includes(message.data?.trigger))) continue;
            if (node._alertHandle) node._alertHandle.stop();
            node._alertHandle = shared.playAlert ? shared.playAlert(node, el, message.data, {
                sound: false,
                onEnd: () => { node._sig = null; renderCanvas(); }
            }) : null;
        }
    });
    socket.addEventListener('close', () => { clearSpeakerMeters(); setTimeout(connectAlertPreview, 3000); });
    window.addEventListener('pagehide', clearSpeakerMeters, { once: true });
}

export function syncToggles() {
    $('toggle-snap')?.setAttribute('aria-pressed', String(prefs.snap));
    if ($('snap-opt-align')) $('snap-opt-align').checked = prefs.snapAlign !== false;
    if ($('snap-opt-spacing')) $('snap-opt-spacing').checked = prefs.snapSpacing !== false;
    if ($('snap-opt-dimensions')) $('snap-opt-dimensions').checked = prefs.snapDimensions !== false;
    $('toggle-grid')?.setAttribute('aria-pressed', String(prefs.grid));
    $('toggle-safe')?.setAttribute('aria-pressed', String(!!prefs.safeZones));
    $('toggle-edge-distances')?.setAttribute('aria-pressed', String(!!prefs.edgeDistances));
    $('toggle-live')?.setAttribute('aria-pressed', String(prefs.live));
    $('toggle-fx')?.setAttribute('aria-pressed', String(prefs.fx));
    $('view-options-btn')?.setAttribute('aria-pressed', String(Boolean(prefs.grid || prefs.safeZones)));
    $('safe-zones')?.classList.toggle('on', !!prefs.safeZones);
    if (shared.setEffectsPaused) shared.setEffectsPaused(!prefs.fx);
    if (window.OverlayFilters?.setEffectsPaused) window.OverlayFilters.setEffectsPaused(!prefs.fx);
    if (window.OverlayRetro?.setEffectsPaused) window.OverlayRetro.setEffectsPaused(!prefs.fx);
}

// ---- Global Event Listeners Setup -------------------------------------------------
function initEventListeners() {
    // Toolbar toggle buttons
    $('toggle-snap')?.addEventListener('click', () => { prefs.snap = !prefs.snap; savePrefs(); syncToggles(); });
    const snapWrap = $('snap-menu-wrap');
    const viewWrap = $('view-menu-wrap');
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
    $('snap-opt-align')?.addEventListener('change', e => { prefs.snapAlign = e.target.checked; savePrefs(); });
    $('snap-opt-spacing')?.addEventListener('change', e => { prefs.snapSpacing = e.target.checked; savePrefs(); });
    $('snap-opt-dimensions')?.addEventListener('change', e => { prefs.snapDimensions = e.target.checked; savePrefs(); });
    $('toggle-grid')?.addEventListener('click', () => { prefs.grid = !prefs.grid; savePrefs(); syncToggles(); syncCanvasUI(); });
    $('toggle-safe')?.addEventListener('click', () => { prefs.safeZones = !prefs.safeZones; savePrefs(); syncToggles(); syncCanvasUI(); });
    $('toggle-edge-distances')?.addEventListener('click', () => { prefs.edgeDistances = !prefs.edgeDistances; savePrefs(); syncToggles(); renderSelectionUI(); });
    $('toggle-fx')?.addEventListener('click', () => { prefs.fx = !prefs.fx; savePrefs(); syncToggles(); });
    $('toggle-live')?.addEventListener('click', () => { prefs.live = !prefs.live; savePrefs(); syncToggles(); renderCanvas(); });

    // Zoom and Fit buttons
    $('zoom-in')?.addEventListener('click', () => zoomAt(state.zoom * 1.25));
    $('zoom-out')?.addEventListener('click', () => zoomAt(state.zoom / 1.25));
    $('zoom-reset')?.addEventListener('click', () => zoomAt(1));
    $('fit-view')?.addEventListener('click', () => fitView());

    // Undo / Redo buttons
    $('undo')?.addEventListener('click', undo);
    $('redo')?.addEventListener('click', redo);

    // Help Dialog
    $('help')?.addEventListener('click', () => $('help-dialog')?.showModal());
    $('help-close')?.addEventListener('click', () => $('help-dialog')?.close());

    // OBS WebSocket Dialog (Beta)
    $('btn-obs-modal')?.addEventListener('click', () => openObsModal());
    $('obs-close')?.addEventListener('click', () => $('obs-dialog')?.close());
    $('obs-save-connect')?.addEventListener('click', () => saveAndConnectObs());
    $('obs-sync-now')?.addEventListener('click', async () => {
        if (!state.obs?.connected) {
            toast('Connect to OBS WebSocket first.', 'warn', 2400);
            return;
        }
        const result = await syncObsState(state.curPage);
        toast(result.ok ? 'Synced active state to OBS' : result.error, result.ok ? 'success' : 'error', result.ok ? 2000 : 4000);
    });

    // Overlay Name
    $('overlay-name')?.addEventListener('input', event => { state.overlay.name = event.target.value; changed(false); });
    $('overlay-name')?.addEventListener('keydown', event => { if (event.key === 'Enter') event.target.blur(); });
    $('overlay-name')?.addEventListener('change', () => {
        if (!state.overlay.name.trim()) { state.overlay.name = state.overlay.id; $('overlay-name').value = state.overlay.id; }
        changed(true);
    });

    const runtimeUrl = () => `${location.origin}/custom-overlay.html?id=${encodeURIComponent(state.overlay.id)}`;
    $('preview')?.addEventListener('click', () => {
        if (state.isNew) toast('Save the overlay first so the runtime has something to load.', 'warn');
        const link = document.createElement('a');
        link.href = `${runtimeUrl()}&preview=true`;
        link.target = '_blank';
        link.rel = 'noopener';
        link.click();
    });
    $('copy-url')?.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(runtimeUrl());
            toast(`Copied. Use a ${state.overlay.canvas.width} × ${state.overlay.canvas.height} browser source in OBS.${state.isNew ? ' Save first.' : ''}`, 'success', 4200);
        } catch {
            if (window.StreamPulse?.prompt) {
                await window.StreamPulse.prompt('Copy OBS Browser-Source URL', 'Copy this OBS browser-source URL:', runtimeUrl());
            } else {
                window.prompt('Copy this OBS browser-source URL:', runtimeUrl());
            }
        }
    });

    // Save button
    $('save')?.addEventListener('click', save);

    // Revisions Dialog
    const revisionDialog = $('revision-dialog');
    $('revisions')?.addEventListener('click', async () => {
        if (state.isNew) { toast('Save the overlay first. History starts with the second save.', 'warn'); return; }
        const list = $('revision-list');
        if (list) list.innerHTML = '<p class="hint">Loading…</p>';
        revisionDialog?.showModal();
        try {
            const data = await (await fetch(`/api/custom-overlays/${encodeURIComponent(state.overlay.id)}/history`, { cache: 'no-store' })).json();
            if (list) {
                list.innerHTML = data.revisions.length
                    ? data.revisions.map(rev => `<div class="rev"><span><b>Revision ${rev.revision}</b>${rev.name ? ` · ${esc(rev.name)}` : ''}<small>${rev.updatedAt ? esc(new Date(rev.updatedAt).toLocaleString()) : 'Earlier save'} · ${rev.elementCount} element${rev.elementCount === 1 ? '' : 's'}</small></span><button type="button" data-rev="${rev.revision}">Restore</button></div>`).join('')
                    : '<p class="hint">No earlier revisions yet. They appear after you save again.</p>';
            }
        } catch {
            if (list) list.innerHTML = '<p class="hint">Could not load history.</p>';
        }
    });
    $('revision-close')?.addEventListener('click', () => revisionDialog?.close());
    $('revision-list')?.addEventListener('click', async event => {
        const revision = event.target.closest('[data-rev]')?.dataset.rev;
        if (!revision) return;
        try {
            const response = await fetch(`/api/custom-overlays/${encodeURIComponent(state.overlay.id)}/history/${revision}`, { cache: 'no-store' });
            if (!response.ok) throw new Error('That revision is no longer available.');
            const old = normalizeLoaded(await response.json());
            flushHistory();
            state.overlay.name = old.name || state.overlay.name;
            state.overlay.canvas = old.canvas;
            state.overlay.elements = old.elements;
            state.overlay.pages = old.pages;
            state.overlay.variants = old.variants;
            state.overlay.variableSetRotations = old.variableSetRotations || [];
            state.overlay.variableSetFollow = old.variableSetFollow || {};
            state.overlay.variableSetTransitions = old.variableSetTransitions || {};
            ensureCurPage();
            state.selectedIds = new Set();
            changed(true);
            renderAll();
            if (state.autoFit) fitView(true);
            revisionDialog?.close();
            toast(`Loaded revision ${revision}. Review it, then Save & Push Live to apply (Undo to go back).`, 'success', 5000);
        } catch (error) {
            toast(error.message, 'error', 4000);
        }
    });

    // Add Element Dropdown Menu
    const addMenu = $('add-menu');
    const addElementSearch = $('add-element-search');
    const addElementSearchClear = $('add-element-search-clear');
    const addElementEmptyClear = $('add-element-empty-clear');

    function filterAddElements(query) {
        const q = (query || '').trim().toLowerCase();
        if (addElementSearchClear) addElementSearchClear.hidden = !q;

        let visibleCount = 0;
        const items = addMenu?.querySelectorAll('.menu-item-btn[data-add]') || [];
        items.forEach(btn => {
            // Respect feature flags before applying the search filter.
            if (btn.id === 'menu-add-data-display' && state.liveStatus?.modules?.variableSets === false) {
                btn.hidden = true;
                return;
            }
            if (btn.dataset.add === 'obs-frame' && (!state.obs?.enabled || state.obs?.sceneSyncEnabled === false || (pagesOn() && !statesModeOn()))) {
                btn.hidden = true;
                return;
            }

            const title = btn.querySelector('.menu-item-title')?.textContent?.toLowerCase() || '';
            const desc = btn.querySelector('.menu-item-desc')?.textContent?.toLowerCase() || '';
            const keywords = btn.dataset.keywords?.toLowerCase() || '';
            const tag = btn.dataset.add?.toLowerCase() || '';

            const matches = !q || title.includes(q) || desc.includes(q) || keywords.includes(q) || tag.includes(q);
            btn.hidden = !matches;
            if (matches) visibleCount++;
        });

        // Hide empty sections & columns
        addMenu?.querySelectorAll('.menu-section').forEach(sec => {
            const hasVisible = Array.from(sec.querySelectorAll('.menu-item-btn[data-add]')).some(b => !b.hidden);
            sec.hidden = !hasVisible;
        });
        addMenu?.querySelectorAll('.menu-panel-col').forEach(col => {
            const hasVisible = Array.from(col.querySelectorAll('.menu-section')).some(s => !s.hidden);
            col.hidden = !hasVisible;
        });

        const emptyState = $('add-element-empty');
        if (emptyState) {
            emptyState.hidden = visibleCount > 0;
            const querySpan = $('add-element-empty-query');
            if (querySpan) querySpan.textContent = q;
        }
    }

    $('add-element')?.addEventListener('click', event => {
        event.stopPropagation();
        const open = addMenu.classList.toggle('open');
        $('add-element').setAttribute('aria-expanded', String(open));
        if (open) {
            if (addElementSearch) {
                addElementSearch.value = '';
                filterAddElements('');
                setTimeout(() => addElementSearch.focus(), 40);
            }
        }
    });

    addElementSearch?.addEventListener('input', () => {
        filterAddElements(addElementSearch.value);
    });

    addElementSearch?.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            event.stopPropagation();
            addMenu.classList.remove('open');
            $('add-element')?.setAttribute('aria-expanded', 'false');
            $('add-element')?.focus();
            return;
        }
        if (event.key === 'Enter') {
            event.preventDefault();
            const firstVisible = Array.from(addMenu.querySelectorAll('.menu-item-btn[data-add]')).find(b => !b.hidden);
            if (firstVisible) firstVisible.click();
        }
    });

    const clearSearch = () => {
        if (addElementSearch) {
            addElementSearch.value = '';
            filterAddElements('');
            addElementSearch.focus();
        }
    };
    addElementSearchClear?.addEventListener('click', clearSearch);
    addElementEmptyClear?.addEventListener('click', clearSearch);

    document.addEventListener('click', event => {
        if (addMenu && !addMenu.contains(event.target)) {
            addMenu.classList.remove('open');
            $('add-element')?.setAttribute('aria-expanded', 'false');
        }
    });
    addMenu?.querySelectorAll('[data-add]').forEach(button => {
        button.addEventListener('click', () => {
            const addType = button.dataset.add;
            addMenu.classList.remove('open');
            $('add-element')?.setAttribute('aria-expanded', 'false');
            if (addType === 'igdb-artwork') {
                openIgdbDialog({ isNewElement: true });
                return;
            }
            addElement(addType);
        });
    });

    // Presets UI listeners
    $('open-presets')?.addEventListener('click', () => {
        addMenu?.classList.remove('open');
        $('add-element')?.setAttribute('aria-expanded', 'false');
        openPresets();
    });
    $('preset-close')?.addEventListener('click', () => presetDialog?.close());
    $('preset-search')?.addEventListener('input', renderPresets);
    $('preset-cats')?.addEventListener('click', event => {
        const button = event.target.closest('[data-cat]');
        if (button) { presetCategory = button.dataset.cat; renderPresets(); }
    });
    $('preset-grid')?.addEventListener('click', async event => {
        const del = event.target.closest('[data-del-preset]');
        if (del) {
            const preset = userPresets.find(item => item.id === del.dataset.delPreset);
            if (!preset) return;
            const conf = window.StreamPulse?.confirm
                ? await window.StreamPulse.confirm('Delete Preset', `Delete the preset “${preset.name}”? Overlays already using it are not affected.`, { danger: true, confirmText: 'Delete' })
                : window.confirm(`Delete the preset “${preset.name}”?`);
            if (!conf) return;
            try {
                const response = await fetch(`/api/overlay-presets/${encodeURIComponent(preset.id)}`, { method: 'DELETE' });
                if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'Could not delete the preset.');
            } catch (error) {
                toast(error.message || 'Could not delete the preset.', 'error', 4000);
                return;
            }
            await loadUserPresets();
            renderPresets();
            return;
        }
        const card = event.target.closest('[data-preset-id]');
        const preset = card && allPresets().find(item => item.id === card.dataset.presetId);
        if (preset) { presetDialog?.close(); placePreset(preset); }
    });
    $('preset-save-cancel')?.addEventListener('click', () => presetSaveDialog?.close());
    $('preset-save-confirm')?.addEventListener('click', saveSelectionAsPreset);
    $('preset-name')?.addEventListener('keydown', event => { if (event.key === 'Enter') saveSelectionAsPreset(); });

    // Asset Picker Listeners
    $('asset-close')?.addEventListener('click', () => assetDialog?.close());
    assetDialog?.addEventListener('close', () => {
        assetBrowser?.cancel();
        pickerSession++;
        pickerOnPick = null;
        if (assetGrid) {
            if (shared.cleanupMedia) shared.cleanupMedia(assetGrid);
            assetGrid.innerHTML = '';
        }
    });
    $('asset-upload')?.addEventListener('change', async event => {
        const file = event.target.files[0];
        const el = state.overlay.elements.find(item => item.id === pickerTarget);
        const overlay = state.overlay;
        const session = ++pickerSession;
        const onPick = pickerOnPick;
        event.target.value = '';
        if (!file || !el) return;
        try {
            toast('Uploading…', 'info', 1500);
            const url = await uploadAsset(file);
            if (session !== pickerSession || state.overlay !== overlay || !overlay.elements.includes(el)) return;
            if (onPick) {
                pickerOnPick = null;
                assetDialog?.close();
                onPick(url);
                return;
            }
            if (TEXT_TYPES.has(el.type)) {
                assetDialog?.close();
                el.source = { ...(el.source || { split: 'lines' }), mode: 'library', path: url };
                if (shared.refreshTextSources) await shared.refreshTextSources([el]);
                renderCanvas(); renderProperties(); changed(true);
                return;
            }
            if (el.type === 'alert') {
                el.alert.sampleImage = url;
                assetDialog?.close();
                renderCanvas(); renderProperties(); changed(true);
                return;
            }
            if (el.type === 'speaker-badge') {
                el.speakerBadge = el.speakerBadge || {};
                el.speakerBadge.speaker = el.speakerBadge.speaker || {};
                el.speakerBadge.speaker.avatarSrc = url;
                assetDialog?.close();
                renderCanvas(); renderProperties(); changed(true);
                return;
            }
            const hadSource = !!el.src;
            el.src = url;
            assetDialog?.close();
            if (!hadSource && el.type !== 'pattern' && el.type !== 'procedural-pattern') await fitToMedia(el, url, el.type);
            renderCanvas(); renderProperties(); changed(true);
        } catch (error) {
            if (session !== pickerSession) return;
            toast(error.message, 'error', 5000);
        }
    });
    assetGrid?.addEventListener('click', async event => {
        const actBtn = event.target.closest('.asset-tile-act');
        if (actBtn) {
            if (actBtn.classList.contains('crop-act')) {
                const url = actBtn.dataset.url;
                const name = actBtn.dataset.name;
                openImageCropper({
                    url,
                    name,
                    onSave: async (res) => {
                        toast(res.isNew ? `Saved ${res.name}` : `Updated ${res.name}`, 'success');
                        const response = await fetch('/api/custom-overlays/assets', { cache: 'no-store' });
                        if (response.ok) libraryAssets = await response.json();
                        renderAssetGrid();
                    }
                });
            }
            return;
        }
        const tile = event.target.closest('.asset-tile');
        const el = state.overlay.elements.find(item => item.id === pickerTarget);
        if (!tile || !el) return;
        if (pickerOnPick) {
            const cb = pickerOnPick;
            pickerOnPick = null;
            assetDialog?.close();
            cb(tile.dataset.url);
            return;
        }
        if (TEXT_TYPES.has(el.type)) {
            assetDialog?.close();
            el.source = { ...(el.source || { split: 'lines' }), mode: 'library', path: tile.dataset.url };
            if (shared.refreshTextSources) await shared.refreshTextSources([el]);
            renderCanvas(); renderProperties(); changed(true);
            return;
        }
        if (el.type === 'alert') {
            el.alert.sampleImage = tile.dataset.url;
            assetDialog?.close();
            renderCanvas(); renderProperties(); changed(true);
            return;
        }
        if (el.type === 'speaker-badge') {
            el.speakerBadge = el.speakerBadge || {};
            el.speakerBadge.speaker = el.speakerBadge.speaker || {};
            el.speakerBadge.speaker.avatarSrc = tile.dataset.url;
            assetDialog?.close();
            renderCanvas(); renderProperties(); changed(true);
            return;
        }
        const hadSource = !!el.src;
        el.src = tile.dataset.url;
        assetDialog?.close();
        if (!hadSource && el.type !== 'pattern' && el.type !== 'procedural-pattern') await fitToMedia(el, el.src, el.type);
        renderCanvas(); renderProperties(); changed(true);
    });

    assetGrid?.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
            const tile = event.target.closest('.asset-tile');
            if (tile && !event.target.closest('.asset-tile-act')) {
                event.preventDefault();
                tile.click();
            }
        }
    });

    if (typeof window !== 'undefined' && typeof openImageCropper === 'function') window.openImageCropper = openImageCropper;
    document.addEventListener('click', async event => {
        const cropBtn = event.target.closest('#crop-image-btn');
        if (cropBtn) {
            const el = primary();
            if (!el || !el.src) return;
            const src = el.src;
            const assetName = el.src.startsWith('/custom-overlay-assets/') ? el.src.split('/').pop().split('?')[0] : '';
            openImageCropper({
                url: src,
                name: assetName,
                aspectRatio: el.type === 'pattern' ? (el.pattern?.aspectRatio || '1:1') : undefined,
                onSave: async (res) => {
                    const nextUrl = res.url || src;
                    el.src = nextUrl;
                    renderCanvas();
                    renderProperties();
                    changed(true);
                    toast(res.isNew ? `Saved cropped image as ${res.name}` : `Updated ${res.name}`, 'success');
                }
            });
        }
    });

    // IGDB Game Artwork Picker Listeners
    let igdbRevision = 0, igdbResults = [], igdbTargetElementId = null, igdbIsNewElement = false;

    function openIgdbDialog({ targetElementId = null, isNewElement = false } = {}) {
        igdbTargetElementId = targetElementId;
        igdbIsNewElement = isNewElement;
        igdbRevision++;
        const dialog = $('igdb-dialog');
        if (!dialog) return;
        $('igdb-grid').replaceChildren();
        $('igdb-back').hidden = true;
        $('igdb-status').textContent = 'Search IGDB for a game title to browse official covers, artwork, and screenshots.';
        dialog.showModal();
        $('igdb-query')?.focus();
    }

    function igdbButton(url, label, onClick) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'asset-tile';
        button.style.cssText = 'display:flex;flex-direction:column;align-items:center;padding:6px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12);border-radius:6px;cursor:pointer;color:#fff;text-align:center;overflow:hidden;gap:6px;';
        if (url) {
            const thumb = document.createElement('span');
            thumb.className = 'thumb';
            thumb.style.cssText = 'width:100%;aspect-ratio:16/9;overflow:hidden;border-radius:4px;display:flex;align-items:center;justify-content:center;background:#000;';
            const image = new Image();
            image.src = url;
            image.alt = '';
            image.loading = 'lazy';
            image.referrerPolicy = 'no-referrer';
            image.style.cssText = 'width:100%;height:100%;object-fit:cover;';
            thumb.appendChild(image);
            button.appendChild(thumb);
        }
        const text = document.createElement('span');
        text.className = 'cap';
        text.textContent = label;
        text.title = label;
        text.style.cssText = 'font-size:0.75rem;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;width:100%;';
        button.appendChild(text);
        button.addEventListener('click', onClick);
        $('igdb-grid')?.appendChild(button);
    }

    function showIgdbGames() {
        $('igdb-back').hidden = true;
        $('igdb-grid').replaceChildren();
        $('igdb-status').textContent = igdbResults.length ? 'Choose a game to browse its covers, artwork, and screenshots.' : 'No games found. Try another search.';
        for (const game of igdbResults) {
            igdbButton(game.cover, `${game.name}${game.year ? ` (${game.year})` : ''}`, () => showIgdbGameMedia(game.id));
        }
    }

    async function showIgdbGameMedia(gameId) {
        const revision = ++igdbRevision;
        $('igdb-grid').replaceChildren();
        $('igdb-back').hidden = false;
        $('igdb-status').textContent = 'Loading game media…';
        try {
            const res = await fetch(`/api/promos/igdb/games/${encodeURIComponent(gameId)}`);
            if (!res.ok) throw new Error((await res.json()).error || 'Could not load game media');
            const game = await res.json();
            if (revision !== igdbRevision) return;
            $('igdb-status').textContent = game.images.length ? `${game.name} — choose a cover, artwork, or screenshot:` : 'This game has no images on IGDB.';
            for (const [index, image] of game.images.entries()) {
                igdbButton(image.url, `${image.kind} ${index + 1}`, async () => {
                    $('igdb-status').textContent = 'Importing full-resolution artwork to your Asset Library…';
                    $('igdb-dialog').querySelectorAll('button,input').forEach(el => { el.disabled = true; });
                    try {
                        const importRes = await fetch('/api/promos/igdb/import', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ gameId, imageId: image.imageId })
                        });
                        if (!importRes.ok) throw new Error((await importRes.json()).error || 'Import failed');
                        const asset = await importRes.json();
                        $('igdb-dialog').close();

                        if (igdbIsNewElement || !igdbTargetElementId) {
                            const newEl = addElement('image', { src: asset.url, name: asset.label || `${game.name} Art` });
                            if (newEl) {
                                await fitToMedia(newEl, asset.url, 'image');
                                renderCanvas();
                                renderProperties();
                                renderLayers();
                                changed(true);
                                toast(`Imported artwork: ${asset.label}`, 'success');
                            }
                        } else {
                            const targetEl = state.overlay.elements.find(item => item.id === igdbTargetElementId);
                            if (targetEl) {
                                const hadSource = !!targetEl.src;
                                targetEl.src = asset.url;
                                if (!hadSource && targetEl.type !== 'pattern' && targetEl.type !== 'procedural-pattern') await fitToMedia(targetEl, asset.url, targetEl.type);
                                renderCanvas();
                                renderProperties();
                                changed(true);
                                toast(`Updated artwork: ${asset.label}`, 'success');
                            }
                        }
                    } catch (error) {
                        $('igdb-status').textContent = error.message;
                    } finally {
                        $('igdb-dialog').querySelectorAll('button,input').forEach(el => { el.disabled = false; });
                    }
                });
            }
        } catch (error) {
            if (revision === igdbRevision) $('igdb-status').textContent = error.message;
        }
    }

    $('close-igdb')?.addEventListener('click', () => $('igdb-dialog')?.close());
    $('igdb-dialog')?.addEventListener('close', () => { igdbRevision++; });
    $('igdb-back')?.addEventListener('click', () => { igdbRevision++; showIgdbGames(); });
    $('igdb-search-form')?.addEventListener('submit', async event => {
        event.preventDefault();
        const query = $('igdb-query')?.value?.trim();
        if (!query) return;
        const revision = ++igdbRevision;
        $('igdb-grid').replaceChildren();
        $('igdb-back').hidden = true;
        $('igdb-status').textContent = 'Searching IGDB…';
        try {
            const res = await fetch(`/api/promos/igdb/search?q=${encodeURIComponent(query)}`);
            if (!res.ok) throw new Error((await res.json()).error || 'Search failed');
            const data = await res.json();
            if (revision !== igdbRevision) return;
            igdbResults = data.results || [];
            showIgdbGames();
        } catch (error) {
            if (revision === igdbRevision) $('igdb-status').textContent = error.message;
        }
    });
    $('asset-igdb-btn')?.addEventListener('click', () => {
        assetDialog?.close();
        openIgdbDialog({ targetElementId: pickerTarget, isNewElement: false });
    });
    $('properties')?.addEventListener('click', event => {
        if (event.target.closest('#open-igdb')) {
            const el = selectedElements()[0];
            if (el) openIgdbDialog({ targetElementId: el.id, isNewElement: false });
        }
    });

    // Slideshow Picker Listeners
    slideGrid?.addEventListener('click', event => {
        const tile = event.target.closest('[data-name]');
        if (!tile) return;
        slidePicked.has(tile.dataset.name) ? slidePicked.delete(tile.dataset.name) : slidePicked.add(tile.dataset.name);
        renderSlideGrid();
    });
    $('slide-all')?.addEventListener('click', () => { slideShown.forEach(asset => slidePicked.add(asset.name)); renderSlideGrid(); });
    $('slide-none')?.addEventListener('click', () => { slidePicked.clear(); renderSlideGrid(); });
    $('slide-done')?.addEventListener('click', () => {
        const el = state.overlay.elements.find(item => item.id === pickerTarget);
        slideDialog?.close();
        if (!el) return;
        const order = libraryAssets.map(asset => asset.name);
        const files = [...slidePicked].sort((a, b) => order.indexOf(a) - order.indexOf(b));
        el.slideshow = { ...el.slideshow, files };
        renderCanvas(); renderProperties(); changed(false);
    });
    $('slide-close')?.addEventListener('click', () => slideDialog?.close());
    slideDialog?.addEventListener('close', () => {
        slideBrowser?.cancel();
        if (slideGrid) {
            if (shared.cleanupMedia) shared.cleanupMedia(slideGrid);
            slideGrid.innerHTML = '';
        }
    });

    // Canvas Drag and Drop & Paste
    if (stage) {
        stage.addEventListener('dragover', event => {
            if ([...(event.dataTransfer?.types || [])].includes('Files')) {
                event.preventDefault();
                stage.classList.add('drop-target');
            }
        });
        stage.addEventListener('dragleave', event => {
            if (!stage.contains(event.relatedTarget)) stage.classList.remove('drop-target');
        });
        stage.addEventListener('drop', event => {
            event.preventDefault();
            stage.classList.remove('drop-target');
            const files = [...(event.dataTransfer?.files || [])].filter(file => file.type.startsWith('image/') || file.type.startsWith('video/'));
            if (!files.length) { toast('Drop an image or video file.', 'warn'); return; }
            addMediaFiles(files, toLogical(event.clientX, event.clientY));
        });
    }

    document.addEventListener('paste', event => {
        if (event.target.matches('input:not([type="range"]):not([type="checkbox"]):not([type="color"]), textarea, select')) return;
        const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
        const files = [...(event.clipboardData?.files || [])]
            .filter(file => file.type.startsWith('image/') || file.type.startsWith('video/'))
            .map(file => /^(image|blob)\.\w+$/i.test(file.name) ? new File([file], `pasted-${stamp}.${file.type.split('/')[1].replace('jpeg', 'jpg').replace('svg+xml', 'svg')}`, { type: file.type }) : file);
        event.preventDefault();
        if (files.length) {
            toast(`Uploading ${files.length} pasted file${files.length > 1 ? 's' : ''}…`, 'info', 1500);
            addMediaFiles(files);
        } else {
            pasteClipboard();
        }
    });

    // Canvas Context Menu
    document.addEventListener('click', event => {
        if (!event.target.closest('#canvas-ctx-menu')) hideContextMenu();
    });

    stage?.addEventListener('contextmenu', event => {
        if (!event.target.closest('#stage')) return;
        event.preventDefault();

        const targetNode = event.target.closest('.canvas-element');
        if (targetNode) {
            const elId = [...state.nodes.entries()].find(([, n]) => n === targetNode)?.[0];
            if (elId && !state.selectedIds.has(elId)) {
                setSelection([elId]);
            }
        }

        const items = selectedElements();
        const hasSelection = items.length > 0;
        let hasClipboard = false;
        try { hasClipboard = Boolean(localStorage.getItem('streampulse.overlayEditor.clipboard')); } catch {}
        const isMulti = items.length > 1;
        const allLocked = hasSelection && items.every(el => el.locked);
        const hasGroup = hasSelection && items.some(el => el.group);
        const modKey = /Mac|iPod|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';
        const altKey = /Mac|iPod|iPhone|iPad/.test(navigator.platform) ? '⌥' : 'Alt+';
        const hasStyleClip = Boolean(getStyleClipboard());

        let menuHtml = '';
        if (hasSelection) {
            menuHtml += `<button type="button" class="ctx-item" data-ctx-act="duplicate"><span>Duplicate</span><kbd>${modKey}D</kbd></button>`;
            menuHtml += `<button type="button" class="ctx-item" data-ctx-act="copy"><span>Copy</span><kbd>${modKey}C</kbd></button>`;
            if (hasClipboard) {
                menuHtml += `<button type="button" class="ctx-item" data-ctx-act="paste"><span>Paste</span><kbd>${modKey}V</kbd></button>`;
            }
            menuHtml += `<button type="button" class="ctx-item" data-ctx-act="copy-style"><span>Copy Style</span><kbd>${modKey}${altKey}C</kbd></button>`;
            if (hasStyleClip) {
                menuHtml += `<button type="button" class="ctx-item" data-ctx-act="paste-style"><span>Paste Style</span><kbd>${modKey}${altKey}V</kbd></button>`;
            }
            menuHtml += `<div class="ctx-divider"></div>`;
            menuHtml += `<button type="button" class="ctx-item" data-ctx-act="front"><span>Bring to Front</span><kbd>${modKey}⇧]</kbd></button>`;
            menuHtml += `<button type="button" class="ctx-item" data-ctx-act="forward"><span>Bring Forward</span><kbd>${modKey}]</kbd></button>`;
            menuHtml += `<button type="button" class="ctx-item" data-ctx-act="backward"><span>Send Backward</span><kbd>${modKey}[</kbd></button>`;
            menuHtml += `<button type="button" class="ctx-item" data-ctx-act="back"><span>Send to Back</span><kbd>${modKey}⇧[</kbd></button>`;
            menuHtml += `<div class="ctx-divider"></div>`;
            if (isMulti) {
                menuHtml += `<button type="button" class="ctx-item" data-ctx-act="group"><span>Group</span><kbd>${modKey}G</kbd></button>`;
            }
            if (hasGroup) {
                menuHtml += `<button type="button" class="ctx-item" data-ctx-act="ungroup"><span>Ungroup</span><kbd>${modKey}⇧G</kbd></button>`;
            }
            menuHtml += `<button type="button" class="ctx-item" data-ctx-act="preset"><span>Save as Prefab / Preset…</span></button>`;
            menuHtml += `<button type="button" class="ctx-item" data-ctx-act="lock"><span>${allLocked ? 'Unlock' : 'Lock'}</span></button>`;
            menuHtml += `<button type="button" class="ctx-item" data-ctx-act="hide"><span>${items.every(el => el.visible === false) ? 'Show' : 'Hide'}</span></button>`;
            menuHtml += `<div class="ctx-divider"></div>`;
            menuHtml += `<button type="button" class="ctx-item danger" data-ctx-act="delete"><span>Delete</span><kbd>Del</kbd></button>`;
        } else {
            if (hasClipboard) {
                menuHtml += `<button type="button" class="ctx-item" data-ctx-act="paste"><span>Paste</span><kbd>${modKey}V</kbd></button>`;
                menuHtml += `<div class="ctx-divider"></div>`;
            }
            menuHtml += `<button type="button" class="ctx-item" data-ctx-act="fit"><span>Fit to Screen</span><kbd>${modKey}0</kbd></button>`;
            menuHtml += `<button type="button" class="ctx-item" data-ctx-act="select-all"><span>Select All</span><kbd>${modKey}A</kbd></button>`;
        }

        if (ctxMenu) {
            ctxMenu.innerHTML = menuHtml;
            ctxMenu.classList.add('open');
            const menuRect = ctxMenu.getBoundingClientRect();
            const posX = Math.min(event.clientX, window.innerWidth - menuRect.width - 8);
            const posY = Math.min(event.clientY, window.innerHeight - menuRect.height - 8);
            ctxMenu.style.left = `${Math.max(8, posX)}px`;
            ctxMenu.style.top = `${Math.max(8, posY)}px`;
        }
    });

    ctxMenu?.addEventListener('click', event => {
        const btn = event.target.closest('[data-ctx-act]');
        if (!btn) return;
        const act = btn.dataset.ctxAct;
        hideContextMenu();
        if (act === 'duplicate') duplicateSelection();
        else if (act === 'copy') copySelection();
        else if (act === 'copy-style') copySelectionStyle();
        else if (act === 'paste-style') pasteSelectionStyle();
        else if (act === 'paste') pasteClipboard();
        else if (['front', 'forward', 'backward', 'back'].includes(act)) reorder(act);
        else if (act === 'group') groupSelection();
        else if (act === 'ungroup') ungroupSelection();
        else if (act === 'preset') openSavePreset();
        else if (act === 'lock') runAction('lock');
        else if (act === 'hide') runAction('hide');
        else if (act === 'delete') deleteSelection();
        else if (act === 'fit') fitView();
        else if (act === 'select-all') setSelection(visibleElements().filter(el => el.visible !== false).map(el => el.id));
    });

    // Keyboard Shortcuts
    document.addEventListener('keydown', event => {
        const pacEl = $('placeholder-ac');
        if (pacEl?.classList.contains('open')) {
            const pacItems = pacEl.querySelectorAll('.pac-item');
            let activeIdx = [...pacItems].findIndex(el => el.classList.contains('active'));
            if (event.key === 'ArrowDown') {
                event.preventDefault(); event.stopPropagation();
                activeIdx = (activeIdx + 1) % pacItems.length;
                pacItems.forEach((el, i) => el.classList.toggle('active', i === activeIdx));
                return;
            }
            if (event.key === 'ArrowUp') {
                event.preventDefault(); event.stopPropagation();
                activeIdx = (activeIdx - 1 + pacItems.length) % pacItems.length;
                pacItems.forEach((el, i) => el.classList.toggle('active', i === activeIdx));
                return;
            }
            if (event.key === 'Enter' || event.key === 'Tab') {
                if (pacItems[activeIdx]) {
                    event.preventDefault(); event.stopPropagation();
                    pacItems[activeIdx].click();
                    return;
                }
            }
            if (event.key === 'Escape') {
                event.preventDefault(); event.stopPropagation();
                pacEl.classList.remove('open');
                return;
            }
        }

        const mod = event.ctrlKey || event.metaKey;
        const key = event.key.toLowerCase();
        const typing = event.target.matches('input:not([type="range"]):not([type="checkbox"]):not([type="color"]), textarea, select');

        if (mod && key === 's') { event.preventDefault(); save(); return; }
        if ($('help-dialog')?.open) return;
        if (typing) return;

        if (mod && key === 'z') { event.preventDefault(); event.shiftKey ? redo() : undo(); return; }
        if (mod && key === 'y') { event.preventDefault(); redo(); return; }
        if (mod && key === 'a') { event.preventDefault(); setSelection(visibleElements().filter(el => el.visible !== false).map(el => el.id)); return; }
        if (mod && event.altKey && key === 'c') { event.preventDefault(); copySelectionStyle(); return; }
        if (mod && event.altKey && key === 'v') { event.preventDefault(); pasteSelectionStyle(); return; }
        if (mod && key === 'c') { copySelection(); return; }
        if (mod && key === 'v') return;
        if (mod && key === 'g') { event.preventDefault(); event.shiftKey ? ungroupSelection() : groupSelection(); return; }
        if (mod && key === 'd') { event.preventDefault(); duplicateSelection(); return; }
        if (mod && key === '0') { event.preventDefault(); fitView(); return; }
        if (mod && key === '1') { event.preventDefault(); zoomAt(1); return; }
        if (mod && (event.key === ']' || event.key === '[')) {
            event.preventDefault();
            reorder(event.key === ']' ? (event.shiftKey ? 'front' : 'forward') : (event.shiftKey ? 'back' : 'backward'));
            return;
        }
        if (event.key === ' ' && !event.target.closest('button, a, summary')) {
            event.preventDefault();
            if (!state.spaceDown) { state.spaceDown = true; stage?.classList.add('space'); }
            return;
        }
        if (event.key === 'Delete' || event.key === 'Backspace') {
            if (state.selectedIds.size) { event.preventDefault(); deleteSelection(); }
            return;
        }
        if (event.key === 'Escape') {
            if (ctxMenu?.classList.contains('open')) { hideContextMenu(); return; }
            if ($('add-menu')?.classList.contains('open')) {
                $('add-menu')?.classList.remove('open');
                $('add-element')?.setAttribute('aria-expanded', 'false');
                return;
            }
            setSelection([]);
            return;
        }
        if (event.key === '+' || event.key === '=') { zoomAt(state.zoom * 1.25); return; }
        if (event.key === '-') { zoomAt(state.zoom / 1.25); return; }
        if (event.key.startsWith('Arrow')) {
            const items = selectedElements().filter(el => !el.locked);
            if (!items.length) return;
            event.preventDefault();
            const step = event.shiftKey ? 10 : 1;
            for (const el of items) {
                if (event.key === 'ArrowLeft') el.x -= step;
                if (event.key === 'ArrowRight') el.x += step;
                if (event.key === 'ArrowUp') el.y -= step;
                if (event.key === 'ArrowDown') el.y += step;
            }
            renderCanvas();
            syncGeometryInputs();
            updateStatusBar();
            changed(false);
        }
    });

    document.addEventListener('keyup', event => {
        if (event.key === ' ') {
            state.spaceDown = false;
            stage?.classList.remove('space');
        }
    });

    window.addEventListener('blur', () => {
        state.spaceDown = false;
        stage?.classList.remove('space');
    });

    window.addEventListener('beforeunload', event => {
        if (state.dirty) {
            event.preventDefault();
            event.returnValue = '';
        }
    });
}

// ---- Initialization / Load --------------------------------------------------------
export async function load() {
    // Populate toolbar button icons
    if ($('undo')) $('undo').innerHTML = ICON.undo;
    if ($('redo')) $('redo').innerHTML = ICON.redo;
    if ($('zoom-in')) $('zoom-in').innerHTML = ICON.plus;
    if ($('zoom-out')) $('zoom-out').innerHTML = ICON.minus;

    // Register cross-module callbacks
    registerRenderAll(renderAll);
    registerFitView(fitView);
    registerStatusBar(updateStatusBar);
    registerSelectionChange(onSelectionChange);

    registerLayerCallbacks({
        onRenderCanvas: renderCanvas,
        onRenderProperties: renderProperties,
        onUpdateStatusBar: updateStatusBar,
        onRenderAll: renderAll,
        onSavePreset: openSavePreset,
        onOpenObsModal: openObsModal,
        onSyncObsState: syncObsState
    });

    registerInspectorCallbacks({
        onUpdateStatusBar: updateStatusBar,
        onRunAction: runAction,
        onAlignSelection: alignSelection,
        onDistributeSelection: distributeSelection,
        onScaleSelectionBy: scaleSelectionBy,
        onUploadAsset: uploadAsset,
        onFitToMedia: fitToMedia,
        onOpenAssetDialog: openAssetPicker,
        onOpenObsModal: openObsModal,
        onRefreshObsSources: refreshObsStatus,
        onSnapObsLayer: snapObsLayer
    });

    initCanvasGestures({
        onSyncGeometry: syncGeometryInputs,
        onUpdateStatusBar: updateStatusBar,
        onRenderProperties: renderProperties,
        onHideContextMenu: hideContextMenu
    });

    registerSetsCallbacks({
        onRenderCanvas: renderCanvas,
        onSwitchEditPage: switchEditPage,
        onAddElement: addElement
    });

    initLayersAndPages();
    initSetsPanel();
    initInspectorEvents();
    initEventListeners();
    syncToggles();

    if (shared.loadAssetFonts) shared.loadAssetFonts().catch(() => null);

    if (!state.isNew) {
        const response = await fetch(`/api/custom-overlays/${encodeURIComponent(initialId)}`).catch(() => null);
        if (!response) throw new Error('Could not reach the StreamPulse server.');
        if (response.status === 404) throw new Error(`No overlay named “${initialId}” exists.`);
        if (!response.ok) throw new Error(`Could not load the overlay (${response.status}).`);
        state.overlay = normalizeLoaded(await response.json());
    } else {
        state.overlay = normalizeLoaded(state.overlay);
    }
    ensureCurPage();

    if (shared.refreshTextSources) {
        shared.refreshTextSources(state.overlay.elements).then(() => {
            if (state.overlay.elements.some(e => e.source && e.source.mode !== 'inline')) renderCanvas();
        }).catch(() => null);
    }
    if (shared.refreshCsvTables) {
        shared.refreshCsvTables(state.liveStatus, state.overlay.elements).then(changed => {
            if (changed) renderCanvas();
        }).catch(() => null);
    }

    renderAll();
    state.hist.stack = [];
    state.hist.index = -1;
    pushHistory();
    state.savedSnapshot = snapshot();
    state.dirty = false;
    updateHistoryUI();
    setRailTab(['layers', 'pages', 'sets', 'canvas'].includes(prefs.railTab) ? prefs.railTab : 'layers');

    const selectId = params.get('select');
    if (selectId && byId(selectId)) setSelection([selectId]);

    fitView(true);
    refreshLiveStatus();
    refreshLivePage();
    refreshLiveVariant();
    refreshObsStatus(true);

    loadAssetTags().then(() => {
        if (primary()?.type === 'slideshow') renderProperties();
    });
    loadStylePresets(() => {
        if (primary()) renderProperties();
    });

    if (window.pollVisible) {
        window.pollVisible(refreshLiveStatus, 10000);
    }
    setInterval(tickPlaceholders, 1000);

    connectAlertPreview();
}

// ---- Auto Bootstrap ---------------------------------------------------------------
if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            load().catch(error => {
                const emptyHint = $('empty-hint');
                if (emptyHint) {
                    emptyHint.innerHTML = `<div><strong id="load-error">${esc(error.message)}</strong><a href="/custom-overlays.html" style="color:var(--accent);pointer-events:auto">Back to custom overlays</a></div>`;
                    emptyHint.classList.add('on');
                }
                if ($('save')) $('save').disabled = true;
                renderSettings();
                renderProperties();
            });
        });
    } else {
        load().catch(error => {
            const emptyHint = $('empty-hint');
            if (emptyHint) {
                emptyHint.innerHTML = `<div><strong id="load-error">${esc(error.message)}</strong><a href="/custom-overlays.html" style="color:var(--accent);pointer-events:auto">Back to custom overlays</a></div>`;
                emptyHint.classList.add('on');
            }
            if ($('save')) $('save').disabled = true;
            renderSettings();
            renderProperties();
        });
    }
}
