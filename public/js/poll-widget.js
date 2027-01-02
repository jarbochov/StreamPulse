(function (root) {
    const number = (value, fallback, min, max) => {
        const n = Number(value);
        return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
    };
    const color = (value, fallback) => typeof value === 'string' && value.trim() ? value.slice(0, 80) : fallback;

    function settings(input = {}) {
        if (!input || typeof input !== 'object') input = {};
        return {
            source: ['auto', 'chat', 'subathon'].includes(input.source) ? input.source : 'auto',
            accent: color(input.accent, '#a78bfa'),
            winnerColor: color(input.winnerColor, '#4ade80'),
            trackColor: color(input.trackColor, 'rgba(255,255,255,0.14)'),
            showVotes: input.showVotes !== false,
            showPercent: input.showPercent !== false,
            showTimer: input.showTimer !== false,
            showTotal: input.showTotal !== false,
            showNumbers: input.showNumbers !== false,
            showHowToVote: input.showHowToVote !== false,
            howToVoteText: typeof input.howToVoteText === 'string' ? input.howToVoteText.slice(0, 140) : '',
            barHeight: number(input.barHeight ?? 0, 0, 0, 48),
            resultsSeconds: number(input.resultsSeconds ?? 15, 15, 0, 300),
            previewMode: ['auto', 'sample', 'live'].includes(input.previewMode) ? input.previewMode : 'auto',
            sampleChoices: Math.round(number(input.sampleChoices ?? 3, 3, 2, 5)),
            sampleState: ['active', 'completed', 'tie', 'zero'].includes(input.sampleState) ? input.sampleState : 'active'
        };
    }

    function sample(input = {}, now = Date.now()) {
        const cfg = settings(input);
        const titles = ['Explore the ruins', 'Follow the river', 'Visit the village', 'Climb the tower', 'Take the forest path'];
        return {
            id: 'preview-poll', title: 'Where should we go next?',
            status: cfg.sampleState === 'active' ? 'ACTIVE' : 'COMPLETED',
            duration: 120, startedAt: new Date(now - 45000).toISOString(), endedAt: new Date(now).toISOString(),
            choices: titles.slice(0, cfg.sampleChoices).map((title, i) => ({
                id: `choice-${i}`, title,
                votes: cfg.sampleState === 'zero' ? 0 : cfg.sampleState === 'tie' && i < 2 ? 12 : [18, 12, 8, 4, 2][i]
            }))
        };
    }

    function isTwitchPoll(poll) {
        if (!poll || typeof poll !== 'object') return false;
        if (poll.source === 'twitch') return true;
        if (poll.source === 'streampulse') return false;
        return Array.isArray(poll.choices) && poll.choices.some(c => c && (
            'channel_points_votes' in c || 'channelPointsVotes' in c || 'bits_votes' in c || 'bitsVotes' in c
        ));
    }

    function isSubathonPoll(poll) {
        return Boolean(poll && typeof poll === 'object' && poll.source === 'subathon');
    }

    function resolvePoll(liveStatus, input = {}, now = Date.now()) {
        if (!liveStatus || typeof liveStatus !== 'object') return null;
        const cfg = settings(input);
        const chatPoll = liveStatus.poll || null;
        const subPoll = liveStatus.subathon?.poll || null;
        if (cfg.source === 'chat') return chatPoll;
        if (cfg.source === 'subathon') return subPoll;
        const isLiveOrRecent = (poll) => {
            if (!poll || !Array.isArray(poll.choices) || poll.choices.length < 2) return false;
            if (poll.status === 'ACTIVE') return true;
            const end = Date.parse(poll.endedAt);
            return ['COMPLETED', 'TERMINATED', 'ARCHIVED'].includes(poll.status)
                && cfg.resultsSeconds > 0 && Number.isFinite(end) && now < end + cfg.resultsSeconds * 1000;
        };
        if (subPoll && subPoll.status === 'ACTIVE') return subPoll;
        if (chatPoll && chatPoll.status === 'ACTIVE') return chatPoll;
        if (isLiveOrRecent(subPoll)) return subPoll;
        return chatPoll;
    }

    function formatVotingHint(poll, cfg) {
        if (isTwitchPoll(poll)) return '';
        const custom = String(cfg?.howToVoteText || '').trim();
        if (custom) return custom;
        if (isSubathonPoll(poll)) {
            return String(poll.subathonHint || '').trim();
        }
        const pollSettings = poll?.settings || {};
        const numbers = (pollSettings.numberVoting ?? poll?.numberVoting) !== false;
        const keywords = Boolean(pollSettings.keywordVoting ?? poll?.keywordVoting);
        const count = Array.isArray(poll?.choices) ? poll.choices.length : 0;
        const parts = [];
        if (numbers && count) parts.push(`1–${count}`);
        parts.push('!vote <number>');
        if (keywords) {
            let kw = '';
            for (const choice of poll?.choices || []) {
                const tokens = String(choice?.title || '').trim().split(/\s+/)
                    .map(w => w.toLowerCase().replace(/[^a-z0-9]/g, ''));
                kw = tokens.find(t => t.length >= 3 && !/^\d+$/.test(t)) || '';
                if (kw) break;
            }
            parts.push(kw ? `a keyword (e.g. ${kw})` : 'a title keyword');
        }
        return `Vote in chat: type ${parts.join(' or ')}`;
    }

    // Provider-neutral display model: only question, choices, counts, status, and timing are needed.
    function model(poll, input = {}, { preview = false, now = Date.now() } = {}) {
        const cfg = settings(input);
        const end = Date.parse(poll?.endedAt);
        const available = poll && Array.isArray(poll.choices) && poll.choices.length >= 2
            && poll.choices.slice(0, 10).every(choice => choice && typeof choice === 'object')
            && (poll.status === 'ACTIVE' || (['COMPLETED', 'TERMINATED', 'ARCHIVED'].includes(poll.status)
                && cfg.resultsSeconds > 0 && Number.isFinite(end) && now < end + cfg.resultsSeconds * 1000));
        const isSample = preview && (cfg.previewMode === 'sample' || (cfg.previewMode === 'auto' && !available));
        if (isSample) poll = sample(cfg, now);
        else if (!available) return null;
        const active = poll.status === 'ACTIVE';
        const ended = ['COMPLETED', 'TERMINATED', 'ARCHIVED'].includes(poll.status);
        const choices = poll.choices.slice(0, 10).map((choice, i) => ({
            id: String(choice.id ?? i), title: String(choice.title || ''),
            votes: Number(number(choice.votes, 0, 0, Number.MAX_SAFE_INTEGER).toFixed(2)),
            codeLabel: String(choice.codeLabel || ''),
            currencyText: String(choice.currencyText || ''),
            color: typeof choice.color === 'string' && choice.color.trim() ? choice.color.trim() : ''
        }));
        const total = choices.reduce((sum, choice) => sum + choice.votes, 0);
        const max = Math.max(...choices.map(choice => choice.votes));
        const tied = max > 0 && choices.filter(choice => choice.votes === max).length > 1;
        const isBlind = Boolean(poll.blind && active);
        const duration = number(poll.duration, 0, 0, 86400);
        const start = Date.parse(poll.startedAt);
        const remaining = active && Number.isFinite(start) ? Math.max(0, Math.ceil(duration - (now - start) / 1000)) : 0;
        const twitchPoll = !isSample && isTwitchPoll(poll);
        const subathonPoll = !isSample && isSubathonPoll(poll);
        return {
            title: String(poll.title || 'Poll'), active, total: Number(total.toFixed(2)), remaining, timed: duration > 0, sample: isSample, blind: isBlind,
            isTwitch: twitchPoll,
            isSubathon: subathonPoll,
            displayMode: subathonPoll ? (poll.displayMode || 'both') : 'votes',
            showCodes: subathonPoll ? poll.showCodes !== false : false,
            celebration: poll.settings?.celebration,
            votingHint: active && cfg.showHowToVote && !twitchPoll ? formatVotingHint(poll, cfg) : '',
            label: isBlind ? 'Blind Voting' : active ? (duration === 0 || remaining > 0 ? 'Live' : 'Closing') : !max ? 'No votes' : tied ? 'Tie' : 'Results',
            choices: choices.map(choice => ({
                ...choice, percent: isBlind ? 0 : (total ? choice.votes / total * 100 : 0),
                winner: ended && max > 0 && choice.votes === max
            }))
        };
    }

    function styles() {
        if (document.getElementById('sp-poll-styles')) return;
        const css = document.createElement('style');
        css.id = 'sp-poll-styles';
        css.textContent = `
            .sp-poll-unavailable{visibility:hidden!important}
            .sp-poll{width:100%;height:100%;container:sp-poll / size;overflow:hidden}
            .sp-poll-content{box-sizing:border-box;width:100%;height:100%;display:flex;flex-direction:column;gap:clamp(2px,2cqh,8px);padding:clamp(3px,2cqw,16px)}
            .sp-poll-header{display:flex;align-items:center;gap:8px;min-width:0;flex:none;font-size:calc(min(calc(var(--poll-size)*1.16),11cqh)*var(--poll-fit,1));line-height:1.15}
            .sp-poll-title{flex:1;min-width:0;overflow-wrap:anywhere;font-weight:700}
            .sp-poll-timer{flex:none;font-variant-numeric:tabular-nums;opacity:.8}
            .sp-poll [hidden]{display:none!important}
            .sp-poll-choices{display:flex;flex-direction:column;flex:1;min-height:0;gap:clamp(1px,1.6cqh,4px)}
            .sp-poll-choice{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:center;gap:clamp(1px,.8cqh,2px);font-size:calc(min(var(--poll-size),calc(40cqh / var(--poll-count)))*var(--poll-fit,1));line-height:1.05}
            .sp-poll-label{display:flex;align-items:center;gap:6px;min-width:0;min-height:0}
            .sp-poll-num{flex:none;display:inline-flex;align-items:center;justify-content:center;min-width:1.45em;height:1.45em;padding:0 .25em;border-radius:4px;background:var(--poll-track);font-size:.82em;font-weight:700;font-variant-numeric:tabular-nums;line-height:1}
            .sp-poll-choice[data-winner=true] .sp-poll-num{background:var(--poll-winner);color:#000}
            .sp-poll-name{flex:1;min-width:0;overflow-wrap:anywhere}
            .sp-poll-metric{flex:none;font-variant-numeric:tabular-nums;opacity:.8}
            .sp-poll-track{height:var(--poll-bar-height,clamp(6px,4cqh,14px));flex-shrink:0;overflow:hidden;border-radius:999px;background:var(--poll-track)}
            .sp-poll-fill{height:100%;background:var(--poll-accent);border-radius:inherit;transition:width .25s ease}
            .sp-poll-choice[data-winner=true] .sp-poll-name{color:var(--poll-winner);font-weight:700}
            .sp-poll-choice[data-winner=true] .sp-poll-fill{background:var(--poll-winner)}
            .sp-poll-hint{flex:none;font-size:calc(min(calc(var(--poll-size)*.82),8.5cqh)*var(--poll-fit,1));line-height:1.15;opacity:.88;overflow-wrap:anywhere;padding:clamp(2px,.8cqh,4px) clamp(5px,1.2cqw,8px);border-radius:5px;background:var(--poll-track)}
            .sp-poll-footer{flex:none;font-size:calc(min(calc(var(--poll-size)*.8),8cqh)*var(--poll-fit,1));line-height:1.1;opacity:.7;overflow-wrap:anywhere}
            @container sp-poll (max-width:260px){.sp-poll-label{gap:4px}.sp-poll-header{gap:4px}}
            @media(prefers-reduced-motion:reduce){.sp-poll-fill{transition:none}}
        `;
        document.head.appendChild(css);
    }

    function render(node, element, poll, options = {}) {
        styles();
        const cfg = settings(element.poll);
        const data = model(poll, cfg, options);
        // Page transitions reset inline visibility, so use a class to keep unavailable panels hidden.
        node.classList.toggle('sp-poll-unavailable', !data && !options.preview);
        let record = node._pollWidget;
        if (!record || record.host.parentNode !== node) {
            const make = (cls, parent) => {
                const el = document.createElement('div');
                el.className = cls;
                parent.appendChild(el);
                return el;
            };
            const host = make('sp-poll', node);
            const content = make('sp-poll-content', host);
            const header = make('sp-poll-header', content);
            const title = make('sp-poll-title', header);
            const timer = make('sp-poll-timer', header);
            const choices = make('sp-poll-choices', content);
            const hint = make('sp-poll-hint', content);
            const footer = make('sp-poll-footer', content);
            record = node._pollWidget = { host, content, title, timer, choices, hint, footer, rows: [], make };
        }
        const signature = JSON.stringify([data, cfg, element.style?.fontSize, element.width, element.height]);
        if (record.signature === signature) return;
        record.signature = signature;
        const { host, content, title, timer, choices, hint, footer, rows, make } = record;
        host.style.setProperty('--poll-size', `${number(element.style?.fontSize, 12, 6, 400) * Math.min((Number(element.width) || 400) / 400, (Number(element.height) || 150) / 150)}px`);
        host.style.setProperty('--poll-accent', cfg.accent);
        host.style.setProperty('--poll-winner', cfg.winnerColor);
        host.style.setProperty('--poll-track', cfg.trackColor);
        host.style.setProperty('--poll-count', data?.choices.length || 2);
        if (cfg.barHeight > 0) host.style.setProperty('--poll-bar-height', `${cfg.barHeight}px`);
        else host.style.removeProperty('--poll-bar-height');
        const text = (el, value) => { if (el.textContent !== value) el.textContent = value; };
        text(title, data?.title || 'No current poll');
        title.title = title.textContent;
        timer.hidden = !data?.active || !data.timed || !cfg.showTimer;
        text(timer, data ? `${Math.floor(data.remaining / 60)}:${String(data.remaining % 60).padStart(2, '0')}` : '');
        choices.hidden = !data;
        content.dataset.sample = String(!!data?.sample);
        const count = data?.choices.length || 0;
        while (rows.length > count) rows.pop().row.remove();
        while (rows.length < count) {
            const row = make('sp-poll-choice', choices);
            const label = make('sp-poll-label', row);
            const num = make('sp-poll-num', label);
            const name = make('sp-poll-name', label);
            const metric = make('sp-poll-metric', label);
            const track = make('sp-poll-track', row);
            track.setAttribute('role', 'progressbar');
            track.setAttribute('aria-valuemin', '0');
            track.setAttribute('aria-valuemax', '100');
            const fill = make('sp-poll-fill', track);
            rows.push({ row, num, name, metric, track, fill });
        }
        (data?.choices || []).forEach((choice, i) => {
            const r = rows[i];
            r.row.dataset.winner = String(choice.winner);
            const hasSubCode = data.isSubathon && data.showCodes && choice.codeLabel;
            r.num.hidden = hasSubCode ? false : (!cfg.showNumbers || Boolean(data.isTwitch));
            text(r.num, hasSubCode ? choice.codeLabel : String(i + 1));
            text(r.name, choice.title);
            r.name.title = choice.title;
            const metrics = [];
            if (data.blind) {
                metrics.push('??');
            } else {
                if (data.isSubathon) {
                    if (data.displayMode === 'currency') {
                        metrics.push(choice.currencyText || '$0');
                    } else if (data.displayMode === 'both') {
                        if (cfg.showVotes) metrics.push(`${choice.votes}`);
                        if (choice.currencyText && choice.currencyText !== '$0') metrics.push(choice.currencyText);
                    } else if (cfg.showVotes) {
                        metrics.push(String(choice.votes));
                    }
                } else if (cfg.showVotes) {
                    metrics.push(String(choice.votes));
                }
                if (cfg.showPercent) metrics.push(`${Math.round(choice.percent)}%`);
            }
            text(r.metric, metrics.join(' · '));
            r.metric.hidden = !metrics.length;
            r.fill.style.width = data.blind ? '0%' : `${choice.percent}%`;
            if (data.isSubathon && choice.color && !choice.winner) r.fill.style.background = choice.color;
            else r.fill.style.removeProperty('background');
            r.track.setAttribute('aria-label', choice.title);
            r.track.setAttribute('aria-valuenow', String(Math.round(choice.percent)));
        });
        hint.hidden = !data?.active || !cfg.showHowToVote || !data.votingHint;
        text(hint, data?.votingHint || '');
        text(footer, data
            ? [data.sample ? 'Sample' : '', data.label, cfg.showTotal ? `${data.total} votes` : ''].filter(Boolean).join(' · ')
            : 'Start a stream poll, or select sample data in Poll preview.');

        const fitSig = JSON.stringify([
            data?.title,
            (data?.choices || []).map(c => c.title),
            data?.votingHint,
            cfg.showNumbers,
            cfg.showHowToVote,
            cfg.barHeight,
            element.style?.fontSize,
            element.width,
            element.height
        ]);
        if (record.fitSig !== fitSig) {
            record.fitSig = fitSig;
            fitPollContent(host, content, rows);
        }

        if (data && !data.active && !data.sample && data.choices.some(c => c.winner)) {
            const celebrationKey = `${poll.id}-${poll.endedAt}`;
            if (record.lastCelebration !== celebrationKey) {
                record.lastCelebration = celebrationKey;
                triggerCelebration(node, data.celebration || cfg.celebration);
            }
        }
    }

    function fitPollContent(host, content, rows) {
        if (!host || !content) return;
        host.style.setProperty('--poll-fit', '1');
        const h = host.clientHeight;
        const w = host.clientWidth;
        if (!h || !w) return;
        const overflows = () => content.scrollHeight > h + 1
            || content.scrollWidth > w + 1
            || rows.some(r => r.row.scrollHeight > r.row.clientHeight + 1);
        if (!overflows()) return;
        let lo = 0.35;
        let hi = 1.0;
        for (let i = 0; i < 7; i++) {
            const mid = (lo + hi) / 2;
            host.style.setProperty('--poll-fit', mid.toFixed(3));
            if (overflows()) hi = mid;
            else lo = mid;
        }
        host.style.setProperty('--poll-fit', lo.toFixed(3));
    }

    function triggerCelebration(node, celebration = {}) {
        if (!node || !celebration) return;
        try {
            if (celebration.sound) {
                const volNum = Number(celebration.volume);
                const volume = Math.max(0, Math.min(1, (Number.isFinite(volNum) ? volNum : 75) / 100));
                if (volume > 0) {
                    const soundUrl = celebration.sound === '/audio/fanfare.mp3' ? '/sounds/celebration/fanfare_steel.mp3' : celebration.sound;
                    const audio = new Audio(soundUrl);
                    audio.volume = volume;
                    audio.play().catch(() => {});
                }
            }
        } catch {}

        if (celebration.confetti !== false && typeof window !== 'undefined' && !document.hidden) {
            try {
                if (node._pollConfettiRaf) {
                    cancelAnimationFrame(node._pollConfettiRaf);
                    node._pollConfettiRaf = 0;
                }
                let canvas = node.querySelector('.sp-poll-confetti');
                if (!canvas) {
                    canvas = document.createElement('canvas');
                    canvas.className = 'sp-poll-confetti';
                    canvas.style.cssText = 'position:absolute;inset:0;pointer-events:none;width:100%;height:100%;z-index:10;';
                    if (window.getComputedStyle(node).position === 'static') node.style.position = 'relative';
                    node.appendChild(canvas);
                }
                canvas.width = node.offsetWidth || 300;
                canvas.height = node.offsetHeight || 150;
                const ctx = canvas.getContext('2d');
                if (ctx) {
                    const colors = ['#f43f5e', '#ec4899', '#a855f7', '#3b82f6', '#10b981', '#fbbf24'];
                    const particles = [];
                    for (let i = 0; i < 40; i++) {
                        particles.push({
                            x: canvas.width / 2, y: canvas.height * 0.8,
                            vx: (Math.random() - 0.5) * 8, vy: -Math.random() * 6 - 3,
                            color: colors[Math.floor(Math.random() * colors.length)],
                            size: Math.random() * 4 + 3, alpha: 1
                        });
                    }
                    let frame = 0;
                    function anim() {
                        if (frame++ > 60 || !particles.length || !node.isConnected || document.hidden) {
                            node._pollConfettiRaf = 0;
                            ctx.clearRect(0, 0, canvas.width, canvas.height);
                            return;
                        }
                        ctx.clearRect(0, 0, canvas.width, canvas.height);
                        for (let i = particles.length - 1; i >= 0; i--) {
                            const p = particles[i];
                            p.x += p.vx; p.y += p.vy; p.vy += 0.2; p.alpha -= 0.016;
                            if (p.alpha <= 0) { particles.splice(i, 1); continue; }
                            ctx.globalAlpha = p.alpha;
                            ctx.fillStyle = p.color;
                            ctx.fillRect(p.x, p.y, p.size, p.size * 0.6);
                        }
                        node._pollConfettiRaf = requestAnimationFrame(anim);
                    }
                    anim();
                }
            } catch {}
        }
    }

    const api = { settings, sample, model, render, resolvePoll };
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.PollWidget = api;
})(typeof window !== 'undefined' ? window : globalThis);
