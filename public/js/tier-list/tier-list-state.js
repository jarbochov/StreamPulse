/**
 * StreamPulse Tier List Maker — State & API Service
 * Centralized state tracking, REST API methods, and WebSocket synchronization.
 */

import { $, api, connectLiveSocket, esc } from '../shared/client-core.js';

export { $, esc };

let state = {
    title: 'Community Tier List',
    theme: {},
    tiers: [],
    items: [],
    activeVote: null,
    presets: [],
    settings: {}
};

const stateListeners = new Set();

function spConfirm(title, message, options) {
    return window.StreamPulse.confirm(title, message, options);
}

export function getState() {
    return state;
}

export function setState(newState) {
    state = newState;
    stateListeners.forEach(fn => {
        try { fn(state); } catch (err) { console.error('State listener error:', err); }
    });
}

export function onStateChange(fn) {
    stateListeners.add(fn);
    return () => stateListeners.delete(fn);
}

export function showToast(msg, kind = 'info') {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.style.display = 'flex';
    toast.classList.toggle('error', kind === 'error');
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => { toast.style.display = 'none'; }, kind === 'error' ? 4500 : 2800);
}

export async function fetchState() {
    try {
        const res = await fetch('/api/tier-list');
        if (res.ok) {
            const data = await res.json();
            setState(data);
            return data;
        }
    } catch (err) {
        console.error('Failed to fetch tier list state:', err);
    }
    return state;
}

let lastVoteCancelled = false;

export function consumeLastVoteCancelled() {
    const cancelled = lastVoteCancelled;
    lastVoteCancelled = false;
    return cancelled;
}

export function setupWebSocket(onVoteUpdate) {
    return connectLiveSocket({
        onMessage: msg => {
            if (msg.type === 'tier-list:vote-cancel') {
                lastVoteCancelled = true;
            } else if (msg.type === 'tier-list:vote-start' || msg.type === 'tier-list:vote-end' || msg.type === 'tier-list:vote-locked') {
                lastVoteCancelled = false;
            }
            if (msg.type === 'tier-list:update' || msg.type === 'tier-list:move' ||
                msg.type === 'tier-list:vote-start' || msg.type === 'tier-list:vote-locked' ||
                msg.type === 'tier-list:vote-end' || msg.type === 'tier-list:vote-cancel') {
                fetchState();
            } else if (msg.type === 'tier-list:vote-update') {
                if (state.activeVote) {
                    state.activeVote.consensus = msg.data.consensus;
                    if (onVoteUpdate) onVoteUpdate(msg.data.consensus);
                }
            }
        }
    }).socket;
}

// Resolves true only when the server accepted the change; otherwise shows why it failed.
async function mutate(url, { method = 'POST', body, success, failure, rollback }) {
    try {
        await api(url, method, body ?? null);
    } catch (err) {
        showToast(`${failure}: ${err.message}`, 'error');
        rollback?.();
        return false;
    }
    if (success) showToast(success);
    await fetchState();
    return true;
}

// ── Item Placement & Manipulation ────────────────────────────────────────────

export async function moveItem(itemId, toTier, toIndex) {
    return mutate('/api/tier-list/move', {
        body: { itemId, toTier, toIndex },
        failure: 'Failed to move item',
        // Dragging already moved the card, so re-render from the last known state.
        rollback: () => setState(state)
    });
}

export async function saveItem(payload, editId = null) {
    return mutate(editId ? `/api/tier-list/item/${encodeURIComponent(editId)}` : '/api/tier-list/item', {
        method: editId ? 'PUT' : 'POST',
        body: payload,
        success: editId ? 'Item updated' : 'Item added to pool',
        failure: 'Failed to save item'
    });
}

export async function deleteItem(itemId) {
    if (!(await spConfirm('Delete Item', 'Delete this item?', { danger: true, confirmText: 'Delete' }))) return false;
    return mutate(`/api/tier-list/item/${encodeURIComponent(itemId)}`, {
        method: 'DELETE',
        success: 'Item deleted',
        failure: 'Failed to delete item'
    });
}

export async function batchAddItems(items) {
    return mutate('/api/tier-list/items/batch', { body: { items }, failure: 'Failed to add items' });
}

// ── Tier Management ──────────────────────────────────────────────────────────

