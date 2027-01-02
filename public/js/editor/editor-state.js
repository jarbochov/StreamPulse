/**
 * StreamPulse Custom Overlay Editor — Core State & Model Management
 */

export const $ = id => document.getElementById(id);

export const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
export const initialId = params.get('id') || '';

export const LIMITS = { canvasW: [1, 3840], canvasH: [1, 2160], elementW: [10, 3840], elementH: [10, 2160] };
export const MIN_SIZE = 20;

const svg = path => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;

export const TYPE_META = {
    text: { label: 'Text', icon: svg('<path d="M2.5 4h11M8 4v9M5.5 13h5"/>') },
    'random-text': { label: 'Random Text', icon: svg('<path d="M2.5 7.5A5.5 5.5 0 0112.5 4M13.5 8.5A5.5 5.5 0 013.5 12"/><path d="M10 4h2.5V1.5M6 12H3.5v2.5"/><path d="M6.5 7h3M8 7v4"/>') },
    markdown: { label: 'Markdown', icon: svg('<rect x="2" y="2.5" width="12" height="11" rx="1.5"/><path d="M4.5 9.5V6.5l1.5 2 1.5-2v3M10 6.5v3M8.7 8.2l1.3 1.3 1.3-1.3"/>') },
    image: { label: 'Image', icon: svg('<rect x="2" y="2.5" width="12" height="11" rx="1.5"/><circle cx="5.5" cy="5.5" r="1.2" fill="currentColor"/><path d="M14 11l-3.5-3.5-5 5M8.5 8.5l1.5-1.5 3 3"/>') },
    video: { label: 'Video', icon: svg('<rect x="2" y="3" width="12" height="10" rx="1.5"/><polygon points="6.5 5.5 10.5 8 6.5 10.5" fill="currentColor"/>') },
    embed: { label: 'Webpage', icon: svg('<rect x="2" y="2.5" width="12" height="11" rx="1.5"/><path d="M2 6h12M4.5 4.25h.01M6.5 4.25h.01"/>') },
    qr: { label: 'QR Code', icon: svg('<rect x="2.5" y="2.5" width="4.5" height="4.5" rx=".5"/><rect x="9" y="2.5" width="4.5" height="4.5" rx=".5"/><rect x="2.5" y="9" width="4.5" height="4.5" rx=".5"/><rect x="9.5" y="9.5" width="1.5" height="1.5" fill="currentColor"/><rect x="12" y="12" width="1.5" height="1.5" fill="currentColor"/><rect x="12" y="9.5" width="1.5" height="1.5" fill="currentColor"/>') },
    icon: { label: 'Icon', icon: svg('<polygon points="8 2 9.8 5.8 14 6.4 11 9.3 11.7 13.5 8 11.5 4.3 13.5 5 9.3 2 6.4 6.2 5.8"/>') },
    shape: { label: 'Shape', icon: svg('<rect x="2" y="5.5" width="7" height="7" rx="1"/><circle cx="10" cy="6" r="3.5"/>') },
    cutout: { label: 'Cutout', icon: svg('<rect x="2" y="2" width="12" height="12" rx="2"/><rect x="5" y="5" width="6" height="6" rx="1" stroke-dasharray="2 1.5"/>') },
    progress: { label: 'Progress', icon: svg('<rect x="2" y="6" width="12" height="4" rx="2"/><path d="M2 8h6" stroke-width="2.5"/><circle cx="8" cy="8" r="1.5" fill="currentColor"/>') },
    poll: { label: 'Poll', icon: svg('<path d="M2 4h12M2 8h8M2 12h4"/>') },
    'data-display': { label: 'Saved Display', icon: svg('<rect x="2" y="2" width="12" height="12" rx="1"/><path d="M6 2v12M10 2v12M2 6h12M2 10h12"/>') },
    'game-list': { label: 'Game List', icon: svg('<path d="M4 5h8a3 3 0 013 3v3a2 2 0 01-2 2h-1l-2-2H6l-2 2H3a2 2 0 01-2-2V8a3 3 0 013-3z"/><path d="M4 8.5h3M5.5 7v3"/><circle cx="11.5" cy="8" r=".7" fill="currentColor"/><circle cx="13" cy="9.5" r=".7" fill="currentColor"/>') },
    alert: { label: 'Alert Box', icon: svg('<path d="M8 2a3 3 0 00-3 3v2.5L3.5 10v1h9v-1L11 7.5V5a3 3 0 00-3-3zM6.5 12.5a1.5 1.5 0 003 0"/>') },
    'speaker-badge': { label: 'Speaker Badge', icon: svg('<rect x="3" y="1" width="10" height="14" rx="2"/><circle cx="8" cy="5" r="2"/><path d="M5 11c0-1.5 1.5-2.5 3-2.5s3 1 3 2.5"/><path d="M1 5v6M15 5v6"/>') },
    slideshow: { label: 'Slideshow', icon: svg('<rect x="4.5" y="2" width="9.5" height="9.5" rx="1.5"/><path d="M2 5.5v7A1.5 1.5 0 003.5 14h7"/><path d="M7 7.5l2 2 1.5-1.5 2 2"/>') },
    pattern: { label: 'Pattern Tile', icon: svg('<rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="9" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="9" y="9" width="4.5" height="4.5" rx="1"/><rect x="2.5" y="9" width="4.5" height="4.5" rx="1"/>') },
    'procedural-pattern': { label: 'Background Pattern', icon: svg('<path d="M2 5.5l3-2.5 3 2.5 3-2.5 3 2.5"/><path d="M2 10.5l3-2.5 3 2.5 3-2.5 3 2.5"/><circle cx="5" cy="8" r="1" fill="currentColor"/><circle cx="11" cy="8" r="1" fill="currentColor"/>') },
};

export const TEXT_TYPES = new Set(['text', 'random-text', 'markdown']);
export const FILL_TEXT_TYPES = new Set([...TEXT_TYPES, 'game-list']);
export const hasText = el => TEXT_TYPES.has(el.type) || el.type === 'progress' || el.type === 'game-list' || el.type === 'alert' || el.type === 'poll' || el.type === 'speaker-badge';
export const hasRichTextEffects = el => FILL_TEXT_TYPES.has(el.type) || el.type === 'alert';
export const isLine = el => el.type === 'shape' && el.style?.shape === 'line';

export const CANVAS_PRESETS = [
    ['1920x1080', 'Full HD 1920 × 1080'],
    ['1280x720', 'HD 1280 × 720'],
    ['2560x1440', 'QHD 2560 × 1440'],
    ['3840x2160', '4K 3840 × 2160'],
    ['1080x1920', 'Portrait 1080 × 1920'],
    ['1080x1080', 'Square 1080 × 1080']
];

export const SYSTEM_FONTS = [
    ['sans-serif', 'System sans-serif'],
    ['Arial, sans-serif', 'Arial'],
    ['Helvetica, sans-serif', 'Helvetica'],
    ['Georgia, serif', 'Georgia'],
    ['Impact, sans-serif', 'Impact'],
    ['monospace', 'Monospace'],
    ["'Courier New', monospace", 'Courier New'],
    ["'Trebuchet MS', sans-serif", 'Trebuchet MS']
];

export const SERIF_FONTS = new Set(['Merriweather', 'Playfair Display']);
export const MONO_FONTS = new Set(['Fira Code', 'Silkscreen']);

const shared = window.OverlayShared || {};
export const GOOGLE_FONT_OPTIONS = (shared.GOOGLE_FONTS || []).map(name => [
    `'${name}', ${SERIF_FONTS.has(name) ? 'serif' : MONO_FONTS.has(name) ? 'monospace' : 'sans-serif'}`,
    name
]);

export const ALERT_TRIGGER_LABELS = {
    follow: 'Follow',
    sub: 'New sub',
    resub: 'Resub',
    milestone: 'Sub milestone',
    gift: 'Gifted subs',
    bits: 'Bits',
    donation: 'Donation',
    raid: 'Raid',
    redeem: 'Channel point redeem',
    timer: 'Timer finished',
    goal: 'Goal reached',
    chat_word: 'Chat word',
    chat_command: 'Chat bot command'
};

