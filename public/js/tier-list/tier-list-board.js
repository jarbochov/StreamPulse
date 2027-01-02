/**
 * StreamPulse Tier List Maker — Board & Voting HUD Rendering
 * Renders the tier board, row headers, draggable cards, live chat voting banner,
 * and handles SortableJS integration.
 */

import { esc, $, consumeLastVoteCancelled } from './tier-list-state.js';
import { TierAudio } from './tier-list-audio.js';

let sortableInstances = [];
let unrankedSortable = null;
let hudTimerInterval = null;
let lastVoteId = null;
let lastVoteLocked = false;
let lastTickedSecond = null;
let lastDragEndAt = 0;

export function wasRecentDrag(windowMs = 260) {
    return (Date.now() - lastDragEndAt) < windowMs;
}

const DEFAULT_ITEM_THUMB = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='100' height='100' fill='%2321262d'><rect width='100' height='100'/><text x='50%' y='50%' dominant-baseline='middle' text-anchor='middle' fill='%238b949e' font-size='11' font-family='sans-serif'>No Image</text></svg>";

function formatCountdown(seconds) {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    if (s >= 60) {
        const mins = Math.floor(s / 60);
        const secs = s % 60;
        return `${mins}:${String(secs).padStart(2, '0')}`;
    }
    return `${s}s`;
}

export function getContrastColor(hexColor) {
    if (!hexColor || typeof hexColor !== 'string') return '#ffffff';
    let hex = hexColor.replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
    if (hex.length !== 6) return '#ffffff';
    const r = parseInt(hex.substr(0, 2), 16);
    const g = parseInt(hex.substr(2, 2), 16);
    const b = parseInt(hex.substr(4, 2), 16);
    const yiq = ((r * 299) + (g * 587) + (b * 114)) / 1000;
    return (yiq >= 140) ? '#111111' : '#ffffff';
}

export function renderBoard(state, onDrop, onTierDrop) {
    // Destroy previous sortable instances to prevent memory leaks
    sortableInstances.forEach(s => s.destroy());
    sortableInstances = [];
    if (unrankedSortable) {
        unrankedSortable.destroy();
        unrankedSortable = null;
    }

    const boardEl = $('tier-board');
    if (!boardEl) return;
    boardEl.innerHTML = '';

    const boardTabSpan = document.querySelector('#tab-btn-board span');
    if (boardTabSpan) {
        boardTabSpan.textContent = state.settings?.chatVotingEnabled === false ? 'Board' : 'Board & Voting';
    }

    // Populate initial tier select options for item modal
    const tierSelect = $('item-initial-tier');
    if (tierSelect) {
        tierSelect.innerHTML = '<option value="">Unranked (Pool)</option>' +
            state.tiers.map(t => `<option value="${esc(t.id)}">${esc(t.label)}</option>`).join('');
    }

    // Render each tier row
    state.tiers.forEach((tier) => {
        const row = document.createElement('div');
        row.className = 'tier-row';
        row.dataset.tierId = tier.id;

        const tierItems = state.items
            .filter(i => i.tierId === tier.id)
            .sort((a, b) => (a.order || 0) - (b.order || 0));

        const textColor = getContrastColor(tier.color);

        row.innerHTML = `
            <div class="tier-header" style="background-color: ${esc(tier.color)}; color: ${textColor};" data-tier-id="${esc(tier.id)}" title="Click to edit tier">
                <div>${esc(tier.label)}</div>
                ${tier.description ? `<div class="tier-header-sub" style="color: ${textColor};">${esc(tier.description)}</div>` : ''}
            </div>
            <div class="tier-content" data-tier-id="${esc(tier.id)}">
                ${tierItems.map(item => renderItemCard(item, state)).join('')}
            </div>
            <div class="tier-row-actions">
                <button type="button" class="tier-action-btn icon-btn tier-grip" data-tier-id="${esc(tier.id)}" title="Drag to reorder, or press Up / Down" aria-label="Reorder tier ${esc(tier.label)}. Drag, or press the up and down arrow keys."><svg class="ico" viewBox="0 0 24 24"><circle cx="9" cy="5" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="19" r="1"/></svg></button>
                <button class="tier-action-btn icon-btn" data-action="tier-edit" data-tier-id="${esc(tier.id)}" title="Edit tier settings"><svg class="ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></button>
            </div>
        `;

        boardEl.appendChild(row);

        // Attach SortableJS to tier content
        if (window.Sortable) {
            const contentEl = row.querySelector('.tier-content');
            const sortable = new window.Sortable(contentEl, {
                group: 'tier-items',
                draggable: '.item-card',
                animation: 180,
                ghostClass: 'sortable-ghost',
                onEnd: (evt) => {
                    lastDragEndAt = Date.now();
                    onDrop(evt);
                }
            });
            sortableInstances.push(sortable);
        }
    });

    if (window.Sortable && onTierDrop) {
        sortableInstances.push(new window.Sortable(boardEl, {
            draggable: '.tier-row',
            handle: '.tier-grip',
            animation: 180,
            ghostClass: 'sortable-ghost',
            onEnd: evt => onTierDrop(evt.item.dataset.tierId, evt.newDraggableIndex ?? evt.newIndex)
        }));
    }

    // Render Unranked Pool
    const unrankedEl = $('unranked-pool');
    if (!unrankedEl) return;
    const unrankedItems = state.items
        .filter(i => !i.tierId)
        .sort((a, b) => (a.order || 0) - (b.order || 0));

    const countEl = $('unranked-count');
    if (countEl) countEl.textContent = unrankedItems.length;

    unrankedEl.innerHTML = unrankedItems.map(item => renderItemCard(item, state)).join('') +
        `<div id="pool-empty-hint" class="pool-empty-hint" style="display: ${unrankedItems.length === 0 ? 'flex' : 'none'};">
            <svg class="ico" style="width:24px;height:24px;" viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
            <span>Drag &amp; drop, paste images (Ctrl+V / &#8984;V), or add from Asset Library</span>
        </div>`;

    if (window.Sortable) {
        unrankedSortable = new window.Sortable(unrankedEl, {
            group: 'tier-items',
            draggable: '.item-card',
            animation: 180,
            ghostClass: 'sortable-ghost',
            onEnd: (evt) => {
                lastDragEndAt = Date.now();
                onDrop(evt);
            }
        });
    }
}

