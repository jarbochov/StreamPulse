// StreamPulse — Shared Tournament Overlay Engine
// Powers both Versus Tournament (/tournament.html) and Poll Tournament (/poll-tournament.html) overlays.
(function(window) {
    'use strict';

    function esc(str) {
        return String(str || '').replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }

    // Sample 1: Esports / Fighting Game / Versus Tournament (Default for Versus Studio)
    const SAMPLE_VERSUS_TOURNAMENT = {
        id: 'sample-versus-tourney',
        title: 'Retro Community Championship',
        format: 'single',
        bracketSize: 8,
        roundCount: 3,
        progressionMode: 'manual',
        bestOf: 3,
        roundsBestOf: 3,
        targetScore: 2,
        status: 'IN_PROGRESS',
        activeMatchId: 'm_2_1',
        matches: [
            // Round 1
            { id: 'm_1_1', round: 1, roundName: 'Quarterfinals', entrant1: { name: 'Chrono Trigger', tag: 'Square', seed: 1, score: 2, rounds: 0 }, entrant2: { name: 'Secret of Mana', tag: 'Square', seed: 8, score: 0, rounds: 0 }, scores: [2, 0], status: 'COMPLETED', winner: 'Chrono Trigger', bestOf: 3, targetScore: 2 },
            { id: 'm_1_2', round: 1, roundName: 'Quarterfinals', entrant1: { name: 'EarthBound', tag: 'Ape', seed: 4, score: 2, rounds: 0 }, entrant2: { name: 'Super Mario RPG', tag: 'Square', seed: 5, score: 1, rounds: 0 }, scores: [2, 1], status: 'COMPLETED', winner: 'EarthBound', bestOf: 3, targetScore: 2 },
            { id: 'm_1_3', round: 1, roundName: 'Quarterfinals', entrant1: { name: 'Final Fantasy VI', tag: 'Square', seed: 2, score: 2, rounds: 0 }, entrant2: { name: 'Breath of Fire II', tag: 'Capcom', seed: 7, score: 0, rounds: 0 }, scores: [2, 0], status: 'COMPLETED', winner: 'Final Fantasy VI', bestOf: 3, targetScore: 2 },
            { id: 'm_1_4', round: 1, roundName: 'Quarterfinals', entrant1: { name: 'Lufia II', tag: 'Neverland', seed: 3, score: 2, rounds: 0 }, entrant2: { name: 'Dragon Quest V', tag: 'Chunsoft', seed: 6, score: 1, rounds: 0 }, scores: [2, 1], status: 'COMPLETED', winner: 'Lufia II', bestOf: 3, targetScore: 2 },
            // Round 2 (Semifinals)
            { id: 'm_2_1', round: 2, roundName: 'Semifinals', entrant1: { name: 'Chrono Trigger', tag: 'Square', seed: 1, score: 1, rounds: 1 }, entrant2: { name: 'EarthBound', tag: 'Ape', seed: 4, score: 1, rounds: 0 }, scores: [1, 1], status: 'ACTIVE', matchDetails: 'Game 3 · Decider', bestOf: 3, targetScore: 2, roundsBestOf: 3 },
            { id: 'm_2_2', round: 2, roundName: 'Semifinals', entrant1: { name: 'Final Fantasy VI', tag: 'Square', seed: 2, score: 0, rounds: 0 }, entrant2: { name: 'Lufia II', tag: 'Neverland', seed: 3, score: 0, rounds: 0 }, scores: [0, 0], status: 'PENDING', bestOf: 3, targetScore: 2 },
            // Finals
            { id: 'm_3_1', round: 3, roundName: 'Grand Finals', entrant1: { name: 'TBD', seed: 0, score: 0, rounds: 0 }, entrant2: { name: 'TBD', seed: 0, score: 0, rounds: 0 }, scores: [0, 0], status: 'PENDING', bestOf: 3, targetScore: 2 }
        ]
    };

    // Sample 2: Audience Chat Poll Tournament (Default for Poll Manager)
    const SAMPLE_POLL_TOURNAMENT = {
        id: 'sample-poll-tourney',
        title: 'Audience Choice Showdown',
        format: 'single',
        bracketSize: 8,
        roundCount: 3,
        progressionMode: 'vote',
        bestOf: 0,
        roundsBestOf: 0,
        targetScore: 0,
        status: 'IN_PROGRESS',
        activeMatchId: 'm_2_1',
        matches: [
            // Round 1
            { id: 'm_1_1', round: 1, roundName: 'Quarterfinals', entrant1: { name: 'Chrono Trigger', tag: 'SNES', seed: 1, votes: 142, percent: 68 }, entrant2: { name: 'Secret of Mana', tag: 'SNES', seed: 8, votes: 67, percent: 32 }, status: 'COMPLETED', winner: 'Chrono Trigger' },
            { id: 'm_1_2', round: 1, roundName: 'Quarterfinals', entrant1: { name: 'EarthBound', tag: 'SNES', seed: 4, votes: 118, percent: 56 }, entrant2: { name: 'Super Mario RPG', tag: 'SNES', seed: 5, votes: 92, percent: 44 }, status: 'COMPLETED', winner: 'EarthBound' },
            { id: 'm_1_3', round: 1, roundName: 'Quarterfinals', entrant1: { name: 'Final Fantasy VI', tag: 'SNES', seed: 2, votes: 155, percent: 74 }, entrant2: { name: 'Breath of Fire II', tag: 'SNES', seed: 7, votes: 54, percent: 26 }, status: 'COMPLETED', winner: 'Final Fantasy VI' },
            { id: 'm_1_4', round: 1, roundName: 'Quarterfinals', entrant1: { name: 'Lufia II', tag: 'SNES', seed: 3, votes: 109, percent: 53 }, entrant2: { name: 'Dragon Quest V', tag: 'SFC', seed: 6, votes: 96, percent: 47 }, status: 'COMPLETED', winner: 'Lufia II' },
            // Round 2 (Semifinals)
            { id: 'm_2_1', round: 2, roundName: 'Semifinals', entrant1: { name: 'Chrono Trigger', tag: 'SNES', seed: 1, votes: 94, percent: 58 }, entrant2: { name: 'EarthBound', tag: 'SNES', seed: 4, votes: 68, percent: 42 }, status: 'ACTIVE', matchDetails: 'Chat Voting Live' },
            { id: 'm_2_2', round: 2, roundName: 'Semifinals', entrant1: { name: 'Final Fantasy VI', tag: 'SNES', seed: 2, votes: 0, percent: 0 }, entrant2: { name: 'Lufia II', tag: 'SNES', seed: 3, votes: 0, percent: 0 }, status: 'PENDING' },
            // Finals
            { id: 'm_3_1', round: 3, roundName: 'Grand Finals', entrant1: { name: 'TBD', seed: 0, votes: 0, percent: 0 }, entrant2: { name: 'TBD', seed: 0, votes: 0, percent: 0 }, status: 'PENDING' }
        ]
    };

    // Sample 3: Round Robin League
    const SAMPLE_RR_TOURNAMENT = {
        id: 'sample-rr-tourney',
        title: 'Apex Arena League',
        format: 'roundRobin',
        bracketSize: 4,
        roundCount: 3,
        progressionMode: 'manual',
        bestOf: 3,
        targetScore: 2,
        status: 'IN_PROGRESS',
        activeMatchId: 'rr_2_1',
        standings: [
            { name: 'KAIRO', tag: 'BLAZE', seed: 1, played: 2, won: 2, lost: 0, draws: 0, scoreFor: 4, scoreAgainst: 1, diff: 3, points: 6 },
            { name: 'NOVA', tag: 'FROST', seed: 2, played: 2, won: 1, lost: 1, draws: 0, scoreFor: 3, scoreAgainst: 2, diff: 1, points: 3 },
            { name: 'VEX', tag: 'VOLT', seed: 3, played: 2, won: 1, lost: 1, draws: 0, scoreFor: 2, scoreAgainst: 3, diff: -1, points: 3 },
            { name: 'SORA', tag: 'GALE', seed: 4, played: 2, won: 0, lost: 2, draws: 0, scoreFor: 1, scoreAgainst: 4, diff: -3, points: 0 }
        ],
        matches: [
            { id: 'rr_1_1', round: 1, roundName: 'Round 1', entrant1: { name: 'KAIRO', tag: 'BLAZE', seed: 1, score: 2 }, entrant2: { name: 'NOVA', tag: 'FROST', seed: 2, score: 1 }, scores: [2, 1], status: 'COMPLETED', winner: 'KAIRO' },
            { id: 'rr_1_2', round: 1, roundName: 'Round 1', entrant1: { name: 'VEX', tag: 'VOLT', seed: 3, score: 2 }, entrant2: { name: 'SORA', tag: 'GALE', seed: 4, score: 0 }, scores: [2, 0], status: 'COMPLETED', winner: 'VEX' },
            { id: 'rr_2_1', round: 2, roundName: 'Round 2', entrant1: { name: 'KAIRO', tag: 'BLAZE', seed: 1, score: 1 }, entrant2: { name: 'VEX', tag: 'VOLT', seed: 3, score: 0 }, scores: [1, 0], status: 'ACTIVE' },
            { id: 'rr_2_2', round: 2, roundName: 'Round 2', entrant1: { name: 'NOVA', tag: 'FROST', seed: 2, score: 2 }, entrant2: { name: 'SORA', tag: 'GALE', seed: 4, score: 1 }, scores: [2, 1], status: 'COMPLETED', winner: 'NOVA' }
        ]
    };

    const EXTRA_TOURNEY_THEMES = ['broadcast-ticker', 'retro-arcade', 'minimal-hud'];

    function injectBroadcastThemeStyles() {
        if (typeof document === 'undefined' || !document.head) return;
        if (document.getElementById('sp-tourney-broadcast-themes')) return;
        const style = document.createElement('style');
        style.id = 'sp-tourney-broadcast-themes';
        style.textContent = `
            /* Broadcast Ticker (ESPN / F1 flat sports ticker bar) */
            .theme-broadcast-ticker {
                --tourney-bg: #0f172a;
                --tourney-card-bg: #0f172a;
                --tourney-border: #334155;
                --tourney-text: #f8fafc;
                --tourney-muted: #94a3b8;
                --tourney-accent: #38bdf8;
                --tourney-winner: #22c55e;
                --tourney-radius: 3px;
                --tourney-backdrop: none;
                --tourney-text-transform: uppercase;
                --tourney-heading-transform: uppercase;
            }
            .theme-broadcast-ticker .tournament-header,
            .theme-broadcast-ticker .match-card,
            .theme-broadcast-ticker .match-hud-card,
            .theme-broadcast-ticker .rr-standings-card,
            .theme-broadcast-ticker .rr-matches-card,
            .theme-broadcast-ticker .champion-card {
                background: var(--tourney-card-bg, #0f172a);
                border-color: var(--tourney-border, #334155);
                border-radius: var(--tourney-radius, 3px);
                backdrop-filter: none;
                -webkit-backdrop-filter: none;
                box-shadow: 0 4px 12px rgba(2, 6, 23, 0.55);
            }
            .theme-broadcast-ticker .hud-header,
            .theme-broadcast-ticker .rr-table th,
            .theme-broadcast-ticker .rr-match-item {
                background: #1e293b;
                border-color: var(--tourney-border, #334155);
            }
            .theme-broadcast-ticker .entrant-row {
                background: #0f172a;
                border-left: 4px solid var(--tourney-p1-color, #ef4444);
            }
            .theme-broadcast-ticker .entrant-row:nth-child(2) {
                border-left-color: var(--tourney-p2-color, #3b82f6);
            }
            .theme-broadcast-ticker .hud-entrant.e1 {
                border-left: 6px solid var(--tourney-p1-color, #ef4444) !important;
            }
            .theme-broadcast-ticker .hud-entrant.e2 {
                border-right: 6px solid var(--tourney-p2-color, #3b82f6) !important;
            }
            .theme-broadcast-ticker .entrant-name,
            .theme-broadcast-ticker .hud-entrant-name,
            .theme-broadcast-ticker .tournament-title,
            .theme-broadcast-ticker .round-header {
                text-transform: uppercase;
                letter-spacing: 0.04em;
            }
            .theme-broadcast-ticker .score-badge,
            .theme-broadcast-ticker .hud-score-display,
            .theme-broadcast-ticker .rr-score-pill {
                font-variant-numeric: tabular-nums;
                background: #1e293b;
                border: 1px solid #475569;
                border-radius: 3px;
                color: #f8fafc;
            }

            /* Retro Arcade (Classic coin-op pixel-sharp aesthetic) */
            .theme-retro-arcade {
                --tourney-bg: #090b1a;
                --tourney-card-bg: #090b1a;
                --tourney-border: #ffd60a;
                --tourney-text: #f8fafc;
                --tourney-muted: #22d3ee;
                --tourney-accent: #ffd60a;
                --tourney-winner: #00f5d4;
                --tourney-radius: 2px;
                --tourney-backdrop: none;
                --tourney-text-transform: uppercase;
                --tourney-heading-transform: uppercase;
            }
            .theme-retro-arcade .tournament-header,
            .theme-retro-arcade .match-card,
            .theme-retro-arcade .match-hud-card,
            .theme-retro-arcade .rr-standings-card,
            .theme-retro-arcade .rr-matches-card,
            .theme-retro-arcade .champion-card {
                background: var(--tourney-card-bg, #090b1a);
                border: 2px solid var(--tourney-border, #ffd60a);
                border-radius: var(--tourney-radius, 2px);
                box-shadow: 4px 4px 0 rgba(0, 0, 0, 0.85);
                backdrop-filter: none;
                -webkit-backdrop-filter: none;
            }
            .theme-retro-arcade .hud-header,
            .theme-retro-arcade .rr-table th,
            .theme-retro-arcade .rr-match-item {
                background: #10142b;
                border-color: var(--tourney-border, #ffd60a);
            }
            .theme-retro-arcade .score-badge,
            .theme-retro-arcade .hud-score-display,
            .theme-retro-arcade .rr-score-pill {
                font-variant-numeric: tabular-nums;
                background: #141833;
                border: 2px solid #22d3ee;
                border-radius: 2px;
                color: #ffd60a;
            }
            .theme-retro-arcade .bracket-line {
                filter: none !important;
            }

            /* Minimal HUD (Ultra-clean transparent gameplay HUD) */
            .theme-minimal-hud {
                --tourney-bg: transparent;
                --tourney-card-bg: transparent;
                --tourney-border: transparent;
                --tourney-text: #ffffff;
                --tourney-muted: #e2e8f0;
                --tourney-accent: #38bdf8;
                --tourney-winner: #4ade80;
                --tourney-backdrop: none;
                --tourney-text-shadow: 0 2px 6px rgba(0, 0, 0, 0.92), 0 0 2px rgba(0, 0, 0, 0.95);
            }
            .theme-minimal-hud .tournament-header,
            .theme-minimal-hud .match-card,
            .theme-minimal-hud .match-hud-card,
            .theme-minimal-hud .rr-standings-card,
            .theme-minimal-hud .rr-matches-card,
            .theme-minimal-hud .rr-match-item,
            .theme-minimal-hud .entrant-row,
            .theme-minimal-hud .hud-header,
            .theme-minimal-hud .rr-table th,
            .theme-minimal-hud .champion-card {
                background: transparent !important;
                border-color: transparent !important;
                box-shadow: none !important;
                backdrop-filter: none !important;
                -webkit-backdrop-filter: none !important;
            }
            .theme-minimal-hud .tournament-title,
            .theme-minimal-hud .tournament-meta,
            .theme-minimal-hud .round-header,
            .theme-minimal-hud .entrant-name,
            .theme-minimal-hud .entrant-tag,
            .theme-minimal-hud .hud-header,
            .theme-minimal-hud .hud-entrant-name,
            .theme-minimal-hud .hud-entrant-tag,
            .theme-minimal-hud .rr-table th,
            .theme-minimal-hud .rr-table td,
            .theme-minimal-hud .champion-title,
            .theme-minimal-hud .champion-name {
                text-shadow: var(--tourney-text-shadow, 0 2px 6px rgba(0, 0, 0, 0.92), 0 0 2px rgba(0, 0, 0, 0.95));
            }
            .theme-minimal-hud .score-badge,
            .theme-minimal-hud .hud-score-display,
            .theme-minimal-hud .rr-score-pill {
                background: rgba(15, 23, 42, 0.82);
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: 999px;
                padding: 0.12rem 0.55rem;
                color: #ffffff;
                font-variant-numeric: tabular-nums;
                box-shadow: 0 2px 6px rgba(0, 0, 0, 0.75);
                text-shadow: none;
            }
            .theme-minimal-hud .hud-entrant.e1 .hud-score-display {
                background: var(--tourney-p1-color, #ef4444);
                border-color: rgba(255, 255, 255, 0.3);
            }
            .theme-minimal-hud .hud-entrant.e2 .hud-score-display {
                background: var(--tourney-p2-color, #3b82f6);
                border-color: rgba(255, 255, 255, 0.3);
            }
        `;
        document.head.appendChild(style);
    }

    function initTournamentOverlay(config = {}) {
        injectBroadcastThemeStyles();
        let params = (typeof overlayParams === 'function') ? overlayParams() : new URLSearchParams(window.location.search);
        const stage = document.getElementById('stage');
        const container = document.getElementById('tournament-container');
        const confettiCanvas = document.getElementById('confetti-canvas');
        let currentTournament = null;
        let lastCelebratedChampion = null;
        let lastRenderSignature = null;
        let connectorFrame = null;
        let connectorTimer = null;
        let liveSocket = null;
        let reconnectTimer = null;
        let suspended = false;
        let stateVersion = 0;
        let initialRequest = null;
        let confettiFrame = null;

        // Overlay Identity & Mode
        const paramSource = (params.get('source') || '').toLowerCase();
        const isPollMode = paramSource === 'poll' || paramSource === 'polls' || (config.overlayType === 'poll' && paramSource !== 'versus' && paramSource !== 'tournament');
        const tourneyEndpoint = isPollMode ? '/api/polls/tournament' : (config.defaultEndpoint || '/api/tournament');
        const tourneyWsEvent = isPollMode ? 'poll-tournament-update' : (config.defaultWsEvent || 'tournament-update');
        const tourneySourceKey = isPollMode ? 'tournament-poll' : (config.overlaySourceKey || 'tournament');

        let forceSample = params.get('sample') === '1';
        let isPreview = params.get('preview') === '1' || params.get('sample') === '1';
        let layoutMode = (params.get('layout') || params.get('mode') || 'tree').toLowerCase(); // 'tree' | 'active' | 'hud' | 'compact' | 'focus' | 'dynamic'
        let liveControl = false;
        let dynamicView = { display: 'tree', section: 'all', followActive: false, targetMatchId: null };
        let dynamicTournamentId = null;
        let isFocusMode = false;
        let isGlideEnabled = true;
        let bracketView = 'all';
        let manualTargetRound = null;
        let manualTargetMatchId = null;
        let showScoresParam = true;
        let showTitle = true;
        let showLogo = true;
        let paramLogo = '';
        let paramLogoSize = '';
        let showMeta = true;
        let showFormat = true;
        let showMode = true;
        let showEntrants = true;
        let showStatus = true;
        let showRounds = true;
        let showSeeds = true;
        let showTags = true;
        let hideFocusIndicator = false;
        let hideFocusBorder = false;
        let showBadges = true;
        let showHighlight = true;
        let showCenter = true;
        let customGap = '';
        let showRoundPips = !isPollMode;
        let pipStyle = 'circle';
        let roundPipStyle = 'diamond';
        let showChampion = true;
        let showStandings = true;
        let showMatches = true;
        let showLines = true;
        let enableConfetti = false;
        let scaleVal = 1;
        let customAccent = '';
        let customWinner = '';
        let customBadgeColor = '';
        let customP1Color = '';
        let customP2Color = '';
        let customRadius = '';
        let cardWidthParam = '';
        let isWide = false;

        function applyTourneyPreviewParams(nextParams) {
            if (nextParams && typeof nextParams.get === 'function') {
                params = nextParams;
            } else {
                const raw = String(nextParams || '');
                params = (typeof overlayParams === 'function') ? overlayParams(raw) : new URLSearchParams(raw);
            }
            forceSample = params.get('sample') === '1';
            isPreview = params.get('preview') === '1' || params.get('sample') === '1';
            layoutMode = (params.get('layout') || params.get('mode') || 'tree').toLowerCase();
            liveControl = isPollMode && params.get('control') === 'live';
            if (liveControl && currentTournament?.viewSettings?.dynamic) dynamicView = { ...dynamicView, ...currentTournament.viewSettings.dynamic };
            if (!liveControl) {
                manualTargetMatchId = null;
                manualTargetRound = null;
            }
            const cameraExplicitlyOff = params.get('focus') === '0' || params.get('camera') === '0' || params.get('dynamic') === '0';
            const cameraExplicitlyOn = params.get('focus') === '1' || params.get('camera') === '1' || params.get('dynamic') === '1';
            isFocusMode = !cameraExplicitlyOff && (layoutMode === 'focus' || layoutMode === 'dynamic' || layoutMode === 'zoom' || cameraExplicitlyOn);
            isGlideEnabled = params.get('glide') !== '0' && params.get('smooth') !== '0' && params.get('transition') !== '0';
            const requestedBracket = (params.get('bracket') || 'all').toLowerCase();
            bracketView = ['winners', 'losers', 'finals'].includes(requestedBracket) ? requestedBracket : 'all';

            showScoresParam = params.get('showscores') !== '0' && params.get('scores') !== '0';
            showTitle = params.get('showtitle') !== '0' && params.get('title') !== '0' && params.get('header') !== '0';
            showLogo = params.get('showlogo') !== '0' && params.get('logo') !== '0';
            paramLogo = (params.get('logo') && params.get('logo') !== '0' && params.get('logo') !== '1') ? params.get('logo').trim() : '';
            paramLogoSize = (params.get('logosize') || '').trim();
            showMeta = params.get('showmeta') !== '0' && params.get('meta') !== '0';
            showFormat = params.get('showformat') !== '0' && params.get('format') !== '0';
            showMode = params.get('showmode') !== '0' && params.get('mode') !== '0';
            showEntrants = params.get('showentrants') !== '0' && params.get('entrants') !== '0' && params.get('participants') !== '0';
            showStatus = params.get('showstatus') !== '0' && params.get('status') !== '0';
            showRounds = params.get('showrounds') !== '0' && params.get('roundheaders') !== '0' && params.get('roundheaders') !== 'none';
            showSeeds = params.get('showseeds') !== '0' && params.get('seeds') !== '0';
            showTags = params.get('showtags') !== '0' && params.get('tags') !== '0';
            const focusBadgeParam = (params.get('focusbadge') || '').trim().toLowerCase();
            const badgeParam = (params.get('badge') || '').trim().toLowerCase();
            const highlightParam = (params.get('highlight') || '').trim().toLowerCase();
            const focusBorderParam = (params.get('focusborder') || params.get('focuscolor') || '').trim().toLowerCase();

            hideFocusIndicator = focusBadgeParam === '0' || focusBadgeParam === 'false' || badgeParam === '0' || badgeParam === 'false';
            hideFocusBorder = hideFocusIndicator || highlightParam === '0' || highlightParam === 'false' || focusBorderParam === '0' || focusBorderParam === 'false';

            showBadges = !hideFocusIndicator && params.get('showbadges') !== '0' && params.get('badges') !== '0';
            showHighlight = !hideFocusBorder && params.get('showlive') !== '0' && params.get('highlightlive') !== '0';

            document.body.classList.remove('hide-focus-badge', 'hide-focus-border', 'no-center-badge', 'has-center-gap');
            document.documentElement.style.removeProperty('--tourney-center-gap');
            if (hideFocusIndicator) {
                document.body.classList.add('hide-focus-badge');
            }
            if (hideFocusBorder) {
                document.body.classList.add('hide-focus-border');
            }
            showCenter = params.get('center') !== '0' && params.get('showcenter') !== '0' && params.get('vs') !== '0';
            customGap = (params.get('gap') || params.get('centerspace') || '').trim().toLowerCase();
            showRoundPips = !isPollMode && params.get('roundpips') !== '0' && params.get('rounds') !== '0' && params.get('showroundpips') !== '0';
            pipStyle = (params.get('pipstyle') || params.get('pips_style') || 'circle').toLowerCase();
            roundPipStyle = (params.get('roundpipstyle') || params.get('round_pipstyle') || 'diamond').toLowerCase();
            showChampion = params.get('champion') !== '0' && params.get('showchampion') !== '0';
            showStandings = params.get('showstandings') !== '0' && params.get('standings') !== '0';
            showMatches = params.get('showmatches') !== '0' && params.get('matches') !== '0';
            showLines = params.get('lines') !== 'none' && params.get('showlines') !== '0';
            enableConfetti = params.get('confetti') === '1' || params.get('confetti') === 'true';
            window.enableConfetti = enableConfetti;
            scaleVal = parseFloat(params.get('scale') || params.get('fontscale') || '1');
            customAccent = params.get('accent');
            customWinner = params.get('winner');
            customBadgeColor = params.get('badgecolor') || params.get('centerbadge') || params.get('badge_color');
            customP1Color = params.get('p1color') || params.get('e1color') || params.get('entrant1color') || params.get('player1color') || '';
            customP2Color = params.get('p2color') || params.get('e2color') || params.get('entrant2color') || params.get('player2color') || '';
            customRadius = (params.get('radius') || params.get('borderradius') || params.get('border-radius') || params.get('roundness') || '').trim();
            cardWidthParam = (params.get('cardwidth') || params.get('roundwidth') || params.get('matchwidth') || '').trim();
            isWide = params.get('wide') === '1' || params.get('wide') === 'true';

            if (!showCenter) {
                document.body.classList.add('no-center-badge');
            }
            if (customGap && customGap !== '0' && customGap !== 'none' && customGap !== 'auto') {
                const gapCss = (customGap === 'intact' || customGap === 'keep') ? '160px' : (/^\d+$/.test(customGap) ? `${customGap}px` : customGap);
                document.documentElement.style.setProperty('--tourney-center-gap', gapCss);
                document.body.classList.add('has-center-gap');
            }

            if (cardWidthParam) {
                const cardWidthCss = /^\d+$/.test(cardWidthParam) ? `${cardWidthParam}px` : cardWidthParam;
                document.documentElement.style.setProperty('--round-min-width', cardWidthCss);
                document.documentElement.style.setProperty('--round-max-width', cardWidthCss);
            } else if (isWide) {
                document.documentElement.style.setProperty('--round-min-width', '280px');
                document.documentElement.style.setProperty('--round-max-width', 'clamp(440px, 36vw, 680px)');
            }

            if (scaleVal && Number.isFinite(scaleVal) && scaleVal > 0) {
                document.documentElement.style.setProperty('--tourney-scale', scaleVal);
            }
            if (!showRounds) document.body.classList.add('roundheaders-hidden');
            if (customAccent) document.documentElement.style.setProperty('--tourney-accent', customAccent);
            if (customWinner) document.documentElement.style.setProperty('--tourney-winner', customWinner);
            if (customBadgeColor) {
                document.documentElement.style.setProperty('--tourney-badge-bg', customBadgeColor);
                document.documentElement.style.setProperty('--tourney-badge-color', '#0d1117');
            }
            if (customP1Color) document.documentElement.style.setProperty('--tourney-p1-color', customP1Color);
            if (customP2Color) document.documentElement.style.setProperty('--tourney-p2-color', customP2Color);
            if (customRadius) {
                const rCss = /^\d+$/.test(customRadius) ? `${customRadius}px` : customRadius;
                document.documentElement.style.setProperty('--tourney-radius', rCss);
                if (document.body && document.body.style) document.body.style.setProperty('--tourney-radius', rCss);
            }

            // Shared theme & typography handling via /js/overlay-theme.js
            if (typeof window.applyTourneyTheme === 'function') {
                window.applyTourneyTheme({ params });
            } else {
                Array.from(document.body.classList).forEach(cls => {
                    if (cls.startsWith('theme-') || cls.startsWith('roundheaders-')) document.body.classList.remove(cls);
                });
                document.documentElement.style.removeProperty('--tourney-bg');
                if (!showRounds) document.body.classList.add('roundheaders-hidden');
                let overlayVal = (params.get('overlay') || params.get('theme') || '').trim();
                const bgVal = (params.get('bg') || '').trim();
                const hashVal = (window.location.hash || '').replace(/^#/, '').trim();
                if (!overlayVal && hashVal && !hashVal.includes('=')) overlayVal = hashVal;
                if (overlayVal) document.body.classList.add('theme-' + overlayVal);
                const col = bgVal || overlayVal;
                if (col && (/^[0-9a-fA-F]{3,8}$/.test(col) || /^#[0-9a-fA-F]{3,8}$/.test(col))) {
                    document.documentElement.style.setProperty('--tourney-bg', col.startsWith('#') ? col : '#' + col);
                }
            }

            // Ensure broadcast themes resolve cleanly even if overlay-theme.js lacks built-in entries
            const rawBroadcastTheme = (params.get('overlay') || params.get('theme') || ((window.location.hash || '').replace(/^#/, '').trim())).trim().toLowerCase();
            if (EXTRA_TOURNEY_THEMES.includes(rawBroadcastTheme) && !document.body.classList.contains('theme-' + rawBroadcastTheme)) {
                document.body.classList.remove('theme-custom');
                document.body.classList.add('theme-' + rawBroadcastTheme);
                const clearProp = (prop) => {
                    document.documentElement.style.removeProperty(prop);
                    if (document.body && document.body.style) document.body.style.removeProperty(prop);
                };
                if (!params.get('bg')) clearProp('--tourney-bg');
                if (!params.get('cardbg') && !params.get('card_bg') && !params.get('bg')) clearProp('--tourney-card-bg');
                if (!params.get('border') && !params.get('bordercolor')) clearProp('--tourney-border');
                if (!params.get('text') && !params.get('textcolor')) clearProp('--tourney-text');
                if (!params.get('muted') && !params.get('mutedcolor')) clearProp('--tourney-muted');
                if (!params.get('accent')) clearProp('--tourney-accent');
                if (!params.get('winner') && !params.get('winnercolor')) clearProp('--tourney-winner');
                if (!params.get('radius') && !params.get('borderradius') && !params.get('border-radius') && !params.get('roundness')) clearProp('--tourney-radius');
                clearProp('--tourney-backdrop');
                if (!params.get('outline') && !params.get('shadow')) clearProp('--tourney-text-shadow');
            }
        }

        applyTourneyPreviewParams(params);

        function getFallbackSample() {
            if (!isPollMode && (layoutMode === 'roundrobin' || layoutMode === 'rr' || params.get('format') === 'roundRobin')) {
                return SAMPLE_RR_TOURNAMENT;
            }
            const sample = isPollMode ? SAMPLE_POLL_TOURNAMENT : SAMPLE_VERSUS_TOURNAMENT;
            if (bracketView === 'all') return sample;
            const first = sample.matches.filter(m => m.round === 1);
            const blank = () => ({ name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 });
            const sampleMatch = (id, round, roundName, entrant1, entrant2, nextMatchId) => ({
                id, round, roundName, bracket: 'losers', entrant1, entrant2, nextMatchId, status: 'PENDING'
            });
            return {
                ...sample,
                format: 'double',
                matches: [
                    ...sample.matches.map(m => ({ ...m, bracket: 'winners',
                        roundName: m.id === 'm_3_1' ? 'Winners Finals' : m.roundName })),
                    sampleMatch('lb_1_1', 1, 'Losers Round 1', first[0].entrant2, first[1].entrant2, 'lb_2_1'),
                    sampleMatch('lb_1_2', 1, 'Losers Round 1', first[2].entrant2, first[3].entrant2, 'lb_2_2'),
                    sampleMatch('lb_2_1', 2, 'Losers Round 2', blank(), blank(), 'lb_3_1'),
                    sampleMatch('lb_2_2', 2, 'Losers Round 2', blank(), blank(), 'lb_3_1'),
                    sampleMatch('lb_3_1', 3, 'Losers Semifinals', blank(), blank(), 'lb_4_1'),
                    sampleMatch('lb_4_1', 4, 'Losers Finals', blank(), blank(), 'gf_1'),
                    { id: 'gf_1', round: 5, roundName: 'Grand Finals', bracket: 'grand_finals',
                        entrant1: blank(), entrant2: blank(), status: 'PENDING' }
                ]
            };
        }

        function renderTournament(tournament) {
            if (suspended) return;
            if (!tournament || !Array.isArray(tournament.matches)) {
                if (isPreview) {
                    tournament = getFallbackSample();
                } else {
                    currentTournament = null;
                    dynamicTournamentId = null;
                    dynamicView = { display: 'tree', section: 'all', followActive: false, targetMatchId: null };
                    if (lastRenderSignature === 'empty') return;
                    lastRenderSignature = 'empty';
                    const emptyTitle = isPollMode ? 'No active audience bracket' : 'No active tournament bracket';
                    const emptyHint = isPollMode ? 'Open Poll Manager to launch a tournament' : 'Open Versus Studio to launch a tournament';
                    container.innerHTML = `
                        <div class="empty-placeholder">
                            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" style="margin-bottom: 0.6rem; opacity: 0.6;"><circle cx="12" cy="8" r="7"/><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88"/></svg>
                            <p>${esc(emptyTitle)}</p>
                            <span style="font-size: 0.8rem; opacity: 0.7;">${esc(emptyHint)}</span>
                        </div>
                    `;
                    return;
                }
            }

            currentTournament = tournament;
            if (liveControl) {
                if (dynamicTournamentId !== tournament.id) {
                    dynamicTournamentId = tournament.id;
                    dynamicView = { display: 'tree', section: 'all', followActive: false, targetMatchId: null, ...tournament.viewSettings?.dynamic };
                }
                const matches = tournament.matches || [];
                const selected = dynamicView.followActive
                    ? (matches.find(match => match.id === tournament.activeMatchId) ||
                        matches.find(match => match.status === 'ACTIVE') ||
                        matches.find(match => !match.isBye && match.status === 'PENDING' &&
                            match.entrant1?.name && match.entrant1.name !== 'TBD' &&
                            match.entrant2?.name && match.entrant2.name !== 'TBD'))
                    : matches.find(match => match.id === dynamicView.targetMatchId);
                bracketView = selected && (dynamicView.followActive || (dynamicView.display === 'focus' && dynamicView.targetMatchId))
                    ? (selected.bracket === 'grand_finals' ? 'finals' : selected.bracket || 'winners')
                    : dynamicView.section;
                manualTargetRound = null;
                manualTargetMatchId = dynamicView.followActive ? null : dynamicView.targetMatchId;
                layoutMode = dynamicView.display === 'match' ? 'active' : 'tree';
                isFocusMode = dynamicView.display === 'focus';
            }
            const signature = JSON.stringify(liveControl ? [tournament, dynamicView] : tournament);
            if (signature === lastRenderSignature) return;
            lastRenderSignature = signature;

            // Trigger Champion celebration once
            if (tournament.status === 'COMPLETED' && tournament.champion && lastCelebratedChampion !== tournament.champion) {
                lastCelebratedChampion = tournament.champion;
                const confettiOverride = params.get('confetti');
                const shouldConfetti = confettiOverride != null
                    ? (confettiOverride === '1' || confettiOverride === 'true')
                    : (tournament.celebration ? tournament.celebration.confetti !== false : enableConfetti);
                if (shouldConfetti) burstConfetti();
            }

            // Check layout mode: HUD / Active match vs Bracket Tree
            if (layoutMode === 'active' || layoutMode === 'hud' || layoutMode === 'match') {
                renderActiveMatchHud(tournament);
            } else if (tournament.format === 'roundRobin' || layoutMode === 'roundrobin' || layoutMode === 'rr') {
                renderRoundRobinView(tournament);
            } else {
                renderBracketTree(tournament);
            }
            adjustScaleAndFit();
        }

        function findFocusTargetMatch(tourney) {
            const matches = tourney?.matches || [];
            if (!matches.length) return null;

            // Target match override if set via view API
            if (manualTargetMatchId) {
                const manualMatch = matches.find(m => m.id === manualTargetMatchId);
                if (manualMatch) return manualMatch;
            }

            // Target round override if set via view API
            if (manualTargetRound !== null && manualTargetRound !== undefined) {
                const pool = (bracketView && bracketView !== 'all')
                    ? matches.filter(m => {
                        if (bracketView === 'winners') return m.bracket === 'winners' || (!m.bracket && !m.id.startsWith('lb_') && m.id !== 'gf_1');
                        if (bracketView === 'losers') return m.bracket === 'losers' || m.id.startsWith('lb_');
                        if (bracketView === 'finals') return m.bracket === 'grand_finals' || m.id === 'gf_1';
                        return true;
                    })
                    : matches;

                const roundNum = typeof manualTargetRound === 'number' ? manualTargetRound : parseInt(manualTargetRound, 10);
                if (Number.isFinite(roundNum)) {
                    const roundMatch = pool.find(m => m.round === roundNum && !m.isBye) || matches.find(m => m.round === roundNum);
                    if (roundMatch) return roundMatch;
                } else {
                    const rStr = String(manualTargetRound).toLowerCase();
                    const namedMatch = pool.find(m => (m.roundName || '').toLowerCase().includes(rStr));
                    if (namedMatch) return namedMatch;
                }
            }

            // 1. Explicit activeMatchId or ACTIVE status
            if (tourney.activeMatchId) {
                const active = matches.find(m => m.id === tourney.activeMatchId);
                if (active) return active;
            }
            const liveMatch = matches.find(m => m.status === 'ACTIVE');
            if (liveMatch) return liveMatch;

            // 2. First pending match with both entrants known
            const readyMatch = matches.find(m => m.status !== 'COMPLETED' && !m.isBye && m.entrant1?.name && m.entrant1.name !== 'TBD' && m.entrant2?.name && m.entrant2.name !== 'TBD');
            if (readyMatch) return readyMatch;

            // 3. First incomplete match
            const firstIncomplete = matches.find(m => m.status !== 'COMPLETED' && !m.isBye);
            if (firstIncomplete) return firstIncomplete;

            // 4. Completed -> Finals match
            return matches[matches.length - 1];
        }

        function getOffsetToStage(el, stageEl) {
            let cur = el;
            let x = 0;
            let y = 0;
            while (cur && cur !== stageEl && cur !== document.body) {
                x += cur.offsetLeft;
                y += cur.offsetTop;
                cur = cur.offsetParent;
            }
            return { x, y, width: el.offsetWidth, height: el.offsetHeight };
        }

        function updateFocusBadge(tourney) {
            let badgeEl = document.getElementById('tourney-focus-badge');
            if (layoutMode === 'active' || layoutMode === 'hud' || layoutMode === 'match') {
                if (badgeEl) badgeEl.remove();
                return;
            }

            const rawFocusBadge = (params.get('focusbadge') || '').trim().toLowerCase();
            const rawBadge = (params.get('badge') || '').trim().toLowerCase();

            // Explicit turn off
            if (rawFocusBadge === '0' || rawFocusBadge === 'false' || rawBadge === '0' || rawBadge === 'false') {
                if (badgeEl) badgeEl.remove();
                return;
            }

            // Explicit turn on
            const explicitlyOn = rawFocusBadge === '1' || rawFocusBadge === 'true' || rawBadge === '1' || rawBadge === 'true';

            // Show badge if explicitly requested OR if currently in camera focus mode
            const shouldShow = explicitlyOn || isFocusMode;
            if (!shouldShow || !tourney) {
                if (badgeEl) badgeEl.remove();
                return;
            }

            const targetMatch = findFocusTargetMatch(tourney);
            if (!targetMatch) {
                if (badgeEl) badgeEl.remove();
                return;
            }

            if (!badgeEl) {
                badgeEl = document.createElement('div');
                badgeEl.id = 'tourney-focus-badge';
                badgeEl.className = 'focus-badge';
                document.body.appendChild(badgeEl);
            }

            const targetCard = container?.querySelector(`.match-card[data-match-id="${targetMatch.id}"]`);
            const targetRound = targetCard?.closest('.bracket-round');
            const roundTitle = targetMatch.roundName || (targetRound?.querySelector('.round-header')?.textContent?.trim()) || `Round ${targetMatch.round || 1}`;
            const statusLabel = targetMatch.status === 'ACTIVE' ? (isPollMode ? 'Voting Live' : 'Live Match') : 'Up Next';

            const dotStyle = customBadgeColor ? ` style="background:${customBadgeColor};box-shadow:0 0 8px ${customBadgeColor};"` : '';
            if (customBadgeColor) {
                badgeEl.style.borderColor = customBadgeColor;
            }
            badgeEl.innerHTML = `<span class="focus-dot"${dotStyle}></span><span>${statusLabel} · ${esc(roundTitle)}</span>`;
        }

        function applyDynamicFocus(tourney) {
            if (!stage || !container || !tourney) return;
            document.body.classList.add('layout-focus');

            // Apply glide transition (or instant snap if glide=0 / smooth=0)
            if (!isGlideEnabled) {
                stage.style.transition = 'none';
            } else {
                const rawSpeed = params.get('glidespeed') || params.get('transitionms') || '';
                const speedVal = /^\d+$/.test(rawSpeed) ? `${rawSpeed}ms` : (rawSpeed || '0.85s');
                stage.style.transition = `transform ${speedVal} cubic-bezier(0.16, 1, 0.3, 1)`;
            }

            const targetMatch = findFocusTargetMatch(tourney);
            if (!targetMatch) {
                stage.style.transform = '';
                updateFocusBadge(tourney);
                return;
            }

            const targetCard = container.querySelector(`.match-card[data-match-id="${targetMatch.id}"]`);
            if (!targetCard) {
                stage.style.transform = '';
                updateFocusBadge(tourney);
                return;
            }

            const targetRound = targetCard.closest('.bracket-round');

            // Visual indicators on rounds
            document.querySelectorAll('.bracket-round').forEach(r => {
                r.classList.remove('is-target-round', 'has-active-match');
            });
            if (targetRound) {
                targetRound.classList.add('is-target-round');
                if (targetMatch.status === 'ACTIVE') targetRound.classList.add('has-active-match');
            }

            // Dynamic focus badge indicator
            updateFocusBadge(tourney);

            const cardOffset = getOffsetToStage(targetCard, stage);
            const roundOffset = targetRound ? getOffsetToStage(targetRound, stage) : cardOffset;

            const winW = window.innerWidth;
            const winH = window.innerHeight;

            const cardW = targetCard.offsetWidth || 260;
            const cardH = targetCard.offsetHeight || 90;

            let focusScale = 1.0;
            if (scaleVal && Number.isFinite(scaleVal) && scaleVal > 0 && scaleVal !== 1) {
                focusScale = scaleVal;
            } else {
                const targetH = Math.max(cardH * 3.2, 340);
                const targetW = Math.max(cardW * 2.2, 580);
                focusScale = Math.min(1.25, Math.max(0.75, (winH - 40) / targetH, (winW - 60) / targetW));
            }

            const focusType = (params.get('focusmode') || 'auto').toLowerCase();
            let targetCenterX, targetCenterY;

            if (focusType === 'match') {
                targetCenterX = cardOffset.x + cardOffset.width / 2;
                targetCenterY = cardOffset.y + cardOffset.height / 2;
            } else {
                targetCenterX = roundOffset.x + roundOffset.width / 2;
                targetCenterY = cardOffset.y + cardOffset.height / 2;
            }

            const tx = (winW / 2) - (targetCenterX * focusScale);
            const ty = (winH / 2) - (targetCenterY * focusScale);

            stage.style.transformOrigin = '0 0';
            stage.style.transform = `translate(${Math.round(tx)}px, ${Math.round(ty)}px) scale(${focusScale})`;

            scheduleBracketConnectors();
        }

        function adjustScaleAndFit() {
            if (layoutMode === 'active' || layoutMode === 'hud' || layoutMode === 'match') {
                stage.style.transform = '';
                stage.style.transition = '';
                document.body.classList.remove('layout-focus');
                updateFocusBadge(null);
                return;
            }
            if (isFocusMode) {
                applyDynamicFocus(currentTournament);
                return;
            }
            document.body.classList.remove('layout-focus');
            updateFocusBadge(currentTournament);
            if (!isGlideEnabled) {
                stage.style.transition = 'none';
            } else {
                const rawSpeed = params.get('glidespeed') || params.get('transitionms') || '';
                const speedVal = /^\d+$/.test(rawSpeed) ? `${rawSpeed}ms` : (rawSpeed || '0.85s');
                stage.style.transition = `transform ${speedVal} cubic-bezier(0.16, 1, 0.3, 1)`;
            }
            const autoFit = params.get('fit') === '1' || params.get('autoscale') === '1' || params.get('fit') === 'all';
            if (autoFit) {
                stage.style.transform = '';
                stage.style.width = 'max-content';
                stage.style.maxWidth = 'none';
                const winW = window.innerWidth;
                const winH = window.innerHeight;
                const stageW = stage.scrollWidth || stage.offsetWidth;
                const stageH = stage.scrollHeight || stage.offsetHeight;
                if (stageW > 0 && stageH > 0) {
                    const pad = 24;
                    const scale = Math.min(1, (winW - pad) / stageW, (winH - pad) / stageH);
                    stage.style.transform = `scale(${scale})`;
                    stage.style.transformOrigin = 'center center';
                }
            } else if (scaleVal && Number.isFinite(scaleVal) && scaleVal > 0 && scaleVal !== 1) {
                stage.style.transform = `scale(${scaleVal})`;
                stage.style.transformOrigin = 'center center';
            } else {
                stage.style.transform = '';
                stage.style.transformOrigin = 'center center';
            }
            scheduleBracketConnectors();
        }

        function applyLiveViewCommand(viewData) {
            if (!viewData) return;
            if (liveControl) {
                const next = viewData.dynamic ? { ...dynamicView, ...viewData.dynamic } : dynamicView;
                const changed = JSON.stringify(next) !== JSON.stringify(dynamicView);
                dynamicView = next;
                if (changed && currentTournament) {
                    lastRenderSignature = null;
                    renderTournament(currentTournament);
                }
                return;
            }
            let bracketChanged = false;
            let focusChanged = false;

            if (viewData.focus !== undefined) {
                const nextFocus = viewData.focus === 'toggle' ? !isFocusMode : Boolean(viewData.focus === true || viewData.focus === 1 || viewData.focus === '1' || viewData.focus === 'true');
                if (isFocusMode !== nextFocus) {
                    isFocusMode = nextFocus;
                    focusChanged = true;
                }
            }
            if (viewData.glide !== undefined) {
                isGlideEnabled = Boolean(viewData.glide);
            }
            const bracketCandidate = viewData.bracket || viewData.section;
            if (bracketCandidate !== undefined) {
                const clean = String(bracketCandidate).trim().toLowerCase();
                const sections = ['all', 'winners', 'losers', 'finals'];
                let nextSection = bracketView;
                if (clean === 'cycle' || clean === 'next') {
                    const idx = sections.indexOf(bracketView);
                    nextSection = sections[(idx + 1) % sections.length];
                } else if (clean === 'prev') {
                    const idx = sections.indexOf(bracketView);
                    nextSection = sections[(idx - 1 + sections.length) % sections.length];
                } else if (sections.includes(clean)) {
                    nextSection = clean;
                }
                if (bracketView !== nextSection) {
                    bracketView = nextSection;
                    bracketChanged = true;
                }
            }
            if (viewData.round !== undefined) {
                manualTargetRound = viewData.round;
                isFocusMode = true;
                focusChanged = true;
            } else if (viewData.targetRound !== undefined) {
                manualTargetRound = viewData.targetRound;
            }
            if (viewData.matchId !== undefined) {
                manualTargetMatchId = (viewData.matchId === 'auto' || viewData.matchId === 'reset' || viewData.matchId === '') ? null : String(viewData.matchId);
                if (manualTargetMatchId) {
                    isFocusMode = true;
                    focusChanged = true;
                }
            } else if (viewData.targetMatchId !== undefined) {
                manualTargetMatchId = viewData.targetMatchId;
            }

            if (bracketChanged && currentTournament) {
                lastRenderSignature = '';
                if ((forceSample || isPreview) && (currentTournament.id?.startsWith('sample-'))) {
                    renderTournament(getFallbackSample());
                } else {
                    renderTournament(currentTournament);
                }
            } else {
                adjustScaleAndFit();
            }
        }
        function handleResize() {
            adjustScaleAndFit();
        }
        window.addEventListener('resize', handleResize);

        function scheduleBracketConnectors() {
            if (suspended || !showLines || connectorFrame !== null) return;
            connectorFrame = requestAnimationFrame(() => {
                connectorFrame = null;
                drawBracketConnectors();
            });
        }

        // Render Active Match HUD
        function renderActiveMatchHud(tournament) {
            const matches = tournament.matches || [];
            let activeMatch = (liveControl ? findFocusTargetMatch(tournament) : null) || matches.find(m => m.id === tournament.activeMatchId) ||
                              matches.find(m => m.status === 'ACTIVE') ||
                              matches.find(m => m.status === 'PENDING' && m.entrant1?.name !== 'TBD' && m.entrant2?.name !== 'TBD') ||
                              matches[matches.length - 1];

            if (!activeMatch) {
                container.innerHTML = '<div class="empty-placeholder">No active matchup to display.</div>';
                return;
            }

            const e1 = activeMatch.entrant1 || { name: 'TBD', seed: 0, score: 0, rounds: 0, votes: 0 };
            const e2 = activeMatch.entrant2 || { name: 'TBD', seed: 0, score: 0, rounds: 0, votes: 0 };
            const bestOf = activeMatch.bestOf || tournament.bestOf || 0;
            const targetScore = activeMatch.targetScore || (bestOf > 0 ? Math.ceil(bestOf / 2) : 0);
            const rb = activeMatch.roundsBestOf || tournament.roundsBestOf || 0;
            const targetRounds = rb > 0 ? Math.ceil(rb / 2) : 0;
            const isVote = tournament.progressionMode === 'vote' || isPollMode;
            const totalVotes = (Number(e1.votes) || 0) + (Number(e2.votes) || 0);
            const e1Pct = totalVotes > 0 ? Math.round(((Number(e1.votes) || 0) / totalVotes) * 100) : 50;
            const e1EffectiveColor = e1.color || customP1Color || (isVote ? '#ef4444' : '');
            const e2EffectiveColor = e2.color || customP2Color || (isVote ? '#3b82f6' : '');

            function renderPips(score, color) {
                if (!targetScore) return '';
                if (pipStyle === 'digit' || pipStyle === 'number') {
                    return `<span class="score-badge" style="margin-left:0.35rem;${color ? `color:${color};` : ''}">${score}/${targetScore}</span>`;
                }
                const pipClass = (pipStyle === 'diamond' || pipStyle === 'diamonds') ? ' pip-diamond' : ((pipStyle === 'bar' || pipStyle === 'block') ? ' pip-bar' : ' pip-circle');
                let pips = '<div class="win-pips" title="Game wins">';
                for (let i = 0; i < targetScore; i++) {
                    const isWon = i < score;
                    pips += `<span class="win-pip${pipClass}${isWon ? ' won' : ''}" style="${isWon && color ? `background:${color};border-color:${color};box-shadow:0 0 6px ${color};` : ''}"></span>`;
                }
                pips += '</div>';
                return pips;
            }

            function renderHudRoundPips(rounds, color) {
                if (!showRoundPips || !targetRounds) return '';
                if (roundPipStyle === 'digit' || roundPipStyle === 'number') {
                    return `<span class="score-badge" style="font-size:0.7em;margin-top:0.25rem;display:inline-block;${color ? `color:${color};` : ''}">◆ ${rounds}/${targetRounds}</span>`;
                }
                const pipClass = (roundPipStyle === 'circle' || roundPipStyle === 'circles') ? ' pip-circle' : ((roundPipStyle === 'bar' || roundPipStyle === 'block') ? ' pip-bar' : ' pip-diamond');
                let p = '<div class="match-round-pips" style="margin-top:0.25rem;" title="Rounds won">';
                for (let i = 0; i < targetRounds; i++) {
                    const isWon = i < rounds;
                    p += `<span class="match-round-pip${pipClass}${isWon ? ' won' : ''}" style="${isWon && color ? `background:${color};border-color:${color};box-shadow:0 0 6px ${color};` : ''}"></span>`;
                }
                p += '</div>';
                return p;
            }

            container.innerHTML = `
                <div class="hud-stage">
                    <div class="match-hud-card">
                        <div class="hud-header">
                            <span>${esc(activeMatch.roundName)} ${bestOf > 0 ? `· Best of ${bestOf}` : ''}</span>
                            <span>${activeMatch.matchDetails ? esc(activeMatch.matchDetails) : esc(tournament.title)}</span>
                        </div>
                        <div class="hud-match-grid" style="gap: var(--tourney-center-gap, 1rem);${!showCenter ? ' grid-template-columns: 1fr 1fr;' : ''}">
                            <div class="hud-entrant e1" style="${e1EffectiveColor ? `border-left: 4px solid ${e1EffectiveColor};` : ''}">
                                <div class="hud-score-display">${isVote ? (e1.votes || 0) : (showScoresParam ? (e1.score || 0) : '')}</div>
                                <div>
                                    <div class="hud-entrant-name" title="${esc(e1.name)}" style="${e1EffectiveColor ? `color:${e1EffectiveColor};` : ''}">${esc(e1.name)}</div>
                                    ${showTags && e1.tag ? `<div class="hud-entrant-tag">${esc(e1.tag)}</div>` : ''}
                                    ${!isVote && targetScore > 0 ? renderPips(e1.score || 0, e1EffectiveColor) : ''}
                                    ${!isVote && targetRounds > 0 ? renderHudRoundPips(e1.rounds || 0, e1EffectiveColor) : ''}
                                </div>
                            </div>
                            ${showCenter ? '<div class="hud-vs-pill">VS</div>' : ''}
                            <div class="hud-entrant e2" style="${e2EffectiveColor ? `border-right: 4px solid ${e2EffectiveColor};` : ''}">
                                <div class="hud-score-display">${isVote ? (e2.votes || 0) : (showScoresParam ? (e2.score || 0) : '')}</div>
                                <div>
                                    <div class="hud-entrant-name" title="${esc(e2.name)}" style="${e2EffectiveColor ? `color:${e2EffectiveColor};` : ''}">${esc(e2.name)}</div>
                                    ${showTags && e2.tag ? `<div class="hud-entrant-tag">${esc(e2.tag)}</div>` : ''}
                                    ${!isVote && targetScore > 0 ? renderPips(e2.score || 0, e2EffectiveColor) : ''}
                                    ${!isVote && targetRounds > 0 ? renderHudRoundPips(e2.rounds || 0, e2EffectiveColor) : ''}
                                </div>
                            </div>
                        </div>
                        ${isVote ? `
                            <div class="hud-vote-bar-wrap" style="${e2EffectiveColor ? `background: ${e2EffectiveColor};` : ''}">
                                <div class="hud-vote-fill" style="width: ${e1Pct}%;${e1EffectiveColor ? `background: ${e1EffectiveColor};` : ''}"></div>
                            </div>
                        ` : ''}
                    </div>
                </div>
            `;
        }

        // Render Bracket Tree
        function renderBracketTree(tournament) {
            const matches = tournament.matches || [];
            const maxRound = Math.max(...matches.map(m => m.round || 1));
            const formatLabel = tournament.format === 'double' ? 'Double Elimination' : 'Single Elimination';
            const modeLabel = tournament.progressionMode === 'manual' ? (tournament.bestOf > 0 ? `Best of ${tournament.bestOf}` : 'Scored Bracket') : 'Chat Vote';

            const roundsMap = new Map();
            for (let r = 1; r <= maxRound; r++) {
                roundsMap.set(r, matches.filter(m => m.round === r));
            }

            function renderMatchRoundPips(roundsWon, rTarget, color) {
                if (!showRoundPips || !rTarget || rTarget <= 0) return '';
                if (roundPipStyle === 'digit' || roundPipStyle === 'number') {
                    return `<span class="score-badge" style="font-size:0.68em;margin-right:0.35rem;${color ? `color:${color};` : ''}">R ${roundsWon}/${rTarget}</span>`;
                }
                const pipClass = (roundPipStyle === 'circle' || roundPipStyle === 'circles') ? ' pip-circle' : ((roundPipStyle === 'bar' || roundPipStyle === 'block') ? ' pip-bar' : ' pip-diamond');
                let p = '<div class="match-round-pips" title="Rounds won">';
                for (let i = 0; i < rTarget; i++) {
                    const isWon = i < roundsWon;
                    p += `<span class="match-round-pip${pipClass}${isWon ? ' won' : ''}" style="${isWon && color ? `background:${color};border-color:${color};box-shadow:0 0 6px ${color};` : ''}"></span>`;
                }
                p += '</div>';
                return p;
            }

            const logoUrl = showLogo ? (paramLogo || tournament.logo || '') : '';
            const rawLogoSize = paramLogoSize || tournament.logoSize || '56px';
            const logoHeightCss = /^\d+$/.test(rawLogoSize) ? `${rawLogoSize}px` : rawLogoSize;
            const hasHeaderContent = showTitle || Boolean(logoUrl);

            let html = hasHeaderContent ? `
                <div class="tournament-header">
                    ${logoUrl ? `
                    <div class="tournament-logo-wrap">
                        <img src="${esc(logoUrl)}" alt="" class="tournament-logo" style="max-height: calc(${esc(logoHeightCss)} * var(--tourney-scale));" onload="if (typeof adjustScaleAndFit === 'function') adjustScaleAndFit();" onerror="this.parentElement.style.display='none'">
                    </div>
                    ` : ''}
                    ${showTitle ? `
                    <div class="tournament-title">
                        ${!logoUrl ? `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="7"/><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88"/></svg>` : ''}
                        ${esc(tournament.title)}
                    </div>
                    ` : ''}
                    ${showTitle && showMeta ? `
                    <div class="tournament-meta">
                        ${showFormat ? `<span class="meta-pill">${formatLabel}</span>` : ''}
                        ${showMode ? `<span class="meta-pill">${modeLabel}</span>` : ''}
                        ${showEntrants ? `<span>${tournament.entrantCount || tournament.bracketSize} Participants</span>` : ''}
                        ${showStatus ? (tournament.status === 'COMPLETED' ? '<span style="color: var(--tourney-winner);">Finished</span>' : '<span>In Progress</span>') : ''}
                    </div>
                    ` : ''}
                </div>
            ` : '';

            // If Champion declared
            if (showChampion && tournament.status === 'COMPLETED' && tournament.champion) {
                html += `
                    <div class="champion-card">
                        <div class="champion-title">Tournament Champion</div>
                        <div class="champion-name">${esc(tournament.champion)}</div>
                    </div>
                `;
            }

            function renderMatchCardHtml(match) {
                if (match.isBye) {
                    const real = match.entrant1?.name !== 'BYE' ? match.entrant1 : match.entrant2;
                    return `
                        <div class="match-card bye-card" data-match-id="${match.id}">
                            <div class="entrant-row winner">
                                <div class="entrant-info">
                                    ${showSeeds && real?.seed > 0 ? `<span class="seed-pill">#${real.seed}</span>` : ''}
                                    <span class="entrant-name" title="${esc(real?.name || 'BYE')}">${esc(real?.name || 'BYE')}</span>
                                    ${showTags && real?.tag ? `<span class="entrant-tag">${esc(real.tag)}</span>` : ''}
                                </div>
                                <span class="bye-badge">1st Round BYE</span>
                            </div>
                        </div>
                    `;
                }

                const isActive = showHighlight && tournament.highlightLive !== false && (
                    Object.prototype.hasOwnProperty.call(tournament, 'activeMatchId')
                        ? Boolean(tournament.activeMatchId) && match.id === tournament.activeMatchId
                        : match.status === 'ACTIVE'
                );
                const isCompleted = match.status === 'COMPLETED';
                const hasWinner = match.winner;

                const e1 = match.entrant1 || { name: 'TBD', seed: 0, score: 0, rounds: 0, votes: 0, percent: 0 };
                const e2 = match.entrant2 || { name: 'TBD', seed: 0, score: 0, rounds: 0, votes: 0, percent: 0 };
                const e1Color = e1.color || customP1Color || '';
                const e2Color = e2.color || customP2Color || '';
                const isVote = tournament.progressionMode === 'vote' || isPollMode;
                const rb = (!isVote && !isPollMode) ? (match.roundsBestOf || tournament.roundsBestOf || 0) : 0;
                const rTarget = rb > 0 ? Math.ceil(rb / 2) : 0;

                const e1Winner = isCompleted && hasWinner === e1.name;
                const e2Winner = isCompleted && hasWinner === e2.name;
                const e1Loser = isCompleted && hasWinner && hasWinner !== e1.name;
                const e2Loser = isCompleted && hasWinner && hasWinner !== e2.name;

                return `
                    <div class="match-card${isActive ? ' active' : ''}${isCompleted ? ' completed' : ''}" data-match-id="${match.id}">
                        ${showBadges && isActive ? `<span class="match-card-badge">${isVote ? 'Voting' : 'Live'}</span>` : ''}
                        
                        <div class="entrant-row${e1Winner ? ' winner' : ''}${e1Loser ? ' loser' : ''}" style="${e1Color ? `border-left: 3px solid ${e1Color};` : ''}">
                            ${isActive && isVote ? `<div class="vote-fill-bar" style="width: ${e1.percent || 0}%;${e1Color ? `background: color-mix(in srgb, ${e1Color} 25%, transparent);` : ''}"></div>` : ''}
                            <div class="entrant-info">
                                ${e1Color ? `<span class="entrant-color-dot" style="display:inline-block; width:8px; height:8px; border-radius:50%; background:${e1Color}; flex-shrink:0;"></span>` : ''}
                                ${showSeeds && e1.seed > 0 ? `<span class="seed-pill">#${e1.seed}</span>` : ''}
                                <span class="entrant-name" title="${esc(e1.name)}">${esc(e1.name)}</span>
                                ${showTags && e1.tag ? `<span class="entrant-tag">${esc(e1.tag)}</span>` : ''}
                            </div>
                            <div class="entrant-score-box">
                                ${!isVote && rTarget > 0 ? renderMatchRoundPips(e1.rounds || 0, rTarget, e1Color) : ''}
                                ${showScoresParam ? `
                                    ${isVote ? (isActive || isCompleted ? `<span class="score-badge">${e1.votes || 0}</span><span class="entrant-pct">${e1.percent || 0}%</span>` : '') : `
                                        <span class="score-badge">${e1.score || 0}</span>
                                    `}
                                ` : ''}
                            </div>
                        </div>

                        <div class="entrant-row${e2Winner ? ' winner' : ''}${e2Loser ? ' loser' : ''}" style="${e2Color ? `border-left: 3px solid ${e2Color};` : ''}">
                            ${isActive && isVote ? `<div class="vote-fill-bar" style="width: ${e2.percent || 0}%;${e2Color ? `background: color-mix(in srgb, ${e2Color} 25%, transparent);` : ''}"></div>` : ''}
                            <div class="entrant-info">
                                ${e2Color ? `<span class="entrant-color-dot" style="display:inline-block; width:8px; height:8px; border-radius:50%; background:${e2Color}; flex-shrink:0;"></span>` : ''}
                                ${showSeeds && e2.seed > 0 ? `<span class="seed-pill">#${e2.seed}</span>` : ''}
                                <span class="entrant-name" title="${esc(e2.name)}">${esc(e2.name)}</span>
                                ${showTags && e2.tag ? `<span class="entrant-tag">${esc(e2.tag)}</span>` : ''}
                            </div>
                            <div class="entrant-score-box">
                                ${!isVote && rTarget > 0 ? renderMatchRoundPips(e2.rounds || 0, rTarget, e2Color) : ''}
                                ${showScoresParam ? `
                                    ${isVote ? (isActive || isCompleted ? `<span class="score-badge">${e2.votes || 0}</span><span class="entrant-pct">${e2.percent || 0}%</span>` : '') : `
                                        <span class="score-badge">${e2.score || 0}</span>
                                    `}
                                ` : ''}
                            </div>
                        </div>
                    </div>
                `;
            }

            function renderTreeHtml(matchesList, treeClass = '') {
                const roundsMap = new Map();
                const rounds = Array.from(new Set(matchesList.map(m => m.round || 1))).sort((a, b) => a - b);
                for (const r of rounds) {
                    roundsMap.set(r, matchesList.filter(m => m.round === r));
                }
                let treeHtml = `<div class="bracket-tree ${treeClass}"><svg class="bracket-connectors"></svg>`;
                for (const r of rounds) {
                    const roundMatches = roundsMap.get(r) || [];
                    const roundTitle = roundMatches[0]?.roundName || `Round ${r}`;
                    treeHtml += `
                        <div class="bracket-round">
                            ${showRounds ? `<div class="round-header">${esc(roundTitle)}</div>` : ''}
                    `;
                    for (const match of roundMatches) {
                        treeHtml += renderMatchCardHtml(match);
                    }
                    treeHtml += `</div>`;
                }
                treeHtml += `</div>`;
                return treeHtml;
            }

            const isDouble = tournament.format === 'double';
            if (isDouble) {
                const winnersMatches = matches.filter(m => m.bracket === 'winners' || (!m.bracket && !m.id.startsWith('lb_') && m.id !== 'gf_1' && m.id !== 'gf_reset'));
                const losersMatches = matches.filter(m => m.bracket === 'losers' || m.id.startsWith('lb_'));
                const gfMatches = matches.filter(m => m.bracket === 'grand_finals' || m.id === 'gf_1' || m.id === 'gf_reset');

                html += `<div class="double-elim-container">`;
                if (bracketView === 'all' || bracketView === 'winners') {
                    html += `
                        <div class="double-elim-section double-elim-winners">
                            <div class="bracket-section-header">Winners Bracket</div>
                            ${renderTreeHtml(winnersMatches, 'bracket-tree-winners')}
                        </div>
                    `;
                }
                if (losersMatches.length > 0 && (bracketView === 'all' || bracketView === 'losers')) {
                    html += `
                        <div class="double-elim-section double-elim-losers">
                            <div class="bracket-section-header">Losers Bracket</div>
                            ${renderTreeHtml(losersMatches, 'bracket-tree-losers')}
                        </div>
                    `;
                }
                if (gfMatches.length > 0 && (bracketView === 'all' || bracketView === 'finals')) {
                    html += `
                        <div class="double-elim-section double-elim-gf">
                            <div class="bracket-section-header">Grand Finals</div>
                            <div class="gf-card-wrap">
                                ${gfMatches.map(m => renderMatchCardHtml(m)).join('')}
                            </div>
                        </div>
                    `;
                }
                if ((bracketView === 'losers' && !losersMatches.length) || (bracketView === 'finals' && !gfMatches.length)) {
                    html += `<div class="empty-placeholder">${bracketView === 'losers' ? 'Losers bracket' : 'Grand Finals'} not available.</div>`;
                }
                html += `</div>`;
            } else {
                html += renderTreeHtml(matches);
            }

            container.innerHTML = html;
            scheduleBracketConnectors();
            clearTimeout(connectorTimer);
            connectorTimer = setTimeout(() => {
                connectorTimer = null;
                scheduleBracketConnectors();
            }, 60);
        }

        function drawBracketConnectors() {
            if (!showLines || params.get('lines') === 'none') return;
            const trees = Array.from(document.querySelectorAll('.bracket-tree'));
            if (!trees.length) return;

            trees.forEach(tree => {
                let svg = tree.querySelector('.bracket-connectors') || tree.querySelector('#bracket-connectors');
                if (!svg) {
                    svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                    svg.setAttribute('class', 'bracket-connectors');
                    svg.id = tree.id ? `${tree.id}-connectors` : 'bracket-connectors';
                    tree.insertBefore(svg, tree.firstChild);
                }
                const treeRect = tree.getBoundingClientRect();
                if (!treeRect.width || !treeRect.height) return;

                const viewBox = `0 0 ${treeRect.width} ${treeRect.height}`;
                const paths = [];

                const rounds = Array.from(tree.querySelectorAll('.bracket-round'));
                if (rounds.length < 2) return;

                for (let r = 0; r < rounds.length - 1; r++) {
                    const curRoundEl = rounds[r];
                    const nextRoundEl = rounds[r + 1];

                    const curCards = Array.from(curRoundEl.querySelectorAll('.match-card'));
                    const nextCards = Array.from(nextRoundEl.querySelectorAll('.match-card'));

                    curCards.forEach((fromCard, idx) => {
                        const fromId = fromCard.dataset.matchId;
                        const matchObj = currentTournament?.matches?.find(m => m.id === fromId);

                        let toCard = null;
                        if (matchObj && matchObj.nextMatchId) {
                            toCard = nextRoundEl.querySelector(`.match-card[data-match-id="${matchObj.nextMatchId}"]`);
                        }
                        if (!toCard) {
                            const nextIdx = Math.floor(idx / 2);
                            toCard = nextCards[nextIdx];
                        }
                        if (!toCard) return;

                        const fromRect = fromCard.getBoundingClientRect();
                        const toRect = toCard.getBoundingClientRect();

                        const x1 = fromRect.right - treeRect.left;
                        const y1 = fromRect.top + fromRect.height / 2 - treeRect.top;

                        const x2 = toRect.left - treeRect.left;
                        const isUpper = (matchObj?.nextSlot === 1 || (idx % 2 === 0));
                        const y2 = toRect.top + (isUpper ? toRect.height * 0.32 : toRect.height * 0.68) - treeRect.top;

                        const xm = x1 + (x2 - x1) * 0.5;

                        const isActive = matchObj?.status === 'ACTIVE' || fromCard.classList.contains('active');

                        let cls = 'bracket-line';
                        if (matchObj?.winner) cls += ' winner-line';
                        else if (isActive) cls += ' active-line';
                        paths.push({ d: `M ${x1} ${y1} H ${xm} V ${y2} H ${x2}`, cls });
                    });
                }
                const signature = JSON.stringify([viewBox, paths]);
                if (svg._connectorSignature === signature) return;
                svg._connectorSignature = signature;
                svg.setAttribute('viewBox', viewBox);
                svg.replaceChildren(...paths.map(({ d, cls }) => {
                    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                    path.setAttribute('d', d);
                    path.setAttribute('class', cls);
                    return path;
                }));
            });
        }

        // Render Round Robin View
        function renderRoundRobinView(tournament) {
            const standings = tournament.standings || [];
            const matches = tournament.matches || [];

            const logoUrl = showLogo ? (paramLogo || tournament.logo || '') : '';
            const rawLogoSize = paramLogoSize || tournament.logoSize || '56px';
            const logoHeightCss = /^\d+$/.test(rawLogoSize) ? `${rawLogoSize}px` : rawLogoSize;
            const hasHeaderContent = showTitle || Boolean(logoUrl);

            let html = hasHeaderContent ? `
                <div class="tournament-header">
                    ${logoUrl ? `
                    <div class="tournament-logo-wrap">
                        <img src="${esc(logoUrl)}" alt="" class="tournament-logo" style="max-height: calc(${esc(logoHeightCss)} * var(--tourney-scale));" onload="if (typeof adjustScaleAndFit === 'function') adjustScaleAndFit();" onerror="this.parentElement.style.display='none'">
                    </div>
                    ` : ''}
                    ${showTitle ? `
                    <div class="tournament-title">
                        ${!logoUrl ? `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="7"/><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88"/></svg>` : ''}
                        ${esc(tournament.title)}
                    </div>
                    ` : ''}
                    ${showTitle && showMeta ? `
                    <div class="tournament-meta">
                        ${showFormat ? `<span class="meta-pill">Round Robin (All vs All)</span>` : ''}
                        ${showMode ? `<span class="meta-pill">${tournament.bestOf > 0 ? `Best of ${tournament.bestOf}` : 'Scored'}</span>` : ''}
                        ${showEntrants ? `<span>${tournament.entrantCount || standings.length} Participants</span>` : ''}
                        ${showStatus ? (tournament.status === 'COMPLETED' ? '<span style="color: var(--tourney-winner);">Finished</span>' : '<span>In Progress</span>') : ''}
                    </div>
                    ` : ''}
                </div>
            ` : '';

            if (showChampion && tournament.status === 'COMPLETED' && tournament.champion) {
                html += `
                    <div class="champion-card">
                        <div class="champion-title">Tournament Champion</div>
                        <div class="champion-name">${esc(tournament.champion)}</div>
                    </div>
                `;
            }

            html += `
                <div class="rr-stage">
                    ${showStandings ? `
                    <div class="rr-standings-card">
                        <table class="rr-table">
                            <thead>
                                <tr>
                                    <th style="width: 40px; text-align: center;">#</th>
                                    <th>Participant</th>
                                    <th style="text-align: center;">P</th>
                                    <th style="text-align: center;">W</th>
                                    <th style="text-align: center;">D</th>
                                    <th style="text-align: center;">L</th>
                                    <th style="text-align: center;">Diff</th>
                                    <th style="text-align: right; padding-right: 1.25rem;">PTS</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${standings.map((s, idx) => `
                                    <tr class="${idx === 0 && s.played > 0 ? 'leader' : ''}">
                                        <td style="text-align: center;">
                                            <span class="rr-rank-badge">${idx + 1}</span>
                                        </td>
                                        <td>
                                            <div style="display: flex; align-items: center; gap: 0.4rem;">
                                                ${showSeeds && s.seed > 0 ? `<span class="seed-pill">#${s.seed}</span>` : ''}
                                                <span style="font-weight: 700;">${esc(s.name)}</span>
                                                ${showTags && s.tag ? `<span class="entrant-tag">${esc(s.tag)}</span>` : ''}
                                            </div>
                                        </td>
                                        <td style="text-align: center;">${s.played}</td>
                                        <td style="text-align: center; color: var(--tourney-winner); font-weight: 700;">${s.won}</td>
                                        <td style="text-align: center; color: var(--tourney-muted);">${s.draws || 0}</td>
                                        <td style="text-align: center; opacity: 0.7;">${s.lost}</td>
                                        <td style="text-align: center; font-variant-numeric: tabular-nums;">${s.diff > 0 ? `+${s.diff}` : s.diff}</td>
                                        <td style="text-align: right; padding-right: 1.25rem; font-weight: 800; color: var(--tourney-accent); font-size: 1.05rem;">
                                            ${s.points}
                                        </td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </div>
                    ` : ''}

                    ${showMatches ? `
                    <div class="rr-matches-card">
                        <div class="rr-matches-header">
                            <span style="font-weight: 800; font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--tourney-muted);">
                                Match Schedule &amp; Results (${matches.filter(m => m.status === 'COMPLETED').length}/${matches.length})
                            </span>
                        </div>
                        <div class="rr-matches-grid">
                            ${matches.map(m => {
                                const isAct = showHighlight && tournament.highlightLive !== false && (
                                    Object.prototype.hasOwnProperty.call(tournament, 'activeMatchId')
                                        ? Boolean(tournament.activeMatchId) && m.id === tournament.activeMatchId
                                        : m.status === 'ACTIVE'
                                );
                                const isComp = m.status === 'COMPLETED';
                                const e1 = m.entrant1 || { name: 'TBD', score: 0 };
                                const e2 = m.entrant2 || { name: 'TBD', score: 0 };
                                const s1 = e1.score ?? (Array.isArray(m.scores) ? m.scores[0] : 0) ?? 0;
                                const s2 = e2.score ?? (Array.isArray(m.scores) ? m.scores[1] : 0) ?? 0;
                                const seed1 = e1.seed || (standings.find(s => s.name === e1.name)?.seed) || (Array.isArray(tournament.entrants) ? tournament.entrants.findIndex(x => (x.name || x) === e1.name) + 1 : 0);
                                const seed2 = e2.seed || (standings.find(s => s.name === e2.name)?.seed) || (Array.isArray(tournament.entrants) ? tournament.entrants.findIndex(x => (x.name || x) === e2.name) + 1 : 0);

                                return `
                                    <div class="rr-match-item${isAct ? ' active' : ''}${isComp ? ' completed' : ''}">
                                        <div class="rr-match-header">
                                            <span>${esc(m.roundName || ('Round ' + m.round))}</span>
                                            ${showBadges && isAct ? '<span class="rr-badge-live">LIVE</span>' : ''}
                                            ${isComp ? (m.winner === 'DRAW' ? '<span class="rr-badge-draw">DRAW</span>' : `<span class="rr-badge-win">WIN: ${esc(m.winner)}</span>`) : ''}
                                        </div>
                                        <div class="rr-match-row">
                                            <div class="rr-entrant rr-entrant-1${m.winner === e1.name ? ' winner' : ''}">
                                                ${showSeeds && seed1 > 0 ? `<span class="seed-pill">#${seed1}</span>` : ''}
                                                <span class="entrant-name">${esc(e1.name)}</span>
                                                ${showTags && e1.tag ? `<span class="entrant-tag">${esc(e1.tag)}</span>` : ''}
                                            </div>
                                            <div class="rr-score-wrap">
                                                ${showScoresParam ? `<span class="rr-score-pill">${s1} — ${s2}</span>` : '<span class="rr-vs-pill">vs</span>'}
                                            </div>
                                            <div class="rr-entrant rr-entrant-2${m.winner === e2.name ? ' winner' : ''}">
                                                ${showSeeds && seed2 > 0 ? `<span class="seed-pill">#${seed2}</span>` : ''}
                                                <span class="entrant-name">${esc(e2.name)}</span>
                                                ${showTags && e2.tag ? `<span class="entrant-tag">${esc(e2.tag)}</span>` : ''}
                                            </div>
                                        </div>
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    </div>
                    ` : ''}
                </div>
            `;
            container.innerHTML = html;
        }

        // Particle Confetti
        function burstConfetti() {
            if (!confettiCanvas || suspended) return;
            if (confettiFrame !== null) cancelAnimationFrame(confettiFrame);
            const ctx = confettiCanvas.getContext('2d');
            if (!ctx) return;
            const w = confettiCanvas.width = window.innerWidth;
            const h = confettiCanvas.height = window.innerHeight;
            const count = 75;
            const pieces = [];
            const colors = ['#f59e0b', '#3b82f6', '#10b981', '#ec4899', '#8b5cf6', '#ef4444'];

            for (let i = 0; i < count; i++) {
                pieces.push({
                    x: w / 2,
                    y: h * 0.4,
                    vx: (Math.random() - 0.5) * 16,
                    vy: (Math.random() - 0.7) * 18,
                    size: Math.random() * 8 + 5,
                    color: colors[Math.floor(Math.random() * colors.length)],
                    rot: Math.random() * 360,
                    vRot: (Math.random() - 0.5) * 12
                });
            }

            let start = Date.now();
            function frame() {
                const elapsed = Date.now() - start;
                if (elapsed > 4000) {
                    confettiFrame = null;
                    ctx.clearRect(0, 0, w, h);
                    return;
                }
                ctx.clearRect(0, 0, w, h);
                pieces.forEach(p => {
                    p.x += p.vx;
                    p.y += p.vy;
                    p.vy += 0.35;
                    p.rot += p.vRot;
                    ctx.save();
                    ctx.translate(p.x, p.y);
                    ctx.rotate((p.rot * Math.PI) / 180);
                    ctx.fillStyle = p.color;
                    ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
                    ctx.restore();
                });
                confettiFrame = requestAnimationFrame(frame);
            }
            confettiFrame = requestAnimationFrame(frame);
        }

        // Initial Data Fetch
        async function loadInitial() {
            initialRequest?.abort();
            const controller = new AbortController();
            initialRequest = controller;
            const version = stateVersion;
            const timeout = setTimeout(() => controller.abort(), 10000);
            const isCurrent = () => !suspended && !controller.signal.aborted && stateVersion === version;
            const fallbackSample = getFallbackSample();
            try {
                if (forceSample) {
                    renderTournament(fallbackSample);
                    try {
                        const res = await fetch(tourneyEndpoint, { signal: controller.signal, cache: 'no-store' });
                        const data = await res.json();
                        if (isCurrent() && data.tournament && (data.tournament.logo || data.tournament.logoSize)) {
                            renderTournament({ ...fallbackSample, logo: data.tournament.logo || '', logoSize: data.tournament.logoSize || '' });
                        }
                    } catch {}
                    return;
                }
                try {
                    const res = await fetch(tourneyEndpoint, { signal: controller.signal, cache: 'no-store' });
                    const data = await res.json();
                    if (!isCurrent()) return;
                    if (data.tournament?.viewSettings) {
                        applyLiveViewCommand(data.tournament.viewSettings);
                    }
                    renderTournament(data.tournament);
                    return;
                } catch (err) {
                    if (!isCurrent()) return;
                    console.warn('[Tournament Overlay] Error fetching initial state:', err);
                }
                if (isPreview) renderTournament(fallbackSample);
            } finally {
                clearTimeout(timeout);
                if (initialRequest === controller) initialRequest = null;
            }
        }
        loadInitial();

        // WebSocket Connection
        function connectWs() {
            if (suspended || liveSocket) return;
            const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
            const ws = new WebSocket(`${proto}//${location.host}/ws`);
            liveSocket = ws;

            ws.onopen = () => {
                if (suspended || liveSocket !== ws) return;
                if (window.self === window.top && !isPreview) {
                    ws.send(JSON.stringify({ type: 'overlay-source', key: tourneySourceKey }));
                }
            };

            ws.onmessage = (event) => {
                if (suspended || liveSocket !== ws || forceSample) return;
                try {
                    const msg = JSON.parse(event.data);
                    if (msg.type === 'tournament-view' || msg.type === 'poll-tournament-view') {
                        const viewData = msg.data || {};
                        const matchType = (isPollMode && (msg.type === 'poll-tournament-view' || viewData.isPoll)) ||
                                          (!isPollMode && msg.type === 'tournament-view' && !viewData.isPoll);
                        if (matchType) {
                            applyLiveViewCommand(viewData);
                        }
                    } else if (msg.type === tourneyWsEvent) {
                        stateVersion++;
                        currentTournament = msg.data;
                        if (liveControl && currentTournament) {
                            dynamicTournamentId = currentTournament.id;
                            dynamicView = {
                                display: 'tree', section: 'all', followActive: false, targetMatchId: null,
                                ...currentTournament.viewSettings?.dynamic
                            };
                        }
                        if (currentTournament?.viewSettings) {
                            applyLiveViewCommand(currentTournament.viewSettings);
                        }
                        renderTournament(currentTournament);
                    } else if (isPollMode && msg.type === 'poll-update' && currentTournament) {
                        const poll = msg.data;
                        if (poll && poll.tournamentMatchId) {
                            const match = currentTournament.matches.find(m => m.id === poll.tournamentMatchId);
                            if (match?.entrant1 && match.entrant2 && poll.choices && poll.choices.length >= 2) {
                                if (poll.tournamentId && poll.tournamentId !== currentTournament.id) return;
                                stateVersion++;
                                match.entrant1.votes = poll.choices[0].votes;
                                match.entrant1.percent = poll.choices[0].percent;
                                match.entrant2.votes = poll.choices[1].votes;
                                match.entrant2.percent = poll.choices[1].percent;
                                renderTournament(currentTournament);
                            }
                        }
                    }
                } catch { /* ignore parse error */ }
            };

            ws.onclose = () => {
                if (liveSocket !== ws) return;
                liveSocket = null;
                if (suspended || reconnectTimer !== null) return;
                reconnectTimer = setTimeout(() => {
                    reconnectTimer = null;
                    connectWs();
                    loadInitial();
                }, 2000);
            };
            ws.onerror = () => ws.close();
        }
        connectWs();
        window.addEventListener('pagehide', () => {
            suspended = true;
            stateVersion++;
            initialRequest?.abort();
            clearTimeout(reconnectTimer);
            reconnectTimer = null;
            clearTimeout(connectorTimer);
            connectorTimer = null;
            if (connectorFrame !== null) cancelAnimationFrame(connectorFrame);
            connectorFrame = null;
            if (confettiFrame !== null) cancelAnimationFrame(confettiFrame);
            confettiFrame = null;
            confettiCanvas?.getContext('2d')?.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
            const ws = liveSocket;
            liveSocket = null;
            ws?.close();
        });
        window.addEventListener('pageshow', () => {
            if (!suspended) return;
            suspended = false;
            connectWs();
            loadInitial();
            adjustScaleAndFit();
        });

        window.addEventListener('message', (event) => {
            try {
                const msg = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
                if (msg && msg.type === 'tournament:preview-update') {
                    if (event.origin && event.origin !== 'null' && window.location.origin !== 'null' && event.origin !== window.location.origin) return;
                    const prevForceSample = forceSample;
                    applyTourneyPreviewParams(msg.params || '');
                    if (liveControl && currentTournament?.viewSettings?.dynamic) dynamicView = { ...dynamicView, ...currentTournament.viewSettings.dynamic };
                    lastRenderSignature = null;
                    if (prevForceSample !== forceSample) {
                        loadInitial();
                    } else {
                        const isSampleActive = currentTournament && ['sample-versus-tourney', 'sample-poll-tourney', 'sample-rr-tourney'].includes(currentTournament.id);
                        const target = (forceSample || (isPreview && (!currentTournament || isSampleActive)))
                            ? getFallbackSample()
                            : currentTournament;
                        renderTournament(target);
                        adjustScaleAndFit();
                    }
                } else if (msg && (msg.type === 'tournament-view' || msg.type === 'poll-tournament-view')) {
                    applyLiveViewCommand(msg.data || msg);
                }
            } catch {}
        });

        return {
            renderTournament,
            adjustScaleAndFit,
            applyLiveViewCommand,
            burstConfetti,
            getFallbackSample,
            getCurrentTournament: () => currentTournament
        };
    }

    window.TournamentShared = {
        esc,
        SAMPLE_VERSUS_TOURNAMENT,
        SAMPLE_POLL_TOURNAMENT,
        SAMPLE_RR_TOURNAMENT,
        initTournamentOverlay
    };
})(typeof window !== 'undefined' ? window : this);
