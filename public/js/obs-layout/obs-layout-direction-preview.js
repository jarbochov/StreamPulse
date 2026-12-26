import { ANCHOR_RATIOS, aspectSourceSize, evalLocalEasing, evalLocalPathPoint, positionalAxes } from './obs-layout-geometry.js';

const lerp = (a, b, t) => a + (b - a) * t;
const axes = bits => [bits & 1 ? 0 : bits & 2 ? 1 : 0.5, bits & 4 ? 0 : bits & 8 ? 1 : 0.5];
const anchor = (rect, pin) => {
    const [defaultX, defaultY] = axes(rect.alignment ?? 5);
    const ax = rect.anchorX ?? rect.ax ?? defaultX, ay = rect.anchorY ?? rect.ay ?? defaultY;
    const angle = (rect.rotation || 0) * Math.PI / 180;
    const dx = (pin[0] - ax) * rect.width, dy = (pin[1] - ay) * rect.height;
    return { x: rect.left + ax * rect.width + dx * Math.cos(angle) - dy * Math.sin(angle),
        y: rect.top + ay * rect.height + dx * Math.sin(angle) + dy * Math.cos(angle) };
};

export function createDirectionalPreview({ item, from, to, start, end, rule, moveMs, easing, path }) {
    const aCfg = from?.aspect || item.aspect || {}, bCfg = to.aspect;
    const a = aspectSourceSize(item, aCfg), b = aspectSourceSize(item, bCfg);
    if (!a || !b) return null;
    const aspectMs = rule.aspectDurationMs;
    const total = rule.order === 'together' ? Math.max(moveMs, aspectMs) : moveMs + aspectMs;
    const pin = ANCHOR_RATIOS[bCfg.anchor] || ANCHOR_RATIOS.c;
    const p0 = anchor(start, pin), p1 = anchor(end, pin);
    const pad = (item.borderPad || 0) * 2;
    const crop = (saved, key) => Number(saved?.transform?.[key] ?? item.transform?.[key]) || 0;
    const aw = a.width + pad - crop(from, 'cropLeft') - crop(from, 'cropRight');
    const ah = a.height + pad - crop(from, 'cropTop') - crop(from, 'cropBottom');
    const bw = b.width + pad - crop(to, 'cropLeft') - crop(to, 'cropRight');
    const bh = b.height + pad - crop(to, 'cropTop') - crop(to, 'cropBottom');
    return {
        duration: total,
        sample(elapsed) {
            const progress = (offset, duration) => elapsed < offset ? 0 : duration ? Math.min(1, (elapsed - offset) / duration) : 1;
            const aspectOffset = rule.order === 'move-aspect' ? moveMs : 0;
            const mt = progress(rule.order === 'aspect-move' ? aspectMs : 0, moveMs);
            const at = progress(aspectOffset, aspectMs);
            const m = mt === 1 ? 1 : evalLocalEasing(mt, easing);
            const t = at === 1 ? 1 : Math.max(0, Math.min(1, evalLocalEasing(at, easing)));
            let width = lerp(start.width, end.width, m), height = lerp(start.height, end.height, m);
            if (rule.order !== 'together') {
                const cw = Math.max(2, item.nativeWidth - lerp(aCfg.cropLeft || 0, bCfg.cropLeft || 0, t) - lerp(aCfg.cropRight || 0, bCfg.cropRight || 0, t));
                const ch = Math.max(2, item.nativeHeight - lerp(aCfg.cropTop || 0, bCfg.cropTop || 0, t) - lerp(aCfg.cropBottom || 0, bCfg.cropBottom || 0, t));
                const ratio = lerp(a.ratio, b.ratio, t);
                let sw = Math.round(ratio < cw / ch ? Math.max(2, ch * ratio) : cw);
                let sh = Math.round(ratio > cw / ch ? Math.max(2, cw / ratio) : ch);
                const activeRot = elapsed >= aspectOffset ? bCfg.rotation : aCfg.rotation;
                if (activeRot === 90 || activeRot === 270) [sw, sh] = [sh, sw];
                const cropX = lerp(crop(from, 'cropLeft') + crop(from, 'cropRight'), crop(to, 'cropLeft') + crop(to, 'cropRight'), m);
                const cropY = lerp(crop(from, 'cropTop') + crop(from, 'cropBottom'), crop(to, 'cropTop') + crop(to, 'cropBottom'), m);
                const bounds = (to.transform?.boundsType || item.transform?.boundsType || 'OBS_BOUNDS_NONE') !== 'OBS_BOUNDS_NONE';
                width = bounds ? lerp(start.width, end.width, m) : Math.max(1, sw + pad - cropX) * lerp(start.width / Math.max(1, aw), end.width / Math.max(1, bw), m);
                height = bounds ? lerp(start.height, end.height, m) : Math.max(1, sh + pad - cropY) * lerp(start.height / Math.max(1, ah), end.height / Math.max(1, bh), m);
            }
            const p = morphPoint(p0, p1, m, path);
            const rotation = lerp(start.rotation || 0, end.rotation || 0, m);
            const alignment = end.alignment ?? 5;
            const [ax, ay] = positionalAxes({ ...item.transform, ...to.transform,
                scaleX: lerp(from?.transform?.scaleX ?? item.transform?.scaleX ?? 1, to.transform?.scaleX ?? item.transform?.scaleX ?? 1, m),
                scaleY: lerp(from?.transform?.scaleY ?? item.transform?.scaleY ?? 1, to.transform?.scaleY ?? item.transform?.scaleY ?? 1, m)
            }, alignment);
            const dx = (pin[0] - ax) * width, dy = (pin[1] - ay) * height, angle = rotation * Math.PI / 180;
            return { left: p.x - dx * Math.cos(angle) + dy * Math.sin(angle) - ax * width,
                top: p.y - dx * Math.sin(angle) - dy * Math.cos(angle) - ay * height, width, height, rotation, alignment,
                anchorX: ax, anchorY: ay, opacity: 1 };
        }
    };
}

function morphPoint(a, b, t, path) {
    return evalLocalPathPoint(a.x, a.y, b.x, b.y, t, path);
}