export function applyBoardCardAspect(mode, state) {
    const validAspects = new Set(['1/1', '3/4', '2/3', '4/3', '16/9']);
    const overlayAspect = validAspects.has(state?.theme?.cardAspect) ? state.theme.cardAspect : '1/1';
    const resolved = mode === 'match' || !validAspects.has(mode) ? overlayAspect : mode;
    const [w, h] = resolved.split('/').map(Number);
    const ratio = (w > 0 && h > 0) ? (w / h) : 1;
    const heightPx = ratio < 0.85 ? 104 : ratio > 1.45 ? 74 : 84;
    document.documentElement.style.setProperty('--tl-card-aspect', `${w} / ${h}`);
    document.documentElement.style.setProperty('--tl-card-size', `${heightPx}px`);
    return resolved;
}

export function getFocusNavigationList(state, currentItem) {
    if (!state || !currentItem) return [];
    const sameGroup = (state.items || [])
        .filter(i => (i.tierId || null) === (currentItem.tierId || null))
        .sort((a, b) => (a.order || 0) - (b.order || 0));
    if (sameGroup.length > 1) return sameGroup;
    return [...(state.items || [])];
}

export function renderFocusSpotlight(state, { expandVoteSpotlight = false } = {}) {
    const spotlightEl = $('focus-spotlight');
    if (!spotlightEl) return;

    const votingEnabled = state?.settings?.chatVotingEnabled !== false;
    const activeVote = votingEnabled && state?.activeVote && (state.activeVote.status === 'ACTIVE' || state.activeVote.status === 'LOCKED')
        ? state.activeVote
        : null;

    const isVoteMode = Boolean(!state?.focusedItemId && activeVote && expandVoteSpotlight);
    const targetId = state?.focusedItemId || (isVoteMode ? activeVote.itemId : null);
    const item = targetId ? (state.items || []).find(i => i.id === targetId) : null;

    if (!item) {
        spotlightEl.classList.remove('active');
        spotlightEl.setAttribute('aria-hidden', 'true');
        delete spotlightEl.dataset.itemId;
        delete spotlightEl.dataset.mode;
        return;
    }

    spotlightEl.dataset.itemId = item.id;
    spotlightEl.dataset.mode = isVoteMode ? 'vote' : 'focus';

    const imgEl = $('focus-spotlight-img');
    if (imgEl) {
        imgEl.src = item.imageUrl || DEFAULT_ITEM_THUMB;
        imgEl.alt = item.name || 'Focused item';
        imgEl.onerror = () => { imgEl.src = DEFAULT_ITEM_THUMB; };
        const fit = state?.theme?.cardFit || 'cover';
        imgEl.classList.toggle('fit-contain', fit === 'contain');
        imgEl.classList.toggle('fit-natural', fit === 'natural');
    }

    const titleEl = $('focus-spotlight-title');
    if (titleEl) titleEl.textContent = item.name || 'Focused item';

    const noteEl = $('focus-spotlight-note');
    if (noteEl) {
        if (item.note && String(item.note).trim()) {
            noteEl.textContent = item.note;
            noteEl.style.display = 'block';
        } else {
            noteEl.textContent = '';
            noteEl.style.display = 'none';
        }
    }

    const tierEl = $('focus-spotlight-tier');
    if (tierEl) {
        const tier = item.tierId ? (state.tiers || []).find(t => t.id === item.tierId) : null;
        if (tier) {
            tierEl.textContent = `Tier ${tier.label}`;
            tierEl.style.background = tier.color || '';
            tierEl.style.color = tier.color ? getContrastColor(tier.color) : '';
            tierEl.style.borderColor = 'transparent';
        } else {
            tierEl.textContent = 'Unranked Pool';
            tierEl.style.background = '';
            tierEl.style.color = '';
            tierEl.style.borderColor = '';
        }
    }

    const voteBadgeEl = $('focus-spotlight-vote-badge');
    if (voteBadgeEl) {
        if (isVoteMode) {
            voteBadgeEl.textContent = activeVote.status === 'LOCKED' ? 'Vote Locked' : 'Voting Live';
            voteBadgeEl.style.display = 'inline-flex';
        } else {
            voteBadgeEl.style.display = 'none';
        }
    }

    // Navigation arrows (only in focus-only mode when multiple items exist)
    const navList = isVoteMode ? [] : getFocusNavigationList(state, item);
    const prevBtn = $('btn-focus-prev');
    const nextBtn = $('btn-focus-next');
    const showNav = !isVoteMode && navList.length > 1;
    if (prevBtn) {
        prevBtn.style.visibility = showNav ? 'visible' : 'hidden';
        prevBtn.disabled = !showNav;
    }
    if (nextBtn) {
        nextBtn.style.visibility = showNav ? 'visible' : 'hidden';
        nextBtn.disabled = !showNav;
    }

    // Toggle Vote Panel vs Quick Tier Placement
    const votePanelEl = $('focus-spotlight-vote-panel');
    const tiersWrapEl = $('focus-spotlight-tiers-wrap');
    if (votePanelEl) votePanelEl.style.display = isVoteMode ? 'flex' : 'none';
    if (tiersWrapEl) tiersWrapEl.style.display = isVoteMode ? 'none' : 'flex';

    if (!isVoteMode) {
        const tiersEl = $('focus-spotlight-tiers');
        if (tiersEl) {
            const buttons = (state.tiers || []).map(t => {
                const bg = t.color || '#3b82f6';
                const fg = getContrastColor(bg);
                const isCur = item.tierId === t.id;
                return `<button type="button" class="focus-tier-btn${isCur ? ' is-current' : ''}" data-place-tier="${esc(t.id)}" style="background:${esc(bg)};color:${fg};" title="Place in Tier ${esc(t.label)}">${esc(t.label)}</button>`;
            });
            if (item.tierId) {
                buttons.push('<button type="button" class="focus-tier-btn pool-btn" data-place-tier="" title="Return to Unranked Pool">Unranked</button>');
            }
            tiersEl.innerHTML = buttons.join('');
        }
    } else if (activeVote) {
        const cmdEl = $('focus-vote-cmd');
        if (cmdEl) cmdEl.textContent = `!tier ${state.tiers?.[0]?.label || 'S'}`;
        updateFocusVoteMeters(activeVote.consensus, state);
    }

    // Action buttons
    const btnVote = $('btn-focus-vote');
    const btnEdit = $('btn-focus-edit');
    const btnClose = $('btn-clear-focus');
    const btnLock = $('btn-focus-lock-vote');
    const btnCancel = $('btn-focus-cancel-vote');
    const btnMinimize = $('btn-focus-minimize');

    if (btnVote) btnVote.style.display = (!isVoteMode && votingEnabled) ? 'inline-flex' : 'none';
    if (btnEdit) btnEdit.style.display = !isVoteMode ? 'inline-flex' : 'none';
    if (btnClose) btnClose.style.display = !isVoteMode ? 'inline-flex' : 'none';
    if (btnLock) btnLock.style.display = isVoteMode ? 'inline-flex' : 'none';
    if (btnCancel) btnCancel.style.display = isVoteMode ? 'inline-flex' : 'none';
    if (btnMinimize) btnMinimize.style.display = isVoteMode ? 'inline-flex' : 'none';

    const obsHintEl = $('focus-spotlight-obs-hint');
    if (obsHintEl) {
        obsHintEl.style.display = state?.theme?.focusEnlarge === false ? 'flex' : 'none';
    }

    spotlightEl.classList.add('active');
    spotlightEl.setAttribute('aria-hidden', 'false');
}

