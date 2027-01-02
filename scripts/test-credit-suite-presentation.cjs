'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const engine = require('../shared/credit-suite-engine.cjs');
const { createCreditCueTransport } = require('../server/services/credit-suite-cues');
const { createCreditGraphicLayers } = require('../server/services/credit-suite-layers');
const { createCreditMediaAuthority } = require('../server/services/credit-suite-media-authority');
const { createCreditSuiteService } = require('../server/services/credit-suite');
const { createPresentationActionExecutor } = require('../server/services/presentation-actions');

function deck(overrides = {}) {
    return engine.normalizeProject({
        id: 'fictional-presentation', name: 'Fictional Presentation', mode: 'presentation',
        presentation: { transition: { type: 'slide', durationSec: 0.5 } },
        blocks: [
            { id: 'opening', type: 'composite', title: 'Opening', composite: { elements: [
                { id: 'logo', type: 'text', text: 'FICTIONAL', motion: { enter: { type: 'fade', durationSec: 0.2 } } },
                { id: 'title', type: 'text', text: 'Welcome', motion: { startMode: 'after-previous', delaySec: 0.1, enter: { type: 'slide', durationSec: 0.3 } } },
                { id: 'amount', type: 'number', text: '$1,250.00', motion: { startMode: 'build', buildIndex: 1, enter: { type: 'wipe', durationSec: 0.3 } } }
            ] } },
            { id: 'closing', type: 'featured', title: 'Thank you', cue: { advance: 'hold' } }
        ],
        ...overrides
    });
}

