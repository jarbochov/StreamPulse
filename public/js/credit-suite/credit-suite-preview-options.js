export function mountPresentationPreviewOptions(transport) {
    const appearance = transport.querySelector('#cs-btn-guides').parentElement;
    const nodes = [transport.querySelector('#cs-btn-step-back'), transport.querySelector('#cs-btn-step-fwd'),
        transport.querySelector('#cs-playback-speed'), appearance];
    const positions = nodes.map(node => {
        const marker = document.createComment('preview control position');
        node.before(marker); return marker;
    });
    const menu = document.createElement('details');
    menu.className = 'cs-preview-options';
    menu.innerHTML = '<summary class="cs-btn cs-btn-sm">View &amp; Playback</summary><div><strong>Preview Options</strong><span>Playback position &amp; speed</span><div class="cs-preview-playback-options"></div><span>Guides &amp; backdrop</span></div>';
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
            playback.append(...nodes.slice(0, 3)); popup.append(appearance); transport.append(menu);
        } else {
            menu.open = false; unlisten();
            nodes.forEach((node, index) => positions[index].before(node)); menu.remove();
        }
    }
    return { sync, close: () => { menu.open = false; }, position, destroy() {
        sync(false); unlisten(); positions.forEach(marker => marker.remove());
    } };
}
