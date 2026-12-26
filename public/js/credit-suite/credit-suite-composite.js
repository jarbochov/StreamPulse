import { applyCreditTextEffects } from './credit-suite-text-effects.js';
import { buildSnapModel, computeSmartMoveSnap, computeSmartResizeSnap } from '../editor-geometry.js';

export function renderCompositeCard(block, { theme, fontStack, color, applyBorder, interactive }) {
    const config = block.composite;
    const canvas = document.createElement('div');
    canvas.className = 'cs-composite-canvas';
    canvas.style.aspectRatio = `${config.canvasWidth} / ${config.canvasHeight}`;
    for (const element of config.elements) {
        if (!element.enabled) continue;
        const node = document.createElement('div');
        node.className = 'cs-composite-element';
        node.dataset.compositeId = element.id;
        Object.assign(node.style, {
            left: `${element.x}%`, top: `${element.y}%`, width: `${element.width}%`, height: `${element.height}%`,
            fontFamily: fontStack(element.fontFamily || block.style.contentFont || theme.contentFont),
            fontSize: `${element.fontSize / config.canvasWidth * 100}cqw`,
            fontWeight: element.fontWeight, color: color(element.color),
            fontStyle: element.italic ? 'italic' : 'normal',
            lineHeight: String(element.lineHeight), letterSpacing: `${element.letterSpacing}em`,
            textAlign: element.align, justifyContent: element.verticalAlign,
            opacity: String(element.opacity),
            padding: `${element.padding / config.canvasWidth * 100}cqw`,
            borderRadius: `${element.radius / config.canvasWidth * 100}cqw`,
            background: element.bgMode === 'transparent' ? 'transparent' : element.bgMode === 'gradient'
                ? `linear-gradient(${element.bgAngle}deg, ${color(element.bgColor)}, ${color(element.bgColor2)})`
                : color(element.bgColor)
        });
        applyCreditTextEffects(node, element, color, '0 2px 6px #000000CC');
        if (element.type === 'image') {
            if (element.mediaUrl) {
                const image = document.createElement('img');
                image.src = element.mediaUrl;
                image.alt = element.name;
                image.style.objectFit = element.fit;
                image.draggable = false;
                node.append(image);
            }
        } else if (element.type === 'icon') {
            const icon = document.createElement('i');
            icon.className = element.iconClass;
            icon.style.alignSelf = element.align === 'left' ? 'flex-start' : element.align === 'right' ? 'flex-end' : 'center';
            icon.setAttribute('aria-hidden', 'true');
            node.append(icon);
        } else if (element.text) {
            const text = document.createElement('div');
            text.className = 'cs-composite-text';
            text.dataset.compositeFit = element.textFit;
            text.textContent = element.text;
            node.append(text);
        }
        applyBorder(node, {
            borderStyle: element.borderStyle, borderWidth: element.borderWidth,
            borderRadius: element.radius,
            borderColor: color(element.borderColor), borderColor2: color(element.borderColor2),
            borderAnim: element.borderAnim, borderAnimSpeed: element.borderAnimSpeed,
            boxDims: {
                w: Math.max(1, config.canvasWidth * element.width / 100),
                h: Math.max(1, config.canvasHeight * element.height / 100)
            }
        });
        node.style.borderRadius = `${element.radius / config.canvasWidth * 100}cqw`;
        if (interactive && !element.locked) {
            const handle = document.createElement('span');
            handle.className = 'cs-composite-resize';
            handle.title = 'Drag to resize this element';
            node.append(handle);
        }
        canvas.append(node);
    }
    return canvas;
}

