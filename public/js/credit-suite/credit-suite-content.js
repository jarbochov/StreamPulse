/**
 * StreamPulse Credit Suite — Distraction-Free Content & Proofread View
 * Displays every Credit Block and Media/Side Clip in sequence order with content only
 * (headings, subtitles, names, roles, text, and asset thumbnails — zero formatting controls).
 */

import { mountCreditVariableControls } from './credit-suite-variable-controls.js';

const SVG_GRIP = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>';
const SVG_TRASH = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>';

function esc(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function friendlyAssetName(url) {
    if (!url) return '';
    const tail = String(url).split('/').pop() || url;
    try {
        return decodeURIComponent(tail).replace(/^[a-z0-9]{6,}-/i, '');
    } catch {
        return tail.replace(/^[a-z0-9]{6,}-/i, '');
    }
}

function copyText(text, btnEl) {
    const flash = () => {
        if (!btnEl) return;
        const prev = btnEl.dataset.origLabel || btnEl.textContent;
        btnEl.dataset.origLabel = prev;
        btnEl.textContent = 'Copied!';
        clearTimeout(btnEl._copyTimer);
        btnEl._copyTimer = setTimeout(() => { btnEl.textContent = prev; }, 1400);
    };
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(flash).catch(() => {
            try {
                const ta = document.createElement('textarea');
                ta.value = text;
                ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none;';
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                ta.remove();
                flash();
            } catch {}
        });
    }
}

