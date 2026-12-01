const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

const CONFLICT_LABELS = { swap: 'Swap', exclusive: 'Exclusive', allow: 'Allow duplicate' };
const TR_KINDS = [
    ['none', 'None (Instant)'],
    ['fade_transition', 'Fade'],
    ['slide_transition', 'Slide'],
    ['swipe_transition', 'Swipe'],
    ['fade_to_color_transition', 'Fade to Color'],
    ['wipe_transition', 'Luma Wipe'],
    ['cut_transition', 'Cut']
];
const TR_LABEL = Object.fromEntries(TR_KINDS);
const HAS_DIR = kind => kind === 'slide_transition' || kind === 'swipe_transition';

export function createSourceSlotsManager(hooks) {
    let catalog = { scenes: [], inputs: [], audioInputs: [] };
    let borderState = null;
    let busy = false;
    let editingPoolId = null;
    let editingSlotId = null;
    let poolDraftSources = [];
    let slotDraftSources = [];

    const state = () => hooks.getState();
    const pools = () => state().sourcePools || [];
    const slots = () => state().sourceSlots || [];
    const listen = (el, ev, fn) => el?.addEventListener(ev, fn);

    function isHelperScene(name) {
        if (!name) return false;
        if (name === '--- StreamPulse ---' || name.startsWith('Slot: ') || name.startsWith('Frame: ')) return true;
        return slots().some(s => s.slotScene === name);
    }

    function hostSceneChoices() {
        const all = catalog.scenes || [];
        const regular = all.filter(sc => !isHelperScene(sc));
        return regular.length ? regular : all;
    }

    function allObsSourceChoices() {
        const names = [
            ...(catalog.inputs || []).map(i => i.inputName),
            ...(catalog.scenes || []).filter(sc => !isHelperScene(sc))
        ];
        return [...new Set(names)].filter(Boolean);
    }

    function audioInputChoices() {
        const audioFirst = (catalog.inputs || []).filter(i => i.isAudio).map(i => i.inputName);
        const other = (catalog.inputs || []).filter(i => !i.isAudio).map(i => i.inputName);
        return [...new Set([...audioFirst, ...other])];
    }

    async function refreshCatalog() {
        try {
            const [cat, bordersRes] = await Promise.all([
                hooks.api('/api/obs-layout/source-slots/obs-catalog'),
                fetch('/api/obs-borders', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null)
            ]);
            catalog = cat || { scenes: [], inputs: [], audioInputs: [] };
            if (bordersRes) borderState = bordersRes;
        } catch {
            // Keep previous catalog when OBS is disconnected
        }
        render();
    }

    function renderSourceDraftRows(containerId, list, { withAudio = true } = {}) {
        const el = $(containerId);
        if (!el) return;
        if (!list.length) {
            el.innerHTML = '<div class="ol-state-help">No inputs added yet. Pick an OBS input above.</div>';
            return;
        }
        const audioOpts = audioInputChoices();
        el.innerHTML = list.map((src, idx) => `
            <div class="ol-mgr-source-row" data-draft-idx="${idx}">
                <div class="ol-mgr-source-top">
                    <span class="ol-slot-source-name" title="${esc(src.sourceName)}">${esc(src.sourceName)}</span>
                    <div class="ol-toolbar-group">
                        <select class="input" data-draft-fit aria-label="Fit mode for ${esc(src.sourceName)}" style="width:92px;padding:3px 5px;font-size:11px;">
                            <option value="fill"${src.fit === 'fill' ? ' selected' : ''}>Fill / Crop</option>
                            <option value="fit"${src.fit === 'fit' ? ' selected' : ''}>Fit</option>
                            <option value="stretch"${src.fit === 'stretch' ? ' selected' : ''}>Stretch</option>
                        </select>
                        <button type="button" class="btn btn-secondary btn-sm" data-draft-remove="${idx}" aria-label="Remove ${esc(src.sourceName)}">&times;</button>
                    </div>
                </div>
                ${withAudio ? `
                <div class="ol-mgr-audio-row">
                    <select class="input" data-draft-audio aria-label="Linked audio for ${esc(src.sourceName)}" style="font-size:11px;padding:3px 5px;">
                        <option value="">No linked audio (keep mic independent)</option>
                        ${audioOpts.map(name => `<option value="${esc(name)}"${(src.audioSources || [])[0] === name ? ' selected' : ''}>Audio: ${esc(name)}</option>`).join('')}
                        ${(src.audioSources || [])[0] && !audioOpts.includes(src.audioSources[0]) ? `<option value="${esc(src.audioSources[0])}" selected>Audio: ${esc(src.audioSources[0])}</option>` : ''}
                    </select>
                    <select class="input" data-draft-audio-mode aria-label="Audio behavior for ${esc(src.sourceName)}" style="font-size:11px;padding:3px 5px;"${(src.audioSources || []).length ? '' : ' hidden'}>
                        <option value="follow"${src.audioMode !== 'always-on' ? ' selected' : ''}>Follow slot</option>
                        <option value="always-on"${src.audioMode === 'always-on' ? ' selected' : ''}>Always on</option>
                    </select>
                </div>` : ''}
            </div>
        `).join('');
    }

    function renderPoolEditor() {
        const select = $('ol-mgr-pool-add-select');
        if (select) {
            const choices = allObsSourceChoices();
            select.innerHTML = choices.length
                ? choices.map(name => `<option value="${esc(name)}">${esc(name)}</option>`).join('')
                : '<option value="">Connect OBS to list inputs</option>';
        }
        renderSourceDraftRows('ol-mgr-pool-sources', poolDraftSources, { withAudio: true });
    }

    function renderSlotWizard() {
        const poolSelect = $('ol-mgr-slot-pool');
        if (poolSelect) {
            const prev = poolSelect.value;
            poolSelect.innerHTML = '<option value="">Custom inputs (no pool)</option>'
                + pools().map(p => `<option value="${esc(p.id)}">${esc(p.name)} (${p.sources.length} inputs · ${CONFLICT_LABELS[p.conflictMode] || p.conflictMode})</option>`).join('');
            if (prev && pools().some(p => p.id === prev)) poolSelect.value = prev;
        }
        const usingPool = Boolean(poolSelect?.value);
        if ($('ol-mgr-slot-custom-inputs')) $('ol-mgr-slot-custom-inputs').hidden = usingPool;
        if ($('ol-mgr-slot-conflict-wrap')) $('ol-mgr-slot-conflict-wrap').hidden = usingPool;

        const addSel = $('ol-mgr-slot-add-select');
        if (addSel) {
            const choices = allObsSourceChoices();
            addSel.innerHTML = choices.length
                ? choices.map(name => `<option value="${esc(name)}">${esc(name)}</option>`).join('')
                : '<option value="">Connect OBS to list inputs</option>';
        }
        renderSourceDraftRows('ol-mgr-slot-draft-sources', slotDraftSources, { withAudio: true });

        const placeSel = $('ol-mgr-slot-place-scene');
        const placeField = placeSel?.closest('.ol-grid2');
        if (placeField) placeField.hidden = Boolean(editingSlotId);
        if (placeSel) {
            const prev = placeSel.value;
            const currentScene = hooks.getContext().sceneName || '';
            const scenes = hostSceneChoices();
            placeSel.innerHTML = '<option value="">Do not place yet</option>'
                + scenes.map(sc => `<option value="${esc(sc)}">${esc(sc)}${sc === currentScene ? ' (current)' : ''}</option>`).join('');
            if (prev && scenes.includes(prev)) placeSel.value = prev;
        }
        const placing = !editingSlotId && Boolean(placeSel?.value);
        if ($('ol-mgr-slot-place-mode-wrap')) $('ol-mgr-slot-place-mode-wrap').hidden = !placing;
        const bordered = placing && $('ol-mgr-slot-place-mode')?.value === 'bordered';
        if ($('ol-mgr-slot-border-wrap')) $('ol-mgr-slot-border-wrap').hidden = !bordered;
        const borderSel = $('ol-mgr-slot-border-profile');
        if (borderSel && borderState) {
            const prev = borderSel.value;
            borderSel.innerHTML = '<option value="none">No Border</option>'
                + (borderState.profiles || []).map(p => `<option value="${esc(p.id)}">${esc(p.name || p.id)}</option>`).join('');
            if (prev) borderSel.value = prev;
        }
    }

    function renderPoolsList() {
        const list = $('ol-mgr-pool-list');
        if (!list) return;
        const allPools = pools();
        if ($('ol-mgr-pool-count')) $('ol-mgr-pool-count').textContent = String(allPools.length);
        if (!allPools.length) {
            list.innerHTML = '<div class="ol-state-help">No source pools yet. Create a pool (for example "Cameras" or "Consoles") to share inputs, audio routing, and Swap/Exclusive rules across multiple slots.</div>';
            return;
        }
        list.innerHTML = allPools.map(pool => {
            const linkedSlots = slots().filter(s => s.poolId === pool.id);
            const audioCount = pool.sources.filter(s => (s.audioSources || []).length && s.audioMode === 'follow').length;
            return `<div class="ol-mgr-card" data-pool-id="${esc(pool.id)}">
                <div class="ol-mgr-card-head">
                    <div class="ol-mgr-card-title">
                        <strong>${esc(pool.name)}</strong>
                        <span>${pool.sources.length} input${pool.sources.length === 1 ? '' : 's'} · ${linkedSlots.length} slot${linkedSlots.length === 1 ? '' : 's'}</span>
                    </div>
                    <div class="ol-toolbar-group">
                        <span class="ol-pill">${esc(CONFLICT_LABELS[pool.conflictMode] || pool.conflictMode)}</span>
                        ${audioCount ? `<span class="ol-pill beta">Audio-Follow (${audioCount})</span>` : ''}
                    </div>
                </div>
                <div class="ol-slot-meta-row">
                    ${pool.sources.map(src => `<span class="ol-mini-tag">${esc(src.sourceName)}${(src.audioSources || []).length ? ` + ${esc(src.audioSources[0])}` : ''}</span>`).join('')}
                </div>
                <div class="ol-toolbar-group">
                    <button type="button" class="btn btn-secondary btn-sm" data-pool-edit="${esc(pool.id)}">Edit Pool</button>
                    <button type="button" class="btn btn-secondary btn-sm" data-pool-delete="${esc(pool.id)}">Delete</button>
                </div>
            </div>`;
        }).join('');
    }

    function renderSlotsList() {
        const list = $('ol-mgr-slot-list');
        if (!list) return;
        const allSlots = slots();
        const allPools = pools();
        if ($('ol-mgr-slot-count')) $('ol-mgr-slot-count').textContent = String(allSlots.length);
        if ($('ol-slots-tab-count')) $('ol-slots-tab-count').textContent = String(allSlots.length);
        if (!allSlots.length) {
            list.innerHTML = '<div class="ol-state-help">No global slots yet. Click "Create Slot in OBS" to let StreamPulse create the nested OBS scene and add your inputs automatically.</div>';
            return;
        }
        const scenes = hostSceneChoices();
        const currentScene = hooks.getContext().sceneName || '';
        const borderProfiles = borderState?.profiles || [];

        list.innerHTML = allSlots.map(slot => {
            const pool = slot.poolId ? allPools.find(p => p.id === slot.poolId) : null;
            const mode = pool?.conflictMode || slot.conflictMode || 'swap';
            const activeSrc = slot.sources.find(s => s.sourceName === slot.selectedSource);
            const activeAudio = activeSrc && activeSrc.audioMode === 'follow' && activeSrc.audioSources?.length
                ? activeSrc.audioSources.join(', ')
                : '';
            const tr = slot.transition || {};
            const showKind = tr.showKind || 'none';
            const hideKind = tr.hideKind || 'none';
            const trSummary = (showKind === 'none' && hideKind === 'none')
                ? 'Switch transition: Instant'
                : `Switch transition: ${TR_LABEL[showKind] || showKind} (${tr.showDurationMs ?? 300}ms) / ${TR_LABEL[hideKind] || hideKind} (${tr.hideDurationMs ?? 300}ms)`;
            const kindOpts = cur => TR_KINDS.map(([val, label]) => `<option value="${val}"${cur === val ? ' selected' : ''}>${label}</option>`).join('');
            return `<div class="ol-mgr-card" data-mgr-slot-id="${esc(slot.id)}">
                <div class="ol-mgr-card-head">
                    <div class="ol-mgr-card-title">
                        <strong>${esc(slot.name)}</strong>
                        <span>OBS nested scene: ${esc(slot.slotScene)} · ${slot.width}&times;${slot.height}</span>
                    </div>
                    <div class="ol-toolbar-group">
                        ${pool ? `<span class="ol-pill beta">${esc(pool.name)}</span>` : ''}
                        <span class="ol-pill">${esc(CONFLICT_LABELS[mode] || mode)}</span>
                    </div>
                </div>
                <label class="ol-field">Active source
                    <select class="input" data-mgr-slot-select="${esc(slot.id)}"${busy ? ' disabled' : ''}>
                        <option value=""${slot.selectedSource === '' ? ' selected' : ''}>(None / Hidden)</option>
                        ${slot.sources.map(src => `<option value="${esc(src.sourceName)}"${slot.selectedSource === src.sourceName ? ' selected' : ''}>${esc(src.sourceName)}</option>`).join('')}
                    </select>
                </label>
                ${activeAudio ? `<div class="ol-state-help" style="margin:0;">Linked audio live: <strong>${esc(activeAudio)}</strong></div>` : ''}
                <details class="ol-mgr-tr-details">
                    <summary>${esc(trSummary)}</summary>
                    <div class="ol-mgr-tr-body">
                        <div class="ol-grid2">
                            <label class="ol-field">Show incoming<select class="input" data-mgr-tr-show-kind>${kindOpts(showKind)}</select></label>
                            <label class="ol-field">Show (ms)<input class="input" type="number" min="0" max="3000" step="50" data-mgr-tr-show-dur value="${Number(tr.showDurationMs ?? 300)}"></label>
                        </div>
                        <label class="ol-field" data-mgr-tr-show-dir-wrap${HAS_DIR(showKind) ? '' : ' hidden'}>Show direction
                            <select class="input" data-mgr-tr-show-dir>
                                <option value="right"${(tr.showDir || 'right') === 'right' ? ' selected' : ''}>From Left (Move Right)</option>
                                <option value="left"${tr.showDir === 'left' ? ' selected' : ''}>From Right (Move Left)</option>
                                <option value="down"${tr.showDir === 'down' ? ' selected' : ''}>From Top (Move Down)</option>
                                <option value="up"${tr.showDir === 'up' ? ' selected' : ''}>From Bottom (Move Up)</option>
                            </select>
                        </label>
                        <div class="ol-grid2">
                            <label class="ol-field">Hide outgoing<select class="input" data-mgr-tr-hide-kind>${kindOpts(hideKind)}</select></label>
                            <label class="ol-field">Hide (ms)<input class="input" type="number" min="0" max="3000" step="50" data-mgr-tr-hide-dur value="${Number(tr.hideDurationMs ?? 300)}"></label>
                        </div>
                        <label class="ol-field" data-mgr-tr-hide-dir-wrap${HAS_DIR(hideKind) ? '' : ' hidden'}>Hide direction
                            <select class="input" data-mgr-tr-hide-dir>
                                <option value="left"${(tr.hideDir || 'left') === 'left' ? ' selected' : ''}>To Left</option>
                                <option value="right"${tr.hideDir === 'right' ? ' selected' : ''}>To Right</option>
                                <option value="up"${tr.hideDir === 'up' ? ' selected' : ''}>To Top</option>
                                <option value="down"${tr.hideDir === 'down' ? ' selected' : ''}>To Bottom</option>
                            </select>
                        </label>
                        <button type="button" class="btn btn-secondary btn-sm" data-mgr-tr-apply="${esc(slot.id)}"${busy ? ' disabled' : ''}>Apply Show/Hide to Slot</button>
                    </div>
                </details>
                <div class="ol-mgr-place-row">
                    <select class="input" data-mgr-place-scene aria-label="Target scene for ${esc(slot.name)}">
                        ${scenes.filter(sc => sc !== slot.slotScene).map(sc => `<option value="${esc(sc)}"${sc === currentScene ? ' selected' : ''}>${esc(sc)}</option>`).join('') || '<option value="">No host scenes</option>'}
                    </select>
                    <select class="input" data-mgr-place-mode aria-label="Placement mode for ${esc(slot.name)}">
                        <option value="bare">Bare (Fullscreen / Borderless)</option>
                        ${borderProfiles.length
                            ? borderProfiles.map(p => `<option value="bordered:${esc(p.id)}">Border Frame: ${esc(p.name || p.id)}</option>`).join('')
                            : '<option value="bordered:none">Border Frame (assign later)</option>'}
                    </select>
                    <button type="button" class="btn btn-secondary btn-sm" data-mgr-place-btn="${esc(slot.id)}"${busy ? ' disabled' : ''}>Place in Scene</button>
                </div>
                <div class="ol-toolbar-group">
                    <button type="button" class="btn btn-secondary btn-sm" data-mgr-edit-btn="${esc(slot.id)}"${busy ? ' disabled' : ''}>Edit Slot</button>
                    <button type="button" class="btn btn-secondary btn-sm" data-mgr-sync-btn="${esc(slot.id)}"${busy ? ' disabled' : ''}>Sync OBS Inputs</button>
                    <button type="button" class="btn btn-secondary btn-sm" data-mgr-delete-btn="${esc(slot.id)}"${busy ? ' disabled' : ''}>Remove</button>
                </div>
            </div>`;
        }).join('');
    }

    function render() {
        renderPoolEditor();
        renderSlotWizard();
        renderPoolsList();
        renderSlotsList();
    }

    // --- POOL EDITOR EVENTS ---
    listen($('ol-mgr-refresh-catalog'), 'click', () => void refreshCatalog());
    listen($('ol-mgr-new-pool'), 'click', () => {
        editingPoolId = null;
        poolDraftSources = [];
        if ($('ol-mgr-pool-form-title')) $('ol-mgr-pool-form-title').textContent = 'Create Source Pool';
        if ($('ol-mgr-pool-name')) $('ol-mgr-pool-name').value = '';
        if ($('ol-mgr-pool-conflict')) $('ol-mgr-pool-conflict').value = 'swap';
        if ($('ol-mgr-pool-editor')) $('ol-mgr-pool-editor').hidden = false;
        renderPoolEditor();
    });
    listen($('ol-mgr-pool-cancel'), 'click', () => {
        if ($('ol-mgr-pool-editor')) $('ol-mgr-pool-editor').hidden = true;
    });
    listen($('ol-mgr-pool-add-btn'), 'click', () => {
        const name = $('ol-mgr-pool-add-select')?.value;
        if (!name || poolDraftSources.some(s => s.sourceName === name)) return;
        poolDraftSources.push({ sourceName: name, fit: 'fill', zoom: 1, panX: 0, panY: 0, audioSources: [], audioMode: 'follow' });
        renderPoolEditor();
    });
    listen($('ol-mgr-pool-sources'), 'click', e => {
        const rm = e.target.closest('[data-draft-remove]');
        if (!rm) return;
        poolDraftSources.splice(Number(rm.dataset.draftRemove), 1);
        renderPoolEditor();
    });
    listen($('ol-mgr-pool-sources'), 'change', e => {
        const row = e.target.closest('[data-draft-idx]');
        if (!row) return;
        const src = poolDraftSources[Number(row.dataset.draftIdx)];
        if (!src) return;
        if (e.target.dataset.draftFit !== undefined) src.fit = e.target.value;
        if (e.target.dataset.draftAudio !== undefined) {
            src.audioSources = e.target.value ? [e.target.value] : [];
            const modeSel = row.querySelector('[data-draft-audio-mode]');
            if (modeSel) modeSel.hidden = !e.target.value;
        }
        if (e.target.dataset.draftAudioMode !== undefined) src.audioMode = e.target.value;
    });
    listen($('ol-mgr-pool-save'), 'click', async () => {
        if (busy) return;
        const name = $('ol-mgr-pool-name')?.value.trim();
        const conflictMode = $('ol-mgr-pool-conflict')?.value || 'swap';
        if (!name) { hooks.notice('Give this Source Pool a name.'); return; }
        if (!poolDraftSources.length) { hooks.notice('Add at least one OBS input to this Source Pool.'); return; }
        busy = true; render();
        try {
            const res = await hooks.api('/api/obs-layout/source-pools', {
                method: 'POST',
                body: JSON.stringify({
                    ...(editingPoolId ? { id: editingPoolId } : {}),
                    name,
                    conflictMode,
                    sources: poolDraftSources,
                    syncObs: true
                })
            });
            hooks.setState(res.state);
            if ($('ol-mgr-pool-editor')) $('ol-mgr-pool-editor').hidden = true;
            hooks.notice(`Saved Source Pool "${res.sourcePool.name}"${res.syncedSlots?.length ? ` and synced ${res.syncedSlots.length} linked slot${res.syncedSlots.length === 1 ? '' : 's'} in OBS` : ''}.`);
        } catch (err) {
            hooks.notice(`Source Pool: ${err.message}`);
        } finally {
            busy = false; render();
        }
    });
    listen($('ol-mgr-pool-list'), 'click', async e => {
        const editBtn = e.target.closest('[data-pool-edit]');
        if (editBtn) {
            const pool = pools().find(p => p.id === editBtn.dataset.poolEdit);
            if (!pool) return;
            editingPoolId = pool.id;
            poolDraftSources = pool.sources.map(s => ({ ...s, audioSources: [...(s.audioSources || [])] }));
            if ($('ol-mgr-pool-form-title')) $('ol-mgr-pool-form-title').textContent = `Edit Pool: ${pool.name}`;
            if ($('ol-mgr-pool-name')) $('ol-mgr-pool-name').value = pool.name;
            if ($('ol-mgr-pool-conflict')) $('ol-mgr-pool-conflict').value = pool.conflictMode || 'swap';
            if ($('ol-mgr-pool-editor')) $('ol-mgr-pool-editor').hidden = false;
            renderPoolEditor();
            return;
        }
        const delBtn = e.target.closest('[data-pool-delete]');
        if (delBtn && !busy) {
            const pool = pools().find(p => p.id === delBtn.dataset.poolDelete);
            if (!pool || !window.confirm(`Delete Source Pool "${pool.name}"? Linked slots will remain as standalone slots.`)) return;
            busy = true; render();
            try {
                const res = await hooks.api(`/api/obs-layout/source-pools/${encodeURIComponent(pool.id)}`, { method: 'DELETE' });
                hooks.setState(res.state);
                hooks.notice(`Deleted Source Pool "${pool.name}".`);
            } catch (err) {
                hooks.notice(`Source Pool: ${err.message}`);
            } finally {
                busy = false; render();
            }
        }
    });

    // --- SLOT WIZARD EVENTS ---
    listen($('ol-mgr-new-slot'), 'click', () => {
        editingSlotId = null;
        slotDraftSources = [];
        const canvas = hooks.getCanvasSize();
        if ($('ol-mgr-slot-form-title')) $('ol-mgr-slot-form-title').textContent = 'Create Global Slot in OBS';
        if ($('ol-mgr-slot-create-submit')) $('ol-mgr-slot-create-submit').textContent = 'Create Slot in OBS';
        if ($('ol-mgr-slot-name')) $('ol-mgr-slot-name').value = '';
        if ($('ol-mgr-slot-scene')) {
            $('ol-mgr-slot-scene').value = '';
            delete $('ol-mgr-slot-scene').dataset.touched;
        }
        if ($('ol-mgr-slot-pool')) $('ol-mgr-slot-pool').value = '';
        if ($('ol-mgr-slot-conflict')) $('ol-mgr-slot-conflict').value = 'swap';
        if ($('ol-mgr-slot-width')) $('ol-mgr-slot-width').value = String(canvas.width || 1920);
        if ($('ol-mgr-slot-height')) $('ol-mgr-slot-height').value = String(canvas.height || 1080);
        if ($('ol-mgr-slot-wizard')) $('ol-mgr-slot-wizard').hidden = false;
        renderSlotWizard();
    });
    listen($('ol-mgr-slot-cancel'), 'click', () => {
        editingSlotId = null;
        if ($('ol-mgr-slot-wizard')) $('ol-mgr-slot-wizard').hidden = true;
    });
    listen($('ol-mgr-slot-name'), 'input', () => {
        const name = $('ol-mgr-slot-name')?.value.trim();
        const sceneInput = $('ol-mgr-slot-scene');
        if (sceneInput && (!sceneInput.dataset.touched || !sceneInput.value.trim())) {
            sceneInput.value = name ? `Slot: ${name}` : '';
        }
    });
    listen($('ol-mgr-slot-scene'), 'input', () => {
        if ($('ol-mgr-slot-scene')) $('ol-mgr-slot-scene').dataset.touched = '1';
    });
    listen($('ol-mgr-slot-pool'), 'change', renderSlotWizard);
    listen($('ol-mgr-slot-place-scene'), 'change', renderSlotWizard);
    listen($('ol-mgr-slot-place-mode'), 'change', renderSlotWizard);
    listen($('ol-mgr-slot-add-btn'), 'click', () => {
        const name = $('ol-mgr-slot-add-select')?.value;
        if (!name || slotDraftSources.some(s => s.sourceName === name)) return;
        slotDraftSources.push({ sourceName: name, fit: 'fill', zoom: 1, panX: 0, panY: 0, audioSources: [], audioMode: 'follow' });
        renderSlotWizard();
    });
    listen($('ol-mgr-slot-draft-sources'), 'click', e => {
        const rm = e.target.closest('[data-draft-remove]');
        if (!rm) return;
        slotDraftSources.splice(Number(rm.dataset.draftRemove), 1);
        renderSlotWizard();
    });
    listen($('ol-mgr-slot-draft-sources'), 'change', e => {
        const row = e.target.closest('[data-draft-idx]');
        if (!row) return;
        const src = slotDraftSources[Number(row.dataset.draftIdx)];
        if (!src) return;
        if (e.target.dataset.draftFit !== undefined) src.fit = e.target.value;
        if (e.target.dataset.draftAudio !== undefined) {
            src.audioSources = e.target.value ? [e.target.value] : [];
            const modeSel = row.querySelector('[data-draft-audio-mode]');
            if (modeSel) modeSel.hidden = !e.target.value;
        }
        if (e.target.dataset.draftAudioMode !== undefined) src.audioMode = e.target.value;
    });
    listen($('ol-mgr-slot-create-submit'), 'click', async () => {
        if (busy) return;
        const name = $('ol-mgr-slot-name')?.value.trim();
        const slotScene = $('ol-mgr-slot-scene')?.value.trim() || (name ? `Slot: ${name}` : '');
        const poolId = $('ol-mgr-slot-pool')?.value || null;
        const conflictMode = $('ol-mgr-slot-conflict')?.value || 'swap';
        const width = Math.max(8, Math.round(Number($('ol-mgr-slot-width')?.value) || 1920));
        const height = Math.max(8, Math.round(Number($('ol-mgr-slot-height')?.value) || 1080));
        const placeInScene = editingSlotId ? '' : ($('ol-mgr-slot-place-scene')?.value || '');
        const placementMode = $('ol-mgr-slot-place-mode')?.value || 'bare';
        const borderProfileId = $('ol-mgr-slot-border-profile')?.value || '';
        if (!name) { hooks.notice('Enter a Slot name.'); return; }
        if (!poolId && !slotDraftSources.length) { hooks.notice('Pick a Source Pool or add at least one OBS input.'); return; }
        busy = true; render();
        try {
            if (editingSlotId) {
                const existing = slots().find(s => s.id === editingSlotId);
                const res = await hooks.api('/api/obs-layout/source-slots', {
                    method: 'POST',
                    body: JSON.stringify({
                        id: editingSlotId,
                        name,
                        slotScene,
                        poolId,
                        conflictMode,
                        width,
                        height,
                        selectedSource: existing?.selectedSource ?? '',
                        transition: existing?.transition,
                        ...(poolId ? {} : { sources: slotDraftSources }),
                        syncObs: true
                    })
                });
                hooks.setState(res.state);
                editingSlotId = null;
                if ($('ol-mgr-slot-wizard')) $('ol-mgr-slot-wizard').hidden = true;
                await refreshCatalog();
                hooks.notice(`Updated global slot "${res.sourceSlot.name}" and synced OBS inputs.`);
            } else {
                const res = await hooks.api('/api/obs-layout/source-slots/provision', {
                    method: 'POST',
                    body: JSON.stringify({
                        name,
                        slotScene,
                        poolId,
                        conflictMode,
                        width,
                        height,
                        ...(poolId ? {} : { sources: slotDraftSources }),
                        ...(placeInScene ? { placeInScene, placementMode, borderProfileId } : {})
                    })
                });
                hooks.setState(res.state);
                if ($('ol-mgr-slot-wizard')) $('ol-mgr-slot-wizard').hidden = true;
                if ($('ol-mgr-slot-scene')) delete $('ol-mgr-slot-scene').dataset.touched;
                await refreshCatalog();
                if (placeInScene && placeInScene === hooks.getContext().sceneName) {
                    await hooks.refreshScene();
                }
                hooks.notice(`Created global slot "${res.sourceSlot.name}" in OBS scene "${res.sourceSlot.slotScene}"${res.placement ? ` and placed it in "${res.placement.hostScene}"` : ''}.`);
            }
        } catch (err) {
            hooks.notice(`${editingSlotId ? 'Update' : 'Create'} Slot: ${err.message}`);
        } finally {
            busy = false; render();
        }
    });

    // --- GLOBAL SLOT LIST ACTIONS ---
    listen($('ol-mgr-slot-list'), 'change', async e => {
        const card = e.target.closest('[data-mgr-slot-id]');
        if (card && e.target.matches('[data-mgr-tr-show-kind]')) {
            const wrap = card.querySelector('[data-mgr-tr-show-dir-wrap]');
            if (wrap) wrap.hidden = !HAS_DIR(e.target.value);
            return;
        }
        if (card && e.target.matches('[data-mgr-tr-hide-kind]')) {
            const wrap = card.querySelector('[data-mgr-tr-hide-dir-wrap]');
            if (wrap) wrap.hidden = !HAS_DIR(e.target.value);
            return;
        }
        const sel = e.target.closest('[data-mgr-slot-select]');
        if (!sel || busy) return;
        const slotId = sel.dataset.mgrSlotSelect;
        const sourceName = sel.value;
        busy = true; render();
        try {
            const res = await hooks.api('/api/obs-layout/source-slots/select', {
                method: 'POST',
                body: JSON.stringify({ id: slotId, sourceName })
            });
            hooks.setState(res.state);
            const swapped = (res.updatedSlots || []).length > 1 ? ` (swapped/updated ${res.updatedSlots.length} slots)` : '';
            const audioNote = (res.audioChanges || []).filter(c => c.ok).length ? ` · synced ${res.audioChanges.filter(c => c.ok).length} audio input(s)` : '';
            hooks.notice(`Switched "${res.sourceSlot.name}" to ${res.sourceSlot.selectedSource || 'Hidden'}${swapped}${audioNote}.`);
        } catch (err) {
            hooks.notice(`Source Slot: ${err.message}`);
        } finally {
            busy = false; render();
        }
    });

    listen($('ol-mgr-slot-list'), 'click', async e => {
        const editBtn = e.target.closest('[data-mgr-edit-btn]');
        if (editBtn && !busy) {
            const slot = slots().find(s => s.id === editBtn.dataset.mgrEditBtn);
            if (!slot) return;
            editingSlotId = slot.id;
            slotDraftSources = (slot.sources || []).map(s => ({ ...s, audioSources: [...(s.audioSources || [])] }));
            if ($('ol-mgr-slot-form-title')) $('ol-mgr-slot-form-title').textContent = `Edit Slot: ${slot.name}`;
            if ($('ol-mgr-slot-create-submit')) $('ol-mgr-slot-create-submit').textContent = 'Save Slot & Sync OBS';
            if ($('ol-mgr-slot-name')) $('ol-mgr-slot-name').value = slot.name || '';
            if ($('ol-mgr-slot-scene')) {
                $('ol-mgr-slot-scene').value = slot.slotScene || '';
                $('ol-mgr-slot-scene').dataset.touched = '1';
            }
            if ($('ol-mgr-slot-pool')) $('ol-mgr-slot-pool').value = slot.poolId || '';
            if ($('ol-mgr-slot-conflict')) $('ol-mgr-slot-conflict').value = slot.conflictMode || 'swap';
            if ($('ol-mgr-slot-width')) $('ol-mgr-slot-width').value = String(slot.width || 1920);
            if ($('ol-mgr-slot-height')) $('ol-mgr-slot-height').value = String(slot.height || 1080);
            if ($('ol-mgr-slot-wizard')) $('ol-mgr-slot-wizard').hidden = false;
            renderSlotWizard();
            return;
        }
        const trBtn = e.target.closest('[data-mgr-tr-apply]');
        if (trBtn && !busy) {
            const card = trBtn.closest('[data-mgr-slot-id]');
            const slotId = trBtn.dataset.mgrTrApply;
            const payload = {
                id: slotId,
                showKind: card?.querySelector('[data-mgr-tr-show-kind]')?.value || 'none',
                showDurationMs: Number(card?.querySelector('[data-mgr-tr-show-dur]')?.value) || 0,
                showDir: card?.querySelector('[data-mgr-tr-show-dir]')?.value || 'right',
                hideKind: card?.querySelector('[data-mgr-tr-hide-kind]')?.value || 'none',
                hideDurationMs: Number(card?.querySelector('[data-mgr-tr-hide-dur]')?.value) || 0,
                hideDir: card?.querySelector('[data-mgr-tr-hide-dir]')?.value || 'left'
            };
            busy = true; render();
            try {
                const res = await hooks.api('/api/obs-layout/source-slots/transition', {
                    method: 'POST',
                    body: JSON.stringify(payload)
                });
                hooks.setState(res.state);
                hooks.notice(`Applied Show/Hide transition to all sources in "${res.sourceSlot.slotScene}".`);
            } catch (err) {
                hooks.notice(`Slot transition: ${err.message}`);
            } finally {
                busy = false; render();
            }
            return;
        }
        const placeBtn = e.target.closest('[data-mgr-place-btn]');
        if (placeBtn && !busy) {
            const card = placeBtn.closest('[data-mgr-slot-id]');
            const slotId = placeBtn.dataset.mgrPlaceBtn;
            const sceneName = card?.querySelector('[data-mgr-place-scene]')?.value || '';
            const rawMode = card?.querySelector('[data-mgr-place-mode]')?.value || 'bare';
            const isBordered = rawMode.startsWith('bordered:');
            const borderProfileId = isBordered ? rawMode.slice('bordered:'.length) : '';
            if (!sceneName) { hooks.notice('Pick a target OBS scene first.'); return; }
            busy = true; render();
            try {
                const res = await hooks.api('/api/obs-layout/source-slots/place', {
                    method: 'POST',
                    body: JSON.stringify({
                        slotId,
                        sceneName,
                        mode: isBordered ? 'bordered' : 'bare',
                        borderProfileId
                    })
                });
                await refreshCatalog();
                if (sceneName === hooks.getContext().sceneName) await hooks.refreshScene();
                hooks.notice(res.placement.alreadyPlaced
                    ? `"${res.placement.placedSourceName}" is already in "${sceneName}".`
                    : `Placed "${res.placement.placedSourceName}" into "${sceneName}"${res.placement.borderApplied ? ' with scene-local border' : ''}.`);
            } catch (err) {
                hooks.notice(`Place Slot: ${err.message}`);
            } finally {
                busy = false; render();
            }
            return;
        }
        const syncBtn = e.target.closest('[data-mgr-sync-btn]');
        if (syncBtn && !busy) {
            const slotId = syncBtn.dataset.mgrSyncBtn;
            busy = true; render();
            try {
                const res = await hooks.api('/api/obs-layout/source-slots/sync-obs', {
                    method: 'POST',
                    body: JSON.stringify({ id: slotId })
                });
                const addedCount = res.obsProvision?.added?.length || 0;
                hooks.notice(addedCount
                    ? `Synced "${res.slot.name}": added ${addedCount} missing input${addedCount === 1 ? '' : 's'} to OBS scene "${res.slot.slotScene}".`
                    : `"${res.slot.name}" is already in sync with OBS scene "${res.slot.slotScene}".`);
            } catch (err) {
                hooks.notice(`Sync Slot: ${err.message}`);
            } finally {
                busy = false; render();
            }
            return;
        }
        const delBtn = e.target.closest('[data-mgr-delete-btn]');
        if (delBtn && !busy) {
            const slot = slots().find(s => s.id === delBtn.dataset.mgrDeleteBtn);
            if (!slot || !window.confirm(`Remove global slot "${slot.name}"? OBS scenes and sources are not deleted.`)) return;
            busy = true; render();
            try {
                const res = await hooks.api(`/api/obs-layout/source-slots/${encodeURIComponent(slot.id)}`, { method: 'DELETE' });
                hooks.setState(res.state);
                hooks.notice(`Removed Source Slot "${slot.name}".`);
            } catch (err) {
                hooks.notice(`Source Slot: ${err.message}`);
            } finally {
                busy = false; render();
            }
        }
    });

    return { render, refreshCatalog };
}
