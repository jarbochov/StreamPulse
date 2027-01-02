/**
 * StreamPulse Tier List Maker — Main Bootstrap
 * Coordinates state, drag-and-drop file ingestion, clipboard image paste,
 * board interactions, live voting, and modal dialogs.
 */

import { getState, $, showToast, fetchState, setupWebSocket, onStateChange, moveItem, startVote, lockVote, cancelVote, focusItem, clearFocus, resetPlacements, clearAllItems, resetTiersToDefault, deleteItem, updateTiers, batchAddItems } from './tier-list-state.js';
import { TierAudio } from './tier-list-audio.js';
import { renderBoard, renderHUD, renderFocusSpotlight, getFocusNavigationList, wasRecentDrag, applyBoardCardAspect, updateHudMeters } from './tier-list-board.js';
import { openModal, closeModal, initModalListeners } from './tier-list-modals.js';
import { loadOverlayOptions, initPreviewOptionsListeners, syncOverlayOptionsFromServer, parseTierListHash, syncTierListHash, switchTab, switchThemingSubtab } from './tier-list-preview.js';

let expandVoteSpotlight = false;
let cardPointerDown = null;
const TIER_MODE_KEY = 'streampulse_tierlist_studio_mode';
let studioMode = (() => {
    const fromHash = parseTierListHash();
    if (fromHash.mode) return fromHash.mode;
    try {
        return localStorage.getItem(TIER_MODE_KEY) === 'backstage' ? 'backstage' : 'live';
    } catch { return 'live'; }
})();

function isBackstageMode() {
    return studioMode === 'backstage';
}

function applyStudioModeUI(state = getState()) {
    document.body.dataset.tierMode = studioMode;
    document.querySelectorAll('#tier-studio-mode [data-tier-mode]').forEach(btn => {
        const active = btn.dataset.tierMode === studioMode;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', String(active));
    });
    const livePill = $('backstage-live-pill');
    if (livePill) {
        const focused = state?.focusedItemId ? (state.items || []).find(i => i.id === state.focusedItemId) : null;
        if (isBackstageMode() && focused) {
            livePill.textContent = `Live focus: ${focused.name}`;
            livePill.style.display = 'inline-flex';
        } else {
            livePill.style.display = 'none';
        }
    }
    if (isBackstageMode()) {
        TierAudio.enabled = false;
        TierAudio.suspend();
        const spotlightEl = $('focus-spotlight');
        if (spotlightEl) {
            spotlightEl.classList.remove('active');
            spotlightEl.setAttribute('aria-hidden', 'true');
        }
    }
}

function openItemEditModal(item) {
    if (!item) return;
    $('modal-item-title').textContent = 'Edit Item';
    $('item-edit-id').value = item.id;
    $('item-name').value = item.name;
    $('item-image-url').value = item.imageUrl || '';
    $('item-file-input').value = '';
    $('item-note').value = item.note || '';
    $('item-initial-tier').value = item.tierId || '';
    openModal('modal-item');
}

async function dismissFocusSpotlight() {
    const state = getState();
    if (state.focusedItemId) {
        await clearFocus();
        return;
    }
    if (expandVoteSpotlight) {
        expandVoteSpotlight = false;
        renderFocusSpotlight(state, { expandVoteSpotlight });
    }
}

async function stepFocusedItem(delta) {
    const state = getState();
    if (!state.focusedItemId) return;
    const current = (state.items || []).find(i => i.id === state.focusedItemId);
    if (!current) return;
    const list = getFocusNavigationList(state, current);
    if (list.length <= 1) return;
    const idx = list.findIndex(i => i.id === current.id);
    if (idx === -1) return;
    const nextItem = list[(idx + delta + list.length) % list.length];
    if (nextItem) await focusItem(nextItem.id);
}

