export const ANCHOR_RATIOS = {
    tl: [0, 0], tc: [0.5, 0], tr: [1, 0],
    ml: [0, 0.5], c: [0.5, 0.5], mr: [1, 0.5],
    bl: [0, 1], bc: [0.5, 1], br: [1, 1]
};

export const WRITABLE_TRANSFORM_FIELDS = [
    'positionX', 'positionY', 'scaleX', 'scaleY', 'rotation', 'alignment',
    'boundsType', 'boundsAlignment', 'boundsWidth', 'boundsHeight', 'cropToBounds',
    'cropLeft', 'cropRight', 'cropTop', 'cropBottom'
];

const FITTED_BOUNDS = new Set(['OBS_BOUNDS_SCALE_INNER', 'OBS_BOUNDS_SCALE_OUTER', 'OBS_BOUNDS_SCALE_TO_WIDTH', 'OBS_BOUNDS_SCALE_TO_HEIGHT', 'OBS_BOUNDS_MAX_ONLY']);

/** Rendered image rectangle inside an OBS bounding box, or null when the image fills the box. */
export function computeContentRect(item, rect = item?.rect) {
    const tx = item?.transform || {};
    const type = String(tx.boundsType || 'OBS_BOUNDS_NONE');
    if (!rect || !FITTED_BOUNDS.has(type) || !(Number(tx.boundsWidth) > 0) || !(Number(tx.boundsHeight) > 0)) return null;
    const cw = Math.max(1, (Number(tx.sourceWidth) || 0) - (Number(tx.cropLeft) || 0) - (Number(tx.cropRight) || 0));
    const ch = Math.max(1, (Number(tx.sourceHeight) || 0) - (Number(tx.cropTop) || 0) - (Number(tx.cropBottom) || 0));
    if (!(Number(tx.sourceWidth) > 0) || !(Number(tx.sourceHeight) > 0)) return null;
    const bw = Math.max(1, rect.width);
    const bh = Math.max(1, rect.height);
    let s;
    if (type === 'OBS_BOUNDS_SCALE_OUTER') s = Math.max(bw / cw, bh / ch);
    else if (type === 'OBS_BOUNDS_SCALE_TO_WIDTH') s = bw / cw;
    else if (type === 'OBS_BOUNDS_SCALE_TO_HEIGHT') s = bh / ch;
    else if (type === 'OBS_BOUNDS_MAX_ONLY') s = Math.min(1, bw / cw, bh / ch);
    else s = Math.min(bw / cw, bh / ch);
    const width = cw * s;
    const height = ch * s;
    if (Math.abs(width - bw) < 0.5 && Math.abs(height - bh) < 0.5) return null;
    const bits = Number(tx.boundsAlignment) || 0;
    const ax = (bits & 1) ? 0 : (bits & 2) ? 1 : 0.5;
    const ay = (bits & 4) ? 0 : (bits & 8) ? 1 : 0.5;
    return { left: rect.left + ax * (bw - width), top: rect.top + ay * (bh - height), width, height };
}

export function computeScaledBorderBoxes(item, rect = item?.rect) {
    const baseRect = item?._borderBaseRect || item?._origRect;
    if (!item?.hasBorderFilter || !item.borderOuterRect || !baseRect) {
        return { outer: null, content: null };
    }
    // Fitted bounds keep the image's aspect, so the border follows the image rather than stretching with the box.
    const orig = computeContentRect(item, baseRect) || baseRect;
    const target = computeContentRect(item, rect) || rect;
    const rx = target.width / Math.max(1, orig.width);
    const ry = target.height / Math.max(1, orig.height);
    const mapBox = b => ({
        left: target.left + (b.left - orig.left) * rx,
        top: target.top + (b.top - orig.top) * ry,
        width: Math.max(2, b.width * rx),
        height: Math.max(2, b.height * ry)
    });
    return {
        outer: mapBox(item.borderOuterRect),
        content: item.contentRect ? mapBox(item.contentRect) : null
    };
}

export function getEffectiveSnapBox(item, rect) {
    const boxes = computeScaledBorderBoxes(item, rect);
    if (boxes.outer) {
        return {
            left: boxes.outer.left,
            top: boxes.outer.top,
            right: boxes.outer.left + boxes.outer.width,
            bottom: boxes.outer.top + boxes.outer.height,
            insetLeft: boxes.outer.left - rect.left,
            insetTop: boxes.outer.top - rect.top,
            insetRight: (rect.left + rect.width) - (boxes.outer.left + boxes.outer.width),
            insetBottom: (rect.top + rect.height) - (boxes.outer.top + boxes.outer.height)
        };
    }
    return {
        left: rect.left,
        top: rect.top,
        right: rect.left + rect.width,
        bottom: rect.top + rect.height,
        insetLeft: 0,
        insetTop: 0,
        insetRight: 0,
        insetBottom: 0
    };
}

