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
            textShadow: element.textShadow ? '0 2px 6px #000000CC' : 'none',
            background: element.bgMode === 'transparent' ? 'transparent' : element.bgMode === 'gradient'
                ? `linear-gradient(${element.bgAngle}deg, ${color(element.bgColor)}, ${color(element.bgColor2)})`
                : color(element.bgColor)
        });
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
            borderAnim: element.borderAnim, borderAnimSpeed: element.borderAnimSpeed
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
        if (force) text._fitKey = '';
        window.OverlayShared.fitText(text, {
            textFit: 'shrink', width: text.clientWidth, height: text.parentElement.clientHeight,
            style: { fontSize: base, fontFamily: style.fontFamily }
        }, text._rawText || text.textContent);
        text.style.fontSize = `${parseFloat(text.style.fontSize) / base}em`;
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

export function selectCompositeElement(state, blockId, elementId) {
    state.store.compositeElementId = elementId;
    state.store.compositeElementOwner = `${state.store.project.id}:${blockId}`;
    try { localStorage.setItem(`sp_cs_element_${state.store.project.id}_${blockId}`, elementId); } catch {}
    state.setSelection('block', blockId);
}

export function mountCompositeStageControls(root, state, { onDragStart = () => {} } = {}) {
    let drag = null, raf = 0, pending = null;
    const paint = () => {
        raf = 0;
        if (drag && pending) Object.assign(drag.node.style, Object.fromEntries(Object.entries(pending).map(([key, value]) => [
            key === 'x' ? 'left' : key === 'y' ? 'top' : key, `${value}%`
        ])));
    };
    const move = event => {
        if (!drag) return;
        const dx = (event.clientX - drag.startX) / drag.rect.width * 100;
        const dy = (event.clientY - drag.startY) / drag.rect.height * 100;
        const { original: e } = drag;
        const clamp = window.StreamPulseCreditSuiteEngine.clamp;
        pending = drag.resize ? {
            width: clamp(e.width + dx, 1, 100 - e.x, e.width),
            height: clamp(e.height + dy, 1, 100 - e.y, e.height)
        } : {
            x: clamp(e.x + dx, 0, 100 - e.width, e.x),
            y: clamp(e.y + dy, 0, 100 - e.height, e.y)
        };
        if (!raf) raf = requestAnimationFrame(paint);
    };
    const finish = event => {
        if (!drag) return;
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        const previous = drag, values = pending;
        drag = pending = null;
        if (event?.type === 'pointercancel') {
            Object.assign(previous.node.style, Object.fromEntries(['x', 'y', 'width', 'height'].map(key => [
                key === 'x' ? 'left' : key === 'y' ? 'top' : key, `${previous.original[key]}%`
            ])));
        } else if (values) {
            state.mutateProject(project => {
                const item = project.blocks.find(b => b.id === previous.blockId)?.composite?.elements.find(e => e.id === previous.id);
                if (item) Object.assign(item, values);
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
        selectCompositeElement(state, blockId, item.id);
        root.querySelectorAll('.cs-composite-element').forEach(el => el.classList.toggle('cs-composite-selected', el === node));
        if (['x', 'y', 'width', 'height'].some(key => item.variableBindings?.[key])) {
            node.title = 'Unlink variable-bound geometry before dragging or resizing.';
            return;
        }
        onDragStart();
        drag = { node, blockId, id: item.id, original: item, resize: Boolean(event.target.closest('.cs-composite-resize')),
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
