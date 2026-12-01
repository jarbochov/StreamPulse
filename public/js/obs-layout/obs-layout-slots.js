const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

const CONFLICT_LABELS = { swap: 'Swap', exclusive: 'Exclusive', allow: 'Allow duplicate' };
const GRIP_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><circle cx="8" cy="5" r="2"/><circle cx="16" cy="5" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="19" r="2"/><circle cx="16" cy="19" r="2"/></svg>';

export function createSourceSlotsStudio(hooks) {
    let slot = null, isWrappedFrame = false, borderTargetName = '', discovered = [], dirty = false, standbyDirty = false, busy = false, borderState = null, dragIdx = null;
    const listen = (element, event, handler) => element?.addEventListener(event, handler);
    const selected = () => hooks.getContext().item;
    const state = () => hooks.getState();

    function resolvePlacement(sceneItem) {
        if (!sceneItem) return { slot: null, wrapped: false, borderTarget: '' };
        const allSlots = state().sourceSlots || [];
        if (sceneItem.slotId) {
            const direct = allSlots.find(s => s.id === sceneItem.slotId);
            if (direct) return { slot: direct, wrapped: false, borderTarget: direct.slotScene };
        }
        if (sceneItem.wrappedSlotId) {
            const wrapped = allSlots.find(s => s.id === sceneItem.wrappedSlotId);
            if (wrapped) return { slot: wrapped, wrapped: true, borderTarget: sceneItem.sourceName };
        }
        const byScene = allSlots.find(s => s.slotScene === sceneItem.sourceName);
        if (byScene) return { slot: byScene, wrapped: false, borderTarget: byScene.slotScene };
        return { slot: null, wrapped: false, borderTarget: '' };
    }

    function sourceRows() {
        return slot?.sources.map((source, index) => {
            const audios = source.audioSources || [];
            const audioSummary = audios.length ? ` · Audio: ${esc(audios[0])}${audios.length > 1 ? ` +${audios.length - 1}` : ''}` : '';
            return `<div class="ol-slot-source" data-slot-source="${index}">
            <button type="button" class="ol-state-grip" draggable="true" data-slot-grip="${index}" title="Drag to reorder" aria-label="Drag to reorder ${esc(source.sourceName)}">${GRIP_SVG}</button>
            <span class="ol-slot-source-name" title="${esc(source.sourceName)}">${esc(source.sourceName)}</span>
            <select class="input" data-slot-fit aria-label="Fit mode for ${esc(source.sourceName)}"><option value="fill"${source.fit === 'fill' ? ' selected' : ''}>Fill / Crop</option><option value="fit"${source.fit === 'fit' ? ' selected' : ''}>Fit</option><option value="stretch"${source.fit === 'stretch' ? ' selected' : ''}>Stretch</option></select>
            <details><summary>Framing${audioSummary}</summary><div class="ol-grid2">
                ${[['zoom', 'Zoom', 0.1, 5, 0.05], ['panX', 'Pan X %', -100, 100, 1], ['panY', 'Pan Y %', -100, 100, 1], ['cropLeft', 'Crop left', 0, 8192, 1], ['cropRight', 'Crop right', 0, 8192, 1], ['cropTop', 'Crop top', 0, 8192, 1], ['cropBottom', 'Crop bottom', 0, 8192, 1]]
                    .map(([key, label, min, max, step]) => `<label class="ol-field">${label}<input class="input" type="number" min="${min}" max="${max}" step="${step}" data-slot-field="${key}" value="${Number(source[key] ?? (key === 'zoom' ? 1 : 0))}"></label>`).join('')}
            </div></details>
        </div>`;
        }).join('') || '';
    }

    function render() {
        const item = selected();
        const placement = resolvePlacement(item);
        slot = placement.slot;
        isWrappedFrame = placement.wrapped;
        borderTargetName = placement.borderTarget;

        $('ol-slot-title').textContent = slot?.name || item?.sourceName || 'Replaceable Source Slot';
        $('ol-slot-summary').textContent = slot
            ? (isWrappedFrame
                ? `Reusable border frame "${borderTargetName}" wrapping global slot "${slot.slotScene}"`
                : `Global slot "${slot.slotScene}" · shared across scenes`)
            : item?.inputKind === 'scene'
                ? 'This nested scene can become a reusable global slot.'
                : 'Select a slot or nested scene, or create one in Source Slots & Pools.';
        $('ol-slot-empty').hidden = Boolean(slot);
        $('ol-slot-editor').hidden = !slot;
        $('ol-slot-create').disabled = busy || !item || item.inputKind !== 'scene';
        if (!slot) return;

        const pool = slot.poolId ? (state().sourcePools || []).find(p => p.id === slot.poolId) : null;
        const mode = pool?.conflictMode || slot.conflictMode || 'swap';
        const activeSrc = slot.sources.find(s => s.sourceName === slot.selectedSource);
        const audioTag = activeSrc && activeSrc.audioMode === 'follow' && activeSrc.audioSources?.length
            ? `<span class="ol-pill">Audio: ${esc(activeSrc.audioSources[0])}</span>` : '';
        if ($('ol-slot-meta-row')) {
            $('ol-slot-meta-row').innerHTML = [
                pool ? `<span class="ol-pill beta">Pool: ${esc(pool.name)}</span>` : '',
                `<span class="ol-pill">Rule: ${esc(CONFLICT_LABELS[mode] || mode)}</span>`,
                audioTag
            ].filter(Boolean).join('');
        }

        const sceneName = hooks.getContext().sceneName || '';
        $('ol-slot-border-link').href = `/tools/obs-borders.html?source=${encodeURIComponent(borderTargetName)}&scene=${encodeURIComponent(sceneName)}`;
        $('ol-slot-border-status').classList.toggle('is-warning', !item.hasBorderFilter && isWrappedFrame);
        $('ol-slot-border-status').querySelector('span:last-child').textContent = isWrappedFrame
            ? (item.hasBorderFilter
                ? `Border is attached to "${borderTargetName}". Changes affect every placement of this frame; bare placements of "${slot.slotScene}" stay borderless.`
                : `Frame "${borderTargetName}" has no border attached yet. Changes below affect every scene using this frame.`)
            : (item.hasBorderFilter
                ? `Border is attached directly to global slot "${slot.slotScene}" (visible on every scene using it).`
                : `Bare placement (no border). Ideal for fullscreen scenes — or add a reusable bordered frame below.`);

        if ($('ol-slot-border-heading')) $('ol-slot-border-heading').textContent = isWrappedFrame ? 'Reusable frame border' : 'Global slot border';
        if ($('ol-slot-border-scope-pill')) $('ol-slot-border-scope-pill').textContent = isWrappedFrame ? 'All frame placements' : 'All scenes';
        if ($('ol-slot-wrap-box')) $('ol-slot-wrap-box').hidden = isWrappedFrame;

        $('ol-slot-selected').innerHTML = '<option value="">Hidden (content and frame)</option><option value="" data-empty-mode="standby">Standby (keep border)</option>'
            + slot.sources.map(source => `<option value="${esc(source.sourceName)}">${esc(source.sourceName)}</option>`).join('');
        $('ol-slot-selected').value = slot.selectedSource;
        if (!slot.selectedSource && slot.emptyMode === 'standby') $('ol-slot-selected').options[1].selected = true;
        const standbySelect = $('ol-slot-standby-source');
        if (standbySelect) {
            const standbyChoices = [...new Set([
                slot.standbySource,
                ...(borderState?.knownSources || []),
                ...(borderState?.knownScenes || []),
                ...(discovered || []).map(s => s.sourceName),
                ...(slot.sources || []).map(s => s.sourceName)
            ])].filter(name => name && name !== slot.slotScene && !name.startsWith('Frame: '));
            standbySelect.innerHTML = '<option value="">Border profile\'s standby background</option>'
                + standbyChoices.map(name => `<option value="${esc(name)}">${esc(name)}</option>`).join('');
            standbySelect.value = slot.standbySource || '';
            standbySelect.disabled = busy;
        }
        if ($('ol-slot-standby-fit')) {
            $('ol-slot-standby-fit').value = slot.standbyFit || 'fit';
            $('ol-slot-standby-fit').disabled = busy;
        }
        if ($('ol-slot-standby-fit-wrap')) $('ol-slot-standby-fit-wrap').hidden = !slot.standbySource;
        const tr = slot.transition || {};
        const showKind = tr.showKind || 'none';
        const hideKind = tr.hideKind || 'none';
        if ($('ol-slot-show-kind')) $('ol-slot-show-kind').value = showKind;
        if ($('ol-slot-show-dur')) $('ol-slot-show-dur').value = String(tr.showDurationMs ?? 300);
        if ($('ol-slot-show-dir')) $('ol-slot-show-dir').value = tr.showDir || 'right';
        if ($('ol-slot-show-dir-wrap')) $('ol-slot-show-dir-wrap').hidden = !['slide_transition', 'swipe_transition'].includes(showKind);
        if ($('ol-slot-hide-kind')) $('ol-slot-hide-kind').value = hideKind;
        if ($('ol-slot-hide-dur')) $('ol-slot-hide-dur').value = String(tr.hideDurationMs ?? 300);
        if ($('ol-slot-hide-dir')) $('ol-slot-hide-dir').value = tr.hideDir || 'left';
        if ($('ol-slot-hide-dir-wrap')) $('ol-slot-hide-dir-wrap').hidden = !['slide_transition', 'swipe_transition'].includes(hideKind);
        if ($('ol-slot-transition-apply')) $('ol-slot-transition-apply').disabled = busy;
        $('ol-slot-sources').innerHTML = sourceRows();
        $('ol-slot-count').textContent = String(slot.sources.length);
        $('ol-slot-width').value = String(slot.width);
        $('ol-slot-height').value = String(slot.height);
        $('ol-slot-save').disabled = busy || !dirty;
        if (borderState) {
            const profile = borderState.assignments?.[borderTargetName]?.defaultProfileId || 'none';
            $('ol-slot-border-profile').innerHTML = '<option value="none">No Border</option>' + (borderState.profiles || [])
                .map(p => `<option value="${esc(p.id)}">${esc(p.name || p.id)}</option>`).join('');
            $('ol-slot-border-profile').value = profile;
        }
        $('ol-slot-border-apply').disabled = busy || !borderState;
        if ($('ol-slot-wrap-border')) $('ol-slot-wrap-border').disabled = busy;
    }

    async function refreshBorders() {
        const response = await fetch('/api/obs-borders', { cache: 'no-store' });
        if (!response.ok) throw new Error('Could not load Border Studio profiles');
        borderState = await response.json();
        render();
    }

    async function create() {
        const item = selected();
        if (!item || item.inputKind !== 'scene') return;
        busy = true; render();
        try {
            const data = await hooks.api(`/api/obs-layout/source-slots/discover?scene=${encodeURIComponent(hooks.getContext().sceneName)}&sceneItemId=${item.sceneItemId}&slotScene=${encodeURIComponent(item.sourceName)}`);
            discovered = data.sources || [];
            const visible = discovered.find(source => source.visible)?.sourceName;
            const draft = {
                name: `${item.sourceName} Slot`,
                slotScene: item.sourceName,
                width: hooks.getCanvasSize().width || 1920,
                height: hooks.getCanvasSize().height || 1080,
                selectedSource: visible || discovered[0]?.sourceName || '',
                sources: discovered.map(source => ({ sourceName: source.sourceName, fit: 'fill', zoom: 1, panX: 0, panY: 0 }))
            };
            const result = await hooks.api('/api/obs-layout/source-slots', { method: 'POST', body: JSON.stringify(draft) });
            hooks.setState(result.state);
            dirty = false;
            hooks.notice(`Created global slot "${draft.name}". Place "${draft.slotScene}" in any scene to share it.`);
            await hooks.refreshScene();
            render();
        } catch (error) { hooks.notice(`Source Slot: ${error.message}`); }
        finally { busy = false; render(); }
    }

    async function refresh() {
        const item = selected();
        if (!slot || !item || busy) return;
        busy = true; render();
        try {
            const [data] = await Promise.all([
                hooks.api(`/api/obs-layout/source-slots/discover?slotScene=${encodeURIComponent(slot.slotScene)}`),
                refreshBorders()
            ]);
            discovered = data.sources || [];
            const known = new Set(slot.sources.map(source => source.sourceName));
            if (slot.standbySource) known.add(slot.standbySource);
            const added = discovered.filter(source => !known.has(source.sourceName));
            if (added.length) {
                slot.sources.push(...added.map(source => ({ sourceName: source.sourceName, fit: 'fill', zoom: 1, panX: 0, panY: 0, audioSources: [], audioMode: 'follow' })));
                dirty = true;
                hooks.notice(`Found ${added.length} new input${added.length === 1 ? '' : 's'} in "${slot.slotScene}". Click Save Slot Settings to keep the updated list.`);
            }
        } catch (error) { hooks.notice(`Source Slot: ${error.message}`); }
        finally { busy = false; render(); }
    }

    listen($('ol-slot-create'), 'click', create);
    listen($('ol-slot-open-manager'), 'click', () => hooks.openSlotsManager?.());
    listen($('ol-slot-show-kind'), 'change', () => {
        if ($('ol-slot-show-dir-wrap')) {
            $('ol-slot-show-dir-wrap').hidden = !['slide_transition', 'swipe_transition'].includes($('ol-slot-show-kind').value);
        }
    });
    listen($('ol-slot-hide-kind'), 'change', () => {
        if ($('ol-slot-hide-dir-wrap')) {
            $('ol-slot-hide-dir-wrap').hidden = !['slide_transition', 'swipe_transition'].includes($('ol-slot-hide-kind').value);
        }
    });
    listen($('ol-slot-transition-apply'), 'click', async () => {
        if (!slot || busy) return;
        busy = true; render();
        try {
            const payload = {
                id: slot.id,
                showKind: $('ol-slot-show-kind')?.value || 'none',
                showDurationMs: Number($('ol-slot-show-dur')?.value) || 0,
                showDir: $('ol-slot-show-dir')?.value || 'right',
                hideKind: $('ol-slot-hide-kind')?.value || 'none',
                hideDurationMs: Number($('ol-slot-hide-dur')?.value) || 0,
                hideDir: $('ol-slot-hide-dir')?.value || 'left'
            };
            const res = await hooks.api('/api/obs-layout/source-slots/transition', {
                method: 'POST',
                body: JSON.stringify(payload)
            });
            hooks.setState(res.state);
            hooks.notice(`Applied Show/Hide transition to all sources in "${slot.slotScene}".`);
        } catch (error) { hooks.notice(`Slot transition: ${error.message}`); }
        finally { busy = false; render(); }
    });
    listen($('ol-slot-refresh'), 'click', refresh);
    listen($('ol-slot-sync-obs'), 'click', async () => {
        if (!slot || busy) return;
        busy = true; render();
        try {
            const res = await hooks.api('/api/obs-layout/source-slots/sync-obs', {
                method: 'POST',
                body: JSON.stringify({ id: slot.id })
            });
            const added = res.obsProvision?.added?.length || 0;
            hooks.notice(added ? `Added ${added} missing input${added === 1 ? '' : 's'} to OBS scene "${slot.slotScene}".` : `"${slot.slotScene}" already has all configured inputs in OBS.`);
        } catch (error) { hooks.notice(`Source Slot sync: ${error.message}`); }
        finally { busy = false; render(); }
    });
    listen($('ol-slot-wrap-border'), 'click', async () => {
        if (!slot || busy || isWrappedFrame) return;
        const sceneName = hooks.getContext().sceneName;
        if (!sceneName) return;
        const profileId = $('ol-slot-border-profile')?.value || 'none';
        busy = true; render();
        try {
            const res = await hooks.api('/api/obs-layout/source-slots/place', {
                method: 'POST',
                body: JSON.stringify({
                    slotId: slot.id,
                    sceneName,
                    mode: 'bordered',
                    borderProfileId: profileId
                })
            });
            await refreshBorders();
            await hooks.refreshScene();
            hooks.notice(`Placed reusable border frame "${res.placement.placedSourceName}" in "${sceneName}". You can hide or remove the bare "${slot.slotScene}" layer on this scene.`);
        } catch (error) { hooks.notice(`Reusable border frame: ${error.message}`); }
        finally { busy = false; render(); }
    });
    listen($('ol-slot-border-apply'), 'click', async () => {
        if (!slot || !borderTargetName || busy) return;
        busy = true; render();
        try {
            const profileId = $('ol-slot-border-profile').value;
            const assigned = await fetch('/api/obs-borders/assign', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sourceName: borderTargetName, sceneName: '', profileId })
            });
            const assignment = await assigned.json();
            if (!assigned.ok) throw new Error(assignment.error || 'Could not assign slot border');
            const applied = await fetch('/api/obs-borders/obs-apply', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    targets: [borderTargetName],
                    action: profileId === 'none' ? 'remove' : 'apply',
                    ...(profileId !== 'none' ? { profileId } : {})
                })
            });
            const result = await applied.json();
            const failure = result.results?.find(item => !item.ok);
            if (!applied.ok || result.applied !== result.total || failure) {
                throw new Error(result.error || failure?.error || 'OBS did not attach the slot border');
            }
            await refreshBorders();
            await hooks.refreshScene();
            hooks.notice(profileId === 'none'
                ? `Removed the border from "${borderTargetName}".`
                : `Applied "${borderState.profiles.find(profile => profile.id === profileId)?.name || profileId}" to "${borderTargetName}".`);
        } catch (error) { hooks.notice(`Source Slot border: ${error.message}`); }
        finally { busy = false; render(); }
    });
    listen($('ol-slot-selected'), 'change', async event => {
        if (!slot || busy) return;
        const sourceName = event.target.value;
        const emptyMode = event.target.selectedOptions?.[0]?.dataset.emptyMode || 'hidden';
        busy = true; render();
        try {
            const result = await hooks.api('/api/obs-layout/source-slots/select', { method: 'POST', body: JSON.stringify({ id: slot.id, sourceName, emptyMode }) });
            hooks.setState(result.state || { ...hooks.getState(), sourceSlots: hooks.getState().sourceSlots.map(candidate => candidate.id === slot.id ? result.sourceSlot : candidate) });
            const swapped = (result.updatedSlots || []).length > 1 ? ` · swapped ${result.updatedSlots.length} slots` : '';
            const audioSynced = (result.audioChanges || []).filter(c => c.ok).length ? ` · synced audio` : '';
            hooks.notice(`Switched "${slot.name}" to ${result.sourceSlot.selectedSource || (result.sourceSlot.emptyMode === 'standby' ? 'Standby' : 'Hidden')}${swapped}${audioSynced}.`);
        } catch (error) { hooks.notice(`Source Slot: ${error.message}`); }
        finally { busy = false; render(); }
    });
    listen($('ol-slot-sources'), 'input', event => {
        if (!slot) return;
        const row = event.target.closest('[data-slot-source]');
        if (!row) return;
        const source = slot.sources[Number(row.dataset.slotSource)];
        if (event.target.dataset.slotFit !== undefined) source.fit = event.target.value;
        if (event.target.dataset.slotField) source[event.target.dataset.slotField] = event.target.valueAsNumber;
        dirty = true;
        $('ol-slot-save').disabled = false;
    });
    listen($('ol-slot-sources'), 'dragstart', event => {
        const grip = event.target.closest('[data-slot-grip]');
        if (!grip || !slot) { event.preventDefault(); return; }
        dragIdx = Number(grip.dataset.slotGrip);
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', String(dragIdx));
    });
    listen($('ol-slot-sources'), 'dragover', event => {
        if (dragIdx === null || !event.target.closest('[data-slot-source]')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
    });
    listen($('ol-slot-sources'), 'drop', event => {
        const row = event.target.closest('[data-slot-source]');
        if (!row || dragIdx === null || !slot) return;
        event.preventDefault();
        const toIdx = Number(row.dataset.slotSource);
        const fromIdx = dragIdx;
        dragIdx = null;
        if (fromIdx === toIdx) return;
        const [moved] = slot.sources.splice(fromIdx, 1);
        if (moved) slot.sources.splice(toIdx, 0, moved);
        dirty = true;
        render();
    });
    listen($('ol-slot-sources'), 'dragend', () => { dragIdx = null; });
    listen($('ol-slot-standby-source'), 'change', event => {
        if (!slot) return;
        slot.standbySource = event.target.value || '';
        if ($('ol-slot-standby-fit-wrap')) $('ol-slot-standby-fit-wrap').hidden = !slot.standbySource;
        dirty = true;
        standbyDirty = true;
        if ($('ol-slot-save')) $('ol-slot-save').disabled = false;
    });
    listen($('ol-slot-standby-fit'), 'change', event => {
        if (!slot) return;
        slot.standbyFit = event.target.value || 'fit';
        dirty = true;
        standbyDirty = true;
        if ($('ol-slot-save')) $('ol-slot-save').disabled = false;
    });
    listen($('ol-slot-save'), 'click', async () => {
        if (!slot || busy) return;
        slot.width = Math.max(8, Math.round($('ol-slot-width').valueAsNumber || 1920));
        slot.height = Math.max(8, Math.round($('ol-slot-height').valueAsNumber || 1080));
        busy = true; render();
        try {
            const payload = standbyDirty ? { ...slot, syncObs: true } : slot;
            const result = await hooks.api('/api/obs-layout/source-slots', { method: 'POST', body: JSON.stringify(payload) });
            hooks.setState(result.state);
            dirty = false;
            standbyDirty = false;
            hooks.notice(`Saved "${slot.name}" source framing settings.`);
        } catch (error) { hooks.notice(`Source Slot: ${error.message}`); }
        finally { busy = false; render(); }
    });
    listen($('ol-slot-delete'), 'click', () => {
        if (!slot || busy) return;
        const target = slot;
        hooks.confirm({
            title: `Remove Source Slot "${target.name}"?`,
            desc: 'This removes the slot definition from StreamPulse. Companion triggers and Routing Presets targeting it will stop working.',
            okLabel: 'Remove Slot',
            danger: true,
            checkboxLabel: `Also delete helper scene "${target.slotScene}" and unused Frame wrappers in OBS`,
            onConfirm: async ({ checked } = {}) => {
                busy = true; render();
                try {
                    const query = checked ? '?deleteObsScenes=1' : '';
                    const result = await hooks.api(`/api/obs-layout/source-slots/${encodeURIComponent(target.id)}${query}`, { method: 'DELETE' });
                    hooks.setState(result.state);
                    const obsNote = result.obsDeletedScenes?.length
                        ? ` and deleted ${result.obsDeletedScenes.length} OBS helper scene(s)`
                        : ' (OBS sources unchanged)';
                    hooks.notice(`Removed Source Slot "${target.name}"${obsNote}.`);
                } catch (error) { hooks.notice(`Source Slot: ${error.message}`); }
                finally { busy = false; render(); }
            }
        });
    });
    void refreshBorders().catch(error => hooks.notice(`Source Slot border: ${error.message}`));
    return { render, refresh };
}