const TI = {
    heart: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    gift: '<polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/>',
    diamond: '<polygon points="6 3 18 3 22 9 12 22 2 9"/>',
    dollar: '<line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
    users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    tag: '<path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    trophy: '<path d="M6 9H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h2"/><path d="M18 9h2a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2h-2"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.45 1-1 1H7v4h10v-4h-2c-.55 0-1-.45-1-1v-2.34"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2z"/>',
    message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    command: '<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>',
    poll: '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
    sparkles: '<path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/>',
    flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>'
};
export const ALERT_TRIGGER_META = {
    follow: ['heart', '#f43f5e', 'Viewers'], sub: ['star', '#a855f7', 'Viewers'], resub: ['sparkles', '#c084fc', 'Viewers'],
    milestone: ['trophy', '#eab308', 'Viewers'], gift: ['gift', '#ec4899', 'Viewers'], bits: ['diamond', '#06b6d4', 'Support'],
    donation: ['dollar', '#10b981', 'Support'], raid: ['users', '#f97316', 'Viewers'], redeem: ['tag', '#8b5cf6', 'Support'],
    timer: ['clock', '#38bdf8', 'Stream'], goal: ['trophy', '#fbbf24', 'Stream'], chat_word: ['message', '#a3e635', 'Chat'],
    chat_command: ['command', '#0ea5e9', 'Chat']
};
export const triggerIcon = (key, size = 13) => {
    const [icon, color] = ALERT_TRIGGER_META[key] || ['star', '#94a3b8'];
    return `<svg class="trig-ico" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TI[icon] || TI.star}</svg>`;
};

export const LOCAL_MEDIA = '/local-file?path=';

export const UPLOAD_TYPES = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
    mp4: 'video/mp4', webm: 'video/webm', ogg: 'video/ogg',
    ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2',
    txt: 'text/plain', md: 'text/markdown', markdown: 'text/markdown'
};

export const ICON = {
    eye: svg('<path d="M1.5 8s2.3-4.5 6.5-4.5S14.5 8 14.5 8 12.2 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>'),
    eyeOff: svg('<path d="M1.5 8s2.3-4.5 6.5-4.5S14.5 8 14.5 8 12.2 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/><path d="M2.5 13.5l11-11"/>'),
    lock: svg('<rect x="3.5" y="7" width="9" height="6.5" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 015 0v2"/>'),
    unlock: svg('<rect x="3.5" y="7" width="9" height="6.5" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 014.8-1"/>'),
    trash: svg('<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/>'),
    preset: svg('<path d="M8 1.8l1.7 3.9 4.1.4-3.1 2.7.9 4.1L8 10.8 4.4 12.9l.9-4.1L2.2 6.1l4.1-.4z"/>'),
    copy: svg('<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5V4A1.5 1.5 0 009 2.5H4A1.5 1.5 0 002.5 4v5A1.5 1.5 0 004 10.5h1.5"/>'),
    toFront: svg('<path d="M8 13V4M4.5 7.5L8 4l3.5 3.5M3 2.5h10"/>'),
    forward: svg('<path d="M8 13V4M4.5 7.5L8 4l3.5 3.5"/>'),
    backward: svg('<path d="M8 3v9M4.5 8.5L8 12l3.5-3.5"/>'),
    toBack: svg('<path d="M8 3v9M4.5 8.5L8 12l3.5-3.5M3 13.5h10"/>'),
    grip: '<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="6" cy="4" r="1.1"/><circle cx="10" cy="4" r="1.1"/><circle cx="6" cy="8" r="1.1"/><circle cx="10" cy="8" r="1.1"/><circle cx="6" cy="12" r="1.1"/><circle cx="10" cy="12" r="1.1"/></svg>',
    undo: svg('<path d="M5 3L2.5 5.5 5 8M2.5 5.5H9a4 4 0 010 8H6"/>'),
    redo: svg('<path d="M11 3l2.5 2.5L11 8M13.5 5.5H7a4 4 0 000 8h3"/>'),
    reset: svg('<path d="M2.5 2.5v4h4"/><path d="M2.5 6.5A6 6 0 105 3.5"/>'),
    plus: svg('<path d="M8 3v10M3 8h10"/>'),
    minus: svg('<path d="M3 8h10"/>'),
    alignLeft: svg('<path d="M2 2v12M5 4h8v3H5zM5 9h5v3H5z"/>'),
    alignCenter: svg('<path d="M8 2v12M3 4h10v3H3zM5 9h6v3H5z"/>'),
    alignRight: svg('<path d="M14 2v12M3 4h8v3H3zM6 9h5v3H6z"/>'),
    alignTop: svg('<path d="M2 2h12M4 5v8h3V5zM9 5v5h3V5z"/>'),
    alignMiddle: svg('<path d="M2 8h12M4 3v10h3V3zM9 5v6h3V5z"/>'),
    alignBottom: svg('<path d="M2 14h12M4 3v8h3V3zM9 6v5h3V6z"/>'),
    distH: svg('<path d="M2 2v12M14 2v12M6 4h4v8H6z"/>'),
    distV: svg('<path d="M2 2h12M2 14h12M4 6h8v4H4z"/>'),
    textLeft: svg('<path d="M2 3.5h12M2 7h8M2 10.5h12M2 14h8"/>'),
    textCenter: svg('<path d="M2 3.5h12M4 7h8M2 10.5h12M4 14h8"/>'),
    textRight: svg('<path d="M2 3.5h12M6 7h8M2 10.5h12M6 14h8"/>'),
    vTop: svg('<path d="M2 2.5h12M5 5.5h6v6H5z"/>'),
    vMiddle: svg('<path d="M2 8h12M5 4.5h6v7H5z"/>'),
    vBottom: svg('<path d="M2 13.5h12M5 4.5h6v6H5z"/>'),
    paint: svg('<path d="M12 2.5a2.5 2.5 0 012.5 2.5c0 1.2-.6 2.3-1.6 2.7l-4.2 2-2 4.2c-.4 1-1.5 1.6-2.7 1.6A2.5 2.5 0 011.5 13c0-1.2.6-2.3 1.6-2.7l4.2-2 2-4.2c.4-1 1.5-1.6 2.7-1.6z"/>'),
    clipboard: svg('<path d="M6 2.5h4v2H6zM4.5 4.5v9h7v-9H10v1H6v-1H4.5z"/>'),
    eyedrop: svg('<path d="M13.4.6a1.2 1.2 0 00-1.7 0L8.5 3.8l-.6-.6a.5.5 0 10-.7.7L8.3 5 1.1 12.1a.5.5 0 00-.1.4v2a.5.5 0 00.5.5h2a.5.5 0 00.4-.1L11 7.7l1.1 1.1a.5.5 0 00.8-.7L12.2 7.5 15.3 4.3a1.2 1.2 0 000-1.7l-1.9-2zM2 13.3l6.5-6.5L9.7 8 3.2 14.5H2v-1.2z"/>')
};

export const esc = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const round2 = value => Math.round(value * 100) / 100;
export const fmt = (value, scale = 1) => String(round2((Number(value) || 0) / scale));
export const uid = type => `${type}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export const getPath = (target, path) => path.split('.').reduce((value, key) => value?.[key], target);
export const alertLookSelection = new Map();
export function previewAlertElement(el) {
    const lookId = el.type === 'alert' && (alertLookSelection.get(el.id) ?? prefs.alertLookSelection?.[el.id]);
    return lookId ? window.OverlayShared.resolveAlertLook(el, { lookId }) : el;
}
export function setPath(target, path, value) {
    const keys = path.split('.');
    const last = keys.pop();
    let cursor = target;
    for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const nextKey = i + 1 < keys.length ? keys[i + 1] : last;
        cursor = cursor[key] ??= (/^\d+$/.test(nextKey) ? [] : {});
    }
    cursor[last] = value;
}

export let styleClipboard = null;
export function setStyleClipboard(data) { styleClipboard = data; }
export function getStyleClipboard() { return styleClipboard; }

/**
 * Pluggable Host Adapter
 * Decouples the editor from StreamPulse-specific routes, enabling seamless porting to embedded host state or other backends.
 */
export const OverlayAdapter = {
    fetchOverlay: async (id) => {
        const res = await fetch(`/api/custom-overlays/${encodeURIComponent(id)}`);
        return res.ok ? res.json() : null;
    },
    saveOverlay: async (id, data) => {
        const res = await fetch(`/api/custom-overlays/${encodeURIComponent(id)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        return res.ok ? res.json() : null;
    },
    uploadAsset: async (file) => {
        const fd = new FormData();
        fd.append('file', file);
        const res = await fetch('/api/custom-overlay-assets', { method: 'POST', body: fd });
        return res.ok ? res.json() : null;
    }
};

export function toast(message, kind = 'info', ms = 3200) {
    const container = $('toasts');
    if (!container) return;
    const node = document.createElement('div');
    node.className = `toast ${kind}`;
    node.textContent = message;
    container.appendChild(node);
    setTimeout(() => node.remove(), ms);
}

