/**
 * Direct links (?preset=<id>) and the page notice for the Randomizer Studio.
 */

import { state, $ } from './randomizer-state.js';

const DYNAMIC_SOURCES = new Set(['chatters', 'variables']);

let pendingLink = new URLSearchParams(location.search).get('preset')?.trim() || '';
let lastSyncedId = null;

const isSelectable = id => DYNAMIC_SOURCES.has(id) || state.presetsList.some(p => p.id === id);

export function showPresetNotice(message) {
    if (!$('preset-notice')) return;
    $('preset-notice-text').textContent = message;
    $('preset-notice').hidden = false;
}

export function hidePresetNotice() {
    if ($('preset-notice')) $('preset-notice').hidden = true;
}

// Applies the linked preset once, after the first successful load. Returns the ID when it is unknown.
export function applyLinkedPreset() {
    const id = pendingLink;
    pendingLink = '';
    if (!id) return null;
    if (!isSelectable(id)) return id;
    if (id !== state.currentPresetId) {
        state.currentPresetId = id;
        // The remembered headline belongs to the previously open preset.
        if (state.savedStudio) state.savedStudio.winnerHeader = '';
    }
    return null;
}

export function syncPresetLink() {
    if (pendingLink) return;
    const id = state.currentPresetId;
    if (lastSyncedId !== null && lastSyncedId !== id) hidePresetNotice();
    lastSyncedId = id;
    const url = new URL(location.href);
    if (isSelectable(id)) url.searchParams.set('preset', id);
    else url.searchParams.delete('preset');
    if (url.href !== location.href) history.replaceState(null, '', url);
}