export function fitCompositeText(root, force = false) {
    if (!window.OverlayShared?.fitText) return;
    for (const text of root.querySelectorAll('.cs-composite-text[data-composite-fit="shrink"]')) {
        if (!text.clientWidth || !text.clientHeight) continue;
        const style = getComputedStyle(text.parentElement);
        const base = parseFloat(style.fontSize);
        if (!Number.isFinite(base) || base <= 0) continue;
        const height = text.parentElement.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
        if (!Number.isFinite(height) || height <= 0) continue;
        const probeText = text._numAnimState?.lastTargetText || text._rawText || text.textContent;
        const compositeKey = `${text.clientWidth}x${Math.round(height)}|${base}|${style.fontFamily}|${probeText}`;
        if (!force && text._compositeFitKey === compositeKey && text._compositeFitEm) {
            text.style.fontSize = `${text._compositeFitEm}em`;
            continue;
        }
        if (force) text._fitKey = '';
        const previousHeight = text.style.height;
        // Fit against the available element box, not the font's natural line box.
        text.style.height = `${height}px`;
        window.OverlayShared.fitText(text, {
            textFit: 'shrink', width: text.clientWidth, height,
            style: { fontSize: base, fontFamily: style.fontFamily }
        }, probeText);
        const fitted = parseFloat(text.style.fontSize);
        if (Number.isFinite(fitted) && fitted > 0) {
            const em = fitted / base;
            text.style.fontSize = `${em}em`;
            text._compositeFitKey = compositeKey;
            text._compositeFitEm = em;
        }
        text.style.height = previousHeight;
    }
}

export function retainCompositeElements(current, next, before, block) {
    if (before?.type !== 'composite' || block.type !== 'composite') return;
    const frame = value => JSON.stringify({ ...value, composite: { ...value.composite, elements: [] } });
    if (frame(before) !== frame(block)) return;
    const old = new Map(before.composite.elements.map(element => [element.id, element]));
    for (const element of block.composite.elements) {
        if (JSON.stringify(old.get(element.id)) !== JSON.stringify(element)) continue;
        const selector = `.cs-composite-element[data-composite-id="${CSS.escape(element.id)}"]`;
        const previousNode = current.querySelector(selector), nextNode = next.querySelector(selector);
        if (!previousNode || !nextNode) continue;
        previousNode.dataset.csRetainedNumberScope = '1';
        nextNode.replaceWith(previousNode);
    }
}

export function compositeSelection(block, state) {
    if (state.store.compositeElementOwner !== `${state.store.project.id}:${block.id}`) return [];
    const ids = state.store.compositeElementIds || [state.store.compositeElementId];
    return block.composite.elements.filter(element => ids.includes(element.id));
}

export function selectCompositeElement(state, blockId, elementId, { toggle = false, preserve = false, individual = false } = {}) {
    const block = state.store.project?.blocks.find(item => item.id === blockId);
    if (!block?.composite) return;
    const ids = new Set(compositeSelection(block, state).map(item => item.id));
    const element = block.composite.elements.find(item => item.id === elementId);
    if (!element) return;
    const members = !individual && element.groupId ? block.composite.elements.filter(item => item.groupId === element.groupId).map(item => item.id) : [elementId];
    if (toggle && members.every(id => ids.has(id)) && ids.size > members.length) members.forEach(id => ids.delete(id));
    else if (!(preserve && ids.has(elementId))) {
        if (!toggle) ids.clear();
        members.forEach(id => ids.add(id));
    }
    state.store.compositeElementIds = [...ids];
    state.store.compositeElementId = ids.has(elementId) ? elementId : [...ids][0];
    state.store.compositeElementOwner = `${state.store.project.id}:${blockId}`;
    try { localStorage.setItem(`sp_cs_element_${state.store.project.id}_${blockId}`, state.store.compositeElementId); } catch {}
    state.setSelection('block', blockId, null, { composite: true });
}

export function removeCompositeLayers(state, blockId, ids) {
    const selected = new Set(ids);
    if (!selected.size) return;
    state.store.compositeKeyboardTarget = true;
    state.mutateProject(project => {
        const block = project.blocks.find(item => item.id === blockId);
        if (block?.type === 'composite') block.composite.elements = block.composite.elements.filter(item => !selected.has(item.id));
    }, { reason: 'project-structure' });
}