// ---- preferences ------------------------------------------------------------------
export const PREF_KEY = 'streampulse.overlayEditor.v1';
export const prefs = Object.assign({
    snap: true, snapAlign: true, snapSpacing: true, snapDimensions: true, edgeDistances: false,
    scaleText: true, grid: false, safeZones: false, live: true, fx: true,
    backdrop: 'checker', backdropImage: '', backdropOpacity: 80, alignTo: 'selection',
    sections: {}, recentColors: [], inspectorTabs: {}, inspectorScroll: {}
}, (() => {
    try { return JSON.parse(localStorage.getItem(PREF_KEY)) || {}; }
    catch { return {}; }
})());
Object.entries(prefs.alertLookSelection || {}).forEach(([id, lookId]) => alertLookSelection.set(id, lookId));

export const savePrefs = () => {
    try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch {}
};

export function addRecentColor(color) {
    if (!color || typeof color !== 'string') return;
    color = color.trim().toLowerCase();
    if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(color) && !/^rgba?\(/i.test(color)) return;
    if (!Array.isArray(prefs.recentColors)) prefs.recentColors = [];
    prefs.recentColors = [color, ...prefs.recentColors.filter(c => c !== color)].slice(0, 12);
    savePrefs();
}

export function getDocumentColors() {
    const colors = new Set();
    const add = val => {
        if (!val || typeof val !== 'string') return;
        val = val.trim();
        if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(val)) colors.add(val.toLowerCase());
        else if (/^rgba?\(/i.test(val) && !val.includes(', 0)')) colors.add(val);
    };
    const addGrad = g => {
        if (!g || typeof g !== 'object') return;
        if (Array.isArray(g.colors)) g.colors.forEach(add);
        if (g.from) add(g.from);
        if (g.mid) add(g.mid);
        if (g.to) add(g.to);
    };
    if (state.overlay.canvas?.background) add(state.overlay.canvas.background);
    addGrad(state.overlay.canvas?.gradient);
    for (const el of state.overlay.elements || []) {
        if (el.style) {
            add(el.style.color); add(el.style.background); add(el.style.borderColor);
            add(el.style.shadowColor); add(el.style.glowColor);
            if (el.style.fillColor) add(el.style.fillColor);
            addGrad(el.style.gradient);
            addGrad(el.style.textGradient);
            addGrad(el.style.borderGradient);
        }
        if (el.qr) { add(el.qr.fg); add(el.qr.bg); }
        if (el.pattern) {
            add(el.pattern.accent);
            add(el.pattern.secondary);
            add(el.pattern.color);
            if (Array.isArray(el.pattern.customColors)) el.pattern.customColors.forEach(add);
            if (Array.isArray(el.pattern.tiles)) {
                for (const t of el.pattern.tiles) if (t?.color) add(t.color);
            }
        }
    }
    if (Array.isArray(prefs.recentColors)) {
        for (const c of prefs.recentColors) add(c);
    }
    return [...colors].slice(0, 14);
}

// ---- Central State Object ---------------------------------------------------------
export const state = {
    overlay: {
        id: initialId || uid('ov'),
        name: initialId || 'Untitled overlay',
        revision: 1,
        canvas: { width: 1920, height: 1080, background: 'transparent' },
        pages: null,
        variants: null,
        variableSetRotations: [],
        variableSetFollow: {},
        variableSetTransitions: {},
        elements: []
    },
    selectedIds: new Set(),
    zoom: 0.5,
    pan: { x: 0, y: 0 },
    autoFit: true,
    dirty: false,
    saving: false,
    isNew: !params.get('id'),
    initialId,
    curPage: 'page-1',
    curVariant: 'default',
    nodes: new Map(),
    liveStatus: {},
    spaceDown: false,
    gesture: null,
    lastTextField: null,
    hist: { stack: [], index: -1, timer: null },
    savedSnapshot: '',
    pickerTarget: null,
    mediaTab: new Map(),
    collapsedGroups: new Set(JSON.parse(localStorage.getItem('layerCollapsedGroups') || '[]')),
    layerOrder: [],
    obs: {
        enabled: false,
        sceneSyncEnabled: false,
        connected: false,
        connecting: false,
        host: '127.0.0.1',
        port: 4455,
        hasPassword: false,
        syncOnSave: true,
        motionEngine: 'auto',
        movePluginAvailable: false,
        obsVersion: '',
        wsVersion: '',
        lastError: '',
        currentProgramScene: '',
        scenes: [],
        sources: []
    }
};

// ---- Model & Geometry Helpers -----------------------------------------------------
export const byId = id => state.overlay.elements.find(item => item.id === id);
export const selectedElements = () => state.overlay.elements.filter(item => state.selectedIds.has(item.id));
export const primary = () => selectedElements()[0] || null;

export const boxOf = el => ({
    x: el.x,
    y: el.y,
    w: el.width,
    h: isLine(el) ? Math.max(1, el.style?.borderWidth || 4) : el.height
});

export function visualBoxOf(el) {
    const b = boxOf(el);
    const r = el.style?.rotate;
    if (!r) return b;
    const rad = Math.abs(r) * Math.PI / 180;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    const w = Math.round(b.w * cos + b.h * sin);
    const h = Math.round(b.w * sin + b.h * cos);
    return { x: Math.round(b.x + (b.w - w) / 2), y: Math.round(b.y + (b.h - h) / 2), w, h };
}

export const boundsOf = items => {
    const boxes = items.map(visualBoxOf);
    const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y));
    return {
        x,
        y,
        w: Math.max(...boxes.map(b => b.x + b.w)) - x,
        h: Math.max(...boxes.map(b => b.y + b.h)) - y
    };
};

export const SCALE_STYLE = ['fontSize', 'borderWidth', 'borderRadius', 'padding', 'letterSpacing'];

export function scaleSnapshot(items) {
    return items.filter(el => !el.locked).map(el => ({
        el, x: el.x, y: el.y, w: el.width, h: el.height, line: isLine(el),
        style: Object.fromEntries(SCALE_STYLE.map(key => [key, el.style?.[key]]))
    }));
}

export function scaleLimits(snaps) {
    let minX = 0, minY = 0, maxX = Infinity, maxY = Infinity;
    for (const s of snaps) {
        minX = Math.max(minX, LIMITS.elementW[0] / Math.max(1, s.w));
        maxX = Math.min(maxX, LIMITS.elementW[1] / Math.max(1, s.w));
        if (!s.line) {
            minY = Math.max(minY, LIMITS.elementH[0] / Math.max(1, s.h));
            maxY = Math.min(maxY, LIMITS.elementH[1] / Math.max(1, s.h));
        }
    }
    return { minX, minY, maxX, maxY };
}

export function applyScale(snaps, anchor, sx, sy) {
    const lim = scaleLimits(snaps);
    sx = Math.min(lim.maxX, Math.max(lim.minX, sx));
    sy = Math.min(lim.maxY, Math.max(lim.minY, sy));
    const text = Math.min(sx, sy), withText = prefs.scaleText !== false;
    for (const s of snaps) {
        const el = s.el;
        el.x = Math.round(anchor.x + (s.x - anchor.x) * sx);
        el.y = Math.round(anchor.y + (s.y - anchor.y) * sy);
        el.width = Math.round(s.w * sx);
        if (!s.line) el.height = Math.round(s.h * sy);
        if (withText) {
            for (const key of SCALE_STYLE) {
                const base = s.style[key];
                if (typeof base !== 'number' || !base) continue;
                const next = base * text;
                el.style[key] = key === 'fontSize' ? Math.min(400, Math.max(8, Math.round(next))) :
                    key === 'letterSpacing' ? Math.round(next * 10) / 10 : Math.max(0, Math.round(next));
            }
        }
    }
    return { sx, sy };
}

export function displayName(el) {
    if (el.name) return el.name;
    const siblings = state.overlay.elements.filter(item => item.type === el.type);
    return `${TYPE_META[el.type]?.label || el.type} ${siblings.indexOf(el) + 1}`;
}

export function normalizeZ() {
    state.overlay.elements.forEach((item, index) => { item.zIndex = index; });
}

export const defaultPages = (kind = 'pages') => ({
    enabled: false,
    kind: kind === 'states' ? 'states' : 'pages',
    mode: 'manual',
    cycleSeconds: 10,
    loop: true,
    transition: kind === 'states' ? 'morph' : 'none',
    transitionEasing: 'smooth',
    enterExit: 'fade',
    transitionMs: kind === 'states' ? 650 : 500,
    transitionDirection: 'left',
    transitionDistance: 120,
    items: [{ id: 'page-1', name: kind === 'states' ? 'State 1' : 'Page 1', duration: 0, enabled: true }]
});

export const defaultVariants = () => ({
    enabled: false,
    transitionMs: 380,
    transitionEasing: 'smooth',
    items: [{ id: 'default', name: 'Default' }]
});

