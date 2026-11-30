const NS = 'http://www.w3.org/2000/svg';

export function createMotionPlayback({ duration, draw, onProgress, onPlaying }) {
    let frame = null;
    let percent = 0;
    let disposed = false;
    const listeners = new AbortController();
    function pause() {
        if (frame !== null) cancelAnimationFrame(frame);
        frame = null;
        onPlaying?.(false);
    }
    function seek(value) {
        pause();
        percent = Math.max(0, Math.min(100, Number(value) || 0));
        draw(percent);
        onProgress?.(percent);
    }
    function play() {
        if (disposed || document.hidden) return;
        if (frame !== null) { pause(); return; }
        const total = Math.max(0, duration());
        if (!total) { seek(100); return; }
        if (percent >= 100) percent = 0;
        const startedAt = performance.now() - total * percent / 100;
        onPlaying?.(true);
        const tick = now => {
            frame = null;
            if (disposed || document.hidden) { pause(); return; }
            percent = Math.min(100, (now - startedAt) / total * 100);
            draw(percent);
            onProgress?.(percent);
            if (percent < 100) frame = requestAnimationFrame(tick);
            else onPlaying?.(false);
        };
        frame = requestAnimationFrame(tick);
    }
    document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); }, { signal: listeners.signal });
    window.addEventListener('pagehide', pause, { signal: listeners.signal });
    return {
        play, pause, seek,
        get percent() { return percent; },
        get playing() { return frame !== null; },
        dispose() { pause(); disposed = true; listeners.abort(); }
    };
}

export function renderMotionPaths(canvas, { width, height, scale, paths, evaluatePath, owner = 'layout' }) {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'ol-path-svg');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.dataset.motionOwner = owner;
    const defs = document.createElementNS(NS, 'defs');
    defs.innerHTML = `<marker id="ol-${owner}-arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1 10 5 0 9z" fill="#f59e0b"/></marker>`;
    svg.appendChild(defs);
    const records = new Map();
    function element(tag, attributes) {
        const node = document.createElementNS(NS, tag);
        for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
        svg.appendChild(node);
        return node;
    }
    function ghost(path, rect, start) {
        const box = document.createElement('div');
        box.className = start ? 'ol-ghost-start-box' : 'ol-ghost-box';
        box.dataset.ghostId = String(path.id);
        box.dataset.motionOwner = owner;
        box.title = `${start ? 'From (A)' : 'To (B)'}: ${path.name}`;
        Object.assign(box.style, { left: `${rect.left * scale}px`, top: `${rect.top * scale}px`, width: `${Math.max(4, rect.width * scale)}px`, height: `${Math.max(4, rect.height * scale)}px` });
        if (!path.selected) box.style.opacity = '0.45';
        const label = document.createElement('span');
        label.className = start ? 'ol-ghost-start-label' : 'ol-ghost-label';
        label.textContent = `${start ? 'A' : 'B'}: ${path.name}`;
        box.appendChild(label);
        canvas.appendChild(box);
    }
    function updatePath(id, patch) {
        const record = records.get(id);
        if (!record) return;
        Object.assign(record.path, patch);
        const path = record.path;
        const points = [];
        for (let index = 0; index <= 40; index++) {
            const point = path.sample ? path.sample(index / 40) : evaluatePath(path.x0, path.y0, path.x1, path.y1, index / 40, path);
            points.push(`${point.x.toFixed(2)},${point.y.toFixed(2)}`);
        }
        const coordinates = points.join(' ');
        record.curve.setAttribute('points', coordinates);
        record.hit.setAttribute('points', coordinates);
        record.guide.setAttribute('points', [{ x: path.x0, y: path.y0 }, ...(path.pathType === 'custom' ? path.waypoints || [] : []), { x: path.x1, y: path.y1 }].map(point => `${point.x},${point.y}`).join(' '));
        record.guide.style.display = path.selected && path.pathType === 'custom' ? '' : 'none';
        const waypoints = path.pathType === 'custom' ? path.waypoints || [] : [];
        while (record.handles.length > waypoints.length) record.handles.pop().remove();
        waypoints.forEach((point, index) => {
            let handle = record.handles[index];
            if (!handle) {
                handle = document.createElement('button');
                handle.type = 'button';
                handle.className = `ol-cp-handle${path.selected ? '' : ' is-inactive'}`;
                handle.dataset.cpItemId = String(id);
                handle.dataset.cpSource = path.name;
                handle.dataset.cpIndex = String(index);
                handle.dataset.motionOwner = owner;
                handle.textContent = path.selected ? String(index + 1) : '';
                handle.title = `Drag waypoint ${index + 1}; double-click or right-click to remove`;
                handle.setAttribute('aria-label', `Waypoint ${index + 1} for ${path.name}; drag to move, Delete to remove`);
                canvas.appendChild(handle);
                record.handles.push(handle);
            }
            handle.style.left = `${point.x * scale}px`;
            handle.style.top = `${point.y * scale}px`;
        });
    }
    for (const path of paths) {
        if (path.showStart) ghost(path, path.from, true);
        ghost(path, path.to, false);
        if (path.drawPath === false) continue;
        const hit = element('polyline', { class: 'ol-curve-hit' });
        hit.dataset.curveSource = path.name;
        hit.dataset.curveItemId = String(path.id);
        hit.dataset.motionOwner = owner;
        const guide = element('polyline', { fill: 'none', stroke: 'rgba(245,158,11,0.42)', 'stroke-width': '2.5', 'stroke-dasharray': '6 6' });
        const curve = element('polyline', { fill: 'none', stroke: path.selected ? '#f59e0b' : 'rgba(56,189,248,0.6)', 'stroke-width': path.selected ? '5' : '3', 'stroke-dasharray': path.selected ? '14 8' : '8 8', 'marker-end': `url(#ol-${owner}-arrow)` });
        element('circle', { cx: path.x0, cy: path.y0, r: '7', fill: '#38bdf8' });
        element('circle', { cx: path.x1, cy: path.y1, r: '9', fill: '#f59e0b' });
        records.set(path.id, { path: { ...path }, hit, guide, curve, handles: [] });
    }
    canvas.appendChild(svg);
    for (const path of paths) if (records.has(path.id)) updatePath(path.id, {});
    return { updatePath };
}
