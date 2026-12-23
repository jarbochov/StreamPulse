const ORDERS = ['together', 'aspect-move', 'move-aspect'];

function normalizeLayoutTransitions(raw, id) {
    if (raw == null) return [];
    if (!Array.isArray(raw) || raw.length > 99) throw new Error('Layout transitions must be an array of at most 99 directions');
    const seen = new Set();
    return raw.map(rule => {
        const fromLayoutId = rule?.fromLayoutId;
        if (typeof fromLayoutId !== 'string' || !/^[a-z0-9_-]{1,60}$/i.test(fromLayoutId)
            || fromLayoutId === id || seen.has(fromLayoutId)) throw new Error('Select unique layout transition origins different from the destination');
        if (!ORDERS.includes(rule.order)) throw new Error('Layout order must be together, aspect-move or move-aspect');
        const aspectDurationMs = Number(rule.aspectDurationMs ?? 450);
        if (!Number.isFinite(aspectDurationMs) || aspectDurationMs < 0 || aspectDurationMs > 3000) throw new Error('Aspect duration must be between 0 and 3000ms');
        seen.add(fromLayoutId);
        return { fromLayoutId, order: rule.order, aspectDurationMs };
    });
}

function validateLayoutTransitions(layout, layouts) {
    for (const rule of layout.transitions) {
        const origin = layouts.find(item => item.id === rule.fromLayoutId);
        if (!origin || origin.sceneName !== layout.sceneName) throw new Error('Transition origin must be another saved layout in the same scene');
    }
}

function readLayoutTransitions(raw, id) {
    const rules = [], seen = new Set();
    for (const rule of (Array.isArray(raw) ? raw.slice(0, 99) : [])) {
        try {
            const [value] = normalizeLayoutTransitions([rule], id);
            if (!seen.has(value.fromLayoutId)) rules.push(value);
            seen.add(value.fromLayoutId);
        } catch { /* Invalid persisted rules must not discard unrelated layout data. */ }
    }
    return rules;
}

function pruneLayoutTransitions(layouts) {
    for (const layout of layouts) layout.transitions = (layout.transitions || []).filter(rule =>
        layouts.some(origin => origin.id === rule.fromLayoutId && origin.id !== layout.id && origin.sceneName === layout.sceneName));
}

module.exports = { ORDERS, normalizeLayoutTransitions, readLayoutTransitions, validateLayoutTransitions, pruneLayoutTransitions };
