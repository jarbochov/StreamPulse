const STORAGE_KEY = 'sp_obs_layout_show_distances';
const SVG_NS = 'http://www.w3.org/2000/svg';
const SIDES = ['left', 'top', 'right', 'bottom'];
const round = value => Math.round(value * 10) / 10 || 0;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function measureCanvasDistances(rect, width, height, rotation = 0, alignment = 0, anchorX, anchorY) {
    const angle = rotation * Math.PI / 180;
    const halfWidth = (Math.abs(rect.width * Math.cos(angle)) + Math.abs(rect.height * Math.sin(angle))) / 2;
    const halfHeight = (Math.abs(rect.width * Math.sin(angle)) + Math.abs(rect.height * Math.cos(angle))) / 2;
    const ax = anchorX ?? (alignment & 1 ? 0 : alignment & 2 ? 1 : 0.5);
    const ay = anchorY ?? (alignment & 4 ? 0 : alignment & 8 ? 1 : 0.5);
    const dx = (0.5 - ax) * rect.width, dy = (0.5 - ay) * rect.height;
    const x = rect.left + ax * rect.width + dx * Math.cos(angle) - dy * Math.sin(angle);
    const y = rect.top + ay * rect.height + dx * Math.sin(angle) + dy * Math.cos(angle);
    const bounds = { left: x - halfWidth, top: y - halfHeight, right: x + halfWidth, bottom: y + halfHeight };
    return { left: round(bounds.left), top: round(bounds.top), right: round(width - bounds.right), bottom: round(height - bounds.bottom), bounds };
}

export function createCanvasDistances({ toggle, canvas, getCanvas, getSelection }) {
    let frame = null, root = null, svg = null, signature = '';
    const records = new Map();
    const listeners = new AbortController();
    const listen = (target, event, handler) => target.addEventListener(event, handler, { signal: listeners.signal });
    try { toggle.checked = localStorage.getItem(STORAGE_KEY) === '1'; } catch { /* Optional storage. */ }

    function cancel() {
        if (frame !== null) cancelAnimationFrame(frame);
        frame = null;
    }

    function mount() {
        if (!root) {
            root = document.createElement('div');
            root.className = 'ol-distance-guides';
            root.setAttribute('role', 'img');
            svg = document.createElementNS(SVG_NS, 'svg');
            svg.setAttribute('aria-hidden', 'true');
            root.appendChild(svg);
            for (const side of SIDES) {
                const path = document.createElementNS(SVG_NS, 'path');
                const label = document.createElement('span');
                label.className = 'ol-distance-label';
                label.dataset.edge = side;
                svg.appendChild(path);
                root.appendChild(label);
                records.set(side, { path, label });
            }
        }
        if (root.parentNode !== canvas) canvas.appendChild(root);
    }

    function draw() {
        frame = null;
        const selected = getSelection();
        if (!toggle.checked || document.hidden || !selected || canvas.closest('[hidden]')) {
            if (root) root.hidden = true;
            return;
        }
        const { width, height, scale } = getCanvas();
        if (!(width > 0 && height > 0 && scale > 0)) return;
        mount();
        root.hidden = false;
        const { rect, rotation = 0, alignment = 0, anchorX, anchorY } = selected;
        const next = [rect.left, rect.top, rect.width, rect.height, rotation, alignment, anchorX, anchorY, width, height, scale].join(':');
        if (signature === next) return;
        signature = next;
        const distances = measureCanvasDistances(rect, width, height, rotation, alignment, anchorX, anchorY);
        const w = width * scale, h = height * scale;
        svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
        const b = distances.bounds;
        const x = clamp((b.left + b.right) * scale / 2, 8, w - 8);
        const y = clamp((b.top + b.bottom) * scale / 2, 8, h - 8);
        const lines = {
            left: [0, y, clamp(b.left * scale, 0, w), y],
            right: [clamp(b.right * scale, 0, w), y, w, y],
            top: [x, 0, x, clamp(b.top * scale, 0, h)],
            bottom: [x, clamp(b.bottom * scale, 0, h), x, h]
        };
        const descriptions = [];
        const placed = [];
        for (const side of SIDES) {
            const { path, label } = records.get(side);
            const [x1, y1, x2, y2] = lines[side];
            const vertical = side === 'top' || side === 'bottom';
            const cap = vertical ? `M${x1 - 4},${y1}h8M${x2 - 4},${y2}h8` : `M${x1},${y1 - 4}v8M${x2},${y2 - 4}v8`;
            path.setAttribute('d', `M${x1},${y1}L${x2},${y2}${cap}`);
            path.classList.toggle('is-outside', distances[side] < 0);
            const text = `${side[0].toUpperCase() + side.slice(1)} ${distances[side]} px`;
            if (label.textContent !== text) label.textContent = text;
            label.dataset.distance = String(distances[side]);
            label.classList.toggle('is-outside', distances[side] < 0);
            const labelWidth = Math.min(w - 12, text.length * 7 + 14);
            const labelX = clamp((x1 + x2) / 2, labelWidth / 2 + 6, w - labelWidth / 2 - 6);
            const preferredY = clamp((y1 + y2) / 2, 13, h - 13);
            const overlaps = labelY => placed.some(other => Math.abs(labelX - other.x) < (labelWidth + other.width) / 2 + 4 && Math.abs(labelY - other.y) < 27);
            const candidates = [preferredY, ...placed.flatMap(other => [other.y + 28, other.y - 28])];
            const labelY = candidates.find(value => value >= 13 && value <= h - 13 && !overlaps(value)) ?? preferredY;
            placed.push({ x: labelX, y: labelY, width: labelWidth });
            label.style.width = `${labelWidth}px`;
            label.style.left = `${labelX}px`;
            label.style.top = `${labelY}px`;
            descriptions.push(text);
        }
        root.setAttribute('aria-label', `Selected source box distances to canvas edges. ${descriptions.join('. ')}. Negative values are outside the canvas.`);
    }

    function refresh() {
        if (!toggle.checked || document.hidden) {
            cancel();
            if (root) root.hidden = true;
            return;
        }
        if (root && root.parentNode !== canvas) canvas.appendChild(root);
        if (frame === null) frame = requestAnimationFrame(draw);
    }

    listen(toggle, 'change', () => {
        try { localStorage.setItem(STORAGE_KEY, toggle.checked ? '1' : '0'); } catch { /* Optional storage. */ }
        refresh();
    });
    listen(document, 'visibilitychange', refresh);
    listen(window, 'pageshow', refresh);
    listen(window, 'pagehide', event => {
        cancel();
        if (!event.persisted) { root?.remove(); listeners.abort(); }
    });
    return { refresh };
}
