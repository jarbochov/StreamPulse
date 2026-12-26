'use strict';

function createCreditMediaAuthority({ getProjectId, onEnded }) {
    const sources = new Map();
    let owner = null;

    function refresh(force = null) {
        const projectId = getProjectId();
        const eligible = [...sources.entries()].filter(([, source]) =>
            source.visible && (!source.projectId || source.projectId === projectId));
        const next = eligible.find(([, source]) => source.kind === 'output')?.[0]
            || eligible.find(([, source]) => source.kind === 'monitor')?.[0] || null;
        const previous = owner;
        owner = next;
        if (previous === next && !force) return;
        for (const [socket, source] of sources) {
            const active = socket === owner;
            if (socket !== force && socket !== previous && socket !== owner && source.notified) continue;
            source.notified = true;
            if (socket.readyState === 1) {
                try { socket.send(JSON.stringify({ type: 'credit-suite-media-authority', data: { active } })); } catch {}
            }
        }
    }

    function register(socket, data) {
        if (!data || !['output', 'monitor'].includes(data.kind)) return;
        if (!sources.has(socket) && sources.size >= 128) return;
        sources.set(socket, {
            kind: data.kind,
            projectId: typeof data.projectId === 'string' ? data.projectId.slice(0, 64) : '',
            visible: data.visible === true,
            notified: false
        });
        refresh(socket);
    }

    return {
        register,
        refresh,
        remove(socket) { if (sources.delete(socket)) refresh(); },
        ended(socket, data) { if (socket === owner) onEnded(data || {}); },
        hasSources: () => sources.size > 0,
        dispose() { sources.clear(); owner = null; }
    };
}

module.exports = { createCreditMediaAuthority };
