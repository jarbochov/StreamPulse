import { openStudioDialog } from '../studio-dialog.js';

export function createPresentationTimingControls({ state, stage }) {
    const key = 'streampulse.credit-suite.stagger', engine = window.StreamPulseCreditSuiteEngine;
    let prefs = {};
    try { prefs = JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch {}

    function html(block, selectedIds) {
        if ((block.composite?.elements.filter(element => element.enabled).length || 0) < 2) return '';
        return `<div class="cs-cue-stagger"><strong>${selectedIds.length > 1 ? `${selectedIds.length} Selected Items` : 'All Items'}</strong>
            <label>Timing <select data-stagger-trigger aria-label="Item timing setup"><option value="auto">Timed Stagger</option><option value="build">Together on Click</option><option value="sequence">One Item per Click</option></select></label>
            <label data-stagger-interval-label>Interval <input type="number" data-stagger-interval value=".25" min="0" max="60" step=".05" aria-label="Stagger interval in seconds"> s</label>
            <label>Order <select data-stagger-order><option value="forward">Layer Order</option><option value="reverse">Reverse</option></select></label>
            <label data-stagger-group hidden><span data-stagger-group-label>Group</span> <input type="number" data-stagger-build value="1" min="1" max="64" aria-label="Starting build group"></label>
            <button type="button" class="cs-btn cs-btn-sm" data-stagger>Apply Stagger</button>
            <span class="cs-cue-setup-error" data-timing-error role="alert" hidden></span></div>`;
    }
    function bind(root, block, selectedIds) {
        const panel = root.querySelector('.cs-cue-stagger');
        if (!panel) return;
        const mode = panel.querySelector('[data-stagger-trigger]'), interval = panel.querySelector('[data-stagger-interval]');
        const order = panel.querySelector('[data-stagger-order]'), first = panel.querySelector('[data-stagger-build]');
        const button = panel.querySelector('[data-stagger]'), error = panel.querySelector('[data-timing-error]');
        mode.value = ['auto', 'build', 'sequence'].includes(prefs.trigger) ? prefs.trigger : 'auto';
        interval.value = String(Math.max(0, Math.min(60, Number(prefs.interval ?? .25) || 0)));
        order.value = prefs.order === 'reverse' ? 'reverse' : 'forward';
        first.value = String(Math.round(Math.max(1, Math.min(64, Number(prefs.build) || 1))));
        function sync() {
            panel.querySelector('[data-stagger-group]').hidden = mode.value === 'auto';
            panel.querySelector('[data-stagger-interval-label]').hidden = mode.value === 'sequence';
            panel.querySelector('[data-stagger-group-label]').textContent = mode.value === 'sequence' ? 'First Build' : 'Group';
            button.textContent = mode.value === 'sequence' ? 'Set Click Builds' : 'Apply Stagger';
            button.title = mode.value === 'sequence'
                ? 'Assign consecutive build groups to these items. Each Next Build reveals one more item; earlier items remain visible.'
                : 'Use independent start offsets, preserving entrance durations, paths and easing.';
        }
        sync();
        panel.onchange = () => {
            prefs = { trigger: mode.value, interval: interval.value, order: order.value, build: first.value };
            try { localStorage.setItem(key, JSON.stringify(prefs)); } catch {}
            error.hidden = true; sync();
            root.dispatchEvent(new Event('cs-presentation-layout', { bubbles: true }));
        };
        button.onclick = async () => {
            error.hidden = true;
            const projectId = state.store.project.id, type = mode.value;
            const ids = block.composite.elements.filter(element => element.enabled && (selectedIds.length > 1 ? selectedIds.includes(element.id) : true)).map(element => element.id);
            const group = Math.round(Number(first.value) || 1), gap = Math.max(0, Math.min(60, Number(interval.value) || 0));
            const backwards = order.value === 'reverse';
            if (type !== 'auto' && (group < 1 || group > 64 || type === 'sequence' && group + ids.length - 1 > 64)) {
                error.textContent = `Choose a first build from 1 to ${type === 'sequence' ? 65 - ids.length : 64}. There are at most 64 build groups.`;
                error.hidden = false; root.dispatchEvent(new Event('cs-presentation-layout', { bubbles: true })); return;
            }
            if (type === 'sequence' && block.cue.advance === 'auto') {
                const accepted = await openStudioDialog({
                    title: 'Hold Slide for Click Builds?', accept: 'Use Click Builds & Hold',
                    content: '<p>Each Next Build click will reveal one more chosen item. Earlier items remain visible. Switch this automatic slide to Hold Until Next Slide so it will not advance while waiting for your clicks?</p><p>Unchanged items keep their existing timing. Configure export timings separately for any new groups.</p>'
                });
                if (!accepted || state.store.project.id !== projectId) return;
            }
            stage.pause();
            state.mutateProject(project => {
                const target = project.blocks.find(item => item.id === block.id);
                if (!target) return;
                let items = ids.map(id => target?.composite.elements.find(element => element.id === id)).filter(Boolean);
                if (backwards) items = items.reverse();
                if (type === 'sequence') target.cue.advance = 'hold';
                items.forEach((item, index) => {
                    const motion = engine.normalizeLayerMotion(item.motion);
                    if (motion.enter.type === 'inherit' && project.presentation.layerDefaults?.enter?.delaySec) {
                        motion.enter = { ...project.presentation.layerDefaults.enter };
                    }
                    item.motion = engine.normalizeLayerMotion({
                        ...motion, startMode: type === 'auto' ? 'at' : 'build',
                        buildIndex: type === 'sequence' ? group + index : group,
                        atSec: type === 'auto' ? index * gap : 0,
                        delaySec: type === 'build' ? index * gap : 0,
                        enter: { ...motion.enter, delaySec: 0 }
                    });
                });
            }, { reason: 'project-structure' });
        };
    }
    return { html, bind };
}