export const pagesOn = () => state.overlay.pages?.enabled === true;
export const variantsOn = () => state.overlay.variants?.enabled === true;
export const baseVariantId = () => state.overlay.variants?.items?.[0]?.id || 'default';
export const isBaseVariant = (vid = state.curVariant) => !variantsOn() || !vid || vid === baseVariantId();
export const variantName = id => state.overlay.variants?.items?.find(v => v.id === id)?.name || id;
export const statesModeOn = () => pagesOn() && (
    state.overlay.pages?.kind ? state.overlay.pages.kind === 'states' : state.overlay.pages?.transition === 'morph'
);
export const basePageId = () => state.overlay.pages?.items?.[0]?.id || 'page-1';
export const isBasePage = (pid = state.curPage) => !pagesOn() || pid === basePageId();
export const inView = el => !pagesOn() || el.page === '*' || el.page === state.curPage;
export const visibleElements = () => state.overlay.elements.filter(inView);
export const pageName = id => state.overlay.pages?.items.find(p => p.id === id)?.name || id;

export const STATE_STYLE_KEYS = [
    'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'tabularNums', 'color', 'textAlign', 'verticalAlign',
    'lineHeight', 'letterSpacing', 'textTransform', 'textDecoration', 'textAnimation',
    'background', 'fill', 'borderColor', 'borderWidth', 'borderStyle', 'borderPlacement', 'borderRadius', 'borderRadiusCorners',
    'padding', 'opacity', 'rotate', 'blur', 'shape', 'objectFit', 'focusX', 'focusY',
    'gradient', 'textGradient', 'borderGradient', 'borderGlow', 'borderAnimation',
    'shadow', 'innerShadow', 'textStroke', 'textShadow'
];

export function extractElementState(el) {
    const s = el.style || {};
    const styleSnap = {};
    for (const key of STATE_STYLE_KEYS) {
        if (s[key] !== undefined) {
            styleSnap[key] = typeof s[key] === 'object' && s[key] !== null
                ? JSON.parse(JSON.stringify(s[key]))
                : s[key];
        }
    }
    return {
        x: Math.round(Number(el.x) || 0),
        y: Math.round(Number(el.y) || 0),
        width: Math.round(Number(el.width) || 400),
        height: Math.round(Number(el.height) || 100),
        visible: el.visible !== false,
        opacity: Number.isFinite(Number(s.opacity)) ? Number(s.opacity) : 1,
        rotate: Number.isFinite(Number(s.rotate)) ? Number(s.rotate) : 0,
        borderRadius: Math.round(Number(s.borderRadius) || 0),
        feather: Math.round(Number(el.cutout?.feather) || 0),
        cutoutShape: el.cutout?.shape || 'rectangle',
        textFit: el.textFit || 'none',
        style: styleSnap
    };
}

export function applyElementState(el, st) {
    if (!el || !st) return;
    if (st.x !== undefined) el.x = st.x;
    if (st.y !== undefined) el.y = st.y;
    if (st.width !== undefined) el.width = st.width;
    if (st.height !== undefined) el.height = st.height;
    if (st.visible !== undefined) el.visible = st.visible;
    if (st.textFit !== undefined) el.textFit = st.textFit;
    el.style ||= {};
    if (st.style && typeof st.style === 'object') {
        for (const key of STATE_STYLE_KEYS) if (st.style[key] === undefined) delete el.style[key];
        for (const [k, v] of Object.entries(st.style)) {
            if (v !== undefined) {
                el.style[k] = typeof v === 'object' && v !== null ? JSON.parse(JSON.stringify(v)) : v;
            }
        }
    }
    if (st.opacity !== undefined) el.style.opacity = st.opacity;
    if (st.rotate !== undefined) el.style.rotate = st.rotate;
    if (st.borderRadius !== undefined) el.style.borderRadius = st.borderRadius;
    if (el.type === 'cutout') {
        el.cutout ||= { shape: 'rectangle', feather: 0 };
        if (st.feather !== undefined) el.cutout.feather = st.feather;
        if (st.cutoutShape !== undefined) el.cutout.shape = st.cutoutShape;
    }
}

// A style cleared on a page is stored as null: undefined would vanish from the saved JSON and bring the base style back.
function mergeStateStyle(base = {}, override = {}) {
    const style = { ...base, ...override };
    for (const key of Object.keys(style)) if (style[key] === null) delete style[key];
    return style;
}

const VARIANT_TOP_KEYS = ['x', 'y', 'width', 'height', 'visible', 'opacity', 'rotate', 'borderRadius', 'textFit'];
const VARIANT_STYLE_KEYS = ['fontSize', 'padding'];

function mergePageBaseState(el, pageId) {
    const base = el._baseState || extractElementState(el);
    if (!pagesOn() || isBasePage(pageId) || el.page !== '*') return base;
    const over = el.pageStates?.[pageId] || {};
    return {
        ...base,
        ...over,
        style: mergeStateStyle(base.style, over.style)
    };
}

const cloneValue = value => (typeof value === 'object' && value !== null ? JSON.parse(JSON.stringify(value)) : value);
const sameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Variants only store geometry and a few style keys; every other edit belongs to the page override or base underneath.
function syncNonVariantEdits(el, pageId, cur, previous) {
    const base = el._baseState;
    if (!base) return;
    const onPageOverride = pagesOn() && !isBasePage(pageId) && el.page === '*';
    const write = (read, holder, key) => {
        const value = read(cur)[key];
        if (sameValue(value, read(previous)[key])) return;
        const target = holder();
        if (onPageOverride ? sameValue(value, read(base)[key]) : value === undefined) delete target[key];
        else target[key] = cloneValue(value) ?? null;
    };
    const root = () => {
        if (!onPageOverride) return base;
        el.pageStates ||= {};
        return (el.pageStates[pageId] ||= {});
    };
    for (const key of STATE_STYLE_KEYS) {
        if (VARIANT_TOP_KEYS.includes(key) || VARIANT_STYLE_KEYS.includes(key)) continue;
        write(st => st.style || {}, () => (root().style ||= {}), key);
    }
    if (el.type === 'cutout') for (const key of ['feather', 'cutoutShape']) write(st => st, root, key);
    const override = onPageOverride && el.pageStates?.[pageId];
    if (!override) return;
    if (override.style && !Object.keys(override.style).length) delete override.style;
    if (!Object.keys(override).length) delete el.pageStates[pageId];
    if (!Object.keys(el.pageStates).length) delete el.pageStates;
}

export function syncWorkingStateForCurrentPage(pageId = state.curPage, variantId = state.curVariant) {
    const els = state.overlay?.elements || [];
    const editingVariant = variantsOn() && !isBaseVariant(variantId);
    if (editingVariant) {
        for (const el of els) {
            const preVar = mergePageBaseState(el, pageId);
            const cur = extractElementState(el);
            const delta = {};
            for (const key of VARIANT_TOP_KEYS) {
                if (key === 'textFit' && !TEXT_TYPES.has(el.type)) continue;
                if (cur[key] !== preVar[key]) delta[key] = cur[key];
            }
            for (const skey of VARIANT_STYLE_KEYS) {
                if (cur.style?.[skey] !== preVar.style?.[skey]) delta[skey] = cur.style?.[skey] ?? null;
            }
            if (Object.keys(delta).length) {
                el.variantStates ||= {};
                el.variantStates[variantId] = delta;
            } else if (el.variantStates?.[variantId]) {
                delete el.variantStates[variantId];
                if (!Object.keys(el.variantStates).length) delete el.variantStates;
            }
            syncNonVariantEdits(el, pageId, cur, preVar);
        }
        return;
    }
    if (!pagesOn() || isBasePage(pageId)) {
        for (const el of els) {
            el._baseState = extractElementState(el);
        }
        return;
    }
    for (const el of els) {
        if (el.page !== '*') {
            el._baseState = extractElementState(el);
            continue;
        }
        const base = el._baseState || (el._baseState = extractElementState(el));
        const cur = extractElementState(el);
        const delta = {};
        for (const key of ['x', 'y', 'width', 'height', 'visible', 'opacity', 'rotate', 'borderRadius', 'feather', 'cutoutShape', 'textFit']) {
            if ((key === 'feather' || key === 'cutoutShape') && el.type !== 'cutout') continue;
            if (key === 'textFit' && !TEXT_TYPES.has(el.type)) continue;
            if (cur[key] !== base[key]) delta[key] = cur[key];
        }
        const styleDelta = {};
        const baseStyle = base.style || {};
        const curStyle = cur.style || {};
        for (const key of STATE_STYLE_KEYS) {
            if (key === 'opacity' || key === 'rotate' || key === 'borderRadius') continue;
            if (JSON.stringify(curStyle[key]) !== JSON.stringify(baseStyle[key])) {
                styleDelta[key] = cloneValue(curStyle[key]) ?? null;
            }
        }
        if (Object.keys(styleDelta).length) {
            delta.style = styleDelta;
        }
        if (Object.keys(delta).length) {
            el.pageStates ||= {};
            el.pageStates[pageId] = delta;
        } else if (el.pageStates?.[pageId]) {
            delete el.pageStates[pageId];
            if (!Object.keys(el.pageStates).length) delete el.pageStates;
        }
    }
}

