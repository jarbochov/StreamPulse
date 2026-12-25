import { api, esc, toast } from './variables-state.js';

export const ORDER_GRIP_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/></svg>';
export const ORDER_LOCK_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
export const ORDER_SORT_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="15" y2="12"/><line x1="3" y1="18" x2="9" y2="18"/></svg>';

const MODES = [
    ['manual', 'Manual'],
    ['recent', 'Recently Edited'],
    ['name', 'Name (A–Z)'],
    ['locked', 'Locked']
];

export function renderOrderOptions(current = 'manual') {
    const mode = MODES.some(([value]) => value === current) ? current : 'manual';
    return MODES.map(([value, label]) => `<option value="${value}"${value === mode ? ' selected' : ''}>${label}</option>`).join('');
}

export function renderOrderModeSelect(kind, current = 'manual', ariaLabel = 'Order mode', extraClass = '') {
    const mode = MODES.some(([value]) => value === current) ? current : 'manual';
    const cls = ['set-order-select', mode === 'locked' ? 'is-locked' : '', extraClass].filter(Boolean).join(' ');
    return `<select class="${cls}" data-order-mode="${esc(kind)}" aria-label="${esc(ariaLabel)}">${renderOrderOptions(mode)}</select>`;
}

export function renderOrderGrip(label, title = 'Drag to reorder') {
    return `<button type="button" class="set-order-grip" draggable="true" data-order-grip aria-label="Drag to reorder ${esc(label)}" title="${esc(title)}">${ORDER_GRIP_SVG}</button>`;
}

export function renderDirectoryOrderPopover(sets, directory) {
    const dirMode = directory?.mode || 'manual';
    const items = (sets || []).map(item => ({ id: item.id, label: item.name || item.id }));
    const listHtml = dirMode === 'manual' && items.length
        ? `<div class="set-order-pop-list" role="list">
            ${items.map(item => `<div class="set-order-pop-row" role="listitem" data-order-kind="directory" data-order-id="${esc(item.id)}">
                ${renderOrderGrip(item.label, 'Drag to reorder set')}
                <span class="set-order-pop-label">${esc(item.label)}</span>
            </div>`).join('')}
        </div>`
        : `<div class="set-order-pop-note">${dirMode === 'locked' ? 'Set order is locked.' : 'Switch to Manual to drag sets into custom order.'}</div>`;

    return `<div class="set-order-pop-head">
        <span class="set-order-pop-title">Set List Order</span>
        ${renderOrderModeSelect('directory', dirMode, 'Set directory order')}
    </div>${listHtml}`;
}

export function renderSlotsOrderPopover(setObj) {
    const setMode = setObj?.ordering?.mode || 'manual';
    const slots = Array.from({ length: setObj?.slotsCount || 0 }, (_, index) => {
        const entry = (setObj.roster || []).find(item => item.id === setObj.slots?.[index]);
        const name = (setObj.slotNames?.[index] || '').trim() || `Slot ${index + 1}`;
        return {
            id: setObj.ordering?.slotIds?.[index] || `slot_${index + 1}`,
            label: name,
            sub: entry?.label || 'Empty'
        };
    });
    const listHtml = setMode === 'manual' && slots.length > 1
        ? `<div class="set-order-pop-list" role="list">
            ${slots.map(slot => `<div class="set-order-pop-row" role="listitem" data-order-kind="slots" data-order-id="${esc(slot.id)}">
                ${renderOrderGrip(slot.label, 'Drag to reorder slot')}
                <span class="set-order-pop-label">${esc(slot.label)}</span>
                <span class="set-order-pop-sub">${esc(slot.sub)}</span>
            </div>`).join('')}
        </div>`
        : `<div class="set-order-pop-note">Switch set order to Manual to drag output slot positions.</div>`;

    return `<div class="set-order-pop-head">
        <span class="set-order-pop-title">Output Slot Order</span>
    </div>${listHtml}`;
}

