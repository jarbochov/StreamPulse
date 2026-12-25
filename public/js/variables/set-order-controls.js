import { api, esc, toast } from './variables-state.js';

const GRIP = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="9" cy="5" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="19" r="1"/></svg>';
const modes = [['manual', 'Manual'], ['recent', 'Recently Edited'], ['name', 'Name'], ['locked', 'Locked']];
const options = current => modes.map(([value, label]) => `<option value="${value}"${value === current ? ' selected' : ''}>${label}</option>`).join('');

function list(title, kind, items) {
    if (!items.length) return '';
    return `<section class="set-order-list" aria-label="${esc(title)}">
        <h4>${esc(title)}</h4>
        ${items.map(item => `<div class="set-order-row" data-order-kind="${kind}" data-order-id="${esc(item.id)}">
            <button type="button" class="set-order-grip" draggable="true" data-order-grip aria-label="Drag to reorder ${esc(item.label)}" title="Drag to reorder">${GRIP}</button>
            <span>${esc(item.label)}</span>
        </div>`).join('')}
    </section>`;
}

export function renderSetOrderControls(sets, setObj, directory) {
    const setMode = setObj.ordering?.mode || 'manual';
    const dirMode = directory?.mode || 'manual';
    const slots = (setObj.slots || []).map((id, index) => {
        const entry = (setObj.roster || []).find(item => item.id === id);
        const label = setObj.slotNames?.[index] || `Slot ${index + 1}`;
        return { id: setObj.ordering?.slotIds?.[index] || `slot_${index + 1}`, label: `${label}: ${entry?.label || 'Empty'}` };
    });
    const open = localStorage.getItem('variable_set_order_open') === 'true';
    return `<details class="set-order-panel" data-set-order-panel${open ? ' open' : ''}>
        <summary>Ordering</summary>
        <div class="set-order-content">
            <div class="set-order-options">
                <label>Set directory <select data-order-mode="directory" aria-label="Set directory order">${options(dirMode)}</select></label>
                <label>Entries and slots <select data-order-mode="set" aria-label="Current set order">${options(setMode)}</select></label>
            </div>
            <p>Directory order only changes the set list. Entry and slot order changes numbered placeholders and group output. Ordering grips move slot names and queues; dragging live slot cards swaps their entries.</p>
            <p>Manual restores the saved manual order. Locked disables entry and slot dragging; assignment buttons and rotation remain available.</p>
            <div class="set-order-lists">
                ${dirMode === 'manual' ? list('Sets', 'directory', sets.map(item => ({ id: item.id, label: item.name }))) : ''}
                ${setMode === 'manual' ? list('Entries', 'roster', (setObj.roster || []).map(item => ({ id: item.id, label: item.label }))) : ''}
                ${setMode === 'manual' ? list('Output slots', 'slots', slots) : ''}
            </div>
        </div>
    </details>`;
}

export function bindSetOrderControls(host, getSet, reload, beforeChange = async () => {}) {
    let drag = null;
    host.addEventListener('toggle', event => {
        if (event.target.matches?.('[data-set-order-panel]')) {
            localStorage.setItem('variable_set_order_open', String(event.target.open));
        }
    }, true);
    async function send(kind, payload) {
        try {
            const set = getSet();
            await beforeChange();
            if (!set) throw new Error('Select a Variable Set first');
            const endpoint = kind === 'directory' ? '/api/variables/set-directory-order'
                : `/api/variables/sets/${encodeURIComponent(set.id)}/order`;
            await api(endpoint, 'POST', payload);
            await reload();
        } catch (err) {
            toast(err.message, 'error');
            await reload();
        }
    }
    host.addEventListener('change', event => {
        const select = event.target.closest('[data-order-mode]');
        if (select) void send(select.dataset.orderMode, { mode: select.value });
    });
    host.addEventListener('dragstart', event => {
        const grip = event.target.closest('[data-order-grip]');
        const row = grip?.closest('[data-order-kind]');
        if (!row) return;
        event.stopPropagation();
        drag = { kind: row.dataset.orderKind, from: row.dataset.orderId };
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', drag.from);
    });
    host.addEventListener('dragover', event => {
        const row = event.target.closest('[data-order-kind]');
        if (!drag || !row || row.dataset.orderKind !== drag.kind) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = 'move';
    });
    host.addEventListener('drop', event => {
        const row = event.target.closest('[data-order-kind]');
        if (!drag || !row || row.dataset.orderKind !== drag.kind) return;
        event.preventDefault();
        event.stopPropagation();
        const payload = drag;
        drag = null;
        if (payload.from === row.dataset.orderId) return;
        const data = { from: payload.from, to: row.dataset.orderId };
        if (payload.kind !== 'directory') data.kind = payload.kind;
        void send(payload.kind, data);
    });
    host.addEventListener('dragend', () => { drag = null; });
}