export function projectPageState(pageId = state.curPage, variantId = state.curVariant) {
    const els = state.overlay?.elements || [];
    const applyingVariant = variantsOn() && !isBaseVariant(variantId);
    for (const el of els) {
        if (!el._baseState) el._baseState = extractElementState(el);
        let target = mergePageBaseState(el, pageId);
        if (applyingVariant) {
            const vOvr = el.variantStates?.[variantId];
            if (vOvr && typeof vOvr === 'object') {
                const { fontSize, padding } = vOvr;
                const style = mergeStateStyle(target.style, {
                    ...(fontSize !== undefined ? { fontSize } : {}),
                    ...(padding !== undefined ? { padding } : {})
                });
                target = { ...target, ...vOvr, style };
            }
        }
        applyElementState(el, target);
    }
}

export function convertStatesToPages() {
    syncWorkingStateForCurrentPage();
    const elements = state.overlay.elements;
    const baseId = basePageId();
    state.overlay.elements = state.overlay.pages.items.flatMap(page => {
        const groups = new Map();
        return elements.filter(el => el.page === '*' || el.page === page.id || (!el.page && page.id === baseId)).map(el => {
            const copy = JSON.parse(JSON.stringify(el));
            if (el.page === '*') {
                const base = el._baseState || extractElementState(el);
                const override = page.id === baseId ? {} : el.pageStates?.[page.id] || {};
                applyElementState(copy, { ...base, ...override, style: mergeStateStyle(base.style, override.style) });
                if (page.id !== baseId) copy.id = uid(el.type);
            }
            copy.page = page.id;
            delete copy.pageStates;
            delete copy.morphId;
            for (const key of Object.keys(copy)) if (key.startsWith('_')) delete copy[key];
            if (copy.obsLink) copy.obsLink.enabled = false;
            if (copy.group) {
                if (!groups.has(copy.group)) groups.set(copy.group, uid('group'));
                copy.group = groups.get(copy.group);
            }
            copy._baseState = extractElementState(copy);
            return copy;
        });
    });
    state.overlay.pages.kind = 'pages';
    state.overlay.pages.transition = 'none';
    state.overlay.pages.enterExit = 'none';
    state.overlay.pages.items.forEach((page, index) => {
        if (page.name === `State ${index + 1}`) page.name = `Page ${index + 1}`;
    });
}

export function hasPageOverride(el, pageId = state.curPage) {
    return Boolean(pagesOn() && el?.page === '*' && !isBasePage(pageId) && el.pageStates?.[pageId] && Object.keys(el.pageStates[pageId]).length > 0);
}

export function resetElementPageState(el, pageId = state.curPage) {
    if (!el || !el.pageStates?.[pageId]) return false;
    delete el.pageStates[pageId];
    if (!Object.keys(el.pageStates).length) delete el.pageStates;
    if (el._baseState) applyElementState(el, el._baseState);
    return true;
}

export function hasVariantOverride(el, variantId = state.curVariant) {
    return Boolean(variantsOn() && !isBaseVariant(variantId) && el?.variantStates?.[variantId] && Object.keys(el.variantStates[variantId]).length > 0);
}

export function resetElementVariantState(el, variantId = state.curVariant) {
    if (!el || !el.variantStates?.[variantId]) return false;
    delete el.variantStates[variantId];
    if (!Object.keys(el.variantStates).length) delete el.variantStates;
    projectPageState(state.curPage, state.curVariant);
    return true;
}

/**
 * Proportionally fits elements into a variant's Canvas Region Guide without squishing
 * square/icon/media elements. Works for any canvas dimensions and any guide region.
 */
export function fitElementsToVariantGuide(variantId = state.curVariant, { scope = 'all' } = {}) {
    if (!variantsOn() || isBaseVariant(variantId)) return 0;
    const variant = state.overlay.variants?.items?.find(v => v.id === variantId);
    const guide = variant?.guide;
    if (!guide || !guide.anchor) return 0;
    const cw = Math.max(1, Number(state.overlay.canvas?.width) || 1920);
    const ch = Math.max(1, Number(state.overlay.canvas?.height) || 1080);
    const gw = Math.max(1, Math.min(cw, Number(guide.width) || cw));
    const gh = Math.max(1, Math.min(ch, Number(guide.height) || ch));
    let gx = Math.max(0, Math.min(cw, Number(guide.x) || 0));
    let gy = Math.max(0, Math.min(ch, Number(guide.y) || 0));
    if (guide.anchor === 'bottom') { gx = 0; gy = Math.max(0, ch - gh); }
    else if (guide.anchor === 'top' || guide.anchor === 'left') { gx = 0; gy = 0; }
    else if (guide.anchor === 'right') { gx = Math.max(0, cw - gw); gy = 0; }

    const sx = gw / cw;
    const sy = gh / ch;
    const uniform = Math.min(sx, sy);
    let updated = 0;

    for (const el of state.overlay.elements || []) {
        if (scope === 'page' && !inView(el)) continue;
        const base = el._baseState || extractElementState(el);
        const bx = Number(base.x) || 0;
        const by = Number(base.y) || 0;
        const bw = Math.max(1, Number(base.width) || 100);
        const bh = Math.max(1, Number(base.height) || 40);

        const isFullBleed = (bw >= cw * 0.85 && bh >= ch * 0.85);
        const aspect = bw / bh;
        const preserveAspect = !isFullBleed && (
            el.type === 'qr' ||
            ((el.type === 'image' || el.type === 'video' || el.type === 'slideshow') && aspect >= 0.65 && aspect <= 1.55)
        );

        let nx = Math.round(gx + bx * sx);
        let ny = Math.round(gy + by * sy);
        let nw = Math.max(1, Math.round(bw * sx));
        let nh = Math.max(1, Math.round(bh * sy));

        if (preserveAspect) {
            const targetW = Math.max(1, Math.round(bw * uniform));
            const targetH = Math.max(1, Math.round(bh * uniform));
            nx = Math.round(nx + (nw - targetW) / 2);
            ny = Math.round(ny + (nh - targetH) / 2);
            nw = targetW;
            nh = targetH;
        }

        const delta = {};
        if (nx !== bx) delta.x = nx;
        if (ny !== by) delta.y = ny;
        if (nw !== bw) delta.width = nw;
        if (nh !== bh) delta.height = nh;

        const baseFs = Number(base.style?.fontSize);
        if (Number.isFinite(baseFs) && baseFs > 0 && Math.abs(uniform - 1) > 0.02) {
            const nextFs = Math.max(10, Math.min(220, Math.round(baseFs * Math.max(uniform, 0.55))));
            if (nextFs !== baseFs) delta.fontSize = nextFs;
        }
        const basePad = Number(base.style?.padding);
        if (Number.isFinite(basePad) && basePad > 0 && Math.abs(uniform - 1) > 0.02) {
            const nextPad = Math.max(0, Math.round(basePad * uniform));
            if (nextPad !== basePad) delta.padding = nextPad;
        }
        if (Object.keys(delta).length) {
            el.variantStates ||= {};
            el.variantStates[variantId] = { ...(el.variantStates[variantId] || {}), ...delta };
            updated += 1;
        }
    }
    projectPageState(state.curPage, state.curVariant);
    return updated;
}

export function serializeOverlayForSave() {
    syncWorkingStateForCurrentPage(state.curPage, state.curVariant);
    const out = JSON.parse(JSON.stringify({
        id: state.overlay.id,
        name: state.overlay.name,
        revision: state.overlay.revision,
        canvas: state.overlay.canvas,
        pages: state.overlay.pages,
        variants: state.overlay.variants || defaultVariants(),
        variableSetRotations: state.overlay.variableSetRotations || [],
        variableSetFollow: state.overlay.variableSetFollow || {},
        variableSetTransitions: state.overlay.variableSetTransitions || {},
        elements: state.overlay.elements
    }));
    const srcEls = state.overlay.elements || [];
    (out.elements || []).forEach((el, idx) => {
        const src = srcEls[idx];
        if (src?._baseState) {
            applyElementState(el, src._baseState);
        }
        delete el._baseState;
    });
    return out;
}

export function ensureCurPage() {
    if (!state.overlay.pages) state.overlay.pages = defaultPages();
    if (!state.overlay.variants) state.overlay.variants = defaultVariants();
    if (!state.overlay.pages.items.some(p => p.id === state.curPage)) {
        state.curPage = state.overlay.pages.items[0]?.id || 'page-1';
    }
    if (!state.overlay.variants.items.some(v => v.id === state.curVariant)) {
        state.curVariant = state.overlay.variants.items[0]?.id || 'default';
    }
    projectPageState(state.curPage, state.curVariant);
}

