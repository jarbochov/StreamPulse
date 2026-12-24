(function () {
    function format(poll) {
        const settings = poll?.settings || {};
        const numbers = (settings.numberVoting ?? poll?.numberVoting) !== false;
        const keywords = Boolean(settings.keywordVoting ?? poll?.keywordVoting);
        const count = Array.isArray(poll?.choices) ? poll.choices.length : 0;
        const parts = [];
        if (numbers && count) parts.push(`<code>1</code>–<code>${count}</code>`);
        parts.push('<code>!vote &lt;number&gt;</code>');
        if (keywords) {
            let sample = '';
            for (const choice of poll?.choices || []) {
                const word = String(choice.title || '').trim().split(/\s+/).find(w => w.length >= 3 && !/^\d+$/.test(w));
                sample = (word || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                if (sample) break;
            }
            parts.push(sample ? `a title keyword (e.g. <code>${sample}</code>)` : 'a title keyword');
        }
        return `Vote in chat: type ${parts.join(' or ')}`;
    }
    globalThis.PollVotingHelp = { format };
})();
