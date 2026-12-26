export function mountPresentationPreviewOptions(transport) {
    const nodes = [transport.querySelector('#cs-btn-step-back'), transport.querySelector('#cs-btn-step-fwd'),
        transport.querySelector('#cs-playback-speed')];
    const canvasOptions = transport.querySelector('.cs-preview-canvas-options');
    const canvasMarker = document.createComment('canvas options position');
    canvasOptions.before(canvasMarker);
    const positions = nodes.map(node => {
        const marker = document.createComment('preview control position');
        node.before(marker); return marker;
    });
    const menu = document.createElement('details');
    menu.className = 'cs-preview-options';
    menu.innerHTML = '<summary class="cs-btn cs-btn-sm">Preview Options</summary><div><strong>Canvas</strong><span>Preview only; does not change OBS output</span><div class="cs-preview-canvas-slot"></div><strong>Playback</strong><span>Preview position &amp; speed</span><div class="cs-preview-playback-options"></div></div>';
    const popup = menu.querySelector('div'), playback = menu.querySelector('.cs-preview-playback-options');
    let active = false;
    function position() {
        if (!menu.open) return;
        const bounds = menu.querySelector('summary').getBoundingClientRect();
        popup.style.left = `${Math.max(8, Math.min(window.innerWidth - popup.offsetWidth - 8, bounds.right - popup.offsetWidth))}px`;
        popup.style.top = `${Math.max(8, bounds.top - popup.offsetHeight - 8)}px`;
    }
    function closeOutside(event) { if (!menu.contains(event.target)) menu.open = false; }
    function unlisten() {
        document.removeEventListener('pointerdown', closeOutside);
        window.removeEventListener('resize', position);
        window.removeEventListener('scroll', position, true);
    }
    menu.ontoggle = () => {
        unlisten();
        if (!menu.open || !active) return;
        position();
        document.addEventListener('pointerdown', closeOutside);
        window.addEventListener('resize', position);
        window.addEventListener('scroll', position, true);
    };
    menu.onkeydown = event => {
        if (event.key !== 'Escape') return;
        event.stopPropagation(); menu.open = false; menu.querySelector('summary').focus();
    };
    function sync(enabled) {
        if (enabled === active) return;
        active = enabled;
        if (enabled) {
            playback.append(...nodes); menu.querySelector('.cs-preview-canvas-slot').append(canvasOptions); transport.append(menu);
        } else {
            menu.open = false; unlisten();
            nodes.forEach((node, index) => positions[index].before(node));
            canvasMarker.before(canvasOptions); menu.remove();
        }
    }
    return { sync, close: () => { menu.open = false; }, position, destroy() {
        sync(false); unlisten(); positions.forEach(marker => marker.remove()); canvasMarker.remove();
    } };
}
