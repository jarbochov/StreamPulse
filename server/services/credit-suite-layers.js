'use strict';

const { createCreditCueTransport } = require('./credit-suite-cues');

function createCreditGraphicLayers({ getProject, getRevision, captureProject, onChange = () => {} }) {
    const layers = new Map();
    let seq = 0, generation = 0;
    const snapshot = () => ({
        mode: 'presentation-layers', seq,
        layers: [...layers.values()].map(layer => ({
            id: layer.id, placement: layer.placement, background: layer.background, includeBed: layer.includeBed,
            generation: layer.generation, transport: layer.transport.snapshot()
        }))
    });
    const emit = () => { seq++; onChange(snapshot()); };
    const idFor = value => {
        const id = String(value || '').trim();
        if (!id || id.length > 64 || /[\u0000-\u001f]/.test(id)) {
            throw Object.assign(new Error('Enter a layer name of 1 to 64 characters.'), { statusCode: 400 });
        }
        return id;
    };
    function control(action, params = {}) {
        const id = idFor(params.layer);
        let layer = layers.get(id);
        if (action === 'clear') {
            if (!layer) throw Object.assign(new Error('Layer not found.'), { statusCode: 404 });
            layer.transport.dispose();
            layers.delete(id);
            emit();
            return snapshot();
        }
        if (action === 'placement') {
            if (!layer) throw Object.assign(new Error('Layer not found.'), { statusCode: 404 });
            if (!['above', 'below'].includes(params.placement)) throw Object.assign(new Error('Placement must be above or below the main cue.'), { statusCode: 400 });
            layer.placement = params.placement;
            emit();
            return snapshot();
        }
        if (!layer) {
            if (action !== 'take') throw Object.assign(new Error('Layer not found.'), { statusCode: 404 });
            if (layers.size >= 16) throw Object.assign(new Error('At most 16 graphics layers can be on air.'), { statusCode: 409 });
            if (!['above', 'below'].includes(params.placement)) throw Object.assign(new Error('Choose whether the layer is above or below the main cue.'), { statusCode: 400 });
            const background = params.background || 'transparent';
            if (!['transparent', 'project'].includes(background)) throw Object.assign(new Error('Background must be transparent or project.'), { statusCode: 400 });
            const includeBed = params.includeBed === true || params.includeBed === 'true' || params.includeBed === '1';
            layer = { id, placement: params.placement, background, includeBed, generation: ++generation, transport: null };
            layer.transport = createCreditCueTransport({
                getProject, getRevision, captureProject,
                onChange: state => {
                    if (layers.get(id) !== layer) return;
                    if (!state.cueId) { layers.delete(id); layer.transport.dispose(); }
                    emit();
                }
            });
            layers.set(id, layer);
            try { layer.transport.control(action, params); }
            catch (error) { layers.delete(id); layer.transport.dispose(); throw error; }
        } else {
            layer.transport.control(action, { ...params, projectId: params.projectId || layer.transport.snapshot().projectId });
        }
        return snapshot();
    }
    function clearAll() {
        if (!layers.size) return;
        layers.forEach(layer => layer.transport.dispose());
        layers.clear();
        emit();
    }
    return {
        control, snapshot, clearAll,
        getProgram(id) {
            const layer = layers.get(idFor(id)), program = layer?.transport.getProgram();
            if (program && !layer.includeBed) {
                for (const project of [program.project, program.outgoingProject].filter(Boolean)) {
                    for (const track of project.tracks) track.clips = track.clips.filter(clip => clip.cueMedia?.scope !== 'bed');
                }
            }
            return program || null;
        },
        clearProject(id) {
            let changed = false;
            for (const [key, layer] of layers) if (layer.transport.snapshot().projectId === id) {
                layer.transport.dispose(); layers.delete(key); changed = true;
            }
            if (changed) emit();
        },
        dispose() { layers.forEach(layer => layer.transport.dispose()); layers.clear(); }
    };
}

module.exports = { createCreditGraphicLayers };