export function renderItemCard(item, state) {
    const votingEnabled = state.settings?.chatVotingEnabled !== false;
    const isVoting = votingEnabled && state.activeVote && state.activeVote.itemId === item.id;
    const isFocused = state.focusedItemId === item.id;
    const imgSrc = item.imageUrl || DEFAULT_ITEM_THUMB;

    return `
        <div class="item-card${isVoting ? ' is-voting' : ''}${isFocused ? ' is-focused' : ''}" data-item-id="${esc(item.id)}" title="${esc(item.name)}${item.note ? ' - ' + esc(item.note) : ''} (Click to focus)">
            <img src="${esc(imgSrc)}" alt="${esc(item.name)}" onerror="this.src='${DEFAULT_ITEM_THUMB}'">
            <div class="item-card-caption">${esc(item.name)}</div>
            <div class="item-card-menu">
                ${votingEnabled ? `<button class="card-menu-btn" data-action="start-vote" data-item-id="${esc(item.id)}" title="Start Chat Vote">Vote</button>` : ''}
                <button class="card-menu-btn${isFocused ? ' active' : ''}" data-action="focus-item" data-item-id="${esc(item.id)}" title="${isFocused ? 'Clear focus' : 'Focus item'}" aria-label="${isFocused ? 'Unfocus' : 'Focus'}"><svg class="ico" style="width:10px;height:10px;" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/></svg></button>
                <button class="card-menu-btn" data-action="edit-item" data-item-id="${esc(item.id)}" title="Edit"><svg class="ico" style="width:10px;height:10px;" viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>
                <button class="card-menu-btn" data-action="delete-item" data-item-id="${esc(item.id)}" title="Delete"><svg class="ico" style="width:10px;height:10px;" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
            </div>
        </div>
    `;
}

