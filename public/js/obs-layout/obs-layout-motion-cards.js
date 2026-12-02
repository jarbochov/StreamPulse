const STORAGE_KEY = 'sp_obs_layout_motion_cards';

const SHOW_HIDE_LABELS = {
    none: 'None',
    fade_transition: 'Fade',
    slide_transition: 'Slide',
    canvas_slide: 'Canvas slide',
    swipe_transition: 'Swipe',
    fade_to_color_transition: 'Fade to color',
    wipe_transition: 'Luma wipe',
    cut_transition: 'Cut'
};

const LAYOUT_LABELS = { move: 'Move', fade: 'Fade', 'move-fade': 'Move + Fade', cut: 'Cut' };

function readOpenState() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {}; } catch { return {}; }
}

export function showHideSummary(kind, durationMs) {
    const label = SHOW_HIDE_LABELS[kind] || SHOW_HIDE_LABELS.none;
    if (!kind || kind === 'none' || kind === 'cut_transition') return label;
    return `${label} · ${Math.max(0, Number(durationMs) || 0)}ms`;
}

export function layoutTimingSummary(type, durationMs) {
    const label = LAYOUT_LABELS[type] || LAYOUT_LABELS.move;
    return type === 'cut' ? label : `${label} · ${Math.max(0, Number(durationMs) || 0)}ms`;
}

// Collapsible Motion-tab cards with live summary pills and remembered open state.
export function createMotionCards({ $ }) {
    const cards = [...document.querySelectorAll('[data-motion-card]')];
    const openState = readOpenState();
    for (const card of cards) {
        const key = card.dataset.motionCard;
        if (typeof openState[key] === 'boolean') card.open = openState[key];
        card.addEventListener('toggle', () => {
            openState[key] = card.open;
            try { localStorage.setItem(STORAGE_KEY, JSON.stringify(openState)); } catch { /* ignore */ }
        });
    }

    const setText = (id, text) => {
        const el = $(id);
        if (el && el.textContent !== text) el.textContent = text;
    };

    function refresh() {
        setText('ol-layout-timing-summary', layoutTimingSummary($('ol-trans-type')?.value, $('ol-trans-dur')?.value));
        setText('ol-show-tr-summary', showHideSummary($('ol-show-tr-kind')?.value, $('ol-show-tr-dur')?.value));
        setText('ol-hide-tr-summary', showHideSummary($('ol-hide-tr-kind')?.value, $('ol-hide-tr-dur')?.value));
    }

    for (const id of ['ol-trans-type', 'ol-trans-dur', 'ol-show-tr-kind', 'ol-show-tr-dur', 'ol-hide-tr-kind', 'ol-hide-tr-dur']) {
        $(id)?.addEventListener('input', refresh);
        $(id)?.addEventListener('change', refresh);
    }
    refresh();
    return { refresh };
}
