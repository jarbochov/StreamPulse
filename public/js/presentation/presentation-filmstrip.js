import { esc } from '../editor/editor-state.js';

const BUILTIN_SLIDE_TEMPLATES = Object.freeze([
    {
        id: 'tpl-title-hero',
        name: 'Title Hero',
        category: 'Starter',
        builtin: true,
        cue: { advance: 'hold', dwellSec: 8, background: { mode: 'gradient', color1: '#0b1024', color2: '#1b2b52', angle: 145 } },
        elements: [
            { id: 'hero-kicker', type: 'text', name: 'Kicker', morphId: 'kicker', x: 160, y: 310, width: 1600, height: 64, content: 'SEGMENT TITLE', style: { fontFamily: 'sans-serif', fontSize: 28, lineHeight: 1.2, letterSpacing: 6, textAlign: 'center', verticalAlign: 'top', color: '#38bdf8', fontWeight: '600', background: 'transparent' } },
            { id: 'hero-heading', type: 'text', name: 'Headline', morphId: 'headline', x: 140, y: 390, width: 1640, height: 180, content: 'Main Presentation Title', style: { fontFamily: 'sans-serif', fontSize: 88, lineHeight: 1.2, textAlign: 'center', verticalAlign: 'top', color: '#ffffff', fontWeight: '700', background: 'transparent' } },
            { id: 'hero-sub', type: 'text', name: 'Subtitle', morphId: 'subtitle', x: 260, y: 590, width: 1400, height: 90, content: 'Supporting subtitle or talking point', style: { fontFamily: 'sans-serif', fontSize: 36, lineHeight: 1.2, textAlign: 'center', verticalAlign: 'top', color: '#cbd5e1', fontWeight: '400', background: 'transparent' } }
        ]
    },
    {
        id: 'tpl-split-showcase',
        name: 'Split Media + Copy',
        category: 'Starter',
        builtin: true,
        cue: { advance: 'hold', dwellSec: 8, background: { mode: 'solid', color1: '#0a0d16' } },
        elements: [
            { id: 'split-panel', type: 'shape', name: 'Left Panel', morphId: 'card', x: 80, y: 120, width: 780, height: 840, style: { background: 'rgba(15,23,42,0.86)', borderColor: 'rgba(56,189,248,0.35)', borderWidth: 2, borderRadius: 24 } },
            { id: 'split-title', type: 'text', name: 'Heading', morphId: 'headline', x: 130, y: 180, width: 680, height: 110, content: 'Key Takeaway', style: { fontFamily: 'sans-serif', fontSize: 56, lineHeight: 1.2, color: '#ffffff', textAlign: 'left', verticalAlign: 'top', fontWeight: '700', background: 'transparent' } },
            { id: 'split-body', type: 'markdown', name: 'Bullet Points', morphId: 'body', x: 130, y: 310, width: 680, height: 580, content: '- First talking point\n- Second key insight\n- Call to action', style: { fontFamily: 'sans-serif', fontSize: 34, color: '#e2e8f0', textAlign: 'left', verticalAlign: 'top', lineHeight: 1.5, background: 'transparent' } },
            { id: 'split-frame', type: 'cutout', name: 'Media / Camera Window', morphId: 'camera', x: 920, y: 120, width: 920, height: 840, cutoutShape: 'rectangle', style: { borderRadius: 24, borderWidth: 3, borderColor: '#38bdf8' } }
        ]
    },
    {
        id: 'tpl-lower-third',
        name: 'Transparent Lower Third',
        category: 'Starter',
        builtin: true,
        cue: { advance: 'hold', dwellSec: 8, background: { mode: 'transparent' } },
        elements: [
            { id: 'lt-card', type: 'shape', name: 'Lower Third Bar', morphId: 'card', x: 96, y: 840, width: 1080, height: 156, style: { background: 'rgba(9,13,24,0.88)', borderColor: '#38bdf8', borderWidth: 2, borderRadius: 18 } },
            { id: 'lt-title', type: 'text', name: 'Speaker / Topic', morphId: 'headline', x: 136, y: 862, width: 1000, height: 64, content: 'Guest Name or Topic', style: { fontFamily: 'sans-serif', fontSize: 44, lineHeight: 1.2, color: '#ffffff', textAlign: 'left', verticalAlign: 'top', fontWeight: '700', background: 'transparent' } },
            { id: 'lt-sub', type: 'text', name: 'Role / Detail', morphId: 'subtitle', x: 136, y: 928, width: 1000, height: 48, content: 'Role, handle, or segment caption', style: { fontFamily: 'sans-serif', fontSize: 28, lineHeight: 1.2, color: '#94a3b8', textAlign: 'left', verticalAlign: 'top', fontWeight: '400', background: 'transparent' } }
        ]
    },
    {
        id: 'tpl-blank-transparent',
        name: 'Blank Transparent',
        category: 'Starter',
        builtin: true,
        cue: { advance: 'hold', dwellSec: 8, background: { mode: 'transparent' } },
        elements: []
    },
    {
        id: 'tpl-bars-tone',
        name: 'Technical Slate (Bars & Tone)',
        category: 'Broadcast',
        builtin: true,
        cue: { advance: 'hold', dwellSec: 8, background: { mode: 'solid', color1: '#000000' } },
        elements: [
            { id: 'bt-embed', type: 'embed', name: 'Broadcast Bars & Tone', src: '/overlays/bars-tone.html?pattern=smpte-hd&hud=1&controls=0&embed=1', x: 0, y: 0, width: 1920, height: 1080, style: { borderRadius: 0 } }
        ]
    }
]);

