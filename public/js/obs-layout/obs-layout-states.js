const PREFIX = '/api/obs-layout/source-states';
const SEARCH_KEY = 'sp_obs_layout_state_search';
const GRIP = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="8" cy="5" r="2"/><circle cx="16" cy="5" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="19" r="2"/><circle cx="16" cy="19" r="2"/></svg>';
const MORE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';
const PLAY = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m8 5 11 7-11 7z"/></svg>';
const STOP = '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="1"/></svg>';
const REMOVE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg>';
const PATH_NAMES = { direct: 'Direct', 'arc-up': 'Arc up', 'arc-down': 'Arc down', 's-curve': 'S-curve', 'elbow-hv': 'Horizontal / vertical', 'elbow-vh': 'Vertical / horizontal', custom: 'Custom path' };
const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const identity = (sceneName, item) => item ? `${sceneName}\0${item.containerName || sceneName}\0${item.sceneItemId}` : '';
const stateIdentity = state => identity(state.sceneName, state);

export function createSourceStatesStudio(hooks) {
    let states = [];
    let status = null;
    let contextKey = '';
    let previewId = null;
    let previewRaf = null;
    let pollTimer = null;
    let request = null;
    let disposed = false;
    let suspended = false;
    let draggedId = null;
    let editing = null;
    let dialogReturnFocus = null;
    let renderSignature = '';
    let busy = false;
    let active = true;
    let scope = 'selected';
    let waypointDrag = null;
    const listeners = new AbortController();
    const dialog = $('ol-state-dialog');
    let query = '';
    try { query = localStorage.getItem(SEARCH_KEY) || ''; } catch { /* Storage is optional. */ }
    try { scope = localStorage.getItem('sp_obs_layout_state_scope') === 'all' ? 'all' : 'selected'; } catch { /* Storage is optional. */ }
    $('ol-state-scope').value = scope;
    $('ol-state-search').value = query;
    $('ol-state-context-search').value = query;

    function listen(target, event, handler) {
        target?.addEventListener(event, handler, { signal: listeners.signal });
    }

    function observed(state) {
        const item = status?.items?.find(candidate => stateIdentity(candidate) === stateIdentity(state) && candidate.sourceName === state.sourceName);
        if (status && (!status.enabled || !status.obsConnected)) return { label: 'Unavailable', active: false, error: 'OBS is disabled or disconnected.' };
        if (!item) return { label: 'Unavailable', active: false, error: 'Refresh live status to check this target.' };
        const label = { active: 'Active', modified: 'Modified', transitioning: 'Transitioning', unavailable: 'Unavailable' }[item.status] || 'Unavailable';
        return { label, active: item.status === 'active' && item.activeStateIds?.includes(state.id), error: item.error || '' };
    }

    function row(state, library) {
        const live = observed(state);
        const preview = previewId === state.id;
        const badge = live.active ? 'Active' : live.label === 'Active' ? 'Modified' : live.label;
        return `<div class="ol-state-row${preview ? ' is-preview' : ''}" data-state-row="${esc(state.id)}">
            <button type="button" class="ol-state-grip" draggable="true" data-state-drag="${esc(state.id)}" aria-label="Drag to reorder ${esc(state.name)}" title="Drag to reorder">${GRIP}</button>
            <div class="ol-state-info"><span class="ol-state-name" title="${esc(state.name)}">${esc(state.name)}</span>
                ${library ? `<span class="ol-state-target">${esc(state.sceneName)}${state.containerName && state.containerName !== state.sceneName ? ` / ${esc(state.containerName)}` : ''} / ${esc(state.sourceName)} · #${esc(state.sceneItemId)}</span>` : ''}
                <span class="ol-state-badges"><span class="ol-pill ${live.active ? 'live' : badge === 'Unavailable' ? 'warn' : ''}" title="${esc(live.error)}">${badge}</span><span class="ol-state-motion" title="${esc(PATH_NAMES[state.pathType] || 'Direct')}">${state.transitionType === 'cut' ? 'Cut' : `${state.durationMs ?? 450} ms · ${esc(PATH_NAMES[state.pathType] || 'Direct')}`}</span></span>
            </div>
            <div class="ol-state-actions">
                ${!library ? `<button type="button" class="ol-icon-btn" data-state-action="preview" aria-pressed="${preview}" title="${preview ? 'Stop local preview' : 'Preview locally'}" aria-label="${preview ? 'Stop preview of' : 'Preview'} ${esc(state.name)}">${preview ? STOP : PLAY}</button>` : ''}
                <button type="button" class="btn btn-secondary btn-sm" data-state-action="apply"${badge === 'Unavailable' || busy ? ' disabled' : ''} aria-label="Apply ${esc(state.name)} to OBS">Apply</button>
                <details class="ol-state-menu"><summary aria-label="More actions for ${esc(state.name)}">${MORE}</summary><div>
                    <button type="button" data-state-action="edit">Edit / rename</button>
                    <button type="button" data-state-action="duplicate">Duplicate</button>
                    ${library ? '<button type="button" data-state-action="rebind">Rebind to selected source</button>' : ''}
                    <button type="button" data-state-action="delete">Delete</button>
                </div></details>
            </div>
        </div>`;
    }

    function render(force = false) {
        if (disposed) return;
        const { item } = hooks.getContext();
        const matches = state => `${state.name} ${state.sceneName} ${state.containerName || ''} ${state.sourceName} ${state.sceneItemId}`.toLowerCase().includes(query.toLowerCase());
        const local = states.filter(state => stateIdentity(state) === contextKey && state.sourceName === item?.sourceName);
        const filtered = states.filter(matches);
        const signature = JSON.stringify([states, status, contextKey, previewId, query, busy, scope]);
        if (!force && signature === renderSignature) return;
        renderSignature = signature;
        $('ol-state-capture').disabled = !item || busy;
        $('ol-state-capture').hidden = !item;
        $('ol-state-count').textContent = String(local.length);
        $('ol-state-source-label').textContent = scope === 'all' ? 'All saved source states' : item?.sourceName || 'Select a source in Layers';
        $('ol-state-count').hidden = scope === 'all';
        $('ol-state-selected').hidden = scope !== 'selected';
        $('ol-state-all').hidden = scope !== 'all';
        $('ol-state-list').innerHTML = scope === 'selected' ? local.filter(matches).map(state => row(state, false)).join('') || `<p class="ol-state-help">${item ? local.length ? 'No matching states.' : 'Save your first state for this source.' : 'Select a source in Layers to get started.'}</p>` : '';
        $('ol-state-library-list').innerHTML = scope === 'all' ? filtered.map(state => row(state, true)).join('') || '<p class="ol-state-help">No saved source states match.</p>' : '';
        const activeNames = local.filter(state => observed(state).active).map(state => state.name);
        $('ol-state-summary').textContent = !item ? 'Select a source' : activeNames.length ? activeNames.join(', ') : `${local.length} saved`;
        $('ol-state-search-wrap').hidden = states.length < 7 && !query;
        $('ol-state-context-search-wrap').hidden = local.length < 7 && !query;
        $('ol-state-library-count').textContent = String(states.length);
        $('ol-state-preview-note').hidden = !previewId;
        $('ol-state-stop').hidden = !previewId;
    }

    function stopPreview() {
        if (previewRaf !== null) cancelAnimationFrame(previewRaf);
        previewRaf = null;
        if (previewId !== null) {
            previewId = null;
            hooks.setPreview(null);
            render();
        }
    }

    function preview(state) {
        const { item, sceneName } = hooks.getContext();
        if (!item || identity(sceneName, item) !== stateIdentity(state)) return;
        if (previewId === state.id) { stopPreview(); return; }
        stopPreview();
        previewId = state.id;
        const mask = { transform: true, crop: true, visible: true, ...state.applyMask };
        const startTransform = hooks.captureTransform(item);
        const target = { ...startTransform };
        for (const [key, value] of Object.entries(state.transform || {})) {
            if (['cropLeft', 'cropRight', 'cropTop', 'cropBottom'].includes(key) ? mask.crop : mask.transform) target[key] = value;
        }
        const from = { ...item.rect, rotation: Number(item.transform?.rotation) || 0 };
        const to = { ...hooks.getTargetRect(item, target), rotation: Number(target.rotation) || 0 };
        const visible = mask.visible ? state.visible : item.visible;
        const duration = state.transitionType === 'cut' ? 0 : Math.min(3000, Math.max(0, Number(state.durationMs) || 0));
        const start = performance.now();
        const frame = now => {
            if (disposed || document.hidden || previewId !== state.id) { stopPreview(); return; }
            const progress = duration ? Math.min(1, (now - start) / duration) : 1;
            const t = hooks.easing(progress, state.easing);
            const x0 = Number(startTransform.positionX) || 0, y0 = Number(startTransform.positionY) || 0;
            const x1 = Number(target.positionX) || 0, y1 = Number(target.positionY) || 0;
            const point = hooks.path(x0, y0, x1, y1, t, mask.transform ? state : { pathType: 'direct' });
            hooks.setPreview({
                sceneItemId: item.sceneItemId,
                left: from.left + (to.left - from.left) * t + point.x - (x0 + (x1 - x0) * t),
                top: from.top + (to.top - from.top) * t + point.y - (y0 + (y1 - y0) * t),
                width: from.width + (to.width - from.width) * t,
                height: from.height + (to.height - from.height) * t,
                rotation: from.rotation + (to.rotation - from.rotation) * t,
                visible: progress === 1 ? visible : item.visible || visible
            });
            previewRaf = progress < 1 ? requestAnimationFrame(frame) : null;
        };
        render();
        previewRaf = requestAnimationFrame(frame);
    }

    function scheduleStatus() {
        clearTimeout(pollTimer);
        pollTimer = null;
        if (!disposed && active && !suspended && !document.hidden && states.length) pollTimer = setTimeout(refreshStatus, 10000);
    }

    async function refreshStatus() {
        if (disposed || !active || suspended || document.hidden || request) return;
        clearTimeout(pollTimer);
        request = new AbortController();
        const currentRequest = request;
        const timeout = setTimeout(() => currentRequest.abort(), 8000);
        try {
            status = await hooks.api(`${PREFIX}/status`, { signal: currentRequest.signal });
            render();
        } catch (error) {
            if (error.name !== 'AbortError' || (!disposed && active && !suspended && !document.hidden)) {
                status = { enabled: false, obsConnected: false, items: [] };
                render();
            }
        } finally {
            clearTimeout(timeout);
            if (request === currentRequest) request = null;
            scheduleStatus();
        }
    }

    function setStates(next) {
        states = Array.isArray(next) ? next : [];
        if (previewId && !states.some(state => state.id === previewId)) stopPreview();
        render();
        if (states.length) void refreshStatus();
        else scheduleStatus();
    }

    async function mutate(url, method, body) {
        if (busy) return;
        busy = true;
        render();
        try {
            await hooks.api(url, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
            const data = await hooks.api('/api/obs-layout');
            setStates(data.sourceStates || []);
            await refreshStatus();
            return true;
        } catch (error) {
            hooks.notice(`Source state: ${error.message}`);
            return false;
        } finally {
            busy = false;
            render();
        }
    }

    function openEditor(state = null, duplicate = false) {
        const { sceneName, item } = hooks.getContext();
        if (!state && !item) return;
        editing = state ? { ...state, ...(duplicate ? { id: undefined, name: `${state.name} (Copy)` } : {}) } : {
            name: '', sceneName, containerName: item.containerName || sceneName,
            sceneItemId: item.sceneItemId, sourceName: item.sourceName,
            transform: hooks.captureTransform(item), visible: item.visible,
            durationMs: Number($('ol-trans-dur')?.value) || 450,
            transitionType: $('ol-trans-type')?.value === 'cut' ? 'cut' : 'move',
            easing: $('ol-easing')?.value || 'ease-in-out',
            pathType: $('ol-path-type')?.value === 'custom' ? 'direct' : $('ol-path-type')?.value || 'direct',
            pathCurve: Number($('ol-path-curve')?.value ?? 28) / 100
        };
        $('ol-state-dialog-title').textContent = state ? duplicate ? 'Duplicate Source State' : 'Edit Source State' : 'Capture Source State';
        $('ol-state-name').value = editing.name;
        $('ol-state-dialog-target').textContent = `${editing.sceneName} / ${editing.containerName || editing.sceneName} / ${editing.sourceName} · #${editing.sceneItemId}`;
        for (const property of ['transform', 'crop', 'visible']) $('ol-state-mask-' + property).checked = editing.applyMask?.[property] !== false;
        for (const property of ['durationMs', 'transitionType', 'easing', 'pathType', 'pathCurve']) $('ol-state-' + property).value = String(editing[property] ?? (property === 'pathCurve' ? 0.28 : ''));
        editing.waypoints = (editing.waypoints || []).map(point => ({ ...point }));
        renderWaypoints();
        syncMotionControls();
        $('ol-state-form-error').textContent = '';
        dialogReturnFocus = document.activeElement;
        dialog.showModal();
        $('ol-state-name').focus();
    }

    function syncMotionControls() {
        const moving = $('ol-state-transitionType').value !== 'cut';
        const transform = $('ol-state-mask-transform').checked;
        const path = $('ol-state-pathType').value;
        for (const property of ['durationMs', 'easing']) {
            $('ol-state-' + property).closest('label').hidden = !moving;
            $('ol-state-' + property).disabled = !moving;
        }
        $('ol-state-pathType').closest('label').hidden = !moving || !transform;
        $('ol-state-pathType').disabled = !moving || !transform;
        $('ol-state-curve-wrap').hidden = !moving || !transform || !['arc-up', 'arc-down', 's-curve'].includes(path);
        $('ol-state-pathCurve').disabled = $('ol-state-curve-wrap').hidden;
        $('ol-state-waypoints-wrap').hidden = !moving || !transform || path !== 'custom';
        $('ol-state-waypoints').querySelectorAll('input').forEach(input => { input.disabled = $('ol-state-waypoints-wrap').hidden; });
    }

    function renderWaypoints() {
        const points = editing?.waypoints || [];
        $('ol-state-waypoint-count').textContent = `${points.length}/6`;
        $('ol-state-waypoint-add').hidden = points.length >= 6;
        $('ol-state-waypoints').innerHTML = points.map((point, index) => `<div class="ol-state-waypoint" data-point="${index}"><button type="button" class="ol-state-grip" draggable="true" data-point-grip aria-label="Drag path point ${index + 1}">${GRIP}</button><input class="input" type="number" step="any" value="${point.x}" data-coordinate="x" aria-label="Point ${index + 1} X" required><input class="input" type="number" step="any" value="${point.y}" data-coordinate="y" aria-label="Point ${index + 1} Y" required><button type="button" class="ol-icon-btn" data-point-remove aria-label="Remove point ${index + 1}">${REMOVE}</button></div>`).join('');
    }

    async function perform(action, state) {
        if (action === 'preview') preview(state);
        if (action === 'edit' || action === 'duplicate') openEditor(state, action === 'duplicate');
        if (action === 'delete' && window.confirm(`Delete source state "${state.name}"? Companion triggers using its ID will stop working.`)) {
            if (previewId === state.id) stopPreview();
            await mutate(`${PREFIX}/${encodeURIComponent(state.id)}`, 'DELETE');
        }
        if (action === 'rebind') {
            const { sceneName, item } = hooks.getContext();
            if (!item) { hooks.notice('Select an existing source in Layers, then rebind this saved state.'); return; }
            if (!window.confirm(`Rebind "${state.name}" to ${sceneName} / ${item.containerName || sceneName} / ${item.sourceName} (#${item.sceneItemId})? Its captured transform will be preserved.`)) return;
            stopPreview();
            await mutate(`${PREFIX}/${encodeURIComponent(state.id)}`, 'PATCH', {
                sceneName, containerName: item.containerName || sceneName,
                sceneItemId: item.sceneItemId, sourceName: item.sourceName
            });
        }
        if (action === 'apply') {
            hooks.confirm({
                title: `Apply "${state.name}" to Live OBS?`,
                desc: `Only ${state.sourceName} (#${state.sceneItemId}) in ${state.containerName || state.sceneName}, scene "${state.sceneName}", will change. Other scene items are not restored.`,
                lines: [`${state.transitionType || 'move'} · ${state.durationMs ?? 450}ms · ${state.easing || 'ease-in-out'}`, 'Native transform, crop and visibility only; shared source filters are not captured.'],
                okLabel: 'Confirm & Apply to OBS',
                onConfirm: async () => {
                    if (busy) return;
                    busy = true;
                    stopPreview();
                    render();
                    try {
                        const result = await hooks.api(`${PREFIX}/apply`, { method: 'POST', body: JSON.stringify({ id: state.id }) });
                        hooks.notice(result.cancelled || !result.applied ? 'Source state was superseded by another request; refresh live status.' : `Applied "${state.name}". Live status is observed independently; the staged draft is unchanged.`);
                        await refreshStatus();
                    } catch (error) { hooks.notice(`Source state: ${error.message}`); }
                    finally { busy = false; render(); }
                }
            });
        }
    }

    for (const list of [$('ol-state-list'), $('ol-state-library-list')]) {
        listen(list, 'click', event => {
            const button = event.target.closest('[data-state-action]');
            const state = states.find(candidate => candidate.id === button?.closest('[data-state-row]')?.dataset.stateRow);
            if (!state) return;
            button.closest('details')?.removeAttribute('open');
            void perform(button.dataset.stateAction, state);
        });
        listen(list, 'dragstart', event => {
            const grip = event.target.closest('[data-state-drag]');
            if (!grip || busy) { event.preventDefault(); return; }
            draggedId = grip.dataset.stateDrag;
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', draggedId);
        });
        listen(list, 'dragover', event => {
            if (draggedId && event.target.closest('[data-state-row]')) {
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
            }
        });
        listen(list, 'drop', event => {
            const target = event.target.closest('[data-state-row]')?.dataset.stateRow;
            if (!draggedId || !target || target === draggedId) return;
            event.preventDefault();
            const ids = states.map(state => state.id).filter(id => id !== draggedId);
            const oldIndex = states.findIndex(state => state.id === draggedId);
            const targetIndex = states.findIndex(state => state.id === target);
            ids.splice(ids.indexOf(target) + (oldIndex < targetIndex ? 1 : 0), 0, draggedId);
            draggedId = null;
            void mutate(`${PREFIX}/reorder`, 'POST', { ids });
        });
        listen(list, 'dragend', () => { draggedId = null; });
    }
    listen($('ol-state-capture'), 'click', () => openEditor());
    function showSelected() {
        scope = 'selected';
        $('ol-state-scope').value = scope;
        try { localStorage.setItem('sp_obs_layout_state_scope', scope); } catch { /* Storage is optional. */ }
        render();
    }
    listen($('ol-state-scope'), 'change', event => {
        scope = event.target.value;
        try { localStorage.setItem('sp_obs_layout_state_scope', scope); } catch { /* Storage is optional. */ }
        render();
    });
    for (const id of ['ol-state-transitionType', 'ol-state-pathType', 'ol-state-mask-transform']) listen($(id), 'change', syncMotionControls);
    listen($('ol-state-waypoint-add'), 'click', () => {
        if (!editing || editing.waypoints.length >= 6) return;
        const { item } = hooks.getContext();
        const from = item ? hooks.captureTransform(item) : editing.transform;
        const last = editing.waypoints.at(-1) || { x: from.positionX || 0, y: from.positionY || 0 };
        editing.waypoints.push({ x: (last.x + (editing.transform.positionX || 0)) / 2, y: (last.y + (editing.transform.positionY || 0)) / 2 });
        renderWaypoints();
    });
    const points = $('ol-state-waypoints');
    listen(points, 'input', event => {
        const coordinate = event.target.dataset.coordinate;
        const index = Number(event.target.closest('[data-point]')?.dataset.point);
        if (editing?.waypoints[index] && coordinate) editing.waypoints[index][coordinate] = event.target.valueAsNumber;
    });
    listen(points, 'click', event => {
        if (!event.target.closest('[data-point-remove]') || !editing) return;
        editing.waypoints.splice(Number(event.target.closest('[data-point]').dataset.point), 1);
        renderWaypoints();
    });
    listen(points, 'dragstart', event => {
        if (!event.target.closest('[data-point-grip]')) { event.preventDefault(); return; }
        waypointDrag = Number(event.target.closest('[data-point]').dataset.point);
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', String(waypointDrag));
    });
    listen(points, 'dragover', event => { if (waypointDrag !== null) event.preventDefault(); });
    listen(points, 'drop', event => {
        event.preventDefault();
        const row = event.target.closest('[data-point]');
        if (waypointDrag === null || !row || !editing) return;
        const [point] = editing.waypoints.splice(waypointDrag, 1);
        editing.waypoints.splice(Number(row.dataset.point), 0, point);
        waypointDrag = null;
        renderWaypoints();
    });
    listen(points, 'dragend', () => { waypointDrag = null; });
    listen($('ol-state-stop'), 'click', stopPreview);
    listen($('ol-state-refresh'), 'click', () => {
        void (async () => {
            try {
                const data = await hooks.api('/api/obs-layout');
                setStates(data.sourceStates || []);
                await refreshStatus();
            } catch (error) { hooks.notice(`Source states: ${error.message}`); }
        })();
    });
    for (const search of [$('ol-state-search'), $('ol-state-context-search')]) {
        listen(search, 'input', event => {
            query = event.target.value;
            $('ol-state-search').value = query;
            $('ol-state-context-search').value = query;
            try { localStorage.setItem(SEARCH_KEY, query); } catch { /* Storage is optional. */ }
            render();
        });
    }
    listen($('ol-state-form'), 'submit', async event => {
        event.preventDefault();
        if (!editing || busy) return;
        const name = $('ol-state-name').value.trim();
        const applyMask = Object.fromEntries(['transform', 'crop', 'visible'].map(property => [property, $('ol-state-mask-' + property).checked]));
        if (!name || !Object.values(applyMask).some(Boolean)) {
            $('ol-state-form-error').textContent = 'Enter a name and select at least one property.';
            return;
        }
        const payload = {
            ...editing, name, applyMask,
            durationMs: Number($('ol-state-durationMs').value),
            transitionType: $('ol-state-transitionType').value,
            easing: $('ol-state-easing').value,
            pathType: $('ol-state-pathType').value,
            pathCurve: Number($('ol-state-pathCurve').value)
        };
        $('ol-state-save').disabled = true;
        const saved = await mutate(editing.id ? `${PREFIX}/${encodeURIComponent(editing.id)}` : PREFIX, editing.id ? 'PATCH' : 'POST', payload);
        $('ol-state-save').disabled = false;
        if (saved) {
            stopPreview();
            dialog.close();
            hooks.notice(`Saved source state "${name}". No live OBS changes were made.`);
        } else $('ol-state-form-error').textContent = 'Could not save this state. Check the studio notice and retry.';
    });
    listen($('ol-state-cancel'), 'click', () => dialog.close());
    listen(dialog, 'close', () => { editing = null; (dialogReturnFocus?.isConnected ? dialogReturnFocus : $('ol-state-capture')).focus(); });
    // Keep studio keyboard shortcuts from editing the draft behind the modal.
    listen(dialog, 'keydown', event => event.stopPropagation());
    listen(document, 'visibilitychange', () => {
        if (document.hidden) {
            clearTimeout(pollTimer);
            request?.abort();
            stopPreview();
        } else if (states.length) void refreshStatus();
    });
    function dispose() {
        disposed = true;
        clearTimeout(pollTimer);
        request?.abort();
        stopPreview();
        listeners.abort();
    }
    listen(window, 'pagehide', event => { if (!event.persisted) dispose(); else { suspended = true; clearTimeout(pollTimer); request?.abort(); stopPreview(); } });
    listen(window, 'pageshow', () => { suspended = false; if (states.length) void refreshStatus(); });
    render();
    return {
        setStates,
        stopPreview,
        dispose,
        showSelected,
        setActive(value) {
            active = value;
            if (!active) { clearTimeout(pollTimer); request?.abort(); stopPreview(); }
            else if (states.length) void refreshStatus();
        },
        updateContext() {
            const { sceneName, item } = hooks.getContext();
            const next = identity(sceneName, item);
            if (next !== contextKey) { stopPreview(); contextKey = next; }
            render();
        }
    };
}