export function mountCreditSuiteContent({ state, blocksApi }) {
    const previewUrl = value => window.StreamPulseCreditSuiteEngine.sanitizeMediaUrl(state.variableFeed.resolve(value || ''));
    const viewEl = document.getElementById('cs-content-view');
    const searchEl = document.getElementById('cs-content-search');
    const filterEl = document.getElementById('cs-content-filter');
    const statsEl = document.getElementById('cs-content-stats');
    const addWrapEl = document.getElementById('cs-content-add-wrap');
    const bottomAddEl = document.getElementById('cs-content-bottom-add');
    const copyBtn = document.getElementById('cs-content-copy-text');
    const listEl = document.getElementById('cs-content-blocks-list');
    const clipsEl = document.getElementById('cs-content-clips-list');
    const clipsWrap = document.getElementById('cs-content-clips-wrap');

    let query = '';
    let filterMode = 'all'; // 'all' | 'blocks' | 'clips'
    let addMenuOpen = false;
    let blockSortable = null;
    const inlineSortables = [];

    const addBlockOptions = blocksApi?.BLOCK_ADD_OPTIONS || [
        { id: 'featured', label: 'Featured Card' },
        { id: 'role-split', label: 'Role & Name Split' },
        { id: 'roster', label: 'Multi-Col Roster' },
        { id: 'section', label: 'Stacked Section' },
        { id: 'paragraph', label: 'Paragraph / Legal' },
        { id: 'image', label: 'Image Block' },
        { id: 'video', label: 'Video Block' },
        { id: 'icon', label: 'Icon Block' },
        { id: 'logo-strip', label: 'Logo / Sponsor Strip' },
        { id: 'split-row', label: 'Inline Split Row' },
        { id: 'divider', label: 'Divider' },
        { id: 'spacer', label: 'Spacer' }
    ];

    function addBlockFromProofread(kind) {
        addMenuOpen = false;
        renderAddControls();
        if (!blocksApi?.addBlock) return;
        const created = blocksApi.addBlock(kind);
        if (filterMode === 'clips') {
            filterMode = 'all';
            if (filterEl) filterEl.value = 'all';
        }
        if (query) {
            query = '';
            if (searchEl) searchEl.value = '';
        }
        render();
        if (created?.id && listEl) {
            const card = listEl.querySelector(`[data-cr-block="${CSS.escape(created.id)}"]`);
            if (card) {
                card.scrollIntoView({ behavior: 'smooth', block: 'center' });
                const firstInput = card.querySelector('.cs-cr-title-input, textarea, input[type="text"]');
                if (firstInput) firstInput.focus();
            }
        }
    }

    function renderAddControls() {
        if (addWrapEl) {
            addWrapEl.innerHTML = `
                <button type="button" class="cs-btn cs-btn-primary cs-btn-sm" id="cs-cr-add-toggle" aria-haspopup="true" aria-expanded="${addMenuOpen ? 'true' : 'false'}">
                    <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                    Add Block
                </button>
                <div class="cs-add-menu ${addMenuOpen ? 'open' : ''}" id="cs-cr-add-menu">
                    ${addBlockOptions.map(opt => `<button type="button" data-cr-new-block="${esc(opt.id)}">${esc(opt.label)}</button>`).join('')}
                </div>
            `;
            addWrapEl.querySelector('#cs-cr-add-toggle')?.addEventListener('click', ev => {
                ev.stopPropagation();
                addMenuOpen = !addMenuOpen;
                renderAddControls();
            });
            addWrapEl.querySelectorAll('[data-cr-new-block]').forEach(btn => {
                btn.addEventListener('click', () => addBlockFromProofread(btn.dataset.crNewBlock));
            });
        }
        if (bottomAddEl) {
            const showBottom = filterMode === 'all' || filterMode === 'blocks';
            bottomAddEl.style.display = showBottom ? 'flex' : 'none';
            if (showBottom) {
                const quickKinds = [
                    { id: 'featured', label: '+ Featured Card' },
                    { id: 'role-split', label: '+ Role & Name Split' },
                    { id: 'roster', label: '+ Roster' },
                    { id: 'section', label: '+ Section' },
                    { id: 'paragraph', label: '+ Paragraph' },
                    { id: 'image', label: '+ Image' },
                    { id: 'split-row', label: '+ Split Row' }
                ];
                bottomAddEl.innerHTML = quickKinds
                    .map(opt => `<button type="button" class="cs-btn cs-btn-sm" data-cr-quick-add="${esc(opt.id)}">${esc(opt.label)}</button>`)
                    .join('');
                bottomAddEl.querySelectorAll('[data-cr-quick-add]').forEach(btn => {
                    btn.addEventListener('click', () => addBlockFromProofread(btn.dataset.crQuickAdd));
                });
            }
        }
    }

    document.addEventListener('click', ev => {
        if (addMenuOpen && !ev.target.closest('#cs-content-add-wrap')) {
            addMenuOpen = false;
            renderAddControls();
        }
    });

    searchEl?.addEventListener('input', () => {
        query = (searchEl.value || '').trim().toLowerCase();
        render();
    });

    filterEl?.addEventListener('change', () => {
        filterMode = filterEl.value || 'all';
        render();
    });

    copyBtn?.addEventListener('click', ev => {
        if (!state.store.project) return;
        const engine = window.StreamPulseCreditSuiteEngine;
        const txt = engine.generatePlainText(engine.resolveProjectVariables(state.store.project, state.variableFeed.resolve));
        copyText(txt, ev.currentTarget);
    });

    function cleanupSortables() {
        if (blockSortable) { blockSortable.destroy(); blockSortable = null; }
        while (inlineSortables.length) {
            try { inlineSortables.pop().destroy(); } catch {}
        }
    }

    function resolvePlaceholderNames(expr) {
        const trimmed = String(expr || '').trim();
        if (!trimmed) return [];
        const raw = String(state.variableFeed.resolve(trimmed) ?? '').trim();
        if (!raw) return [];
        const parts = raw.includes('\n') ? raw.split(/\r?\n/) : raw.split(',');
        return parts.map(s => s.trim()).filter(Boolean).slice(0, 1000);
    }

    function renderPlaceholderPreviewHtml(expr) {
        const trimmed = String(expr || '').trim();
        if (!trimmed) {
            return '<div class="cs-cr-muted">No placeholder set. Click Pick… or type a placeholder like <code>{{donors.3d.list}}</code>.</div>';
        }
        const resolved = resolvePlaceholderNames(trimmed);
        if (!resolved.length) {
            return '<div class="cs-cr-muted">Currently empty (no matching entries resolved yet).</div>';
        }
        const shown = resolved.slice(0, 60);
        const extra = resolved.length - shown.length;
        return `
            <div class="cs-cr-ds-preview-head">Resolved live (${resolved.length} ${resolved.length === 1 ? 'entry' : 'entries'}):</div>
            <div class="cs-cr-ds-chips">
                ${shown.map(name => `<span class="cs-cr-ds-chip">${esc(name)}</span>`).join('')}
                ${extra > 0 ? `<span class="cs-cr-ds-chip muted">+${extra} more</span>` : ''}
            </div>
        `;
    }

    function dataSourceSummary(b) {
        const dsrc = b.dataSource;
        if (!dsrc || !dsrc.type || dsrc.type === 'manual') return '';
        const ds = state.store.dataSources || {};
        if (dsrc.type === 'placeholder') return dsrc.expression ? `Live Placeholder: ${dsrc.expression}` : 'Live Placeholder';
        if (dsrc.type === 'variable-set') {
            const set = (ds.variableSets || []).find(s => s.id === dsrc.sourceId);
            return `Variable Set: ${set ? set.label : (dsrc.sourceId || 'None selected')}`;
        }
        if (dsrc.type === 'list-variable') {
            const lv = (ds.listVariables || []).find(v => v.id === dsrc.sourceId);
            return `List Variable: ${lv ? lv.label : (dsrc.sourceId || 'None selected')}`;
        }
        if (dsrc.type === 'session-credits') {
            const cat = (ds.sessionCategories || []).find(c => c.id === dsrc.sessionCategory);
            return `Session Contributors: ${cat ? cat.label : (dsrc.sessionCategory || 'All')}`;
        }
        return '';
    }

    function blockMatchesQuery(b) {
        if (!query) return true;
        const placeholderNames = b.type === 'roster' && b.dataSource?.type === 'placeholder'
            ? resolvePlaceholderNames(b.dataSource.expression)
            : [];
        const hay = [
            b.title,
            b.subtitle,
            b.content,
            b.caption,
            b.mediaUrl,
            b.dataSource?.expression,
            ...placeholderNames,
            ...(b.rows || []).flatMap(r => [r.role, r.name]),
            ...(b.names || []).flatMap(n => [n.name, n.editedName]),
            ...(b.logos || []).flatMap(l => [l.label, l.url]),
            ...(b.composite?.elements || []).flatMap(e => [e.name, e.text, e.mediaUrl])
        ].join(' ').toLowerCase();
        return hay.includes(query);
    }

    function clipMatchesQuery(c) {
        if (!query) return true;
        const hay = [c.name, c.elementType, c.text, c.subtext, c.caption, c.badgeLabel, c.counterLabel, c.counterValue, c.mediaUrl].join(' ').toLowerCase();
        return hay.includes(query);
    }

    function computeStats(proj) {
        const blocks = proj.blocks || [];
        let namesCount = 0;
        for (const b of blocks) {
            if (b.enabled === false) continue;
            if (b.type === 'role-split') namesCount += (b.rows || []).filter(r => r.checked !== false).length;
            else if (b.type === 'roster') {
                if (b.dataSource?.type === 'placeholder') {
                    namesCount += resolvePlaceholderNames(b.dataSource.expression).length;
                } else {
                    namesCount += (b.names || []).filter(n => n.checked !== false).length;
                }
            }
        }
        const clipsCount = (proj.tracks || []).reduce((acc, tr) => acc + (tr.clips || []).length, 0);
        return `${blocks.length} blocks · ${namesCount} credited entries · ${clipsCount} side/overlay clips`;
    }

    function renderBlockCard(b, index) {
        const typeLabel = b.type === 'media' ? (b.mediaKind || 'image') : b.type.replace('-', ' ');
        const isDisabled = b.enabled === false;
        let inner = '';

        if (b.type === 'composite') {
            inner = `<div class="cs-field"><label>Card Name (not broadcast)</label><input type="text" data-cb="${esc(b.id)}" data-field="title" value="${esc(b.title)}"></div>
                <p class="cs-cr-muted">Composite elements keep their own fonts, sizes and layout. Edit the design in the Studio inspector.</p>
                ${b.composite.elements.map(element => `<div class="cs-field">
                    <label>${esc(element.name)} (${esc(element.type)})${element.enabled ? '' : ' — hidden'}</label>
                    ${['text', 'number', 'shape'].includes(element.type) ? `<textarea data-cr-element="${esc(element.id)}" data-cr-block="${esc(b.id)}" data-field="text">${esc(element.text)}</textarea>`
                : element.type === 'image' ? `<input type="text" data-cr-element="${esc(element.id)}" data-cr-block="${esc(b.id)}" data-field="mediaUrl" value="${esc(element.mediaUrl)}">` : `<span class="cs-cr-muted">${esc(element.iconClass)}</span>`}
                </div>`).join('')}`;
        } else if (b.type === 'spacer') {
            inner = `<div class="cs-cr-muted">Blank vertical space (${b.spacerHeight || 120}px)</div>`;
        } else if (b.type === 'divider') {
            inner = `<div class="cs-cr-muted">Separator (${esc(b.dividerStyle || 'fade')})</div>`;
        } else {
            inner += `
                <div class="cs-cr-head-inputs">
                    <input type="text" class="cs-cr-title-input" data-cb="${esc(b.id)}" data-field="title" value="${esc(b.title || '')}" placeholder="Heading / Section title...">
                    <input type="text" class="cs-cr-sub-input" data-cb="${esc(b.id)}" data-field="subtitle" value="${esc(b.subtitle || '')}" placeholder="Subtitle (optional)...">
                </div>
            `;

            if (b.type === 'role-split') {
                const rows = b.rows || [];
                inner += `
                    <div class="cs-cr-rows" data-cr-rows="${esc(b.id)}">
                        ${rows.map((r, ri) => `
                            <div class="cs-cr-pair-row">
                                <span class="cs-grip" title="Drag row">${SVG_GRIP}</span>
                                <input type="checkbox" data-cr-rchk="${esc(b.id)}:${ri}" ${r.checked !== false ? 'checked' : ''} title="Include in credits">
                                <input type="text" data-cr-rrole="${esc(b.id)}:${ri}" value="${esc(r.role)}" placeholder="Role / Title">
                                <input type="text" data-cr-rname="${esc(b.id)}:${ri}" value="${esc(r.name)}" placeholder="Name">
                                <button type="button" class="cs-mini-icon-btn danger" data-cr-rdel="${esc(b.id)}:${ri}" title="Remove row">&times;</button>
                            </div>
                        `).join('')}
                    </div>
                    <div class="cs-cr-foot-actions">
                        <button type="button" class="cs-btn cs-btn-sm" data-cr-add-row="${esc(b.id)}">+ Add Role &amp; Name</button>
                    </div>
                `;
            } else if (b.type === 'roster') {
                const dsrc = b.dataSource || { type: 'manual' };
                if (dsrc.type === 'placeholder') {
                    inner += `
                        <div class="cs-cr-ds-box">
                            <div class="cs-cr-ds-row">
                                <span class="cs-pill accent">Live Placeholder</span>
                                <input type="text" class="cs-cr-ds-input" data-cr-ds-expr="${esc(b.id)}" value="${esc(dsrc.expression || '')}" placeholder="e.g. {{rep.streampulse.donors.text|days:3}}">
                                <button type="button" class="cs-btn cs-btn-sm" data-cr-ds-pick="${esc(b.id)}" title="Insert placeholder">Pick…</button>
                            </div>
                            <div class="cs-cr-ds-preview" data-cr-ds-preview="${esc(b.id)}">
                                ${renderPlaceholderPreviewHtml(dsrc.expression)}
                            </div>
                        </div>
                    `;
                } else {
                    const summary = dataSourceSummary(b);
                    const names = b.names || [];
                    inner += `
                        ${summary ? `<div class="cs-cr-muted">${esc(summary)}</div>` : ''}
                        <div class="cs-cr-rows" data-cr-names="${esc(b.id)}">
                            ${names.map((n, ni) => `
                                <div class="cs-cr-name-row">
                                    <span class="cs-grip" title="Drag name">${SVG_GRIP}</span>
                                    <input type="checkbox" data-cr-nchk="${esc(b.id)}:${ni}" ${n.checked !== false ? 'checked' : ''} title="Include in credits">
                                    <input type="text" data-cr-nval="${esc(b.id)}:${ni}" value="${esc(n.editedName || n.name)}" placeholder="Name">
                                    <button type="button" class="cs-mini-icon-btn danger" data-cr-ndel="${esc(b.id)}:${ni}" title="Remove name">&times;</button>
                                </div>
                            `).join('')}
                        </div>
                        <div class="cs-cr-foot-actions">
                            <button type="button" class="cs-btn cs-btn-sm" data-cr-add-name="${esc(b.id)}">+ Add Name</button>
                        </div>
                    `;
                }
            } else if (['featured', 'section', 'paragraph'].includes(b.type)) {
                inner += `<textarea class="cs-cr-textarea" data-cb="${esc(b.id)}" data-field="content" placeholder="Credit lines or paragraph text...">${esc(b.content || '')}</textarea>`;
            } else if (b.type === 'media' || b.type === 'split-row') {
                const thumb = b.mediaKind === 'icon'
                    ? `<div class="cs-cr-thumb-icon"><i class="${esc(b.mediaIcon || 'fa-solid fa-film')}"></i></div>`
                    : (b.mediaUrl
                        ? (b.mediaKind === 'video'
                            ? `<video class="cs-cr-thumb" src="${esc(previewUrl(b.mediaUrl))}" muted preload="metadata"></video>`
                            : `<img class="cs-cr-thumb" src="${esc(previewUrl(b.mediaUrl))}" alt="">`)
                        : `<div class="cs-cr-thumb-empty">No ${esc(b.mediaKind || 'image')}</div>`);
                inner += `
                    <div class="cs-cr-asset-row">
                        ${thumb}
                        <div class="cs-cr-asset-meta">
                            <div class="cs-cr-asset-file">${b.mediaKind === 'icon' ? esc(b.mediaIcon || 'Icon') : (esc(friendlyAssetName(b.mediaUrl)) || 'No asset chosen')}</div>
                            ${b.type === 'media'
                                ? `<input type="text" data-cb="${esc(b.id)}" data-field="caption" value="${esc(b.caption || '')}" placeholder="Caption (optional)...">`
                                : `<textarea class="cs-cr-textarea" data-cb="${esc(b.id)}" data-field="content" placeholder="Text beside media...">${esc(b.content || '')}</textarea>`
                            }
                        </div>
                        <button type="button" class="cs-btn cs-btn-sm" data-cr-pick-media="${esc(b.id)}">${b.mediaKind === 'icon' ? 'Pick Icon' : 'Choose Asset'}</button>
                    </div>
                `;
            } else if (b.type === 'logo-strip') {
                const logos = b.logos || [];
                inner += `
                    <div class="cs-cr-logos">
                        ${logos.map((lg, li) => `
                            <div class="cs-cr-logo-chip">
                                ${lg.url ? `<img src="${esc(previewUrl(lg.url))}" alt="">` : `<i class="${esc(lg.iconClass || 'fa-solid fa-star')}"></i>`}
                                <input type="text" data-cr-llbl="${esc(b.id)}:${li}" value="${esc(lg.label || '')}" placeholder="Label">
                                <button type="button" class="cs-mini-icon-btn danger" data-cr-ldel="${esc(b.id)}:${li}" title="Remove">&times;</button>
                            </div>
                        `).join('')}
                        <button type="button" class="cs-btn cs-btn-sm" data-cr-add-logo="${esc(b.id)}">+ Logo</button>
                    </div>
                `;
            }
        }

        return `
            <article class="cs-cr-card ${isDisabled ? 'disabled' : ''}" data-cr-block="${esc(b.id)}">
                <div class="cs-cr-card-head">
                    <span class="cs-grip" title="Drag to reorder">${SVG_GRIP}</span>
                    <span class="cs-cr-order">${index + 1}</span>
                    <span class="cs-pill">${esc(typeLabel)}</span>
                    ${state.store.project?.mode === 'presentation' ? '' : `<button type="button" class="cs-mode-chip ${b.presentation === 'card' ? 'card' : 'crawl'}" data-cr-toggle-pres="${esc(b.id)}" title="Click to switch between Card (Fade) and Crawl (Scroll)">${b.presentation === 'card' ? 'Card' : 'Crawl'}</button>`}
                    <label class="cs-check-row" style="margin-left:auto;font-size:11px;color:var(--text-muted);">
                        <input type="checkbox" data-cr-enabled="${esc(b.id)}" ${!isDisabled ? 'checked' : ''}> Active
                    </label>
                    <button type="button" class="cs-mini-icon-btn danger" data-cr-del-block="${esc(b.id)}" title="Delete block">${SVG_TRASH}</button>
                </div>
                <div class="cs-cr-card-body">${inner}</div>
            </article>
        `;
    }

    function renderClipCard(tr, c) {
        const isAudio = tr.layer === 'audio' || c.elementType === 'audio';
        const isMedia = c.elementType === 'image' || c.elementType === 'video';
        const isSlideshow = c.elementType === 'slideshow';
        const iconForClip = c.elementType === 'badge'
            ? c.badgeIcon
            : ((c.elementType === 'icon' || c.elementType === 'shape') ? c.iconClass : '');
        const slides = isSlideshow ? (c.slideshowImages || []).filter(Boolean) : [];
        const thumb = isAudio
            ? `<div class="cs-cr-thumb-icon"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg></div>`
            : isMedia
                ? (c.mediaUrl
                    ? (c.elementType === 'video'
                        ? `<video class="cs-cr-thumb" src="${esc(previewUrl(c.mediaUrl))}" muted preload="metadata"></video>`
                        : `<img class="cs-cr-thumb" src="${esc(previewUrl(c.mediaUrl))}" alt="">`)
                    : `<div class="cs-cr-thumb-empty">No ${esc(c.elementType)}</div>`)
                : isSlideshow
                    ? (slides[0]
                        ? `<img class="cs-cr-thumb" src="${esc(previewUrl(slides[0]))}" alt="">`
                        : `<div class="cs-cr-thumb-empty">0 slides</div>`)
                    : (iconForClip ? `<div class="cs-cr-thumb-icon"><i class="${esc(iconForClip)}"></i></div>` : '');

        return `
            <article class="cs-cr-card ${c.enabled === false ? 'disabled' : ''}">
                <div class="cs-cr-card-head">
                    <span class="cs-pill">${esc(tr.name)}</span>
                    <span class="cs-pill accent">${esc(isAudio ? (c.audioRole === 'sfx' ? 'sfx' : 'music') : c.elementType)}</span>
                    <input type="text" class="cs-cr-inline-name" data-cc="${esc(tr.id)}:${esc(c.id)}" data-field="name" value="${esc(c.name || '')}" placeholder="Clip name">
                    <button type="button" class="cs-mini-icon-btn danger" data-cr-del-clip="${esc(tr.id)}:${esc(c.id)}" title="Delete clip">${SVG_TRASH}</button>
                </div>
                <div class="cs-cr-card-body">
                    <div class="cs-cr-asset-row">
                        ${thumb}
                        <div class="cs-cr-asset-meta">
                            ${(isMedia || isAudio) ? `<div class="cs-cr-asset-file">${esc(friendlyAssetName(c.mediaUrl)) || 'No asset chosen'}</div>` : ''}
                            ${isAudio ? `<div class="cs-cr-muted">Volume ${c.audioVolume ?? 80}%${c.audioMuted ? ' (Muted)' : ''}${c.audioLoop ? ' · Loop' : ''}</div>` : ''}
                            ${isSlideshow ? `<div class="cs-cr-asset-file">${slides.length} slide${slides.length === 1 ? '' : 's'}${slides.length ? ': ' + esc(slides.map(friendlyAssetName).slice(0, 3).join(', ')) : ''}</div>` : ''}
                            ${(c.elementType === 'text' || c.elementType === 'shape') ? `<input type="text" data-cc="${esc(tr.id)}:${esc(c.id)}" data-field="text" value="${esc(c.text || '')}" placeholder="Heading / Text...">` : ''}
                            ${c.elementType === 'shape' ? `<textarea class="cs-cr-textarea" style="min-height:48px;" data-cc="${esc(tr.id)}:${esc(c.id)}" data-field="subtext" placeholder="Subtext...">${esc(c.subtext || '')}</textarea>` : ''}
                            ${isMedia ? `<input type="text" data-cc="${esc(tr.id)}:${esc(c.id)}" data-field="caption" value="${esc(c.caption || '')}" placeholder="Caption (optional)...">` : ''}
                            ${c.elementType === 'badge' ? `<input type="text" data-cc="${esc(tr.id)}:${esc(c.id)}" data-field="badgeLabel" value="${esc(c.badgeLabel || '')}" placeholder="Badge label">` : ''}
                            ${(c.elementType === 'counter' || c.elementType === 'meter') ? `<div class="cs-grid-2"><input type="text" data-cc="${esc(tr.id)}:${esc(c.id)}" data-field="counterLabel" value="${esc(c.counterLabel || '')}" placeholder="Label"><input type="text" data-cc="${esc(tr.id)}:${esc(c.id)}" data-field="counterValue" value="${esc(c.counterValue || '')}" placeholder="Value"></div>` : ''}
                            ${c.elementType === 'pattern' ? `<div class="cs-cr-asset-file">Pattern: ${esc(c.patternPreset || 'starfield')} (${esc(c.patternPalette || 'galaxy')})</div>` : ''}
                            ${c.elementType === 'cutout' ? `<div class="cs-cr-asset-file">Cutout punch-through zone</div>` : ''}
                        </div>
                        ${(isMedia || isAudio) ? `<button type="button" class="cs-btn cs-btn-sm" data-cr-pick-clip="${esc(tr.id)}:${esc(c.id)}">${isAudio ? 'Choose Audio' : 'Choose Asset'}</button>` : ''}
                    </div>
                </div>
            </article>
        `;
    }

    function render() {
        const proj = state.store.project;
        if (!proj || !viewEl || state.store.studioView !== 'content') return;

        cleanupSortables();
        renderAddControls();
        if (statsEl) statsEl.textContent = computeStats(proj);

        const showBlocks = filterMode === 'all' || filterMode === 'blocks';
        const showClips = filterMode === 'all' || filterMode === 'clips';

        if (listEl) {
            listEl.style.display = showBlocks ? '' : 'none';
            if (showBlocks) {
                const visible = (proj.blocks || []).map((b, i) => ({ b, i })).filter(({ b }) => blockMatchesQuery(b));
                listEl.innerHTML = visible.length
                    ? visible.map(({ b, i }) => renderBlockCard(b, i)).join('')
                    : '<div class="cs-cr-empty">No matching credit blocks found.</div>';
            }
        }

        if (clipsWrap && clipsEl) {
            const allClips = [];
            for (const tr of (proj.tracks || [])) {
                for (const c of (tr.clips || [])) {
                    if (clipMatchesQuery(c)) allClips.push({ tr, c });
                }
            }
            clipsWrap.style.display = (showClips && allClips.length) ? '' : 'none';
            if (showClips && allClips.length) {
                clipsEl.innerHTML = allClips.map(({ tr, c }) => renderClipCard(tr, c)).join('');
            }
        }

        mountCreditVariableControls(viewEl, state);

        // Bind direct block field edits
        const editBlock = (bid, fn, opts = {}) => state.mutateProject(p => {
            const blk = p.blocks.find(x => x.id === bid);
            if (blk) fn(blk);
        }, opts);

        viewEl.querySelectorAll('[data-cb]').forEach(el => {
            el.addEventListener('input', () => editBlock(el.dataset.cb, b => { b[el.dataset.field] = el.value; }, { undoGroup: `cb:${el.dataset.cb}:${el.dataset.field}` }));
        });
        viewEl.querySelectorAll('[data-cr-element]').forEach(input => input.addEventListener('input', () => editBlock(input.dataset.crBlock, block => {
            const element = block.composite.elements.find(e => e.id === input.dataset.crElement);
            if (element) element[input.dataset.field] = input.value;
        }, { undoGroup: `composite:${input.dataset.crBlock}:${input.dataset.crElement}:${input.dataset.field}` })));
        viewEl.querySelectorAll('[data-cr-enabled]').forEach(el => {
            el.addEventListener('change', () => editBlock(el.dataset.crEnabled, b => { b.enabled = el.checked; }, { reason: 'project-structure' }));
        });
        viewEl.querySelectorAll('[data-cr-toggle-pres]').forEach(btn => {
            btn.addEventListener('click', () => editBlock(btn.dataset.crTogglePres, b => {
                b.presentation = b.presentation === 'card' ? 'crawl' : 'card';
            }, { reason: 'project-structure' }));
        });
        viewEl.querySelectorAll('[data-cr-del-block]').forEach(btn => {
            btn.addEventListener('click', () => {
                const bid = btn.dataset.crDelBlock;
                state.mutateProject(p => { p.blocks = p.blocks.filter(x => x.id !== bid); }, { reason: 'project-structure' });
            });
        });

        // Role-split inline controls
        viewEl.querySelectorAll('[data-cr-rchk]').forEach(el => {
            el.addEventListener('change', () => {
                const [bid, idx] = el.dataset.crRchk.split(':');
                editBlock(bid, b => { if (b.rows[Number(idx)]) b.rows[Number(idx)].checked = el.checked; });
            });
        });
        viewEl.querySelectorAll('[data-cr-rrole]').forEach(el => {
            el.addEventListener('input', () => {
                const [bid, idx] = el.dataset.crRrole.split(':');
                editBlock(bid, b => { if (b.rows[Number(idx)]) b.rows[Number(idx)].role = el.value; }, { undoGroup: `cr-r:${bid}:${idx}` });
            });
        });
        viewEl.querySelectorAll('[data-cr-rname]').forEach(el => {
            el.addEventListener('input', () => {
                const [bid, idx] = el.dataset.crRname.split(':');
                editBlock(bid, b => { if (b.rows[Number(idx)]) b.rows[Number(idx)].name = el.value; }, { undoGroup: `cr-n:${bid}:${idx}` });
            });
        });
        viewEl.querySelectorAll('[data-cr-rdel]').forEach(btn => {
            btn.addEventListener('click', () => {
                const [bid, idx] = btn.dataset.crRdel.split(':');
                editBlock(bid, b => { b.rows.splice(Number(idx), 1); }, { reason: 'project-structure' });
            });
        });
        viewEl.querySelectorAll('[data-cr-add-row]').forEach(btn => {
            btn.addEventListener('click', () => {
                editBlock(btn.dataset.crAddRow, b => {
                    b.rows = b.rows || [];
                    b.rows.push({ id: `r-${Date.now()}`, role: '', name: '', checked: true });
                }, { reason: 'project-structure' });
            });
        });

        // Roster inline controls
        viewEl.querySelectorAll('[data-cr-ds-expr]').forEach(el => {
            el.addEventListener('input', () => {
                const bid = el.dataset.crDsExpr;
                editBlock(bid, b => {
                    b.dataSource = b.dataSource || { type: 'placeholder' };
                    b.dataSource.expression = el.value;
                }, { undoGroup: `cr-ds:${bid}` });
                const previewEl = viewEl.querySelector(`[data-cr-ds-preview="${CSS.escape(bid)}"]`);
                if (previewEl) previewEl.innerHTML = renderPlaceholderPreviewHtml(el.value);
                if (statsEl && state.store.project) statsEl.textContent = computeStats(state.store.project);
            });
        });
        viewEl.querySelectorAll('[data-cr-ds-pick]').forEach(btn => {
            btn.addEventListener('click', () => {
                const bid = btn.dataset.crDsPick;
                const input = viewEl.querySelector(`[data-cr-ds-expr="${CSS.escape(bid)}"]`);
                if (!input || !window.PlaceholderPicker?.open) return;
                window.PlaceholderPicker.open({
                    getStatus: () => state.variableFeed?.getStatus?.() || {},
                    onPick: token => {
                        input.value = `{{${token}}}`;
                        input.dispatchEvent(new Event('input', { bubbles: true }));
                    }
                });
            });
        });
        viewEl.querySelectorAll('[data-cr-nchk]').forEach(el => {
            el.addEventListener('change', () => {
                const [bid, idx] = el.dataset.crNchk.split(':');
                editBlock(bid, b => { if (b.names[Number(idx)]) b.names[Number(idx)].checked = el.checked; });
            });
        });
        viewEl.querySelectorAll('[data-cr-nval]').forEach(el => {
            el.addEventListener('input', () => {
                const [bid, idx] = el.dataset.crNval.split(':');
                editBlock(bid, b => {
                    const item = b.names[Number(idx)];
                    if (!item) return;
                    if (item.sourceKey) item.editedName = el.value;
                    else item.name = el.value;
                }, { undoGroup: `cr-nv:${bid}:${idx}` });
            });
        });
        viewEl.querySelectorAll('[data-cr-ndel]').forEach(btn => {
            btn.addEventListener('click', () => {
                const [bid, idx] = btn.dataset.crNdel.split(':');
                editBlock(bid, b => { b.names.splice(Number(idx), 1); }, { reason: 'project-structure' });
            });
        });
        viewEl.querySelectorAll('[data-cr-add-name]').forEach(btn => {
            btn.addEventListener('click', () => {
                editBlock(btn.dataset.crAddName, b => {
                    b.names = b.names || [];
                    b.names.push({ id: `n-${Date.now()}`, name: '', editedName: '', checked: true });
                }, { reason: 'project-structure' });
            });
        });

        // Media & Logos
        viewEl.querySelectorAll('[data-cr-pick-media]').forEach(btn => {
            btn.addEventListener('click', () => {
                const bid = btn.dataset.crPickMedia;
                const blk = (proj.blocks || []).find(x => x.id === bid);
                if (!blk) return;
                if (blk.mediaKind === 'icon') {
                    window.IconPicker?.open({ value: blk.mediaIcon || '', onPick: cls => editBlock(bid, b => { b.mediaIcon = cls; }, { reason: 'project-structure' }) });
                } else {
                    window.ImagePicker?.open({ value: blk.mediaUrl || '', kind: blk.mediaKind === 'video' ? 'video' : 'image', onPick: url => editBlock(bid, b => { b.mediaUrl = url; }, { reason: 'project-structure' }) });
                }
            });
        });
        viewEl.querySelectorAll('[data-cr-llbl]').forEach(el => {
            el.addEventListener('input', () => {
                const [bid, idx] = el.dataset.crLlbl.split(':');
                editBlock(bid, b => { if (b.logos[Number(idx)]) b.logos[Number(idx)].label = el.value; }, { undoGroup: `cr-l:${bid}:${idx}` });
            });
        });
        viewEl.querySelectorAll('[data-cr-ldel]').forEach(btn => {
            btn.addEventListener('click', () => {
                const [bid, idx] = btn.dataset.crLdel.split(':');
                editBlock(bid, b => { b.logos.splice(Number(idx), 1); }, { reason: 'project-structure' });
            });
        });
        viewEl.querySelectorAll('[data-cr-add-logo]').forEach(btn => {
            btn.addEventListener('click', () => {
                const bid = btn.dataset.crAddLogo;
                window.ImagePicker?.open({
                    kind: 'image',
                    onPick: url => editBlock(bid, b => {
                        b.logos = b.logos || [];
                        b.logos.push({ id: `lg-${Date.now()}`, url, iconClass: '', label: friendlyAssetName(url) });
                    }, { reason: 'project-structure' })
                });
            });
        });

        // Clips edits
        viewEl.querySelectorAll('[data-cc]').forEach(el => {
            el.addEventListener('input', () => {
                const [tid, cid] = el.dataset.cc.split(':');
                state.mutateProject(p => {
                    const c = p.tracks.find(t => t.id === tid)?.clips.find(x => x.id === cid);
                    if (c) c[el.dataset.field] = el.value;
                }, { undoGroup: `cc:${cid}:${el.dataset.field}` });
            });
        });
        viewEl.querySelectorAll('[data-cr-del-clip]').forEach(btn => {
            btn.addEventListener('click', () => {
                const [tid, cid] = btn.dataset.crDelClip.split(':');
                state.mutateProject(p => {
                    const tr = p.tracks.find(t => t.id === tid);
                    if (tr) tr.clips = tr.clips.filter(x => x.id !== cid);
                }, { reason: 'project-structure' });
            });
        });
        viewEl.querySelectorAll('[data-cr-pick-clip]').forEach(btn => {
            btn.addEventListener('click', () => {
                const [tid, cid] = btn.dataset.crPickClip.split(':');
                const tr = proj.tracks.find(t => t.id === tid);
                const clip = tr?.clips.find(x => x.id === cid);
                if (!clip) return;
                const isAudio = tr.layer === 'audio' || clip.elementType === 'audio';
                window.ImagePicker?.open({
                    value: clip.mediaUrl || '',
                    kind: isAudio ? 'audio' : (clip.elementType === 'video' ? 'video' : 'image'),
                    onPick: url => state.mutateProject(p => {
                        const c = p.tracks.find(t => t.id === tid)?.clips.find(x => x.id === cid);
                        if (c) c.mediaUrl = url;
                    }, { reason: 'project-structure' })
                });
            });
        });

        // Drag-and-drop reorder blocks & inline rows (only when not filtered by search)
        if (typeof Sortable !== 'undefined' && !query && listEl && showBlocks) {
            blockSortable = new Sortable(listEl, {
                animation: 150,
                handle: '.cs-cr-card-head .cs-grip',
                ghostClass: 'sortable-ghost',
                onEnd: evt => {
                    if (evt.oldIndex === evt.newIndex) return;
                    state.mutateProject(p => {
                        const [moved] = p.blocks.splice(evt.oldIndex, 1);
                        if (moved) p.blocks.splice(evt.newIndex, 0, moved);
                    }, { reason: 'project-structure' });
                }
            });
            viewEl.querySelectorAll('[data-cr-rows]').forEach(rowList => {
                const bid = rowList.dataset.crRows;
                inlineSortables.push(new Sortable(rowList, {
                    animation: 120,
                    handle: '.cs-grip',
                    onEnd: evt => {
                        if (evt.oldIndex === evt.newIndex) return;
                        editBlock(bid, b => { const [m] = b.rows.splice(evt.oldIndex, 1); b.rows.splice(evt.newIndex, 0, m); }, { reason: 'project-structure' });
                    }
                }));
            });
            viewEl.querySelectorAll('[data-cr-names]').forEach(nameList => {
                const bid = nameList.dataset.crNames;
                inlineSortables.push(new Sortable(nameList, {
                    animation: 120,
                    handle: '.cs-grip',
                    onEnd: evt => {
                        if (evt.oldIndex === evt.newIndex) return;
                        editBlock(bid, b => { const [m] = b.names.splice(evt.oldIndex, 1); b.names.splice(evt.newIndex, 0, m); }, { reason: 'project-structure' });
                    }
                }));
            });
        }
    }

    function isEditingTextIn(container) {
        const active = document.activeElement;
        if (!active || !container || !container.contains(active)) return false;
        if (active.tagName === 'TEXTAREA') return true;
        if (active.tagName === 'INPUT') {
            return !['checkbox', 'radio', 'button', 'submit', 'reset'].includes(active.type);
        }
        return Boolean(active.isContentEditable);
    }

    state.subscribe(reason => {
        if (state.store.studioView !== 'content') return;
        if (['init', 'project-switched', 'project-structure'].includes(reason)) {
            render();
        } else if (reason === 'project' || reason === 'variables') {
            if (!isEditingTextIn(viewEl)) {
                render();
            } else if (reason === 'variables' && state.store.project) {
                for (const b of (state.store.project.blocks || [])) {
                    if (b.type === 'roster' && b.dataSource?.type === 'placeholder') {
                        const previewEl = viewEl.querySelector(`[data-cr-ds-preview="${CSS.escape(b.id)}"]`);
                        if (previewEl) previewEl.innerHTML = renderPlaceholderPreviewHtml(b.dataSource.expression);
                    }
                }
                if (statsEl) statsEl.textContent = computeStats(state.store.project);
            }
        }
    });

    return { render };
}
