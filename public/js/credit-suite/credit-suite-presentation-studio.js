import { effectControlsHtml, bindMotionControls, itemMotionHtml, escapeMotionHtml as esc } from '../motion-controls.js';
import { openStudioDialog } from '../studio-dialog.js';
import { mountPresentationTimeline } from './credit-suite-presentation-timeline.js';
import { mountPresentationWorkspace } from './credit-suite-presentation-workspace.js';
import { mountCreditGraphicControls } from './credit-suite-graphic-controls.js';

export function mountPresentationCueControls(root, state, block) {
    if (state.store.project?.mode !== 'presentation') return;
    const engine = window.StreamPulseCreditSuiteEngine;
    const section = document.createElement('section');
    section.className = 'cs-section';
    const cue = engine.normalizeCue(block.cue, block);
    const info = engine.cueInfo(state.store.project, { ...block, cue });
    const videos = engine.cueClips(state.store.project, block.id).filter(clip => clip.elementType === 'video');
    const missingVideo = cue.advance === 'media' && !videos.some(clip => clip.id === cue.mediaClipId);
    section.innerHTML = `<div class="cs-section-head">Slide Timing &amp; Transition</div>
        <label class="cs-field">Advance<select data-cue="advance"><option value="hold"${cue.advance === 'hold' ? ' selected' : ''}>Hold Until Next Slide</option><option value="auto"${cue.advance === 'auto' ? ' selected' : ''}>Auto After Dwell</option><option value="media"${cue.advance === 'media' ? ' selected' : ''}>When Video Finishes</option></select></label>
        ${cue.advance === 'auto' ? `<label class="cs-field">Dwell After Entrance (s)<input type="number" data-cue="dwellSec" min=".1" max="3600" step=".1" value="${cue.dwellSec}"></label>` : ''}
        ${cue.advance === 'media' ? `<label class="cs-field">Video<select data-cue="mediaClipId" ${missingVideo ? 'aria-invalid="true"' : ''}><option value="">Choose a video on this slide</option>${videos.map(clip => `<option value="${esc(clip.id)}"${cue.mediaClipId === clip.id ? ' selected' : ''}>${esc(clip.name || clip.id)}</option>`).join('')}</select></label>${missingVideo ? '<p class="cs-audio-help" role="alert">Choose a video before taking this slide live.</p>' : ''}<p class="cs-audio-help">Use one designated OBS output with <code>mediaAuthority=1</code>, or keep the Live Operation monitor visible as a fallback. Enable autoplay and Continue video beyond clip duration during a hold. Looping videos and unavailable playback hold the slide.</p>` : ''}
        <details class="cs-acc"><summary>Export / Scheduled Build Timings</summary><div class="cs-acc-body">
        ${cue.advance !== 'auto' ? `<label class="cs-field">Export Hold (s)<input type="number" data-cue="exportDurationSec" min=".1" max="3600" step=".1" placeholder="Required for video / SRT" value="${cue.exportDurationSec ?? ''}"></label>` : ''}
        ${info.builds.map((build, index) => `<label class="cs-field">Build ${build} After Entrance (s)<input type="number" data-build-time="${index}" min="0" max="3600" step=".1" value="${cue.exportBuildTimes[index] ?? ''}" placeholder="Required for auto / export"></label>`).join('')}
        <p class="cs-audio-help">Hold never pauses media. Automatic slides and video export require a time for every manual build. A saved rehearsal can supply these timings instead.</p></div></details>
        <details class="cs-acc"><summary>Slide Transition</summary><div class="cs-acc-body">${effectControlsHtml(cue.transition, '', { inherit: true })}</div></details>
        <p class="cs-audio-help">Item clocks begin after the entrance. Changing this slide does not update the on-air capture; use Update Live Cue explicitly.</p>`;
    root.prepend(section);
    const change = patch => state.mutateProject(project => {
        const target = project.blocks.find(item => item.id === block.id);
        target.cue = engine.normalizeCue({ ...target.cue, ...patch }, target);
    }, { reason: 'project-structure' });
    section.querySelectorAll('[data-cue]').forEach(input => input.addEventListener('change', () => {
        const patch = { [input.dataset.cue]: input.type === 'number' ? input.value === '' ? null : Number(input.value) : input.value };
        if (input.dataset.cue === 'advance' && input.value === 'media' && videos.length === 1 &&
            !videos.some(clip => clip.id === cue.mediaClipId)) patch.mediaClipId = videos[0].id;
        change(patch);
    }));
    section.querySelectorAll('[data-build-time]').forEach(input => input.addEventListener('change', () => {
        const times = [...cue.exportBuildTimes]; times[Number(input.dataset.buildTime)] = input.value === '' ? null : Number(input.value);
        change({ exportBuildTimes: times });
    }));
    bindMotionControls(section, cue.transition, transition => change({ transition }));
}

