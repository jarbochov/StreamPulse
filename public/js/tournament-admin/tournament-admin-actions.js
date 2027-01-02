/**
 * StreamPulse — Tournament Multi-Match Admin Actions
 */

import {
    toast,
    tournamentData,
    setTournamentData
} from './tournament-admin-state.js';
import { api } from '../shared/client-core.js';

let _renderPage = () => {};
export function registerPageRenderer(fn) {
    _renderPage = fn;
}

async function postTournament(path, body, { success, failure, render = true }) {
    try {
        const data = await api(`/api/tournament/${path}`, 'POST', body);
        if (data.tournament) setTournamentData(data.tournament);
        if (render) _renderPage();
        if (success) toast(success);
        return true;
    } catch (err) {
        if (render) _renderPage();
        toast(`${failure}: ${err.message}`);
        return false;
    }
}

export async function updateLiveSeriesFormat(seriesVal) {
    let bestOf = 3;
    let targetScore = 2;
    let scoringType = 'bestOf';
    if (seriesVal === 'points') {
        scoringType = 'points';
        bestOf = 0;
        targetScore = 0;
    } else if (seriesVal === 'firstTo-10') {
        scoringType = 'firstTo';
        bestOf = 0;
        targetScore = 10;
    } else if (seriesVal === 'firstTo-custom') {
        const currentTarget = tournamentData?.targetScore || 5;
        const customInput = await window.StreamPulse.prompt('Custom Target Score', 'Enter custom First-to target score (1-99):', String(currentTarget));
        if (customInput === null) {
            _renderPage();
            return;
        }
        scoringType = 'firstTo';
        bestOf = 0;
        targetScore = Math.max(1, parseInt(customInput, 10) || 5);
    } else if (seriesVal.startsWith('bestOf-')) {
        scoringType = 'bestOf';
        bestOf = parseInt(seriesVal.replace('bestOf-', ''), 10) || 3;
        targetScore = Math.ceil(bestOf / 2);
    }
    await postTournament('settings', { scoringType, bestOf, targetScore }, {
        success: `Series format updated (${seriesVal})`,
        failure: 'Error updating series format'
    });
}

export async function updateLiveRoundsFormat(roundsVal) {
    const roundsBestOf = Math.max(0, parseInt(roundsVal, 10) || 0);
    await postTournament('settings', { roundsBestOf }, {
        success: roundsBestOf > 0 ? `Enabled Best of ${roundsBestOf} Rounds per Game` : 'Rounds per Game turned off',
        failure: 'Error updating rounds per game'
    });
}

export async function saveDraftPrompt() {
    if (!tournamentData) return;
    const defaultName = `${tournamentData.title || 'Tournament'} — Checkpoint`;
    const name = await window.StreamPulse.prompt('Save Checkpoint', 'Checkpoint Name / Note:', defaultName);
    if (!name) return;
    await postTournament('drafts/save', { name }, {
        success: 'Saved tournament draft checkpoint!',
        failure: 'Error saving draft',
        render: false
    });
}

export async function toggleLiveHighlight(enabled) {
    await postTournament('settings', { highlightLive: Boolean(enabled) }, {
        success: enabled ? 'Live match highlight enabled on bracket' : 'Live match highlight disabled on bracket',
        failure: 'Error updating bracket highlight setting'
    });
}

export async function pinMatch(matchId) {
    await postTournament('select-match', { matchId }, {
        success: matchId ? `Pinned match #${matchId} to Live HUD` : 'Unpinned live match',
        failure: 'Error updating pinned match'
    });
}

export async function stepScore(matchId, entrantIdx, delta) {
    if (!tournamentData) return;
    const m = (tournamentData.matches || []).find(x => x.id === matchId);
    if (!m) return;
    const cur = entrantIdx === 1 ? (m.entrant1?.score ?? 0) : (m.entrant2?.score ?? 0);
    await setScoreDirect(matchId, entrantIdx, Math.max(0, cur + delta));
}

export async function setScoreDirect(matchId, entrantIdx, scoreVal) {
    if (!tournamentData) return;
    const m = (tournamentData.matches || []).find(x => x.id === matchId);
    if (!m) return;
    const entrantName = entrantIdx === 1 ? (m.entrant1?.name || m.entrants?.[0]) : (m.entrant2?.name || m.entrants?.[1]);
    if (!entrantName || entrantName === 'TBD' || entrantName === 'BYE') return;
    const score = Math.max(0, parseInt(scoreVal, 10) || 0);
    await postTournament('score', { matchId, entrant: entrantName, score, preserveActiveMatch: true }, {
        failure: 'Error updating score'
    });
}

