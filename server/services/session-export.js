'use strict';

const { computeSessionSegments } = require('./session-segments');

function escHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function formatDuration(ms) {
    const mins = Math.round(Math.max(0, Number(ms) || 0) / 60000);
    return mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`;
}

function formatMoney(n) {
    return `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatClock(ts) {
    if (!Number.isFinite(ts)) return '';
    return new Date(ts).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function csvCell(value) {
    const str = String(value ?? '');
    return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function parseAmount(item) {
    if (typeof item?.amountValue === 'number' && Number.isFinite(item.amountValue)) return item.amountValue;
    const raw = item?.amount;
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (typeof raw === 'string') {
        const parsed = parseFloat(raw.replace(/[^0-9.-]/g, ''));
        if (Number.isFinite(parsed)) return parsed;
    }
    return 0;
}

function friendlySessionLabel(sessionName) {
    if (!sessionName || sessionName === '__current__.json' || sessionName === 'current') {
        return 'Current Session';
    }
    const match = String(sessionName).match(/(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})/);
    if (match) {
        const d = new Date(`${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:00`);
        if (!Number.isNaN(d.getTime())) {
            return `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} - ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
        }
    }
    return String(sessionName).replace(/\.json$/i, '');
}

function buildSessionSummary(data, logEntries = [], { sessionName = '__current__.json', isCurrent = false } = {}) {
    const label = friendlySessionLabel(sessionName);
    const { segments, categorySegments } = computeSessionSegments(data, logEntries, { isCurrent });
    const samples = Array.isArray(data?.viewerStats?.samples) ? data.viewerStats.samples : [];
    const liveSamples = samples.filter(s => s?.live !== false && Number.isFinite(Number(s?.count)));
    const peakViewers = liveSamples.length
        ? Math.max(...liveSamples.map(s => Number(s.count)))
        : (Number(data?.viewerStats?.peak) || 0);
    const avgViewers = liveSamples.length
        ? Math.round(liveSamples.reduce((sum, s) => sum + Number(s.count), 0) / liveSamples.length)
        : (Number(data?.viewerStats?.average) || 0);

    const donations = Array.isArray(data?.donations) ? data.donations : [];
    const donationsTotal = Math.round(donations.reduce((sum, d) => sum + parseAmount(d), 0) * 100) / 100;
    const bitsList = Array.isArray(data?.bits) ? data.bits : [];
    const bitsTotal = bitsList.reduce((sum, b) => sum + Math.round(parseAmount(b)), 0);
    const subsCount = (data?.subscribers || []).length;
    const giftSubsCount = (data?.giftSubs || []).reduce((sum, g) => sum + Math.max(1, Number(g?.count) || 1), 0);
    const followersCount = (data?.followers || []).length;
    const raids = Array.isArray(data?.raids) ? data.raids : [];
    const raidViewers = raids.reduce((sum, r) => sum + Math.max(0, Number(r?.viewers) || 0), 0);

    const totalDurationMs = segments.length
        ? segments.reduce((sum, s) => sum + s.durationMs, 0)
        : (() => {
            const start = Date.parse(data?.viewerStats?.streamStartedAt || data?.startedAt || '');
            const end = Date.parse(data?.viewerStats?.streamEndedAt || data?.lastUpdated || '');
            return Number.isFinite(start) && Number.isFinite(end) && end > start ? end - start : 0;
        })();

    const topChatters = Object.entries(data?.chatters || {})
        .map(([name, info]) => ({ name, messages: Number(info?.messageCount) || 0 }))
        .filter(c => c.messages > 0)
        .sort((a, b) => b.messages - a.messages || a.name.localeCompare(b.name))
        .slice(0, 10);

    return {
        session: sessionName,
        label,
        generatedAt: new Date().toISOString(),
        totals: {
            durationMs: totalDurationMs,
            duration: formatDuration(totalDurationMs),
            messages: Number(data?.messageCount) || logEntries.filter(e => !e.event && !e.donation).length,
            uniqueChatters: Object.keys(data?.chatters || {}).length,
            peakViewers,
            avgViewers,
            donationsCount: donations.length,
            donationsTotal,
            cheersCount: bitsList.length,
            bitsTotal,
            subsCount,
            giftSubsCount,
            followersCount,
            raidsCount: raids.length,
            raidViewers
        },
        segments,
        categorySegments,
        donations: donations.map(d => ({
            timestamp: Number(d?.timestamp) || Date.parse(d?.time || d?.at || '') || null,
            user: d?.chatname || d?.user || 'Anonymous',
            amount: parseAmount(d),
            label: d?.amount || formatMoney(parseAmount(d)),
            source: d?.source || ''
        })),
        topChatters
    };
}

function buildSessionSummaryMarkdown(summary) {
    const t = summary.totals;
    const lines = [
        `# Session Summary — ${summary.label}`,
        '',
        '## Overview',
        '',
        '| Metric | Value |',
        '|---|---|',
        `| Duration | ${t.duration} |`,
        `| Chat Messages | ${t.messages.toLocaleString('en-US')} |`,
        `| Unique Chatters | ${t.uniqueChatters.toLocaleString('en-US')} |`,
        `| Peak / Avg Viewers | ${t.peakViewers.toLocaleString('en-US')} / ${t.avgViewers.toLocaleString('en-US')} |`,
        `| Donations | ${formatMoney(t.donationsTotal)} (${t.donationsCount}) |`,
        `| Bits | ${t.bitsTotal.toLocaleString('en-US')} (${t.cheersCount} cheers) |`,
        `| Subs / Gift Subs | ${t.subsCount} / ${t.giftSubsCount} |`,
        `| Followers | ${t.followersCount.toLocaleString('en-US')} |`,
        `| Raids | ${t.raidsCount} (${t.raidViewers.toLocaleString('en-US')} viewers) |`
    ];

    if (summary.segments.length) {
        lines.push('', '## Segment Breakdown (Chronological)', '');
        lines.push('| Segment | Time | Duration | Peak / Avg Viewers | Chat (Chatters) | Donations | Bits | Subs (+Gifts) | Follows / Raids |');
        lines.push('|---|---|---|---|---|---|---|---|---|');
        for (const s of summary.segments) {
            const name = s.title ? `${s.category} — ${s.title}` : s.category;
            const time = `${formatClock(s.startTs)} – ${formatClock(s.endTs)}`;
            const viewers = s.peakViewers != null ? `${s.peakViewers} / ${s.avgViewers}` : '—';
            const chat = `${s.messages} (${s.uniqueChatters}, ${s.messagesPerMin}/m)`;
            const donos = s.donationsCount ? `${formatMoney(s.donationsTotal)} (${s.donationsCount})` : '—';
            const bits = s.cheersCount ? `${s.bitsTotal} (${s.cheersCount})` : '—';
            const subs = (s.subsCount + s.giftSubsCount) ? `${s.subsCount}${s.giftSubsCount ? ` (+${s.giftSubsCount})` : ''}` : '—';
            const fr = [s.followersCount ? `${s.followersCount}f` : '', s.raidsCount ? `${s.raidsCount}r` : ''].filter(Boolean).join(' / ') || '—';
            lines.push(`| ${name.replace(/\|/g, '\\|')} | ${time} | ${formatDuration(s.durationMs)} | ${viewers} | ${chat} | ${donos} | ${bits} | ${subs} | ${fr} |`);
        }
    }

    if (summary.categorySegments.length && summary.categorySegments.length !== summary.segments.length) {
        lines.push('', '## Totals by Category', '');
        lines.push('| Category | Segments | Duration | Peak / Avg Viewers | Chat (Chatters) | Donations | Bits | Subs (+Gifts) |');
        lines.push('|---|---|---|---|---|---|---|---|');
        for (const c of summary.categorySegments) {
            const viewers = c.peakViewers != null ? `${c.peakViewers} / ${c.avgViewers}` : '—';
            const chat = `${c.messages} (${c.uniqueChatters})`;
            const donos = c.donationsCount ? `${formatMoney(c.donationsTotal)} (${c.donationsCount})` : '—';
            const bits = c.cheersCount ? `${c.bitsTotal} (${c.cheersCount})` : '—';
            const subs = (c.subsCount + c.giftSubsCount) ? `${c.subsCount}${c.giftSubsCount ? ` (+${c.giftSubsCount})` : ''}` : '—';
            lines.push(`| ${c.category.replace(/\|/g, '\\|')} | ${c.segmentCount} | ${formatDuration(c.durationMs)} | ${viewers} | ${chat} | ${donos} | ${bits} | ${subs} |`);
        }
    }

    if (summary.donations.length) {
        lines.push('', `## Donations (${formatMoney(t.donationsTotal)} total)`, '');
        lines.push('| Time | Donor | Amount | Source |');
        lines.push('|---|---|---|---|');
        for (const d of summary.donations) {
            lines.push(`| ${formatClock(d.timestamp)} | ${String(d.user).replace(/\|/g, '\\|')} | ${formatMoney(d.amount)} | ${d.source || '—'} |`);
        }
    }

    if (summary.topChatters.length) {
        lines.push('', '## Top Chatters', '');
        lines.push('| Rank | Chatter | Messages |');
        lines.push('|---|---|---|');
        summary.topChatters.forEach((c, idx) => {
            lines.push(`| #${idx + 1} | ${String(c.name).replace(/\|/g, '\\|')} | ${c.messages.toLocaleString('en-US')} |`);
        });
    }

    return `${lines.join('\n')}\n`;
}

function buildSessionSummaryCsv(summary) {
    const t = summary.totals;
    const rows = [
        ['Session Summary', summary.label],
        ['Duration', t.duration],
        ['Messages', t.messages],
        ['Unique Chatters', t.uniqueChatters],
        ['Peak Viewers', t.peakViewers],
        ['Avg Viewers', t.avgViewers],
        ['Donations Count', t.donationsCount],
        ['Donations Total', t.donationsTotal.toFixed(2)],
        ['Bits Total', t.bitsTotal],
        ['Subs', t.subsCount],
        ['Gift Subs', t.giftSubsCount],
        ['Followers', t.followersCount],
        ['Raids', t.raidsCount],
        [],
        ['Segment', 'Title', 'Start', 'End', 'Duration (min)', 'Peak Viewers', 'Avg Viewers', 'Messages', 'Unique Chatters', 'Msgs/Min', 'Donations Count', 'Donations Total', 'Cheers', 'Bits', 'Subs', 'Gift Subs', 'Followers', 'Raids', 'Raid Viewers']
    ];
    for (const s of summary.segments) {
        rows.push([
            s.category,
            s.title,
            formatClock(s.startTs),
            formatClock(s.endTs),
            Math.round(s.durationMs / 60000),
            s.peakViewers ?? '',
            s.avgViewers ?? '',
            s.messages,
            s.uniqueChatters,
            s.messagesPerMin,
            s.donationsCount,
            s.donationsTotal.toFixed(2),
            s.cheersCount,
            s.bitsTotal,
            s.subsCount,
            s.giftSubsCount,
            s.followersCount,
            s.raidsCount,
            s.raidViewers
        ]);
    }
    return `\uFEFF${rows.map(r => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

function buildSessionSummaryHtml(summary) {
    const t = summary.totals;
    const statCards = [
        ['Duration', t.duration],
        ['Messages', t.messages.toLocaleString('en-US')],
        ['Chatters', t.uniqueChatters.toLocaleString('en-US')],
        ['Peak / Avg Viewers', `${t.peakViewers.toLocaleString('en-US')} / ${t.avgViewers.toLocaleString('en-US')}`],
        ['Donations', `${formatMoney(t.donationsTotal)} (${t.donationsCount})`],
        ['Bits', `${t.bitsTotal.toLocaleString('en-US')} (${t.cheersCount})`],
        ['Subs / Gifts', `${t.subsCount} / ${t.giftSubsCount}`],
        ['Follows / Raids', `${t.followersCount} / ${t.raidsCount}`]
    ];

    const segRows = summary.segments.map(s => `
        <tr>
            <td><strong>${escHtml(s.category)}</strong>${s.title ? `<div class="sub">${escHtml(s.title)}</div>` : ''}<div class="sub">${escHtml(formatClock(s.startTs))} – ${escHtml(formatClock(s.endTs))}</div></td>
            <td>${escHtml(formatDuration(s.durationMs))}</td>
            <td>${s.peakViewers != null ? `${s.peakViewers} / ${s.avgViewers}` : '—'}</td>
            <td>${s.messages.toLocaleString('en-US')}<div class="sub">${s.uniqueChatters} chatters · ${s.messagesPerMin}/m</div></td>
            <td class="${s.donationsCount ? 'money' : ''}">${s.donationsCount ? `${formatMoney(s.donationsTotal)} (${s.donationsCount})` : '—'}</td>
            <td>${s.cheersCount ? `${s.bitsTotal.toLocaleString('en-US')} (${s.cheersCount})` : '—'}</td>
            <td>${(s.subsCount + s.giftSubsCount) ? `${s.subsCount}${s.giftSubsCount ? ` (+${s.giftSubsCount})` : ''}` : '—'}</td>
            <td>${[s.followersCount ? `${s.followersCount}f` : '', s.raidsCount ? `${s.raidsCount}r` : ''].filter(Boolean).join(' / ') || '—'}</td>
        </tr>`).join('');

    const donoRows = summary.donations.map(d => `
        <tr>
            <td>${escHtml(formatClock(d.timestamp))}</td>
            <td>${escHtml(d.user)}</td>
            <td class="money">${escHtml(formatMoney(d.amount))}</td>
            <td>${escHtml(d.source || '—')}</td>
        </tr>`).join('');

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Session Summary — ${escHtml(summary.label)}</title>
<style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; color: #111827; margin: 0; padding: 24px; font-size: 12px; line-height: 1.45; }
    h1 { font-size: 20px; margin: 0 0 4px; }
    .meta { color: #6b7280; font-size: 11px; margin-bottom: 16px; }
    h2 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em; color: #374151; margin: 18px 0 8px; border-bottom: 1px solid #e5e7eb; padding-bottom: 4px; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
    .card { border: 1px solid #e5e7eb; border-radius: 6px; padding: 8px 10px; background: #f9fafb; }
    .card b { display: block; font-size: 14px; color: #111827; font-variant-numeric: tabular-nums; }
    .card span { font-size: 10px; color: #6b7280; text-transform: uppercase; letter-spacing: 0.04em; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-variant-numeric: tabular-nums; }
    th { text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; color: #6b7280; padding: 6px 8px; border-bottom: 1px solid #d1d5db; background: #f9fafb; }
    td { padding: 6px 8px; border-bottom: 1px solid #e5e7eb; vertical-align: top; }
    .sub { font-size: 10px; color: #6b7280; margin-top: 2px; }
    .money { color: #15803d; font-weight: 600; }
</style>
</head>
<body>
    <h1>Session Summary — ${escHtml(summary.label)}</h1>
    <div class="meta">Generated by StreamPulse on ${escHtml(new Date(summary.generatedAt).toLocaleString('en-US'))}</div>
    <div class="grid">${statCards.map(([k, v]) => `<div class="card"><b>${escHtml(v)}</b><span>${escHtml(k)}</span></div>`).join('')}</div>
    ${summary.segments.length ? `<h2>Segment Breakdown</h2><table><thead><tr><th>Segment</th><th>Duration</th><th>Viewers</th><th>Chat</th><th>Donations</th><th>Bits</th><th>Subs</th><th>Follows / Raids</th></tr></thead><tbody>${segRows}</tbody></table>` : ''}
    ${summary.donations.length ? `<h2>Donations (${escHtml(formatMoney(t.donationsTotal))})</h2><table><thead><tr><th>Time</th><th>Donor</th><th>Amount</th><th>Source</th></tr></thead><tbody>${donoRows}</tbody></table>` : ''}
</body>
</html>`;
}

module.exports = {
    friendlySessionLabel,
    buildSessionSummary,
    buildSessionSummaryMarkdown,
    buildSessionSummaryCsv,
    buildSessionSummaryHtml
};