export function rectToObsPatch(item, rect) {
    const tx = item.transform || {};
    const sw = Math.max(1, Number(tx.sourceWidth) || 1920);
    const sh = Math.max(1, Number(tx.sourceHeight) || 1080);
    const effW = Math.max(1, sw - (Number(tx.cropLeft) || 0) - (Number(tx.cropRight) || 0));
    const effH = Math.max(1, sh - (Number(tx.cropTop) || 0) - (Number(tx.cropBottom) || 0));
    const bits = Number.isFinite(Number(tx.alignment)) ? Number(tx.alignment) : 5;
    const ax = (bits & 1) ? 0 : (bits & 2) ? 1 : 0.5;
    const ay = (bits & 4) ? 0 : (bits & 8) ? 1 : 0.5;
    const hasBounds = String(tx.boundsType || 'OBS_BOUNDS_NONE') !== 'OBS_BOUNDS_NONE' && Number(tx.boundsWidth) > 0 && Number(tx.boundsHeight) > 0;
    const patch = {
        positionX: Number((rect.left + ax * rect.width).toFixed(3)),
        positionY: Number((rect.top + ay * rect.height).toFixed(3))
    };
    if (hasBounds) {
        patch.boundsWidth = Number(Math.max(8, rect.width).toFixed(3));
        patch.boundsHeight = Number(Math.max(8, rect.height).toFixed(3));
    } else {
        const signX = (Number(tx.scaleX) || 1) < 0 ? -1 : 1;
        const signY = (Number(tx.scaleY) || 1) < 0 ? -1 : 1;
        patch.scaleX = signX * (rect.width / effW);
        patch.scaleY = signY * (rect.height / effH);
    }
    if (Number.isFinite(Number(rect.rotation))) {
        patch.rotation = Number(Number(rect.rotation).toFixed(2));
    }
    return patch;
}

export function getStagedWritableTransform(item) {
    const transform = Object.fromEntries(WRITABLE_TRANSFORM_FIELDS
        .filter(key => item.transform?.[key] !== undefined)
        .map(key => [key, item.transform[key]]));
    const original = item._origRect;
    const rect = item.rect;
    if (!original || !rect) return transform;
    const moved = rect.left !== original.left || rect.top !== original.top;
    const resized = rect.width !== original.width || rect.height !== original.height;
    if (moved || resized) {
        const patch = rectToObsPatch(item, rect);
        transform.positionX = patch.positionX;
        transform.positionY = patch.positionY;
        if (resized) {
            for (const key of ['scaleX', 'scaleY', 'boundsWidth', 'boundsHeight']) {
                if (patch[key] !== undefined) transform[key] = patch[key];
            }
        }
    }
    return transform;
}

