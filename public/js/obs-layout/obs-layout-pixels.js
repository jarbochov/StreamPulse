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