export function mountPresentationDeckControls(root, state) {
    const project = state.store.project;
    const layerDefaults = project.presentation.layerDefaults || window.StreamPulseCreditSuiteEngine.normalizePresentation().layerDefaults;
    const section = document.createElement('section');
    section.className = 'cs-section';
    section.innerHTML = `<details class="cs-acc"><summary>Deck Transition &amp; End Behavior</summary><div class="cs-acc-body">
        <label class="cs-field">End Behavior<select data-deck-end>${['hold', 'clear', 'loop'].map(value => `<option${project.presentation.endBehavior === value ? ' selected' : ''}>${value}</option>`).join('')}</select></label>
        <div data-project-transition>${effectControlsHtml(project.presentation.transition)}</div></div></details>
        <details class="cs-acc"><summary>Default Layer Entrances &amp; Exits</summary><div class="cs-acc-body">
        <p class="cs-audio-help">Layers follow these defaults unless they have their own effect. Updating a saved project does not change an on-air cue until Update Live Cue is used.</p>
        <details class="cs-acc"><summary>Default Entrance</summary><div class="cs-acc-body" data-layer-default="enter">${effectControlsHtml(layerDefaults.enter)}</div></details>
        <details class="cs-acc"><summary>Default Exit</summary><div class="cs-acc-body" data-layer-default="exit">${effectControlsHtml(layerDefaults.exit)}</div></details>
        </div></details>`;
    root.append(section);
    section.querySelector('[data-deck-end]').addEventListener('change', event => state.mutateProject(value => { value.presentation.endBehavior = event.target.value; }));
    bindMotionControls(section.querySelector('[data-project-transition]'), project.presentation.transition, value => state.mutateProject(project => {
        project.presentation.transition = window.StreamPulseCreditSuiteEngine.normalizeEffect(value);
    }, { reason: 'project-structure' }));
    for (const phase of ['enter', 'exit']) {
        bindMotionControls(section.querySelector(`[data-layer-default="${phase}"]`), layerDefaults[phase], value => state.mutateProject(project => {
            project.presentation.layerDefaults ||= structuredClone(layerDefaults);
            project.presentation.layerDefaults[phase] = window.StreamPulseCreditSuiteEngine.normalizeEffect(value);
        }, { reason: 'project-structure' }));
    }
}

