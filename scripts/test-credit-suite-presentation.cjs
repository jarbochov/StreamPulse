'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const engine = require('../shared/credit-suite-engine.cjs');
const { createCreditCueTransport } = require('../server/services/credit-suite-cues');
const { createCreditSuiteService } = require('../server/services/credit-suite');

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
        f.tick(0.6);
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

    it('uses the same bounded entrance/exit duration for live and explicit exports', () => {
        const project = deck();
        project.blocks[0].cue.exportDurationSec = 3;
        project.blocks[0].cue.exportBuildTimes = [1];
        project.blocks[0].composite.elements[0].motion.exit = engine.normalizeEffect({ type: 'fade', durationSec: 2, delaySec: .3 });
        project.blocks[1].cue.exportDurationSec = 4;
        const solved = engine.exportPresentationFrames(project);
        assert.equal(solved.segments[1].entranceSec, 2.3);
        const f = transportFixture(project);
        f.transport.control('take', { cueId: 'opening' }); f.tick(1);
        f.transport.control('take', { cueId: 'closing' });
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
});
