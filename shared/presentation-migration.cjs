'use strict';

const { normalizeLayerMotion } = require('./element-motion.cjs');

function pickColor(val, fallback) {
    const s = String(val || '').trim();
    return s || fallback;
}

function makeBaseElement(id, type, name, rect, style = {}, extra = {}) {
    return {
        id,
        type,
        name: name || type,
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.max(24, Math.round(rect.w)),
        height: Math.max(20, Math.round(rect.h)),
        visible: extra.visible !== false,
        locked: extra.locked === true,
        ...(extra.group ? { group: extra.group, groupName: extra.groupName || 'Group' } : {}),
        motion: normalizeLayerMotion(extra.motion),
        style: {
            opacity: 1,
            background: 'transparent',
            borderRadius: 0,
            padding: 0,
            fontFamily: 'Inter',
            fontSize: 32,
            fontWeight: '400',
            color: '#FFFFFFFF',
            textAlign: 'center',
            verticalAlign: 'middle',
            lineHeight: 1.3,
            letterSpacing: 0,
            ...style
        },
        ...extra.fields
    };
}

function bgFromComposite(el) {
    if (el.bgMode === 'solid') return el.bgColor || '#111827FF';
    if (el.bgMode === 'gradient') return `linear-gradient(${Number(el.bgAngle) || 135}deg, ${el.bgColor || '#111827FF'}, ${el.bgColor2 || '#1E3A5FFF'})`;
    return 'transparent';
}

function migrateCompositeBlock(project, block) {
    const cw = project.canvas?.width || 1920;
    const ch = project.canvas?.height || 1080;
    const theme = project.theme || {};
    const comp = block.composite || { canvasWidth: 1200, canvasHeight: 540, cardWidth: 100, elements: [] };
    const padH = block.paddingH !== '' && block.paddingH != null ? Number(block.paddingH) : (theme.paddingH ?? 64);
    const maxCol = Math.min(cw, theme.maxColumnWidth || 1440);
    const requested = Number(block.style?.maxWidth) || 0;
    const outerW = Math.min(cw, Math.max(maxCol, requested + 2 * padH));
    const effPadH = Math.min(padH, Math.max(0, (outerW - requested) / 2));
    const cardW = Math.min(requested || Infinity, (outerW - 2 * effPadH) * (comp.cardWidth || 100) / 100);
    const scale = Math.min(cardW / Math.max(1, comp.canvasWidth || 1200), (ch * 0.9) / Math.max(1, comp.canvasHeight || 540));
    const boxW = (comp.canvasWidth || 1200) * scale;
    const boxH = (comp.canvasHeight || 540) * scale;
    const alignX = comp.cardAlignX || 'center';
    const alignY = comp.cardAlignY || 'center';
    const originX = alignX === 'left' ? padH : alignX === 'right' ? cw - padH - boxW : (cw - boxW) / 2;
    const originY = alignY === 'top' ? (theme.paddingV ?? 40) : alignY === 'bottom' ? ch - (theme.paddingV ?? 40) - boxH : (ch - boxH) / 2;

    const elements = [];
    for (let i = 0; i < (comp.elements || []).length; i++) {
        const el = comp.elements[i];
        if (!el || el.enabled === false) continue;
        const rect = {
            x: originX + (Number(el.x) || 0) / 100 * boxW,
            y: originY + (Number(el.y) || 0) / 100 * boxH,
            w: Math.max(24, (Number(el.width) || 20) / 100 * boxW),
            h: Math.max(20, (Number(el.height) || 12) / 100 * boxH)
        };
        const commonStyle = {
            opacity: el.opacity ?? 1,
            background: bgFromComposite(el),
            padding: Math.round((Number(el.padding) || 0) * scale),
            borderRadius: Math.round((Number(el.radius) || 0) * scale),
            borderWidth: Math.round((Number(el.borderWidth) || 0) * scale),
            borderColor: el.borderColor || '#FFFFFFFF',
            borderStyle: el.borderStyle || 'solid',
            fontFamily: el.fontFamily || theme.contentFont || 'Inter',
            fontSize: Math.max(10, Math.round((Number(el.fontSize) || 32) * scale)),
            fontWeight: String(el.fontWeight || '400'),
            color: pickColor(el.color, theme.textColor || '#FFFFFFFF'),
            textAlign: el.align || 'center',
            verticalAlign: el.verticalAlign === 'start' ? 'top' : el.verticalAlign === 'end' ? 'bottom' : 'middle',
            lineHeight: el.lineHeight || 1.2,
            letterSpacing: Math.round((Number(el.letterSpacing) || 0) * (Number(el.fontSize) || 32) * scale),
            ...(el.italic ? { fontStyle: 'italic' } : {}),
            ...(el.textShadow ? { textShadow: '0 2px 10px rgba(0,0,0,0.65)' } : {}),
            ...(el.textAnimation && el.textAnimation.type !== 'none' ? { textAnimation: { ...el.textAnimation } } : {})
        };
        const extra = {
            locked: el.locked === true,
            group: el.groupId || '',
            groupName: el.groupName || '',
            motion: el.motion
        };
        const id = el.id || `migrated-${i + 1}`;
        if (el.type === 'image') {
            elements.push(makeBaseElement(id, 'image', el.name || 'Image', rect, {
                ...commonStyle,
                objectFit: el.fit || 'contain'
            }, { ...extra, fields: { src: el.mediaUrl || '' } }));
        } else if (el.type === 'shape') {
            elements.push(makeBaseElement(id, 'shape', el.name || 'Shape', rect, {
                ...commonStyle,
                background: el.bgMode === 'transparent' ? (el.color || '#38BDF8FF') : bgFromComposite(el)
            }, { ...extra, fields: { content: el.text || '' } }));
        } else if (el.type === 'icon') {
            elements.push(makeBaseElement(id, 'text', el.name || 'Icon', rect, commonStyle, {
                ...extra,
                fields: { content: el.text || '' }
            }));
        } else {
            elements.push(makeBaseElement(id, 'text', el.name || (el.type === 'number' ? 'Number' : 'Text'), rect, commonStyle, {
                ...extra,
                fields: {
                    content: el.text || '',
                    textFit: el.textFit === 'wrap' ? 'none' : 'shrink',
                    ...(el.numberAnim ? { numberAnim: { ...el.numberAnim } } : {})
                }
            }));
        }
    }
    return elements;
}

