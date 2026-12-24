export function createCreditCueFollower({ renderer, getProjectId = () => '', onError = console.error, transformProject = project => project, onProgram = () => {} }) {
    let program = null, latest = null, sequence = -1, generation = 0, destroyed = false;
    async function apply(snapshot) {
        if (destroyed || snapshot.mode !== 'presentation') return;
        const projectId = getProjectId();
        if (projectId && snapshot.projectId && snapshot.projectId !== projectId) {
            renderer.applyCueSnapshot({ ...snapshot, cueId: '', playing: false }, null);
            return;
        }
        if (snapshot.seq < sequence) return;
        sequence = snapshot.seq; latest = snapshot;
        if (!snapshot.cueId) { renderer.applyCueSnapshot(snapshot, program); return; }
        if (program?.programRevision === snapshot.programRevision && program.project?.id === snapshot.projectId) {
            renderer.applyCueSnapshot(snapshot, program); return;
        }
        const request = ++generation;
        try {
            const response = await fetch(`/api/credit-suite/cues/program?project=${encodeURIComponent(snapshot.projectId)}`, { cache: 'no-store' });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Could not load the captured live presentation');
            if (destroyed || request !== generation) return;
            program = { ...data, project: data.project ? transformProject(data.project) : null, outgoingProject: data.outgoingProject ? transformProject(data.outgoingProject) : null };
            if (program.project) onProgram(program.project);
            if (latest?.cueId && program.project && program.programRevision === latest.programRevision) renderer.applyCueSnapshot(latest, program);
        } catch (error) { onError(error); }
    }
    return {
        apply,
        async refresh() {
            sequence = -1;
            try {
                const response = await fetch('/api/credit-suite/cues/status', { cache: 'no-store' });
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || 'Could not reconnect to live presentation');
                if (data.transport?.mode === 'presentation') await apply(data.transport);
                else renderer.applyCueSnapshot({ cueId: '', playing: false }, null);
            } catch (error) { onError(error); }
        },
        destroy() { destroyed = true; generation++; program = latest = null; }
    };
}