export function evalLocalEasing(t, easing = 'ease-in-out') {
    const x = Math.min(1, Math.max(0, Number(t) || 0));
    if (easing === 'linear') return x;
    if (easing === 'ease-in') return x * x * x;
    if (easing === 'ease-out') return 1 - Math.pow(1 - x, 3);
    if (easing === 'overshoot') {
        const c1 = 1.70158;
        const c3 = c1 + 1;
        return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
    }
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function evalLocalPathPoint(x0, y0, x1, y1, t, { pathType = 'direct', pathCurve = 0.28, waypoints = null } = {}) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (pathType === 'direct' || dist < 1) return { x: x0 + dx * t, y: y0 + dy * t };
    if (pathType === 'elbow-hv' || pathType === 'elbow-vh') {
        const ax = Math.abs(dx);
        const ay = Math.abs(dy);
        const total = Math.max(1, ax + ay);
        const ct = Math.min(1, Math.max(0, t));
        if (pathType === 'elbow-hv') {
            const split = ax / total;
            if (split <= 0.001) return { x: x1, y: y0 + dy * ct };
            if (split >= 0.999) return { x: x0 + dx * ct, y: y1 };
            if (ct <= split) return { x: x0 + dx * (ct / split), y: y0 };
            return { x: x1, y: y0 + dy * ((ct - split) / (1 - split)) };
        }
        const split = ay / total;
        if (split <= 0.001) return { x: x0 + dx * ct, y: y1 };
        if (split >= 0.999) return { x: x1, y: y0 + dy * ct };
        if (ct <= split) return { x: x0, y: y0 + dy * (ct / split) };
        return { x: x0 + dx * ((ct - split) / (1 - split)), y: y1 };
    }
    if (pathType === 'arc-up' || pathType === 'arc-down') {
        const dir = pathType === 'arc-up' ? -1 : 1;
        const midX = (x0 + x1) * 0.5;
        const midY = (y0 + y1) * 0.5 + dir * Math.max(40, dist * Math.abs(pathCurve));
        const u = 1 - t;
        return { x: u * u * x0 + 2 * u * t * midX + t * t * x1, y: u * u * y0 + 2 * u * t * midY + t * t * y1 };
    }
    if (pathType === 's-curve') {
        const off = Math.max(40, dist * Math.abs(pathCurve));
        const c1x = x0 + dx * 0.35;
        const c1y = y0 - off;
        const c2x = x0 + dx * 0.65;
        const c2y = y1 + off;
        const u = 1 - t;
        return {
            x: u * u * u * x0 + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x1,
            y: u * u * u * y0 + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y1
        };
    }
    if (pathType === 'custom' && Array.isArray(waypoints) && waypoints.length) {
        let work = [{ x: x0, y: y0 }, ...waypoints, { x: x1, y: y1 }];
        while (work.length > 1) {
            const next = [];
            for (let i = 0; i < work.length - 1; i++) {
                next.push({
                    x: work[i].x + (work[i + 1].x - work[i].x) * t,
                    y: work[i].y + (work[i + 1].y - work[i].y) * t
                });
            }
            work = next;
        }
        return work[0];
    }
    return { x: x0 + dx * t, y: y0 + dy * t };
}

export function getSavedItemTargetRect(curItem, savedItem) {
    const t = savedItem?.transform || {};
    const tx = curItem.transform || {};
    const sw = Math.max(1, Number(tx.sourceWidth) || 1920);
    const sh = Math.max(1, Number(tx.sourceHeight) || 1080);
    const effW = Math.max(1, sw - (Number(t.cropLeft ?? tx.cropLeft) || 0) - (Number(t.cropRight ?? tx.cropRight) || 0));
    const effH = Math.max(1, sh - (Number(t.cropTop ?? tx.cropTop) || 0) - (Number(t.cropBottom ?? tx.cropBottom) || 0));
    const hasBounds = String(t.boundsType || tx.boundsType || 'OBS_BOUNDS_NONE') !== 'OBS_BOUNDS_NONE' && Number(t.boundsWidth) > 0 && Number(t.boundsHeight) > 0;
    const width = hasBounds
        ? Number(t.boundsWidth)
        : (Number.isFinite(Number(t.scaleX)) ? Math.abs(Number(t.scaleX)) * effW : curItem.rect.width);
    const height = hasBounds
        ? Number(t.boundsHeight)
        : (Number.isFinite(Number(t.scaleY)) ? Math.abs(Number(t.scaleY)) * effH : curItem.rect.height);
    const bits = Number.isFinite(Number(t.alignment ?? tx.alignment)) ? Number(t.alignment ?? tx.alignment) : 5;
    const ax = (bits & 1) ? 0 : (bits & 2) ? 1 : 0.5;
    const ay = (bits & 4) ? 0 : (bits & 8) ? 1 : 0.5;
    const left = (Number.isFinite(Number(t.positionX)) ? Number(t.positionX) : curItem.rect.left + ax * curItem.rect.width) - ax * width;
    const top = (Number.isFinite(Number(t.positionY)) ? Number(t.positionY) : curItem.rect.top + ay * curItem.rect.height) - ay * height;
    return { left, top, width, height };
}

export function findNearest(val, targets, tol = 10) {
    let best = null;
    let bestDist = tol;
    for (const t of targets) {
        const d = Math.abs(val - t);
        if (d <= bestDist) {
            bestDist = d;
            best = t;
        }
    }
    return best;
}

export function collectSnapTargets({ items, excludeItemId, baseWidth, baseHeight, isVisible }) {
    const xTargets = [0, baseWidth / 3, baseWidth / 2, (baseWidth * 2) / 3, baseWidth];
    const yTargets = [0, baseHeight / 3, baseHeight / 2, (baseHeight * 2) / 3, baseHeight];
    for (const other of items) {
        if (other.sceneItemId === excludeItemId || !other.visible || !isVisible(other)) continue;
        const box = getEffectiveSnapBox(other, other.rect);
        xTargets.push(box.left, (box.left + box.right) / 2, box.right);
        yTargets.push(box.top, (box.top + box.bottom) / 2, box.bottom);
    }
    return { xTargets, yTargets };
}