export function normalizeLoaded(data) {
    const next = JSON.parse(JSON.stringify(data));
    const kind = next.pages?.kind === 'states' || (!next.pages?.kind && next.pages?.transition === 'morph') ? 'states' : 'pages';
    next.pages = Object.assign(defaultPages(kind), next.pages, { kind });
    next.variants = Object.assign(defaultVariants(), next.variants);
    if (!Array.isArray(next.variants.items) || !next.variants.items.length) next.variants.items = defaultVariants().items;
    if (kind === 'pages' && !['none', 'fade', 'slide'].includes(next.pages.transition)) next.pages.transition = 'none';
    if (!Array.isArray(next.pages.items) || !next.pages.items.length) next.pages.items = defaultPages(kind).items;
    const pageIds = new Set(next.pages.items.map(p => p.id));
    (next.elements || []).forEach(item => { if (item.page !== '*' && !pageIds.has(item.page)) item.page = next.pages.items[0].id; });
    next.canvas = Object.assign({ width: 1920, height: 1080, background: 'transparent' }, next.canvas);
    next.elements = (next.elements || []).map((item, index) => ({ index, item }))
        .sort((a, b) => (a.item.zIndex - b.item.zIndex) || (a.index - b.index)).map(entry => entry.item);
    next.elements.forEach(item => {
        item.name = item.name || '';
        item.locked = item.locked === true;
        item.items ||= [];
        item.textFit ||= 'none';
        item.columns ||= 1;
        item.headingSpan ??= 6;
        item.headingScale ??= 100;
        item.source ||= { mode: 'inline', path: '', split: 'lines' };
        item.random ||= { mode: 'random', intervalSeconds: 5, typewriter: false, typewriterSpeed: 110, marquee: false, marqueeSpeed: 60 };
        if (item.type === 'video') item.video = Object.assign({ autoplay: true, loop: true, sound: false, volume: 100 }, item.video);
        if (item.type === 'alert') item.alert = Object.assign({ layout: 'stack', mediaFit: 'contain', mediaScale: 60, titleSize: 44, messageSize: 28, titleColor: '#ffd166', gap: 12, sound: true, videoSound: false, videoLoop: true, hideText: false, showOnPreview: false, alertMode: 'all', triggers: [] }, item.alert);
        if (item.type === 'poll') item.poll = window.PollWidget.settings(item.poll);
        if (item.type === 'cutout') item.cutout = Object.assign({ shape: 'rectangle', feather: 0 }, item.cutout);
        item.obsLink = Object.assign({ enabled: false, sourceName: '', sceneName: '', fit: 'cover', syncVisibility: true }, item.obsLink);
        if (item.type === 'pattern') {
            item.pattern = Object.assign({ sourceType: 'image', tileDistribution: 'diagonal', tile1Scale: 100, tiles: [], layout: 'brick', symmetry: 'none', kaleidoMorph: true, kaleidoSpeed: 8, kaleidoDirection: 'cw', kaleidoDepth: 35, aspectRatio: '1:1', tileSize: 96, gap: 16, offsetX: 50, offsetY: 0, angle: -15, tileAngle: 0, alternateFlip: 'tilt', tileOpacity: 1, altOpacity: 0.4, altScale: 100, blendMode: 'normal', wedges: 6, feather: 0, motion: 'scroll', trackMode: 'uniform', scrollAngle: 315, speed: 12, spinSpeed: 8, spinDirection: 'cw', waveAmount: 25, hueShift: 'none', hueSpeed: 12, hueJitter: 0, brightnessJitter: 0, saturationJitter: 0, scaleJitter: 0, rotationJitter: 0, positionJitter: 0, animateJitter: false, jitterSpeed: 6, twinkle: 0, twinkleSpeed: 4 }, item.pattern);
            if (!Array.isArray(item.pattern.tiles)) item.pattern.tiles = [];
            else item.pattern.tiles = item.pattern.tiles.slice(0, 3).map(t => Object.assign({ sourceType: 'image', src: '', content: 'fa-solid fa-star', color: '#ffffff', scale: 100 }, t));
            if (item.pattern.layout === 'kaleidoscope-quad') {
                item.pattern.symmetry = 'quad';
                item.pattern.layout = 'grid';
            } else if (item.pattern.layout === 'kaleidoscope-radial') {
                item.pattern.symmetry = 'radial';
                item.pattern.layout = 'grid';
            }
            if (item.pattern.motion === 'kaleidoscope') {
                if (item.pattern.symmetry === 'none') item.pattern.symmetry = 'radial';
                item.pattern.kaleidoMorph = true;
                item.pattern.motion = 'none';
            }
        }
        if (item.type === 'procedural-pattern') item.pattern = Object.assign({ preset: 'hexagons', palette: 'dual', fillMode: 'tinted', fillOpacity: 30, accent: '#58a6ff', secondary: '#38bdf8', color: 'transparent', lineWidth: 0, scale: 100, motion: 'drift', speed: 1, blendMode: 'normal' }, item.pattern);
        item.style ||= {};
        item.style.borderPlacement = ['inside', 'center', 'outside'].includes(item.style.borderPlacement) ? item.style.borderPlacement
            : item.type === 'shape' && item.obsLink.enabled === true ? 'outside' : 'inside';
        for (const pageState of Object.values(item.pageStates || {})) {
            if (pageState.style && !['inside', 'center', 'outside'].includes(pageState.style.borderPlacement)) delete pageState.style.borderPlacement;
        }
        item._baseState = extractElementState(item);
    });
    return next;
}

/**
 * Build smart default Group Image Strip configuration for an image element or Variable Set.
 */
