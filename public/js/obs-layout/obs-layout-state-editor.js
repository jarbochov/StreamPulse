import { createMotionPlayback, renderMotionPaths } from './obs-layout-motion-view.js';
import { createStatePoseEditor } from './obs-layout-state-pose.js';
import { createStateAnimationEditor } from './obs-layout-state-animation.js';

const $ = id => document.getElementById(id);
const copy = value => JSON.parse(JSON.stringify(value));
const cropKeys = ['cropLeft', 'cropRight', 'cropTop', 'cropBottom'];
const identity = item => JSON.stringify([item.sceneName, item.containerName || item.sceneName, item.sceneItemId, item.sourceName]);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const GRIP = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="8" cy="5" r="2"/><circle cx="16" cy="5" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="19" r="2"/><circle cx="16" cy="19" r="2"/></svg>';
const REMOVE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg>';

export function createStateMotionEditor(hooks) {
    const panel = $('ol-state-dialog');
    const inspector = document.querySelector('.ol-inspector-sticky');
    const inspectorFields = document.createElement('div');
    inspectorFields.className = 'ol-source-inspector';
    while (inspector.firstChild) inspectorFields.appendChild(inspector.firstChild);
    inspector.appendChild(inspectorFields);
    const host = $('ol-state-editor-host');
    host.appendChild(panel);
    inspector.appendChild(host);
    const listeners = new AbortController();
    let editing = null, baseline = '', fromId = '', model = null, pathView = null;
    let capabilities = {}, saving = false, drag = null, dragFrame = null, pointDrag = null;
    let returnFocus = null, borderProfiles = [];
    let session = {}, origin = null, previewVisible = false, pathEditing = false, tab = 'pose', previewFromId = '';
    const listen = (target, event, handler, options = {}) => target?.addEventListener(event, handler, { ...options, signal: listeners.signal });

    async function loadBorderProfiles() {
        try {
            const res = await fetch('/api/obs-borders', { cache: 'no-store' });
            if (!res.ok) return;
            const data = await res.json();
            borderProfiles = Array.isArray(data?.profiles) ? data.profiles : [];
            const sel = $('ol-state-border-profile');
            if (sel) {
                const cur = editing?.border?.profileId ?? sel.value ?? '';
                sel.innerHTML = '<option value="">(Keep current)</option><option value="none">No Border</option>'
                    + borderProfiles.map(p => `<option value="${esc(p.id)}">${esc(p.name || p.id)}</option>`).join('');
                sel.value = cur;
            }
        } catch { /* Optional Border Studio profiles. */ }
    }
    void loadBorderProfiles();
    const peers = () => editing ? hooks.getStates().filter(state => identity(state) === identity(editing)) : [];
    const dirty = () => editing && JSON.stringify(editing) !== baseline;
    const animation = createStateAnimationEditor({
        getState: () => editing, getPeers: peers, getCapabilities: () => capabilities,
        selectOrigin: id => { fromId = id || previewFromId; renderChoices(); },
        changed: () => { renderPoints(); refreshControls(); refreshGeometry(); }
    });
    const playback = createMotionPlayback({
        duration: () => animation.motion?.transitionType === 'cut' ? 0 : animation.motion?.durationMs || 0,
        draw: percent => drawFrame(percent / 100),
        onPlaying: playing => { $('ol-state-play').textContent = playing ? 'Pause' : 'Play'; pose.render(); },
        onProgress: percent => {
            $('ol-state-scrub').value = String(percent);
            const duration = animation.motion?.transitionType === 'cut' ? 0 : animation.motion?.durationMs || 0;
            $('ol-state-time').textContent = `${Math.round(duration * percent / 100)} / ${duration}ms`;
        }
    });
    const pose = createStatePoseEditor({
        ...hooks,
        getState: () => editing, getModel: () => model, getSession: () => session,
        isPreviewVisible: () => previewVisible,
        atTarget: () => tab === 'pose' && previewVisible && !playback.playing && playback.percent === 100,
        showTarget: () => { if (tab !== 'pose') switchTab('pose'); playback.seek(100); },
        isAnimationView: () => tab === 'animation',
        changed: () => {
            model = buildModel();
            refreshControls();
            if (pathView && model) pathView.updatePath(model.item.sceneItemId, pathDescriptor());
            playback.seek(100);
        }
    });

    function effective(state, transform, visible) {
        const next = { ...transform };
        for (const [key, value] of Object.entries(state?.transform || {})) {
            if (state.applyMask?.[cropKeys.includes(key) ? 'crop' : 'transform'] !== false) next[key] = value;
        }
        return { transform: next, visible: state?.applyMask?.visible !== false && state ? state.visible !== false : visible };
    }

    function buildModel() {
        const { item, sceneName } = hooks.getContext();
        if (!editing || !item || identity({ ...item, sceneName }) !== identity(editing)) return null;
        const fromState = peers().find(state => state.id === fromId);
        const from = effective(fromState, origin?.transform || hooks.captureTransform(item), origin?.visible ?? item.visible);
        const to = effective(editing, from.transform, from.visible);
        return { item, from, to, a: hooks.getTargetRect(item, from.transform), b: hooks.getTargetRect(item, to.transform) };
    }

    function sample(progress, eased = true) {
        const { from, to, a, b } = model;
        const motion = animation.motion;
        const transition = motion.transitionType;
        if (transition === 'cut') return { ...(progress > 0 ? b : a), rotation: (progress > 0 ? to : from).transform.rotation || 0, visible: (progress > 0 ? to : from).visible, opacity: (progress > 0 ? to : from).visible ? 1 : 0 };
        if (transition === 'fade') {
            const swap = !from.visible || (to.visible && progress >= 0.5) || progress >= 1;
            const opacity = !from.visible ? (to.visible ? progress : 0) : !to.visible ? 1 - progress : Math.abs(2 * progress - 1);
            return { ...(swap ? b : a), rotation: (swap ? to : from).transform.rotation || 0, visible: true, opacity };
        }
        const t = eased ? hooks.easing(progress, motion.easing) : progress;
        const x0 = Number(from.transform.positionX) || 0, y0 = Number(from.transform.positionY) || 0;
        const x1 = Number(to.transform.positionX) || 0, y1 = Number(to.transform.positionY) || 0;
        const point = hooks.path(x0, y0, x1, y1, t, editing.applyMask.transform ? motion : { pathType: 'direct' });
        return {
            left: a.left + (b.left - a.left) * t + point.x - (x0 + (x1 - x0) * t),
            top: a.top + (b.top - a.top) * t + point.y - (y0 + (y1 - y0) * t),
            width: a.width + (b.width - a.width) * t, height: a.height + (b.height - a.height) * t,
            rotation: (Number(from.transform.rotation) || 0) + ((Number(to.transform.rotation) || 0) - (Number(from.transform.rotation) || 0)) * t,
            alignment: progress >= 1 ? b.alignment : a.alignment,
            anchorX: progress >= 1 ? b.anchorX : a.anchorX,
            anchorY: progress >= 1 ? b.anchorY : a.anchorY,
            visible: progress < 1 ? from.visible || to.visible : to.visible,
            opacity: (progress < 1 ? from.visible || to.visible : to.visible) ? 1 : 0
        };
    }

    function drawFrame(progress) {
        previewVisible = Boolean(editing && model);
        $('ol-state-motion-bar').hidden = !previewVisible || tab !== 'animation';
        if (model) hooks.setPreview({ sceneItemId: model.item.sceneItemId, ...sample(progress) });
        pose.render();
    }

    function pointOffset(index, count) {
        const t = (index + 1) / (count + 1);
        const { a, b, from, to } = model;
        return {
            x: (a.left + a.width / 2 - (Number(from.transform.positionX) || 0)) * (1 - t) + (b.left + b.width / 2 - (Number(to.transform.positionX) || 0)) * t,
            y: (a.top + a.height / 2 - (Number(from.transform.positionY) || 0)) * (1 - t) + (b.top + b.height / 2 - (Number(to.transform.positionY) || 0)) * t
        };
    }

    function pathDescriptor() {
        const { a, b, item } = model;
        const motion = animation.motion;
        return {
            id: item.sceneItemId, name: item.sourceName, selected: true, showStart: true, from: a, to: b,
            drawPath: motion.transitionType === 'move' && editing.applyMask.transform,
            x0: a.left + a.width / 2, y0: a.top + a.height / 2, x1: b.left + b.width / 2, y1: b.top + b.height / 2,
            pathType: motion.pathType, pathCurve: motion.pathCurve,
            waypoints: motion.waypoints.map((point, index, all) => { const offset = pointOffset(index, all.length); return { x: point.x + offset.x, y: point.y + offset.y }; }),
            sample: progress => { const rect = sample(progress, false); return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }; }
        };
    }

    function renderOverlay(canvas) {
        pathView = null;
        if (!editing || !model || !previewVisible || tab !== 'animation' || !pathEditing) { if (editing) pose.render(); return; }
        const { width, height, scale } = hooks.getCanvas();
        pathView = renderMotionPaths(canvas, { width, height, scale, owner: 'state', paths: [pathDescriptor()], evaluatePath: hooks.path });
        pose.render();
    }

    function refreshGeometry(percent = tab === 'pose' ? 100 : playback.percent) {
        model = buildModel();
        $('ol-state-motion-bar').hidden = !editing || !previewVisible || tab !== 'animation';
        $('ol-state-play').disabled = !model;
        $('ol-state-restart').disabled = !model;
        $('ol-state-scrub').disabled = !model;
        $('ol-state-motion-label').textContent = editing ? `${peers().find(state => state.id === fromId)?.name || 'Current OBS pose'} → ${editing.name || 'New state'}` : '';
        $('ol-state-path-hint').textContent = pathEditing ? 'Drag the curve or its handles. Changes stay local until saved or applied.' : 'Local preview only. Apply starts from the actual OBS pose.';
        $('ol-state-path-edit').textContent = pathEditing && previewVisible ? 'Done editing path' : 'Edit path';
        if (previewVisible) { playback.seek(percent); hooks.refreshCanvas(); }
        else pose.render();
    }

    function refreshControls() {
        animation.render();
        if (animation.motion?.transitionType !== 'move') pathEditing = false;
        const liveFrom = hooks.getActiveStateId?.(editing);
        const liveMotion = editing?.transitions?.find(rule => rule.fromStateId === liveFrom) || editing;
        const fade = liveMotion?.transitionType === 'fade';
        $('ol-state-save').disabled = saving || !dirty();
        $('ol-state-save').textContent = saving ? 'Saving…' : dirty() ? 'Save changes' : 'Saved';
        $('ol-state-save-status').hidden = !dirty();
        $('ol-state-apply').disabled = saving || !model || !hooks.canApplyDraft() || !Object.values(editing?.applyMask || {}).some(Boolean) || (fade && !capabilities.itemFade?.available);
        $('ol-state-apply').textContent = dirty() ? 'Apply draft to OBS' : 'Apply to OBS';
        $('ol-state-apply').title = fade && !capabilities.itemFade?.available ? $('ol-state-fade-reason').textContent : 'Apply this target with its motion, without saving edits';
        $('ol-state-dialog-title').textContent = editing?.name || 'New source state';
        $('ol-state-visible').checked = editing?.visible !== false;
        $('ol-state-visible').disabled = !editing?.applyMask.visible || !model;
        const poseFieldDisabled = !model;
        $('ol-state-pose-rotation').disabled = poseFieldDisabled || !editing?.applyMask.transform;
        for (const side of cropKeys) $(`ol-state-crop-${side.replace('crop', '').toLowerCase()}`).disabled = poseFieldDisabled || !editing?.applyMask.crop;
        $('ol-state-recapture').disabled = poseFieldDisabled;
        if (editing && document.activeElement !== $('ol-state-pose-rotation')) $('ol-state-pose-rotation').value = String(Number(editing.transform.rotation) || 0);
        for (const side of cropKeys) {
            const input = $(`ol-state-crop-${side.replace('crop', '').toLowerCase()}`);
            if (editing && document.activeElement !== input) input.value = String(Math.max(0, Number(editing.transform[side]) || 0));
        }
        const maskAspect = Boolean(editing?.applyMask?.aspect);
        const maskBorder = Boolean(editing?.applyMask?.border);
        const maskBrowserSize = Boolean(editing?.applyMask?.browserSize);
        if ($('ol-state-mask-aspect')) $('ol-state-mask-aspect').checked = maskAspect;
        if ($('ol-state-mask-border')) $('ol-state-mask-border').checked = maskBorder;
        if ($('ol-state-mask-browserSize')) $('ol-state-mask-browserSize').checked = maskBrowserSize;
        const { item: liveItem } = hooks.getContext();
        const showBrowserGroup = Boolean(liveItem?.inputKind === 'browser_source' || maskBrowserSize || editing?.browserSize);
        if ($('ol-state-browser-group')) $('ol-state-browser-group').hidden = !showBrowserGroup;
        const abParts = [];
        if (maskBrowserSize && editing?.browserSize) abParts.push(`Browser ${editing.browserSize.width}×${editing.browserSize.height}`);
        else if (maskBrowserSize) abParts.push('Browser');
        if (maskAspect) abParts.push(`Aspect ${editing?.aspect?.ratio || 'native'}`);
        if (maskBorder) {
            const bBits = [];
            if (editing?.border?.profileId) bBits.push(editing.border.profileId === 'none' ? 'No Border' : (borderProfiles.find(p => p.id === editing.border.profileId)?.name || editing.border.profileId));
            if (editing?.border?.standby === true) bBits.push('Standby On');
            else if (editing?.border?.standby === false) bBits.push('Live Video');
            abParts.push(bBits.length ? bBits.join(' · ') : 'Border');
        }
        if ($('ol-state-ab-pill')) $('ol-state-ab-pill').textContent = abParts.length ? abParts.join(' · ') : 'Off';
        for (const id of ['ol-state-browser-w', 'ol-state-browser-h']) {
            if ($(id)) $(id).disabled = !maskBrowserSize;
        }
        for (const id of ['ol-state-aspect-ratio', 'ol-state-custom-w', 'ol-state-custom-h', 'ol-state-aspect-zoom', 'ol-state-aspect-panx', 'ol-state-aspect-pany']) {
            if ($(id)) $(id).disabled = !maskAspect || (id.startsWith('ol-state-custom-') && editing?.aspect?.ratio !== 'custom');
        }
        for (const id of ['ol-state-border-profile', 'ol-state-border-standby', 'ol-state-border-mode']) {
            if ($(id)) $(id).disabled = !maskBorder;
        }
        if (editing) {
            const bSize = editing.browserSize || {
                width: Math.max(16, Math.round(Number(liveItem?.transform?.sourceWidth) || liveItem?.rect?.width || 1920)),
                height: Math.max(16, Math.round(Number(liveItem?.transform?.sourceHeight) || liveItem?.rect?.height || 1080))
            };
            if ($('ol-state-browser-w') && document.activeElement !== $('ol-state-browser-w')) $('ol-state-browser-w').value = String(bSize.width);
            if ($('ol-state-browser-h') && document.activeElement !== $('ol-state-browser-h')) $('ol-state-browser-h').value = String(bSize.height);
            const asp = editing.aspect || { ratio: 'native', zoom: 1, panX: 0, panY: 0 };
            for (const [id, value] of [['ol-state-custom-w', asp.customW ?? 16], ['ol-state-custom-h', asp.customH ?? 9]]) {
                $(`${id}-wrap`).hidden = asp.ratio !== 'custom';
                if (document.activeElement !== $(id)) $(id).value = String(value);
            }
            if ($('ol-state-aspect-ratio') && document.activeElement !== $('ol-state-aspect-ratio')) $('ol-state-aspect-ratio').value = asp.ratio || 'native';
            if ($('ol-state-aspect-zoom') && document.activeElement !== $('ol-state-aspect-zoom')) $('ol-state-aspect-zoom').value = String(Number(asp.zoom) || 1);
            if ($('ol-state-aspect-panx') && document.activeElement !== $('ol-state-aspect-panx')) $('ol-state-aspect-panx').value = String(Number(asp.panX) || 0);
            if ($('ol-state-aspect-pany') && document.activeElement !== $('ol-state-aspect-pany')) $('ol-state-aspect-pany').value = String(Number(asp.panY) || 0);
            const brd = editing.border || { profileId: '', standby: null, mode: '' };
            if ($('ol-state-border-profile') && document.activeElement !== $('ol-state-border-profile')) $('ol-state-border-profile').value = brd.profileId || '';
            if ($('ol-state-border-standby') && document.activeElement !== $('ol-state-border-standby')) {
                $('ol-state-border-standby').value = brd.standby === true ? 'on' : brd.standby === false ? 'off' : '';
            }
            if ($('ol-state-border-mode') && document.activeElement !== $('ol-state-border-mode')) $('ol-state-border-mode').value = brd.mode || '';
        }
        $('ol-state-preview-motion').disabled = !model;
        $('ol-state-apply-note').textContent = fade && !capabilities.itemFade?.available ? 'Live Fade needs the OBS helper. Preview and saving are still available.'
            : liveFrom && editing?.transitions?.some(rule => rule.fromStateId === liveFrom)
                ? `Observed: ${peers().find(state => state.id === liveFrom)?.name || 'active state'}. Apply rechecks OBS for its specific transition.`
                : 'Apply checks the actual OBS pose. No unique matching route uses the default entrance.';
    }

    function renderPoints() {
        const points = animation.motion?.waypoints || [];
        $('ol-state-waypoint-count').textContent = `${points.length}/6`;
        $('ol-state-waypoint-add').hidden = points.length >= 6;
        $('ol-state-waypoints').innerHTML = points.map((point, index) => `<div class="ol-state-waypoint" data-point="${index}"><button type="button" class="ol-state-grip" draggable="true" data-point-grip aria-label="Drag point ${index + 1}">${GRIP}</button><input class="input" type="number" step="any" value="${point.x}" data-coordinate="x" aria-label="Point ${index + 1} X" required><input class="input" type="number" step="any" value="${point.y}" data-coordinate="y" aria-label="Point ${index + 1} Y" required><button type="button" class="ol-icon-btn" data-point-remove aria-label="Remove point ${index + 1}">${REMOVE}</button></div>`).join('');
    }

    function renderChoices() {
        const choices = peers();
        const option = state => `<option value="${esc(state.id)}">${esc(state.name)}</option>`;
        $('ol-state-from').innerHTML = '<option value="">Current OBS pose</option>' + choices.map(option).join('');
        if (!choices.some(state => state.id === fromId)) fromId = '';
        $('ol-state-from').value = fromId;
        $('ol-state-from').disabled = Boolean(animation.fromStateId);
    }

    async function canLeave() {
        return !saving && (!dirty() || window.StreamPulse.confirm('Discard Unsaved Changes', 'Discard unsaved source-state changes? Changes already sent to OBS by Live Sync or Apply are not reverted.', { danger: true, confirmText: 'Discard' }));
    }
    function stopPreview(appliedState = null) {
        const applied = appliedState?.sceneItemId != null && appliedState?.sourceName ? appliedState : null;
        previewVisible = false;
        pathEditing = false;
        playback.pause();
        pose.suspend();
        finishDrag();
        $('ol-state-motion-bar').hidden = true;
        if (editing || applied) {
            origin = hooks.showObservedPose(applied) || origin;
            model = buildModel();
        }
        else hooks.setPreview(null);
        $('ol-state-path-edit').textContent = 'Edit path';
        pose.render();
    }
    function switchTab(next, persist = true) {
        stopPreview();
        tab = next === 'animation' ? 'animation' : 'pose';
        fromId = tab === 'animation' ? animation.fromStateId || previewFromId : '';
        for (const name of ['pose', 'animation']) {
            const button = $('ol-state-tab-' + name), selected = tab === name;
            button.classList.toggle('active', selected);
            button.setAttribute('aria-selected', String(selected));
            button.tabIndex = selected ? 0 : -1;
            $('ol-state-' + name + '-panel').hidden = !selected;
        }
        if (persist) { try { localStorage.setItem('sp_obs_layout_state_tab', tab); } catch { /* Optional storage. */ } }
        model = buildModel();
        renderChoices();
        refreshControls();
        if (tab === 'pose') playback.seek(100);
        else refreshGeometry();
    }
    function startPreview(play = false, editPath = false) {
        if (!editing || !model) return;
        if (tab !== 'animation') switchTab('animation');
        pathEditing = editPath;
        previewVisible = true;
        refreshGeometry(editPath ? 100 : 0);
        if (play) playback.play();
    }
    async function close(force = false) {
        if (!editing || (!force && !await canLeave())) return !editing;
        if (!editing) return true;
        editing = null;
        model = null;
        baseline = '';
        session = {};
        stopPreview();
        pose.reset();
        origin = null;
        panel.hidden = true;
        inspectorFields.hidden = false;
        inspector.classList.remove('is-state-editor');
        $('ol-state-motion-bar').hidden = true;
        (returnFocus?.isConnected ? returnFocus : $('ol-state-capture')).focus();
        hooks.refreshCanvas();
        hooks.onClose?.();
        return true;
    }
    async function open(state = null, options = {}) {
        if (editing && !await canLeave()) return false;
        const { sceneName, item } = hooks.getContext();
        if (!state && !item) return false;
        stopPreview();
        pose.reset();
        session = {};
        origin = item ? { transform: hooks.captureTransform(item), visible: item.visible } : null;
        const defaultBrowserSize = item?.inputKind === 'browser_source' ? {
            width: Math.max(16, Math.min(8192, Math.round(Number(item.transform?.sourceWidth) || item.rect?.width || 1920))),
            height: Math.max(16, Math.min(8192, Math.round(Number(item.transform?.sourceHeight) || item.rect?.height || 1080)))
        } : null;
        editing = state ? copy(state) : {
            name: '', sceneName, containerName: item.containerName || sceneName, sceneItemId: item.sceneItemId, sourceName: item.sourceName,
            transform: hooks.captureTransform(item), visible: item.visible,
            aspect: hooks.getSourceAspect?.(item.sourceName) || { ratio: 'native', zoom: 1, panX: 0, panY: 0 },
            border: { profileId: '', standby: null, mode: '' },
            browserSize: defaultBrowserSize,
            durationMs: 450, transitionType: 'move', easing: 'ease-in-out', pathType: 'direct', pathCurve: 0.28, waypoints: []
        };
        editing.applyMask = { transform: true, crop: true, visible: true, aspect: false, border: false, browserSize: false, ...editing.applyMask };
        editing.aspect = { ratio: 'native', zoom: 1, panX: 0, panY: 0, ...editing.aspect };
        editing.border = { profileId: '', standby: null, mode: '', ...editing.border };
        if (!editing.browserSize && defaultBrowserSize) editing.browserSize = defaultBrowserSize;
        editing.waypoints ||= [];
        animation.reset();
        baseline = JSON.stringify(editing);
        if (!editing.id) baseline = '';
        fromId = ''; previewFromId = '';
        try { const saved = JSON.parse(localStorage.getItem('sp_obs_layout_state_from') || '{}'); if (saved.id === editing.id) previewFromId = saved.from || ''; } catch { /* Optional storage. */ }
        $('ol-state-name').value = editing.name;
        for (const key of ['durationMs', 'transitionType', 'easing', 'pathType', 'pathCurve']) $('ol-state-' + key).value = String(editing[key]);
        for (const key of ['transform', 'crop', 'visible', 'aspect', 'border', 'browserSize']) {
            const cb = $('ol-state-mask-' + key);
            if (cb) cb.checked = Boolean(editing.applyMask[key]);
        }
        if ($('ol-state-aspect-section')) $('ol-state-aspect-section').open = Boolean(editing.applyMask.aspect || editing.applyMask.border || editing.applyMask.browserSize);
        $('ol-state-dialog-target').textContent = `${editing.sceneName} / ${editing.sourceName} · #${editing.sceneItemId}`;
        $('ol-state-form-error').textContent = '';
        $('ol-state-details').open = !editing.id;
        returnFocus = document.activeElement;
        panel.hidden = false;
        previewVisible = false;
        inspectorFields.hidden = true;
        inspector.classList.add('is-state-editor');
        hooks.onOpen();
        renderChoices();
        renderPoints();
        let preferred = 'pose';
        try { preferred = localStorage.getItem('sp_obs_layout_state_tab') || 'pose'; } catch { /* Optional storage. */ }
        switchTab(options.tab || preferred, false);
        if (!editing.name) $('ol-state-name').focus();
        return true;
    }

    function pointChanged() {
        renderPoints();
        refreshControls();
        model = buildModel();
        playback.pause();
        if (pathView && model) pathView.updatePath(model.item.sceneItemId, pathDescriptor());
        else hooks.refreshCanvas();
        drawFrame(playback.percent / 100);
    }
    function finishDrag() {
        const pointerId = drag?.pointerId;
        if (dragFrame !== null) cancelAnimationFrame(dragFrame);
        dragFrame = null;
        drag = null;
        if (pointerId !== undefined && canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
    }
    function movePoint() {
        dragFrame = null;
        if (!drag || !model || !editing) return;
        const { element, scale } = hooks.getCanvas();
        const bounds = element.getBoundingClientRect();
        const offset = pointOffset(drag.index, animation.motion.waypoints.length);
        animation.motion.waypoints[drag.index] = { x: Math.round((drag.x - bounds.left) / scale - offset.x), y: Math.round((drag.y - bounds.top) / scale - offset.y) };
        if (pathView) pathView.updatePath(model.item.sceneItemId, pathDescriptor());
        drawFrame(playback.percent / 100);
    }
    const canvas = hooks.getCanvas().element;
    listen(canvas, 'pointerdown', event => {
        if (!editing || !model) return;
        event.stopImmediatePropagation();
        if (event.button !== 0) return;
        if (!previewVisible) { hooks.notice('Showing the OBS item. Choose Edit target pose to resume editing this state.'); return; }
        const point = event.target.closest('[data-motion-owner="state"][data-cp-index]');
        const curve = event.target.closest('[data-motion-owner="state"].ol-curve-hit');
        if (tab === 'pose' && !point && pose.pointerDown(event)) return;
        if (tab !== 'animation' || !pathEditing) return;
        if (!point && !curve) {
            return;
        }
        event.preventDefault();
        playback.pause();
        let index = point ? Number(point.dataset.cpIndex) : -1;
        if (index < 0) {
            if (animation.motion.waypoints.length >= 6) { hooks.notice('Maximum six bend handles. Drag an existing handle instead.'); return; }
            animation.motion.pathType = 'custom';
            $('ol-state-pathType').value = 'custom';
            index = animation.motion.waypoints.length;
            animation.motion.waypoints.push({ x: 0, y: 0 });
        }
        drag = { index, pointerId: event.pointerId, x: event.clientX, y: event.clientY };
        canvas.setPointerCapture(event.pointerId);
        movePoint();
        refreshControls();
    }, { capture: true });
    listen(canvas, 'pointermove', event => {
        if (!drag || event.pointerId !== drag.pointerId) return;
        event.stopImmediatePropagation();
        drag.x = event.clientX; drag.y = event.clientY;
        if (dragFrame === null) dragFrame = requestAnimationFrame(movePoint);
    }, { capture: true });
    function endPointer(event) {
        if (!drag || event.pointerId !== drag.pointerId) return;
        event.stopImmediatePropagation();
        if (dragFrame !== null) { cancelAnimationFrame(dragFrame); dragFrame = null; movePoint(); }
        const id = drag.pointerId;
        finishDrag();
        if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
        renderPoints();
        refreshControls();
    }
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) listen(canvas, event, endPointer, { capture: true });
    function removePoint(event) {
        const point = event.target.closest('[data-motion-owner="state"][data-cp-index]');
        if (!editing || !point) return;
        if (event.type === 'keydown' && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
            event.preventDefault(); event.stopImmediatePropagation();
            const value = animation.motion.waypoints[Number(point.dataset.cpIndex)], step = event.shiftKey ? 10 : 1;
            value.x += event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
            value.y += event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
            pointChanged();
            return;
        }
        if (event.type === 'keydown' && !['Delete', 'Backspace'].includes(event.key)) return;
        event.preventDefault(); event.stopImmediatePropagation();
        animation.motion.waypoints.splice(Number(point.dataset.cpIndex), 1);
        if (!animation.motion.waypoints.length) { animation.motion.pathType = 'direct'; $('ol-state-pathType').value = 'direct'; }
        pointChanged();
    }
    for (const event of ['dblclick', 'contextmenu', 'keydown']) listen(canvas, event, removePoint, { capture: true });
    listen($('ol-state-form'), 'input', event => {
        if (!editing) return;
        const input = event.target;
        const coordinate = input.dataset.coordinate;
        const cropField = cropKeys.find(key => input.id === `ol-state-crop-${key.replace('crop', '').toLowerCase()}`);
        if (input.id === 'ol-state-pose-rotation' || cropField) {
            if (!Number.isFinite(input.valueAsNumber)) return;
            editing.transform[cropField || 'rotation'] = cropField ? Math.max(0, Math.round(input.valueAsNumber)) : input.valueAsNumber;
        } else if (coordinate) {
            const point = animation.motion.waypoints[Number(input.closest('[data-point]').dataset.point)];
            if (point && Number.isFinite(input.valueAsNumber)) { point[coordinate] = input.valueAsNumber; model = buildModel(); if (pathView && model) pathView.updatePath(model.item.sceneItemId, pathDescriptor()); drawFrame(playback.percent / 100); }
        } else if (input.id === 'ol-state-name') editing.name = input.value.trim();
        else if (input.id.startsWith('ol-state-mask-')) {
            const maskKey = input.id.slice(14);
            editing.applyMask[maskKey] = input.checked;
            if (maskKey === 'browserSize' && input.checked && !editing.browserSize) {
                const { item: liveItem } = hooks.getContext();
                editing.browserSize = {
                    width: Math.max(16, Math.min(8192, Math.round(Number(liveItem?.transform?.sourceWidth) || liveItem?.rect?.width || 1920))),
                    height: Math.max(16, Math.min(8192, Math.round(Number(liveItem?.transform?.sourceHeight) || liveItem?.rect?.height || 1080)))
                };
            }
        }
        else if (input.id === 'ol-state-browser-w' || input.id === 'ol-state-browser-h') {
            if (Number.isFinite(input.valueAsNumber)) {
                const { item: liveItem } = hooks.getContext();
                editing.browserSize ||= {
                    width: Math.max(16, Math.min(8192, Math.round(Number(liveItem?.transform?.sourceWidth) || liveItem?.rect?.width || 1920))),
                    height: Math.max(16, Math.min(8192, Math.round(Number(liveItem?.transform?.sourceHeight) || liveItem?.rect?.height || 1080)))
                };
                editing.browserSize[input.id === 'ol-state-browser-w' ? 'width' : 'height'] = Math.max(16, Math.min(8192, Math.round(input.valueAsNumber)));
            }
        }
        else if (input.id === 'ol-state-visible') editing.visible = input.checked;
        else if (input.id === 'ol-state-aspect-ratio') { editing.aspect ||= {}; editing.aspect.ratio = input.value || 'native'; }
        else if (input.id === 'ol-state-custom-w' || input.id === 'ol-state-custom-h') {
            if (Number.isFinite(input.valueAsNumber)) {
                editing.aspect ||= {};
                editing.aspect[input.id === 'ol-state-custom-w' ? 'customW' : 'customH'] = Math.max(1, Math.min(8192, input.valueAsNumber));
            }
        }
        else if (input.id === 'ol-state-aspect-zoom') { if (Number.isFinite(input.valueAsNumber)) { editing.aspect ||= {}; editing.aspect.zoom = Math.max(1, Math.min(5, input.valueAsNumber)); } }
        else if (input.id === 'ol-state-aspect-panx') { if (Number.isFinite(input.valueAsNumber)) { editing.aspect ||= {}; editing.aspect.panX = Math.max(-100, Math.min(100, input.valueAsNumber)); } }
        else if (input.id === 'ol-state-aspect-pany') { if (Number.isFinite(input.valueAsNumber)) { editing.aspect ||= {}; editing.aspect.panY = Math.max(-100, Math.min(100, input.valueAsNumber)); } }
        else if (input.id === 'ol-state-border-profile') { editing.border ||= {}; editing.border.profileId = input.value || ''; }
        else if (input.id === 'ol-state-border-standby') { editing.border ||= {}; editing.border.standby = input.value === 'on' ? true : input.value === 'off' ? false : null; }
        else if (input.id === 'ol-state-border-mode') { editing.border ||= {}; editing.border.mode = input.value || ''; }
        else if (!animation.input(input)) return;
        if (animation.motion.transitionType !== 'move') pathEditing = false;
        refreshControls();
        if (!coordinate && input.id !== 'ol-state-name') refreshGeometry();
        else if (input.id === 'ol-state-name') $('ol-state-motion-label').textContent = `${peers().find(state => state.id === fromId)?.name || 'Current OBS pose'} → ${editing.name || 'New state'}`;
        if (input.id === 'ol-state-visible' || input.id === 'ol-state-pose-rotation' || cropField) pose.syncPose();
    });
    listen($('ol-state-form'), 'submit', async event => {
        event.preventDefault();
        if (!editing || saving || !dirty()) return;
        $('ol-state-form-error').textContent = '';
        if (!editing.name || !Object.values(editing.applyMask).some(Boolean)) { $('ol-state-form-error').textContent = 'Enter a name and select at least one captured property.'; $('ol-state-details').open = true; return; }
        if (editing.applyMask.browserSize && (!editing.browserSize
            || !Number.isFinite(editing.browserSize.width) || !Number.isFinite(editing.browserSize.height)
            || editing.browserSize.width < 16 || editing.browserSize.height < 16
            || editing.browserSize.width > 8192 || editing.browserSize.height > 8192)) {
            $('ol-state-form-error').textContent = 'Browser resolution width and height must be between 16 and 8192 px.';
            $('ol-state-aspect-section').open = true;
            return;
        }
        if (editing.applyMask.aspect && editing.aspect?.ratio === 'custom'
            && (Number(editing.aspect.customW ?? 16) / Number(editing.aspect.customH ?? 9) < 0.1
                || !['ol-state-custom-w', 'ol-state-custom-h'].every(id => $(id).validity.valid))) {
            $('ol-state-form-error').textContent = 'Custom width and height must be 1–8192, with width / height at least 0.1.';
            $('ol-state-aspect-section').open = true;
            return;
        }
        saving = true; refreshControls();
        const saved = await hooks.save(copy(editing));
        saving = false;
        if (saved) {
            editing = copy(saved); baseline = JSON.stringify(editing);
            $('ol-state-name').value = editing.name;
            renderChoices(); refreshControls(); refreshGeometry();
            hooks.notice(`Saved "${editing.name}". Saving does not apply its motion to OBS.`);
        } else $('ol-state-form-error').textContent = 'Could not save this state. Your edits are preserved; check the studio notice.';
        refreshControls();
    });
    listen($('ol-state-cancel'), 'click', () => close());
    listen($('ol-state-exit-preview'), 'click', stopPreview);
    listen($('ol-state-recapture'), 'click', () => {
        const { item } = hooks.getContext();
        if (!editing || !model || !item) return;
        editing.transform = hooks.captureTransform(item);
        editing.visible = item.visible;
        const liveAsp = hooks.getSourceAspect?.(item.sourceName);
        if (liveAsp) editing.aspect = { ...liveAsp };
        if (item.inputKind === 'browser_source') {
            editing.browserSize = {
                width: Math.max(16, Math.min(8192, Math.round(Number(item.transform?.sourceWidth) || item.rect?.width || 1920))),
                height: Math.max(16, Math.min(8192, Math.round(Number(item.transform?.sourceHeight) || item.rect?.height || 1080)))
            };
        }
        model = buildModel();
        refreshControls();
        refreshGeometry();
        $('ol-state-form-error').textContent = '';
        hooks.notice(`Captured the current stage pose for "${editing.name}". Save changes to update this state; no OBS write was made.`);
    });
    for (const name of ['pose', 'animation']) {
        const button = $('ol-state-tab-' + name);
        listen(button, 'click', () => switchTab(name));
        listen(button, 'keydown', event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const next = event.key === 'Home' ? 'pose' : event.key === 'End' ? 'animation' : name === 'pose' ? 'animation' : 'pose';
            switchTab(next);
            $('ol-state-tab-' + next).focus();
        });
    }
    listen($('ol-state-preview-motion'), 'click', () => startPreview(true));
    listen($('ol-state-path-edit'), 'click', () => {
        if (pathEditing && previewVisible) stopPreview();
        else startPreview(false, true);
    });
    listen($('ol-state-apply'), 'click', () => {
        if (!editing || $('ol-state-apply').disabled) return;
        const draft = copy(editing);
        playback.pause();
        hooks.applyDraft(draft);
    });
    listen($('ol-state-helper-check'), 'click', async event => {
        const button = event.currentTarget;
        button.disabled = true;
        $('ol-state-fade-reason').textContent = 'Checking the OBS helper…';
        try { await hooks.checkHelper(); }
        finally { button.disabled = false; }
    });
    listen($('ol-state-from'), 'change', event => {
        fromId = event.target.value; previewFromId = fromId;
        try { localStorage.setItem('sp_obs_layout_state_from', JSON.stringify({ id: editing.id, from: fromId })); } catch { /* Optional storage. */ }
        refreshControls(); refreshGeometry();
    });
    listen($('ol-state-play'), 'click', () => playback.play());
    listen($('ol-state-restart'), 'click', () => { playback.seek(0); playback.play(); });
    listen($('ol-state-scrub'), 'input', event => playback.seek(event.target.value));
    listen($('ol-state-waypoint-add'), 'click', () => {
        if (!editing || animation.motion.waypoints.length >= 6) return;
        const last = animation.motion.waypoints.at(-1) || model?.from.transform || editing.transform;
        animation.motion.waypoints.push({ x: ((last.x ?? last.positionX) + (editing.transform.positionX || 0)) / 2, y: ((last.y ?? last.positionY) + (editing.transform.positionY || 0)) / 2 - 80 });
        pointChanged();
    });
    const points = $('ol-state-waypoints');
    listen(points, 'click', event => {
        if (!editing || !event.target.closest('[data-point-remove]')) return;
        animation.motion.waypoints.splice(Number(event.target.closest('[data-point]').dataset.point), 1);
        pointChanged();
    });
    listen(points, 'dragstart', event => {
        if (!event.target.closest('[data-point-grip]')) { event.preventDefault(); return; }
        pointDrag = Number(event.target.closest('[data-point]').dataset.point);
        event.dataTransfer.setData('text/plain', String(pointDrag));
        event.dataTransfer.effectAllowed = 'move';
    });
    listen(points, 'dragover', event => { if (pointDrag !== null) event.preventDefault(); });
    listen(points, 'drop', event => {
        const row = event.target.closest('[data-point]');
        if (!row || pointDrag === null || !editing) return;
        event.preventDefault();
        const [point] = animation.motion.waypoints.splice(pointDrag, 1);
        animation.motion.waypoints.splice(Number(row.dataset.point), 0, point);
        pointDrag = null; pointChanged();
    });
    listen(points, 'dragend', () => { pointDrag = null; });
    listen(panel, 'keydown', event => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') { event.preventDefault(); $('ol-state-form').requestSubmit(); }
        if (event.key === 'Escape') { event.preventDefault(); if (previewVisible) stopPreview(); else close(); }
        event.stopPropagation();
    });
    listen($('ol-state-form'), 'invalid', event => {
        const next = $('ol-state-animation-panel').contains(event.target) ? 'animation' : 'pose';
        if (tab !== next) switchTab(next);
        if ($('ol-state-details').contains(event.target)) $('ol-state-details').open = true;
    }, { capture: true });
    listen(window, 'beforeunload', event => { if (dirty()) { event.preventDefault(); event.returnValue = ''; } });
    listen(document, 'visibilitychange', () => { if (document.hidden) { finishDrag(); playback.pause(); } });
    listen(window, 'pagehide', event => { finishDrag(); playback.pause(); if (!event.persisted) { playback.dispose(); listeners.abort(); } });
    return {
        open, close, canLeave, stopPreview, renderOverlay, refreshControls, play: () => startPreview(true),
        get previewing() { return previewVisible; },
        get active() { return Boolean(editing); },
        get id() { return editing?.id; },
        updateContext() { if (editing) { playback.pause(); model = buildModel(); refreshGeometry(); } },
        updateStates() {
            if (editing) {
                const previousFrom = fromId;
                const saved = hooks.getStates().find(state => state.id === editing.id);
                const changed = saved && !dirty() && JSON.stringify(saved) !== baseline;
                if (changed) {
                    editing = copy(saved); baseline = JSON.stringify(editing);
                    $('ol-state-name').value = editing.name;
                    for (const key of ['transform', 'crop', 'visible', 'aspect', 'border', 'browserSize']) {
                        const cb = $('ol-state-mask-' + key);
                        if (cb) cb.checked = Boolean(editing.applyMask[key]);
                    }
                    if (animation.fromStateId && !editing.transitions?.some(rule => rule.fromStateId === animation.fromStateId)) animation.reset();
                    renderPoints();
                }
                renderChoices(); refreshControls();
                if (changed || previousFrom !== fromId) refreshGeometry();
            }
        },
        setCapabilities(next) { capabilities = next || {}; if (editing) refreshControls(); },
        async flushPose() { playback.pause(); await pose.flush(); },
        suspend() { playback.pause(); finishDrag(); pose.suspend(); },
        dispose() { finishDrag(); pose.dispose(); animation.dispose(); playback.dispose(); listeners.abort(); }
    };
}
