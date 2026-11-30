import { createStateMotionEditor } from './obs-layout-state-editor.js';

const PREFIX = '/api/obs-layout/source-states';
const SEARCH_KEY = 'sp_obs_layout_state_search';
const GRIP = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="8" cy="5" r="2"/><circle cx="16" cy="5" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="19" r="2"/><circle cx="16" cy="19" r="2"/></svg>';
const MORE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';
const PATH_NAMES = { direct: 'Direct', 'arc-up': 'Arc up', 'arc-down': 'Arc down', 's-curve': 'S-curve', 'elbow-hv': 'Horizontal / vertical', 'elbow-vh': 'Vertical / horizontal', custom: 'Custom path' };
const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const identity = (sceneName, item) => item ? JSON.stringify([sceneName, item.containerName || sceneName, item.sceneItemId, item.sourceName]) : '';
const stateIdentity = state => identity(state.sceneName, state);

export function createSourceStatesStudio(hooks) {
    let states = [], status = null, contextKey = '', query = '', scope = 'selected';
    let pollTimer = null, request = null, disposed = false, suspended = false, active = true;
    let draggedId = null, renderSignature = '', busy = false;
    const listeners = new AbortController();
    const listen = (target, event, handler) => target?.addEventListener(event, handler, { signal: listeners.signal });
    const editor = createStateMotionEditor({
        ...hooks, getStates: () => states,
        save: state => mutate(state.id ? `${PREFIX}/${encodeURIComponent(state.id)}` : PREFIX, state.id ? 'PATCH' : 'POST', state).then(result => result?.sourceState || null),
        apply: state => perform('apply', state),
        checkHelper: () => refreshStatus(true, true),
        canApply: state => Boolean(status?.enabled && status?.obsConnected && !busy && states.some(candidate => candidate.id === state?.id) && observed(state).label !== 'Unavailable'),
        onOpen: () => { hooks.onEditorOpen(); render(true); },
        onClose: () => render(true)
    });
    try { query = localStorage.getItem(SEARCH_KEY) || ''; scope = localStorage.getItem('sp_obs_layout_state_scope') === 'all' ? 'all' : 'selected'; } catch { /* Optional storage. */ }
    $('ol-state-scope').value = scope;
    $('ol-state-search').value = query;
    $('ol-state-context-search').value = query;

    function observed(state) {
        const item = status?.items?.find(candidate => stateIdentity(candidate) === stateIdentity(state));
        if (status && (!status.enabled || !status.obsConnected)) return { label: 'Unavailable', active: false, error: 'OBS is disabled or disconnected.' };
        if (!item) return { label: status ? 'Unavailable' : 'Checking', active: false, error: status ? 'Refresh live status to check this target.' : 'Checking live OBS status…' };
        return { label: { active: 'Active', modified: 'Modified', transitioning: 'Transitioning', unavailable: 'Unavailable' }[item.status] || 'Unavailable', active: item.status === 'active' && item.activeStateIds?.includes(state.id), error: item.error || '' };
    }
    function row(state, library) {
        const live = observed(state);
        const badge = live.active ? 'Active' : live.label === 'Active' ? 'Modified' : live.label;
        const fadeUnavailable = state.transitionType === 'fade' && status?.capabilities?.itemFade?.available !== true;
        const motion = state.transitionType === 'cut' ? 'Cut' : state.transitionType === 'fade' ? `${state.durationMs} ms · Fade` : `${state.durationMs ?? 450} ms · ${PATH_NAMES[state.pathType] || 'Direct'}`;
        return `<div class="ol-state-row${editor.id === state.id ? ' is-preview' : ''}" data-state-row="${esc(state.id)}">
            <button type="button" class="ol-state-grip" draggable="true" data-state-drag="${esc(state.id)}" aria-label="Drag to reorder ${esc(state.name)}" title="Drag to reorder">${GRIP}</button>
            <div class="ol-state-info"><span class="ol-state-name" title="${esc(state.name)}">${esc(state.name)}</span>
                ${library ? `<span class="ol-state-target">${esc(state.sceneName)} / ${esc(state.sourceName)} · #${state.sceneItemId}</span>` : ''}
                <span class="ol-state-badges"><span class="ol-pill ${live.active ? 'live' : badge === 'Unavailable' ? 'warn' : ''}" title="${esc(live.error)}">${badge}</span><span class="ol-state-motion" title="${esc(motion)}">${esc(motion)}</span></span>
            </div>
            <div class="ol-state-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-state-action="preview" title="Visual path editor and local preview" aria-label="Preview and edit motion for ${esc(state.name)}">Motion</button>
                <button type="button" class="btn btn-secondary btn-sm" data-state-action="apply"${!status || badge === 'Unavailable' || fadeUnavailable || busy ? ' disabled' : ''} title="${esc(fadeUnavailable ? status?.capabilities?.itemFade?.reason || 'Reload the current OBS Lua helper to use item-local Fade' : live.error)}" aria-label="Apply ${esc(state.name)} to OBS">Apply</button>
                <details class="ol-state-menu"><summary aria-label="More actions for ${esc(state.name)}">${MORE}</summary><div>
                    <button type="button" data-state-action="edit">Edit state</button>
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
        const local = states.filter(state => stateIdentity(state) === contextKey);
        const signature = JSON.stringify([states, status, contextKey, query, busy, scope, editor.id]);
        if (!force && signature === renderSignature) return;
        renderSignature = signature;
        $('ol-state-capture').disabled = !item || busy;
        $('ol-state-capture').hidden = !item;
        $('ol-state-count').textContent = String(local.length);
        $('ol-state-count').hidden = scope === 'all';
        $('ol-state-source-label').textContent = scope === 'all' ? 'All saved source states' : item?.sourceName || 'Select a source in Layers';
        $('ol-state-selected').hidden = scope !== 'selected';
        $('ol-state-all').hidden = scope !== 'all';
        $('ol-state-list').innerHTML = scope === 'selected' ? local.filter(matches).map(state => row(state, false)).join('') || `<p class="ol-state-help">${item ? local.length ? 'No matching states.' : 'Save your first state for this source.' : 'Select a source in Layers to get started.'}</p>` : '';
        $('ol-state-library-list').innerHTML = scope === 'all' ? states.filter(matches).map(state => row(state, true)).join('') || '<p class="ol-state-help">No saved source states match.</p>' : '';
        const names = local.filter(state => observed(state).active).map(state => state.name);
        $('ol-state-summary').textContent = !item ? 'Select a source' : names.length ? names.join(', ') : `${local.length} saved`;
        $('ol-state-search-wrap').hidden = states.length < 7 && !query;
        $('ol-state-context-search-wrap').hidden = local.length < 7 && !query;
        $('ol-state-library-count').textContent = String(states.length);
    }
    function scheduleStatus() {
        clearTimeout(pollTimer);
        pollTimer = null;
        if (!disposed && active && !suspended && !document.hidden && states.length) pollTimer = setTimeout(refreshStatus, 10000);
    }
    function setBusy(value) {
        busy = value;
        editor.refreshControls();
        render();
    }
    async function refreshStatus(force = false, checkHelper = false) {
        if (disposed || !active || suspended || document.hidden || (request && !force)) return;
        request?.abort();
        clearTimeout(pollTimer);
        const current = request = new AbortController();
        const timeout = setTimeout(() => current.abort(), 8000);
        try {
            const next = await hooks.api(`${PREFIX}/status${checkHelper ? '?checkHelper=1' : ''}`, { signal: current.signal });
            if (request !== current || disposed || !active || suspended) return;
            status = next;
            if (Array.isArray(status.states)) states = status.states;
            editor.setCapabilities(status.capabilities);
            editor.updateStates();
            render();
        } catch (error) {
            if (request === current && (error.name !== 'AbortError' || (!disposed && active && !suspended && !document.hidden))) {
                status = { enabled: false, obsConnected: false, items: [] };
                editor.setCapabilities({});
                render();
            }
        } finally {
            clearTimeout(timeout);
            if (request === current) { request = null; scheduleStatus(); }
        }
    }
    function setStates(next, refresh = true) {
        states = Array.isArray(next) ? next : [];
        editor.updateStates();
        render();
        if (states.length && refresh) void refreshStatus(true); else scheduleStatus();
    }
    async function mutate(url, method, body) {
        if (busy) return null;
        setBusy(true);
        try {
            const result = await hooks.api(url, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
            if (result.state?.sourceStates) setStates(result.state.sourceStates, false);
            else { const data = await hooks.api('/api/obs-layout'); setStates(data.sourceStates || [], false); }
            await refreshStatus(true, result.sourceState?.transitionType === 'fade');
            return result;
        } catch (error) { hooks.notice(`Source state: ${error.message}`); return null; }
        finally { setBusy(false); }
    }
    async function perform(action, state) {
        if (action === 'preview' || action === 'edit' || action === 'duplicate') {
            if (editor.open(state, action === 'duplicate') && action === 'preview') editor.play();
        }
        if (action === 'delete' && window.confirm(`Delete "${state.name}"? Companion triggers using its ID will stop working.`)) {
            if (editor.id === state.id && !editor.close()) return;
            await mutate(`${PREFIX}/${encodeURIComponent(state.id)}`, 'DELETE');
        }
        if (action === 'rebind') {
            const { sceneName, item } = hooks.getContext();
            if (!item) { hooks.notice('Select an existing source in Layers, then rebind this saved state.'); return; }
            if (editor.active && !editor.close()) return;
            if (!window.confirm(`Rebind "${state.name}" to ${sceneName} / ${item.sourceName} (#${item.sceneItemId})? Its captured transform is preserved.`)) return;
            await mutate(`${PREFIX}/${encodeURIComponent(state.id)}`, 'PATCH', { sceneName, containerName: item.containerName || sceneName, sceneItemId: item.sceneItemId, sourceName: item.sourceName });
        }
        if (action === 'apply') {
            hooks.confirm({
                title: `Apply "${state.name}" to live OBS?`,
                desc: `Only ${state.sourceName} (#${state.sceneItemId}) in "${state.sceneName}" changes. Apply starts from actual live OBS, not the preview's From state.`,
                lines: [`${state.transitionType || 'move'} · ${state.durationMs ?? 450}ms`, 'Other scene items and your staged draft are unchanged.'],
                okLabel: 'Confirm & Apply to OBS',
                onConfirm: async () => {
                    if (busy) return;
                    setBusy(true); editor.stopPreview();
                    try {
                        const result = await hooks.api(`${PREFIX}/apply`, { method: 'POST', body: JSON.stringify({ id: state.id }) });
                        hooks.notice(result.cancelled || !result.applied ? 'Source state was superseded by another request.' : `Applied "${state.name}". The staged draft is unchanged.`);
                        await refreshStatus(true);
                    } catch (error) { hooks.notice(`Source state: ${error.message}`); }
                    finally { setBusy(false); }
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
        listen(list, 'dragover', event => { if (draggedId && event.target.closest('[data-state-row]')) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; } });
        listen(list, 'drop', event => {
            const target = event.target.closest('[data-state-row]')?.dataset.stateRow;
            if (!draggedId || !target || target === draggedId) return;
            event.preventDefault();
            const ids = states.map(state => state.id).filter(id => id !== draggedId);
            ids.splice(ids.indexOf(target) + (states.findIndex(state => state.id === draggedId) < states.findIndex(state => state.id === target) ? 1 : 0), 0, draggedId);
            draggedId = null;
            void mutate(`${PREFIX}/reorder`, 'POST', { ids });
        });
        listen(list, 'dragend', () => { draggedId = null; });
    }
    listen($('ol-state-capture'), 'click', () => editor.open());
    listen($('ol-state-scope'), 'change', event => {
        scope = event.target.value;
        try { localStorage.setItem('sp_obs_layout_state_scope', scope); } catch { /* Optional storage. */ }
        render();
    });
    listen($('ol-state-refresh'), 'click', () => { void refreshStatus(true, true); });
    for (const search of [$('ol-state-search'), $('ol-state-context-search')]) listen(search, 'input', event => {
        query = event.target.value;
        $('ol-state-search').value = query; $('ol-state-context-search').value = query;
        try { localStorage.setItem(SEARCH_KEY, query); } catch { /* Optional storage. */ }
        render();
    });
    listen(document, 'visibilitychange', () => {
        if (document.hidden) { clearTimeout(pollTimer); request?.abort(); editor.suspend(); }
        else if (states.length) void refreshStatus();
    });
    function dispose() { disposed = true; clearTimeout(pollTimer); request?.abort(); editor.dispose(); listeners.abort(); }
    listen(window, 'pagehide', event => { if (!event.persisted) dispose(); else { suspended = true; clearTimeout(pollTimer); request?.abort(); editor.suspend(); } });
    listen(window, 'pageshow', () => { suspended = false; if (states.length) void refreshStatus(); });
    render();
    return {
        setStates, dispose,
        stopPreview: editor.stopPreview,
        renderOverlay: editor.renderOverlay,
        closeEditor: editor.close,
        get editing() { return editor.active; },
        showSelected() { scope = 'selected'; $('ol-state-scope').value = scope; try { localStorage.setItem('sp_obs_layout_state_scope', scope); } catch { /* Optional storage. */ } render(); },
        setActive(value) { active = value; if (!active) { clearTimeout(pollTimer); request?.abort(); editor.suspend(); } else if (states.length) void refreshStatus(); },
        updateContext() {
            const { sceneName, item } = hooks.getContext();
            const next = identity(sceneName, item);
            if (next !== contextKey) { editor.stopPreview(); contextKey = next; editor.updateContext(); }
            render();
        }
    };
}