export function createElementData(rawType, overrides = {}) {
    if (rawType === 'image-group' || overrides.imageGroup?.enabled) throw new Error('Create badge and strip designs in Display Library, then add a Saved Display.');
    const isObsFrame = rawType === 'obs-frame';
    const type = isObsFrame ? 'shape' : rawType;
    const sizes = {
        text: [640, 120], 'random-text': [800, 120], markdown: [640, 240], image: [480, 270],
        video: [640, 360], embed: [640, 360], qr: [320, 320], icon: [160, 160], shape: isObsFrame ? [480, 270] : [480, 160],
        cutout: [480, 270], progress: [480, 48], poll: [400, 150], 'game-list': [800, 320], alert: [640, 280], slideshow: [640, 360], pattern: [640, 360], 'procedural-pattern': [state.overlay?.canvas?.width || 1920, state.overlay?.canvas?.height || 1080],
        'speaker-badge': [340, 84], 'data-display': [600, 400]
    };
    const [width, height] = sizes[type] || [480, 270];
    const offset = (state.overlay.elements.length % 6) * 24;
    const data = {
        id: uid(type), name: isObsFrame ? 'OBS Source Frame' : (type === 'procedural-pattern' ? 'Background Pattern' : (type === 'speaker-badge' ? 'Speaker Badge' : '')), locked: false, type,
        content: { text: 'Text element', 'random-text': 'Random phrase', markdown: '## Heading\n\nMarkdown **content**', image: '', video: '', embed: '', qr: '', icon: 'fa-brands fa-twitch', shape: '', cutout: '', progress: '50', poll: '', 'game-list': '', alert: '', slideshow: '', pattern: 'fa-brands fa-twitch', 'procedural-pattern': '', 'speaker-badge': '' }[type],
        textFit: 'none',
        columns: 1,
        headingSpan: 6,
        headingScale: 100,
        source: { mode: 'inline', path: '', split: 'lines' },
        items: type === 'random-text' ? ['First random phrase', 'Second random phrase', 'Third random phrase'] : [],
        random: { mode: 'random', intervalSeconds: 5, typewriter: false, typewriterSpeed: 110, marquee: false, marqueeSpeed: 60 },
        group: '', qr: { fg: '#000000', bg: '#ffffff', margin: 2, ecc: 'M' },
        gameList: { filter: 'scheduled', period: '', layout: 'grid', coverFit: 'cover', fit: 'none', coverScale: 100, headingSize: 0, titleSize: 0, titleWrap: 'wrap', columns: 3, gap: 12, max: 0, showCovers: true, showTitles: true, meta: 'none', headings: true, highlightCurrent: true, accent: '#3fb950' },
        slideshow: { source: 'tags', tags: [], tagMode: 'any', files: [], kinds: 'image', seconds: 5, order: 'sequential', fit: 'cover', transition: 'fade', direction: 'left', transitionMs: 800, caption: false, kenBurns: false },
        pattern: type === 'procedural-pattern' ? { preset: 'hexagons', palette: 'dual', fillMode: 'tinted', fillOpacity: 30, accent: '#58a6ff', secondary: '#38bdf8', color: 'transparent', lineWidth: 0, scale: 100, motion: 'drift', speed: 1, blendMode: 'normal' } : { sourceType: 'image', tileDistribution: 'diagonal', tile1Scale: 100, tiles: [], layout: 'brick', symmetry: 'none', kaleidoMorph: true, kaleidoSpeed: 8, kaleidoDirection: 'cw', kaleidoDepth: 35, aspectRatio: '1:1', tileSize: 96, gap: 16, offsetX: 50, offsetY: 0, angle: -15, tileAngle: 0, alternateFlip: 'tilt', tileOpacity: 1, altOpacity: 0.4, altScale: 100, blendMode: 'normal', wedges: 6, feather: 0, motion: 'scroll', trackMode: 'uniform', scrollAngle: 315, speed: 12, spinSpeed: 8, spinDirection: 'cw', waveAmount: 25, hueShift: 'none', hueSpeed: 12, hueJitter: 0, brightnessJitter: 0, saturationJitter: 0, scaleJitter: 0, rotationJitter: 0, positionJitter: 0, animateJitter: false, jitterSpeed: 6, twinkle: 0, twinkleSpeed: 4 },
        video: { loop: true, sound: false, volume: 100 },
        alert: { layout: 'stack', mediaFit: 'contain', mediaScale: 60, titleSize: 44, messageSize: 28, titleColor: '#ffd166', gap: 12, sound: true, videoSound: false, videoLoop: true, hideText: false, showOnPreview: false, alertMode: 'all', triggers: [] },
        cutout: { shape: 'rectangle', feather: 0 },
        obsLink: { enabled: isObsFrame, sourceName: '', sceneName: '', fit: 'cover', syncVisibility: true },
        progress: { kind: 'bar', label: '{{progress}}%', showLabel: true, trackColor: 'rgba(255,255,255,0.18)', thickness: 10 },
        poll: type === 'poll' ? window.PollWidget.settings() : undefined,
        display: type === 'data-display' ? { displayId: state.liveStatus.variableDisplays?.[0]?.id || '', setId: '', selector: 'active', path: [], tracker: '', showMode: 'dim' } : undefined,
        speakerBadge: {
            autoSize: true,
            paddingX: null,
            paddingY: null,
            typography: { subtitleFontFamily: '', pillFontFamily: '' },
            speaker: {
                name: 'Alex Rivera',
                handle: '@alexrivera',
                pronouns: 'they/them',
                avatarSrc: '',
                avatarShape: 'circle',
                avatarScale: 1,
                iconScale: 1,
                showAvatar: true,
                showHandle: true,
                showPronouns: true,
                callIn: {
                    enabled: false,
                    statusText: 'ON THE LINE',
                    location: 'Chicago, IL',
                    statusColor: '#22c55e',
                    showLocation: true
                }
            },
            audio: {
                inputName: 'Mic/Aux',
                thresholdDb: -36,
                holdMs: 280
            },
            reaction: {
                highlightBorder: true,
                activeColor: '#6366f1',
                idleBorderColor: 'rgba(255, 255, 255, 0.12)',
                borderWidth: 2,
                glowSpread: 12,
                visualizer: 'bars',
                barCount: 5,
                visualizerPosition: 'inline',
                visualizerColor: 'match',
                motionPop: true,
                dimWhenIdle: false,
                idleOpacity: 0.70
            },
            layout: 'horizontal'
        },
        page: statesModeOn() ? '*' : (pagesOn() ? state.curPage : state.overlay.pages?.items[0]?.id || 'page-1'),
        src: '',
        x: type === 'procedural-pattern' ? 0 : Math.round((state.overlay.canvas.width - width) / 2 + offset),
        y: type === 'procedural-pattern' ? 0 : Math.round((state.overlay.canvas.height - height) / 2 + offset),
        width, height, zIndex: state.overlay.elements.length, visible: true,
        style: {
            fontFamily: 'sans-serif',
            fontSize: type === 'poll' ? 12 : type === 'markdown' ? 32 : type === 'progress' ? 24 : type === 'game-list' ? 28 : (type === 'speaker-badge' ? 20 : 48),
            fontWeight: type === 'alert' ? '600' : '400',
            color: '#ffffff', textAlign: 'left', verticalAlign: 'top', lineHeight: 1.2, letterSpacing: 0,
            background: isObsFrame ? 'transparent' : (type === 'speaker-badge' ? 'rgba(18, 18, 26, 0.88)' : (type === 'shape' ? '#1f6feb' : type === 'poll' ? 'rgba(13,17,23,0.85)' : type === 'alert' ? 'rgba(15,15,25,0.85)' : 'transparent')),
            borderColor: isObsFrame ? '#38bdf8' : (type === 'speaker-badge' ? 'rgba(255, 255, 255, 0.12)' : '#ffffff'), borderWidth: isObsFrame ? 3 : (type === 'speaker-badge' ? 2 : 0), borderRadius: isObsFrame ? 12 : (type === 'speaker-badge' ? 14 : (type === 'poll' ? 10 : type === 'alert' ? 24 : type === 'cutout' ? 16 : 0)),
            borderPlacement: isObsFrame ? 'outside' : 'inside',
            padding: type === 'speaker-badge' ? 10 : 0,
            opacity: 1, objectFit: (type === 'pattern' || type === 'procedural-pattern') ? 'contain' : 'cover', shape: 'rectangle', fill: '#1f6feb',
            gradient: { enabled: false, from: '#1f6feb', to: '#8957e5', angle: 135 },
            blur: 0, shadow: { blur: isObsFrame ? 18 : 0, color: 'rgba(0,0,0,0.5)' }
        }
    };
    if (type === 'icon' || type === 'alert') Object.assign(data.style, { textAlign: 'center', verticalAlign: 'middle' });
    const merged = Object.assign(data, overrides);
    merged._baseState = extractElementState(merged);
    return merged;
}

export function withGroups(ids) {
    const set = new Set(ids);
    const groups = new Set([...set].map(id => byId(id)?.group).filter(Boolean));
    if (groups.size) state.overlay.elements.forEach(el => { if (groups.has(el.group)) set.add(el.id); });
    return set;
}

let editorVarRotationEngine = null;
let lastVarRotationKey = '';
let loadingEditorVarSets = false;

function ensureEditorVariableSets(onLoaded) {
    if (Array.isArray(state.liveStatus?.variableSets) || loadingEditorVarSets) return;
    loadingEditorVarSets = true;
    fetch('/api/variables').then(r => r.json()).then(d => {
        if (!state.liveStatus || typeof state.liveStatus !== 'object') state.liveStatus = {};
        state.liveStatus.variableSets = Array.isArray(d.sets) ? d.sets : [];
        loadingEditorVarSets = false;
        onLoaded?.();
    }).catch(() => {
        loadingEditorVarSets = false;
    });
}

export function getEditorVarRotationEngine(onRender) {
    const sh = window.OverlayShared;
    if (!editorVarRotationEngine && sh?.createVarRotationEngine) {
        editorVarRotationEngine = sh.createVarRotationEngine({
            getOverlay: () => state.overlay,
            getSets: () => state.liveStatus?.variableSets || [],
            getNodes: () => state.nodes,
            onRender
        });
    }
    return editorVarRotationEngine;
}

export function syncEditorVarRotations(onRender) {
    const engine = getEditorVarRotationEngine(onRender);
    if (!engine) return;
    const overlay = state.overlay;
    const rots = prefs.live ? (overlay?.variableSetRotations || []) : [];
    const follow = prefs.live ? (overlay?.variableSetFollow || {}) : {};
    const trans = prefs.live ? (overlay?.variableSetTransitions || {}) : {};
    const hasActive = rots.some(r => r && r.enabled !== false && r.setId) || Object.values(follow).some(Boolean);
    const hasDisplays = (overlay?.elements || []).some(el => el.type === 'data-display');
    if ((hasActive || hasDisplays) && !Array.isArray(state.liveStatus?.variableSets)) {
        ensureEditorVariableSets(() => {
            lastVarRotationKey = '';
            syncEditorVarRotations(onRender);
            onRender?.();
        });
    }
    const key = `${overlay?.id || ''}|${JSON.stringify(rots)}|${JSON.stringify(follow)}|${JSON.stringify(trans)}`;
    if (key === lastVarRotationKey) return;
    lastVarRotationKey = key;
    if (!prefs.live || !hasActive) {
        engine.dispose();
        return;
    }
    engine.setup(overlay);
}

