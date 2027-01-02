'use strict';

import { api, esc, toast } from '../shared/client-core.js';
import { getCardType, registerCardType, registerOperatorModule } from './operator-registry.js';
import { OP_ICONS } from './operator-icons.js';
import { isEditLocked } from './operator-state.js';

const THUMBS_STORAGE_KEY = 'sp_op_slot_thumbs';
const SUBTAB_STORAGE_KEY = 'sp_op_obs_subtab';
const THUMB_POLL_MS = 3000;
const THUMB_WIDTH = 200;

const CONFLICT_LABELS = {
    swap: 'Swap',
    exclusive: 'Exclusive',
    allow: 'Allow'
};

const STATE_STATUS_META = {
    active: { label: 'Active', cls: 'is-ok' },
    transitioning: { label: 'Transitioning', cls: 'is-live' },
    modified: { label: 'Modified', cls: 'is-warn' },
    unavailable: { label: 'Unavailable', cls: 'is-err' }
};

const ICONS = {
    slots: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><path d="M17 14v6"/><path d="M14 17h6"/></svg>',
    states: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 12 12 17 22 12"/><polyline points="2 17 12 22 22 17"/></svg>',
    swap: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 7h12"/><path d="m16 3 4 4-4 4"/><path d="M16 17H4"/><path d="m8 21-4-4 4-4"/></svg>',
    video: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="6" width="14" height="12" rx="2"/><path d="m16 10 6-3v10l-6-3Z"/></svg>',
    eyeOff: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>',
    check: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>',
    preview: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="14" rx="2"/><circle cx="12" cy="11" r="2.5"/><path d="M8 21h8"/></svg>',
    refresh: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>',
    layouts: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="12" y1="12" x2="12" y2="21"/></svg>',
    overview: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>',
    external: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>'
};

function readThumbsPref() {
    try {
        return localStorage.getItem(THUMBS_STORAGE_KEY) === '1';
    } catch {
        return false;
    }
}

function writeThumbsPref(enabled) {
    try {
        localStorage.setItem(THUMBS_STORAGE_KEY, enabled ? '1' : '0');
    } catch {
        // Ignore storage errors
    }
}

function isPresetActive(preset, slotsById) {
    const assignments = Array.isArray(preset?.assignments) ? preset.assignments : [];
    if (!assignments.length) return false;
    return assignments.every(entry => {
        const slot = slotsById.get(entry.slotId);
        if (!slot) return false;
        return (slot.selectedSource || '') === (entry.sourceName || '')
            && (slot.selectedSource || (slot.emptyMode || 'hidden') === (entry.emptyMode || 'hidden'));
    });
}

function stateTargetKey(entry) {
    return JSON.stringify([
        entry.sceneName || '',
        entry.containerName || entry.sceneName || '',
        entry.sceneItemId ?? null,
        entry.sourceName || ''
    ]);
}

