import { createMotionPlayback } from './obs-layout-motion-view.js';

const $ = id => document.getElementById(id);
const canvasKind = 'canvas_slide';
export const hasCanvasEntrance = rule => [rule?.showKind, rule?.hideKind].includes(canvasKind);
export const matchesLayoutItem = (saved, item, scene) => saved.sourceName === item.sourceName
    && (saved.sceneItemId == null || (saved.sceneItemId === item.sceneItemId && (saved.containerName || scene) === (item.containerName || scene)));

export function canvasEdgeRect(rect, direction, width, height, rotation = 0) {
    const angle = rotation * Math.PI / 180;
    const extentX = (Math.abs(rect.width * Math.cos(angle)) + Math.abs(rect.height * Math.sin(angle))) / 2;
    const extentY = (Math.abs(rect.width * Math.sin(angle)) + Math.abs(rect.height * Math.cos(angle))) / 2;
    const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
    const dx = direction === 'left' ? -x - extentX - 2 : direction === 'right' ? width - x + extentX + 2 : 0;
    const dy = direction === 'up' ? -y - extentY - 2 : direction === 'down' ? height - y + extentY + 2 : 0;
    return { ...rect, left: rect.left + dx, top: rect.top + dy };
}

export function createLayoutEntrances(hooks) {
    let preview = null, plan = null, context = '', saving = false;
    const listeners = new AbortController();
    const listen = (element, event, handler, options = {}) => element?.addEventListener(event, handler, { ...options, signal: listeners.signal });
    const rule = () => Object.fromEntries(['show', 'hide'].flatMap(side => [
        [side + 'Kind', $('ol-' + side + '-tr-kind').value],
        [side + 'Dir', $('ol-' + side + '-tr-dir').value],
        [side + 'DurationMs', Number($('ol-' + side + '-tr-dur').value) || 0],
        [side + 'Easing', $('ol-' + side + '-tr-easing').value]
    ]));
    const targetKey = item => JSON.stringify([hooks.getContext().sceneName, item?.containerName, item?.sceneItemId, item?.sourceName]);
    function stopPreview() {
        playback.pause();
        if (!preview) return;
        preview = null; plan = null;
        $('ol-layout-visibility-preview-bar').hidden = true;
        hooks.refreshCanvas();
    }
    const playback = createMotionPlayback({
        duration: () => plan?.duration || 0,
        draw(percent) {
            if (!plan) return;
            const raw = percent / 100, t = hooks.easing(raw, plan.easing);
            const first = !preview;
            preview = {
                ...plan.from, left: plan.from.left + (plan.to.left - plan.from.left) * t,
                top: plan.from.top + (plan.to.top - plan.from.top) * t,
                opacity: !plan.show && raw >= 1 ? 0 : 1, visible: true, rotation: plan.rotation
            };
            if (first) hooks.refreshCanvas(); else hooks.drawFrame(plan.item, preview);
        }
    });
    function refreshControls() {
        const { item, sceneName } = hooks.getContext();
        const nextContext = targetKey(item);
        if (context !== nextContext) { stopPreview(); context = nextContext; }
        const layoutScope = $('ol-tr-scope').value === 'layout';
        const supported = hooks.getState()?.features?.canvasEdgeAnimations === true;
        const rootItem = !item?.containerName || item.containerName === sceneName;
        for (const side of ['show', 'hide']) {
            const kind = $('ol-' + side + '-tr-kind').value;
            const edge = kind === canvasKind;
            $('ol-' + side + '-tr-kind').querySelector('[value="canvas_slide"]').hidden = !supported || !layoutScope || !rootItem;
            $('ol-' + side + '-tr-dir-wrap').hidden = ![canvasKind, 'slide_transition', 'swipe_transition'].includes(kind);
            $('ol-' + side + '-tr-easing-wrap').hidden = !edge;
            $('ol-' + side + '-tr-help').textContent = edge
                ? (side === 'show' ? 'Moves the whole item in from outside the broadcast canvas to its saved position.' : 'Moves the whole item beyond the broadcast canvas, then hides it. Its saved position is retained.')
                : kind === 'slide_transition' ? 'OBS native Slide reveals or conceals within the source bounds; it does not travel from the canvas edge.' : '';
            $('ol-' + side + '-tr-help').hidden = !edge && kind !== 'slide_transition';
            $('ol-btn-preview-' + side + '-edge').hidden = !supported || !edge;
        }
        const edge = hasCanvasEntrance(rule());
        $('ol-tr-engine-badge').textContent = edge ? 'Canvas edge' : 'OBS Native';
        $('ol-tr-canvas-help').hidden = !edge;
        $('ol-tr-canvas-availability').hidden = edge;
        $('ol-tr-canvas-availability').textContent = !supported ? 'Restart StreamPulse to load canvas-edge animation support before configuring it.'
            : !rootItem
            ? 'Canvas-edge slides work on top-level items. Animate this group itself, or choose the nested scene.'
            : 'For slides from the broadcast edge, choose Independent for a specific layout, then Slide from/to canvas edge.';
        $('ol-btn-test-showhide').hidden = edge;
        $('ol-btn-apply-showhide').disabled = saving;
    }
    for (const id of ['ol-show-tr-kind', 'ol-hide-tr-kind', 'ol-tr-scope', 'ol-tr-target-layout']) listen($(id), 'change', () => {
        if ($('ol-tr-scope').value !== 'layout' && hasCanvasEntrance(rule())) {
            for (const side of ['show', 'hide']) {
                if ($(`ol-${side}-tr-kind`).value === canvasKind) $(`ol-${side}-tr-kind`).value = 'none';
            }
            hooks.notice('Switched to a shared scene rule. Canvas-edge transitions were set to None because they are layout-specific; choose OBS-native transitions if needed.');
        }
        stopPreview();
        refreshControls();
    });
    listen($('ol-btn-apply-showhide'), 'click', async event => {
        const transition = { scope: 'layout', ...rule() };
        const edge = hasCanvasEntrance(transition);
        if (!edge && $('ol-tr-scope').value !== 'layout') return;
        event.stopImmediatePropagation();
        if (edge && hooks.getState()?.features?.canvasEdgeAnimations !== true) { hooks.notice('Restart StreamPulse before saving canvas-edge animations.'); return; }
        if (saving) return;
        const { item, sceneName } = hooks.getContext();
        const layout = hooks.getState()?.layouts.find(candidate => candidate.id === $('ol-tr-target-layout').value && candidate.sceneName === sceneName);
        const matches = layout?.items.filter(saved => item && matchesLayoutItem(saved, item, sceneName)) || [];
        if (!layout || matches.length !== 1) { hooks.notice('Pick a saved layout containing this exact layer before saving its Show/Hide animations.'); return; }
        if (edge && item.containerName && item.containerName !== sceneName) { hooks.notice('Canvas-edge slides require a top-level item. Animate the group itself or select the nested scene.'); return; }
        saving = true; refreshControls();
        try {
            const items = layout.items.map(saved => saved === matches[0] ? {
                ...saved, sceneItemId: item.sceneItemId, containerName: item.containerName || sceneName, itemTransition: transition
            } : saved);
            const result = await hooks.api('/api/obs-layout/layouts', { method: 'POST', body: JSON.stringify({ ...layout, items }) });
            hooks.setState(result.state);
            hooks.notice(`Saved ${edge ? 'canvas-edge animations' : 'Show/Hide animations'} to "${layout.name}". OBS is unchanged; apply the layout to run visibility changes.`);
        } catch (error) { hooks.notice(error.message); }
        finally { saving = false; refreshControls(); }
    }, { capture: true });
    for (const side of ['show', 'hide']) listen($('ol-btn-preview-' + side + '-edge'), 'click', () => {
        stopPreview();
        const { item, sceneName } = hooks.getContext();
        if (!item) return;
        if (hooks.canPreview && !hooks.canPreview(item)) { hooks.notice('This layer is hidden in the local preview. Choose Show selected first.'); return; }
        const layout = hooks.getState()?.layouts.find(candidate => candidate.id === $('ol-tr-target-layout').value && candidate.sceneName === sceneName);
        const saved = layout?.items.find(candidate => matchesLayoutItem(candidate, item, sceneName));
        const target = saved?.transform ? hooks.targetRect(item, saved) : { ...item.rect };
        const motion = rule(), show = side === 'show';
        const dir = motion[side + 'Dir'];
        const direction = show ? ({ right: 'left', left: 'right', down: 'up', up: 'down' }[dir] || 'left') : dir;
        const rotation = saved?.transform?.rotation ?? item.transform?.rotation ?? 0;
        const canvas = hooks.getCanvas();
        const outside = canvasEdgeRect(target, direction, canvas.width, canvas.height, rotation);
        hooks.preparePreview();
        plan = { item, from: show ? outside : target, to: show ? target : outside, show, rotation,
            duration: motion[side + 'DurationMs'], easing: motion[side + 'Easing'] };
        $('ol-layout-visibility-preview-bar').hidden = false;
        $('ol-layout-visibility-preview-label').textContent = `Preview ${side === 'show' ? 'show' : 'hide'} from/to canvas edge`;
        playback.seek(0);
        playback.play();
    });
    listen($('ol-btn-exit-visibility-preview'), 'click', stopPreview);
    listen($('ol-btn-check-entrance-helper'), 'click', async () => {
        const button = $('ol-btn-check-entrance-helper');
        button.disabled = true;
        try {
            const result = await hooks.api('/api/obs-layout/source-states/status?checkHelper=1');
            const capability = result.capabilities?.itemFade;
            $('ol-entrance-helper-status').textContent = capability?.available ? 'OBS helper is ready for canvas-edge animations.' : capability?.reason || 'Reload the updated helper in OBS.';
        } catch (error) { $('ol-entrance-helper-status').textContent = error.message; }
        finally { button.disabled = false; }
    });
    listen(document, 'keydown', event => { if (preview && event.key === 'Escape') { event.preventDefault(); stopPreview(); } });
    listen(window, 'pagehide', event => {
        stopPreview();
        if (!event.persisted) { playback.dispose(); listeners.abort(); }
    });
    return {
        refreshControls, stopPreview,
        get previewing() { return Boolean(preview); },
        previewFor: item => plan?.item === item ? preview : null,
        visibilityLayoutFor(item) {
            const { sceneName } = hooks.getContext();
            const layout = hooks.getState()?.layouts.find(candidate => candidate.id === $('ol-tr-target-layout').value && candidate.sceneName === sceneName);
            const matches = layout?.items.filter(saved => matchesLayoutItem(saved, item, sceneName)) || [];
            return matches.length === 1 && hasCanvasEntrance(matches[0].itemTransition) ? layout : null;
        }
    };
}