// Applies a variables-update broadcast to the editor's live preview. Returns true if the engine re-rendered.
export function applyEditorVariablesUpdate(data) {
    if (!state.liveStatus || typeof state.liveStatus !== 'object') state.liveStatus = {};
    if (Array.isArray(data.variables)) state.liveStatus.customVars = data.variables;
    if (Array.isArray(data.sets)) state.liveStatus.variableSets = data.sets;
    if (typeof data.variableSetsEnabled === 'boolean') {
        state.liveStatus.modules = { ...(state.liveStatus.modules || {}), variableSets: data.variableSetsEnabled };
        const tabSets = $('tab-sets');
        if (tabSets) tabSets.hidden = !data.variableSetsEnabled;
    }
    const engine = editorVarRotationEngine;
    if (!engine || !prefs.live) return false;
    engine.recompute();
    return Boolean(data.rotated) && engine.serverRotated(data.rotated);
}

export const effectiveLiveStatus = () => {
    const engine = editorVarRotationEngine;
    return engine ? engine.effectiveStatus(state.liveStatus) : state.liveStatus;
};

const COMMUNITY_SPEC_RE = /\b(chatters|donors|donations|bits|cheerers|gifters|gift_subs|subscribers|subs|followers|raiders|raids)\.(session|today|all|lifetime|\d{1,4}[mhdw])\b/gi;
const COMMUNITY_ALIASES = { donations: 'donors', cheerers: 'bits', gift_subs: 'gifters', subs: 'subscribers', raids: 'raiders' };
const pendingCommunitySpecs = new Set();
let communityFetchTimer = 0;

function ensureCommunitySpecsLoaded(value) {
    if (typeof value !== 'string' || !value.includes('{{')) return;
    const loaded = state.liveStatus?.communityLists || {};
    const missing = [];
    COMMUNITY_SPEC_RE.lastIndex = 0;
    let m;
    while ((m = COMMUNITY_SPEC_RE.exec(value)) !== null) {
        const k = COMMUNITY_ALIASES[m[1].toLowerCase()] || m[1].toLowerCase();
        const w = m[2].toLowerCase() === 'lifetime' ? 'all' : m[2].toLowerCase();
        const spec = `${k}.${w}`;
        if (!loaded[spec] && !pendingCommunitySpecs.has(spec)) {
            pendingCommunitySpecs.add(spec);
            missing.push(spec);
        }
    }
    if (!missing.length || communityFetchTimer) return;
    communityFetchTimer = setTimeout(async () => {
        communityFetchTimer = 0;
        const specs = [...pendingCommunitySpecs].slice(0, 40);
        if (!specs.length) return;
        try {
            const res = await fetch(`/api/community/lists?specs=${encodeURIComponent(specs.join(','))}`, { cache: 'no-store' });
            if (res.ok) {
                const data = await res.json();
                if (data?.lists && state.liveStatus) {
                    state.liveStatus.communityLists = { ...(state.liveStatus.communityLists || {}), ...data.lists };
                    window.dispatchEvent(new CustomEvent('sp-editor-live-refresh'));
                }
            }
        } catch { /* optional live preview */ }
        finally {
            for (const s of specs) pendingCommunitySpecs.delete(s);
        }
    }, 80);
}

export const variableContext = () => ({ overlayName: state.overlay.name });
export const expand = value => {
    const sh = window.OverlayShared;
    if (prefs.live) ensureCommunitySpecsLoaded(value);
    return prefs.live && sh ? sh.expandVariables(value, effectiveLiveStatus(), variableContext(), true) : String(value ?? '');
};
export const expandInlineText = value => {
    const sh = window.OverlayShared;
    if (prefs.live) ensureCommunitySpecsLoaded(value);
    return prefs.live && sh ? sh.expandVariables(value, effectiveLiveStatus(), { ...variableContext(), inlineIcons: true }, true) : String(value ?? '');
};
export const liveSignature = () => {
    const sh = window.OverlayShared;
    return prefs.live && sh ? sh.variableSnapshot(effectiveLiveStatus(), variableContext()) : 'off';
};

export const alertSample = el => {
    const sh = window.OverlayShared;
    return sh?.alertSample ? sh.alertSample(el) : {};
};

// ---- History & Dirty Tracking -----------------------------------------------------
export const snapshot = () => {
    const serialized = serializeOverlayForSave();
    return JSON.stringify({
        name: serialized.name,
        canvas: serialized.canvas,
        pages: serialized.pages,
        variants: serialized.variants,
        variableSetRotations: serialized.variableSetRotations || [],
        variableSetFollow: serialized.variableSetFollow || {},
        variableSetTransitions: serialized.variableSetTransitions || {},
        elements: serialized.elements
    });
};

export function updateHistoryUI() {
    const undoBtn = $('undo');
    const redoBtn = $('redo');
    const dirtyBadge = $('dirty');
    if (undoBtn) undoBtn.disabled = state.hist.index <= 0 && !state.hist.timer;
    if (redoBtn) redoBtn.disabled = state.hist.index >= state.hist.stack.length - 1 || !!state.hist.timer;
    if (dirtyBadge) dirtyBadge.hidden = !state.dirty;
    document.title = `${state.dirty ? '• ' : ''}${state.overlay.name || 'Overlay'} — StreamPulse Editor`;
}

export function pushHistory() {
    clearTimeout(state.hist.timer);
    state.hist.timer = null;
    syncWorkingStateForCurrentPage(state.curPage);
    const current = snapshot();
    if (current !== state.hist.stack[state.hist.index]) {
        state.hist.stack.length = state.hist.index + 1;
        state.hist.stack.push(current);
        if (state.hist.stack.length > 35) state.hist.stack.shift();
        state.hist.index = state.hist.stack.length - 1;
    }
    state.dirty = current !== state.savedSnapshot;
    updateHistoryUI();
}

export function changed(immediate = false) {
    syncWorkingStateForCurrentPage(state.curPage);
    state.dirty = true;
    clearTimeout(state.hist.timer);
    state.hist.timer = null;
    if (immediate) pushHistory();
    else {
        state.hist.timer = setTimeout(pushHistory, 450);
        updateHistoryUI();
    }
}

export function flushHistory() {
    if (state.hist.timer) pushHistory();
}

// Callbacks registered by other modules
let renderAllHandler = () => {};
let fitViewHandler = () => {};
let selectionChangeHandler = () => {};
let statusBarHandler = () => {};

export function registerRenderAll(fn) { renderAllHandler = fn; }
export function registerFitView(fn) { fitViewHandler = fn; }
export function registerSelectionChange(fn) { selectionChangeHandler = fn; }
export function registerStatusBar(fn) { statusBarHandler = fn; }

export function restore(json) {
    const s = normalizeLoaded(JSON.parse(json));
    state.overlay.name = s.name;
    state.overlay.canvas = s.canvas;
    state.overlay.elements = s.elements;
    state.overlay.pages = s.pages || defaultPages();
    state.overlay.variants = s.variants || defaultVariants();
    state.overlay.variableSetRotations = s.variableSetRotations || [];
    state.overlay.variableSetFollow = s.variableSetFollow || {};
    state.overlay.variableSetTransitions = s.variableSetTransitions || {};
    ensureCurPage();
    state.selectedIds = new Set([...state.selectedIds].filter(id => byId(id)));
    renderAllHandler();
    if (state.autoFit) fitViewHandler(true);
}

export function undo() {
    flushHistory();
    if (state.hist.index > 0) {
        state.hist.index--;
        restore(state.hist.stack[state.hist.index]);
        state.dirty = snapshot() !== state.savedSnapshot;
        updateHistoryUI();
    }
}

export function redo() {
    flushHistory();
    if (state.hist.index < state.hist.stack.length - 1) {
        state.hist.index++;
        restore(state.hist.stack[state.hist.index]);
        state.dirty = snapshot() !== state.savedSnapshot;
        updateHistoryUI();
    }
}

export function updateStatusBar() {
    statusBarHandler();
}

export function setSelection(ids, { light = false } = {}) {
    const next = new Set(ids);
    if (next.size === state.selectedIds.size && [...next].every(id => state.selectedIds.has(id))) return false;
    state.selectedIds = next;
    for (const [id, node] of state.nodes) node.classList.toggle('selected', state.selectedIds.has(id));
    selectionChangeHandler({ light });
    return true;
}

export function groupSelection() {
    const items = selectedElements();
    if (items.length < 2) {
        toast('Select two or more elements to group.', 'warn', 2000);
        return;
    }
    const id = uid('group');
    items.forEach(el => { el.group = id; el.groupName = ''; });
    renderAllHandler();
    changed(true);
    toast(`Grouped ${items.length} elements`, 'success', 1500);
}

export function ungroupSelection() {
    const items = selectedElements().filter(el => el.group);
    if (!items.length) return;
    const groups = new Set(items.map(el => el.group));
    state.overlay.elements.forEach(el => {
        if (groups.has(el.group)) { el.group = ''; el.groupName = ''; }
    });
    renderAllHandler();
    changed(true);
}