export function renderHUD(state) {
    const hud = $('voting-hud');
    if (!hud) return;
    const vote = state.settings?.chatVotingEnabled === false ? null : state.activeVote;

    if (!vote || (vote.status !== 'ACTIVE' && vote.status !== 'LOCKED')) {
        if (lastVoteId && !lastVoteLocked && !consumeLastVoteCancelled()) {
            TierAudio.voteLock();
        }
        lastVoteId = null;
        lastVoteLocked = false;
        lastTickedSecond = null;
        hud.classList.remove('active');
        if (hudTimerInterval) {
            clearInterval(hudTimerInterval);
            hudTimerInterval = null;
        }
        return;
    }

    if (vote.id !== lastVoteId) {
        consumeLastVoteCancelled();
        lastVoteId = vote.id;
        lastVoteLocked = false;
        lastTickedSecond = null;
        TierAudio.voteStart();
    }

    if (vote.status === 'LOCKED' && !lastVoteLocked) {
        lastVoteLocked = true;
        TierAudio.voteLock();
    }

    hud.classList.add('active');
    const titleEl = $('hud-item-title');
    if (titleEl) titleEl.textContent = vote.itemName;
    const imgEl = $('hud-item-img');
    if (imgEl) imgEl.src = vote.itemImage || '';
    const cmdEl = $('hud-vote-cmd');
    if (cmdEl) {
        const exLabel = state.tiers?.[0]?.label || 'S';
        cmdEl.textContent = `!tier ${exLabel}`;
    }

    updateHudMeters(vote.consensus, state);

    // Setup countdown timer
    if (hudTimerInterval) clearInterval(hudTimerInterval);
    const updateCountdown = () => {
        const timerEl = $('hud-timer');
        const focusTimerEl = $('focus-vote-timer');
        const lockBtn = $('btn-lock-vote');
        const focusLockBtn = $('btn-focus-lock-vote');
        if (!timerEl && !focusTimerEl) return;

        if (vote.status === 'LOCKED') {
            if (timerEl) timerEl.textContent = 'Voting Closed';
            if (focusTimerEl) focusTimerEl.textContent = 'Voting Closed';
            if (lockBtn) lockBtn.classList.add('pulse');
            if (focusLockBtn) focusLockBtn.classList.add('pulse');
            return;
        }
        if (lockBtn) lockBtn.classList.remove('pulse');
        if (focusLockBtn) focusLockBtn.classList.remove('pulse');

        if (!vote.endsAt) {
            if (timerEl) timerEl.textContent = 'Open';
            if (focusTimerEl) focusTimerEl.textContent = 'Open';
            return;
        }
        const remaining = Math.max(0, Math.round((vote.endsAt - Date.now()) / 1000));
        const label = remaining > 0 ? formatCountdown(remaining) : 'Voting Closed';
        if (timerEl) timerEl.textContent = label;
        if (focusTimerEl) focusTimerEl.textContent = label;
        if (remaining <= 5 && remaining > 0 && remaining !== lastTickedSecond) {
            lastTickedSecond = remaining;
            TierAudio.countdownTick(remaining <= 3);
        }
        if (remaining <= 0) {
            clearInterval(hudTimerInterval);
            hudTimerInterval = null;
        }
    };
    updateCountdown();
    hudTimerInterval = setInterval(updateCountdown, 1000);
}

