const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

const SEARCH_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>';
const CLEAR_SVG = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg>';

export const SOURCE_CATEGORIES = [
    { id: 'camera', label: 'Cameras & Capture' },
    { id: 'display', label: 'Screens & Games' },
    { id: 'browser', label: 'Browser' },
    { id: 'media', label: 'Media & Graphics' },
    { id: 'scene', label: 'Scenes' },
    { id: 'other', label: 'Other' },
    { id: 'audio', label: 'Audio Only' }
];

const CATEGORY_ORDER = new Map(SOURCE_CATEGORIES.map((c, i) => [c.id, i]));

export function classifyObsSource(item) {
    if (!item) return { category: 'other', kindLabel: 'Source' };
    if (item.isScene || item.inputKind === 'scene') {
        return { category: 'scene', kindLabel: 'Scene' };
    }
    const kind = String(item.inputKind || '').toLowerCase();
    if (item.isAudio) {
        return { category: 'audio', kindLabel: 'Audio' };
    }
    if (/avcapture|av_capture|dshow|v4l2|decklink|aja|ndi|syphon|spout/.test(kind)) {
        const kindLabel = /decklink|aja/.test(kind)
            ? 'Capture Card'
            : /ndi|syphon|spout/.test(kind)
                ? kind.includes('ndi') ? 'NDI' : (kind.includes('syphon') ? 'Syphon' : 'Spout')
                : 'Camera / Video';
        return { category: 'camera', kindLabel };
    }
    if (/screen_capture|display_capture|monitor_capture|window_capture|game_capture|xshm|xcomposite|pipewire|sck_video|mac[-_]capture/.test(kind)) {
        const kindLabel = /game_capture/.test(kind)
            ? 'Game Capture'
            : /window_capture|xcomposite/.test(kind)
                ? 'Window'
                : 'Display';
        return { category: 'display', kindLabel };
    }
    if (/browser/.test(kind)) {
        return { category: 'browser', kindLabel: 'Browser' };
    }
    if (/ffmpeg_source|vlc_source|image_source|slideshow|color_source|streampulse_pattern|text_|markdown/.test(kind)) {
        const kindLabel = /streampulse_pattern/.test(kind)
            ? 'Pattern'
            : /image_source|slideshow/.test(kind)
                ? 'Image'
                : /color_source/.test(kind)
                    ? 'Color'
                    : /text_|markdown/.test(kind)
                        ? 'Text'
                        : 'Media';
        return { category: 'media', kindLabel };
    }
    const cleanKind = kind
        ? kind.replace(/[_-]+/g, ' ').replace(/\bv\d+\b/g, '').trim().replace(/\b\w/g, c => c.toUpperCase())
        : 'Source';
    return { category: 'other', kindLabel: cleanKind || 'Source' };
}

/**
 * Reusable searchable, type-filtered, grouped checkbox picker for OBS sources.
 * Keeps focus and scroll position intact when selections change.
 */