// ============================================================
// 1. OBS Source Slots Switcher Card
// ============================================================
registerCardType({
    type: 'obs-source-slots',
    moduleId: 'OBS Layout',
    label: 'OBS Source Slots Switcher',
    description: 'Switch OBS Source Slots, recall routing presets, quick-swap pairs, and optionally monitor live thumbnails.',
    iconSvg: ICONS.slots,
    isEnabled: status => Boolean(status?.modules?.obsLayout),
    async getPickerItems() {
        const data = await api('/api/obs-layout/source-slots');
        const slots = Array.isArray(data?.sourceSlots) ? data.sourceSlots : [];
        const pools = Array.isArray(data?.sourcePools) ? data.sourcePools : [];
        const presets = Array.isArray(data?.sourceSlotPresets) ? data.sourceSlotPresets : [];
        const poolsById = new Map(pools.map(p => [p.id, p]));

        const items = [{
            title: 'All Source Slots (Full Switcher)',
            subtitle: `${slots.length} slot${slots.length === 1 ? '' : 's'}${presets.length ? ` · ${presets.length} routing preset${presets.length === 1 ? '' : 's'}` : ''}`,
            defaultTitle: 'OBS Source Slots',
            config: { slotId: '' }
        }];

        for (const slot of slots) {
            const pool = slot.poolId ? poolsById.get(slot.poolId) : null;
            const count = (slot.sources || []).length;
            items.push({
                title: slot.name,
                subtitle: `${slot.slotScene} · ${count} input${count === 1 ? '' : 's'}${pool ? ` · ${pool.name}` : ''}`,
                defaultTitle: slot.name,
                config: { slotId: slot.id }
            });
        }
        return items;
    },
    mount(el, card) {
        const targetSlotId = String(card.config?.slotId || '').trim();
        const inDomainTab = Boolean(card.config?.inDomainTab);
        const isSingleFocus = Boolean(card.config?.isSingleFocus);
        let slots = [];
        let pools = [];
        let presets = [];
        let busy = false;
        let disposed = false;
        let swapA = '';
        let swapB = '';
        let thumbsEnabled = readThumbsPref();
        let thumbTimer = null;
        let thumbAbort = null;
        let thumbInFlight = false;
        let lastThumbFetchAt = 0;
        const thumbsMap = new Map();

        const isCardCollapsed = () => Boolean(el.closest('.op-board-card.is-collapsed'));

        const getVisibleSlots = () => (
            targetSlotId ? slots.filter(s => s.id === targetSlotId) : slots
        );

        const getVisibleSourceNames = () => {
            const names = [];
            const seen = new Set();
            for (const slot of getVisibleSlots()) {
                for (const src of (slot.sources || [])) {
                    if (src?.sourceName && !seen.has(src.sourceName)) {
                        seen.add(src.sourceName);
                        names.push(src.sourceName);
                        if (names.length >= 16) return names;
                    }
                }
                if (slot.standbySource && !seen.has(slot.standbySource)) {
                    seen.add(slot.standbySource);
                    names.push(slot.standbySource);
                    if (names.length >= 16) return names;
                }
            }
            return names;
        };

        const shouldPollThumbs = () => (
            !disposed && thumbsEnabled && !document.hidden && el.isConnected && !isCardCollapsed()
        );

        const stopThumbPolling = () => {
            if (thumbTimer) {
                clearInterval(thumbTimer);
                thumbTimer = null;
            }
            if (thumbAbort) {
                thumbAbort.abort();
                thumbAbort = null;
            }
            thumbInFlight = false;
        };

        const applyThumbDom = () => {
            if (!thumbsEnabled) return;
            el.querySelectorAll('[data-op-slot-thumb]').forEach(box => {
                const srcName = box.dataset.opSlotThumb;
                const dataUrl = thumbsMap.get(srcName);
                if (!dataUrl) return;
                let img = box.querySelector('img');
                if (!img) {
                    img = document.createElement('img');
                    img.alt = srcName;
                    img.loading = 'lazy';
                    img.decoding = 'async';
                    box.replaceChildren(img);
                }
                if (img.src !== dataUrl) {
                    img.src = dataUrl;
                }
            });
        };

        const fetchThumbnails = async () => {
            if (!shouldPollThumbs()) {
                stopThumbPolling();
                return;
            }
            if (thumbInFlight) return;
            const sources = getVisibleSourceNames();
            if (!sources.length) return;

            thumbInFlight = true;
            const controller = new AbortController();
            thumbAbort = controller;
            try {
                const res = await api('/api/obs-layout/source-slots/thumbnails', {
                    method: 'POST',
                    signal: controller.signal,
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ sources, width: THUMB_WIDTH })
                });
                if (disposed || thumbAbort !== controller || !thumbsEnabled) return;
                lastThumbFetchAt = Date.now();
                const incoming = res?.thumbnails || {};
                for (const [name, dataUrl] of Object.entries(incoming)) {
                    if (typeof dataUrl === 'string' && dataUrl) {
                        thumbsMap.set(name, dataUrl);
                    }
                }
                applyThumbDom();
            } catch {
                // Silent on OBS offline / abort to avoid toast spam on background ticks
            } finally {
                if (thumbAbort === controller) {
                    thumbAbort = null;
                    thumbInFlight = false;
                }
            }
        };

        const syncThumbPolling = () => {
            if (!shouldPollThumbs()) {
                stopThumbPolling();
                return;
            }
            if (!thumbTimer) {
                if (Date.now() - lastThumbFetchAt >= 1500) {
                    void fetchThumbnails();
                }
                thumbTimer = setInterval(() => {
                    if (!shouldPollThumbs()) {
                        stopThumbPolling();
                        return;
                    }
                    void fetchThumbnails();
                }, THUMB_POLL_MS);
            }
        };

        const syncSwapDefaults = () => {
            if (slots.length < 2) {
                swapA = '';
                swapB = '';
                return;
            }
            if (!slots.some(s => s.id === swapA)) swapA = slots[0].id;
            if (!slots.some(s => s.id === swapB) || swapB === swapA) {
                swapB = (slots.find(s => s.id !== swapA) || slots[1]).id;
            }
        };

        const render = () => {
            if (disposed) return;
            const readOnly = isEditLocked();
            const visibleSlots = getVisibleSlots();
            const slotsById = new Map(slots.map(s => [s.id, s]));
            const poolsById = new Map(pools.map(p => [p.id, p]));
            syncSwapDefaults();

            if (!visibleSlots.length) {
                stopThumbPolling();
                el.innerHTML = `<div class="op-obs-empty">
                    ${targetSlotId
                        ? 'This OBS Source Slot was not found.'
                        : 'No OBS Source Slots configured yet.'}
                    Configure slots in <a href="/tools/obs-layout.html">OBS Layout Studio</a>.
                </div>`;
                return;
            }

            const visibleSlotIds = new Set(visibleSlots.map(s => s.id));
            const relevantPresets = targetSlotId
                ? presets.filter(p => (p.assignments || []).some(a => visibleSlotIds.has(a.slotId)))
                : presets;

            const showQuickSwap = !targetSlotId && slots.length >= 2 && !readOnly;
            const slotAObj = slotsById.get(swapA) || slots[0];
            const slotBObj = slotsById.get(swapB) || slots[1];

            const topBarHtml = `
                <div class="op-panel-row op-obs-bar">
                    <div class="op-obs-meta">
                        ${targetSlotId
                            ? `<span class="op-pill">${esc(visibleSlots[0].selectedSource || (visibleSlots[0].emptyMode === 'standby' ? 'Standby' : 'Hidden'))}</span>`
                            : (!inDomainTab ? `<span class="op-pill">${visibleSlots.length} Slot${visibleSlots.length === 1 ? '' : 's'}</span>` : '<span class="op-obs-muted">Click any input to switch live in OBS</span>')}
                        ${readOnly ? '<span class="op-pill">Read-Only</span>' : ''}
                    </div>
                    <div class="op-btn-row">
                        ${showQuickSwap && slots.length === 2 ? `
                            <button type="button" class="op-btn sm" data-op-slot-swap="1" ${busy ? 'disabled' : ''} title="Swap active sources between ${esc(slotAObj.name)} and ${esc(slotBObj.name)}">
                                ${ICONS.swap}<span>Swap ${esc(slotAObj.name)} ↔ ${esc(slotBObj.name)}</span>
                            </button>` : ''}
                        <button type="button" class="op-btn sm ${thumbsEnabled ? 'active' : ''}" data-op-slot-thumbs="1" aria-pressed="${thumbsEnabled ? 'true' : 'false'}" title="${thumbsEnabled ? 'Disable live source preview thumbnails' : 'Enable live source preview thumbnails (updates every 3s while visible)'}">
                            ${ICONS.preview}<span>Previews</span>
                        </button>
                    </div>
                </div>`;

            const multiSwapHtml = showQuickSwap && slots.length > 2 ? `
                <div class="op-obs-swap-row">
                    <span class="op-obs-micro-label">Quick Swap</span>
                    <select class="op-profile-select op-obs-swap-sel" data-op-swap-a="1" aria-label="First slot to swap" ${busy ? 'disabled' : ''}>
                        ${slots.map(s => `<option value="${esc(s.id)}"${s.id === swapA ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}
                    </select>
                    <button type="button" class="op-btn sm" data-op-slot-swap="1" ${busy || !swapA || !swapB || swapA === swapB ? 'disabled' : ''} title="Swap active sources between the two selected slots">
                        ${ICONS.swap}<span>Swap</span>
                    </button>
                    <select class="op-profile-select op-obs-swap-sel" data-op-swap-b="1" aria-label="Second slot to swap" ${busy ? 'disabled' : ''}>
                        ${slots.map(s => `<option value="${esc(s.id)}"${s.id === swapB ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}
                    </select>
                </div>` : '';

            const presetsHtml = relevantPresets.length ? `
                <div class="op-obs-presets" role="group" aria-label="Slot routing presets">
                    <span class="op-obs-micro-label">Routing Presets</span>
                    <div class="op-obs-preset-strip">
                        ${relevantPresets.map(preset => {
                            const active = isPresetActive(preset, slotsById);
                            const summary = (preset.assignments || [])
                                .map(a => `${slotsById.get(a.slotId)?.name || a.slotId}: ${a.sourceName || (a.emptyMode === 'standby' ? 'Standby' : 'Hidden')}`)
                                .join(' · ');
                            return `<button type="button" class="op-btn sm op-obs-preset-btn${active ? ' active' : ''}" data-op-slot-preset="${esc(preset.id)}" aria-pressed="${active ? 'true' : 'false'}" ${readOnly || busy ? 'disabled' : ''} title="${esc(preset.description || summary || `Apply routing preset "${preset.name}"`)}">${active ? ICONS.check : ''}<span>${esc(preset.name)}</span></button>`;
                        }).join('')}
                    </div>
                </div>` : '';

            const slotsHtml = visibleSlots.map(slot => {
                const pool = slot.poolId ? poolsById.get(slot.poolId) : null;
                const mode = pool?.conflictMode || slot.conflictMode || 'swap';
                const modeLabel = CONFLICT_LABELS[mode] || mode;
                const selected = slot.selectedSource || '';
                const isHiddenActive = selected === '' && slot.emptyMode !== 'standby';
                const isStandbyActive = selected === '' && slot.emptyMode === 'standby';
                const liveLabel = selected || (isStandbyActive ? 'Standby' : 'Hidden');
                const livePillCls = selected ? 'is-ok' : (isStandbyActive ? 'is-accent' : '');

                return `
                    <div class="op-obs-slot-group" data-op-slot-group="${esc(slot.id)}">
                        <div class="op-obs-slot-head">
                            <div class="op-obs-slot-title-wrap">
                                <strong class="op-obs-slot-name" title="${esc(slot.slotScene)}${pool ? ` · Pool: ${pool.name} (${modeLabel})` : ` · Rule: ${modeLabel}`}">${esc(slot.name)}</strong>
                                ${pool ? `<span class="op-obs-slot-pool-tag" title="Shared pool: ${esc(pool.name)} (${esc(modeLabel)})">${esc(pool.name)}</span>` : ''}
                            </div>
                            <div class="op-obs-slot-head-actions" style="display:inline-flex;align-items:center;gap:6px;">
                                <button type="button" class="op-btn sm" data-op-slot-autocrop="${esc(slot.id)}" ${readOnly || busy || !selected ? 'disabled' : ''} title="${selected ? `Auto-detect and trim black bars on ${esc(slot.name)}` : 'Select an input before auto-cropping'}">Auto-Crop</button>
                                <span class="op-pill ${livePillCls}" title="Currently active in ${esc(slot.name)}">${esc(liveLabel)}</span>
                            </div>
                        </div>
                        <div class="op-obs-tile-grid${thumbsEnabled ? ' has-thumbs' : ''}" role="group" aria-label="Sources for ${esc(slot.name)}">
                            ${(slot.sources || []).filter(src => !src.disabled || selected === src.sourceName).map(src => {
                                const isActive = selected === src.sourceName;
                                const thumbUrl = thumbsEnabled ? thumbsMap.get(src.sourceName) : '';
                                return `<button type="button" class="op-obs-tile${isActive ? ' is-active' : ''}" data-op-slot-select="1" data-slot-id="${esc(slot.id)}" data-source-name="${esc(src.sourceName)}" aria-pressed="${isActive ? 'true' : 'false'}" ${readOnly || busy ? 'disabled' : ''} title="${esc(src.sourceName)}">
                                    ${thumbsEnabled ? `<span class="op-obs-tile-thumb" data-op-slot-thumb="${esc(src.sourceName)}">${thumbUrl ? `<img src="${esc(thumbUrl)}" alt="${esc(src.sourceName)}" loading="lazy" decoding="async">` : `<span class="op-obs-tile-thumb-empty">${ICONS.video}</span>`}</span>` : ''}
                                    <span class="op-obs-tile-label">
                                        <span class="op-obs-tile-icon">${isActive ? ICONS.check : ICONS.video}</span>
                                        <span class="op-obs-tile-text">${esc(src.sourceName)}</span>
                                    </span>
                                </button>`;
                            }).join('')}
                        </div>
                        <div class="op-obs-empty-bar" role="group" aria-label="Empty modes for ${esc(slot.name)}">
                            <button type="button" class="op-obs-empty-btn is-hidden-tile${isHiddenActive ? ' is-active' : ''}" data-op-slot-select="1" data-slot-id="${esc(slot.id)}" data-source-name="" data-empty-mode="hidden" aria-pressed="${isHiddenActive ? 'true' : 'false'}" ${readOnly || busy ? 'disabled' : ''} title="Hide content and all frame decoration in ${esc(slot.name)}">
                                <span class="op-obs-tile-icon">${isHiddenActive ? ICONS.check : ICONS.eyeOff}</span>
                                <span>Hidden</span>
                            </button>
                            <button type="button" class="op-obs-empty-btn is-standby-tile${isStandbyActive ? ' is-active' : ''}" data-op-slot-select="1" data-slot-id="${esc(slot.id)}" data-source-name="" data-empty-mode="standby" aria-pressed="${isStandbyActive ? 'true' : 'false'}" ${readOnly || busy ? 'disabled' : ''} title="Keep the border; show ${esc(slot.standbySource || 'the border profile standby background')}">
                                <span class="op-obs-tile-icon">${isStandbyActive ? ICONS.check : ICONS.preview}</span>
                                <span>Standby${slot.standbySource ? ` · ${esc(slot.standbySource)}` : ''}</span>
                            </button>
                        </div>
                    </div>`;
            }).join('');

            const slotsContainer = isSingleFocus
                ? `<div class="op-obs-multi-grid">${slotsHtml}</div>`
                : slotsHtml;

            el.innerHTML = `<div class="op-obs-stack">${presetsHtml}${topBarHtml}${multiSwapHtml}${slotsContainer}</div>`;
            if (thumbsEnabled) {
                syncThumbPolling();
            } else {
                stopThumbPolling();
            }
        };

        const applyData = data => {
            if (!data || typeof data !== 'object') return;
            if (Array.isArray(data.sourceSlots)) slots = data.sourceSlots;
            if (Array.isArray(data.sourcePools)) pools = data.sourcePools;
            if (Array.isArray(data.sourceSlotPresets)) presets = data.sourceSlotPresets;
            render();
        };

        const refresh = async () => {
            try {
                const data = await api('/api/obs-layout/source-slots');
                if (disposed) return;
                applyData(data);
            } catch (err) {
                if (disposed) return;
                el.innerHTML = `<div class="op-obs-empty">${esc(err.message || 'Could not load OBS Source Slots.')}</div>`;
            }
        };

        const onClick = async e => {
            const thumbBtn = e.target.closest('[data-op-slot-thumbs]');
            if (thumbBtn) {
                thumbsEnabled = !thumbsEnabled;
                writeThumbsPref(thumbsEnabled);
                if (!thumbsEnabled) {
                    stopThumbPolling();
                    thumbsMap.clear();
                }
                render();
                return;
            }

            if (isEditLocked() || busy) return;

            const autoCropBtn = e.target.closest('[data-op-slot-autocrop]');
            if (autoCropBtn) {
                const slotId = autoCropBtn.dataset.opSlotAutocrop;
                const slotObj = slots.find(s => s.id === slotId);
                if (!slotObj || !slotObj.selectedSource) return;
                busy = true;
                render();
                try {
                    const res = await api('/api/obs-layout/auto-crop', 'POST', { slotId });
                    toast(res?.detectedBars === false
                        ? `No black bars detected on "${slotObj.name}".`
                        : `Auto-cropped "${slotObj.name}" (L${res?.cropLeft || 0} R${res?.cropRight || 0} T${res?.cropTop || 0} B${res?.cropBottom || 0}).`, 'success');
                } catch (err) {
                    toast(err.message || 'Auto-crop failed.', 'error');
                } finally {
                    busy = false;
                    if (!disposed) render();
                }
                return;
            }

            const presetBtn = e.target.closest('[data-op-slot-preset]');
            if (presetBtn) {
                const id = presetBtn.dataset.opSlotPreset;
                if (!id) return;
                busy = true;
                render();
                try {
                    const res = await api('/api/obs-layout/source-slot-presets/apply', 'POST', { id });
                    if (res?.state) applyData(res.state);
                    else await refresh();
                    toast(`Applied preset "${res?.preset?.name || id}"`, 'info');
                } catch (err) {
                    toast(err.message || 'Failed to apply routing preset', 'error');
                } finally {
                    busy = false;
                    if (!disposed) render();
                }
                return;
            }

            const swapBtn = e.target.closest('[data-op-slot-swap]');
            if (swapBtn) {
                syncSwapDefaults();
                if (!swapA || !swapB || swapA === swapB) return;
                busy = true;
                render();
                try {
                    const res = await api('/api/obs-layout/source-slots/swap', 'POST', { slotA: swapA, slotB: swapB });
                    if (res?.state) applyData(res.state);
                    else await refresh();
                    toast('Swapped source slots', 'info');
                } catch (err) {
                    toast(err.message || 'Failed to swap source slots', 'error');
                } finally {
                    busy = false;
                    if (!disposed) render();
                }
                return;
            }

            const tile = e.target.closest('[data-op-slot-select]');
            if (tile) {
                const id = tile.dataset.slotId || '';
                const sourceName = tile.dataset.sourceName ?? '';
                if (!id) return;
                busy = true;
                render();
                try {
                    const res = await api('/api/obs-layout/source-slots/select', 'POST', { id, sourceName, emptyMode: tile.dataset.emptyMode || 'hidden' });
                    if (res?.state) applyData(res.state);
                    else await refresh();
                } catch (err) {
                    toast(err.message || 'Failed to switch source slot', 'error');
                } finally {
                    busy = false;
                    if (!disposed) render();
                }
            }
        };

        const onChange = e => {
            const selA = e.target.closest('[data-op-swap-a]');
            if (selA) {
                swapA = selA.value;
                if (swapA === swapB) {
                    swapB = (slots.find(s => s.id !== swapA) || {}).id || '';
                }
                render();
                return;
            }
            const selB = e.target.closest('[data-op-swap-b]');
            if (selB) {
                swapB = selB.value;
                if (swapB === swapA) {
                    swapA = (slots.find(s => s.id !== swapB) || {}).id || '';
                }
                render();
            }
        };

        const onVisibilityChange = () => {
            if (document.hidden) {
                stopThumbPolling();
            } else if (thumbsEnabled) {
                syncThumbPolling();
            }
        };

        let collapseObserver = null;
        const cardShell = el.closest('.op-board-card');
        if (cardShell && typeof MutationObserver === 'function') {
            collapseObserver = new MutationObserver(() => {
                if (isCardCollapsed()) {
                    stopThumbPolling();
                } else if (thumbsEnabled) {
                    syncThumbPolling();
                }
            });
            collapseObserver.observe(cardShell, { attributes: true, attributeFilter: ['class'] });
        }

        el.addEventListener('click', onClick);
        el.addEventListener('change', onChange);
        document.addEventListener('visibilitychange', onVisibilityChange);

        el._opApplyLayout = data => {
            if (disposed) return;
            if (data && Array.isArray(data.sourceSlots)) applyData(data);
            else void refresh();
        };
        el._opCleanup = () => {
            disposed = true;
            stopThumbPolling();
            collapseObserver?.disconnect();
            collapseObserver = null;
            document.removeEventListener('visibilitychange', onVisibilityChange);
            el.removeEventListener('click', onClick);
            el.removeEventListener('change', onChange);
        };

        el.innerHTML = '<div class="op-obs-empty">Loading OBS Source Slots…</div>';
        void refresh();
    },
    onSocket(el, card, type, data) {
        if (type === 'obs-layout-update') {
            el._opApplyLayout?.(data);
        }
    },
    unmount(el) {
        el._opCleanup?.();
    }
});