function handleItemDrop(evt) {
    const itemId = evt.item.dataset.itemId;
    const toTier = evt.to.dataset.tierId || null;
    const toIndex = evt.newDraggableIndex ?? evt.newIndex;
    const unrankedEl = $('unranked-pool');
    if (unrankedEl) {
        const unrankedCards = unrankedEl.querySelectorAll('.item-card').length;
        const hintEl = $('pool-empty-hint');
        if (hintEl) hintEl.style.display = unrankedCards === 0 ? 'flex' : 'none';
        const countEl = $('unranked-count');
        if (countEl) countEl.textContent = unrankedCards;
    }
    moveItem(itemId, toTier, toIndex);
}

async function moveTier(tierId, toIndex) {
    const tiers = [...(getState().tiers || [])];
    const from = tiers.findIndex(t => t.id === tierId);
    if (from === -1 || toIndex < 0 || toIndex >= tiers.length || from === toIndex) return;
    tiers.splice(toIndex, 0, ...tiers.splice(from, 1));
    await updateTiers(tiers);
}

function initBoardDelegation() {
    document.body.addEventListener('keydown', async (e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        const grip = e.target.closest?.('.tier-grip');
        if (!grip) return;
        e.preventDefault();
        const tierId = grip.dataset.tierId;
        const from = (getState().tiers || []).findIndex(t => t.id === tierId);
        await moveTier(tierId, from + (e.key === 'ArrowUp' ? -1 : 1));
        document.querySelector(`.tier-grip[data-tier-id="${CSS.escape(tierId)}"]`)?.focus();
    });

    document.body.addEventListener('pointerdown', (e) => {
        const card = e.target.closest('.item-card');
        if (!card || e.target.closest('.item-card-menu, button')) {
            cardPointerDown = null;
            return;
        }
        cardPointerDown = {
            itemId: card.dataset.itemId,
            x: e.clientX,
            y: e.clientY
        };
    });

    document.body.addEventListener('click', async (e) => {
        const state = getState();

        // Direct click on item card (not on menu buttons, not after a drag) -> open Focus Spotlight
        const clickedCard = e.target.closest('.item-card');
        if (clickedCard && !e.target.closest('.item-card-menu, button')) {
            const down = cardPointerDown;
            cardPointerDown = null;
            if (wasRecentDrag()) return;
            if (down && (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6)) return;
            const itemId = clickedCard.dataset.itemId;
            if (!itemId) return;
            if (isBackstageMode()) {
                const item = (state.items || []).find(i => i.id === itemId);
                openItemEditModal(item);
                return;
            }
            if (state.settings?.chatVotingEnabled !== false && state.activeVote && state.activeVote.itemId === itemId) {
                expandVoteSpotlight = true;
                renderFocusSpotlight(state, { expandVoteSpotlight });
            } else {
                await focusItem(itemId);
            }
            return;
        }

        const target = e.target.closest('button, .tier-header');
        if (!target) return;

        // Edit tier header
        if (target.classList.contains('tier-header') || target.dataset.action === 'tier-edit') {
            const tierId = target.dataset.tierId;
            const tier = state.tiers.find(t => t.id === tierId);
            if (tier) {
                $('tier-edit-id').value = tier.id;
                $('tier-edit-label').value = tier.label;
                $('tier-edit-color').value = tier.color || '#ff7f7f';
                $('tier-edit-color-hex').value = tier.color || '#ff7f7f';
                $('tier-edit-desc').value = tier.description || '';
                if ($('tier-edit-sound-url')) $('tier-edit-sound-url').value = tier.soundUrl || '';
                openModal('modal-tier-edit');
            }
            return;
        }

        // Start Chat Vote
        if (target.dataset.action === 'start-vote') {
            const itemId = target.dataset.itemId;
            await startVote(itemId);
            return;
        }

        // Toggle Item Focus on Overlay & Managed Spotlight
        if (target.dataset.action === 'focus-item') {
            const itemId = target.dataset.itemId;
            if (state.focusedItemId === itemId) {
                await clearFocus();
            } else {
                await focusItem(itemId);
            }
            return;
        }

        // Edit Item
        if (target.dataset.action === 'edit-item') {
            const itemId = target.dataset.itemId;
            const item = state.items.find(i => i.id === itemId);
            openItemEditModal(item);
            return;
        }

        // Delete Item
        if (target.dataset.action === 'delete-item') {
            const itemId = target.dataset.itemId;
            await deleteItem(itemId);
            return;
        }
    });

    // Vote Lock & Cancel (HUD + Spotlight)
    $('btn-lock-vote')?.addEventListener('click', () => { expandVoteSpotlight = false; lockVote(); });
    $('btn-cancel-vote')?.addEventListener('click', () => { expandVoteSpotlight = false; cancelVote(); });
    $('btn-focus-lock-vote')?.addEventListener('click', () => { expandVoteSpotlight = false; lockVote(); });
    $('btn-focus-cancel-vote')?.addEventListener('click', () => { expandVoteSpotlight = false; cancelVote(); });

    // Click HUD item to expand live vote into Spotlight
    $('hud-item-expand')?.addEventListener('click', () => {
        const state = getState();
        if (state.activeVote) {
            expandVoteSpotlight = true;
            renderFocusSpotlight(state, { expandVoteSpotlight });
        }
    });

    // Spotlight actions
    $('btn-clear-focus')?.addEventListener('click', () => dismissFocusSpotlight());
    $('btn-focus-close-x')?.addEventListener('click', () => dismissFocusSpotlight());
    $('btn-focus-minimize')?.addEventListener('click', () => {
        expandVoteSpotlight = false;
        renderFocusSpotlight(getState(), { expandVoteSpotlight });
    });
    $('focus-spotlight')?.addEventListener('click', (e) => {
        if (e.target === $('focus-spotlight')) dismissFocusSpotlight();
    });
    $('btn-focus-prev')?.addEventListener('click', () => stepFocusedItem(-1));
    $('btn-focus-next')?.addEventListener('click', () => stepFocusedItem(1));
    $('btn-focus-vote')?.addEventListener('click', async () => {
        const itemId = getState().focusedItemId;
        if (!itemId) return;
        expandVoteSpotlight = true;
        const ok = await startVote(itemId);
        if (!ok) expandVoteSpotlight = false;
    });
    $('btn-focus-edit')?.addEventListener('click', () => {
        const state = getState();
        const item = (state.items || []).find(i => i.id === state.focusedItemId);
        openItemEditModal(item);
    });
    $('focus-spotlight-tiers')?.addEventListener('click', async (e) => {
        const btn = e.target.closest('button[data-place-tier]');
        if (!btn) return;
        const state = getState();
        const itemId = state.focusedItemId;
        if (!itemId) return;
        const toTier = btn.dataset.placeTier || null;
        await moveItem(itemId, toTier, -1);
    });
    $('btn-focus-enable-obs')?.addEventListener('click', async () => {
        const state = getState();
        try {
            const res = await fetch('/api/tier-list', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ theme: { ...(state.theme || {}), focusEnlarge: true } })
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            await fetchState();
            showToast('OBS overlay focus enlargement enabled');
        } catch {
            showToast('Failed to update overlay setting', 'error');
        }
    });

    // Keyboard shortcuts for Focus Spotlight (Esc closes, Left/Right steps items)
    document.addEventListener('keydown', async (e) => {
        if (document.querySelector('.modal-backdrop.open')) return;
        const activeEl = document.activeElement;
        if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT')) return;
        const spotlightOpen = $('focus-spotlight')?.classList.contains('active');
        if (!spotlightOpen) return;
        if (e.key === 'Escape') {
            e.preventDefault();
            await dismissFocusSpotlight();
        } else if (e.key === 'ArrowLeft' && getState().focusedItemId) {
            e.preventDefault();
            await stepFocusedItem(-1);
        } else if (e.key === 'ArrowRight' && getState().focusedItemId) {
            e.preventDefault();
            await stepFocusedItem(1);
        }
    });

    // Managed board card aspect selector (persisted in localStorage)
    const BOARD_ASPECT_KEY = 'streampulse_tierlist_board_aspect';
    const aspectSel = $('board-card-aspect');
    if (aspectSel) {
        let savedAspect = 'match';
        try { savedAspect = localStorage.getItem(BOARD_ASPECT_KEY) || 'match'; } catch {}
        if (!['match', '1/1', '3/4', '2/3', '4/3', '16/9'].includes(savedAspect)) savedAspect = 'match';
        aspectSel.value = savedAspect;
        applyBoardCardAspect(savedAspect, getState());
        aspectSel.addEventListener('change', () => {
            const next = aspectSel.value || 'match';
            try { localStorage.setItem(BOARD_ASPECT_KEY, next); } catch {}
            applyBoardCardAspect(next, getState());
        });
    }

    // Reset & Clear Placements + Tier Row Actions
    $('btn-reset-placements')?.addEventListener('click', () => resetPlacements());
    $('btn-clear-items')?.addEventListener('click', () => clearAllItems());
    $('btn-reset-tiers')?.addEventListener('click', () => resetTiersToDefault());
    $('btn-add-tier')?.addEventListener('click', async () => {
        const state = getState();
        const palette = ['#ff7f7f', '#ffbf7f', '#ffdf7f', '#ffff7f', '#bfff7f', '#7fff7f', '#7fd4ff', '#c49cff'];
        const nextIdx = (state.tiers || []).length;
        const newTier = {
            id: `tier-${Date.now().toString(36)}`,
            label: `Tier ${nextIdx + 1}`,
            color: palette[nextIdx % palette.length],
            description: ''
        };
        if (await updateTiers([...(state.tiers || []), newTier])) showToast('Tier added — click its header to customize');
    });
}