function renderVoteMetersInto(consensus, state, ids) {
    if (!consensus) return;
    const countEl = $(ids.count);
    if (countEl) countEl.textContent = consensus.totalVotes || 0;

    const subBadge = $(ids.subBadge);
    if (subBadge) {
        if (state && state.activeVote && state.activeVote.subMultiplier > 1) {
            subBadge.textContent = `Subs ${state.activeVote.subMultiplier}x`;
            subBadge.style.display = 'inline-block';
        } else if (consensus.subVotes > 0) {
            subBadge.textContent = `${consensus.subVotes} sub votes`;
            subBadge.style.display = 'inline-block';
        } else {
            subBadge.style.display = 'none';
        }
    }

    const agreePill = $(ids.agreePill);
    if (agreePill) {
        if (consensus.totalVotes > 0 && consensus.agreementPercent > 0) {
            agreePill.textContent = `${consensus.agreementPercent}% agree`;
            agreePill.style.display = 'inline-block';
        } else {
            agreePill.style.display = 'none';
        }
    }

    const meterBar = $(ids.meterBar);
    if (meterBar) {
        meterBar.innerHTML = '';
        (consensus.distribution || []).forEach(d => {
            if (d.percentage > 0) {
                const seg = document.createElement('div');
                seg.className = 'hud-meter-seg';
                seg.style.width = `${d.percentage}%`;
                seg.style.backgroundColor = d.color;
                seg.title = `${d.label}: ${d.count} votes (${d.percentage}%)`;
                meterBar.appendChild(seg);
            }
        });
    }

    const tickerEl = $(ids.voters);
    if (tickerEl) {
        if (consensus.recentVoters && consensus.recentVoters.length > 0) {
            tickerEl.innerHTML = '<span style="opacity:0.75;">Recent:</span>' + consensus.recentVoters.map(v => `
                <span class="voter-chip">
                    ${v.isSub ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" style="color:#a371f7;display:inline-block;vertical-align:-1px;"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>' : ''}
                    ${esc(v.user)}:
                    <span class="voter-tier" style="background-color:${esc(v.tierColor)};color:${getContrastColor(v.tierColor)};">${esc(v.tierLabel)}</span>
                </span>
            `).join('');
            tickerEl.style.display = 'flex';
        } else {
            tickerEl.style.display = 'none';
        }
    }

    const consensusLabel = $(ids.consensusLabel);
    const pill = $(ids.resultPill);
    if (consensus.consensusTier) {
        if (consensusLabel) consensusLabel.textContent = `${consensus.consensusTier.label} (${consensus.totalVotes} votes)`;
        if (pill) {
            pill.textContent = `Tier ${consensus.consensusTier.label}`;
            pill.style.backgroundColor = consensus.consensusTier.color;
            pill.style.color = getContrastColor(consensus.consensusTier.color);
            pill.style.display = 'inline-flex';
        }
    } else {
        if (consensusLabel) consensusLabel.textContent = 'Waiting for votes…';
        if (pill) pill.style.display = 'none';
    }
}

export function updateFocusVoteMeters(consensus, state) {
    renderVoteMetersInto(consensus, state, {
        count: 'focus-vote-count',
        subBadge: 'focus-vote-sub-badge',
        agreePill: 'focus-vote-agree-pill',
        meterBar: 'focus-vote-meter',
        voters: 'focus-vote-voters',
        consensusLabel: 'focus-vote-consensus',
        resultPill: 'focus-vote-result'
    });
}

export function updateHudMeters(consensus, state) {
    renderVoteMetersInto(consensus, state, {
        count: 'hud-vote-count',
        subBadge: 'hud-sub-badge',
        agreePill: 'hud-agreement-pill',
        meterBar: 'hud-meter-bar',
        voters: 'hud-voters-ticker',
        consensusLabel: 'hud-consensus-label',
        resultPill: 'hud-result-pill'
    });
    updateFocusVoteMeters(consensus, state);
}