export async function stepRound(matchId, entrantIdx, roundDelta) {
    if (!tournamentData) return;
    const m = (tournamentData.matches || []).find(x => x.id === matchId);
    if (!m) return;
    const entrantName = entrantIdx === 1 ? (m.entrant1?.name || m.entrants?.[0]) : (m.entrant2?.name || m.entrants?.[1]);
    if (!entrantName || entrantName === 'TBD' || entrantName === 'BYE') return;
    await postTournament('score', { matchId, entrant: entrantName, roundDelta, preserveActiveMatch: true }, {
        failure: 'Error updating rounds'
    });
}

export async function setRoundDirect(matchId, entrantIdx, roundVal) {
    if (!tournamentData) return;
    const m = (tournamentData.matches || []).find(x => x.id === matchId);
    if (!m) return;
    const entrantName = entrantIdx === 1 ? (m.entrant1?.name || m.entrants?.[0]) : (m.entrant2?.name || m.entrants?.[1]);
    if (!entrantName || entrantName === 'TBD' || entrantName === 'BYE') return;
    const rounds = Math.max(0, parseInt(roundVal, 10) || 0);
    await postTournament('score', { matchId, entrant: entrantName, rounds, preserveActiveMatch: true }, {
        failure: 'Error setting rounds'
    });
}

export async function updateEntrantMeta(matchId, entrantIdx, field, val) {
    const payload = { matchId, preserveActiveMatch: true };
    if (field === 'tag') {
        if (entrantIdx === 1) payload.entrant1Tag = val;
        else payload.entrant2Tag = val;
    } else if (field === 'color') {
        if (entrantIdx === 1) payload.entrant1Color = val;
        else payload.entrant2Color = val;
    }
    await postTournament('score', payload, {
        failure: 'Error updating entrant details'
    });
}

export async function saveMatchNote(matchId, note) {
    await postTournament('score', { matchId, matchDetails: (note || '').trim(), preserveActiveMatch: true }, {
        success: 'Station / Match note saved',
        failure: 'Error saving match note',
        render: false
    });
}

export async function resetMatchScore(matchId) {
    await postTournament('reset-match', { matchId }, {
        success: 'Match score reset to 0-0',
        failure: 'Error resetting match'
    });
}

export async function recordDraw(matchId) {
    await postTournament('advance', { matchId, winner: 'DRAW' }, {
        success: 'Recorded tie / draw',
        failure: 'Error recording draw'
    });
}

export async function advanceMatch(matchId) {
    if (!tournamentData) return;
    const m = (tournamentData.matches || []).find(x => x.id === matchId);
    if (!m) return;
    const e1 = m.entrant1?.name || m.entrants?.[0];
    const e2 = m.entrant2?.name || m.entrants?.[1];
    const s1 = m.entrant1?.score ?? 0;
    const s2 = m.entrant2?.score ?? 0;
    let winner = m.winner;
    if (!winner) {
        if (s1 > s2) winner = e1;
        else if (s2 > s1) winner = e2;
        else {
            winner = await window.StreamPulse.choose('Select Winner', `Scores are tied (${s1}-${s2}). Who advances?`, [
                { label: e1, value: e1 },
                { label: e2, value: e2 }
            ]);
            if (!winner) return;
        }
    }
    await postTournament('advance', { matchId, winner }, {
        success: `Advanced: ${winner}`,
        failure: 'Error advancing match'
    });
}

export async function rollbackMatch(matchId) {
    if (!await window.StreamPulse.confirm('Roll Back Match', 'Undo this match advancement and roll back any downstream matches?', { danger: true, confirmText: 'Roll Back' })) return;
    await postTournament('rollback', { matchId }, {
        success: 'Match rolled back',
        failure: 'Error rolling back match'
    });
}

export async function quickStartSampleBracket(count = 8) {
    const entrants = [
        'Daigo [Ken]', 'Tokido [Akuma]', 'MenaRD [Blanka]', 'Punk [Cammy]',
        'AngryBird [Ken]', 'Leffen [Chun-Li]', 'Nephew [Juri]', 'SonicFox [JP]'
    ].slice(0, count);
    await postTournament('create', {
        title: 'Championship Showdown',
        format: 'single',
        entrants,
        scoringType: 'bestOf',
        bestOf: 3,
        roundsBestOf: 3,
        targetScore: 2,
        progressionMode: 'manual'
    }, {
        success: '8-Player bracket started!',
        failure: 'Error starting bracket'
    });
}