export function createObsSourcePicker(hostEl, {
    getItems,
    getSelectedNames,
    onToggle,
    onBulkAdd,
    onClearAll,
    placeholder = 'Search OBS sources by name or type…',
    emptyText = 'Connect OBS to browse and check inputs.'
} = {}) {
    let query = '';
    let activeCategory = 'all';
    let showAudio = false;
    let mounted = false;

    function getNormalizedCatalog() {
        const raw = typeof getItems === 'function' ? (getItems() || []) : [];
        const byName = new Map();
        for (const entry of raw) {
            const name = String(entry?.name || entry?.inputName || '').trim();
            if (!name || byName.has(name)) continue;
            const info = classifyObsSource(entry);
            byName.set(name, {
                name,
                inputKind: String(entry?.inputKind || ''),
                isAudio: Boolean(entry?.isAudio),
                isScene: Boolean(entry?.isScene || entry?.inputKind === 'scene'),
                category: info.category,
                kindLabel: info.kindLabel
            });
        }
        return [...byName.values()].sort((a, b) => {
            const oa = CATEGORY_ORDER.get(a.category) ?? 99;
            const ob = CATEGORY_ORDER.get(b.category) ?? 99;
            if (oa !== ob) return oa - ob;
            return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
        });
    }

    function getFilteredItems(allItems) {
        const needle = query.trim().toLowerCase();
        return allItems.filter(item => {
            if (item.category === 'audio' && !showAudio && activeCategory !== 'audio') return false;
            if (activeCategory !== 'all' && item.category !== activeCategory) return false;
            if (!needle) return true;
            return item.name.toLowerCase().includes(needle)
                || item.kindLabel.toLowerCase().includes(needle)
                || item.inputKind.toLowerCase().includes(needle)
                || item.category.includes(needle);
        });
    }

    function ensureShell() {
        if (!hostEl || mounted) return;
        mounted = true;
        hostEl.classList.add('ol-source-picker');
        hostEl.innerHTML = `
            <div class="ol-sp-top">
                <div class="ol-sp-search-wrap">
                    <span class="ol-sp-search-icon">${SEARCH_SVG}</span>
                    <input type="search" class="input ol-sp-search" data-sp-search placeholder="${esc(placeholder)}" autocomplete="off" aria-label="Search OBS sources">
                    <button type="button" class="ol-sp-clear-btn" data-sp-clear-search hidden title="Clear search" aria-label="Clear search">${CLEAR_SVG}</button>
                </div>
                <label class="ol-check ol-sp-audio-toggle" data-sp-audio-wrap hidden title="Include audio-only OBS inputs (microphones, desktop audio)">
                    <input type="checkbox" data-sp-show-audio>
                    <span>Audio</span>
                </label>
            </div>
            <div class="ol-sp-chips" data-sp-chips role="tablist" aria-label="Filter sources by type"></div>
            <div class="ol-sp-list" data-sp-list></div>
            <div class="ol-sp-footer" data-sp-footer>
                <span class="ol-sp-meta" data-sp-meta>0 selected</span>
                <div class="ol-sp-actions">
                    <button type="button" class="ol-link-btn" data-sp-select-visible>Select visible</button>
                    <button type="button" class="ol-link-btn" data-sp-clear-all hidden>Clear</button>
                </div>
            </div>
        `;

        const searchEl = hostEl.querySelector('[data-sp-search]');
        const clearSearchBtn = hostEl.querySelector('[data-sp-clear-search]');
        searchEl?.addEventListener('input', () => {
            query = searchEl.value;
            if (clearSearchBtn) clearSearchBtn.hidden = !query;
            renderList();
        });
        clearSearchBtn?.addEventListener('click', () => {
            query = '';
            if (searchEl) {
                searchEl.value = '';
                searchEl.focus();
            }
            clearSearchBtn.hidden = true;
            renderList();
        });

        hostEl.querySelector('[data-sp-show-audio]')?.addEventListener('change', e => {
            showAudio = Boolean(e.target.checked);
            if (!showAudio && activeCategory === 'audio') activeCategory = 'all';
            render();
        });

        hostEl.querySelector('[data-sp-chips]')?.addEventListener('click', e => {
            const btn = e.target.closest('[data-sp-cat]');
            if (!btn) return;
            const cat = btn.dataset.spCat;
            if (!cat || cat === activeCategory) return;
            activeCategory = cat;
            render();
        });

        hostEl.querySelector('[data-sp-list]')?.addEventListener('change', e => {
            const cb = e.target.closest('input[data-sp-source]');
            if (!cb) return;
            const name = cb.dataset.spSource;
            if (!name) return;
            onToggle?.(name, cb.checked);
            syncSelection();
        });

        hostEl.querySelector('[data-sp-select-visible]')?.addEventListener('click', () => {
            const allItems = getNormalizedCatalog();
            const visible = getFilteredItems(allItems);
            const selected = new Set(getSelectedNames?.() || []);
            const toAdd = visible.map(it => it.name).filter(name => !selected.has(name));
            if (toAdd.length) {
                if (typeof onBulkAdd === 'function') onBulkAdd(toAdd);
                else toAdd.forEach(name => onToggle?.(name, true));
                syncSelection();
            }
        });

        hostEl.querySelector('[data-sp-clear-all]')?.addEventListener('click', () => {
            if (typeof onClearAll === 'function') onClearAll();
            else {
                for (const name of [...(getSelectedNames?.() || [])]) {
                    onToggle?.(name, false);
                }
            }
            syncSelection();
        });
    }

    function renderChips(allItems) {
        const chipsEl = hostEl?.querySelector('[data-sp-chips]');
        const audioWrap = hostEl?.querySelector('[data-sp-audio-wrap]');
        const audioCb = hostEl?.querySelector('[data-sp-show-audio]');
        if (!chipsEl) return;

        const counts = new Map();
        let audioCount = 0;
        let visibleTotal = 0;
        for (const it of allItems) {
            if (it.category === 'audio') {
                audioCount++;
                if (!showAudio) continue;
            }
            visibleTotal++;
            counts.set(it.category, (counts.get(it.category) || 0) + 1);
        }

        if (audioWrap) audioWrap.hidden = audioCount === 0;
        if (audioCb) audioCb.checked = showAudio;

        if (activeCategory !== 'all' && !counts.get(activeCategory)) {
            activeCategory = 'all';
        }

        if (!allItems.length) {
            chipsEl.innerHTML = '';
            chipsEl.hidden = true;
            return;
        }
        chipsEl.hidden = false;
        const chips = [{ id: 'all', label: 'All', count: visibleTotal }];
        for (const cat of SOURCE_CATEGORIES) {
            const n = counts.get(cat.id) || 0;
            if (n > 0) chips.push({ id: cat.id, label: cat.label, count: n });
        }
        chipsEl.innerHTML = chips.map(c => `
            <button type="button" class="ol-sp-chip${activeCategory === c.id ? ' active' : ''}" data-sp-cat="${esc(c.id)}" role="tab" aria-selected="${activeCategory === c.id}">
                <span>${esc(c.label)}</span>
                <span class="ol-sp-chip-cnt">${c.count}</span>
            </button>
        `).join('');
    }

    function renderList() {
        const listEl = hostEl?.querySelector('[data-sp-list]');
        if (!listEl) return;
        const allItems = getNormalizedCatalog();
        const selected = new Set(getSelectedNames?.() || []);

        if (!allItems.length) {
            listEl.innerHTML = `<div class="ol-sp-empty">${esc(emptyText)}</div>`;
            updateFooter(selected.size, 0, 0);
            return;
        }

        const filtered = getFilteredItems(allItems);
        const totalPool = allItems.filter(it => showAudio || it.category !== 'audio' || activeCategory === 'audio').length;

        if (!filtered.length) {
            listEl.innerHTML = `<div class="ol-sp-empty">No sources match "${esc(query.trim())}".</div>`;
            updateFooter(selected.size, 0, totalPool);
            return;
        }

        const prevScroll = listEl.scrollTop;
        const showGroups = activeCategory === 'all';
        if (!showGroups) {
            listEl.innerHTML = filtered.map(it => renderRow(it, selected.has(it.name))).join('');
        } else {
            const groups = new Map();
            for (const it of filtered) {
                if (!groups.has(it.category)) groups.set(it.category, []);
                groups.get(it.category).push(it);
            }
            const catLabels = Object.fromEntries(SOURCE_CATEGORIES.map(c => [c.id, c.label]));
            listEl.innerHTML = [...groups.entries()].map(([catId, items]) => `
                <div class="ol-sp-group">
                    <div class="ol-sp-group-head">
                        <span>${esc(catLabels[catId] || catId)}</span>
                        <span>${items.length}</span>
                    </div>
                    ${items.map(it => renderRow(it, selected.has(it.name))).join('')}
                </div>
            `).join('');
        }
        listEl.scrollTop = prevScroll;
        updateFooter(selected.size, filtered.length, totalPool);
    }

    function renderRow(it, checked) {
        return `<label class="ol-sp-row${checked ? ' is-selected' : ''}" title="${esc(it.name)}${it.inputKind ? ` (${esc(it.inputKind)})` : ''}">
            <input type="checkbox" data-sp-source="${esc(it.name)}"${checked ? ' checked' : ''}>
            <span class="ol-sp-row-name">${esc(it.name)}</span>
            <span class="ol-sp-kind">${esc(it.kindLabel)}</span>
        </label>`;
    }

    function updateFooter(selectedCount, visibleCount, totalCount) {
        const metaEl = hostEl?.querySelector('[data-sp-meta]');
        const selectVisBtn = hostEl?.querySelector('[data-sp-select-visible]');
        const clearAllBtn = hostEl?.querySelector('[data-sp-clear-all]');
        if (metaEl) {
            const filterNote = (query.trim() || activeCategory !== 'all')
                ? ` · Showing ${visibleCount} of ${totalCount}`
                : (totalCount ? ` · ${totalCount} available` : '');
            metaEl.textContent = `${selectedCount} selected${filterNote}`;
        }
        if (selectVisBtn) selectVisBtn.hidden = visibleCount === 0;
        if (clearAllBtn) clearAllBtn.hidden = selectedCount === 0;
    }

    function syncSelection() {
        if (!hostEl || !mounted) return;
        const selected = new Set(getSelectedNames?.() || []);
        const listEl = hostEl.querySelector('[data-sp-list]');
        let visibleCount = 0;
        listEl?.querySelectorAll('input[data-sp-source]').forEach(cb => {
            visibleCount++;
            const isSel = selected.has(cb.dataset.spSource);
            cb.checked = isSel;
            cb.closest('.ol-sp-row')?.classList.toggle('is-selected', isSel);
        });
        const allItems = getNormalizedCatalog();
        const totalPool = allItems.filter(it => showAudio || it.category !== 'audio' || activeCategory === 'audio').length;
        updateFooter(selected.size, visibleCount, totalPool);
    }

    function render() {
        if (!hostEl) return;
        ensureShell();
        const allItems = getNormalizedCatalog();
        renderChips(allItems);
        renderList();
    }

    function resetFilters() {
        query = '';
        activeCategory = 'all';
        showAudio = false;
        const searchEl = hostEl?.querySelector('[data-sp-search]');
        const clearSearchBtn = hostEl?.querySelector('[data-sp-clear-search]');
        if (searchEl) searchEl.value = '';
        if (clearSearchBtn) clearSearchBtn.hidden = true;
        render();
    }

    return { render, syncSelection, resetFilters };
}
