function escHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function safeColor(color, fallback = '#3b82f6') {
    const s = String(color || '').trim();
    return /^#[0-9a-f]{3,8}$/i.test(s) ? s : fallback;
}

function formatDateTime(iso) {
    if (!iso) return new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
}

function cellFontSizePx(label, gridSize) {
    const len = String(label || '').trim().length;
    const base = gridSize <= 3 ? 13 : gridSize === 4 ? 11.5 : 10.5;
    if (len <= 20) return base;
    if (len <= 38) return +(base * 0.9).toFixed(1);
    if (len <= 60) return +(base * 0.8).toFixed(1);
    if (len <= 88) return +(base * 0.72).toFixed(1);
    return +(base * 0.65).toFixed(1);
}

function buildBingoResultsPdfHtml(snapshot) {
    const title = snapshot.title || snapshot.pack?.name || 'Multiplayer Bingo Results';
    const pack = snapshot.pack || { name: 'Bingo', size: 5, claimMode: 'independent', headerText: 'BINGO', prompts: [] };
    const size = Number(pack.size) || 5;
    const cards = Array.isArray(snapshot.cards) ? snapshot.cards : [];
    const standings = Array.isArray(snapshot.standings) ? snapshot.standings : [];
    const rankById = new Map(standings.map((s, idx) => [s.id, idx + 1]));
    const winners = standings.filter(s => s.bingoCount > 0);
    const calledSet = new Set(Array.isArray(snapshot.calledPrompts) ? snapshot.calledPrompts.map(Number) : []);
    const prompts = Array.isArray(pack.prompts) ? pack.prompts : [];
    const dateLabel = formatDateTime(snapshot.finalizedAt || snapshot.exportedAt);
    const rulesLabel = `${size}×${size} · ${pack.claimMode === 'lockout' ? 'Lockout' : 'Independent'}${snapshot.fourCorners ? ' · Four Corners' : ''}`;
    const isFinalized = Boolean(snapshot.finalizedAt);

    const checkSvg = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
    const trophySvg = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>';

    const winnerHtml = winners.length
        ? `<div class="winner-box">
            <div class="winner-label">${trophySvg}<span>${winners.length > 1 ? 'Winners' : 'Winner'}</span></div>
            <div class="winner-chips">
                ${winners.map(w => `
                    <span class="winner-chip">
                        <span class="dot" style="background:${safeColor(w.color)};"></span>
                        <strong>${escHtml(w.name)}</strong>
                        <span class="chip-meta">BINGO${w.bingoCount > 1 ? ` ×${w.bingoCount}` : ''} · ${w.stampedCount}/${w.total}</span>
                    </span>
                `).join('')}
            </div>
        </div>`
        : (standings.length
            ? `<div class="winner-box is-neutral">
                <div class="winner-label"><span>Score Leader</span></div>
                <div class="winner-chips">
                    <span class="winner-chip">
                        <span class="dot" style="background:${safeColor(standings[0].color)};"></span>
                        <strong>${escHtml(standings[0].name)}</strong>
                        <span class="chip-meta">${standings[0].stampedCount}/${standings[0].total} squares</span>
                    </span>
                </div>
            </div>`
            : '');

    const standingsRows = standings.length
        ? standings.map((s, idx) => `
            <tr class="${s.bingoCount > 0 ? 'row-win' : ''}">
                <td class="col-rank">#${idx + 1}</td>
                <td>
                    <span class="player-cell">
                        <span class="dot" style="background:${safeColor(s.color)};"></span>
                        <span class="player-name">${escHtml(s.name)}</span>
                    </span>
                </td>
                <td class="col-bingo">${s.bingoCount > 0 ? `<span class="badge-win">BINGO${s.bingoCount > 1 ? ` ×${s.bingoCount}` : ''}</span>` : '<span class="muted">—</span>'}</td>
                <td class="col-score">${s.stampedCount} / ${s.total}</td>
            </tr>
        `).join('')
        : '<tr><td colspan="4" class="empty-cell">No players in this game.</td></tr>';

    const calledList = calledSet.size
        ? prompts.map((text, idx) => ({ idx, text, called: calledSet.has(idx) })).filter(p => p.called)
        : [];
    const calledSectionHtml = calledList.length
        ? `<section class="section-block">
            <h2 class="section-title">Called Prompts (${calledList.length} / ${prompts.length})</h2>
            <div class="prompts-grid">
                ${calledList.map(p => `<div class="prompt-item"><span class="prompt-check">${checkSvg}</span><span>${escHtml(p.text)}</span></div>`).join('')}
            </div>
        </section>`
        : (prompts.length
            ? `<section class="section-block">
                <h2 class="section-title">Prompt Pack (${prompts.length} prompts)</h2>
                <div class="prompts-grid">
                    ${prompts.map((text, idx) => `<div class="prompt-item"><span class="prompt-num">${idx + 1}.</span><span>${escHtml(text)}</span></div>`).join('')}
                </div>
            </section>`
            : '');

    // Sort cards by standings order so winners appear first in the PDF
    const orderedCards = [...cards].sort((a, b) => (rankById.get(a.id) || 999) - (rankById.get(b.id) || 999));

    const headerLetters = String(pack.headerText || '').replace(/\s+/g, '');
    const useLetterHeader = headerLetters.length === size;

    const cardPagesHtml = orderedCards.map(card => {
        const col = safeColor(card.color);
        const rank = rankById.get(card.id) || 0;
        const cells = Array.isArray(card.cells) ? card.cells : [];
        const headerRowHtml = pack.headerText
            ? (useLetterHeader
                ? `<div class="bingo-letters" style="grid-template-columns:repeat(${size}, minmax(0, 1fr));">
                    ${[...headerLetters].map(ch => `<div class="bingo-letter">${escHtml(ch.toUpperCase())}</div>`).join('')}
                </div>`
                : `<div class="bingo-banner-head">${escHtml(pack.headerText)}</div>`)
            : '';

        return `
        <section class="card-page">
            <div class="card-header" style="border-left:5px solid ${col};">
                <div class="card-header-left">
                    <span class="dot dot-lg" style="background:${col};"></span>
                    <div>
                        <div class="card-player-name">${escHtml(card.name)}</div>
                        <div class="card-meta">${escHtml(title)} · ${escHtml(rulesLabel)}</div>
                    </div>
                </div>
                <div class="card-header-right">
                    ${rank ? `<span class="badge-neutral">Rank #${rank}</span>` : ''}
                    ${card.bingoCount > 0 ? `<span class="badge-win">BINGO${card.bingoCount > 1 ? ` ×${card.bingoCount}` : ''}</span>` : ''}
                    <span class="badge-neutral">${card.stampedCount} / ${card.total} Stamped</span>
                </div>
            </div>
            <div class="board-frame">
                ${headerRowHtml}
                <div class="bingo-grid" style="grid-template-columns:repeat(${size}, minmax(0, 1fr));">
                    ${cells.map(cell => {
                        const fs = cellFontSizePx(cell.label, size);
                        const classes = [
                            'bingo-cell',
                            cell.stamped ? 'is-stamped' : '',
                            cell.winning ? 'is-winning' : '',
                            cell.isFree ? 'is-free' : '',
                            cell.lockedByOther ? 'is-locked-other' : ''
                        ].filter(Boolean).join(' ');
                        const cellStyle = cell.winning
                            ? 'background:#dcfce7;border-color:#16a34a;color:#052e16;'
                            : cell.stamped
                                ? `background:${col}22;border-color:${col};color:#0f172a;`
                                : '';
                        return `
                        <div class="${classes}" style="${cellStyle}">
                            ${cell.isFree ? '<span class="cell-free-tag">FREE</span>' : ''}
                            <span class="cell-text" style="font-size:${fs}px;">${escHtml(cell.label)}</span>
                            ${cell.stamped ? `<span class="cell-mark" style="background:${cell.winning ? '#16a34a' : col};">${checkSvg}</span>` : ''}
                        </div>`;
                    }).join('')}
                </div>
            </div>
        </section>`;
    }).join('');

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>${escHtml(title)} — Bingo Results</title>
<style>
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    color: #0f172a;
    background: #ffffff;
    font-size: 12px;
    line-height: 1.4;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
}
.report-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    padding-bottom: 14px;
    border-bottom: 2px solid #0f172a;
    margin-bottom: 16px;
}
.report-title {
    font-size: 22px;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: #0f172a;
}
.report-sub {
    margin-top: 4px;
    font-size: 12px;
    color: #475569;
}
.status-pill {
    display: inline-block;
    padding: 4px 10px;
    border-radius: 999px;
    font-size: 10.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    background: #e0f2fe;
    color: #0369a1;
    border: 1px solid #bae6fd;
    white-space: nowrap;
}
.status-pill.is-final {
    background: #dcfce7;
    color: #15803d;
    border-color: #86efac;
}
.winner-box {
    background: #f0fdf4;
    border: 1.5px solid #86efac;
    border-radius: 10px;
    padding: 12px 14px;
    margin-bottom: 16px;
}
.winner-box.is-neutral {
    background: #f8fafc;
    border-color: #cbd5e1;
}
.winner-label {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #15803d;
    margin-bottom: 8px;
}
.winner-box.is-neutral .winner-label {
    color: #475569;
}
.winner-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}
.winner-chip {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    background: #ffffff;
    border: 1px solid #cbd5e1;
    border-radius: 999px;
    padding: 5px 12px;
    font-size: 12.5px;
}
.chip-meta {
    font-size: 11px;
    color: #475569;
    font-weight: 600;
}
.section-block {
    margin-bottom: 18px;
}
.section-title {
    font-size: 11.5px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #475569;
    margin-bottom: 8px;
}
table.standings {
    width: 100%;
    border-collapse: collapse;
    border: 1px solid #cbd5e1;
    border-radius: 8px;
    overflow: hidden;
}
table.standings th {
    text-align: left;
    font-size: 10.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #475569;
    background: #f8fafc;
    padding: 8px 10px;
    border-bottom: 1px solid #cbd5e1;
}
table.standings td {
    padding: 8px 10px;
    border-bottom: 1px solid #e2e8f0;
    font-size: 12.5px;
}
table.standings tr:last-child td { border-bottom: none; }
table.standings tr.row-win td { background: #f0fdf4; }
.col-rank { width: 52px; font-weight: 800; color: #475569; }
.col-bingo { width: 120px; }
.col-score { width: 100px; text-align: right; font-weight: 700; font-variant-numeric: tabular-nums; }
th.col-score { text-align: right; }
.player-cell { display: inline-flex; align-items: center; gap: 8px; }
.player-name { font-weight: 700; color: #0f172a; }
.dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; flex: none; }
.dot-lg { width: 14px; height: 14px; }
.badge-win {
    display: inline-block;
    padding: 2px 8px;
    border-radius: 999px;
    background: #16a34a;
    color: #ffffff;
    font-size: 10.5px;
    font-weight: 800;
    letter-spacing: 0.04em;
}
.badge-neutral {
    display: inline-block;
    padding: 3px 9px;
    border-radius: 999px;
    background: #f1f5f9;
    border: 1px solid #cbd5e1;
    color: #334155;
    font-size: 11px;
    font-weight: 700;
}
.muted { color: #94a3b8; }
.empty-cell { text-align: center; color: #64748b; padding: 16px; }
.prompts-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 5px 14px;
}
.prompt-item {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    font-size: 11px;
    color: #334155;
    padding: 3px 0;
    border-bottom: 1px dotted #e2e8f0;
}
.prompt-check {
    color: #16a34a;
    flex: none;
    margin-top: 1px;
}
.prompt-num {
    color: #64748b;
    font-weight: 700;
    flex: none;
    min-width: 18px;
}
.card-page {
    break-before: page;
    page-break-before: always;
    break-inside: avoid;
    page-break-inside: avoid;
}
.card-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 14px;
    background: #f8fafc;
    border: 1px solid #cbd5e1;
    border-radius: 10px;
    margin-bottom: 14px;
}
.card-header-left {
    display: flex;
    align-items: center;
    gap: 10px;
}
.card-player-name {
    font-size: 18px;
    font-weight: 800;
    color: #0f172a;
    line-height: 1.2;
}
.card-meta {
    font-size: 11px;
    color: #64748b;
    margin-top: 2px;
}
.card-header-right {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
}
.board-frame {
    border: 1.5px solid #cbd5e1;
    border-radius: 12px;
    padding: 12px;
    background: #ffffff;
}
.bingo-letters {
    display: grid;
    gap: 8px;
    margin-bottom: 8px;
}
.bingo-letter {
    text-align: center;
    font-size: 15px;
    font-weight: 900;
    letter-spacing: 0.08em;
    padding: 6px 0;
    border-radius: 7px;
    background: #0f172a;
    color: #ffffff;
}
.bingo-banner-head {
    text-align: center;
    font-size: 14px;
    font-weight: 800;
    letter-spacing: 0.06em;
    padding: 7px 12px;
    border-radius: 7px;
    background: #0f172a;
    color: #ffffff;
    margin-bottom: 10px;
}
.bingo-grid {
    display: grid;
    gap: 8px;
}
.bingo-cell {
    position: relative;
    aspect-ratio: 1 / 1;
    border: 1.5px solid #cbd5e1;
    border-radius: 8px;
    background: #f8fafc;
    padding: 8px 6px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    overflow: hidden;
}
.bingo-cell.is-free {
    border-style: dashed;
}
.bingo-cell.is-winning {
    box-shadow: inset 0 0 0 1.5px #16a34a;
}
.bingo-cell.is-locked-other {
    opacity: 0.45;
}
.cell-free-tag {
    position: absolute;
    top: 4px;
    left: 5px;
    font-size: 8px;
    font-weight: 800;
    letter-spacing: 0.06em;
    color: #475569;
    background: rgba(255, 255, 255, 0.85);
    padding: 1px 4px;
    border-radius: 4px;
}
.cell-text {
    font-weight: 600;
    line-height: 1.18;
    overflow-wrap: break-word;
    word-break: break-word;
    max-width: 100%;
}
.cell-mark {
    position: absolute;
    top: 4px;
    right: 4px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    color: #ffffff;
    display: inline-flex;
    align-items: center;
    justify-content: center;
}
</style>
</head>
<body>
    <header class="report-header">
        <div>
            <h1 class="report-title">${escHtml(title)}</h1>
            <div class="report-sub">${escHtml(rulesLabel)} · ${cards.length} player${cards.length === 1 ? '' : 's'} · ${escHtml(dateLabel)}</div>
        </div>
        <span class="status-pill${isFinalized ? ' is-final' : ''}">${isFinalized ? 'Finalized' : 'Live Snapshot'}</span>
    </header>
    ${winnerHtml}
    <section class="section-block">
        <h2 class="section-title">Final Standings</h2>
        <table class="standings">
            <thead>
                <tr>
                    <th class="col-rank">Rank</th>
                    <th>Player</th>
                    <th class="col-bingo">Result</th>
                    <th class="col-score">Stamped</th>
                </tr>
            </thead>
            <tbody>${standingsRows}</tbody>
        </table>
    </section>
    ${calledSectionHtml}
    ${cardPagesHtml}
</body>
</html>`;
}

module.exports = {
    buildBingoResultsPdfHtml
};
