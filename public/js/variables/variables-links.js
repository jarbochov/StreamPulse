import { esc } from './variables-state.js';

function selectionLabel(names) {
    return names.length ? `${names.slice(0, 2).join(', ')}${names.length > 2 ? ` +${names.length - 2} more` : ''}` : 'Choose entries...';
}

function orderedItems(ids, items) {
    return ids.map(id => items.find(item => item.id === id) || { id, label: `Missing entry: ${id}` });
}

const GRIP_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="5" r="1.5"/><circle cx="15" cy="5" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="19" r="1.5"/><circle cx="15" cy="19" r="1.5"/></svg>';

function orderControls(ids, items) {
    return orderedItems(ids, items).map(item => `<li data-link-selected="${esc(item.id)}" draggable="true"><span class="variable-link-grip" title="Drag to reorder" style="cursor:grab;display:inline-flex;align-items:center;color:var(--text-muted);flex-shrink:0;">${GRIP_SVG}</span><span>${esc(item.label)}</span><button type="button" class="b sm" data-link-remove aria-label="Remove ${esc(item.label)}">Remove</button></li>`).join('');
}

export function linkControl(field, value, sets, attributes) {
    const target = sets.find(set => set.id === field.targetSet);
    const items = target?.roster || [];
    if (field.type === 'ref') {
        return `<select ${attributes} aria-label="${esc(field.label)}"><option value="">None</option>${value && !items.some(item => item.id === value) ? `<option value="${esc(value)}" selected>Missing entry (choose another)</option>` : ''}${items.map(item => `<option value="${esc(item.id)}"${value === item.id ? ' selected' : ''}>${esc(item.label)}</option>`).join('')}</select>${target ? '' : '<small class="muted">Choose a linked set in Edit Set first.</small>'}`;
    }
    let ids = value;
    if (!Array.isArray(ids)) { try { ids = JSON.parse(value || '[]'); } catch { ids = []; } }
    if (!Array.isArray(ids)) ids = [];
    const names = orderedItems(ids, items).map(item => item.label);
    return `<div class="variable-link-picker" data-link-control><input type="hidden" data-link-value ${attributes} value="${esc(JSON.stringify(ids))}"><ol class="variable-link-order" data-link-order aria-label="${esc(field.label)} order">${orderControls(ids, items)}</ol><details><summary>${esc(selectionLabel(names))}</summary><div class="variable-link-options"><input type="search" data-link-search placeholder="Search ${esc(target?.name || 'entries')}..." aria-label="Search ${esc(field.label)}">${items.map(item => `<label data-link-option><input type="checkbox" value="${esc(item.id)}"${ids.includes(item.id) ? ' checked' : ''}>${esc(item.label)}</label>`).join('') || '<p class="muted">Add entries to the linked set first.</p>'}</div></details></div>`;
}

export function bindLinkControls(host) {
    const commit = (control, ids) => {
        const options = [...control.querySelectorAll('[data-link-option] input')];
        const items = options.map(input => ({ id: input.value, label: input.parentElement.textContent.trim() }));
        const value = control.querySelector('[data-link-value]');
        value.value = JSON.stringify(ids);
        control.querySelector('summary').textContent = selectionLabel(orderedItems(ids, items).map(item => item.label));
        control.querySelector('[data-link-order]').innerHTML = orderControls(ids, items);
        for (const input of options) input.checked = ids.includes(input.value);
        value.dispatchEvent(new Event('change', { bubbles: true }));
    };
    host.addEventListener('input', event => {
        if (!event.target.matches('[data-link-search]')) return;
        const query = event.target.value.trim().toLowerCase();
        event.target.closest('[data-link-control]').querySelectorAll('[data-link-option]').forEach(option => {
            option.hidden = !option.textContent.toLowerCase().includes(query);
        });
    });
    host.addEventListener('change', event => {
        if (!event.target.matches('[data-link-option] input')) return;
        const control = event.target.closest('[data-link-control]');
        const ids = JSON.parse(control.querySelector('[data-link-value]').value || '[]');
        commit(control, event.target.checked ? [...ids, event.target.value] : ids.filter(id => id !== event.target.value));
    });
    host.addEventListener('click', event => {
        const button = event.target.closest('[data-link-remove]');
        if (!button) return;
        const control = button.closest('[data-link-control]');
        const id = button.closest('[data-link-selected]').dataset.linkSelected;
        const ids = JSON.parse(control.querySelector('[data-link-value]').value || '[]');
        const index = ids.indexOf(id);
        if (index >= 0) {
            ids.splice(index, 1);
            commit(control, ids);
        }
    });
    let dragLink = null;
    const clearDragVisuals = () => {
        host.querySelectorAll('[data-link-selected]').forEach(row => {
            row.style.opacity = '';
            row.style.borderTop = '';
        });
    };
    host.addEventListener('dragstart', event => {
        const row = event.target.closest('[data-link-selected]');
        if (!row || event.target.closest('button, input')) {
            if (event.target.closest('button, input')) event.preventDefault();
            return;
        }
        const control = row.closest('[data-link-control]');
        if (!control) return;
        dragLink = { control, id: row.dataset.linkSelected };
        row.style.opacity = '0.5';
        if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', dragLink.id);
        }
    });
    host.addEventListener('dragover', event => {
        if (!dragLink) return;
        const row = event.target.closest('[data-link-selected]');
        if (!row || row.closest('[data-link-control]') !== dragLink.control || row.dataset.linkSelected === dragLink.id) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
        dragLink.control.querySelectorAll('[data-link-selected]').forEach(el => { el.style.borderTop = ''; });
        row.style.borderTop = '2px solid var(--accent, #38bdf8)';
    });
    host.addEventListener('dragleave', event => {
        const row = event.target.closest('[data-link-selected]');
        if (row && !row.contains(event.relatedTarget)) row.style.borderTop = '';
    });
    host.addEventListener('drop', event => {
        if (!dragLink) return;
        const row = event.target.closest('[data-link-selected]');
        const { control, id: fromId } = dragLink;
        clearDragVisuals();
        dragLink = null;
        if (!row || row.closest('[data-link-control]') !== control || row.dataset.linkSelected === fromId) return;
        event.preventDefault();
        const ids = JSON.parse(control.querySelector('[data-link-value]').value || '[]');
        const fromIdx = ids.indexOf(fromId);
        const toIdx = ids.indexOf(row.dataset.linkSelected);
        if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
        const [moved] = ids.splice(fromIdx, 1);
        ids.splice(toIdx, 0, moved);
        commit(control, ids);
    });
    host.addEventListener('dragend', () => {
        clearDragVisuals();
        dragLink = null;
    });
}