function clearDropIndicators(host) {
    host.querySelectorAll('.sp-order-drop-before, .sp-order-drop-after, .sp-order-dragging').forEach(el => {
        el.classList.remove('sp-order-drop-before', 'sp-order-drop-after', 'sp-order-dragging');
    });
}

export function bindSetOrderControls(host, getSet, reload, options = {}) {
    const beforeChange = typeof options === 'function' ? options : (options.beforeChange || (async () => {}));
    const onMoveStart = typeof options === 'object' ? options.onMoveStart : null;
    let drag = null;
    let queue = Promise.resolve();

    function send(kind, payload, triggerEl = null) {
        queue = queue.then(async () => {
            try {
                await beforeChange(kind, payload);
                let endpoint = '/api/variables/set-directory-order';
                if (kind !== 'directory') {
                    const set = getSet(triggerEl);
                    if (!set) throw new Error('Select a Variable Set first');
                    endpoint = `/api/variables/sets/${encodeURIComponent(set.id)}/order`;
                }
                await api(endpoint, 'POST', payload);
                await reload();
            } catch (err) {
                toast(err.message, 'error');
                try { await reload(); } catch { /* ignore reload failure */ }
            }
        });
        return queue;
    }

    host.addEventListener('change', event => {
        const select = event.target.closest('[data-order-mode]');
        if (!select) return;
        event.stopPropagation();
        void send(select.dataset.orderMode, { mode: select.value }, select);
    });

    host.addEventListener('dragstart', event => {
        const grip = event.target.closest('[data-order-grip]');
        const row = grip?.closest('[data-order-kind][data-order-id]');
        if (!row) return;
        event.stopPropagation();
        drag = { kind: row.dataset.orderKind, from: row.dataset.orderId, row };
        host.dataset.orderDragging = '1';
        row.classList.add('sp-order-dragging');
        if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', drag.from);
            if (typeof event.dataTransfer.setDragImage === 'function') {
                try { event.dataTransfer.setDragImage(row, 16, 16); } catch { /* synthetic event */ }
            }
        }
    });

    host.addEventListener('dragover', event => {
        if (!drag) return;
        const row = event.target.closest('[data-order-kind][data-order-id]');
        if (!row || row.dataset.orderKind !== drag.kind) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
        host.querySelectorAll('.sp-order-drop-before, .sp-order-drop-after').forEach(el => {
            if (el !== row) el.classList.remove('sp-order-drop-before', 'sp-order-drop-after');
        });
        if (row.dataset.orderId === drag.from) {
            row.classList.remove('sp-order-drop-before', 'sp-order-drop-after');
            return;
        }
        const rect = row.getBoundingClientRect();
        const isAfter = rect.height > 0 && event.clientY > rect.top + rect.height / 2;
        row.classList.toggle('sp-order-drop-before', !isAfter);
        row.classList.toggle('sp-order-drop-after', isAfter);
    });

    host.addEventListener('dragleave', event => {
        if (!drag) return;
        const row = event.target.closest('[data-order-kind][data-order-id]');
        if (row && !row.contains(event.relatedTarget)) {
            row.classList.remove('sp-order-drop-before', 'sp-order-drop-after');
        }
    });

    host.addEventListener('drop', event => {
        if (!drag) return;
        const row = event.target.closest('[data-order-kind][data-order-id]');
        if (!row || row.dataset.orderKind !== drag.kind) return;
        event.preventDefault();
        event.stopPropagation();
        const payload = drag;
        drag = null;
        delete host.dataset.orderDragging;
        clearDropIndicators(host);
        if (payload.from === row.dataset.orderId) return;
        if (onMoveStart) onMoveStart(payload.kind, row);
        const data = { from: payload.from, to: row.dataset.orderId };
        if (payload.kind !== 'directory') data.kind = payload.kind;
        void send(payload.kind, data, row);
    });

    host.addEventListener('dragend', () => {
        if (!drag) return;
        drag = null;
        delete host.dataset.orderDragging;
        clearDropIndicators(host);
    });
}
