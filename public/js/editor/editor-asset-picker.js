import { $, esc, TEXT_TYPES } from './editor-state.js';
import { openImageCropper } from '../image-cropper.js';

export function initEditorAssetPicker({
    state,
    shared,
    primary,
    byId,
    selectedElements,
    uploadAsset,
    fitToMedia,
    onAddImageElement,
    onApplied,
    toast = () => {}
}) {
    const assetDialog = $('asset-dialog');
    const assetGrid = $('asset-grid');
    const assetSearch = $('asset-search');
    let libraryAssets = [];
    let pickerTarget = null;
    let pickerStandalone = null;
    let pickerOnPick = null;
    let assetBrowser = null;
    let pickerSession = 0;

    async function applyAssetUrl(el, url, onPick) {
        if (onPick) {
            onPick(url);
            return;
        }
        if (TEXT_TYPES.has(el.type)) {
            el.source = { ...(el.source || { split: 'lines' }), mode: 'library', path: url };
            if (shared?.refreshTextSources) await shared.refreshTextSources([el]);
            onApplied?.(el);
            return;
        }
        if (el.type === 'alert') {
            el.alert = el.alert || {};
            el.alert.sampleImage = url;
            onApplied?.(el);
            return;
        }
        if (el.type === 'speaker-badge') {
            el.speakerBadge = el.speakerBadge || {};
            el.speakerBadge.speaker = el.speakerBadge.speaker || {};
            el.speakerBadge.speaker.avatarSrc = url;
            onApplied?.(el);
            return;
        }
        const hadSource = !!el.src;
        el.src = url;
        if (!hadSource && el.type !== 'pattern' && el.type !== 'procedural-pattern') {
            await fitToMedia?.(el, url, el.type);
        }
        onApplied?.(el);
    }

    function renderAssetGrid() {
        const el = pickerTarget ? state.overlay.elements.find(item => item.id === pickerTarget) : null;
        if ((!el && !pickerStandalone) || !assetGrid) return;
        if (shared?.cleanupMedia) shared.cleanupMedia(assetGrid);
        const query = assetSearch ? assetSearch.value.trim().toLowerCase() : '';
        const wanted = pickerStandalone
            ? (pickerStandalone.kind || 'image')
            : (TEXT_TYPES.has(el.type) ? 'text' : el.type === 'video' ? 'video' : 'image');
        const current = pickerStandalone
            ? (pickerStandalone.currentUrl || '')
            : (TEXT_TYPES.has(el.type) ? el.source?.path : el.type === 'alert' ? el.alert?.sampleImage : el.src);
        const pool = libraryAssets.filter(asset => asset.kind === wanted);
        const matches = assetBrowser
            ? assetBrowser.filter(pool)
            : pool.filter(asset => (asset.label || asset.name || '').toLowerCase().includes(query));
        assetGrid.innerHTML = matches.length
            ? matches.map(asset => `
                <div class="asset-tile" data-url="${esc(asset.url)}" ${asset.url === current ? 'aria-current="true"' : ''} title="${esc(asset.label || asset.name)}" role="button" tabindex="0">
                    <span class="thumb">
                        ${asset.kind === 'text' ? '<span style="font-size:2rem">¶</span>' : asset.kind === 'video' ? `<video src="${esc(asset.url)}" muted preload="none"></video>` : `<img src="${esc(asset.url)}" loading="lazy" decoding="async" alt="">`}
                        <span class="asset-tile-actions">
                            <a class="asset-tile-act" href="${esc(asset.url)}" download="${esc(asset.name || asset.label)}" title="Download file to computer" onclick="event.stopPropagation()"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg></a>
                            ${asset.kind === 'image' ? `<button type="button" class="asset-tile-act crop-act" data-url="${esc(asset.url)}" data-name="${esc(asset.name)}" title="Crop &amp; edit image" onclick="event.stopPropagation()"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6.13 1L6 16a2 2 0 0 0 2 2h15"/><path d="M1 6.13L16 6a2 2 0 0 1 2 2v15"/></svg></button>` : ''}
                        </span>
                    </span>
                    <span class="cap">${esc(asset.label || asset.name)}</span>
                </div>`).join('')
            : `<p class="hint">No ${wanted} assets${pool.length ? ' match these filters' : ' uploaded yet — use Upload new…'}.</p>`;
    }

    async function openAssetPicker(targetId, onPick = null) {
        const isStandalone = targetId && typeof targetId === 'object' && typeof targetId.kind === 'string';
        const el = isStandalone ? null : (targetId ? byId(targetId) : primary());
        if (!isStandalone && (!el || !['image', 'video', 'pattern', 'alert', 'speaker-badge', ...TEXT_TYPES].includes(el.type))) return;
        if (!assetBrowser && assetSearch) {
            const { mountAssetBrowser } = await import('../asset-browser.js');
            assetBrowser = mountAssetBrowser({ search: assetSearch, key: 'overlay-assets', onChange: renderAssetGrid });
        }
        pickerStandalone = isStandalone ? { kind: targetId.kind, currentUrl: targetId.currentUrl || '', title: targetId.title || '' } : null;
        pickerTarget = isStandalone ? null : el.id;
        const session = ++pickerSession;
        pickerOnPick = typeof onPick === 'function' ? onPick : null;
        if (typeof window !== 'undefined' && typeof openImageCropper === 'function') {
            window.openImageCropper = openImageCropper;
        }
        const titleEl = $('asset-title');
        if (titleEl) {
            if (isStandalone) {
                titleEl.textContent = targetId.title || `Choose ${targetId.kind === 'video' ? 'a video' : targetId.kind === 'text' ? 'a text file' : 'an image'}`;
            } else {
                titleEl.textContent = TEXT_TYPES.has(el.type)
                    ? 'Choose a text or Markdown file'
                    : `Choose ${el.type === 'video' ? 'a video' : 'an image'}`;
            }
        }
        const igdbBtn = $('asset-igdb-btn');
        if (igdbBtn) igdbBtn.hidden = isStandalone && targetId.kind === 'video';
        if (assetGrid) {
            if (shared?.cleanupMedia) shared.cleanupMedia(assetGrid);
            assetGrid.innerHTML = '<p class="hint">Loading…</p>';
        }
        if (assetDialog) assetDialog.showModal();
        try {
            const response = await fetch('/api/custom-overlays/assets', { cache: 'no-store' });
            if (!response.ok) throw new Error();
            const assets = await response.json();
            if (session !== pickerSession) return;
            libraryAssets = Array.isArray(assets) ? assets : assets.assets || [];
            renderAssetGrid();
        } catch {
            if (session !== pickerSession) return;
            if (assetGrid) assetGrid.innerHTML = '<p class="hint">Could not load assets. Is the StreamPulse server running?</p>';
        }
    }

    $('asset-close')?.addEventListener('click', () => assetDialog?.close());
    assetDialog?.addEventListener('close', () => {
        assetBrowser?.cancel?.();
        pickerSession++;
        pickerOnPick = null;
        pickerStandalone = null;
        if (assetGrid) {
            if (shared?.cleanupMedia) shared.cleanupMedia(assetGrid);
            assetGrid.innerHTML = '';
        }
    });

    $('asset-upload')?.addEventListener('change', async event => {
        const file = event.target.files?.[0];
        const standalone = pickerStandalone;
        const el = pickerTarget ? state.overlay.elements.find(item => item.id === pickerTarget) : null;
        const overlay = state.overlay;
        const session = ++pickerSession;
        const onPick = pickerOnPick;
        event.target.value = '';
        if (!file || (!el && !standalone)) return;
        try {
            toast('Uploading…', 'info', 1500);
            const url = await uploadAsset(file);
            if (session !== pickerSession) return;
            if (!standalone && (state.overlay !== overlay || !overlay.elements.includes(el))) return;
            pickerOnPick = null;
            pickerStandalone = null;
            assetDialog?.close();
            await applyAssetUrl(el, url, onPick);
        } catch (err) {
            if (session !== pickerSession) return;
            toast(err.message || 'Upload failed', 'error', 5000);
        }
    });

    assetGrid?.addEventListener('click', async event => {
        const actBtn = event.target.closest('.asset-tile-act');
        if (actBtn) {
            if (actBtn.classList.contains('crop-act')) {
                const url = actBtn.dataset.url;
                const name = actBtn.dataset.name;
                openImageCropper({
                    url,
                    name,
                    onSave: async res => {
                        toast(res.isNew ? `Saved ${res.name}` : `Updated ${res.name}`, 'success');
                        const response = await fetch('/api/custom-overlays/assets', { cache: 'no-store' });
                        if (response.ok) {
                            const data = await response.json();
                            libraryAssets = Array.isArray(data) ? data : data.assets || [];
                        }
                        renderAssetGrid();
                    }
                });
            }
            return;
        }
        const tile = event.target.closest('.asset-tile');
        const el = pickerTarget ? state.overlay.elements.find(item => item.id === pickerTarget) : null;
        if (!tile || (!el && !pickerStandalone)) return;
        const cb = pickerOnPick;
        pickerOnPick = null;
        pickerStandalone = null;
        assetDialog?.close();
        await applyAssetUrl(el, tile.dataset.url, cb);
    });

    assetGrid?.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
            const tile = event.target.closest('.asset-tile');
            if (tile && !event.target.closest('.asset-tile-act')) {
                event.preventDefault();
                tile.click();
            }
        }
    });

    if (typeof window !== 'undefined' && typeof openImageCropper === 'function') {
        window.openImageCropper = openImageCropper;
    }
    document.addEventListener('click', event => {
        const cropBtn = event.target.closest('#crop-image-btn');
        if (!cropBtn) return;
        const el = primary();
        if (!el || !el.src) return;
        const src = el.src;
        const assetName = src.startsWith('/custom-overlay-assets/') ? src.split('/').pop().split('?')[0] : '';
        openImageCropper({
            url: src,
            name: assetName,
            aspectRatio: el.type === 'pattern' ? (el.pattern?.aspectRatio || '1:1') : undefined,
            onSave: async res => {
                el.src = res.url || src;
                onApplied?.(el);
                toast(res.isNew ? `Saved cropped image as ${res.name}` : `Updated ${res.name}`, 'success');
            }
        });
    });

    // IGDB Game Artwork Picker
    let igdbRevision = 0;
    let igdbResults = [];
    let igdbTargetElementId = null;
    let igdbIsNewElement = false;
    let igdbOnPick = null;

    function openIgdbDialog({ targetElementId = null, isNewElement = false, onPick = null } = {}) {
        igdbTargetElementId = targetElementId;
        igdbIsNewElement = isNewElement;
        igdbOnPick = typeof onPick === 'function' ? onPick : null;
        igdbRevision++;
        const dialog = $('igdb-dialog');
        if (!dialog) return;
        $('igdb-grid')?.replaceChildren();
        if ($('igdb-back')) $('igdb-back').hidden = true;
        if ($('igdb-status')) $('igdb-status').textContent = 'Search IGDB for a game title to browse official covers, artwork, and screenshots.';
        dialog.showModal();
        $('igdb-query')?.focus();
    }

    function igdbButton(url, label, onClick) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'asset-tile';
        button.style.cssText = 'display:flex;flex-direction:column;align-items:center;padding:6px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12);border-radius:6px;cursor:pointer;color:#fff;text-align:center;overflow:hidden;gap:6px;';
        if (url) {
            const thumb = document.createElement('span');
            thumb.className = 'thumb';
            thumb.style.cssText = 'width:100%;aspect-ratio:16/9;overflow:hidden;border-radius:4px;display:flex;align-items:center;justify-content:center;background:#000;';
            const image = new Image();
            image.src = url;
            image.alt = '';
            image.loading = 'lazy';
            image.referrerPolicy = 'no-referrer';
            image.style.cssText = 'width:100%;height:100%;object-fit:cover;';
            thumb.appendChild(image);
            button.appendChild(thumb);
        }
        const text = document.createElement('span');
        text.className = 'cap';
        text.textContent = label;
        text.title = label;
        text.style.cssText = 'font-size:0.75rem;font-weight:600;width:100%;';
        button.appendChild(text);
        button.addEventListener('click', onClick);
        $('igdb-grid')?.appendChild(button);
    }

    function showIgdbGames() {
        if ($('igdb-back')) $('igdb-back').hidden = true;
        $('igdb-grid')?.replaceChildren();
        if ($('igdb-status')) {
            $('igdb-status').textContent = igdbResults.length
                ? 'Choose a game to browse its covers, artwork, and screenshots.'
                : 'No games found. Try another search.';
        }
        for (const game of igdbResults) {
            igdbButton(game.cover, `${game.name}${game.year ? ` (${game.year})` : ''}`, () => showIgdbGameMedia(game.id));
        }
    }

    async function showIgdbGameMedia(gameId) {
        const revision = ++igdbRevision;
        $('igdb-grid')?.replaceChildren();
        if ($('igdb-back')) $('igdb-back').hidden = false;
        if ($('igdb-status')) $('igdb-status').textContent = 'Loading game media…';
        try {
            const res = await fetch(`/api/promos/igdb/games/${encodeURIComponent(gameId)}`);
            if (!res.ok) throw new Error((await res.json()).error || 'Could not load game media');
            const game = await res.json();
            if (revision !== igdbRevision) return;
            if ($('igdb-status')) {
                $('igdb-status').textContent = game.images.length
                    ? `${game.name} — choose a cover, artwork, or screenshot:`
                    : 'This game has no images on IGDB.';
            }
            for (const [index, image] of game.images.entries()) {
                igdbButton(image.url, `${image.kind} ${index + 1}`, async () => {
                    if ($('igdb-status')) $('igdb-status').textContent = 'Importing full-resolution artwork to your Asset Library…';
                    $('igdb-dialog')?.querySelectorAll('button,input').forEach(node => { node.disabled = true; });
                    try {
                        const importRes = await fetch('/api/promos/igdb/import', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ gameId, imageId: image.imageId })
                        });
                        if (!importRes.ok) throw new Error((await importRes.json()).error || 'Import failed');
                        const asset = await importRes.json();
                        $('igdb-dialog')?.close();
                        if (igdbOnPick) {
                            const cb = igdbOnPick;
                            igdbOnPick = null;
                            await cb(asset.url);
                            toast(`Selected artwork: ${asset.label || asset.name}`, 'success');
                        } else if (igdbIsNewElement || !igdbTargetElementId) {
                            await onAddImageElement?.(asset);
                        } else {
                            const targetEl = state.overlay.elements.find(item => item.id === igdbTargetElementId);
                            if (targetEl) {
                                await applyAssetUrl(targetEl, asset.url, null);
                                toast(`Updated artwork: ${asset.label || asset.name}`, 'success');
                            }
                        }
                    } catch (err) {
                        if ($('igdb-status')) $('igdb-status').textContent = err.message || 'Import failed';
                    } finally {
                        $('igdb-dialog')?.querySelectorAll('button,input').forEach(node => { node.disabled = false; });
                    }
                });
            }
        } catch (err) {
            if (revision === igdbRevision && $('igdb-status')) {
                $('igdb-status').textContent = err.message || 'Could not load game media';
            }
        }
    }

    $('close-igdb')?.addEventListener('click', () => $('igdb-dialog')?.close());
    $('igdb-dialog')?.addEventListener('close', () => { igdbRevision++; });
    $('igdb-back')?.addEventListener('click', () => { igdbRevision++; showIgdbGames(); });
    $('igdb-search-form')?.addEventListener('submit', async event => {
        event.preventDefault();
        const query = $('igdb-query')?.value?.trim();
        if (!query) return;
        const revision = ++igdbRevision;
        $('igdb-grid')?.replaceChildren();
        if ($('igdb-back')) $('igdb-back').hidden = true;
        if ($('igdb-status')) $('igdb-status').textContent = 'Searching IGDB…';
        try {
            const res = await fetch(`/api/promos/igdb/search?q=${encodeURIComponent(query)}`);
            if (!res.ok) throw new Error((await res.json()).error || 'Search failed');
            const data = await res.json();
            if (revision !== igdbRevision) return;
            igdbResults = data.results || [];
            showIgdbGames();
        } catch (err) {
            if (revision === igdbRevision && $('igdb-status')) {
                $('igdb-status').textContent = err.message || 'Search failed';
            }
        }
    });
    $('asset-igdb-btn')?.addEventListener('click', () => {
        const savedPick = pickerOnPick;
        const savedTarget = pickerTarget;
        assetDialog?.close();
        openIgdbDialog({ targetElementId: savedTarget, isNewElement: false, onPick: savedPick });
    });
    $('properties')?.addEventListener('click', event => {
        if (event.target.closest('#open-igdb')) {
            const el = selectedElements?.()[0] || primary();
            if (el) openIgdbDialog({ targetElementId: el.id, isNewElement: false });
        }
    });

    return {
        openAssetPicker,
        openIgdbDialog,
        renderAssetGrid
    };
}