export async function updateTiers(updatedTiers) {
    return mutate('/api/tier-list', {
        method: 'PUT',
        body: { tiers: updatedTiers },
        failure: 'Failed to update tiers',
        rollback: () => setState(state)
    });
}

// ── Voting Controls ──────────────────────────────────────────────────────────

export async function startVote(itemId) {
    return mutate('/api/tier-list/vote/start', {
        body: { itemId },
        success: 'Chat vote started!',
        failure: 'Failed to start vote'
    });
}

export async function lockVote() {
    return mutate('/api/tier-list/vote/end', {
        body: { applyConsensus: true },
        success: 'Vote locked & placed!',
        failure: 'Failed to lock vote'
    });
}

export async function cancelVote() {
    lastVoteCancelled = true;
    return mutate('/api/tier-list/vote/cancel', {
        success: 'Vote cancelled',
        failure: 'Failed to cancel vote',
        rollback: () => { lastVoteCancelled = false; }
    });
}

export async function focusItem(itemId) {
    return mutate('/api/tier-list/focus', { body: { itemId }, failure: 'Failed to focus item' });
}

export async function clearFocus() {
    return mutate('/api/tier-list/focus/clear', { failure: 'Failed to clear focus' });
}

// ── Board Reset & Item Clearing ──────────────────────────────────────────────

export async function resetPlacements() {
    if (!(await spConfirm('Reset Placements', 'Move all ranked items back to the unranked pool?', { danger: true, confirmText: 'Reset' }))) return false;
    return mutate('/api/tier-list/reset', { success: 'All items returned to pool', failure: 'Failed to reset placements' });
}

export async function clearAllItems() {
    if (!(await spConfirm('Clear All Items', 'Delete all items from the tier list?', { danger: true, confirmText: 'Delete All' }))) return false;
    return mutate('/api/tier-list/clear', { success: 'All items cleared', failure: 'Failed to clear items' });
}

export async function resetTiersToDefault() {
    if (!(await spConfirm('Restore Default Tiers', 'Restore the default S–F tiers? Items in removed custom tiers will return to the unranked pool.', { danger: true, confirmText: 'Restore' }))) return false;
    return mutate('/api/tier-list/tiers/reset', { success: 'Default tiers restored', failure: 'Failed to restore default tiers' });
}

// ── Presets ──────────────────────────────────────────────────────────────────

export async function loadPreset(presetId) {
    return mutate(`/api/tier-list/presets/${encodeURIComponent(presetId)}/load`, { success: 'Preset loaded', failure: 'Failed to load preset' });
}

export async function deletePreset(presetId) {
    return mutate(`/api/tier-list/presets/${encodeURIComponent(presetId)}`, {
        method: 'DELETE',
        success: 'Preset deleted',
        failure: 'Failed to delete preset'
    });
}

export async function restoreDefaultPresets() {
    if (!(await spConfirm('Restore Default Presets', 'Restore built-in default presets?', { confirmText: 'Restore' }))) return false;
    return mutate('/api/tier-list/presets/reset', { success: 'Default presets restored', failure: 'Failed to restore default presets' });
}

export async function savePreset(name, description, includeItems) {
    return mutate('/api/tier-list/presets/save', {
        body: { name, description, includeItems },
        success: 'Preset saved',
        failure: 'Failed to save preset'
    });
}

// ── Settings & Theme ─────────────────────────────────────────────────────────

export async function saveTheme(themePatch, title = undefined, settingsPatch = undefined) {
    try {
        const body = { theme: themePatch };
        if (title !== undefined) body.title = title;
        if (settingsPatch && typeof settingsPatch === 'object') body.settings = settingsPatch;
        const res = await fetch('/api/tier-list', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        if (!res.ok) return false;
        const updated = await res.json();
        if (updated && typeof updated === 'object') {
            if (updated.theme) state.theme = updated.theme;
            if (updated.title !== undefined) state.title = updated.title;
            if (updated.settings) state.settings = updated.settings;
        }
        return updated || true;
    } catch {
        return false;
    }
}

export async function saveSettings(title, settings) {
    return mutate('/api/tier-list', {
        method: 'PUT',
        body: { title, settings },
        success: 'Settings saved',
        failure: 'Failed to save settings'
    });
}
