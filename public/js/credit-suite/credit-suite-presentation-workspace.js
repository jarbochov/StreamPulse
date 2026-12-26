import { mountPresentationPreviewOptions } from './credit-suite-preview-options.js';

const PREFS_KEY = 'streampulse.credit-suite.presentation-workspace';

export function mountPresentationWorkspace({ shell, timeline }) {
    let prefs = {};
    try { prefs = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {}; } catch {}
    let share = Math.max(.25, Math.min(.85, Number(prefs.share) || .4));
    let stackedHeight = Math.max(230, Math.min(900, Number(prefs.stackedHeight) || 320));
    let deckHidden = prefs.deckHidden === true, inspectorHidden = prefs.inspectorHidden === true;
    let active = false, panelsActive = false, drag = null, raf = 0, limits = { min: 230, max: 600, available: 600 };
    const stacked = window.matchMedia('(max-width: 960px), (max-height: 600px)');
    const controls = document.querySelector('.cs-workspace-panels');
    const program = shell.querySelector('.cs-program-monitor');
    const programFrame = program.querySelector('iframe');
    const programStatus = program.querySelector('.cs-program-monitor-status');
    let monitorActive = false, monitorLoaded = false;
    function syncProgram() {
        const show = monitorActive && !document.hidden;
        program.hidden = !monitorActive;
        if (show && !monitorLoaded) {
            programStatus.textContent = 'Connecting to live output...';
            programStatus.hidden = false;
            monitorLoaded = true;
            programFrame.contentWindow.location.replace('/overlays/credit-suite.html?mute=1&follow=1&presentation=1&monitorAuthority=1&preload=0');
        } else if (!show && monitorLoaded) {
            monitorLoaded = false;
            programFrame.contentWindow.location.replace('about:blank');
        }
    }
    function onMonitorMessage(event) {
        if (event.origin !== location.origin || event.source !== programFrame.contentWindow || event.data?.type !== 'credit-suite-monitor') return;
        programStatus.hidden = !event.data.error;
        if (event.data.error) programStatus.textContent = `Live output monitor: ${event.data.error}`;
    }
    const panelButtons = [...controls.querySelectorAll('[data-cs-panel]')];
    const previewOptions = mountPresentationPreviewOptions(shell.querySelector('.cs-transport-bar'));
    const divider = document.createElement('div');
    timeline.id = 'cs-presentation-item-timeline';
    divider.className = 'cs-presentation-divider';
    divider.tabIndex = 0; divider.hidden = true;
    divider.setAttribute('role', 'separator'); divider.setAttribute('aria-orientation', 'horizontal');
    divider.setAttribute('aria-controls', timeline.id); divider.setAttribute('aria-label', 'Resize preview and timeline');
    divider.title = 'Drag to resize. Arrow keys adjust; double-click resets the workspace split.';
    divider.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 9h14M5 15h14"/></svg><span>Drag to resize timeline</span>';
    timeline.before(divider);

    function save() {
        try { localStorage.setItem(PREFS_KEY, JSON.stringify({ share, stackedHeight, deckHidden, inspectorHidden })); } catch {}
    }
    function syncPanels() {
        shell.classList.toggle('cs-deck-hidden', panelsActive && deckHidden);
        shell.classList.toggle('cs-inspector-hidden', panelsActive && inspectorHidden);
        panelButtons.forEach(button => button.setAttribute('aria-expanded', String(!(button.dataset.csPanel === 'deck' ? deckHidden : inspectorHidden))));
        timeline.hidden = !active;
        divider.hidden = !active;
    }
    function togglePanel(event) {
        if (event.currentTarget.dataset.csPanel === 'deck') deckHidden = !deckHidden;
        else inspectorHidden = !inspectorHidden;
        syncPanels(); measure(); save();
    }
    function measure() {
        if (!active || !shell.clientHeight) return;
        const chrome = [...timeline.children].filter(node => !node.classList.contains('cs-cue-timeline-scroll') && !node.classList.contains('cs-build-steps'))
            .reduce((height, node) => height + node.offsetHeight, 0);
        const min = Math.max(parseFloat(getComputedStyle(timeline).minHeight) || 200, chrome + 72);
        if (stacked.matches) {
            if (timeline.nextElementSibling !== divider) timeline.after(divider);
            limits = { min, max: Math.max(min, 400, Math.min(900, window.innerHeight)), available: 0 };
        } else {
            if (timeline.previousElementSibling !== divider) timeline.before(divider);
            const available = shell.clientHeight - (shell.querySelector('.cs-live-bar')?.offsetHeight || 0) - divider.offsetHeight;
            limits = { min, max: Math.max(min, available - 170), available };
        }
        applyHeight(stacked.matches ? stackedHeight : limits.available * share);
        previewOptions.position();
    }
    function applyHeight(value) {
        const height = Math.round(Math.max(limits.min, Math.min(limits.max, value)));
        const css = `${height}px`;
        if (timeline.style.getPropertyValue('--cs-presentation-timeline-height') !== css) timeline.style.setProperty('--cs-presentation-timeline-height', css);
        divider.setAttribute('aria-valuemin', String(limits.min)); divider.setAttribute('aria-valuemax', String(limits.max));
        divider.setAttribute('aria-valuenow', String(height)); divider.setAttribute('aria-valuetext', `${height} pixels of timeline space`);
        return height;
    }
    function rememberHeight(value) {
        const height = applyHeight(value);
        if (stacked.matches) stackedHeight = height;
        else share = height / Math.max(1, limits.available);
    }
    function finish(event) {
        if (!drag || event.pointerId !== undefined && event.pointerId !== drag.id) return;
        const current = drag; drag = null;
        if (raf) cancelAnimationFrame(raf); raf = 0;
        if (event.type === 'pointercancel') {
            share = current.share; stackedHeight = current.stackedHeight; measure();
        } else { rememberHeight(current.value); save(); }
        if (divider.hasPointerCapture(current.id)) divider.releasePointerCapture(current.id);
        divider.classList.remove('dragging');
    }
    function move(event) {
        if (!drag || event.pointerId !== drag.id) return;
        drag.value = drag.height + (event.clientY - drag.y) * (stacked.matches ? 1 : -1);
        if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (drag) applyHeight(drag.value); });
    }
    function start(event) {
        if (event.button !== 0 || !active) return;
        event.preventDefault(); measure();
        drag = { id: event.pointerId, height: timeline.getBoundingClientRect().height, y: event.clientY,
            share, stackedHeight, value: timeline.getBoundingClientRect().height };
        divider.setPointerCapture(event.pointerId); divider.classList.add('dragging'); divider.focus({ preventScroll: true });
    }
    function reset() { share = .4; stackedHeight = 320; measure(); save(); }
    function keydown(event) {
        if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault(); event.stopPropagation(); measure();
        const delta = (event.key === 'ArrowUp' ? -1 : 1) * (stacked.matches ? 1 : -1) * (event.shiftKey ? 60 : 20);
        rememberHeight(event.key === 'Home' ? limits.min : event.key === 'End' ? limits.max : Number(divider.getAttribute('aria-valuenow')) + delta);
        save();
    }
    function cancel() { if (drag) finish({ type: 'pointercancel' }); }
    const resize = new ResizeObserver(measure);
    resize.observe(shell);
    resize.observe(shell.querySelector('.cs-live-bar'));
    divider.addEventListener('pointerdown', start); divider.addEventListener('pointermove', move);
    divider.addEventListener('pointerup', finish); divider.addEventListener('pointercancel', finish);
    divider.addEventListener('lostpointercapture', cancel); divider.addEventListener('dblclick', reset);
    divider.addEventListener('keydown', keydown);
    stacked.addEventListener('change', measure);
    document.addEventListener('visibilitychange', cancel);
    document.addEventListener('visibilitychange', syncProgram);
    window.addEventListener('message', onMonitorMessage);
    shell.addEventListener('cs-presentation-layout', measure);
    panelButtons.forEach(button => button.addEventListener('click', togglePanel));
    return {
        refresh: measure,
        sync(enabled, view = 'studio') {
            const timing = enabled && view === 'timing';
            const visible = enabled && view !== 'content';
            monitorActive = enabled && view === 'live';
            syncProgram();
            panelsActive = visible;
            controls.hidden = !visible;
            const inspectorButton = controls.querySelector('[data-cs-panel="inspector"]');
            if (inspectorButton) inspectorButton.hidden = view === 'live';
            if (view === 'content') previewOptions.close();
            previewOptions.sync(true);
            if (active === timing) { syncPanels(); return; }
            active = timing;
            if (!timing) cancel();
            syncPanels(); measure();
        },
        destroy() {
            active = false; monitorActive = false; syncProgram(); cancel(); syncPanels(); controls.hidden = true; previewOptions.destroy();
            resize.disconnect(); stacked.removeEventListener('change', measure);
            document.removeEventListener('visibilitychange', cancel); divider.remove();
            document.removeEventListener('visibilitychange', syncProgram);
            window.removeEventListener('message', onMonitorMessage);
            shell.removeEventListener('cs-presentation-layout', measure);
            panelButtons.forEach(button => button.removeEventListener('click', togglePanel));
            if (raf) cancelAnimationFrame(raf);
        }
    };
}