function migrateSlideToNative(project, block) {
    if (!project || !block || block.type === 'spacer') return [];
    const cw = project.canvas?.width || 1920;
    const ch = project.canvas?.height || 1080;
    const theme = project.theme || {};
    const st = block.style || {};
    const hFont = st.headingFont || theme.headingFont || 'Montserrat';
    const cFont = st.contentFont || theme.contentFont || 'Inter';
    const hSize = Number(st.headingSize) || theme.headingSize || 48;
    const cSize = Number(st.contentSize) || theme.contentSize || 28;
    const hWeight = st.headingWeight || theme.headingWeight || '700';
    const cWeight = st.contentWeight || theme.contentWeight || '400';
    const hColor = pickColor(st.headingColor, theme.accentColor || '#F8FAFCFF');
    const cColor = pickColor(st.contentColor, theme.textColor || '#F3F4F6FF');
    const sColor = pickColor(st.subtitleColor, theme.subtitleColor || '#94A3B8FF');
    const align = st.align || 'center';
    const padX = Math.round(cw * 0.1);
    const colW = cw - padX * 2;
    const existingNative = Array.isArray(block.nativeCanvas?.elements) ? JSON.parse(JSON.stringify(block.nativeCanvas.elements)) : [];

    let migrated = [];
    if (block.type === 'composite') {
        migrated = migrateCompositeBlock(project, block);
    } else if (block.type === 'divider') {
        migrated.push(makeBaseElement(`${block.id}-divider`, 'shape', 'Divider', {
            x: Math.round(cw * 0.2), y: Math.round(ch / 2 - 2), w: Math.round(cw * 0.6), h: 4
        }, {
            shape: 'line',
            borderWidth: 4,
            background: pickColor(theme.dividerColor, '#38BDF888')
        }));
    } else if (block.type === 'split-row') {
        const mediaLeft = block.mediaPosition !== 'right';
        const mediaW = Math.min(Math.round(colW * 0.44), Number(block.mediaWidth) || 520);
        const mediaH = Number(block.mediaHeight) || Math.round(mediaW * 0.75);
        const gap = 48;
        const textW = Math.max(240, colW - mediaW - gap);
        const mediaX = mediaLeft ? padX : padX + textW + gap;
        const textX = mediaLeft ? padX + mediaW + gap : padX;
        const mediaY = Math.round((ch - mediaH) / 2);
        if (block.mediaUrl) {
            const mediaType = block.mediaKind === 'video' ? 'video' : 'image';
            migrated.push(makeBaseElement(`${block.id}-media`, mediaType, 'Media', {
                x: mediaX, y: mediaY, w: mediaW, h: mediaH
            }, {
                borderRadius: Number(block.mediaRadius) || 12,
                objectFit: block.mediaFit === 'contain-blur' ? 'contain' : (block.mediaFit || 'cover')
            }, {
                fields: {
                    src: block.mediaUrl,
                    ...(mediaType === 'video' ? {
                        video: {
                            autoplay: block.mediaAutoplay !== false,
                            loop: block.mediaLoop !== false,
                            sound: block.mediaMuted === false,
                            volume: block.mediaVolume ?? 80
                        }
                    } : {})
                }
            }));
        }
        let cursorY = Math.round(ch * 0.28);
        if (block.title) {
            const h = Math.round(hSize * 1.6);
            migrated.push(makeBaseElement(`${block.id}-title`, 'text', 'Title', {
                x: textX, y: cursorY, w: textW, h
            }, { fontFamily: hFont, fontSize: hSize, fontWeight: hWeight, color: hColor, textAlign: 'left', verticalAlign: 'middle' }, { fields: { content: block.title } }));
            cursorY += h + 16;
        }
        if (block.subtitle) {
            const h = Math.round(cSize * 1.5);
            migrated.push(makeBaseElement(`${block.id}-subtitle`, 'text', 'Subtitle', {
                x: textX, y: cursorY, w: textW, h
            }, { fontFamily: cFont, fontSize: cSize, fontWeight: cWeight, color: sColor, textAlign: 'left', verticalAlign: 'middle' }, { fields: { content: block.subtitle } }));
            cursorY += h + 16;
        }
        if (block.content) {
            migrated.push(makeBaseElement(`${block.id}-body`, 'text', 'Body', {
                x: textX, y: cursorY, w: textW, h: Math.max(120, Math.round(ch * 0.42))
            }, { fontFamily: cFont, fontSize: cSize, fontWeight: cWeight, color: cColor, textAlign: 'left', verticalAlign: 'top', lineHeight: theme.lineHeight || 1.6 }, { fields: { content: block.content } }));
        }
    } else if (block.type === 'media') {
        let cursorY = Math.round(ch * 0.12);
        if (block.title) {
            const h = Math.round(hSize * 1.5);
            migrated.push(makeBaseElement(`${block.id}-title`, 'text', 'Title', {
                x: padX, y: cursorY, w: colW, h
            }, { fontFamily: hFont, fontSize: hSize, fontWeight: hWeight, color: hColor, textAlign: align }, { fields: { content: block.title } }));
            cursorY += h + 24;
        }
        const mediaW = Math.min(colW, Number(block.mediaWidth) || Math.round(cw * 0.6));
        const mediaH = Number(block.mediaHeight) || Math.min(Math.round(ch * 0.56), Math.round(mediaW * 9 / 16));
        if (block.mediaUrl) {
            const mediaType = block.mediaKind === 'video' ? 'video' : 'image';
            migrated.push(makeBaseElement(`${block.id}-media`, mediaType, 'Media', {
                x: Math.round((cw - mediaW) / 2), y: cursorY, w: mediaW, h: mediaH
            }, {
                borderRadius: Number(block.mediaRadius) || 12,
                objectFit: block.mediaFit === 'contain-blur' ? 'contain' : (block.mediaFit || 'cover')
            }, {
                fields: {
                    src: block.mediaUrl,
                    ...(mediaType === 'video' ? {
                        video: {
                            autoplay: block.mediaAutoplay !== false,
                            loop: block.mediaLoop !== false,
                            sound: block.mediaMuted === false,
                            volume: block.mediaVolume ?? 80
                        }
                    } : {})
                }
            }));
            cursorY += mediaH + 20;
        }
        if (block.caption) {
            migrated.push(makeBaseElement(`${block.id}-caption`, 'text', 'Caption', {
                x: padX, y: cursorY, w: colW, h: Math.round(cSize * 1.8)
            }, { fontFamily: cFont, fontSize: cSize, fontWeight: cWeight, color: sColor, textAlign: align }, { fields: { content: block.caption } }));
        }
    } else if (block.type === 'logo-strip') {
        let cursorY = Math.round(ch * 0.25);
        if (block.title) {
            const h = Math.round(hSize * 1.5);
            migrated.push(makeBaseElement(`${block.id}-title`, 'text', 'Title', {
                x: padX, y: cursorY, w: colW, h
            }, { fontFamily: hFont, fontSize: hSize, fontWeight: hWeight, color: hColor, textAlign: align }, { fields: { content: block.title } }));
            cursorY += h + 40;
        }
        const logos = (block.logos || []).filter(lg => lg && (lg.url || lg.label));
        const count = Math.max(1, logos.length);
        const gap = Number(block.logoGap) || 48;
        const logoH = Number(block.logoHeight) || 96;
        const itemW = Math.min(260, Math.floor((colW - gap * (count - 1)) / count));
        const totalW = count * itemW + (count - 1) * gap;
        let x = Math.round((cw - totalW) / 2);
        logos.forEach((lg, idx) => {
            if (lg.url) {
                migrated.push(makeBaseElement(`${block.id}-logo-${idx + 1}`, 'image', lg.label || `Logo ${idx + 1}`, {
                    x, y: cursorY, w: itemW, h: logoH
                }, { objectFit: 'contain' }, { fields: { src: lg.url } }));
            } else if (lg.label) {
                migrated.push(makeBaseElement(`${block.id}-logo-${idx + 1}`, 'text', lg.label, {
                    x, y: cursorY, w: itemW, h: logoH
                }, { fontFamily: cFont, fontSize: cSize, fontWeight: cWeight, color: cColor, textAlign: 'center' }, { fields: { content: lg.label } }));
            }
            x += itemW + gap;
        });
    } else {
        // featured, section, paragraph, role-split, roster
        const parts = [];
        if (block.title) parts.push({ id: `${block.id}-title`, name: 'Title', text: block.title, font: hFont, size: block.type === 'featured' ? Math.round(hSize * 1.45) : hSize, weight: hWeight, color: hColor, h: Math.round((block.type === 'featured' ? hSize * 1.45 : hSize) * 1.55) });
        if (block.subtitle) parts.push({ id: `${block.id}-subtitle`, name: 'Subtitle', text: block.subtitle, font: cFont, size: cSize, weight: cWeight, color: sColor, h: Math.round(cSize * 1.5) });
        let body = '';
        if (block.type === 'role-split') {
            body = (block.rows || []).filter(r => r && r.checked !== false).map(r => [r.role, r.name].filter(Boolean).join(' — ')).join('\n');
        } else if (block.type === 'roster') {
            body = (block.names || []).filter(n => n && n.checked !== false).map(n => n.editedName || n.name).filter(Boolean).join('\n');
        } else if (block.content) {
            body = block.content;
        }
        if (body) {
            const lines = body.split('\n').length;
            const bodyH = Math.min(Math.round(ch * 0.62), Math.max(Math.round(cSize * 2), Math.round(lines * cSize * (theme.lineHeight || 1.55))));
            parts.push({ id: `${block.id}-body`, name: 'Body', text: body, font: cFont, size: cSize, weight: cWeight, color: cColor, h: bodyH });
        }
        const totalH = parts.reduce((acc, part) => acc + part.h, 0) + Math.max(0, parts.length - 1) * 24;
        let cursorY = Math.max(48, Math.round((ch - totalH) / 2));
        for (const part of parts) {
            migrated.push(makeBaseElement(part.id, 'text', part.name, {
                x: padX, y: cursorY, w: colW, h: part.h
            }, {
                fontFamily: part.font,
                fontSize: part.size,
                fontWeight: part.weight,
                color: part.color,
                textAlign: align,
                verticalAlign: 'middle',
                lineHeight: theme.lineHeight || 1.5
            }, { fields: { content: part.text } }));
            cursorY += part.h + 24;
        }
    }

    const usedIds = new Set(migrated.map(el => el.id));
    for (const el of existingNative) {
        let id = el.id || 'layer';
        let suffix = 2;
        while (usedIds.has(id)) id = `${el.id || 'layer'}-${suffix++}`;
        usedIds.add(id);
        migrated.push({ ...el, id });
    }
    return migrated.slice(0, 100);
}

module.exports = { migrateSlideToNative };