export function computeSnapRect({ rect, item, enabled, items, baseWidth, baseHeight, isVisible }) {
    if (!enabled) return { left: rect.left, top: rect.top, guides: [] };
    const { xTargets, yTargets } = collectSnapTargets({ items, excludeItemId: item.sceneItemId, baseWidth, baseHeight, isVisible });
    const guides = [];
    let left = rect.left;
    let top = rect.top;

    const eff = getEffectiveSnapBox(item, rect);
    const xChecks = [
        { val: eff.left, apply: t => { left = t - eff.insetLeft; } },
        { val: (eff.left + eff.right) / 2, apply: t => { left = t - (eff.insetLeft + (eff.right - eff.left) / 2); } },
        { val: eff.right, apply: t => { left = t + eff.insetRight - rect.width; } }
    ];
    for (const c of xChecks) {
        const hit = findNearest(c.val, xTargets);
        if (hit !== null) {
            c.apply(hit);
            guides.push({ axis: 'v', pos: hit });
            break;
        }
    }

    const yChecks = [
        { val: eff.top, apply: t => { top = t - eff.insetTop; } },
        { val: (eff.top + eff.bottom) / 2, apply: t => { top = t - (eff.insetTop + (eff.bottom - eff.top) / 2); } },
        { val: eff.bottom, apply: t => { top = t + eff.insetBottom - rect.height; } }
    ];
    for (const c of yChecks) {
        const hit = findNearest(c.val, yTargets);
        if (hit !== null) {
            c.apply(hit);
            guides.push({ axis: 'h', pos: hit });
            break;
        }
    }

    return { left, top, guides };
}

// Fitted bounds re-center the image as the box resizes, so the visible border edge does not
// track the dragged box edge 1:1. Solve for the box size that puts that edge on the target.
function solveResizeEdge(item, rect, side, target, size, apply) {
    const edgeAt = value => getEffectiveSnapBox(item, apply(rect, value))[side];
    let a = size;
    let fa = edgeAt(a) - target;
    let b = size + 1;
    for (let i = 0; i < 8 && Math.abs(fa) > 0.01; i++) {
        const fb = edgeAt(b) - target;
        const slope = (fb - fa) / (b - a);
        if (!Number.isFinite(slope) || Math.abs(slope) < 1e-6) break;
        [a, fa] = [b, fb];
        b = Math.max(16, a - fa / slope);
    }
    return Math.abs(fa) <= 0.5 ? apply(rect, a) : null;
}

export function computeResizeSnapRect({ rect, mode, item, enabled, items, baseWidth, baseHeight, isVisible, proportional = false }) {
    if (!enabled) return { rect, guides: [] };
    const { xTargets, yTargets } = collectSnapTargets({ items, excludeItemId: item.sceneItemId, baseWidth, baseHeight, isVisible });
    const guides = [];
    let out = { ...rect };
    const ratio = Math.max(1e-6, rect.width) / Math.max(1e-6, rect.height);
    const right = rect.left + rect.width;
    const bottom = rect.top + rect.height;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const place = (r, width, height) => {
        const next = { ...r, width, height };
        if (mode.includes('w')) next.left = right - width;
        else if (mode.includes('e')) next.left = rect.left;
        else if (proportional) next.left = cx - width / 2;
        if (mode.includes('n')) next.top = bottom - height;
        else if (mode.includes('s')) next.top = rect.top;
        else if (proportional) next.top = cy - height / 2;
        return next;
    };
    const byWidth = (r, w) => place(r, w, proportional ? w / ratio : r.height);
    const byHeight = (r, h) => place(r, proportional ? h * ratio : r.width, h);

    const xSide = mode.includes('e') ? 'right' : mode.includes('w') ? 'left' : null;
    const ySide = mode.includes('s') ? 'bottom' : mode.includes('n') ? 'top' : null;
    if (xSide) {
        const hit = findNearest(getEffectiveSnapBox(item, out)[xSide], xTargets);
        const solved = hit === null ? null : solveResizeEdge(item, out, xSide, hit, out.width, byWidth);
        if (solved) {
            out = solved;
            guides.push({ axis: 'v', pos: hit });
        }
    }
    if (ySide && !(proportional && guides.length)) {
        const hit = findNearest(getEffectiveSnapBox(item, out)[ySide], yTargets);
        const solved = hit === null ? null : solveResizeEdge(item, out, ySide, hit, out.height, byHeight);
        if (solved) {
            out = solved;
            guides.push({ axis: 'h', pos: hit });
        }
    }
    return { rect: out, guides };
}
