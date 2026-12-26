/**
 * Ontime Studio — Twitch Category Mapper & Scheduled Games Audit
 *
 * Provider-agnostic: audits every unique scheduled game title, shows Mapped /
 * Verified on Twitch / Best Guess / Needs Mapping status, offers 1-click Accept
 * for smart best-guess suggestions, inline Search-and-Fix controls, and uses
 * StreamPulse's shared PlaceholderPicker for Stream Title Templates.
 */

import { esc } from '../shared/client-core.js';

const QUICK_CATEGORIES = ['Retro', 'Just Chatting', 'Special Events', 'Games + Demos'];

export function renderTwitchTab({
    host,
    twitchState,
    auditReport,
    auditLoading,
    onlyUnmapped,
    fixingTitle,
    fixSearchQuery,
    fixSearchHits,
    manualSearchHits,
    selectedManualMatch,
    titlePreview = ''
}) {
    if (!host) return;
    const tw = twitchState || {
        autoUpdateCategory: false,
        autoUpdateTitle: false,
        titleTemplate: '{{title}}',
        createMarkers: false,
        skipBreaks: true,
        fallbackCategory: '',
        mappings: []
    };

    const allItems = auditReport?.items || [];
    const guessItems = allItems.filter(it => !it.matchedByMapping && !it.twitchVerified && it.bestGuess?.id);
    const needsFixCount = allItems.filter(it => !it.matchedByMapping && it.twitchVerified === false && !it.bestGuess?.id).length;
    const mappedOrVerifiedCount = allItems.filter(it => it.matchedByMapping || it.twitchVerified === true).length;
    const visibleItems = onlyUnmapped
        ? allItems.filter(it => !it.matchedByMapping && it.twitchVerified !== true)
        : allItems;

    const statusPillFor = item => {
        if (item.matchedByMapping) return '<span class="ot-pill is-live">Mapped</span>';
        if (item.twitchVerified === true) return '<span class="ot-pill is-live">Verified on Twitch</span>';
        if (item.bestGuess?.id) return `<span class="ot-pill is-accent">Best Guess (${item.bestGuess.score || 0}%)</span>`;
        if (item.twitchVerified === false) return '<span class="ot-pill is-danger">Needs Mapping</span>';
        return '<span class="ot-pill">Unchecked</span>';
    };

    host.innerHTML = `
        <div class="ot-card">
            <div class="ot-card-head">
                <div>
                    <strong>Twitch Channel &amp; Category Auto-Sync</strong>
                    <div style="font-size:0.78rem;color:var(--text-muted);">Provider-agnostic: updates your Twitch category and/or stream title whenever StreamPulse's active schedule item changes, or push manually in 1 click.</div>
                </div>
                <div class="ot-toolbar">
                    <button type="button" class="btn btn-sm" data-ot-act="tw-apply">Push Current Game to Twitch</button>
                    <button type="button" class="btn btn-primary btn-sm" data-ot-act="tw-save-cfg">Save Settings</button>
                </div>
            </div>

            <div class="ot-toolbar" style="gap:1rem;">
                <label class="ot-check"><input type="checkbox" id="ot-tw-cat"${tw.autoUpdateCategory ? ' checked' : ''}><span>Auto-update Twitch Category</span></label>
                <label class="ot-check"><input type="checkbox" id="ot-tw-title"${tw.autoUpdateTitle ? ' checked' : ''}><span>Auto-update Stream Title</span></label>
                <label class="ot-check"><input type="checkbox" id="ot-tw-markers"${tw.createMarkers ? ' checked' : ''}><span>Create Stream Marker on new run</span></label>
                <label class="ot-check"><input type="checkbox" id="ot-tw-breaks"${tw.skipBreaks !== false ? ' checked' : ''}><span>Skip filtered cues</span></label>
            </div>

            <div class="ot-form-grid">
                <label class="ot-field">
                    <span>Stream Title Template</span>
                    <div class="ot-template-row">
                        <input type="text" id="ot-tw-template" value="${esc(tw.titleTemplate || '{{title}}')}" placeholder="{{title}} ({{system}}) — Marathon">
                        <button type="button" class="btn btn-sm" data-ot-act="tw-pick-placeholder">Insert Placeholder</button>
                    </div>
                    <span style="font-size:0.73rem;color:var(--text-muted);" id="ot-tw-template-preview-wrap"${titlePreview ? '' : ' hidden'}>Preview: <strong style="color:var(--text);" id="ot-tw-template-preview">${esc(titlePreview)}</strong></span>
                </label>
                <label class="ot-field">
                    <span>Fallback Category (when title not found)</span>
                    <input type="text" id="ot-tw-fallback" value="${esc(tw.fallbackCategory || '')}" placeholder="Retro or Special Events">
                </label>
            </div>

            ${tw.lastResult ? `
                <div style="font-size:0.78rem;color:var(--text-muted);">
                    Last Twitch push: <strong>${esc(tw.lastResult.itemTitle)}</strong> → ${tw.lastResult.ok ? `Category "${esc(tw.lastResult.categoryName || 'unchanged')}"` : `Error: ${esc(tw.lastResult.error)}`}
                </div>
            ` : ''}
        </div>

        <div class="ot-card">
            <div class="ot-card-head">
                <div>
                    <strong>Scheduled Games Category Audit</strong>
                    <div style="font-size:0.78rem;color:var(--text-muted);">Strips speedrun/marathon suffixes automatically, finds closest Twitch category best guesses, and lets you accept or fix any game inline.</div>
                </div>
                <div class="ot-toolbar">
                    ${allItems.length ? `<span class="ot-pill is-live">${mappedOrVerifiedCount} ready</span>` : ''}
                    ${guessItems.length > 0 ? `<span class="ot-pill is-accent">${guessItems.length} best guess</span>` : ''}
                    ${needsFixCount > 0 ? `<span class="ot-pill is-danger">${needsFixCount} need mapping</span>` : ''}
                    ${guessItems.length > 0 ? `<button type="button" class="btn btn-sm" data-ot-act="tw-accept-all-guesses">Accept All Best Guesses (${guessItems.length})</button>` : ''}
                    <label class="ot-check" style="font-size:0.76rem;">
                        <input type="checkbox" data-ot-tw-filter="unmapped"${onlyUnmapped ? ' checked' : ''}>
                        <span>Unmapped / guesses only</span>
                    </label>
                    <button type="button" class="btn btn-primary btn-sm" data-ot-act="tw-audit-twitch"${auditLoading ? ' disabled' : ''}>${auditLoading ? 'Checking Twitch…' : 'Check All Against Twitch'}</button>
                </div>
            </div>

            <div class="ot-table-wrap">
                <table class="ot-table">
                    <thead>
                        <tr>
                            <th>Scheduled Game / Cue</th>
                            <th>Status</th>
                            <th>Twitch Category</th>
                            <th style="text-align:right;">Action</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${visibleItems.length ? visibleItems.map(item => {
                            const isFixing = fixingTitle && fixingTitle.toLowerCase() === item.title.toLowerCase();
                            const inlineHits = fixSearchHits.length ? fixSearchHits : (item.suggestions || []);
                            const gi = item.gameInfo || null;
                            const exactMetadata = tw.mappings?.find(m => m.matchType === 'exact' && m.match.toLowerCase() === item.title.toLowerCase())?.metadata || {};
                            const artUrl = item.mapping?.metadata?.coverArt || gi?.cover || (!item.matchedByMapping ? item.boxArtUrl : '') || '';
                            const metaBits = [
                                gi?.releaseYear,
                                gi?.platforms?.length ? gi.platforms.join(', ') : '',
                                gi?.developers?.length ? gi.developers[0] : ''
                            ].filter(Boolean);
                            return `
                                <tr>
                                    <td>
                                        <strong>${esc(item.title)}</strong>
                                        ${item.system || item.year ? `<div style="font-size:0.74rem;color:var(--text-muted);">${esc([item.system, item.year].filter(Boolean).join(' · '))}</div>` : ''}
                                    </td>
                                    <td style="white-space:nowrap;">
                                        ${statusPillFor(item)}
                                        ${item.matchReason ? `<div style="font-size:0.72rem;color:var(--text-muted);margin-top:0.2rem;white-space:normal;">${esc(item.matchReason)}</div>` : ''}
                                    </td>
                                    <td>
                                        <div class="ot-cat-cell">
                                            ${artUrl ? `<img class="ot-cat-art" src="${esc(artUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
                                            <div class="ot-cat-info">
                                                <div>
                                                    <strong>${esc(item.categoryName || '—')}</strong>
                                                    ${item.usedFallback ? '<span class="ot-pill is-warn" style="margin-left:0.35rem;">Fallback</span>' : ''}
                                                </div>
                                                ${metaBits.length ? `<div style="font-size:0.74rem;color:var(--text-muted);">${esc(metaBits.join(' · '))}${gi?.igdbUrl ? ` · <a href="${esc(gi.igdbUrl)}" target="_blank" rel="noopener" style="color:var(--accent);">IGDB</a>` : ''}</div>` : ''}
                                                ${item.mapping?.titleOverride ? `<div style="font-size:0.72rem;color:var(--text-muted);">Title override: <code>${esc(item.mapping.titleOverride)}</code></div>` : ''}
                                            </div>
                                        </div>
                                    </td>
                                    <td style="text-align:right;white-space:nowrap;">
                                        <div class="ot-toolbar" style="justify-content:flex-end;">
                                            ${item.bestGuess?.id && !item.matchedByMapping ? `
                                                <button type="button" class="btn btn-primary btn-sm" data-ot-fix-pick-game="${esc(item.title)}" data-ot-fix-pick-cat="${esc(item.bestGuess.name)}" data-ot-fix-pick-id="${esc(item.bestGuess.id)}">Accept</button>
                                            ` : ''}
                                            <button type="button" class="btn btn-sm" data-ot-fix-game="${esc(item.title)}">${isFixing ? 'Close' : (item.matchedByMapping ? 'Edit Map' : 'Fix / Map')}</button>
                                        </div>
                                    </td>
                                </tr>
                                ${isFixing ? `
                                    <tr class="ot-inline-fix-row">
                                        <td colspan="4">
                                            <div class="ot-inline-fix">
                                                <div class="ot-toolbar" style="width:100%;">
                                                    <input type="text" id="ot-fix-query" value="${esc(fixSearchQuery)}" placeholder="Search Twitch categories for ${esc(item.title)}..." style="flex:1;min-width:200px;">
                                                    <button type="button" class="btn btn-sm" data-ot-act="tw-fix-search">Search Twitch</button>
                                                    <button type="button" class="btn btn-primary btn-sm" data-ot-act="tw-fix-save-manual" data-ot-game-title="${esc(item.title)}">Save Exact Name</button>
                                                </div>
                                                <div class="ot-chip-row">
                                                    <span style="font-size:0.72rem;color:var(--text-muted);align-self:center;">Quick assign:</span>
                                                    ${QUICK_CATEGORIES.map(cat => `<button type="button" class="btn btn-sm" data-ot-fix-pick-game="${esc(item.title)}" data-ot-fix-pick-cat="${esc(cat)}" data-ot-fix-pick-id="">${esc(cat)}</button>`).join('')}
                                                </div>
                                                ${inlineHits.length ? `
                                                    <div class="ot-search-results">
                                                        ${inlineHits.map(c => {
                                                            const hitArt = String(c.boxArtUrl || '').replace('{width}', '64').replace('{height}', '86');
                                                            return `
                                                                <button type="button" class="ot-search-hit" data-ot-fix-pick-game="${esc(item.title)}" data-ot-fix-pick-cat="${esc(c.name)}" data-ot-fix-pick-id="${esc(c.id)}">
                                                                    <span class="ot-cat-cell">
                                                                        ${hitArt ? `<img class="ot-cat-art is-sm" src="${esc(hitArt)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
                                                                        <span><strong>${esc(c.name)}</strong>${c.score ? ` <span style="font-size:0.74rem;color:var(--text-muted);">(${c.score}% match)</span>` : ''}</span>
                                                                    </span>
                                                                    <span class="ot-pill is-accent">Use Category</span>
                                                                </button>
                                                            `;
                                                        }).join('')}
                                                    </div>
                                                ` : '<div style="font-size:0.75rem;color:var(--text-muted);">Click Search Twitch to pick a Twitch category, use a quick category above, or type a name and click Save Exact Name.</div>'}
                                                <div class="ot-form-grid" style="width:100%;">
                                                    <label class="ot-field"><span>Game system</span><input id="ot-game-system" type="text" maxlength="80" value="${esc(exactMetadata.system || '')}" placeholder="e.g. TI-92"></label>
                                                    <label class="ot-field"><span>System / hardware used</span><input id="ot-game-system-tech" type="text" maxlength="80" value="${esc(exactMetadata.systemTech || '')}" placeholder="Optional"></label>
                                                    <label class="ot-field"><span>Release year</span><input id="ot-game-year" type="text" maxlength="20" value="${esc(exactMetadata.year || '')}" placeholder="e.g. 1995"></label>
                                                    <label class="ot-field"><span>Cover art URL or asset path</span><input id="ot-game-art" type="text" maxlength="500" value="${esc(exactMetadata.coverArt || '')}" placeholder="/assets/... or https://..."></label>
                                                </div>
                                                <div class="ot-toolbar"><button type="button" class="btn btn-sm" data-ot-game-metadata="${esc(item.title)}">Save game metadata</button><span class="ot-subtext">Independent of Twitch category. Blank fields inherit broader rules or schedule values.</span></div>
                                            </div>
                                        </td>
                                    </tr>
                                ` : ''}
                            `;
                        }).join('') : `<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:1rem;">${allItems.length ? 'Every scheduled game is mapped or verified.' : 'No scheduled games loaded yet. Connect Ontime or push a schedule to /api/schedule/feed.'}</td></tr>`}
                    </tbody>
                </table>
            </div>
        </div>

        <div class="ot-card">
            <div class="ot-card-head">
                <strong>Saved Category Override Rules (${(tw.mappings || []).length})</strong>
            </div>
            <div class="ot-form-grid" style="align-items:end;">
                <label class="ot-field">
                    <span>Schedule / Game Title Match</span>
                    <input type="text" id="ot-tw-match" placeholder="e.g. Super Mario World 96 Exit">
                </label>
                <label class="ot-field">
                    <span>Match Type</span>
                    <select id="ot-tw-match-type">
                        <option value="exact">Exact (case-insensitive)</option>
                        <option value="contains">Contains</option>
                        <option value="regex">Regex</option>
                    </select>
                </label>
                <label class="ot-field">
                    <span>Twitch Category Name</span>
                    <input type="text" id="ot-tw-cat-name" value="${esc(selectedManualMatch?.categoryName || '')}" placeholder="Search or enter Twitch category">
                </label>
                <div class="ot-toolbar">
                    <button type="button" class="btn btn-sm" data-ot-act="tw-search">Search Twitch</button>
                    <button type="button" class="btn btn-primary btn-sm" data-ot-act="tw-add-map">Add Rule</button>
                </div>
            </div>
            ${manualSearchHits.length ? `
                <div class="ot-search-results">
                    ${manualSearchHits.map(c => {
                        const hitArt = String(c.boxArtUrl || '').replace('{width}', '64').replace('{height}', '86');
                        return `<button type="button" class="ot-search-hit" data-ot-pick-tw-cat="${esc(c.name)}" data-ot-pick-tw-id="${esc(c.id)}"><span class="ot-cat-cell">${hitArt ? `<img class="ot-cat-art is-sm" src="${esc(hitArt)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}<span><strong>${esc(c.name)}</strong></span></span><span class="ot-pill is-accent">Select</span></button>`;
                    }).join('')}
                </div>
            ` : ''}

            <div class="ot-table-wrap">
                <table class="ot-table">
                    <thead>
                        <tr><th>Match</th><th>Type</th><th>Twitch Category</th><th></th></tr>
                    </thead>
                    <tbody>
                        ${(tw.mappings || []).length ? tw.mappings.map(m => `
                            <tr>
                                <td><strong>${esc(m.match)}</strong></td>
                                <td><span class="ot-pill">${esc(m.matchType)}</span></td>
                                <td>
                                    <strong>${esc(m.categoryName)}</strong>
                                    ${m.titleOverride ? `<div style="font-size:0.74rem;color:var(--text-muted);">Title override: <code>${esc(m.titleOverride)}</code></div>` : ''}
                                </td>
                                <td style="text-align:right;"><button type="button" class="btn btn-sm btn-danger" data-ot-del-tw="${esc(m.id)}">Delete</button></td>
                            </tr>
                        `).join('') : '<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:1rem;">No custom category overrides saved yet.</td></tr>'}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}