function initDragAndDropFiles() {
    const unrankedPoolEl = $('unranked-pool');
    if (!unrankedPoolEl) return;

    ['dragenter', 'dragover'].forEach(eventName => {
        unrankedPoolEl.addEventListener(eventName, (e) => {
            if (e.dataTransfer && e.dataTransfer.types.includes('Files')) {
                e.preventDefault();
                unrankedPoolEl.classList.add('drag-over');
            }
        });
    });

    ['dragleave', 'drop'].forEach(eventName => {
        unrankedPoolEl.addEventListener(eventName, () => {
            unrankedPoolEl.classList.remove('drag-over');
        });
    });

    unrankedPoolEl.addEventListener('drop', async (e) => {
        if (!e.dataTransfer || !e.dataTransfer.files || e.dataTransfer.files.length === 0) return;
        e.preventDefault();

        const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/'));
        if (files.length === 0) return;

        showToast(`Uploading ${files.length} image(s)…`);

        const batch = [];
        for (const file of files) {
            try {
                const res = await fetch('/api/custom-overlays/assets', {
                    method: 'POST',
                    headers: {
                        'Content-Type': file.type,
                        'x-asset-name': file.name
                    },
                    body: file
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const data = await res.json();
                const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ');
                batch.push({
                    name: cleanName,
                    imageUrl: data.url
                });
            } catch (err) {
                console.error('File upload failed:', err);
            }
        }

        await addUploadedBatch(batch, files.length, 'item(s) to pool');
    });
}

async function addUploadedBatch(batch, attempted, label) {
    if (batch.length > 0 && !await batchAddItems(batch)) return;
    const failed = attempted - batch.length;
    if (failed > 0) showToast(`${failed} of ${attempted} image upload(s) failed`, 'error');
    else showToast(`Added ${batch.length} ${label}`);
}

function cleanImageName(name, fallback = 'Pasted Item') {
    if (!name || name.startsWith('image.') || name === 'blob') return fallback;
    const base = name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ').trim();
    return base || fallback;
}

function initClipboardPaste() {
    window.addEventListener('paste', async (e) => {
        const clipboardData = e.clipboardData;
        if (!clipboardData) return;

        const imageFiles = [];
        if (clipboardData.items && clipboardData.items.length > 0) {
            for (let i = 0; i < clipboardData.items.length; i++) {
                const item = clipboardData.items[i];
                if (item.type && item.type.startsWith('image/')) {
                    const file = item.getAsFile();
                    if (file) imageFiles.push(file);
                }
            }
        } else if (clipboardData.files && clipboardData.files.length > 0) {
            for (let i = 0; i < clipboardData.files.length; i++) {
                const file = clipboardData.files[i];
                if (file.type && file.type.startsWith('image/')) {
                    imageFiles.push(file);
                }
            }
        }

        if (imageFiles.length > 0) {
            e.preventDefault();
            const itemModal = $('modal-item');
            const isItemModalOpen = itemModal && itemModal.classList.contains('open');

            if (isItemModalOpen) {
                const file = imageFiles[0];
                showToast('Uploading pasted image…');
                try {
                    const uploadRes = await fetch('/api/custom-overlays/assets', {
                        method: 'POST',
                        headers: {
                            'Content-Type': file.type,
                            'x-asset-name': file.name || `pasted-${Date.now()}.png`
                        },
                        body: file
                    });
                    if (!uploadRes.ok) throw new Error(`HTTP ${uploadRes.status}`);
                    const data = await uploadRes.json();
                    $('item-image-url').value = data.url;
                    $('item-file-input').value = '';
                    if (!$('item-name').value.trim()) {
                        $('item-name').value = cleanImageName(file.name, 'Pasted Item');
                    }
                    showToast('Pasted image uploaded to asset library');
                } catch {
                    showToast('Failed to upload pasted image', 'error');
                }
                return;
            }

            showToast(`Uploading ${imageFiles.length} pasted image(s)…`);
            const batch = [];
            for (let i = 0; i < imageFiles.length; i++) {
                const file = imageFiles[i];
                try {
                    const fname = file.name && !file.name.startsWith('image.')
                        ? file.name
                        : `pasted-${Date.now()}-${i + 1}.png`;
                    const uploadRes = await fetch('/api/custom-overlays/assets', {
                        method: 'POST',
                        headers: {
                            'Content-Type': file.type,
                            'x-asset-name': fname
                        },
                        body: file
                    });
                    if (!uploadRes.ok) throw new Error(`HTTP ${uploadRes.status}`);
                    const data = await uploadRes.json();
                    batch.push({
                        name: cleanImageName(file.name, `Pasted Item ${i + 1}`),
                        imageUrl: data.url
                    });
                } catch (err) {
                    console.error('Failed to upload pasted image:', err);
                }
            }

            await addUploadedBatch(batch, imageFiles.length, 'pasted item(s) to unranked pool');
            return;
        }

        // Pasted image URL text
        const activeEl = document.activeElement;
        const isTyping = activeEl && (
            activeEl.tagName === 'INPUT' ||
            activeEl.tagName === 'TEXTAREA' ||
            activeEl.isContentEditable
        );

        const itemModal = $('modal-item');
        const isItemModalOpen = itemModal && itemModal.classList.contains('open');
        const pastedText = (clipboardData.getData('text/plain') || '').trim();
        const isImageUrl = /^https?:\/\/.+\.(png|jpe?g|gif|webp|svg|avif)(\?.*)?$/i.test(pastedText) ||
                           pastedText.startsWith('data:image/');

        if (isItemModalOpen && !isTyping && isImageUrl) {
            e.preventDefault();
            $('item-image-url').value = pastedText;
            if (!$('item-name').value.trim()) {
                try {
                    const u = new URL(pastedText);
                    const fn = u.pathname.substring(u.pathname.lastIndexOf('/') + 1);
                    if (fn) $('item-name').value = cleanImageName(decodeURIComponent(fn), 'Web Item');
                } catch {}
            }
            showToast('Pasted image URL into item');
            return;
        }

        if (!isTyping && isImageUrl) {
            e.preventDefault();
            let cleanName = 'Web Item';
            try {
                const u = new URL(pastedText);
                const fn = u.pathname.substring(u.pathname.lastIndexOf('/') + 1);
                if (fn) cleanName = cleanImageName(decodeURIComponent(fn), 'Web Item');
            } catch {}

            if (await batchAddItems([{ name: cleanName, imageUrl: pastedText }])) showToast('Added pasted image URL to unranked pool');
        }
    });
}

function setStudioMode(nextMode, { announce = false, skipHashSync = false } = {}) {
    const normalized = nextMode === 'backstage' ? 'backstage' : 'live';
    const changed = normalized !== studioMode;
    studioMode = normalized;
    try { localStorage.setItem(TIER_MODE_KEY, studioMode); } catch {}
    const st = getState();
    applyStudioModeUI(st);
    if (!skipHashSync) syncTierListHash();
    if (!changed) return;
    if (!isBackstageMode()) {
        const hasOpenModal = Boolean(document.querySelector('.modal-backdrop.open'));
        if (!hasOpenModal) renderFocusSpotlight(st, { expandVoteSpotlight });
        syncOverlayOptionsFromServer(st);
        if (announce) showToast('Live mode — focus & overlay changes sync live');
    } else if (announce) {
        showToast('Backstage mode — safe to add/edit items & build scene URLs without interrupting live controls');
    }
}

function applyHashRoute() {
    const parsed = parseTierListHash();
    if (!parsed.hasHash) return;
    if (parsed.mode) setStudioMode(parsed.mode, { announce: false, skipHashSync: true });
    if (parsed.subtab) switchThemingSubtab(parsed.subtab, { skipHashSync: true });
    if (parsed.tab) switchTab(parsed.tab, { skipHashSync: true });
    syncTierListHash();
}

document.addEventListener('DOMContentLoaded', () => {
    $('tier-studio-mode')?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-tier-mode]');
        if (!btn) return;
        const nextMode = btn.dataset.tierMode === 'backstage' ? 'backstage' : 'live';
        if (nextMode === studioMode) return;
        setStudioMode(nextMode, { announce: true });
    });

    window.addEventListener('hashchange', applyHashRoute);

    onStateChange((state) => {
        if (state.settings) {
            const rawVol = state.settings.soundVolume;
            const volPct = (rawVol !== undefined && Number.isFinite(Number(rawVol)))
                ? Math.min(100, Math.max(0, Number(rawVol)))
                : 75;
            TierAudio.volume = volPct / 100;
            TierAudio.enabled = !isBackstageMode() && state.settings.chatVotingEnabled !== false && state.settings.soundEnabled !== false && TierAudio.volume > 0;
            if (!TierAudio.enabled) TierAudio.suspend();
        }
        if (!state.activeVote) expandVoteSpotlight = false;
        renderBoard(state, handleItemDrop, moveTier);
        renderHUD(state);
        applyStudioModeUI(state);
        const hasOpenModal = Boolean(document.querySelector('.modal-backdrop.open'));
        if (!isBackstageMode() && !hasOpenModal) {
            renderFocusSpotlight(state, { expandVoteSpotlight });
        }
        syncOverlayOptionsFromServer(state);
        const boardAspectSel = $('board-card-aspect');
        applyBoardCardAspect(boardAspectSel?.value || 'match', state);
    });

    applyStudioModeUI(getState());
    initBoardDelegation();
    initModalListeners();
    initPreviewOptionsListeners();
    initDragAndDropFiles();
    initClipboardPaste();

    fetchState();
    setupWebSocket((consensus) => {
        updateHudMeters(consensus, getState());
    });
    loadOverlayOptions();
});