export function mountPresentationItemControls(root, state, block, selected) {
    if (state.store.project?.mode !== 'presentation' || !selected) return;
    const section = root.querySelector('[data-presentation-item-motion]');
    if (!section) return;
    const engine = window.StreamPulseCreditSuiteEngine;
    const motion = engine.normalizeLayerMotion(selected.motion);
    const textMotion = selected.textAnimation || { type: 'none', mode: 'loop', delay: 0, speed: 3, intensity: 50 };
    const textual = ['text', 'shape'].includes(selected.type) && selected.text;
    section.innerHTML = `<div data-item-pose>${itemMotionHtml(motion, { layerDefaults: true })}</div>${textual ? `<details class="cs-acc"><summary>Text Motion · Shared Overlay Editor</summary><div class="cs-acc-body">
        <label class="cs-field">Text Effect<select data-text-motion="type">${(window.OverlayShared?.TEXT_ANIM_TYPES || ['none']).map(type => `<option value="${type}"${type === textMotion.type ? ' selected' : ''}>${type.replace(/-/g, ' ')}</option>`).join('')}</select></label>
        ${textMotion.type !== 'none' ? `<label class="cs-field">Playback<select data-text-motion="mode"><option value="loop"${textMotion.mode === 'loop' ? ' selected' : ''}>Loop</option><option value="once"${textMotion.mode === 'once' ? ' selected' : ''}>Once</option></select></label>
        <div class="cs-grid-2"><label class="cs-field">Cycle (s)<input type="number" data-text-motion="speed" min=".3" max="30" step=".1" value="${textMotion.speed}"></label>
        <label class="cs-field">Delay (s)<input type="number" data-text-motion="delay" min="0" max="30" step=".1" value="${textMotion.delay}"></label>
        ${['typing', 'matrix'].includes(textMotion.type) ? '' : `<label class="cs-field">Intensity (%)<input type="number" data-text-motion="intensity" min="10" max="100" step="5" value="${textMotion.intensity}"></label>`}</div>` : ''}
        <p class="cs-audio-help">Uses the Custom Overlay Editor's whole-text, word and character effects on a seekable cue clock. Number animation takes priority on numeric readouts.</p></div></details>` : ''}`;
    section.querySelectorAll('[data-text-motion]').forEach(input => input.addEventListener('change', () => state.mutateProject(project => {
        const item = project.blocks.find(item => item.id === block.id)?.composite.elements.find(element => element.id === selected.id);
        if (item) item.textAnimation = { ...textMotion, [input.dataset.textMotion]: input.type === 'number' ? Number(input.value) : input.value };
    }, { reason: 'project-structure' })));
    bindMotionControls(section.querySelector('[data-item-pose]'), motion, next => state.mutateProject(project => {
        const card = project.blocks.find(item => item.id === block.id);
        const ids = new Set(state.store.compositeElementIds || [selected.id]);
        card.composite.elements.filter(item => ids.has(item.id)).forEach(item => { item.motion = engine.normalizeLayerMotion(next); });
    }, { reason: 'project-structure' }));
    section.querySelectorAll('[data-motion-path]').forEach(node => {
        const phase = node.dataset.motionPath.replace(/\.$/, '');
        const button = document.createElement('button');
        button.type = 'button'; button.className = 'cs-btn cs-btn-sm';
        button.textContent = 'Edit Path On Stage';
        button.onclick = () => {
            state.store.presentationPath = { blockId: block.id, elementId: selected.id, phase };
            state.emit('ui');
        };
        node.append(button);
    });
}

