import { createStateMotionEditor } from './obs-layout-state-editor.js';

const PREFIX = '/api/obs-layout/source-states';
const SEARCH_KEY = 'sp_obs_layout_state_search';
const GRIP = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="8" cy="5" r="2"/><circle cx="16" cy="5" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="19" r="2"/><circle cx="16" cy="19" r="2"/></svg>';
const MORE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';
const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const identity = (sceneName, item) => item ? JSON.stringify([sceneName, item.containerName || sceneName, item.sceneItemId, item.sourceName]) : '';
const stateIdentity = state => identity(state.sceneName, state);

export function createSourceStatesStudio(hooks) {
    let states = [], status = null, contextKey = '', query = '', scope = 'selected';
    let pollTimer = null, request = null, disposed = false, suspended = false, active = true;
    let draggedId = null, renderSignature = '', busy = false;
    let createDraft = null, createContext = '', mutationError = '', applySequence = 0;
    const applying = new Map();
    const scopeButtons = [...document.querySelectorAll('[data-state-scope]')];
    const listeners = new AbortController();
    const listen = (target, event, handler) => target?.addEventListener(event, handler, { signal: listeners.signal });
    const editor = createStateMotionEditor({
        ...hooks, getStates: () => states,
        save: state => mutate(state.id ? `${PREFIX}/${encodeURIComponent(state.id)}` : PREFIX, state.id ? 'PATCH' : 'POST', state).then(result => result?.sourceState || null),
        applyDraft: state => perform('apply', state, true),
        getActiveStateId: state => {
            if (!state) return null;
            const item = status?.items?.find(candidate => stateIdentity(candidate) === stateIdentity(state));
            return item?.status === 'active' && item.activeStateIds?.length === 1 ? item.activeStateIds[0] : null;
        },
        checkHelper: () => refreshStatus(true, true),
        canApplyDraft: () => Boolean(status?.enabled && status?.obsConnected && !busy),
        onOpen: () => { hooks.onEditorOpen(); render(true); void refreshStatus(true); },
        onClose: () => { hooks.onEditorClose?.(); render(true); }
    });
    try { query = localStorage.getItem(SEARCH_KEY) || ''; scope = localStorage.getItem('sp_obs_layout_state_scope') === 'all' ? 'all' : 'selected'; } catch { /* Optional storage. */ }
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
        const statusBadge = !['Active', 'Unavailable', 'Checking'].includes(badge);
        const pending = applying.get(stateIdentity(state))?.id === state.id;
        const unavailable = !status?.enabled || !status?.obsConnected || badge === 'Unavailable';
        const extraTags = [];
        if (state.applyMask?.browserSize && state.browserSize) extraTags.push(`<span class="ol-mini-tag">${state.browserSize.width}×${state.browserSize.height}</span>`);
        if (state.applyMask?.aspect) extraTags.push(`<span class="ol-mini-tag aspect">${esc(state.aspect?.ratio || 'native')}</span>`);
        if (state.applyMask?.border) extraTags.push(`<span class="ol-mini-tag border">${state.border?.standby === true ? 'Standby' : 'Border'}</span>`);
        return `<div class="ol-state-row${editor.id === state.id ? ' is-selected' : ''}" data-state-row="${esc(state.id)}">
            <button type="button" class="ol-state-grip" draggable="true" data-state-drag="${esc(state.id)}" aria-label="Drag to reorder ${esc(state.name)}" title="Drag to reorder">${GRIP}</button>
            <button type="button" class="ol-state-select" data-state-action="apply" aria-pressed="${Boolean(live.active)}"${busy || unavailable ? ' disabled' : ''} title="${esc(unavailable ? live.error || 'Waiting for OBS' : `Apply saved "${state.name}" to OBS`)}"><span class="ol-state-info"><span class="ol-state-name">${esc(state.name)}</span>
                ${library ? `<span class="ol-state-target">${esc(state.sceneName)} / ${esc(state.sourceName)} · #${state.sceneItemId}</span>` : ''}
                ${extraTags.length ? `<span class="ol-layer-tags">${extraTags.join('')}</span>` : ''}
                ${statusBadge ? `<span class="ol-state-motion">${pending ? 'Applying to OBS' : badge}</span>` : ''}
            </span>${pending ? '<span class="ol-state-active-dot is-applying" title="Applying to OBS; another state can retarget it" aria-label="Applying to OBS"></span>' : live.active ? '<span class="ol-state-active-dot" title="Matches the live OBS pose" aria-label="Active in OBS"></span>' : badge === 'Unavailable' ? `<span class="ol-state-unavailable" title="${esc(live.error)}" aria-label="Unavailable in OBS">!</span>` : ''}</button>
            <div class="ol-state-actions">
                <button type="button" class="ol-icon-btn" data-state-action="edit" title="Edit pose and animation" aria-label="Edit ${esc(state.name)}"${busy ? ' disabled' : ''}><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m16 3 5 5M3 21l5-1L21 7a2.1 2.1 0 0 0-5-5L3 15v6Z"/></svg></button>
                <details class="ol-state-menu"><summary aria-label="More actions for ${esc(state.name)}">${MORE}</summary><div>
                    <button type="button" data-state-action="preview">Preview motion</button>
                    <button type="button" data-state-action="rename">Rename</button>
                    <button type="button" data-state-action="duplicate">Duplicate</button>
                    <button type="button" data-state-action="copy-to-scene">Copy to scene…</button>
                    ${library ? '<button type="button" data-state-action="rebind">Rebind to selected source</button>' : ''}
                    <button type="button" data-state-action="delete">Delete</button>
                </div></details>
            </div>
        </div>`;
    }
    function render(force = false) {
        if (disposed) return;
        const { item, sceneName } = hooks.getContext();
        const sceneStates = states.filter(state => state.sceneName === sceneName);
        const matches = state => `${state.name} ${state.sceneName} ${state.containerName || ''} ${state.sourceName} ${state.sceneItemId}`.toLowerCase().includes(query.toLowerCase());
        const local = sceneStates.filter(state => stateIdentity(state) === identity(sceneName, item));
        const signature = JSON.stringify([states, status, sceneName, contextKey, query, busy, scope, editor.id, [...applying]]);
        if (!force && signature === renderSignature) return;
        renderSignature = signature;
        $('ol-state-capture').disabled = !item || busy || applying.size > 0;
        $('ol-state-create-save').disabled = busy || applying.size > 0;
        $('ol-state-create-cancel').disabled = busy;
        $('ol-state-capture').hidden = !item;
        $('ol-state-count').textContent = String(local.length);
        $('ol-state-count').hidden = scope === 'all';
        const copyAllBtn = $('ol-state-copy-all');
        if (copyAllBtn) {
            const available = scope === 'all' ? sceneStates.length : (item ? local.length : 0);
            copyAllBtn.hidden = available === 0;
            copyAllBtn.disabled = busy || !status?.obsConnected;
            copyAllBtn.title = scope === 'all'
                ? 'Batch copy states from this scene to other OBS scenes'
                : 'Copy one or more saved states for this source to other OBS scenes';
        }
        $('ol-state-source-label').textContent = scope === 'all' ? `${sceneName || 'Selected scene'} sources` : item?.sourceName || 'Select a source in Layers';
        $('ol-state-selected').hidden = scope !== 'selected';
        $('ol-state-all').hidden = scope !== 'all';
        $('ol-state-list').innerHTML = scope === 'selected' ? local.filter(matches).map(state => row(state, false)).join('') || `<p class="ol-state-help">${item ? local.length ? 'No matching states.' : 'Choose New state to capture this source.' : 'Select a source in Layers to get started.'}</p>` : '';
        $('ol-state-library-list').innerHTML = scope === 'all' ? sceneStates.filter(matches).map(state => row(state, true)).join('') || '<p class="ol-state-help">No saved states in this scene match.</p>' : '';
        const names = local.filter(state => observed(state).active).map(state => state.name);
        $('ol-state-summary').textContent = !item ? 'Select a source' : names.length ? names.join(', ') : `${local.length} saved`;
        $('ol-state-search-wrap').hidden = sceneStates.length < 7 && !query;
        $('ol-state-context-search-wrap').hidden = local.length < 7 && !query;
        $('ol-state-library-count').textContent = String(sceneStates.length);
        for (const button of scopeButtons) {
            const selected = scope === button.dataset.stateScope;
            button.classList.toggle('active', selected);
            button.setAttribute('aria-pressed', String(selected));
        }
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
        mutationError = '';
        setBusy(true);
        try {
            const result = await hooks.api(url, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
            if (result.state?.sourceStates) setStates(result.state.sourceStates, false);
            else { const data = await hooks.api('/api/obs-layout'); setStates(data.sourceStates || [], false); }
            await refreshStatus(true, result.sourceState?.transitionType === 'fade');
            return result;
        } catch (error) { mutationError = error.message; hooks.notice(`Source state: ${error.message}`); return null; }
        finally { setBusy(false); }
    }
    async function perform(action, state, draft = false) {
        if (['preview', 'edit', 'rename'].includes(action)) {
            if (editor.id !== state.id || !editor.active) {
                if (stateIdentity(state) !== contextKey) {
                    if (editor.active && !await editor.close()) return;
                    if (!await hooks.selectTarget(state)) return;
                }
                if (!await editor.open(state, action === 'preview' ? { tab: 'animation' } : action === 'rename' ? { tab: 'pose' } : {})) return;
            }
            if (action === 'preview') editor.play();
            if (action === 'rename') { $('ol-state-tab-pose').click(); $('ol-state-details').open = true; $('ol-state-name').focus(); $('ol-state-name').select(); }
        }
        if (action === 'duplicate') startCreate(state);
        if (action === 'copy-to-scene') {
            const siblings = states.filter(candidate => stateIdentity(candidate) === stateIdentity(state));
            void openCopyDialog(siblings.length ? siblings : [state], new Set([state.id]));
            return;
        }
        const affectedRules = states.reduce((count, candidate) => count + candidate.transitions.filter(rule =>
            candidate.id === state.id || rule.fromStateId === state.id).length, 0);
        if (action === 'delete') {
            hooks.confirm({
                title: `Delete "${state.name}"?`,
                desc: `Companion triggers using its ID will stop working.${affectedRules ? ` ${affectedRules} specific transition override${affectedRules === 1 ? '' : 's'} referencing this state will also be removed permanently.` : ''}`,
                okLabel: 'Delete State',
                danger: true,
                onConfirm: async () => {
                    if (editor.id === state.id && !await editor.close()) return;
                    await mutate(`${PREFIX}/${encodeURIComponent(state.id)}`, 'DELETE');
                }
            });
        }
        if (action === 'rebind') {
            const { sceneName, item } = hooks.getContext();
            if (!item) { hooks.notice('Select an existing source in Layers, then rebind this saved state.'); return; }
            if (editor.active && !await editor.close()) return;
            const warning = affectedRules ? ` ${affectedRules} specific transition override${affectedRules === 1 ? '' : 's'} connected to this state will be removed if they are incompatible with the new target.` : '';
            hooks.confirm({
                title: `Rebind "${state.name}"?`,
                desc: `Rebind to ${sceneName} / ${item.sourceName} (#${item.sceneItemId})? Its captured transform is preserved.${warning}`,
                okLabel: 'Rebind State',
                onConfirm: async () => {
                    await mutate(`${PREFIX}/${encodeURIComponent(state.id)}`, 'PATCH', { sceneName, containerName: item.containerName || sceneName, sceneItemId: item.sceneItemId, sourceName: item.sourceName });
                }
            });
        }
        if (action === 'apply') {
            hooks.confirm({
                title: `Apply "${state.name || 'Unsaved source state'}" to live OBS?`,
                desc: `Only ${state.sourceName} (#${state.sceneItemId}) in "${state.sceneName}" changes. Apply starts from actual live OBS, not the preview's From state.`,
                lines: [`${state.transitionType || 'move'} · ${state.durationMs ?? 450}ms`, draft ? 'Applies this target draft without saving it. Other scene items and staged scene edits are unchanged.' : 'Other scene items and your staged draft are unchanged.'],
                okLabel: 'Confirm & Apply to OBS',
                onConfirm: async () => {
                    if (busy) return;
                    const revision = ++applySequence, key = stateIdentity(state);
                    applying.set(key, { revision, id: state.id });
                    render();
                    try {
                        await editor.flushPose();
                        if (applying.get(key)?.revision !== revision) return;
                        const result = await hooks.api(`${PREFIX}/apply`, { method: 'POST', body: JSON.stringify(draft ? { draft: state } : { id: state.id }) });
                        if (!result.cancelled && !result.applied) throw new Error('OBS did not acknowledge this source state');
                        const current = applying.get(key)?.revision === revision;
                        if (current && !result.cancelled) hooks.acknowledgePose({
                            ...state,
                            transform: Object.fromEntries(Object.entries(state.transform).filter(([key]) =>
                                state.applyMask?.[['cropLeft', 'cropRight', 'cropTop', 'cropBottom'].includes(key) ? 'crop' : 'transform'] !== false)),
                            visible: state.applyMask?.visible !== false ? state.visible : undefined,
                            ...(state.applyMask?.browserSize && state.browserSize ? { browserSize: state.browserSize } : {})
                        });
                        if (revision === applySequence && !result.cancelled) editor.stopPreview(state);
                        const entrance = result.animation?.mode === 'transition'
                            ? `Transition from "${states.find(candidate => candidate.id === result.animation.fromStateId)?.name || 'matched state'}".`
                            : 'Default entrance.';
                        if (revision === applySequence) hooks.notice(result.cancelled ? 'Source state was superseded by another request.' : `Applied "${state.name || 'Unsaved source state'}". ${entrance}${draft ? ' Definition unchanged.' : ''}`);
                        await refreshStatus(true);
                    } catch (error) { if (revision === applySequence) hooks.notice(`Source state: ${error.message}`); }
                    finally {
                        if (applying.get(key)?.revision === revision) applying.delete(key);
                        editor.refreshControls(); render();
                    }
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
    async function startCreate(template = null) {
        if (busy || applying.size || (editor.active && !await editor.close())) return;
        const { item, sceneName } = hooks.getContext();
        if (!template && !item) return;
        createContext = identity(sceneName, item);
        const isBrowser = item?.inputKind === 'browser_source';
        const capturedBrowserSize = isBrowser ? {
            width: Math.max(16, Math.min(8192, Math.round(Number(item.transform?.sourceWidth) || item.rect?.width || 1920))),
            height: Math.max(16, Math.min(8192, Math.round(Number(item.transform?.sourceHeight) || item.rect?.height || 1080)))
        } : null;
        const reflowOn = isBrowser && Boolean(hooks.isBrowserReflowEnabled?.(item.sourceName));
        createDraft = template ? { ...template, id: undefined, name: `${template.name} (Copy)` } : {
            sceneName, containerName: item.containerName || sceneName, sceneItemId: item.sceneItemId, sourceName: item.sourceName,
            transform: hooks.captureTransform(item), visible: item.visible,
            aspect: hooks.getSourceAspect?.(item.sourceName) || { ratio: 'native', zoom: 1, panX: 0, panY: 0 },
            border: { profileId: '', standby: null, mode: '' },
            browserSize: capturedBrowserSize,
            applyMask: { transform: true, crop: true, visible: true, aspect: false, border: false, browserSize: reflowOn },
            transitionType: 'move', durationMs: 450, easing: 'ease-in-out', pathType: 'direct', pathCurve: 0.28, waypoints: []
        };
        $('ol-state-create-name').value = createDraft.name || '';
        $('ol-state-create-error').textContent = '';
        $('ol-state-create-form').hidden = false;
        $('ol-state-create-name').focus();
    }
    function cancelCreate() {
        createDraft = null;
        $('ol-state-create-form').hidden = true;
        $('ol-state-capture').focus();
    }
    listen($('ol-state-capture'), 'click', () => startCreate());
    listen($('ol-state-copy-all'), 'click', () => {
        const { item, sceneName } = hooks.getContext();
        const pool = scope === 'all'
            ? states.filter(state => state.sceneName === sceneName)
            : (item ? states.filter(state => state.sceneName === sceneName && stateIdentity(state) === identity(sceneName, item)) : []);
        if (pool.length) void openCopyDialog(pool, new Set(pool.map(s => s.id)));
    });
    let copyPool = [];
    let copyOriginScene = '';
    let copySceneScanSeq = 0;
    function closeCopyDialog() {
        copyPool = [];
        copyOriginScene = '';
        copySceneScanSeq++;
        const modal = $('ol-state-copy-modal');
        if (modal) modal.hidden = true;
    }
    function selectedCopyStates() {
        const list = $('ol-state-copy-states');
        if (!list) return [];
        const ids = new Set([...list.querySelectorAll('input[type="checkbox"]:checked')].map(el => el.value));
        return copyPool.filter(s => ids.has(s.id));
    }
    function updateCopyConfirmState() {
        const statesList = $('ol-state-copy-states');
        const scenesList = $('ol-state-copy-scenes');
        const btn = $('ol-state-copy-confirm');
        if (!statesList || !scenesList || !btn) return;
        const checkedStates = statesList.querySelectorAll('input[type="checkbox"]:checked').length;
        const checkedScenes = scenesList.querySelectorAll('input[type="checkbox"]:checked').length;
        const label = $('ol-state-copy-states-label');
        if (label) label.textContent = `States to copy (${checkedStates}/${copyPool.length})`;
        btn.disabled = busy || checkedStates === 0 || checkedScenes === 0;
        if (checkedStates && checkedScenes) {
            btn.textContent = `Copy ${checkedStates} State${checkedStates === 1 ? '' : 's'} to ${checkedScenes} Scene${checkedScenes === 1 ? '' : 's'}`;
        } else {
            btn.textContent = 'Copy States';
        }
    }
    async function refreshCopyScenes() {
        const modal = $('ol-state-copy-modal');
        const scenesList = $('ol-state-copy-scenes');
        if (!modal || modal.hidden || !scenesList) return;
        const chosen = selectedCopyStates();
        const sourceNames = [...new Set(chosen.map(s => s.sourceName).filter(Boolean))];
        const prevChecked = new Set([...scenesList.querySelectorAll('input[type="checkbox"]:checked')].map(el => el.value));
        const seq = ++copySceneScanSeq;
        if (!sourceNames.length) {
            scenesList.innerHTML = '<p class="ol-state-help" style="margin:4px;">Select at least one state above to find matching OBS scenes.</p>';
            updateCopyConfirmState();
            return;
        }
        scenesList.innerHTML = '<p class="ol-state-help" style="margin:4px;">Scanning OBS scenes…</p>';
        updateCopyConfirmState();
        try {
            const params = new URLSearchParams({ sourceNames: sourceNames.join(','), excludeScene: copyOriginScene });
            const res = await hooks.api(`${PREFIX}/scenes-for-source?${params.toString()}`);
            if (modal.hidden || seq !== copySceneScanSeq) return;
            const scenes = Array.isArray(res.scenes) ? res.scenes : [];
            if (!scenes.length) {
                const desc = sourceNames.length === 1 ? `"${esc(sourceNames[0])}"` : 'any of the selected sources';
                scenesList.innerHTML = `<p class="ol-state-help" style="margin:4px;">No other OBS scenes contain ${desc}. Add the source to another scene in OBS first, then try again.</p>`;
                updateCopyConfirmState();
                return;
            }
            const multiSource = sourceNames.length > 1;
            scenesList.innerHTML = scenes.map(entry => {
                const matched = Array.isArray(entry.matchedSources) ? entry.matchedSources : sourceNames;
                const existingCount = states.filter(s => s.sceneName === entry.sceneName && matched.includes(s.sourceName)).length;
                const nestedNote = !multiSource && entry.containerName && entry.containerName !== entry.sceneName ? `Group: ${entry.containerName} · ` : '';
                const matchNote = multiSource ? `${matched.length}/${sourceNames.length} sources · ` : '';
                const existingNote = existingCount ? `${existingCount} existing` : 'No states yet';
                const checkedAttr = prevChecked.has(entry.sceneName) ? ' checked' : '';
                return `<label class="ol-copy-scene-item">
                    <span class="ol-copy-scene-item-main"><input type="checkbox" value="${esc(entry.sceneName)}"${checkedAttr}><span>${esc(entry.sceneName)}</span></span>
                    <span class="ol-copy-scene-item-meta">${esc(matchNote)}${esc(nestedNote)}${esc(existingNote)}</span>
                </label>`;
            }).join('');
            updateCopyConfirmState();
        } catch (error) {
            if (!modal.hidden && seq === copySceneScanSeq) {
                scenesList.innerHTML = '';
                $('ol-state-copy-error').textContent = error.message || 'Could not query OBS scenes.';
                updateCopyConfirmState();
            }
        }
    }
    async function openCopyDialog(poolStates, precheckedIds = null) {
        const modal = $('ol-state-copy-modal');
        if (!modal || !poolStates.length) return;
        copyPool = poolStates.slice();
        copyOriginScene = poolStates[0].sceneName || '';
        const uniqueSources = [...new Set(poolStates.map(s => s.sourceName).filter(Boolean))];
        const checkedSet = precheckedIds || new Set(poolStates.map(s => s.id));
        $('ol-state-copy-title').textContent = uniqueSources.length === 1
            ? `Copy States for "${uniqueSources[0]}"`
            : `Batch Copy States from "${copyOriginScene}"`;
        $('ol-state-copy-desc').textContent = 'Select which states to copy and which destination OBS scenes should receive them. Transforms, animations, and specific transition rules are remapped automatically.';
        $('ol-state-copy-overwrite').checked = false;
        $('ol-state-copy-error').textContent = '';
        const showSource = uniqueSources.length > 1;
        $('ol-state-copy-states').innerHTML = copyPool.map(state => {
            const isChecked = checkedSet.has(state.id) ? ' checked' : '';
            const meta = showSource ? state.sourceName : `${state.transitionType || 'move'} · ${state.durationMs ?? 450}ms`;
            return `<label class="ol-copy-scene-item">
                <span class="ol-copy-scene-item-main"><input type="checkbox" value="${esc(state.id)}"${isChecked}><span>${esc(state.name)}</span></span>
                <span class="ol-copy-scene-item-meta">${esc(meta)}</span>
            </label>`;
        }).join('');
        modal.hidden = false;
        await refreshCopyScenes();
    }
    listen($('ol-state-copy-states'), 'change', () => { void refreshCopyScenes(); });
    listen($('ol-state-copy-scenes'), 'change', updateCopyConfirmState);
    listen($('ol-state-copy-states-all'), 'click', () => {
        for (const el of $('ol-state-copy-states').querySelectorAll('input[type="checkbox"]')) el.checked = true;
        void refreshCopyScenes();
    });
    listen($('ol-state-copy-states-none'), 'click', () => {
        for (const el of $('ol-state-copy-states').querySelectorAll('input[type="checkbox"]')) el.checked = false;
        void refreshCopyScenes();
    });
    listen($('ol-state-copy-scenes-all'), 'click', () => {
        for (const el of $('ol-state-copy-scenes').querySelectorAll('input[type="checkbox"]')) el.checked = true;
        updateCopyConfirmState();
    });
    listen($('ol-state-copy-scenes-none'), 'click', () => {
        for (const el of $('ol-state-copy-scenes').querySelectorAll('input[type="checkbox"]')) el.checked = false;
        updateCopyConfirmState();
    });
    listen($('ol-state-copy-cancel'), 'click', closeCopyDialog);
    listen($('ol-state-copy-modal'), 'click', event => { if (event.target === $('ol-state-copy-modal')) closeCopyDialog(); });
    listen($('ol-state-copy-modal'), 'keydown', event => { if (event.key === 'Escape') { event.preventDefault(); closeCopyDialog(); } });
    listen($('ol-state-copy-confirm'), 'click', async () => {
        const chosen = selectedCopyStates();
        if (!chosen.length || busy) return;
        const selectedScenes = [...$('ol-state-copy-scenes').querySelectorAll('input[type="checkbox"]:checked')].map(el => el.value);
        if (!selectedScenes.length) return;
        $('ol-state-copy-error').textContent = '';
        const overwrite = Boolean($('ol-state-copy-overwrite').checked);
        const ids = chosen.map(s => s.id);
        const result = await mutate(`${PREFIX}/copy`, 'POST', { ids, targetScenes: selectedScenes, overwrite });
        if (!result?.ok) {
            $('ol-state-copy-error').textContent = mutationError || 'Could not copy source states.';
            return;
        }
        const copiedCount = Array.isArray(result.copied) ? result.copied.length : 0;
        const skippedCount = Array.isArray(result.skipped) ? result.skipped.length : 0;
        closeCopyDialog();
        const parts = [`Copied ${copiedCount} source state${copiedCount === 1 ? '' : 's'} to ${selectedScenes.length} scene${selectedScenes.length === 1 ? '' : 's'}.`];
        if (skippedCount) parts.push(`${skippedCount} skipped (missing source in scene or matching name already exists).`);
        hooks.notice(parts.join(' '));
    });
    listen($('ol-state-create-cancel'), 'click', cancelCreate);
    listen($('ol-state-create-form'), 'keydown', event => { if (event.key === 'Escape') { event.preventDefault(); cancelCreate(); } });
    listen($('ol-state-create-form'), 'submit', async event => {
        event.preventDefault();
        if (!createDraft || busy) return;
        const name = $('ol-state-create-name').value.trim();
        if (!name) { $('ol-state-create-error').textContent = 'Enter a state name.'; return; }
        const { item, sceneName } = hooks.getContext();
        if (identity(sceneName, item) !== createContext) { $('ol-state-create-error').textContent = 'Source selection changed. Cancel and choose New state for the intended source.'; return; }
        const result = await mutate(PREFIX, 'POST', { ...createDraft, name });
        if (!result?.sourceState) { $('ol-state-create-error').textContent = mutationError || 'Could not create the state. Your name is preserved.'; return; }
        cancelCreate();
        query = '';
        $('ol-state-search').value = ''; $('ol-state-context-search').value = '';
        try { localStorage.setItem(SEARCH_KEY, ''); } catch { /* Optional storage. */ }
        await editor.open(result.sourceState, { tab: 'pose' });
        hooks.notice(`Created "${name}" from the stage pose. Edit on the right, then Save changes.`);
    });
    for (const button of scopeButtons) listen(button, 'click', () => {
        scope = button.dataset.stateScope;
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
        dismissPreview() { if (!editor.previewing) return false; editor.stopPreview(); return true; },
        get editing() { return editor.active; },
        showSelected() { scope = 'selected'; try { localStorage.setItem('sp_obs_layout_state_scope', scope); } catch { /* Optional storage. */ } render(); },
        setActive(value) { active = value; if (!active) { clearTimeout(pollTimer); request?.abort(); editor.suspend(); } else if (states.length) void refreshStatus(); },
        updateContext() {
            const { sceneName, item } = hooks.getContext();
            const next = identity(sceneName, item);
            if (next !== contextKey) { editor.stopPreview(); contextKey = next; editor.updateContext(); }
            render();
        }
    };
}
