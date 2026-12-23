import { ANCHOR_RATIOS, computeContentRect, computeScaledBorderBoxes, positionalAxes } from './obs-layout-geometry.js';
import { esc } from './obs-layout-modals.js';

const SVG_EYE_ON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
const SVG_EYE_OFF = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
const SVG_LOCK_ON = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
const SVG_LOCK_OFF = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>';
const SVG_GRIP = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="8" cy="5" r="2"/><circle cx="16" cy="5" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="19" r="2"/><circle cx="16" cy="19" r="2"/></svg>';

export function renderStageCanvas({
    canvas,
    items,
    selectedItemId,
    selectedAnchor,
    baseWidth,
    baseHeight,
    canvasScale,
    backdropDataUrl,
    showBackdrop,
    showGuides,
    showBorders,
    ignoreLocks = false,
    sourceStatePreview,
    sourceStatesStudio,
    layoutEntrances,
    previewAnimPositions,
    previewLayoutId,
    previewFocus,
    getSelectedItem,
    renderMotionPathOverlay,
    canvasDistances,
    snapGuides = []
}) {
    if (!canvas) return;
    previewFocus.render();
    canvas.innerHTML = '';

    if (!sourceStatePreview && !previewAnimPositions && showBackdrop && backdropDataUrl) {
        const img = document.createElement('img');
        img.className = 'ol-backdrop-img';
        img.src = backdropDataUrl;
        img.alt = '';
        canvas.appendChild(img);
    }

    if (showGuides) {
        const staticGuides = [
            { axis: 'v', pos: baseWidth / 3, center: false },
            { axis: 'v', pos: baseWidth / 2, center: true },
            { axis: 'v', pos: (baseWidth * 2) / 3, center: false },
            { axis: 'h', pos: baseHeight / 3, center: false },
            { axis: 'h', pos: baseHeight / 2, center: true },
            { axis: 'h', pos: (baseHeight * 2) / 3, center: false }
        ];
        for (const sg of staticGuides) {
            const gl = document.createElement('div');
            gl.className = `ol-canvas-guide ${sg.axis}${sg.center ? ' is-center' : ''}`;
            if (sg.axis === 'v') gl.style.left = `${sg.pos * canvasScale}px`;
            else gl.style.top = `${sg.pos * canvasScale}px`;
            canvas.appendChild(gl);
        }
    }

    items.forEach((item, idx) => {
        if (!previewFocus.visible(item)) return;
        const stateSim = sourceStatePreview?.sceneItemId === item.sceneItemId ? sourceStatePreview : null;
        const observed = sourceStatesStudio?.editing ? { ...item._origRect, visible: item._origVisible,
            rotation: item._origTransform?.rotation || 0, alignment: item._origTransform?.alignment ?? 5 } : null;
        const sim = stateSim || layoutEntrances.previewFor(item) || previewAnimPositions?.[item.sceneItemId] || observed;
        const r = sim || item.rect;
        const box = document.createElement('div');
        const hasBorder = Boolean(item.hasBorderFilter && item.borderOuterRect);
        const effectiveLocked = Boolean(item.locked && !ignoreLocks);
        box.className = `ol-item-box${item.sceneItemId === selectedItemId ? ' is-selected' : ''}${!(sim?.visible ?? item.visible) ? ' is-hidden' : ''}${effectiveLocked ? ' is-locked' : ''}${hasBorder && showBorders ? ' has-border' : ''}`;
        box.dataset.id = String(item.sceneItemId);
        box.style.left = `${r.left * canvasScale}px`;
        box.style.top = `${r.top * canvasScale}px`;
        box.style.width = `${Math.max(4, r.width * canvasScale)}px`;
        box.style.height = `${Math.max(4, r.height * canvasScale)}px`;
        box.style.zIndex = String(10 + idx);
        const [ax, ay] = positionalAxes(item.transform || {}, sim?.alignment);
        box.style.transformOrigin = `${(sim?.anchorX ?? ax) * 100}% ${(sim?.anchorY ?? ay) * 100}%`;
        if (sim && sim.opacity !== undefined) box.style.opacity = String(sim.opacity);
        if (sim?.rotation ?? item.transform?.rotation) {
            box.style.transform = `rotate(${sim?.rotation ?? item.transform.rotation}deg)`;
        }

        const label = document.createElement('div');
        label.className = 'ol-item-label';
        label.textContent = item.sourceName;
        box.appendChild(label);

        const content = computeContentRect(item, r);
        if (content) {
            box.classList.add('has-fit-content');
            const cr = document.createElement('div');
            cr.className = 'ol-fit-content-box';
            cr.style.left = `${(content.left - r.left) * canvasScale}px`;
            cr.style.top = `${(content.top - r.top) * canvasScale}px`;
            cr.style.width = `${Math.max(2, content.width * canvasScale)}px`;
            cr.style.height = `${Math.max(2, content.height * canvasScale)}px`;
            box.insertBefore(cr, label);
        }

        if (hasBorder && showBorders) {
            const boxes = computeScaledBorderBoxes(item, r);
            if (boxes.outer) {
                const ob = document.createElement('div');
                ob.className = 'ol-border-outer-box';
                ob.style.left = `${(boxes.outer.left - r.left) * canvasScale}px`;
                ob.style.top = `${(boxes.outer.top - r.top) * canvasScale}px`;
                ob.style.width = `${Math.max(4, boxes.outer.width * canvasScale)}px`;
                ob.style.height = `${Math.max(4, boxes.outer.height * canvasScale)}px`;
                const tag = document.createElement('span');
                tag.className = 'ol-border-outer-tag';
                tag.textContent = 'Border';
                ob.appendChild(tag);
                box.appendChild(ob);
            }
            if (boxes.content) {
                const cb = document.createElement('div');
                cb.className = 'ol-border-content-box';
                cb.style.left = `${(boxes.content.left - r.left) * canvasScale}px`;
                cb.style.top = `${(boxes.content.top - r.top) * canvasScale}px`;
                cb.style.width = `${Math.max(4, boxes.content.width * canvasScale)}px`;
                cb.style.height = `${Math.max(4, boxes.content.height * canvasScale)}px`;
                box.appendChild(cb);
            }
        }

        if (item.sceneItemId === selectedItemId && !effectiveLocked && !sourceStatesStudio?.editing && !sourceStatePreview && !previewLayoutId) {
            ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].forEach(h => {
                const hd = document.createElement('div');
                hd.className = 'ol-handle';
                hd.dataset.h = h;
                box.appendChild(hd);
            });
            const [ax, ay] = ANCHOR_RATIOS[selectedAnchor] || [0.5, 0.5];
            const dot = document.createElement('div');
            dot.className = 'ol-anchor-dot';
            dot.style.left = `${ax * 100}%`;
            dot.style.top = `${ay * 100}%`;
            box.appendChild(dot);
        }
        canvas.appendChild(box);
    });

    if (sourceStatesStudio?.editing) {
        if (previewFocus.visible(getSelectedItem())) sourceStatesStudio.renderOverlay(canvas);
    } else {
        renderMotionPathOverlay(canvas);
    }

    for (const g of snapGuides) {
        const line = document.createElement('div');
        line.className = `ol-snap-guide ${g.axis}`;
        if (g.axis === 'v') line.style.left = `${g.pos * canvasScale}px`;
        else line.style.top = `${g.pos * canvasScale}px`;
        canvas.appendChild(line);
    }
    canvasDistances.refresh();
}

