import { applyCreditTextEffects } from './credit-suite-text-effects.js';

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
        if (interactive) {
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

export function selectCompositeElement(state, blockId, elementId, { toggle = false, preserve = false } = {}) {
    const block = state.store.project.blocks.find(item => item.id === blockId);
    const ids = new Set(compositeSelection(block, state).map(item => item.id));
    if (toggle && ids.has(elementId) && ids.size > 1) ids.delete(elementId);
    else if (toggle || preserve && ids.has(elementId)) ids.add(elementId);
    else { ids.clear(); ids.add(elementId); }
    state.store.compositeElementIds = [...ids];
    state.store.compositeElementId = ids.has(elementId) ? elementId : [...ids][0];
    state.store.compositeElementOwner = `${state.store.project.id}:${blockId}`;
    try { localStorage.setItem(`sp_cs_element_${state.store.project.id}_${blockId}`, state.store.compositeElementId); } catch {}
    state.setSelection('block', blockId);
}

export function mountCompositeStageControls(root, state, { onDragStart = () => {} } = {}) {
    let drag = null, raf = 0, pending = null;
    const round1 = value => Math.round(value * 10) / 10;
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
    };
    const move = event => {
        if (!drag) return;
        const dx = (event.clientX - drag.startX) / drag.rect.width * 100;
        const dy = (event.clientY - drag.startY) / drag.rect.height * 100;
        const { original: e, bounds } = drag;
        const clamp = window.StreamPulseCreditSuiteEngine.clamp;
        const rdx = round1(clamp(dx, -bounds.x, 100 - bounds.right, 0));
        const rdy = round1(clamp(dy, -bounds.y, 100 - bounds.bottom, 0));
        pending = drag.resize ? { [e.id]: {
            width: round1(clamp(e.width + dx, 1, 100 - e.x, e.width)),
            height: round1(clamp(e.height + dy, 1, 100 - e.y, e.height))
        } } : Object.fromEntries(drag.items.map(({ original }) => [original.id, {
            x: round1(original.x + rdx),
            y: round1(original.y + rdy)
        }]));
        if (!raf) raf = requestAnimationFrame(paint);
    };
    const finish = event => {
        if (!drag) return;
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        const previous = drag, values = pending;
        drag = pending = null;
        if (event?.type === 'pointercancel') {
            for (const item of previous.items) if (item.node) Object.assign(item.node.style, Object.fromEntries(['x', 'y', 'width', 'height'].map(key => [
                key === 'x' ? 'left' : key === 'y' ? 'top' : key, `${item.original[key]}%`
            ])));
        } else if (values) {
            state.mutateProject(project => {
                for (const item of project.blocks.find(b => b.id === previous.blockId)?.composite?.elements || []) {
                    if (values[item.id]) Object.assign(item, values[item.id]);
                }
            }, { reason: 'project', undoGroup: '' });
        }
    };
    const down = event => {
        const node = event.target.closest('.cs-composite-element');
        const blockId = node?.closest('.cs-block')?.dataset.blockId;
        const block = state.store.project?.blocks.find(b => b.id === blockId);
        const item = block?.composite?.elements.find(e => e.id === node.dataset.compositeId);
        if (!item || event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        const toggle = event.shiftKey || event.metaKey || event.ctrlKey;
        selectCompositeElement(state, blockId, item.id, { toggle, preserve: !toggle });
        if (toggle) return;
        const selected = compositeSelection(block, state);
        if (selected.some(element => ['x', 'y', 'width', 'height'].some(key => element.variableBindings?.[key]))) {
            node.title = 'Unlink variable-bound geometry before dragging or resizing.';
            return;
        }
        onDragStart();
        const items = selected.map(original => ({ id: original.id, original,
            node: node.parentElement.querySelector(`[data-composite-id="${CSS.escape(original.id)}"]`) }));
        drag = { node, blockId, id: item.id, original: item, items,
            bounds: { x: Math.min(...selected.map(e => e.x)), y: Math.min(...selected.map(e => e.y)),
                right: Math.max(...selected.map(e => e.x + e.width)), bottom: Math.max(...selected.map(e => e.y + e.height)) },
            resize: selected.length === 1 && Boolean(event.target.closest('.cs-composite-resize')),
            startX: event.clientX, startY: event.clientY, rect: node.parentElement.getBoundingClientRect() };
    };
    root.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    return () => {
        if (raf) cancelAnimationFrame(raf);
        drag = pending = null;
        root.removeEventListener('pointerdown', down);
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
    };
}
