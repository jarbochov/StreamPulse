import { createCreditSuiteRenderer } from './credit-suite-renderer.js';

export function createCreditGraphicLayers({ mount, getProjectId, getCanvas, getVariables, getNativeStatus, resolveVariable, transformProject, onProjectsChange, onError, muteOutput = false }) {
    const entries = new Map();
    let sequence = -1, destroyed = false;

    function remove(id) {
        const entry = entries.get(id);
        if (!entry) return;
        entries.delete(id);
        entry.renderer.destroy();
        entry.host.remove();
        onProjectsChange();
    }
    function resize(entry) {
        const canvas = getCanvas(), source = entry.project?.canvas;
        if (!canvas || !source) return;
        const scale = Math.min(canvas.width / source.width, canvas.height / source.height);
        entry.host.style.width = `${source.width}px`;
        entry.host.style.height = `${source.height}px`;
        entry.host.style.transform = `translate(-50%, -50%) scale(${scale})`;
    }
    async function applyLayer(layer) {
        const id = layer.id, snapshot = layer.transport;
        if (!snapshot.cueId || (getProjectId() && getProjectId() !== snapshot.projectId)) { remove(id); return; }
        let entry = entries.get(id);
        if (entry && entry.generation !== layer.generation) { remove(id); entry = null; }
        if (!entry) {
            const host = document.createElement('div');
            host.className = 'cs-output-layer';
            mount.append(host);
            const renderer = createCreditSuiteRenderer(host, {
                interactive: false, variables: getVariables(), getNativeStatus, resolveVariable, muteOutput,
                bgOverride: layer.background === 'transparent' ? 'transparent' : ''
            });
            entry = { host, renderer, generation: layer.generation, project: null, revision: -1, request: 0, latest: null };
            entries.set(id, entry);
        }
        entry.latest = snapshot;
        entry.host.style.zIndex = layer.placement === 'below' ? '-1' : '1';
        if (entry.revision === snapshot.programRevision && entry.project?.id === snapshot.projectId) {
            entry.renderer.applyCueSnapshot(snapshot, entry.program);
            return;
        }
        const request = ++entry.request;
        try {
            const response = await fetch(`/api/credit-suite/cues/layers/program?layer=${encodeURIComponent(id)}`, { cache: 'no-store' });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Could not load live graphics layer');
            if (destroyed || entries.get(id) !== entry || request !== entry.request) return;
            if (!data.project || data.programRevision !== entry.latest.programRevision || data.project.id !== entry.latest.projectId) return;
            entry.project = transformProject(data.project);
            entry.program = { ...data, project: entry.project, outgoingProject: data.outgoingProject ? transformProject(data.outgoingProject) : null };
            entry.revision = data.programRevision;
            entry.renderer.setProject(entry.project, { variables: getVariables() });
            entry.renderer.applyCueSnapshot(entry.latest, entry.program);
            resize(entry);
            onProjectsChange();
        } catch (error) { onError(error); }
    }
    return {
        apply(state) {
            if (destroyed || state.mode !== 'presentation-layers' || state.seq < sequence) return;
            sequence = state.seq;
            const active = new Set((state.layers || []).map(layer => layer.id));
            for (const id of entries.keys()) if (!active.has(id)) remove(id);
            (state.layers || []).forEach(applyLayer);
        },
        async refresh() {
            sequence = -1;
            try {
                const response = await fetch('/api/credit-suite/cues/layers', { cache: 'no-store' });
                const state = await response.json();
                if (!response.ok) throw new Error(state.error || 'Could not reconnect to graphics layers');
                this.apply(state);
            } catch (error) { onError(error); }
        },
        projects: () => [...entries.values()].map(entry => entry.project).filter(Boolean),
        setVariables(values) { entries.forEach(entry => entry.renderer.setVariables(values)); },
        handleNativeEvent(type, data) { entries.forEach(entry => entry.renderer.handleNativeEvent(type, data)); },
        resize() { entries.forEach(resize); },
        pause() { entries.forEach(entry => entry.renderer.pause()); },
        destroy() { destroyed = true; [...entries.keys()].forEach(remove); }
    };
}