export function renderLayersList({ list, countEl, items, selectedItemId, previewFocus }) {
    if (!list) return;
    previewFocus.render();
    if (countEl) countEl.textContent = String(items.length);
    const ordered = [...items].reverse();
    list.innerHTML = ordered.map(it => {
        const tags = [];
        if (it.hasBorderFilter) tags.push('<span class="ol-mini-tag border">Border</span>');
        if (it.hasAspectFilter) tags.push('<span class="ol-mini-tag aspect">GPU Aspect</span>');
        else if (it.aspect && it.aspect.ratio && it.aspect.ratio !== 'native') tags.push(`<span class="ol-mini-tag aspect">${esc(it.aspect.ratio)}</span>`);
        if (it.rect?.hasBounds) tags.push('<span class="ol-mini-tag bounds">Bounds</span>');
        return `
        <div class="ol-layer-row${it.sceneItemId === selectedItemId ? ' is-selected' : ''}${!it.visible ? ' is-hidden' : ''}" data-layer-id="${it.sceneItemId}">
            <div class="ol-layer-top">
                <button type="button" class="ol-layer-grip" data-layer-grip aria-label="Drag to reorder ${esc(it.sourceName)}" title="Drag to reorder">${SVG_GRIP}</button>
                <button type="button" class="ol-icon-btn${it.visible ? ' is-active' : ''}" data-act="vis" title="Toggle visibility in OBS; uses saved canvas-edge rules from the layout selected in Motion" aria-label="Toggle visibility in OBS"${it._visibilityPending ? ' disabled' : ''}>${it.visible ? SVG_EYE_ON : SVG_EYE_OFF}</button>
                <span class="ol-layer-name" title="${esc(it.sourceName)}">${esc(it.sourceName)}</span>
                ${previewFocus.button(it)}
                <button type="button" class="ol-icon-btn${it.locked ? ' is-active' : ''}" data-act="lock" title="Toggle Lock">${it.locked ? SVG_LOCK_ON : SVG_LOCK_OFF}</button>
            </div>
            ${tags.length ? `<div class="ol-layer-tags">${tags.join('')}</div>` : ''}
        </div>`;
    }).join('') || '<div style="font-size:12px;color:var(--text-muted);">No sources in this scene.</div>';
}