export function mountCompositeStageControls(root, state, { onDragStart = () => {} } = {}) {
    let drag = null, raf = 0, pending = null;
    const round1 = value => Math.round(value * 10) / 10;
    const paintGuides = guides => {
        if (!drag?.guideLayer) return;
        const layer = drag.guideLayer;
        layer.replaceChildren();
        for (const guide of guides.filter(item => item.kind === 'line')) {
            const line = document.createElement('span');
            line.className = `cs-composite-snap-line ${guide.axis === 'v' ? 'vertical' : 'horizontal'}`;
            if (guide.axis === 'v') Object.assign(line.style, {
                left: `${guide.pos / drag.canvasWidth * 100}%`, top: `${guide.start / drag.canvasHeight * 100}%`,
                height: `${(guide.end - guide.start) / drag.canvasHeight * 100}%`
            });
            else Object.assign(line.style, {
                top: `${guide.pos / drag.canvasHeight * 100}%`, left: `${guide.start / drag.canvasWidth * 100}%`,
                width: `${(guide.end - guide.start) / drag.canvasWidth * 100}%`
            });
            layer.append(line);
        }
    };
    const paint = () => {
        raf = 0;
        if (!drag || !pending) return;
        for (const item of drag.items) {
            if (item.node && !item.node.isConnected) {
                item.node = root.querySelector(`.cs-block[data-block-id="${CSS.escape(drag.blockId)}"] .cs-composite-element[data-composite-id="${CSS.escape(item.id)}"]`);
            }
            if (item.node) Object.assign(item.node.style, Object.fromEntries(Object.entries(pending[item.id]).map(([key, value]) => [
                key === 'x' ? 'left' : key === 'y' ? 'top' : key, `${value}%`
            ])));
        }
        paintGuides(drag.guides || []);
    };
    const move = event => {
        if (!drag || event.pointerId !== drag.pointerId) return;
        const dx = (event.clientX - drag.startX) / drag.rect.width * 100;
        const dy = (event.clientY - drag.startY) / drag.rect.height * 100;
        const { original: e, bounds } = drag;
        const clamp = window.StreamPulseCreditSuiteEngine.clamp;
        let snapX = 0, snapY = 0, guides = [];
        if (!event.altKey && drag.snapEnabled) {
            const w = drag.canvasWidth, h = drag.canvasHeight;
            const threshold = 6 * w / drag.rect.width;
            if (drag.resize) {
                const original = { x: e.x * w / 100, y: e.y * h / 100, w: e.width * w / 100, h: e.height * h / 100 };
                const result = computeSmartResizeSnap(original, 'se', dx * w / 100, dy * h / 100,
                    drag.snapModel, threshold, { dimensions: false });
                snapX = (result.w - original.w) * 100 / w - dx;
                snapY = (result.h - original.h) * 100 / h - dy;
                guides = result.guides;
            } else {
                const result = computeSmartMoveSnap({
                    x: (bounds.x + dx) * w / 100, y: (bounds.y + dy) * h / 100,
                    w: (bounds.right - bounds.x) * w / 100, h: (bounds.bottom - bounds.y) * h / 100
                }, drag.snapModel, threshold, { spacing: false });
                snapX = result.dx * 100 / w; snapY = result.dy * 100 / h; guides = result.guides;
            }
        }
        const rdx = round1(clamp(dx + snapX, -bounds.x, 100 - bounds.right, 0));
        const rdy = round1(clamp(dy + snapY, -bounds.y, 100 - bounds.bottom, 0));
        drag.guides = guides;
        pending = drag.resize ? { [e.id]: {
            width: round1(clamp(e.width + dx + snapX, 1, 100 - e.x, e.width)),
            height: round1(clamp(e.height + dy + snapY, 1, 100 - e.y, e.height))
        } } : Object.fromEntries(drag.items.map(({ original }) => [original.id, {
            x: round1(original.x + rdx),
            y: round1(original.y + rdy)
        }]));
        if (!raf) raf = requestAnimationFrame(paint);
    };
    const finish = event => {
        if (!drag || event.pointerId !== drag.pointerId) return;
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        const previous = drag, values = pending;
        drag = pending = null;
        previous.guideLayer?.remove();
        if (event?.type === 'pointercancel') {
            for (const item of previous.items) if (item.node) Object.assign(item.node.style, Object.fromEntries(['x', 'y', 'width', 'height'].map(key => [
                key === 'x' ? 'left' : key === 'y' ? 'top' : key, `${item.original[key]}%`
            ])));
        } else if (values && state.store.project?.id === previous.projectId) {
            state.mutateProject(project => {
                for (const item of project.blocks.find(b => b.id === previous.blockId)?.composite?.elements || []) {
                    if (values[item.id]) Object.assign(item, values[item.id]);
                }
            }, { reason: 'project', undoGroup: '' });
        }
    };
    const down = event => {
        if (drag) return;
        let node = event.target.closest('.cs-composite-element');
        const blockId = node?.closest('.cs-block')?.dataset.blockId;
        const block = state.store.project?.blocks.find(b => b.id === blockId);
        const item = block?.composite?.elements.find(e => e.id === node.dataset.compositeId);
        if (!item || event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        const toggle = event.shiftKey || event.metaKey || event.ctrlKey;
        selectCompositeElement(state, blockId, item.id, { toggle, preserve: !toggle });
        if (toggle) return;
        node = root.querySelector(`.cs-block[data-block-id="${CSS.escape(blockId)}"] .cs-composite-element[data-composite-id="${CSS.escape(item.id)}"]`);
        if (!node?.parentElement) return;
        const rect = node.parentElement.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const selected = compositeSelection(block, state);
        if (selected.some(element => element.locked || ['x', 'y', 'width', 'height'].some(key => element.variableBindings?.[key]))) {
            node.title = 'Unlock layers and unlink variable-bound geometry before dragging or resizing.';
            return;
        }
        onDragStart();
        const items = selected.map(original => ({ id: original.id, original,
            node: node.parentElement.querySelector(`[data-composite-id="${CSS.escape(original.id)}"]`) }));
        const { canvasWidth, canvasHeight } = block.composite;
        const selectedIds = new Set(selected.map(element => element.id));
        const snapModel = buildSnapModel(block.composite.elements.filter(element => element.enabled && !selectedIds.has(element.id))
            .map(element => ({ id: element.id, x: element.x * canvasWidth / 100, y: element.y * canvasHeight / 100,
                w: element.width * canvasWidth / 100, h: element.height * canvasHeight / 100 })), canvasWidth, canvasHeight);
        const guideLayer = document.createElement('div');
        guideLayer.className = 'cs-composite-snap-guides';
        node.parentElement.append(guideLayer);
        drag = { node, blockId, projectId: state.store.project.id, pointerId: event.pointerId, id: item.id, original: item, items,
            canvasWidth, canvasHeight, snapModel, guideLayer, snapEnabled: state.store.compositeSnapEnabled !== false,
            bounds: { x: Math.min(...selected.map(e => e.x)), y: Math.min(...selected.map(e => e.y)),
                right: Math.max(...selected.map(e => e.x + e.width)), bottom: Math.max(...selected.map(e => e.y + e.height)) },
            resize: selected.length === 1 && Boolean(event.target.closest('.cs-composite-resize')),
            startX: event.clientX, startY: event.clientY, rect };
    };
    const cancelOnBlur = () => {
        if (drag) finish({ type: 'pointercancel', pointerId: drag.pointerId });
    };
    root.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    window.addEventListener('blur', cancelOnBlur);
    return () => {
        if (raf) cancelAnimationFrame(raf);
        drag?.guideLayer?.remove();
        drag = pending = null;
        root.removeEventListener('pointerdown', down);
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
        window.removeEventListener('blur', cancelOnBlur);
    };
}