// ============================================================
// 2. OBS Source States Card
// ============================================================
registerCardType({
    type: 'obs-source-states',
    moduleId: 'OBS Layout',
    label: 'OBS Source States',
    description: 'Trigger saved OBS Source States grouped by scene and source with live Active, Modified, Transitioning, or Unavailable status.',
    iconSvg: ICONS.states,
    isEnabled: status => Boolean(status?.modules?.obsLayout),
    async getPickerItems() {
        const data = await api('/api/obs-layout/source-states/status');
        const states = Array.isArray(data?.states) ? data.states : [];

        const bySource = new Map();
        for (const st of states) {
            const key = `${st.sceneName || ''}\0${st.sourceName || ''}`;
            if (!bySource.has(key)) {
                bySource.set(key, { sceneName: st.sceneName || '', sourceName: st.sourceName || '', states: [] });
            }
            bySource.get(key).states.push(st);
        }

        const items = [{
            title: 'All Source States',
            subtitle: `${states.length} state${states.length === 1 ? '' : 's'} across ${bySource.size} source${bySource.size === 1 ? '' : 's'}`,
            defaultTitle: 'OBS Source States',
            config: { sceneName: '', sourceName: '' }
        }];

        for (const group of bySource.values()) {
            const previewNames = group.states.slice(0, 4).map(s => s.name).join(', ');
            items.push({
                title: `${group.sceneName} / ${group.sourceName}`,
                subtitle: `${group.states.length} state${group.states.length === 1 ? '' : 's'}${previewNames ? ` · ${previewNames}${group.states.length > 4 ? '…' : ''}` : ''}`,
                defaultTitle: `${group.sourceName} States`,
                config: { sceneName: group.sceneName, sourceName: group.sourceName }
            });
        }
        return items;
    },
    mount(el, card) {
        const filterScene = String(card.config?.sceneName || '').trim();
        const filterSource = String(card.config?.sourceName || '').trim();
        const inDomainTab = Boolean(card.config?.inDomainTab);
        const isSingleFocus = Boolean(card.config?.isSingleFocus);
        let selectedSceneChip = '';
        let statusData = null;
        let disposed = false;
        let loading = false;
        let pendingRefresh = false;
        let applyingId = '';
        let refreshTimer = null;
        let fetchAbort = null;

        const render = () => {
            if (disposed) return;
            const readOnly = isEditLocked();
            const obsConnected = Boolean(statusData?.obsConnected);
            const allStates = Array.isArray(statusData?.states) ? statusData.states : [];
            const allItems = Array.isArray(statusData?.items) ? statusData.items : [];

            const baseStates = allStates.filter(st => (
                (!filterScene || st.sceneName === filterScene)
                && (!filterSource || st.sourceName === filterSource)
            ));

            if (!baseStates.length) {
                el.innerHTML = `<div class="op-obs-empty">
                    ${filterScene || filterSource
                        ? `No saved Source States for ${esc(filterScene)} / ${esc(filterSource)}.`
                        : 'No OBS Source States configured yet.'}
                    Create states in <a href="/tools/obs-layout.html">OBS Layout Studio</a>.
                </div>`;
                return;
            }

            const sceneNames = [...new Set(baseStates.map(st => st.sceneName || '').filter(Boolean))];
            if (selectedSceneChip && !sceneNames.includes(selectedSceneChip)) selectedSceneChip = '';
            const filteredStates = selectedSceneChip
                ? baseStates.filter(st => st.sceneName === selectedSceneChip)
                : baseStates;

            const itemByKey = new Map(allItems.map(it => [stateTargetKey(it), it]));
            const groups = new Map();
            const sourceNameCounts = new Map();

            for (const st of filteredStates) {
                const key = stateTargetKey(st);
                if (!groups.has(key)) {
                    const pairKey = `${st.sceneName}\0${st.sourceName}`;
                    sourceNameCounts.set(pairKey, (sourceNameCounts.get(pairKey) || 0) + 1);
                    groups.set(key, {
                        key,
                        sceneName: st.sceneName || '',
                        sourceName: st.sourceName || '',
                        sceneItemId: st.sceneItemId,
                        item: itemByKey.get(key) || null,
                        states: []
                    });
                }
                groups.get(key).states.push(st);
            }

            const sceneFilterHtml = !filterScene && sceneNames.length > 1 ? `
                <div class="op-obs-scene-filter" role="group" aria-label="Filter states by OBS scene">
                    <button type="button" class="op-obs-filter-chip${!selectedSceneChip ? ' active' : ''}" data-op-state-scene="">All Scenes</button>
                    ${sceneNames.map(sc => `<button type="button" class="op-obs-filter-chip${selectedSceneChip === sc ? ' active' : ''}" data-op-state-scene="${esc(sc)}">${esc(sc)}</button>`).join('')}
                </div>` : '';

            const topBarHtml = !inDomainTab ? `
                <div class="op-panel-row op-obs-bar">
                    <div class="op-obs-meta">
                        <span class="op-pill ${obsConnected ? 'is-ok' : 'is-err'}">${obsConnected ? 'OBS Connected' : 'OBS Offline'}</span>
                        ${readOnly ? '<span class="op-pill">Read-Only</span>' : ''}
                    </div>
                    <button type="button" class="op-btn sm" data-op-states-refresh="1" ${loading ? 'disabled' : ''} title="Refresh live OBS source state status">
                        ${ICONS.refresh}<span>Refresh</span>
                    </button>
                </div>` : '';

            const groupsHtml = [...groups.values()].map(group => {
                const pairKey = `${group.sceneName}\0${group.sourceName}`;
                const showItemId = (sourceNameCounts.get(pairKey) || 0) > 1 && group.sceneItemId != null;
                const liveStatus = !obsConnected
                    ? 'unavailable'
                    : (group.item?.status || 'unavailable');
                const meta = STATE_STATUS_META[liveStatus] || STATE_STATUS_META.unavailable;
                const activeIds = new Set(group.item?.activeStateIds || []);
                const unavailable = !obsConnected || liveStatus === 'unavailable';
                const statusTitle = group.item?.error || (obsConnected ? `Status: ${meta.label}` : 'OBS WebSocket is not connected');

                return `
                    <div class="op-obs-state-group">
                        <div class="op-obs-slot-head">
                            <span class="op-obs-state-target" title="${esc(group.sceneName)} / ${esc(group.sourceName)}">
                                <strong>${esc(group.sourceName)}</strong>
                                ${!selectedSceneChip ? `<span class="op-obs-state-scene">${esc(group.sceneName)}${showItemId ? ` · #${group.sceneItemId}` : ''}</span>` : (showItemId ? `<span class="op-obs-state-scene">#${group.sceneItemId}</span>` : '')}
                            </span>
                            <span class="op-pill ${meta.cls}" title="${esc(statusTitle)}">${esc(meta.label)}</span>
                        </div>
                        <div class="op-obs-state-btns" role="group" aria-label="States for ${esc(group.sourceName)}">
                            ${group.states.map(st => {
                                const isActive = liveStatus === 'active' && activeIds.has(st.id);
                                const isApplying = applyingId === st.id;
                                return `<button type="button" class="op-btn sm op-obs-state-btn${isActive ? ' active' : ''}${isApplying ? ' is-applying' : ''}" data-op-state-apply="${esc(st.id)}" aria-pressed="${isActive ? 'true' : 'false'}" ${readOnly || unavailable ? 'disabled' : ''} title="${esc(unavailable ? statusTitle : `Apply "${st.name}" (${st.transitionType || 'move'} · ${st.durationMs ?? 450}ms)`)}">
                                    ${isActive ? ICONS.check : ''}
                                    <span>${esc(st.name)}</span>
                                </button>`;
                            }).join('')}
                        </div>
                    </div>`;
            }).join('');

            const wrappedGroups = isSingleFocus
                ? `<div class="op-obs-multi-grid">${groupsHtml}</div>`
                : groupsHtml;

            el.innerHTML = `<div class="op-obs-stack">${topBarHtml}${sceneFilterHtml}${wrappedGroups}</div>`;
        };

        const refresh = async () => {
            if (disposed) return;
            if (document.hidden) {
                pendingRefresh = true;
                return;
            }
            pendingRefresh = false;
            fetchAbort?.abort();
            const controller = new AbortController();
            fetchAbort = controller;
            loading = true;
            try {
                const data = await api('/api/obs-layout/source-states/status', { signal: controller.signal });
                if (disposed || fetchAbort !== controller) return;
                statusData = data;
                render();
            } catch (err) {
                if (disposed || fetchAbort !== controller || err?.name === 'AbortError') return;
                el.innerHTML = `<div class="op-obs-empty">${esc(err.message || 'Could not load OBS Source States.')}</div>`;
            } finally {
                if (fetchAbort === controller) {
                    fetchAbort = null;
                    loading = false;
                }
            }
        };

        const scheduleRefresh = () => {
            if (disposed) return;
            if (document.hidden) {
                pendingRefresh = true;
                return;
            }
            clearTimeout(refreshTimer);
            refreshTimer = setTimeout(() => {
                refreshTimer = null;
                void refresh();
            }, 120);
        };

        const onClick = async e => {
            const sceneChip = e.target.closest('[data-op-state-scene]');
            if (sceneChip) {
                selectedSceneChip = sceneChip.dataset.opStateScene || '';
                render();
                return;
            }
            if (e.target.closest('[data-op-states-refresh]')) {
                void refresh();
                return;
            }
            if (isEditLocked()) return;
            const applyBtn = e.target.closest('[data-op-state-apply]');
            if (!applyBtn || applyBtn.disabled) return;
            const id = applyBtn.dataset.opStateApply;
            if (!id) return;

            applyingId = id;
            render();
            try {
                await api('/api/obs-layout/source-states/apply', 'POST', { id });
                if (!disposed) {
                    applyingId = '';
                    await refresh();
                }
            } catch (err) {
                if (!disposed) {
                    applyingId = '';
                    toast(err.message || 'Failed to apply source state', 'error');
                    render();
                }
            }
        };

        const onVisibilityChange = () => {
            if (!document.hidden && pendingRefresh) {
                scheduleRefresh();
            }
        };

        el.addEventListener('click', onClick);
        document.addEventListener('visibilitychange', onVisibilityChange);

        el._opRefresh = scheduleRefresh;
        el._opCleanup = () => {
            disposed = true;
            clearTimeout(refreshTimer);
            refreshTimer = null;
            fetchAbort?.abort();
            fetchAbort = null;
            document.removeEventListener('visibilitychange', onVisibilityChange);
            el.removeEventListener('click', onClick);
        };

        el.innerHTML = '<div class="op-obs-empty">Loading OBS Source States…</div>';
        void refresh();
    },
    onSocket(el, card, type) {
        if (type === 'obs-layout-update') {
            el._opRefresh?.();
        }
    },
    unmount(el) {
        el._opCleanup?.();
    }
});

/* ════════════════════════════════════════════════════════════════════════════
   Card 3: OBS Scene Layouts
   ════════════════════════════════════════════════════════════════════════════ */

function formatTransitionLabel(layout) {
    const raw = String(layout?.transitionType || 'move').toLowerCase();
    const label = raw === 'move' ? 'Move'
        : raw === 'fade' ? 'Fade'
            : raw === 'cut' ? 'Cut'
                : raw.charAt(0).toUpperCase() + raw.slice(1);
    const ms = Number(layout?.durationMs);
    if (raw === 'cut' || !Number.isFinite(ms) || ms <= 0) return label;
    return `${label} ${ms}ms`;
}

registerCardType({
    type: 'obs-scene-layouts',
    moduleId: 'OBS Layout',
    label: 'OBS Scene Layouts',
    description: 'Recall saved OBS scene layouts with smooth transform transitions and optional slot recall.',
    iconSvg: ICONS.layouts,
    isEnabled: status => Boolean(status?.modules?.obsLayout),
    async getPickerItems() {
        const data = await api('/api/obs-layout').catch(() => ({}));
        const layouts = Array.isArray(data?.layouts) ? data.layouts : [];
        const items = [
            {
                title: 'OBS Scene Layouts',
                subtitle: layouts.length
                    ? `All ${layouts.length} saved layout${layouts.length === 1 ? '' : 's'}`
                    : 'All saved OBS scene layouts',
                config: {}
            }
        ];
        const byScene = new Map();
        for (const layout of layouts) {
            const scene = layout.sceneName || 'Scene';
            byScene.set(scene, (byScene.get(scene) || 0) + 1);
        }
        for (const [scene, count] of byScene.entries()) {
            items.push({
                title: `${scene} Layouts`,
                subtitle: `${count} saved layout${count === 1 ? '' : 's'}`,
                config: { sceneName: scene }
            });
        }
        return items;
    },
    mount(el, card) {
        const sceneFilter = card?.config?.sceneName ? String(card.config.sceneName) : '';
        const inDomainTab = Boolean(card?.config?.inDomainTab);
        const isSingleFocus = Boolean(card?.config?.isSingleFocus);
        let selectedSceneChip = '';
        let layouts = [];
        let obsConnected = null;
        let liveSceneName = '';
        let applyingId = '';
        let lastAppliedByScene = new Map();
        let disposed = false;
        let fetchAbort = null;
        let refreshTimer = null;
        let pendingRefresh = false;

        const render = () => {
            if (disposed) return;
            const readOnly = isEditLocked();
            const baseFiltered = sceneFilter
                ? layouts.filter(l => l.sceneName === sceneFilter)
                : layouts;

            if (!baseFiltered.length) {
                el.innerHTML = `<div class="op-obs-empty">
                    No saved OBS Scene Layouts${sceneFilter ? ` for "${esc(sceneFilter)}"` : ''} yet.<br>
                    Capture layouts in <a href="/tools/obs-layout.html" style="color:var(--accent);">OBS Layout Studio</a>.
                </div>`;
                return;
            }

            const grouped = new Map();
            for (const layout of baseFiltered) {
                const scene = layout.sceneName || 'Scene';
                if (!grouped.has(scene)) grouped.set(scene, []);
                grouped.get(scene).push(layout);
            }
            const sceneEntries = [...grouped.entries()].sort(([a], [b]) => {
                if (a === liveSceneName) return -1;
                if (b === liveSceneName) return 1;
                return 0;
            });
            const sceneNames = sceneEntries.map(([sc]) => sc);
            if (selectedSceneChip && !sceneNames.includes(selectedSceneChip)) selectedSceneChip = '';
            const visibleEntries = selectedSceneChip
                ? sceneEntries.filter(([sc]) => sc === selectedSceneChip)
                : sceneEntries;

            const sceneFilterHtml = !sceneFilter && sceneNames.length > 1 ? `
                <div class="op-obs-scene-filter" role="group" aria-label="Filter layouts by OBS scene">
                    <button type="button" class="op-obs-filter-chip${!selectedSceneChip ? ' active' : ''}" data-op-layout-scene-chip="">All Scenes</button>
                    ${sceneNames.map(sc => `<button type="button" class="op-obs-filter-chip${selectedSceneChip === sc ? ' active' : ''}" data-op-layout-scene-chip="${esc(sc)}">${sc === liveSceneName ? '<span class="op-obs-live-dot" title="Current live OBS scene"></span>' : ''}${esc(sc)}</button>`).join('')}
                </div>` : '';

            const obsBadge = obsConnected === false
                ? '<span class="op-pill is-err">OBS Offline</span>'
                : obsConnected === true
                    ? '<span class="op-pill is-ok">OBS Live</span>'
                    : '';

            const groupsHtml = visibleEntries.map(([scene, sceneLayouts]) => {
                const activeId = lastAppliedByScene.get(scene) || '';
                const isLiveScene = Boolean(liveSceneName && scene === liveSceneName);
                const buttonsHtml = sceneLayouts.map(layout => {
                    const isActive = activeId === layout.id;
                    const isApplying = applyingId === layout.id;
                    const itemCount = Array.isArray(layout.items) ? layout.items.length : 0;
                    const slotCount = layout.recallSlots === false
                        ? 0
                        : (Array.isArray(layout.slotSelections)
                            ? layout.slotSelections.length
                            : (layout.slotSelections && typeof layout.slotSelections === 'object' ? Object.keys(layout.slotSelections).length : 0));
                    const cls = [
                        'op-obs-layout-btn',
                        isActive ? 'is-active' : '',
                        isApplying ? 'is-applying' : ''
                    ].filter(Boolean).join(' ');
                    const tooltip = `Apply ${layout.name} (${formatTransitionLabel(layout)}${itemCount ? ` · ${itemCount} items` : ''}${slotCount ? ` · ${slotCount} slot${slotCount === 1 ? '' : 's'}` : ''})`;
                    return `<button type="button" class="${cls}"
                        data-op-layout-apply="${esc(layout.id)}"
                        data-op-layout-scene="${esc(scene)}"
                        title="${esc(tooltip)}"
                        ${readOnly || isApplying ? 'disabled' : ''}>
                        <span class="op-obs-layout-btn-top">
                            ${isActive ? ICONS.check : ICONS.layouts}
                            <span class="op-obs-layout-btn-name">${esc(layout.name)}</span>
                        </span>
                        <span class="op-obs-layout-btn-meta">
                            <span>${esc(formatTransitionLabel(layout))}</span>
                            ${slotCount ? `<span class="op-obs-slot-count-tag">${slotCount} slot${slotCount === 1 ? '' : 's'}</span>` : ''}
                        </span>
                    </button>`;
                }).join('');

                return `<div class="op-obs-state-group${isLiveScene ? ' is-live-scene' : ''}">
                    <div class="op-obs-state-group-head">
                        <span class="op-obs-state-scene-title">
                            ${isLiveScene ? '<span class="op-obs-live-dot" title="Current live OBS scene"></span>' : ''}
                            <strong>${esc(scene)}</strong>
                            ${isLiveScene ? '<span class="op-pill is-ok">Live</span>' : ''}
                        </span>
                        <span class="op-obs-state-source">${sceneLayouts.length} layout${sceneLayouts.length === 1 ? '' : 's'}</span>
                    </div>
                    <div class="op-obs-layout-grid">${buttonsHtml}</div>
                </div>`;
            }).join('');

            const toolbarHtml = !inDomainTab ? `
                <div class="op-obs-toolbar">
                    <div class="op-obs-toolbar-left">
                        ${obsBadge}
                        <span class="op-obs-muted">${baseFiltered.length} layout${baseFiltered.length === 1 ? '' : 's'}</span>
                    </div>
                    <div class="op-obs-toolbar-right">
                        <button type="button" class="op-btn sm" data-op-layouts-refresh title="Refresh scene layouts">
                            ${ICONS.refresh}
                            <span>Refresh</span>
                        </button>
                    </div>
                </div>` : '';

            const groupsContainer = isSingleFocus
                ? `<div class="op-obs-multi-grid">${groupsHtml}</div>`
                : `<div class="op-obs-state-groups">${groupsHtml}</div>`;

            el.innerHTML = `<div class="op-obs-card">${toolbarHtml}${sceneFilterHtml}${groupsContainer}</div>`;
        };

        const refresh = async () => {
            if (disposed) return;
            pendingRefresh = false;
            fetchAbort?.abort();
            fetchAbort = new AbortController();
            const { signal } = fetchAbort;
            try {
                const [cfg, obsStatus] = await Promise.all([
                    api('/api/obs-layout', { signal }),
                    api('/api/obs/status', { signal }).catch(() => null)
                ]);
                if (disposed || signal.aborted) return;
                layouts = Array.isArray(cfg?.layouts) ? cfg.layouts : [];
                obsConnected = typeof obsStatus?.connected === 'boolean' ? obsStatus.connected : null;
                liveSceneName = String(obsStatus?.currentProgramSceneName || obsStatus?.currentScene || '').trim();
                render();
            } catch (err) {
                if (disposed || err?.name === 'AbortError') return;
                el.innerHTML = `<div class="op-obs-empty">Failed to load OBS Scene Layouts: ${esc(err.message)}</div>`;
            }
        };

        const scheduleRefresh = () => {
            if (disposed) return;
            if (document.hidden) {
                pendingRefresh = true;
                return;
            }
            clearTimeout(refreshTimer);
            refreshTimer = setTimeout(() => {
                refreshTimer = null;
                void refresh();
            }, 120);
        };

        const onClick = async e => {
            const sceneChip = e.target.closest('[data-op-layout-scene-chip]');
            if (sceneChip) {
                selectedSceneChip = sceneChip.dataset.opLayoutSceneChip || '';
                render();
                return;
            }
            if (e.target.closest('[data-op-layouts-refresh]')) {
                void refresh();
                return;
            }
            if (isEditLocked()) return;
            const applyBtn = e.target.closest('[data-op-layout-apply]');
            if (!applyBtn || applyBtn.disabled) return;
            const id = applyBtn.dataset.opLayoutApply;
            const scene = applyBtn.dataset.opLayoutScene || '';
            if (!id) return;

            applyingId = id;
            render();
            try {
                await api('/api/obs-layout/layouts/apply', 'POST', { id });
                if (!disposed) {
                    applyingId = '';
                    if (scene) lastAppliedByScene.set(scene, id);
                    const applied = layouts.find(l => l.id === id);
                    toast(`Applied layout: ${applied?.name || id}`, 'ok');
                    render();
                }
            } catch (err) {
                if (!disposed) {
                    applyingId = '';
                    toast(err.message || 'Failed to apply scene layout', 'error');
                    render();
                }
            }
        };

        const onVisibilityChange = () => {
            if (!document.hidden && pendingRefresh) {
                scheduleRefresh();
            }
        };

        el.addEventListener('click', onClick);
        document.addEventListener('visibilitychange', onVisibilityChange);

        el._opRefresh = scheduleRefresh;
        el._opCleanup = () => {
            disposed = true;
            clearTimeout(refreshTimer);
            refreshTimer = null;
            fetchAbort?.abort();
            fetchAbort = null;
            document.removeEventListener('visibilitychange', onVisibilityChange);
            el.removeEventListener('click', onClick);
        };

        el.innerHTML = '<div class="op-obs-empty">Loading OBS Scene Layouts…</div>';
        void refresh();
    },
    onSocket(el, card, type) {
        if (type === 'obs-layout-update') {
            el._opRefresh?.();
        }
    },
    unmount(el) {
        el._opCleanup?.();
    }
});

/* ════════════════════════════════════════════════════════════════════════════
   Domain Module: Dedicated Top-Level "OBS Layout" Operator Tab
   ════════════════════════════════════════════════════════════════════════════ */

function readObsSubtab() {
    try {
        const val = localStorage.getItem(SUBTAB_STORAGE_KEY);
        return ['overview', 'slots', 'layouts', 'states'].includes(val) ? val : 'overview';
    } catch {
        return 'overview';
    }
}

function writeObsSubtab(tab) {
    try {
        localStorage.setItem(SUBTAB_STORAGE_KEY, tab);
    } catch {}
}

registerOperatorModule({
    id: 'obs-layout',
    label: 'OBS Layout',
    iconSvg: OP_ICONS.obsLayout,
    order: 75,
    isEnabled: status => Boolean(status?.modules?.obsLayout),
    async mount(container) {
        let activeSubtab = readObsSubtab();
        let mountedControllers = [];
        let disposed = false;
        let metaAbort = null;

        const unmountControllers = () => {
            for (const entry of mountedControllers) {
                try {
                    entry.def?.unmount?.(entry.el);
                } catch {}
            }
            mountedControllers = [];
        };

        const refreshHeaderMeta = async () => {
            if (disposed) return;
            metaAbort?.abort();
            metaAbort = new AbortController();
            const { signal } = metaAbort;
            try {
                const [cfg, obsStatus] = await Promise.all([
                    api('/api/obs-layout', { signal }),
                    api('/api/obs/status', { signal }).catch(() => null)
                ]);
                if (disposed || signal.aborted) return;

                const slotsCount = Array.isArray(cfg?.sourceSlots) ? cfg.sourceSlots.length : 0;
                const layoutsCount = Array.isArray(cfg?.layouts) ? cfg.layouts.length : 0;
                const statesCount = Array.isArray(cfg?.sourceStates) ? cfg.sourceStates.length : 0;
                const connected = obsStatus?.connected === true;

                const statusEl = container.querySelector('[data-obs-tab-status]');
                if (statusEl) {
                    statusEl.className = `op-pill ${connected ? 'is-ok' : 'is-err'}`;
                    statusEl.innerHTML = `<span class="op-badge-dot ${connected ? '' : 'is-offline'}"></span> ${connected ? 'OBS Connected' : 'OBS Offline'}`;
                }
                const setCount = (id, n) => {
                    const pill = container.querySelector(`[data-obs-subtab-count="${id}"]`);
                    if (pill) {
                        pill.textContent = String(n);
                        pill.hidden = n === 0;
                    }
                };
                setCount('slots', slotsCount);
                setCount('layouts', layoutsCount);
                setCount('states', statesCount);

                const framingHost = container.querySelector('[data-obs-framing-strip]');
                if (framingHost) {
                    const presets = Array.isArray(cfg?.framingPresets) ? cfg.framingPresets : [];
                    const sourcesMap = cfg?.sources && typeof cfg.sources === 'object' ? cfg.sources : {};
                    if (!presets.length) {
                        framingHost.hidden = true;
                        framingHost.innerHTML = '';
                    } else {
                        const globalList = [];
                        const bySource = new Map();
                        for (const p of presets) {
                            const sn = String(p.sourceName || '').trim();
                            if (!sn) {
                                globalList.push(p);
                            } else {
                                if (!bySource.has(sn)) bySource.set(sn, []);
                                bySource.get(sn).push(p);
                            }
                        }
                        const knownTargets = [...new Set([
                            ...Object.keys(sourcesMap),
                            ...(Array.isArray(cfg?.sourceSlots) ? cfg.sourceSlots.map(s => s.slotScene) : []),
                            ...bySource.keys(),
                            ...(Array.isArray(cfg?.layouts) ? cfg.layouts.flatMap(l => (l.items || []).map(it => it.sourceName)) : [])
                        ].filter(Boolean))];
                        const prevTargetSel = framingHost.querySelector('[data-op-framing-target]');
                        const selectedGlobalTarget = (prevTargetSel && knownTargets.includes(prevTargetSel.value))
                            ? prevTargetSel.value
                            : (knownTargets[0] || '');
                        const isPresetActiveFor = (p, cur) => p.ratio === (cur.ratio || 'native')
                            && (p.ratio !== 'custom' || (
                                Math.abs((Number(p.customW) || 16) - (Number(cur.customW) || 16)) < 0.01
                                && Math.abs((Number(p.customH) || 9) - (Number(cur.customH) || 9)) < 0.01
                            ))
                            && (p.cropLeft || 0) === (cur.cropLeft || 0)
                            && (p.cropRight || 0) === (cur.cropRight || 0)
                            && (p.cropTop || 0) === (cur.cropTop || 0)
                            && (p.cropBottom || 0) === (cur.cropBottom || 0)
                            && (p.rotation || 0) === (cur.rotation || 0)
                            && Boolean(p.flipH) === Boolean(cur.flipH)
                            && Boolean(p.flipV) === Boolean(cur.flipV)
                            && Math.abs((Number(p.zoom) || 1) - (Number(cur.zoom) || 1)) < 0.01
                            && Math.abs((Number(p.panX) || 0) - (Number(cur.panX) || 0)) < 0.5
                            && Math.abs((Number(p.panY) || 0) - (Number(cur.panY) || 0)) < 0.5;
                        const readOnly = isEditLocked();
                        const rowsHtml = [];
                        if (globalList.length) {
                            const cur = selectedGlobalTarget ? (sourcesMap[selectedGlobalTarget] || {}) : {};
                            rowsHtml.push(`<div class="op-obs-framing-row">
                                <span class="op-obs-micro-label">Global Framing</span>
                                <div class="op-obs-preset-strip">
                                    <select class="op-select sm" data-op-framing-target aria-label="Target source for global framing presets" ${readOnly || !knownTargets.length ? 'disabled' : ''}>
                                        ${knownTargets.length
                                            ? knownTargets.map(name => `<option value="${esc(name)}"${name === selectedGlobalTarget ? ' selected' : ''}>${esc(name)}</option>`).join('')
                                            : '<option value="">No OBS sources yet</option>'}
                                    </select>
                                    ${globalList.map(p => {
                                        const active = Boolean(selectedGlobalTarget) && isPresetActiveFor(p, cur);
                                        const orient = p.rotation ? ` · ${p.rotation}°` : '';
                                        return `<button type="button" class="op-btn sm op-obs-preset-btn${active ? ' active' : ''}" data-op-framing-apply="${esc(p.id)}" data-op-framing-global="1" ${readOnly || !selectedGlobalTarget ? 'disabled' : ''} title="Apply ${esc(p.name)} framing${orient} to ${esc(selectedGlobalTarget || 'selected source')}">${active ? ICONS.check : ''}<span>${esc(p.name)}</span></button>`;
                                    }).join('')}
                                    ${selectedGlobalTarget ? `<button type="button" class="op-btn sm" data-op-framing-autocrop="${esc(selectedGlobalTarget)}" ${readOnly ? 'disabled' : ''} title="Auto-detect and trim black bars on ${esc(selectedGlobalTarget)}">Auto-Crop</button>` : ''}
                                </div>
                            </div>`);
                        }
                        for (const [sourceName, list] of bySource.entries()) {
                            const cur = sourcesMap[sourceName] || {};
                            rowsHtml.push(`<div class="op-obs-framing-row">
                                <span class="op-obs-micro-label">${esc(sourceName)}</span>
                                <div class="op-obs-preset-strip">
                                    ${list.map(p => {
                                        const active = isPresetActiveFor(p, cur);
                                        const orient = p.rotation ? ` · ${p.rotation}°` : '';
                                        return `<button type="button" class="op-btn sm op-obs-preset-btn${active ? ' active' : ''}" data-op-framing-apply="${esc(p.id)}" ${readOnly ? 'disabled' : ''} title="Apply ${esc(p.name)} framing${orient} to ${esc(sourceName)}">${active ? ICONS.check : ''}<span>${esc(p.name)}</span></button>`;
                                    }).join('')}
                                    <button type="button" class="op-btn sm" data-op-framing-autocrop="${esc(sourceName)}" ${readOnly ? 'disabled' : ''} title="Auto-detect and trim black bars on ${esc(sourceName)}">Auto-Crop</button>
                                </div>
                            </div>`);
                        }
                        framingHost.hidden = false;
                        framingHost.innerHTML = rowsHtml.join('');
                    }
                }
            } catch {}
        };

        const SECTIONS = [
            { id: 'slots', cardType: 'obs-source-slots', title: 'Source Slots', subtitle: 'Switch inputs inside shared frames', icon: ICONS.slots },
            { id: 'layouts', cardType: 'obs-scene-layouts', title: 'Scene Layouts', subtitle: 'Recall full-scene arrangements', icon: ICONS.layouts },
            { id: 'states', cardType: 'obs-source-states', title: 'Source States', subtitle: 'Animate individual layer poses', icon: ICONS.states }
        ];

        const renderSubtabContent = () => {
            unmountControllers();
            const grid = container.querySelector('[data-obs-tab-grid]');
            if (!grid) return;

            const isOverview = activeSubtab === 'overview';
            grid.className = `op-obs-domain-grid${isOverview ? ' is-overview' : ' is-single'}`;

            if (isOverview) {
                const slotsSec = SECTIONS[0];
                const layoutsSec = SECTIONS[1];
                const statesSec = SECTIONS[2];
                const renderCard = sec => `
                    <article class="op-card op-obs-domain-card" data-obs-section="${esc(sec.id)}">
                        <div class="op-obs-domain-card-head">
                            <span class="op-obs-domain-card-title">${sec.icon} <span>${esc(sec.title)}</span></span>
                            <span class="op-obs-domain-card-sub">${esc(sec.subtitle)}</span>
                        </div>
                        <div class="op-obs-domain-card-body" data-obs-host="${esc(sec.id)}"></div>
                    </article>`;
                grid.innerHTML = `
                    <div class="op-obs-overview-primary">${renderCard(slotsSec)}</div>
                    <div class="op-obs-overview-secondary">${renderCard(layoutsSec)}${renderCard(statesSec)}</div>
                `;
                for (const sec of SECTIONS) {
                    const host = grid.querySelector(`[data-obs-host="${sec.id}"]`);
                    const def = getCardType(sec.cardType);
                    if (!host || !def) continue;
                    const pseudoCard = { id: `tab-${sec.id}`, type: sec.cardType, title: sec.title, config: { inDomainTab: true, isSingleFocus: false } };
                    def.mount(host, pseudoCard);
                    mountedControllers.push({ def, el: host, card: pseudoCard });
                }
            } else {
                const sec = SECTIONS.find(s => s.id === activeSubtab) || SECTIONS[0];
                grid.innerHTML = `<div class="op-obs-single-stage" data-obs-section="${esc(sec.id)}" data-obs-host="${esc(sec.id)}"></div>`;
                const host = grid.querySelector(`[data-obs-host="${sec.id}"]`);
                const def = getCardType(sec.cardType);
                if (host && def) {
                    const pseudoCard = { id: `tab-${sec.id}`, type: sec.cardType, title: sec.title, config: { inDomainTab: true, isSingleFocus: true } };
                    def.mount(host, pseudoCard);
                    mountedControllers.push({ def, el: host, card: pseudoCard });
                }
            }

            container.querySelectorAll('[data-obs-subtab]').forEach(btn => {
                const isActive = btn.dataset.obsSubtab === activeSubtab;
                btn.classList.toggle('active', isActive);
                btn.setAttribute('aria-selected', String(isActive));
            });
        };

        container.innerHTML = `
            <div class="op-domain-stack">
                <div class="sub-nav-bar">
                    <div class="sub-nav-inner">
                        <div class="sub-nav-group" role="tablist" aria-label="OBS Layout views">
                            <button type="button" class="sub-nav-btn${activeSubtab === 'overview' ? ' active' : ''}" role="tab" aria-selected="${activeSubtab === 'overview'}" data-obs-subtab="overview">
                                ${ICONS.overview} Overview
                            </button>
                            <button type="button" class="sub-nav-btn${activeSubtab === 'slots' ? ' active' : ''}" role="tab" aria-selected="${activeSubtab === 'slots'}" data-obs-subtab="slots">
                                ${ICONS.slots} Source Slots <span class="op-subtab-count" data-obs-subtab-count="slots" hidden>0</span>
                            </button>
                            <button type="button" class="sub-nav-btn${activeSubtab === 'layouts' ? ' active' : ''}" role="tab" aria-selected="${activeSubtab === 'layouts'}" data-obs-subtab="layouts">
                                ${ICONS.layouts} Scene Layouts <span class="op-subtab-count" data-obs-subtab-count="layouts" hidden>0</span>
                            </button>
                            <button type="button" class="sub-nav-btn${activeSubtab === 'states' ? ' active' : ''}" role="tab" aria-selected="${activeSubtab === 'states'}" data-obs-subtab="states">
                                ${ICONS.states} Source States <span class="op-subtab-count" data-obs-subtab-count="states" hidden>0</span>
                            </button>
                        </div>
                        <div class="sub-nav-actions">
                            <span class="op-pill" data-obs-tab-status>Checking OBS…</span>
                            <button type="button" class="op-btn sm" data-obs-tab-refresh="1" title="Refresh OBS slots, layouts, and live states">
                                ${ICONS.refresh}
                                <span class="op-hide-dock">Refresh</span>
                            </button>
                            <a class="op-btn sm" href="/tools/obs-layout.html" title="Open OBS Layout Studio to configure slots, layouts, and source states">
                                ${ICONS.external}
                                <span class="op-hide-dock">Layout Studio</span>
                            </a>
                        </div>
                    </div>
                </div>
                <div class="op-obs-framing-strip" data-obs-framing-strip hidden></div>
                <div class="op-obs-domain-grid" data-obs-tab-grid></div>
            </div>
        `;

        const onClick = async e => {
            const fpBtn = e.target.closest('[data-op-framing-apply]');
            if (fpBtn && !isEditLocked()) {
                const id = fpBtn.dataset.opFramingApply;
                const isGlobal = fpBtn.dataset.opFramingGlobal === '1';
                const targetSource = isGlobal
                    ? (container.querySelector('[data-op-framing-target]')?.value || '').trim()
                    : '';
                if (isGlobal && !targetSource) {
                    toast('Select a target source before applying a global framing preset.', 'error');
                    return;
                }
                fpBtn.disabled = true;
                try {
                    const payload = { id, ...(targetSource ? { sourceName: targetSource } : {}) };
                    let res;
                    try {
                        res = await api('/api/obs-layout/framing-presets/apply', 'POST', payload);
                    } catch (error) {
                        if (!/native OBS crop/i.test(error.message)) throw error;
                        if (!await window.StreamPulse.confirm('Replace Native Crop', 'This source has native OBS cropping in one or more scenes. Replace that crop and its framing with this preset?', { danger: true, confirmText: 'Replace Crop' })) return;
                        res = await api('/api/obs-layout/framing-presets/apply', 'POST', { ...payload, replaceCrop: true });
                    }
                    const appliedTo = res?.targetSource || targetSource;
                    toast(`Applied framing "${res?.preset?.name || id}"${appliedTo ? ` to ${appliedTo}` : ''}`, 'ok');
                    void refreshHeaderMeta();
                } catch (err) {
                    toast(err.message || 'Failed to apply framing preset', 'error');
                } finally {
                    fpBtn.disabled = false;
                }
                return;
            }
            const autoCropBtn = e.target.closest('[data-op-framing-autocrop]');
            if (autoCropBtn && !isEditLocked()) {
                const sourceName = autoCropBtn.dataset.opFramingAutocrop;
                autoCropBtn.disabled = true;
                try {
                    const res = await api('/api/obs-layout/auto-crop', 'POST', { sourceName });
                    toast(res?.detectedBars
                        ? `Auto-cropped ${sourceName}: ${res.activeWidth}×${res.activeHeight}`
                        : `No black bars detected on ${sourceName}`, 'ok');
                    void refreshHeaderMeta();
                } catch (err) {
                    toast(err.message || 'Auto-crop failed', 'error');
                } finally {
                    autoCropBtn.disabled = false;
                }
                return;
            }
            if (e.target.closest('[data-obs-tab-refresh]')) {
                void refreshHeaderMeta();
                for (const entry of mountedControllers) {
                    if (typeof entry.el._opRefresh === 'function') entry.el._opRefresh();
                    else if (typeof entry.el._opApplyLayout === 'function') entry.el._opApplyLayout(null);
                }
                return;
            }
            const subBtn = e.target.closest('[data-obs-subtab]');
            if (!subBtn) return;
            const next = subBtn.dataset.obsSubtab;
            if (!next || next === activeSubtab) return;
            activeSubtab = next;
            writeObsSubtab(next);
            renderSubtabContent();
        };

        const onChange = e => {
            if (e.target.closest('[data-op-framing-target]')) {
                void refreshHeaderMeta();
            }
        };

        container.addEventListener('click', onClick);
        container.addEventListener('change', onChange);
        renderSubtabContent();
        void refreshHeaderMeta();

        container._obsTabSocket = (type, data) => {
            if (type === 'obs-layout-update') {
                void refreshHeaderMeta();
            }
            for (const entry of mountedControllers) {
                entry.def?.onSocket?.(entry.el, entry.card, type, data);
            }
        };

        container._obsTabCleanup = () => {
            disposed = true;
            metaAbort?.abort();
            metaAbort = null;
            unmountControllers();
            container.removeEventListener('click', onClick);
            container.removeEventListener('change', onChange);
        };
    },
    onSocket(type, data, ctx) {
        ctx?.container?._obsTabSocket?.(type, data);
    },
    unmount(ctx) {
        ctx?.container?._obsTabCleanup?.();
    }
});
