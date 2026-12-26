import { escapeMotionHtml as esc } from '../motion-controls.js';

export function mountCreditGraphicControls({ root, state, stage }) {
    const section = document.createElement('details');
    section.className = 'cs-graphics-controls';
    section.innerHTML = `<summary>Independent Graphics Layers <span data-layer-count></span></summary>
        <div class="cs-graphics-body">
            <p class="cs-audio-help">Send the selected slide to an independent on-air layer without changing the main cue. The Live Output monitor shows all layers. Layers below the main cue can be covered and revealed; layers above it stay visible. Background and music-bed choices apply when a layer is first created.</p>
            <div class="cs-graphics-fields">
                <label class="cs-field">Layer Name<input data-layer-name list="cs-active-layers" maxlength="64" placeholder="e.g. Lower third"><datalist id="cs-active-layers"></datalist></label>
                <label class="cs-field">Position<select data-layer-placement><option value="above">Above Main Cue</option><option value="below">Below Main Cue</option></select></label>
                <label class="cs-field">Background for New Layer<select data-layer-background><option value="transparent">Transparent</option><option value="project">Project Background</option></select></label>
                <label class="cs-check-row"><input type="checkbox" data-layer-bed>Include Project Music Bed on New Layer</label>
                <button type="button" class="cs-btn cs-btn-primary" data-layer-take>Take Selected to Layer</button>
            </div>
            <div data-layer-list></div>
            <button type="button" class="cs-btn danger" data-layer-clear-all>Clear All Layers</button>
        </div>`;
    root.after(section);
    const name = section.querySelector('[data-layer-name]');
    const list = section.querySelector('[data-layer-list]');
    let layers = [], seq = -1;
    const fail = error => document.dispatchEvent(new CustomEvent('cs-presentation-error', { detail: error.message }));
    function render() {
        section.querySelector('[data-layer-count]').textContent = layers.length ? `(${layers.length} on air)` : '';
        section.querySelector('#cs-active-layers').innerHTML = layers.map(layer => `<option value="${esc(layer.id)}"></option>`).join('');
        list.innerHTML = layers.length ? layers.map(layer => `<div class="cs-graphics-row">
            <div><strong>${esc(layer.id)}</strong><small>${esc(layer.transport.projectName)} · ${esc(layer.transport.cueName)}${layer.transport.playing ? '' : ' · Paused'} · ${layer.background === 'transparent' ? 'Transparent' : 'Project background'}${layer.includeBed ? ' · Music bed' : ''}</small></div>
            <label class="cs-field">Position<select data-layer-position="${esc(layer.id)}"><option value="above"${layer.placement === 'above' ? ' selected' : ''}>Above Main Cue</option><option value="below"${layer.placement === 'below' ? ' selected' : ''}>Below Main Cue</option></select></label>
            <button type="button" class="cs-btn cs-btn-sm" data-layer-action="previous" data-layer-id="${esc(layer.id)}">Previous</button>
            <button type="button" class="cs-btn cs-btn-sm" data-layer-action="next" data-layer-id="${esc(layer.id)}">Next</button>
            <button type="button" class="cs-btn cs-btn-sm" data-layer-action="build-previous" data-layer-id="${esc(layer.id)}"${layer.transport.buildIndex ? '' : ' disabled'}>Previous Reveal</button>
            <button type="button" class="cs-btn cs-btn-sm" data-layer-action="build-next" data-layer-id="${esc(layer.id)}"${layer.transport.remainingBuilds ? '' : ' disabled'}>Next Reveal</button>
            <button type="button" class="cs-btn cs-btn-sm" data-layer-action="${layer.transport.playing ? 'pause' : 'resume'}" data-layer-id="${esc(layer.id)}">${layer.transport.playing ? 'Pause' : 'Resume'}</button>
            <details class="cs-presentation-more"><summary>More</summary><div>
                <button type="button" class="cs-btn cs-btn-sm" data-layer-action="restart" data-layer-id="${esc(layer.id)}">Restart</button>
                <button type="button" class="cs-btn cs-btn-sm" data-layer-action="update" data-layer-id="${esc(layer.id)}">Update Live Cue</button>
            </div></details>
            <button type="button" class="cs-btn cs-btn-sm danger" data-layer-action="clear" data-layer-id="${esc(layer.id)}">Clear</button>
        </div>`).join('') : '<p class="cs-audio-help">No independent layers on air.</p>';
        section.querySelector('[data-layer-clear-all]').hidden = !layers.length;
    }
    function apply(result) {
        if (result.mode !== 'presentation-layers' || result.seq < seq) return;
        seq = result.seq; layers = result.layers || []; render();
    }
    async function command(action, body = {}) {
        const response = await fetch(`/api/credit-suite/cues/layers/${action}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Graphics layer command failed');
        apply(result);
    }
    section.querySelector('[data-layer-take]').addEventListener('click', async () => {
        try {
            const projectId = state.store.project?.id;
            const cueId = state.store.selection.kind === 'block' ? state.store.selection.id : stage.renderer.getPreviewState()?.cueId;
            const layer = name.value.trim();
            if (!layer) throw new Error('Enter a layer name before taking the selected slide.');
            if (!cueId) throw new Error('Select a slide before taking it to a layer.');
            if (state.store.dirty) await state.saveProject();
            if (state.store.project?.id !== projectId || state.store.dirty) throw new Error('The project changed while saving. Take the selected slide again.');
            await command('take', { layer, projectId, cueId, placement: section.querySelector('[data-layer-placement]').value,
                background: section.querySelector('[data-layer-background]').value, includeBed: section.querySelector('[data-layer-bed]').checked });
        } catch (error) { fail(error); }
    });
    section.addEventListener('click', event => {
        const button = event.target.closest('[data-layer-action]');
        if (button) command(button.dataset.layerAction, { layer: button.dataset.layerId }).catch(fail);
        if (event.target.closest('[data-layer-clear-all]')) command('clear-all').catch(fail);
    });
    section.addEventListener('change', event => {
        if (event.target.matches('[data-layer-position]')) command('placement', { layer: event.target.dataset.layerPosition, placement: event.target.value }).catch(fail);
    });
    function sync() { section.hidden = state.store.project?.mode !== 'presentation' || state.store.studioView !== 'live'; }
    state.subscribe(sync);
    state.subscribe(() => {
        const ws = state.store.ws;
        if (!ws || ws._graphicLayersAttached) return;
        ws._graphicLayersAttached = true;
        ws.addEventListener('open', () => { seq = -1; refresh(); });
        ws.addEventListener('message', event => {
            try { const message = JSON.parse(event.data); if (message.type === 'credit-suite-transport') apply(message.data || {}); } catch {}
        });
    });
    async function refresh() {
        try {
            const response = await fetch('/api/credit-suite/cues/layers', { cache: 'no-store' });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Could not load graphics layers');
            apply(data);
        } catch (error) { fail(error); }
    }
    render(); sync(); refresh();
}