export function slideBgCss(projectBg, slideBg) {
    const bg = (slideBg && slideBg.mode && slideBg.mode !== 'inherit') ? slideBg : null;
    if (!bg) {
        if (!projectBg || projectBg.type === 'transparent') return 'repeating-conic-gradient(#1f2430 0% 25%, #161a24 0% 50%) 50% / 12px 12px';
        if (projectBg.type === 'gradient') {
            const stops = Array.isArray(projectBg.paletteColors) && projectBg.paletteColors.length >= 2
                ? projectBg.paletteColors.join(', ')
                : `${projectBg.color1 || '#07080c'}, ${projectBg.color2 || '#11141f'}`;
            return `linear-gradient(${projectBg.angle ?? 180}deg, ${stops})`;
        }
        if (projectBg.type === 'image' && projectBg.mediaUrl) return `center / cover no-repeat url("${projectBg.mediaUrl.replace(/"/g, '%22')}"), ${projectBg.color1 || '#07080c'}`;
        if (projectBg.type === 'pattern') return `radial-gradient(circle at 30% 30%, ${projectBg.patternColor || '#38bdf8'}44, transparent 60%), ${projectBg.color1 || '#07080c'}`;
        return projectBg.color1 || '#0b0e18';
    }
    if (bg.mode === 'transparent') return 'repeating-conic-gradient(#1f2430 0% 25%, #161a24 0% 50%) 50% / 12px 12px';
    if (bg.mode === 'solid') return bg.color1 || '#07080c';
    if (bg.mode === 'gradient') {
        const stops = Array.isArray(bg.paletteColors) && bg.paletteColors.length >= 2
            ? bg.paletteColors.join(', ')
            : `${bg.color1 || '#07080c'}, ${bg.color2 || '#11141f'}`;
        return `linear-gradient(${bg.angle ?? 180}deg, ${stops})`;
    }
    if (bg.mode === 'image' && bg.mediaUrl) return `center / cover no-repeat url("${bg.mediaUrl.replace(/"/g, '%22')}"), ${bg.color1 || '#07080c'}`;
    if (bg.mode === 'pattern') return `radial-gradient(circle at 30% 30%, ${bg.patternColor || '#38bdf8'}44, transparent 60%), ${bg.color1 || '#07080c'}`;
    return bg.color1 || '#0b0e18';
}

export function renderSlideThumbHtml(project, block, liveElements = null, activeCue = null, stepIndex = 0) {
    const engine = window.StreamPulseCreditSuiteEngine;
    const cw = Number(project?.canvas?.width) || 1920;
    const ch = Number(project?.canvas?.height) || 1080;
    const cue = activeCue || block?.cue || {};
    const bgCss = slideBgCss(project?.background, cue.background);
    const rawEls = liveElements || block?.nativeCanvas?.elements || [];
    const resolve = (stepIndex > 0 && typeof engine?.resolveElementStepState === 'function')
        ? el => engine.resolveElementStepState(el, stepIndex)
        : el => el;
    const els = rawEls.map(resolve).filter(el => el && el.visible !== false).slice(0, 24);

    const itemsHtml = els.map(el => {
        const left = Math.max(-10, Math.min(100, ((Number(el.x) || 0) / cw) * 100));
        const top = Math.max(-10, Math.min(100, ((Number(el.y) || 0) / ch) * 100));
        const width = Math.max(2, Math.min(110, ((Number(el.width) || 200) / cw) * 100));
        const height = Math.max(2, Math.min(110, ((Number(el.height) || 80) / ch) * 100));
        const st = el.style || {};
        const bg = st.background && st.background !== 'transparent' ? st.background
            : (el.type === 'cutout' ? 'repeating-linear-gradient(45deg, rgba(56,189,248,0.22) 0 4px, rgba(56,189,248,0.06) 4px 8px)'
                : el.type === 'shape' ? 'rgba(148,163,184,0.35)' : 'transparent');
        const border = el.type === 'cutout'
            ? '1px dashed rgba(56,189,248,0.85)'
            : (st.borderWidth > 0 && st.borderColor ? `1px solid ${st.borderColor}` : 'none');
        const radius = st.borderRadius ? `${Math.min(10, Math.round(st.borderRadius / 8))}px` : '0';
        if (el.type === 'image' && el.src) {
            return `<div class="ps-thumb-el" style="left:${left.toFixed(1)}%;top:${top.toFixed(1)}%;width:${width.toFixed(1)}%;height:${height.toFixed(1)}%;border-radius:${radius};background:center/cover no-repeat url('${esc(el.src)}');"></div>`;
        }
        if (el.type === 'text' || el.type === 'markdown' || el.type === 'random-text') {
            const text = String(el.content || el.name || '').replace(/[#*_`]/g, '').trim().slice(0, 60);
            const color = st.color || '#f8fafc';
            const align = st.textAlign || 'left';
            return `<div class="ps-thumb-el ps-thumb-text" style="left:${left.toFixed(1)}%;top:${top.toFixed(1)}%;width:${width.toFixed(1)}%;height:${height.toFixed(1)}%;background:${esc(bg)};border:${esc(border)};border-radius:${radius};color:${esc(color)};text-align:${esc(align)};">${esc(text)}</div>`;
        }
        return `<div class="ps-thumb-el" style="left:${left.toFixed(1)}%;top:${top.toFixed(1)}%;width:${width.toFixed(1)}%;height:${height.toFixed(1)}%;background:${esc(bg)};border:${esc(border)};border-radius:${radius};"></div>`;
    }).join('');

    return `<div class="ps-thumb-frame" style="aspect-ratio:${cw}/${ch};background:${bgCss};">${itemsHtml}</div>`;
}

export function listBuiltinSlideTemplates() {
    return BUILTIN_SLIDE_TEMPLATES;
}
