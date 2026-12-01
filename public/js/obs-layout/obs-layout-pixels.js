export function snapCanvasRect(rect, mode = 'move', minimum = 16) {
    const result = { ...rect };
    const pixel = value => Math.round(value) || 0;
    if (mode === 'move') {
        result.left = pixel(rect.left);
        result.top = pixel(rect.top);
        return result;
    }
    if (mode.includes('e') || mode.includes('w')) {
        let left = pixel(rect.left), right = pixel(rect.left + rect.width);
        if (mode.includes('w')) left = Math.min(left, right - minimum);
        else right = Math.max(right, left + minimum);
        result.left = left;
        result.width = right - left;
    }
    if (mode.includes('n') || mode.includes('s')) {
        let top = pixel(rect.top), bottom = pixel(rect.top + rect.height);
        if (mode.includes('n')) top = Math.min(top, bottom - minimum);
        else bottom = Math.max(bottom, top + minimum);
        result.top = top;
        result.height = bottom - top;
    }
    return result;
}

export function resizeRectProportionally(orig, dx, dy, mode, minimum = 16) {
    const ow = Math.max(1, Number(orig.width) || 1);
    const oh = Math.max(1, Number(orig.height) || 1);
    const ratio = ow / oh;
    const minScale = Math.max(minimum / ow, minimum / oh);
    const hasX = mode.includes('e') || mode.includes('w');
    const hasY = mode.includes('n') || mode.includes('s');

    let scale;
    if (hasX && hasY) {
        const rawW = mode.includes('e') ? ow + dx : ow - dx;
        const rawH = mode.includes('s') ? oh + dy : oh - dy;
        const scaleW = rawW / ow;
        const scaleH = rawH / oh;
        scale = Math.abs(scaleW - 1) >= Math.abs(scaleH - 1) ? scaleW : scaleH;
    } else if (hasX) {
        const rawW = mode.includes('e') ? ow + dx : ow - dx;
        scale = rawW / ow;
    } else {
        const rawH = mode.includes('s') ? oh + dy : oh - dy;
        scale = rawH / oh;
    }
    scale = Math.max(minScale, scale);

    const width = ow * scale;
    const height = width / ratio;
    const next = { ...orig, width, height };

    if (mode.includes('w')) next.left = orig.left + (ow - width);
    else if (mode.includes('e')) next.left = orig.left;
    else next.left = orig.left + (ow - width) / 2;

    if (mode.includes('n')) next.top = orig.top + (oh - height);
    else if (mode.includes('s')) next.top = orig.top;
    else next.top = orig.top + (oh - height) / 2;

    return next;
}

export function snapProportionalRect(orig, rect, mode, snappedAxes = {}, minimum = 16) {
    const ow = Math.max(1, Number(orig.width) || 1);
    const oh = Math.max(1, Number(orig.height) || 1);
    const ratio = ow / oh;
    const minW = Math.max(minimum, Math.ceil(minimum * ratio));
    const minH = Math.max(minimum, Math.ceil(minimum / ratio));

    let width = Math.max(minW, Math.round(rect.width) || minW);
    let height = Math.max(minH, Math.round(rect.height) || minH);

    if (snappedAxes.h && !snappedAxes.v) {
        width = Math.max(minW, Math.round(height * ratio));
    } else {
        height = Math.max(minH, Math.round(width / ratio));
    }

    const pixel = value => Math.round(value) || 0;
    const out = { ...rect, width, height };

    if (mode.includes('w')) out.left = pixel(orig.left + ow) - width;
    else if (mode.includes('e')) out.left = pixel(orig.left);
    else out.left = pixel(orig.left + (ow - width) / 2);

    if (mode.includes('n')) out.top = pixel(orig.top + oh) - height;
    else if (mode.includes('s')) out.top = pixel(orig.top);
    else out.top = pixel(orig.top + (oh - height) / 2);

    return out;
}