export function mountCreditPresentationStudio({ state, stage }) {
    const shell = document.getElementById('cs-studio-shell');
    const panel = document.createElement('section'), timeline = document.createElement('section'), liveBar = document.createElement('div');
    panel.className = 'cs-presentation-control'; timeline.className = 'cs-presentation-timeline';
    liveBar.className = 'cs-live-bar'; liveBar.append(panel);
    panel.hidden = timeline.hidden = true;
    shell.querySelector('.cs-workspace').after(liveBar); shell.append(timeline);
    mountCreditGraphicControls({ root: panel, state, stage });
    const workspace = mountPresentationWorkspace({ shell, timeline });
    const itemTimeline = mountPresentationTimeline({ root: timeline, state, stage });
    window.addEventListener('pagehide', event => { if (!event.persisted) { workspace.destroy(); itemTimeline.destroy(); } });
    const errorBanner = document.createElement('div');
    errorBanner.className = 'cs-presentation-error'; errorBanner.setAttribute('role', 'alert'); errorBanner.hidden = true;
    document.getElementById('cs-app')?.prepend(errorBanner);
    if (!errorBanner.isConnected) shell.before(errorBanner);
    const fail = message => { errorBanner.textContent = message; errorBanner.hidden = false; };
    document.addEventListener('cs-presentation-error', event => fail(event.detail));
    let status = {}, lastProjectId = '', lastPanel = '', statusClock = 0;
    function acceptStatus(next) {
        if (!next || next.mode === 'presentation-layers') return false;
        if (next.mode === 'credits') { status = {}; return true; }
        if (next.mode !== 'presentation') return false;
        if (Number.isFinite(status.seq) && Number.isFinite(next.seq) && next.seq < status.seq) return false;
        status = next;
        return true;
    }
    function updateClock() {
        clearTimeout(statusClock); statusClock = 0;
        if (document.hidden || state.store.studioView !== 'live' || state.store.project?.mode !== 'presentation' || status.projectId !== state.store.project.id || !status.cueId) return;
        const node = panel.querySelector('[data-cue-clock]');
        if (!node) return;
        const delta = status.playing ? Math.max(0, Date.now() - status.serverTimeMs) / 1000 * status.speedRate : 0;
        const local = Math.max(0, status.timeSec + Math.max(0, delta - Math.max(0, status.entranceSec - status.cueElapsedSec)));
        const completed = status.buildCount - status.remainingBuilds;
        const text = `${status.waitingForMedia ? `Waiting for video · ${local.toFixed(0)}s` : status.manualHold ? `Manual Hold · ${local.toFixed(0)}s` : `${Math.max(0, status.durationSec - local).toFixed(0)}s remaining`} · ${status.phase} · Reveals ${completed}/${status.buildCount}${status.buildCount && !completed ? ' · Use Next Reveal for the first step' : ''}`;
        if (node.textContent !== text) node.textContent = text;
        if (status.playing) statusClock = setTimeout(updateClock, 1000);
    }
    document.addEventListener('visibilitychange', updateClock);
    window.addEventListener('pagehide', () => clearTimeout(statusClock));
    async function command(action, extra = {}) {
        errorBanner.hidden = true;
        try {
            const projectId = state.store.project.id;
            if (['take', 'update', 'record-start'].includes(action) && state.store.dirty) await state.saveProject();
            if (state.store.project.id !== projectId) throw new Error('Project selection changed while saving. Run the command again for the intended project.');
            if (['take', 'update', 'record-start'].includes(action) && state.store.dirty) throw new Error('The project changed while saving. Save the latest edits before taking them live.');
            const response = await fetch(`/api/credit-suite/cues/${action}`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ projectId: state.store.project.id, ...extra })
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Presentation command failed');
            if (data.transport) acceptStatus(data.transport);
            if (data.project) {
                state.store.projects = data.state.projects;
                state.store.project = data.project; state.store.dirty = false;
                state.emit('project-structure');
            }
            renderStatus();
        } catch (error) { fail(error.message); }
    }
    function renderStatus() {
        const p = state.store.project;
        if (p?.mode !== 'presentation') return;
        const live = status.projectId === p.id && status.cueId;
        const selected = p.blocks.find(block => block.id === (state.store.selection.kind === 'block' ? state.store.selection.id : stage.renderer.getPreviewState()?.cueId));
        const signature = JSON.stringify([p.id, selected?.id, state.store.dirty, status.projectId, status.cueId,
            status.cueName, status.nextCueName, status.pendingCueId, status.playing, status.recording,
            !status.recording && Boolean(status.recordedEvents)]);
        if (signature === lastPanel) {
            panel.querySelector('[data-cue-action="builds/next"]').disabled = !live || !status.remainingBuilds;
            panel.querySelector('[data-cue-action="builds/previous"]').disabled = !live || !status.buildIndex;
            updateClock(); return;
        }
        lastPanel = signature;
        panel.innerHTML = `<div class="cs-presentation-summary"><strong>Live Output / OBS</strong><span class="cs-pill${live ? ' saved' : ''}">${live ? 'On Air' : status.cueId ? 'Other Project On Air' : 'Output Clear'}</span>
            <strong>${esc(status.cueId ? status.cueName || 'Unnamed slide' : 'No slide on air')}</strong><span data-cue-clock>${live ? `${status.waitingForMedia ? 'Waiting for video' : status.manualHold ? 'Manual Hold' : `${Number(status.remainingSec || 0).toFixed(1)}s remaining`} · ${esc(status.phase)} · Builds ${status.buildCount - status.remainingBuilds}/${status.buildCount}` : 'Preview selection is local only'}</span>
            <span>Selected: ${esc(selected?.title || 'No slide')} (preview only)</span>
            ${status.nextCueName && live ? `<span>Next: ${esc(status.nextCueName)}</span>` : ''}${status.pendingCueId ? `<span class="cs-pill dirty">Pending: ${esc(p.blocks.find(block => block.id === status.pendingCueId)?.title || status.pendingCueId)}</span>` : ''}</div>
            <div class="cs-presentation-buttons">
            <button type="button" class="cs-btn cs-btn-primary" data-cue-action="take"${!selected?.enabled || selected.type === 'spacer' ? ' disabled' : ''}>Take Selected to Air</button>
            <button type="button" class="cs-btn" data-cue-action="builds/previous"${!live || !status.buildIndex ? ' disabled' : ''}>Previous Reveal</button>
            <button type="button" class="cs-btn" data-cue-action="builds/next" title="Reveal the next step on the on-air slide"${!live || !status.remainingBuilds ? ' disabled' : ''}>Next Reveal</button>
            <button type="button" class="cs-btn" data-cue-action="next">Next Slide</button>
            <button type="button" class="cs-btn danger" data-cue-action="clear-all">Clear Output</button>
            <a class="cs-btn" href="/overlays/credit-suite.html?project=${encodeURIComponent(p.id)}" target="_blank" rel="noopener" title="Only this project's main cue and layers">Open Project Output</a>
            <details class="cs-presentation-more"><summary>More Live Controls</summary><div>
            <p class="cs-audio-help">These controls change the on-air output, not the local preview.</p>
            <a class="cs-btn" href="/overlays/credit-suite.html?project=${encodeURIComponent(p.id)}&amp;mediaAuthority=1" target="_blank" rel="noopener" title="Copy this URL to the one OBS source that controls video-finished slides">Designated Video Output URL</a>
            <button type="button" class="cs-btn" data-cue-action="previous"${!live ? ' disabled' : ''}>Previous Slide</button>
            <button type="button" class="cs-btn" data-cue-action="${status.playing ? 'pause' : 'resume'}">${status.playing ? 'Pause' : 'Resume'}</button>
            <button type="button" class="cs-btn" data-cue-action="restart"${!live ? ' disabled' : ''}>Restart Cue</button>
            <button type="button" class="cs-btn" data-cue-action="update"${!live ? ' disabled' : ''}>Update Live Cue</button>
            <button type="button" class="cs-btn danger" data-cue-action="clear">Clear Main Cue Only</button>
            </div></details>
            <details class="cs-presentation-more"><summary>Rehearsal</summary><div>
            <button type="button" class="cs-btn" data-cue-action="${status.recording ? 'record-stop' : 'record-start'}">${status.recording ? 'Finish Rehearsal' : 'Record From First Slide'}</button>
            ${!status.recording && status.recordedEvents ? '<button type="button" class="cs-btn" data-cue-action="rehearsal/save">Save Rehearsal for Export</button>' : ''}
            ${p.presentation.recordedTake.length ? `<label class="cs-check-row"><input type="checkbox" data-use-take${p.presentation.useRecordedTake ? ' checked' : ''}>Use Saved Rehearsal for Export</label>` : ''}
            </div></details></div>`;
        panel.querySelectorAll('[data-cue-action]').forEach(button => button.addEventListener('click', () =>
            command(button.dataset.cueAction, button.dataset.cueAction === 'take' ? { cueId: selected?.id } : {})));
        panel.querySelector('[data-use-take]')?.addEventListener('change', event => state.mutateProject(project => { project.presentation.useRecordedTake = event.target.checked; }));
        updateClock();
    }
    function sync(reason) {
        const p = state.store.project, presentation = p?.mode === 'presentation';
        document.body.classList.toggle('cs-presentation-mode', presentation);
        const view = state.store.studioView;
        panel.hidden = !presentation || view !== 'live';
        liveBar.hidden = !presentation || view !== 'live';
        workspace.sync(presentation, view);
        updateClock();
        const legacy = shell.querySelector('.cs-timeline-dock'); if (legacy) legacy.hidden = presentation || view !== 'timing';
        const label = document.getElementById('cs-outliner-tab-blocks'); if (label) label.textContent = presentation ? 'Slide Deck' : 'Credit Blocks';
        if (['init', 'project-switched', 'project', 'project-structure', 'selection', 'saved', 'ui', 'studio-view'].includes(reason)) {
            itemTimeline.refresh(); workspace.refresh();
        }
        if (!presentation) return;
        if (['init', 'project-switched', 'project', 'project-structure', 'selection', 'saved'].includes(reason)) { lastPanel = ''; renderStatus(); }
        if (lastProjectId !== p.id) {
            lastProjectId = p.id;
            fetch('/api/credit-suite/cues/status').then(response => response.json()).then(data => { if (acceptStatus(data.transport)) renderStatus(); }).catch(error => fail(error.message));
        }
    }
    state.subscribe(reason => sync(reason));
    const attachWs = () => {
        const ws = state.store.ws;
        if (!ws || ws._presentationAttached) return;
        ws._presentationAttached = true;
        ws.addEventListener('open', () => {
            status = {};
            fetch('/api/credit-suite/cues/status').then(response => response.json()).then(data => { if (acceptStatus(data.transport)) renderStatus(); }).catch(error => fail(error.message));
        });
        ws.addEventListener('message', event => {
            try {
                const message = JSON.parse(event.data);
                if (message.type === 'credit-suite-transport' && acceptStatus(message.data)) renderStatus();
            } catch {}
        });
    };
    state.subscribe(attachWs);
    const convert = document.createElement('button');
    convert.className = 'cs-btn'; convert.type = 'button'; convert.textContent = 'Create Presentation Copy';
    document.getElementById('cs-proj-overflow-menu')?.append(convert);
    document.getElementById('cs-btn-presentation-copy')?.addEventListener('click', () => convert.click());
    convert.onclick = async () => {
        try {
            if (state.store.dirty) await state.saveProject();
            const project = state.store.project;
            const response = await fetch(`/api/credit-suite/projects/${encodeURIComponent(project.id)}/presentation-copy`);
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Conversion preview failed');
            const values = await openStudioDialog({
                title: 'Create Presentation Copy', accept: 'Create Copy',
                content: `<p>The original remains unchanged. Map absolute-time media explicitly; cue-anchored media keeps its source settings.</p>${data.issues.map(issue => `<label class="cs-field">${esc(issue.name)}<select name="${esc(issue.clipId)}"><option value="omit">Omit From Copy</option>${issue.canUseBed ? '<option value="bed">Project Music Bed</option>' : ''}${data.cues.map(cue => `<option value="cue:${esc(cue.id)}">Anchor to ${esc(cue.name)}</option>`).join('')}</select></label><label class="cs-field">Cue Offset (s; ignored for bed / omit)<input type="number" min="0" max="3600" step=".1" name="offset:${esc(issue.clipId)}" value="${issue.startSec}"></label>`).join('')}`
            });
            if (!values) return;
            const choices = Object.fromEntries(Object.entries(values).filter(([id]) => !id.startsWith('offset:')).map(([id, choice]) => [id,
                choice.startsWith('cue:') ? { mode: 'cue', cueId: choice.slice(4), offsetSec: Number(values[`offset:${id}`]) } : { mode: choice }]));
            const created = await fetch(`/api/credit-suite/projects/${encodeURIComponent(project.id)}/presentation-copy`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ choices })
            });
            const result = await created.json();
            if (!created.ok) throw new Error(result.error || 'Conversion failed');
            state.store.projects = result.state.projects; await state.selectProject(result.project.id);
        } catch (error) { fail(error.message); }
    };
}