function transportFixture(project = deck()) {
    let ms = 100000;
    const timers = new Map(), events = [];
    let timerId = 0;
    const transport = createCreditCueTransport({
        getProject: id => !id || id === project.id ? project : null,
        getRevision: () => 1,
        now: () => ms,
        schedule: (callback, delay) => { const id = ++timerId; timers.set(id, { callback, at: ms + delay }); return id; },
        cancel: id => timers.delete(id),
        onChange: snapshot => events.push(snapshot)
    });
    const tick = seconds => {
        const target = ms + seconds * 1000;
        let count = 0;
        while (true) {
            const next = [...timers.entries()].filter(([, timer]) => timer.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
            if (!next) break;
            assert.ok(++count < 1000, 'transport must not spin scheduling immediate callbacks');
            ms = next[1].at; timers.delete(next[0]); next[1].callback();
        }
        ms = target;
    };
    return { transport, project, timers, tick, events };
}

describe('Credit Suite Presentation', () => {
    it('preserves native reveal timing in shared layer presets', () => {
        const { normalizeOverlayPresets } = require('../server/services/overlays');
        const [preset] = normalizeOverlayPresets([{ id: 'show', name: 'Show', elements: [
            { id: 'text', type: 'text', content: 'Hello', motion: { startMode: 'build', buildIndex: 2 } }
        ] }]);
        assert.equal(preset.elements[0].motion.startMode, 'build');
        assert.equal(preset.elements[0].motion.buildIndex, 2);
    });
    it('persists native slide layers and captures their reveal timing independently of legacy slides', () => {
        const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-native-slide-'));
        const service = createCreditSuiteService({ dataDir: directory });
        try {
            const project = service.upsertProject({
                id: 'native-show', name: 'Native show', mode: 'presentation',
                blocks: [{ id: 'slide', type: 'featured', title: 'Legacy title', nativeCanvas: { elements: [
                    { id: 'ticker', type: 'data-display', display: { displayId: 'fictional' }, x: 50, y: 80, width: 400, height: 100,
                        motion: { startMode: 'build', buildIndex: 2, enter: { type: 'fade', durationSec: 0.5 } } },
                    { id: 'ticker', type: 'embed', src: 'https://example.com' }
                ] } }]
            });
            const block = project.blocks[0], layers = block.nativeCanvas.elements;
            assert.throws(() => service.savePresentationCanvas(project.id, block.id, {}), /Canvas elements/);
            assert.throws(() => service.savePresentationCanvas(project.id, block.id, { elements: Array(101).fill({}) }), /Canvas elements/);
            assert.throws(() => service.savePresentationCanvas(project.id, block.id, { elements: [null] }), /Canvas elements/);
            assert.equal(service.getProject(project.id).blocks[0].nativeCanvas.elements.length, 2);
            assert.equal(block.title, 'Legacy title');
            assert.deepEqual(layers.map(item => item.id), ['ticker', 'ticker-2']);
            assert.equal(layers[0].display.displayId, 'fictional');
            assert.equal(layers[1].type, 'embed');
            assert.deepEqual(engine.cueInfo(project, block).builds, [2]);
            assert.equal(engine.evaluateCueFrame(project, block.id, 0).items.find(item => item.id === 'native:ticker').pose.visible, false);
            service.controlCue('take', { projectId: project.id, cueId: block.id });
            layers[0].display.displayId = 'changed-after-take';
            assert.equal(service.getCueProgram().project.blocks[0].nativeCanvas.elements[0].display.displayId, 'fictional');
            const reloaded = createCreditSuiteService({ dataDir: directory });
            try {
                assert.equal(reloaded.getProject(project.id).blocks[0].nativeCanvas.elements[0].display.displayId, 'fictional');
            } finally { reloaded.dispose(); }
        } finally {
            service.dispose();
            fs.rmSync(directory, { recursive: true, force: true });
        }
    });
    it('rejects guarded transport controls after the live project changes', () => {
        const first = deck(), second = deck({ id: 'other-presentation' });
        const projects = new Map([[first.id, first], [second.id, second]]);
        const transport = createCreditCueTransport({ getProject: id => projects.get(id), getRevision: () => 1 });
        try {
            assert.throws(() => transport.control('next', { projectId: first.id, requireLive: true }), /not on air/);
            transport.control('take', { projectId: first.id, cueId: 'opening' });
            transport.control('pause', { projectId: first.id, requireLive: true });
            transport.control('clear', { projectId: first.id });
            transport.control('take', { projectId: second.id, cueId: 'opening' });
            for (const action of ['next', 'pause', 'resume', 'restart', 'update', 'clear', 'build-next', 'build-previous']) {
                assert.throws(() => transport.control(action, { projectId: first.id, requireLive: true }), /not on air/);
            }
            assert.equal(transport.snapshot().projectId, second.id);
        } finally { transport.dispose(); }
    });
    it('links unconfigured layer effects to project defaults while preserving explicit overrides and clips', () => {
        const project = deck({
            presentation: { layerDefaults: { enter: { type: 'fade', durationSec: 0.8 }, exit: { type: 'zoom', durationSec: 1.2 } } },
            blocks: [{ id: 'opening', type: 'composite', composite: { elements: [
                { id: 'inherited', type: 'text' },
                { id: 'timed', type: 'text', motion: { startMode: 'build', buildIndex: 2 } },
                { id: 'override', type: 'text', motion: { enter: { type: 'none' }, exit: { type: 'fade', durationSec: 0.3 } } }
            ] } }],
            tracks: [{ id: 'above', clips: [{ id: 'clip', elementType: 'image', anchorBlockId: 'opening' }] }]
        });
        const getTracks = value => Object.fromEntries(engine.cueInfo(value, value.blocks[0]).tracks.map(track => [track.id, track]));
        let tracks = getTracks(project);
        assert.equal(tracks.inherited.motion.enter.type, 'fade');
        assert.equal(tracks.timed.motion.exit.type, 'zoom');
        assert.equal(tracks.override.motion.enter.type, 'none');
        assert.equal(tracks.override.motion.exit.durationSec, 0.3);
        assert.equal(tracks.clip.motion.enter.type, 'none');
        const entering = engine.evaluateItemTrack(tracks.inherited, 0.4);
        const exiting = engine.evaluateItemTrack(tracks.inherited, 2, {}, { exitTime: 0.6 });
        assert.ok(entering.opacity > 0 && entering.opacity < 1, 'linked entrance animates');
        assert.ok(exiting.opacity > 0 && exiting.opacity < 1, 'linked exit animates');
        const fixture = transportFixture(project);
        fixture.transport.control('take', { cueId: 'opening' });
        project.presentation.layerDefaults.enter = engine.normalizeEffect({ type: 'slide', durationSec: 0.4 });
        assert.equal(fixture.transport.getProgram().project.presentation.layerDefaults.enter.type, 'fade', 'saved edits cannot change a captured cue');
        fixture.transport.dispose();
        const roundTrip = engine.normalizeProject(JSON.parse(JSON.stringify(project)));
        tracks = getTracks(roundTrip);
        assert.equal(tracks.inherited.motion.enter.type, 'slide');
        assert.equal(tracks.timed.motion.enter.durationSec, 0.4);
        assert.equal(tracks.override.motion.enter.type, 'none');
        assert.equal(roundTrip.blocks[0].composite.elements[1].motion.enter.type, 'inherit');
    });
    it('elects one visible matching output before a monitor and hands over on disconnect', () => {
        let projectId = 'show';
        const reports = [];
        const socket = () => ({ readyState: 1, messages: [], send(value) { this.messages.push(JSON.parse(value)); } });
        const monitor = socket(), secondMonitor = socket(), output = socket(), other = socket();
        const authority = createCreditMediaAuthority({ getProjectId: () => projectId, onEnded: data => reports.push(data) });
        authority.register(monitor, { kind: 'monitor', visible: true });
        authority.register(secondMonitor, { kind: 'monitor', visible: true });
        authority.ended(secondMonitor, { id: 'ignored' });
        authority.register(other, { kind: 'output', projectId: 'other', visible: true });
        authority.register(output, { kind: 'output', projectId: 'show', visible: true });
        authority.ended(monitor, { id: 'ignored' });
        authority.ended(output, { id: 'output' });
        assert.deepEqual(reports, [{ id: 'output' }]);
        authority.register(output, { kind: 'output', projectId: 'show', visible: false });
        authority.ended(monitor, { id: 'monitor' });
        assert.equal(monitor.messages.at(-1).data.active, true);
        authority.remove(monitor);
        authority.ended(secondMonitor, { id: 'second' });
        projectId = 'other'; authority.refresh();
        authority.ended(secondMonitor, { id: 'ignored' });
        authority.ended(other, { id: 'other' });
        assert.deepEqual(reports.map(item => item.id), ['output', 'monitor', 'second', 'other']);
        authority.dispose();
    });
    it('rejects video-finished cues without an eligible selected video', () => {
        const project = deck();
        project.blocks[0].cue = engine.normalizeCue({ advance: 'media' });
        project.tracks = engine.normalizeProject({ tracks: [{ id: 'above', clips: [
            { id: 'film', elementType: 'video', anchorBlockId: 'opening' }
        ] }] }).tracks;
        const f = transportFixture(project);
        assert.throws(() => f.transport.control('take', { cueId: 'opening' }), /needs a video selected/);
        project.blocks[0].cue.mediaClipId = 'film';
        project.tracks[0].visible = false;
        assert.throws(() => f.transport.control('take', { cueId: 'opening' }), /needs a video selected/);
        project.tracks[0].visible = true;
        project.tracks[0].clips[0].anchorBlockId = 'closing';
        assert.throws(() => f.transport.control('take', { cueId: 'opening' }), /needs a video selected/);
        project.tracks[0].clips[0].anchorBlockId = 'opening';
        assert.equal(f.transport.control('take', { cueId: 'opening' }).cueId, 'opening');
        f.transport.dispose();
    });
    it('advances only for the current captured video and leaves looping videos on hold', () => {
        const project = deck();
        project.blocks[0].cue = engine.normalizeCue({ advance: 'media', mediaClipId: 'film' });
        project.tracks = engine.normalizeProject({ tracks: [{ id: 'above', layer: 'above', clips: [
            { id: 'film', elementType: 'video', anchorBlockId: 'opening', videoLoop: false, videoAutoplay: true, mediaUrl: '/film.mp4', cueMedia: { continueOnHold: true } }
        ] }] }).tracks;
        const f = transportFixture(project);
        const first = f.transport.control('take', { cueId: 'opening' });
        const signal = { projectId: project.id, cueId: 'opening', clipId: 'film', programRevision: first.programRevision };
        assert.equal(first.waitingForMedia, true);
        f.transport.mediaEnded({ ...signal, programRevision: first.programRevision - 1 });
        f.transport.mediaEnded({ ...signal, clipId: 'other' });
        assert.equal(f.transport.snapshot().cueId, 'opening');
        f.transport.control('pause');
        f.transport.mediaEnded(signal);
        assert.equal(f.transport.snapshot().cueId, 'opening');
        f.transport.control('resume');
        f.transport.mediaEnded(signal);
        f.tick(1);
        assert.equal(f.transport.snapshot().cueId, 'closing');
        project.tracks[0].clips[0].videoLoop = true;
        const loop = f.transport.control('take', { cueId: 'opening' });
        f.transport.mediaEnded({ ...signal, programRevision: loop.programRevision });
        f.tick(10);
        assert.equal(f.transport.snapshot().cueId, 'opening');
        assert.equal(f.transport.snapshot().waitingForMedia, true);
        f.transport.dispose();
    });
    it('keeps a pending wake-up when a delayed reveal is less than a millisecond away', () => {
        const project = deck();
        project.blocks[0].composite.elements = [engine.normalizeBlock({
            type: 'composite', composite: { elements: [
                { id: 'delayed', type: 'text', motion: { startMode: 'build', buildIndex: 1, delaySec: 1, enter: { type: 'fade', durationSec: 0.05 } } }
            ] }
        }).composite.elements[0]];
        const before = engine.evaluateCueFrame(project, 'opening', 1.9995, { 1: 1 });
        assert.equal(before.items[0].pose.visible, false);
        assert.equal(before.nextWakeSec, 2);
        const after = engine.evaluateCueFrame(project, 'opening', 2.025, { 1: 1 });
        assert.equal(after.items[0].pose.visible, true);
    });
    it('persists reusable layer presets with independent locks and groups', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-layer-presets-'));
        const changes = [];
        let service = createCreditSuiteService({ dataDir: dir, onChange: change => changes.push(globalThis.structuredClone(change)) });
        try {
            const preset = service.createCompositePreset({ name: 'Lower Third', composite: { elements: [
                { id: 'panel', type: 'shape', locked: true, groupId: 'lower-third', groupName: 'Lower Third' },
                { id: 'name', type: 'text', groupId: 'lower-third', groupName: 'Lower Third' }
            ] } });
            assert.equal(preset.composite.elements[0].locked, true);
            assert.equal(preset.composite.elements[1].groupId, 'lower-third');
            assert.equal(changes.at(-1).type, 'composite-preset-saved');
            assert.equal(changes.at(-1).compositePresets[0].id, preset.id);
            assert.equal('projects' in changes.at(-1), false, 'preset edits must not refresh live projects');
            assert.throws(() => service.createCompositePreset({ composite: { elements: [] } }), /between 1 and 64/);
            service.dispose();
            service = createCreditSuiteService({ dataDir: dir });
            assert.equal(service.getState().compositePresets[0].composite.elements[0].groupName, 'Lower Third');
            service.deleteCompositePreset(preset.id);
            assert.deepEqual(service.getState().compositePresets, []);
        } finally {
            service.dispose();
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
    it('advances and rewinds the actual numbered reveal groups without changing slides', () => {
        const project = deck();
        const elements = project.blocks[0].composite.elements;
        elements.forEach((element, index) => {
            element.motion = engine.normalizeItemMotion({ startMode: 'build', buildIndex: index + 1 });
        });
        const f = transportFixture(project);
        f.transport.control('take', { cueId: 'opening' });
        f.tick(1);
        const visibility = () => {
            const status = f.transport.snapshot();
            return engine.evaluateCueFrame(project, 'opening', status.timeSec, status.buildTimes).items.map(item => item.pose.visible);
        };
        assert.deepEqual(visibility(), [false, false, false]);
        f.transport.control('build-next');
        assert.deepEqual(visibility(), [true, false, false]);
        f.transport.control('build-next');
        assert.deepEqual(visibility(), [true, true, false]);
        f.transport.control('build-previous');
        assert.deepEqual(visibility(), [true, false, false]);
        f.transport.control('build-next');
        assert.deepEqual(visibility(), [true, true, false]);
        f.transport.control('build-next');
        assert.deepEqual(visibility(), [true, true, true]);
        assert.equal(f.transport.snapshot().cueId, 'opening');
        f.transport.dispose();
    });
    it('keeps graphics layers independent, bounded and captured until explicitly updated', () => {
        const project = deck(), events = [];
        project.tracks.push({ id: 'music', clips: [{ id: 'bed', cueMedia: { scope: 'bed' } }] });
        const layers = createCreditGraphicLayers({
            getProject: id => !id || id === project.id ? project : null,
            getRevision: () => 1,
            onChange: state => events.push(state)
        });
        layers.control('take', { layer: 'Photo', projectId: project.id, cueId: 'opening', placement: 'below' });
        layers.control('take', { layer: 'Name', projectId: project.id, cueId: 'closing', placement: 'above', includeBed: true });
        assert.equal(layers.snapshot().layers.length, 2);
        assert.equal(layers.getProgram('Photo').project.tracks.find(track => track.id === 'music').clips.length, 0);
        assert.equal(layers.getProgram('Name').project.tracks.find(track => track.id === 'music').clips.length, 1);
        project.blocks[0].title = 'Unsaved live change';
        assert.equal(layers.getProgram('Photo').project.blocks[0].title, 'Opening');
        layers.control('placement', { layer: 'Photo', placement: 'above' });
        assert.equal(layers.snapshot().layers[0].placement, 'above');
        assert.throws(() => layers.control('take', { layer: 'Broken', projectId: project.id, cueId: 'missing', placement: 'above' }), /Unknown or disabled/);
        assert.equal(layers.snapshot().layers.length, 2);
        const firstGeneration = layers.snapshot().layers[0].generation;
        layers.control('clear', { layer: 'Photo' });
        assert.equal(layers.snapshot().layers[0].id, 'Name');
        layers.control('take', { layer: 'Photo', projectId: project.id, cueId: 'opening', placement: 'below' });
        assert.ok(layers.snapshot().layers[1].generation > firstGeneration);
        assert.ok(events.every((event, index) => !index || event.seq > events[index - 1].seq));
        layers.clearProject(project.id);
        assert.equal(layers.snapshot().layers.length, 0);
        layers.dispose();
    });
    it('defaults legacy projects to credits and keeps manual presentation duration explicitly unknown', () => {
        assert.equal(engine.normalizeProject({}).mode, 'credits');
        const project = deck(), solved = engine.solveTimeline(project);
        assert.equal(project.blocks[0].cue.advance, 'hold');
        assert.equal(solved.totalDurationSec, null);
        assert.throws(() => engine.exportPresentationFrames(project), /export duration/);
        assert.equal(engine.normalizeProject(JSON.parse(JSON.stringify(project))).mode, 'presentation');
    });

    it('solves acyclic with/after/offset/manual item tracks and distinct effect branches', () => {
        const project = deck(), tracks = engine.cueInfo(project, project.blocks[0]).tracks;
        assert.equal(tracks[0].startSec, 0);
        assert.ok(Math.abs(tracks[1].startSec - 0.3) < 0.001);
        assert.equal(tracks[2].buildIndex, 1);
        assert.equal(engine.evaluateItemTrack(tracks[2], 100).visible, false);
        assert.equal(engine.evaluateItemTrack(tracks[2], 2.15, { 1: 2 }).visible, true);
        const poses = engine.MOTION_EFFECTS.map(([type]) => engine.evaluateEffect(engine.normalizeEffect({ type }), 0.4));
        assert.equal(new Set(poses.map(pose => JSON.stringify(pose))).size, poses.length);
        const at = engine.bezierPoint([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }, { x: 30, y: 0 }], 0.5);
        assert.deepEqual(at, { x: 15, y: 0 });
    });

    it('holds a slide without background timers, keeps its clock running and separates builds from slide advancement', () => {
        const f = transportFixture();
        f.transport.control('take', { cueId: 'opening' });
        f.tick(1);
        assert.equal(f.timers.size, 0, 'a static held slide must not schedule polling');
        f.tick(3600);
        assert.equal(f.transport.snapshot().cueId, 'opening');
        assert.equal(f.transport.snapshot().manualHold, true);
        assert.equal(f.transport.snapshot().remainingSec, null);
        assert.equal(f.transport.snapshot().playing, true);
        f.transport.control('build-next');
        assert.equal(f.transport.snapshot().buildIndex, 1);
        assert.equal(f.transport.snapshot().cueId, 'opening');
        assert.throws(() => f.transport.control('build-next'), /No more builds/);
        f.transport.control('build-previous');
        assert.equal(f.transport.snapshot().remainingBuilds, 1);
        f.transport.control('next');
        assert.equal(f.transport.snapshot().cueId, 'closing');
        f.transport.dispose();
    });

    it('pauses both clocks, preserves user pause and applies speed without time jumps', () => {
        const f = transportFixture();
        f.transport.control('take', { cueId: 'opening' }); f.tick(1.5);
        f.transport.control('pause');
        const paused = f.transport.snapshot().timeSec;
        f.tick(10);
        assert.equal(f.transport.snapshot().timeSec, paused);
        assert.equal(f.timers.size, 0);
        f.transport.control('speed', { rate: 2 });
        assert.equal(f.transport.snapshot().playing, false);
        f.transport.control('resume'); f.tick(1);
        assert.equal(f.transport.snapshot().timeSec, paused + 2);
        f.transport.dispose();
    });

    it('advances timed slides with no clients and validates manual-build timing before unattended playback', () => {
        const project = deck();
        project.blocks[0].cue.advance = 'auto'; project.blocks[0].cue.dwellSec = 2;
        const f = transportFixture(project);
        assert.throws(() => f.transport.control('take', { cueId: 'opening' }), /timing for each manual build/);
        project.blocks[0].cue.exportBuildTimes = [1];
        f.transport.control('take', { cueId: 'opening' });
        f.tick(1.6);
        assert.equal(f.transport.snapshot().buildIndex, 1);
        f.tick(1);
        assert.equal(f.transport.snapshot().cueId, 'closing');
        f.transport.dispose();
    });

    it('bounds pending takes, reverses direction, snapshots structural revisions and clears immediately', () => {
        const project = deck();
        project.blocks.push(engine.normalizeBlock({ id: 'third', type: 'featured', title: 'Third', cue: {} }));
        const f = transportFixture(project);
        f.transport.control('take', { cueId: 'opening' });
        f.transport.control('take', { cueId: 'closing' });
        f.transport.control('take', { cueId: 'third' });
        assert.equal(f.transport.snapshot().pendingCueId, 'third');
        assert.equal(f.transport.snapshot().cueId, 'opening');
        project.blocks[0].title = 'Not On Air';
        assert.equal(f.transport.getProgram().project.blocks[0].title, 'Opening');
        f.tick(0.6);
        assert.equal(f.transport.snapshot().cueId, 'third');
        f.tick(1.1);
        f.transport.control('previous');
        assert.equal(f.transport.snapshot().direction, 'backward');
        f.transport.control('clear');
        assert.equal(f.transport.snapshot().phase, 'clear');
        assert.equal(f.transport.snapshot().outgoingCueId, '');
        assert.equal(f.timers.size, 0);
    });

    it('creates non-destructive presentation copies only after explicit absolute-media mapping', () => {
        const original = deck({ mode: 'credits', tracks: [{ id: 'media', clips: [
            { id: 'music', elementType: 'audio', mediaUrl: '/music.wav', timingMode: 'timecode' },
            { id: 'logo', elementType: 'image', mediaUrl: '/logo.png', timingMode: 'timecode' }
        ] }] });
        const before = JSON.stringify(original);
        assert.equal(engine.conversionIssues(original).length, 2);
        assert.throws(() => engine.createPresentationCopy(original), /Choose cue/);
        assert.throws(() => engine.createPresentationCopy(original, { music: { mode: 'bed' }, logo: { mode: 'bed' } }), /Only audio/);
        const copy = engine.createPresentationCopy(original, { music: { mode: 'bed' }, logo: { mode: 'cue', cueId: 'opening' } });
        assert.equal(copy.mode, 'presentation');
        assert.equal(copy.tracks[0].clips[0].cueMedia.scope, 'bed');
        assert.equal(copy.tracks[0].clips[1].anchorBlockId, 'opening');
        assert.equal(JSON.stringify(original), before);
    });

    it('integrates live cue status without replacing a captured program on normal saves', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'streampulse-presentation-'));
        const service = createCreditSuiteService({ dataDir: dir });
        try {
            const project = service.upsertProject(deck(), { setActive: true });
            service.controlCue('take', { projectId: project.id, cueId: 'opening' });
            assert.equal(service.getStatus().mode, 'presentation');
            assert.equal(service.getStatus().cueId, 'opening');
            service.controlTransport('pause');
            assert.equal(service.getTransportSnapshot().phase, 'paused', 'unqualified legacy transport targets the live presentation');
            service.controlTransport('play');
            project.blocks[0].title = 'Edited Privately';
            service.upsertProject(project);
            assert.equal(service.getCueProgram().project.blocks[0].title, 'Opening');
            service.controlCue('update', { projectId: project.id });
            assert.equal(service.getCueProgram().project.blocks[0].title, 'Edited Privately');
            service.controlTransport('stop', { projectId: project.id });
            assert.equal(service.getTransportSnapshot().phase, 'clear');
        } finally {
            service.dispose();
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('schedules transparent first entrance frames, delayed emphasis and native media wakeups without polling', () => {
        const project = deck();
        let frame = engine.evaluateCueFrame(project, 'opening', 0);
        assert.equal(frame.needsAnimation, true, 'an opacity-zero entrance still needs its next frame');
        frame = engine.evaluateCueFrame(project, 'opening', 10);
        assert.equal(frame.needsAnimation, false);
        const delayed = deck({ tracks: [{ id: 'sfx', layer: 'audio', clips: [
            { id: 'sound', elementType: 'audio', mediaUrl: '/fictional.wav', timingMode: 'block', anchorBlockId: 'opening', anchorOffsetSec: 3, durationSec: 1 }
        ] }] });
        frame = engine.evaluateCueFrame(delayed, 'opening', 2);
        assert.equal(frame.activeAudio.length, 0);
        assert.equal(frame.nextWakeSec, 3);
        assert.equal(engine.evaluateCueFrame(delayed, 'opening', 3.2).activeAudio.length, 1);
        assert.equal(engine.evaluateCueFrame(delayed, 'opening', 5).activeAudio.length, 0);
    });

    it('finishes the outgoing slide before the incoming slide in live and export timing', () => {
        const project = deck();
        project.blocks[0].cue.exportDurationSec = 3;
        project.blocks[0].cue.exportBuildTimes = [1];
        project.blocks[0].composite.elements[0].motion.exit = engine.normalizeEffect({ type: 'fade', durationSec: 2, delaySec: .3 });
        project.blocks[1].cue.exportDurationSec = 4;
        const solved = engine.exportPresentationFrames(project);
        assert.ok(Math.abs(solved.segments[1].exitSec - 2.3) < 1e-9);
        assert.ok(Math.abs(solved.segments[1].entranceSec - 2.8) < 1e-9);
        const f = transportFixture(project);
        f.transport.control('take', { cueId: 'opening' }); f.tick(1);
        f.transport.control('take', { cueId: 'closing' });
        assert.equal(f.transport.snapshot().exitSec, solved.segments[1].exitSec);
        assert.equal(f.transport.snapshot().entranceSec, solved.segments[1].entranceSec);
        f.transport.dispose();
    });

    it('exports recorded repeated cues, reverse takes and rewound build checkpoints without inventing hold lengths', () => {
        const project = deck();
        project.presentation.useRecordedTake = true;
        project.presentation.recordedTake = [
            { action: 'take', cueId: 'opening', timeSec: 0 },
            { action: 'build', cueId: 'opening', timeSec: 1, buildIndex: 1 },
            { action: 'build-reset', cueId: 'opening', timeSec: 2, buildIndex: 1 },
            { action: 'take', cueId: 'closing', timeSec: 3 },
            { action: 'take', cueId: 'opening', timeSec: 5 },
            { action: 'clear', cueId: 'opening', timeSec: 8 }
        ];
        const solved = engine.exportPresentationFrames(project);
        assert.deepEqual(solved.segments.map(segment => segment.blockId), ['opening', 'closing', 'opening']);
        assert.equal(solved.totalDurationSec, 8);
        assert.equal(solved.segments[0].buildEvents[1].action, 'build-reset');
        assert.equal((engine.generateSrt(project).match(/-->/g) || []).length, 3);
        project.blocks[1].enabled = false;
        assert.throws(() => engine.exportPresentationFrames(project), /missing or disabled/);
    });

    it('keeps final non-loop path poses and rejects silently truncated conversion offsets', () => {
        const motion = engine.normalizeItemMotion({ emphasis: { type: 'path', durationSec: 1, path: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }, { x: 30, y: 0 }] } });
        const pose = engine.evaluateEmphasis(motion.emphasis, 10, 100, 100);
        assert.equal(pose.x, 30);
        const project = deck({ tracks: [{ id: 'video', clips: [{ id: 'video', startSec: 5000, elementType: 'video', mediaUrl: '/fictional.mp4' }] }] });
        assert.throws(() => engine.createPresentationCopy(project, { video: { mode: 'cue', cueId: 'opening' } }), /explicit cue offset/);
        const copy = engine.createPresentationCopy(project, { video: { mode: 'cue', cueId: 'opening', offsetSec: 6 } });
        assert.equal(copy.tracks[0].clips[0].motion.atSec, 6);
        assert.equal(copy.tracks[0].clips[0].videoStartSec, project.tracks[0].clips[0].videoStartSec);
    });

    it('records scheduled builds and preserves separate audio activations after a build rewind', () => {
        const project = deck({ tracks: [{ id: 'sfx', layer: 'audio', clips: [
            { id: 'sound', elementType: 'audio', mediaUrl: '/fictional.wav', timingMode: 'block', anchorBlockId: 'opening',
                durationSec: 10, audioFadeInSec: 0, audioFadeOutSec: 0, motion: { startMode: 'build', buildIndex: 1 } }
        ] }] });
        const f = transportFixture(project);
        f.transport.control('record-start', { projectId: project.id }); f.tick(1);
        f.transport.control('build-next'); f.tick(1);
        f.transport.control('build-previous'); f.tick(1);
        f.transport.control('build-next'); f.tick(1);
        f.transport.control('record-stop');
        project.presentation.useRecordedTake = true;
        project.presentation.recordedTake = f.transport.getRehearsal();
        const audio = engine.exportPresentationFrames(project).resolvedClips;
        assert.equal(audio.length, 2);
        assert.equal(audio[0].startSec, 1);
        assert.equal(audio[0].endSec, 2);
        assert.equal(audio[1].startSec, 3);
        assert.equal(audio[1].endSec, 4);
        assert.notEqual(audio[0].clip.id, audio[1].clip.id);
        f.transport.dispose();
        project.blocks[0].cue.advance = 'auto'; project.blocks[0].cue.dwellSec = 5; project.blocks[0].cue.exportBuildTimes = [.5];
        const automatic = transportFixture(project);
        automatic.transport.control('record-start', { projectId: project.id }); automatic.tick(1);
        automatic.transport.control('record-stop');
        assert.ok(automatic.transport.getRehearsal().some(event => event.action === 'build' && event.buildIndex === 1));
        automatic.transport.dispose();
    });

    it('sleeps between actual audio gain changes and leaves an unmodulated native music loop idle', () => {
        const project = deck({ tracks: [{ id: 'music', layer: 'audio', clips: [
            { id: 'loop', elementType: 'audio', mediaUrl: '/fictional.wav', timingMode: 'block', anchorBlockId: 'opening',
                durationSec: 4, audioLoop: true, audioFadeInSec: 0, audioFadeOutSec: 0,
                audioGainPoints: [{ timeSec: 0, volume: 100, curve: 'linear' }, { timeSec: 1, volume: 50, curve: 'hold' }] }
        ] }] });
        assert.equal(engine.evaluateCueFrame(project, 'opening', .7).needsAnimation, true);
        const flat = engine.evaluateCueFrame(project, 'opening', 2);
        assert.equal(flat.needsAnimation, false);
        assert.equal(flat.nextWakeSec, 4);
        const constant = engine.normalizeProject(project);
        constant.tracks[0].clips[0].audioGainPoints = [];
        const native = engine.evaluateCueFrame(constant, 'opening', 2);
        assert.equal(native.needsAnimation, false);
        assert.equal(native.nextWakeSec, null);
    });

    it('migrates legacy slides to native layers, persists replacesLegacy, validates native video cues, and extracts native SRT text', () => {
        const project = deck();
        const migratedComposite = engine.migrateSlideToNative(project, project.blocks[0]);
        assert.ok(migratedComposite.length >= 2);
        assert.equal(migratedComposite[0].type, 'text');
        assert.equal(migratedComposite[0].content, 'FICTIONAL');
        assert.ok(migratedComposite.some(el => el.motion?.startMode === 'build' && el.motion?.buildIndex === 1));

        const legacyTypes = [
            engine.normalizeBlock({ id: 'feat', type: 'featured', title: 'Host', subtitle: 'Alex', body: 'Welcome' }),
            engine.normalizeBlock({ id: 'roles', type: 'role-split', title: 'Crew', items: [{ role: 'Director', name: 'Jordan' }] }),
            engine.normalizeBlock({ id: 'ros', type: 'roster', title: 'Cast', names: ['Sam', 'Taylor'] }),
            engine.normalizeBlock({ id: 'med', type: 'media', title: 'Showcase', mediaUrl: '/fictional.png' }),
            engine.normalizeBlock({ id: 'div', type: 'divider', title: 'Break' })
        ];
        legacyTypes.forEach(block => {
            const converted = engine.migrateSlideToNative(project, block);
            assert.ok(converted.length >= 1, `expected layers for ${block.type}`);
        });

        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'streampulse-native-migration-'));
        const service = createCreditSuiteService({ dataDir: dir });
        try {
            const created = service.upsertProject(deck());
            const videoEl = {
                id: 'vid-1', type: 'video', name: 'Intro Video', src: '/fictional.mp4',
                x: 0, y: 0, width: 1920, height: 1080, visible: true
            };
            const textEl = {
                id: 'txt-1', type: 'text', name: 'Headline', content: 'Native Headline Text',
                x: 100, y: 100, width: 800, height: 120, visible: true,
                motion: { startMode: 'build', buildIndex: 1 }
            };
            const saved = service.savePresentationCanvas(created.id, 'opening', {
                elements: [videoEl, textEl],
                replacesLegacy: true,
                title: 'Converted Slide',
                cue: { advance: 'media', mediaClipId: 'native:vid-1', exportDurationSec: 4, exportBuildTimes: [1] }
            });
            const updatedSlide = saved.blocks.find(b => b.id === 'opening');
            assert.equal(updatedSlide.title, 'Converted Slide');
            assert.equal(updatedSlide.nativeCanvas.replacesLegacy, true);
            assert.equal(updatedSlide.cue.advance, 'media');
            assert.equal(updatedSlide.cue.mediaClipId, 'native:vid-1');

            const tracks = engine.cueInfo(saved, updatedSlide).tracks;
            assert.ok(tracks.every(t => t.id.startsWith('native:')), 'replacesLegacy must skip legacy composite tracks');
            assert.equal(engine.getBlockPlainText(updatedSlide), 'Native Headline Text');
            assert.deepEqual(engine.validateCue(saved, updatedSlide), []);

            const invalidSlide = { ...updatedSlide, cue: { ...updatedSlide.cue, mediaClipId: 'native:missing' } };
            assert.ok(engine.validateCue(saved, invalidSlide).some(msg => /video/i.test(msg)));
        } finally {
            service.dispose();
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('falls back to default durationSec when effect durationSec is 0 or empty, and broadcasts live cue media controls', async () => {
        const fadeZero = engine.normalizeEffect({ type: 'fade', durationSec: 0 });
        assert.equal(fadeZero.type, 'fade');
        assert.equal(fadeZero.durationSec, 0.6);
        assert.equal(engine.normalizeEffect({ type: 'fade', durationSec: '' }).durationSec, 0.6);
        assert.equal(engine.normalizeEffect({ type: 'fade', durationSec: 0.4 }).durationSec, 0.4);
        assert.equal(engine.normalizeEffect({ type: 'none', durationSec: 0 }).durationSec, 0);

        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'streampulse-cue-media-'));
        const service = createCreditSuiteService({ dataDir: dir });
        const broadcasts = [];
        const { createCreditCueRoutes } = require('../server/routes/credit-suite-cues');
        const handleRoute = createCreditCueRoutes({
            service,
            parseJson: async req => req.body || {},
            broadcastToOverlays: (type, data) => broadcasts.push({ type, data })
        });
        try {
            const created = service.upsertProject(deck());
            service.controlCue('take', { projectId: created.id, cueId: 'opening' });
            const res = {
                writeHead(status) { this.status = status; },
                end(payload) { this.body = JSON.parse(payload); }
            };
            const url = new URL('http://localhost:3000/api/credit-suite/cues/media');
            const handled = await handleRoute(
                { method: 'POST', body: { action: 'seek', element: 'vid-1', timeSec: 12.5 } },
                res,
                url,
                url.pathname
            );
            assert.equal(handled, true);
            assert.equal(res.status, 200);
            assert.equal(res.body.ok, true);
            assert.equal(broadcasts.length, 1);
            assert.equal(broadcasts[0].type, 'custom-overlay-video');
            assert.deepEqual(broadcasts[0].data, {
                id: `${created.id}-opening`,
                action: 'seek',
                element: 'vid-1',
                timeSec: 12.5
            });
        } finally {
            service.dispose();
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('persists deck-wide sharedLayers for all slides or specific slideIds and resolves activeSharedLayers per cue', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'streampulse-shared-layers-'));
        const service = createCreditSuiteService({ dataDir: dir });
        try {
            const created = service.upsertProject({
                ...deck({ presentation: { transition: { type: 'none' } } }),
                blocks: [
                    { id: 's1', type: 'composite', title: 'Slide 1', cue: { advance: 'hold' }, nativeCanvas: { replacesLegacy: true, elements: [] } },
                    { id: 's2', type: 'composite', title: 'Slide 2', cue: { advance: 'hold' }, nativeCanvas: { replacesLegacy: true, elements: [] } },
                    { id: 's3', type: 'composite', title: 'Slide 3', cue: { advance: 'hold' }, nativeCanvas: { replacesLegacy: true, elements: [] } },
                    { id: 's6', type: 'composite', title: 'Slide 6', cue: { advance: 'hold' }, nativeCanvas: { replacesLegacy: true, elements: [] } }
                ]
            });
            const saved = service.savePresentationCanvas(created.id, 's1', {
                elements: [{ id: 'local-1', type: 'text', content: 'Local' }],
                sharedLayers: [
                    { id: 'shared-bg', type: 'shape', shared: { scope: 'all', slideIds: [], placement: 'under' } },
                    { id: 'shared-bug', type: 'text', content: 'LIVE', shared: { scope: 'slides', slideIds: ['s1', 's2', 's6'], placement: 'over' } }
                ],
                replacesLegacy: true
            });
            assert.equal(saved.sharedLayers.length, 2);
            assert.deepEqual(engine.activeSharedLayers(saved, 's1').map(l => l.id), ['shared-bg', 'shared-bug']);
            assert.deepEqual(engine.activeSharedLayers(saved, 's2').map(l => l.id), ['shared-bg', 'shared-bug']);
            assert.deepEqual(engine.activeSharedLayers(saved, 's3').map(l => l.id), ['shared-bg']);
            assert.deepEqual(engine.activeSharedLayers(saved, 's6').map(l => l.id), ['shared-bg', 'shared-bug']);
        } finally {
            service.dispose();
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('resolves cumulative element stepStates, includes step indices in cueInfo, and persists slideTemplates', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'streampulse-steps-tpl-'));
        const service = createCreditSuiteService({ dataDir: dir });
        try {
            const created = service.upsertProject({
                ...deck({ presentation: { transition: { type: 'none' } } }),
                blocks: [{
                    id: 's1',
                    type: 'composite',
                    title: 'Keynote Slide',
                    cue: {
                        advance: 'hold',
                        notes: 'Slide speaker notes',
                        background: { mode: 'gradient', color1: '#0b1024', color2: '#1b2b52', angle: 135, paletteColors: ['#0b1024', '#1d3557', '#457b9d'] },
                        steps: [
                            { index: 1, name: 'Focus Title', notes: 'Step 1 notes', transitionMs: 360, transitionEasing: 'quint-out' },
                            { index: 2, name: 'Reveal Card', notes: 'Step 2 notes', transitionMs: 420 }
                        ]
                    },
                    nativeCanvas: {
                        replacesLegacy: true,
                        elements: [{
                            id: 'headline',
                            type: 'text',
                            morphId: 'hero-title',
                            x: 100, y: 400, width: 1000, height: 120,
                            content: 'Hello',
                            style: { fontSize: 72, color: '#ffffff', opacity: 1 },
                            stepStates: {
                                '1': { y: 180, style: { fontSize: 54, color: '#38bdf8' } },
                                '2': { x: 80, style: { opacity: 0.7 } }
                            }
                        }]
                    }
                }]
            });
            const block = created.blocks[0];
            assert.equal(block.cue.notes, 'Slide speaker notes');
            assert.equal(block.cue.background.mode, 'gradient');
            assert.deepEqual(block.cue.background.paletteColors, ['#0b1024', '#1d3557', '#457b9d']);
            const info = engine.cueInfo(created, block);
            assert.deepEqual(info.builds, [1, 2]);

            const el = block.nativeCanvas.elements[0];
            assert.equal(el.morphId, 'hero-title');
            const s0 = engine.resolveElementStepState(el, 0);
            const s1 = engine.resolveElementStepState(el, 1);
            const s2 = engine.resolveElementStepState(el, 2);
            assert.equal(s0.y, 400);
            assert.equal(s1.y, 180);
            assert.equal(s1.style.fontSize, 54);
            assert.equal(s1.style.color, '#38bdf8');
            assert.equal(s2.x, 80);
            assert.equal(s2.y, 180);
            assert.equal(s2.style.opacity, 0.7);

            const tpl = service.createSlideTemplate({
                name: 'Broadcast Opener',
                category: 'Show',
                cue: block.cue,
                elements: block.nativeCanvas.elements
            });
            assert.ok(tpl.id);
            service.dispose();
            const reloaded = createCreditSuiteService({ dataDir: dir });
            try {
                assert.equal(reloaded.listSlideTemplates().length, 1);
                assert.equal(reloaded.listSlideTemplates()[0].name, 'Broadcast Opener');
                reloaded.deleteSlideTemplate(tpl.id);
                assert.equal(reloaded.listSlideTemplates().length, 0);
            } finally {
                reloaded.dispose();
            }
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('fires direction-aware Companion, StreamPulse, and HTTP cue actions and respects arm/disarm', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'streampulse-cue-actions-'));
        const calls = [];
        const executor = createPresentationActionExecutor({
            getCompanionBaseUrl: () => 'http://127.0.0.1:8000',
            fetchImpl: async (url, opts) => {
                calls.push({ kind: 'http', url, method: opts?.method, body: opts?.body });
                return { ok: true, status: 200 };
            },
            applyObsLayout: async (layoutId) => { calls.push({ kind: 'obs-layout', layoutId }); return { ok: true }; },
            setOverlayVariant: async (overlayId, variantId) => { calls.push({ kind: 'overlay-variant', overlayId, variantId }); return { ok: true }; },
            setVariable: async (key, value, mode) => { calls.push({ kind: 'variable', key, value, mode }); return { ok: true }; }
        });
        const service = createCreditSuiteService({ dataDir: dir, actionExecutor: executor });
        try {
            const created = service.upsertProject({
                ...deck({ presentation: { transition: { type: 'none' } } }),
                blocks: [
                    {
                        id: 's1',
                        type: 'composite',
                        title: 'Slide One',
                        cue: {
                            advance: 'hold',
                            notes: 'Opening notes',
                            actions: [
                                { id: 'a1', name: 'Enter Forward Layout', type: 'obs-layout', when: 'enter-forward', config: { layoutId: 'wide-cam' } },
                                { id: 'a2', name: 'Return Back Variant', type: 'overlay-variant', when: 'return-back', config: { overlayId: 'bar', variantId: 'full' } },
                                { id: 'a3', name: 'Exit Slide One', type: 'variable', when: 'exit', config: { key: 'stage', mode: 'set', value: 'left-s1' } }
                            ],
                            steps: [{
                                index: 1,
                                name: 'Step One',
                                notes: 'Step 1 talk track',
                                actions: [
                                    { id: 'st1-fwd', name: 'Companion Fwd', type: 'companion', when: 'enter-forward', config: { location: '1/2/3', pressType: 'press' } },
                                    { id: 'st1-back', name: 'Companion Back', type: 'companion', when: 'return-back', config: { location: '1/2/0', pressType: 'press' } }
                                ]
                            }]
                        },
                        nativeCanvas: { replacesLegacy: true, elements: [] }
                    },
                    {
                        id: 's2',
                        type: 'composite',
                        title: 'Slide Two',
                        cue: {
                            advance: 'hold',
                            notes: 'Second slide notes',
                            actions: [
                                { id: 'b1', name: 'Always Webhook', type: 'http', when: 'enter-always', config: { method: 'POST', url: 'http://127.0.0.1:9999/hook', body: '{"slide":2}' } }
                            ]
                        },
                        nativeCanvas: { replacesLegacy: true, elements: [] }
                    }
                ]
            }, { setActive: true });

            // Take Slide 1 -> fires enter-forward obs-layout
            let snap = service.controlCue('take', { projectId: created.id, cueId: 's1' });
            assert.equal(snap.actionsArmed, true);
            assert.equal(snap.cueNotes, 'Opening notes');
            assert.equal(snap.upcomingActions.length, 1);
            assert.equal(snap.upcomingActions[0].label, 'Companion Fwd');
            assert.deepEqual(calls.map(c => c.kind === 'obs-layout' ? c.layoutId : c.url), ['wide-cam']);

            // Advance to Step 1 -> fires Companion 1/2/3 press
            snap = service.controlCue('build-next', { projectId: created.id });
            assert.equal(snap.stepNotes, 'Step 1 talk track');
            assert.equal(snap.activeStepName, 'Step One');
            assert.equal(calls.at(-1).url, 'http://127.0.0.1:8000/api/location/1/2/3/press');

            // Step Back from Step 1 -> fires return-back Companion 1/2/0 press!
            snap = service.controlCue('build-previous', { projectId: created.id });
            assert.equal(calls.at(-1).url, 'http://127.0.0.1:8000/api/location/1/2/0/press');

            // Next Slide (s1 -> s2) -> fires s1 exit variable + s2 enter-always webhook
            service.controlCue('next', { projectId: created.id });
            assert.ok(calls.some(c => c.kind === 'variable' && c.key === 'stage' && c.value === 'left-s1'));
            assert.ok(calls.some(c => c.url === 'http://127.0.0.1:9999/hook'));

            // Previous Slide (s2 -> s1) -> fires s1 return-back overlay-variant (NOT enter-forward wide-cam)
            const countBeforeBack = calls.length;
            service.controlCue('previous', { projectId: created.id });
            const backCalls = calls.slice(countBeforeBack);
            assert.equal(backCalls.length, 1);
            assert.deepEqual(backCalls[0], { kind: 'overlay-variant', overlayId: 'bar', variantId: 'full' });

            // Disarm external actions -> advancing slide must NOT fire any external calls
            snap = service.controlCue('disarm', {});
            assert.equal(snap.actionsArmed, false);
            const countWhileDisarmed = calls.length;
            service.controlCue('next', { projectId: created.id });
            assert.equal(calls.length, countWhileDisarmed);

            // Test action still works even when disarmed
            const testRes = await service.testPresentationAction({
                type: 'companion',
                config: { location: '2/1/4', pressType: 'down' }
            });
            assert.equal(testRes.ok, true);
            assert.equal(calls.at(-1).url, 'http://127.0.0.1:8000/api/location/2/1/4/down');

            // Saving notes updates persisted slide/step notes and live teleprompter snapshot without bumping programRevision
            service.controlCue('take', { projectId: created.id, cueId: 's1' });
            service.controlCue('build-next', { projectId: created.id });
            const beforeSnap = service.getTransportSnapshot();
            const savedProj = service.savePresentationNotes(created.id, 's1', {
                title: 'Opening Updated',
                notes: 'Fresh teleprompter base script',
                stepNotes: { 1: 'Updated Step One talk track' }
            });
            assert.equal(savedProj.blocks[0].title, 'Opening Updated');
            assert.equal(savedProj.blocks[0].cue.notes, 'Fresh teleprompter base script');
            assert.equal(savedProj.blocks[0].cue.steps[0].notes, 'Updated Step One talk track');
            const afterSnap = service.getTransportSnapshot();
            assert.equal(afterSnap.programRevision, beforeSnap.programRevision, 'Saving notes must not bump programRevision or disrupt OBS visuals');
            assert.equal(afterSnap.cueName, 'Opening Updated');
            assert.equal(afterSnap.cueNotes, 'Fresh teleprompter base script');
            assert.equal(afterSnap.stepNotes, 'Updated Step One talk track');
        } finally {
            service.dispose();
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
