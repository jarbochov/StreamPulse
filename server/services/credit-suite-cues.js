'use strict';

const engine = require('../../shared/credit-suite-engine.cjs');
const clone = value => JSON.parse(JSON.stringify(value));

function createCreditCueTransport({ getProject, getRevision, captureProject = project => project, onChange = () => {}, now = Date.now, schedule = setTimeout, cancel = clearTimeout }) {
    let program = null, outgoing = null, cueId = '', buildTimes = {}, pending = null;
    let elapsed = 0, anchoredAt = 0, playing = false, cueStart = 0, exitSec = 0, entranceSec = 0, endHold = false, mediaDone = false;
    let seq = 0, revision = 0, mediaSeekRevision = 0, timer = null, recording = false, rehearsal = [], speedRate = 1, lastError = '';
    let recordedBuilds = new Set();

    const clock = () => elapsed + (playing ? Math.max(0, now() - anchoredAt) / 1000 * speedRate : 0);
    const info = () => program && cueId ? engine.cueInfo(program, program.blocks.find(block => block.id === cueId)) : null;
    const cueTime = () => Math.max(0, clock() - cueStart - entranceSec);
    const enabled = project => project.blocks.filter(block => block.enabled !== false && block.type !== 'spacer');
    const record = (action, extra = {}) => {
        if (recording && rehearsal.length < 2000) rehearsal.push({ action, cueId, timeSec: clock(), ...extra });
    };
    function recordDueBuilds() {
        if (!recording || !cueId || clock() < cueStart + entranceSec - 0.001) return;
        for (const build of info().builds) if (!recordedBuilds.has(build) && Number.isFinite(buildTimes[build]) && buildTimes[build] <= cueTime() + 0.001) {
            record('build', { buildIndex: build, timeSec: cueStart + entranceSec + buildTimes[build] });
            recordedBuilds.add(build);
        }
    }

    function clearTimer() {
        if (timer !== null) cancel(timer);
        timer = null;
    }

    function emit() {
        seq++;
        onChange(snapshot());
    }

    function scheduleNext() {
        clearTimer();
        if (!playing || !program || !cueId) return;
        const current = clock(), currentInfo = info(), deadlines = [];
        if (current < cueStart + entranceSec - 0.001) deadlines.push(cueStart + entranceSec);
        if (currentInfo.block.cue.advance === 'auto' && !endHold) deadlines.push(cueStart + entranceSec + currentInfo.block.cue.dwellSec);
        for (const at of Object.values(buildTimes)) if (cueStart + entranceSec + at > current + 0.001) deadlines.push(cueStart + entranceSec + at);
        const next = Math.min(...deadlines);
        if (Number.isFinite(next)) {
            timer = schedule(() => {
                timer = null;
                try { advance(); } catch (error) {
                    elapsed = clock(); anchoredAt = now(); playing = false; lastError = error.message;
                }
                emit();
                scheduleNext();
            }, Math.max(1, (next - current) / speedRate * 1000));
            timer?.unref?.();
        }
    }

    function take(project, targetId, { resetClock = false, force = false } = {}) {
        const block = project.blocks.find(block => block.id === targetId && block.enabled !== false && block.type !== 'spacer');
        if (!block) throw Object.assign(new Error(`Unknown or disabled slide "${targetId}".`), { statusCode: 404 });
        const errors = engine.validateCue(project, block);
        if (errors.length) throw Object.assign(new Error(errors.join(' ')), { statusCode: 400 });
        const current = clock();
        if (!force && cueId && current < cueStart + entranceSec - 0.001) {
            pending = { projectId: project.id, cueId: targetId };
            return;
        }
        const previous = info();
        const previousTime = cueTime();
        if (resetClock || !program || !cueId) {
            elapsed = 0; anchoredAt = now(); cueStart = 0;
        } else {
            elapsed = current; anchoredAt = now(); cueStart = current;
        }
        outgoing = previous && !resetClock ? {
            project: program, cueId, timeSec: previousTime, buildTimes: { ...buildTimes },
            startSec: cueStart, exitDurationSec: previous.exitDurationSec
        } : null;
        const previousIndex = previous ? enabled(project).findIndex(item => item.id === cueId) : -1;
        const nextIndex = enabled(project).findIndex(item => item.id === targetId);
        program = clone(captureProject(project));
        cueId = targetId;
        program.presentationDirection = previousIndex >= 0 && nextIndex < previousIndex ? 'backward' : 'forward';
        const next = info();
        ({ exitSec, entranceSec } = engine.cueTransitionTiming(next, outgoing ? previous : null));
        revision++;
        endHold = false; mediaDone = false;
        pending = null;
        buildTimes = {};
        recordedBuilds = new Set();
        if (block.cue.advance === 'auto') next.builds.forEach((build, index) => { buildTimes[build] = block.cue.exportBuildTimes[index]; });
        playing = true;
        record('take');
        recordDueBuilds();
    }

    function advance() {
        if (!playing || !cueId) return;
        recordDueBuilds();
        if (clock() >= cueStart + entranceSec - 0.001) {
            outgoing = null;
            if (pending) {
                const destination = pending;
                pending = null;
                const project = getProject(destination.projectId);
                if (project?.mode === 'presentation') take(project, destination.cueId, { force: true });
                return;
            }
        }
        const current = info();
        const complete = current.block.cue.advance === 'auto' && cueTime() >= current.block.cue.dwellSec - 0.001
            || current.block.cue.advance === 'media' && mediaDone && clock() >= cueStart + entranceSec - 0.001;
        if (!endHold && complete) {
            const project = getProject(program.id) || program;
            const slides = enabled(project), index = slides.findIndex(block => block.id === cueId);
            if (index >= 0 && index < slides.length - 1) take(project, slides[index + 1].id, { force: true });
            else if (program.presentation.endBehavior === 'loop' && slides.length) take(project, slides[0].id, { force: true });
            else if (program.presentation.endBehavior === 'clear') clear();
            else endHold = true;
        }
    }

    function clear() {
        record('clear');
        recording = false;
        elapsed = clock(); anchoredAt = now(); playing = false; cueId = ''; outgoing = null; pending = null; buildTimes = {}; exitSec = entranceSec = 0; mediaDone = false;
        clearTimer();
    }

    function snapshot() {
        const current = info();
        const t = clock(), local = cueTime();
        const slides = program ? enabled(program) : [];
        const index = slides.findIndex(block => block.id === cueId);
        const completed = current?.builds.filter(build => buildTimes[build] !== undefined && buildTimes[build] <= local + 0.001) || [];
        const transitioning = Boolean(cueId && t < cueStart + entranceSec - 0.001);
        return {
            mode: 'presentation',
            projectId: program?.id || '', projectName: program?.name || '',
            playing: Boolean(cueId && playing), state: !cueId ? 'stopped' : playing ? 'playing' : 'paused',
            phase: !cueId ? 'clear' : !playing ? 'paused' : transitioning ? 'entering' : 'holding',
            timeSec: local, programTimeSec: t, cueElapsedSec: Math.max(0, t - cueStart),
            cueId, cueName: current?.block.title || cueId, cueIndex: index, cueCount: slides.length,
            nextCueId: slides[index + 1]?.id || '', nextCueName: slides[index + 1]?.title || '',
            pendingCueId: pending?.cueId || '', manualHold: Boolean(current && (current.block.cue.advance !== 'auto' || endHold)),
            waitingForMedia: Boolean(current && current.block.cue.advance === 'media' && !endHold),
            durationSec: current?.block.cue.advance === 'auto' && !endHold ? current.block.cue.dwellSec : null,
            remainingSec: current?.block.cue.advance === 'auto' && !endHold ? Math.max(0, current.block.cue.dwellSec - local) : null,
            progressPct: current?.block.cue.advance === 'auto' ? Math.min(100, local / current.block.cue.dwellSec * 100) : 0,
            exitSec, entranceSec, transitionTimeSec: Math.max(0, t - cueStart), direction: program?.presentationDirection || 'forward',
            buildIndex: completed.at(-1) || 0, buildCount: current?.builds.length || 0,
            remainingBuilds: (current?.builds.length || 0) - completed.length, buildTimes: { ...buildTimes },
            outgoingCueId: outgoing?.cueId || '', outgoingTimeSec: outgoing ? outgoing.timeSec + Math.max(0, t - outgoing.startSec) : 0,
            outgoingBuildTimes: outgoing?.buildTimes || {},
            programRevision: revision, mediaSeekRevision, sourceRevision: getRevision(), seq, serverTimeMs: now(), speedRate,
            recording, recordedEvents: rehearsal.length, error: lastError
        };
    }

    function control(action, params = {}) {
        lastError = '';
        advance();
        const project = getProject(params.projectId || program?.id);
        if (!project || project.mode !== 'presentation') throw Object.assign(new Error('Choose a Presentation / Graphics project first.'), { statusCode: 400 });
        if (params.requireLive === true && (!cueId || program?.id !== project.id)) {
            throw Object.assign(new Error('This presentation is not on air. Take a slide first.'), { statusCode: 409 });
        }
        const slides = enabled(project);
        if (!slides.length && !['stop', 'clear', 'record-stop'].includes(action)) throw Object.assign(new Error('Add an enabled slide before taking this presentation.'), { statusCode: 400 });
        const destination = () => String(params.cueId || params.cue || cueId || slides[0]?.id || '');
        switch (action) {
            case 'take': take(project, destination()); break;
            case 'next':
            case 'previous': {
                const index = slides.findIndex(block => block.id === (pending?.cueId || cueId));
                const target = Math.max(0, Math.min(slides.length - 1, index + (action === 'next' ? 1 : -1)));
                if (index < 0 || target !== index) take(project, slides[target].id);
                break;
            }
            case 'play':
            case 'resume':
                if (!cueId || program.id !== project.id) take(project, destination());
                else if (!playing) { anchoredAt = now(); playing = true; }
                break;
            case 'pause': elapsed = clock(); anchoredAt = now(); playing = false; break;
            case 'toggle':
                if (playing) { elapsed = clock(); anchoredAt = now(); playing = false; }
                else if (!cueId) take(project, destination());
                else { anchoredAt = now(); playing = true; }
                break;
            case 'restart': take(project, destination(), { force: true }); break;
            case 'stop':
            case 'clear': clear(); break;
            case 'update': {
                if (!cueId) throw Object.assign(new Error('There is no live slide to update.'), { statusCode: 400 });
                const block = project.blocks.find(block => block.id === cueId && block.enabled !== false);
                if (!block) throw Object.assign(new Error('The live slide no longer exists in the saved project.'), { statusCode: 409 });
                const errors = engine.validateCue(project, block);
                if (errors.length) throw Object.assign(new Error(errors.join(' ')), { statusCode: 400 });
                program = clone(captureProject(project)); revision++; outgoing = null; mediaDone = false;
                break;
            }
            case 'build-next': {
                if (!cueId) throw Object.assign(new Error('Take a slide before advancing a build.'), { statusCode: 409 });
                const next = info().builds.find(build => buildTimes[build] === undefined || buildTimes[build] > cueTime() + 0.001);
                if (next === undefined) throw Object.assign(new Error('No more builds remain on this slide. Use Next Slide to advance.'), { statusCode: 409 });
                buildTimes[next] = cueTime(); record('build', { buildIndex: next }); recordedBuilds.add(next);
                break;
            }
            case 'build-previous': {
                if (!cueId) throw Object.assign(new Error('There is no live slide.'), { statusCode: 409 });
                const completed = info().builds.filter(build => buildTimes[build] !== undefined && buildTimes[build] <= cueTime() + 0.001);
                const last = completed.at(-1);
                if (last === undefined) throw Object.assign(new Error('There is no previous build on this slide.'), { statusCode: 409 });
                for (const build of info().builds) if (build >= last) { delete buildTimes[build]; recordedBuilds.delete(build); }
                record('build-reset', { buildIndex: last });
                break;
            }
            case 'seek': {
                if (recording) throw Object.assign(new Error('Finish recording before seeking. Rehearsal timings must move forward.'), { statusCode: 409 });
                if (!cueId) throw Object.assign(new Error('Take a slide before seeking its local clock.'), { statusCode: 409 });
                const target = engine.clamp(params.t ?? params.timeSec, 0, 3600, 0);
                elapsed = cueStart + entranceSec + target; anchoredAt = now(); mediaSeekRevision++;
                break;
            }
            case 'speed':
                elapsed = clock(); anchoredAt = now();
                speedRate = engine.clamp(params.rate ?? params.speed, 0.25, 4, 1);
                break;
            case 'record-start':
                rehearsal = []; recording = true;
                take(project, slides[0].id, { resetClock: true, force: true });
                break;
            case 'record-stop':
                if (recording) record('clear');
                recording = false;
                break;
            default: throw Object.assign(new Error(`Unknown presentation command "${action}".`), { statusCode: 400 });
        }
        emit();
        scheduleNext();
        return snapshot();
    }

    function mediaEnded({ projectId, cueId: reportedCue, clipId, programRevision }) {
        const current = info();
        if (!playing || !current || endHold || mediaDone || program.id !== projectId || cueId !== reportedCue || revision !== Number(programRevision) ||
            current.block.cue.advance !== 'media' || current.block.cue.mediaClipId !== clipId) return snapshot();
        if (String(clipId).startsWith('native:')) {
            const nativeEl = (current.block.nativeCanvas?.elements || [])
                .find(el => el && el.visible !== false && el.type === 'video' && `native:${el.id}` === clipId);
            if (!nativeEl || nativeEl.video?.loop !== false || nativeEl.video?.autoplay === false) return snapshot();
        } else {
            const clip = program.tracks.filter(track => track.visible !== false).flatMap(track => track.clips)
                .find(item => item.id === clipId && item.anchorBlockId === cueId && item.enabled !== false && item.elementType === 'video');
            if (!clip || clip.videoLoop !== false || clip.videoAutoplay === false) return snapshot();
        }
        mediaDone = true;
        advance(); emit(); scheduleNext();
        return snapshot();
    }

    return {
        control, snapshot, mediaEnded,
        hasProgram: () => program !== null,
        getProgram: () => program ? { project: clone(program), outgoingProject: outgoing ? clone(outgoing.project) : null, programRevision: revision } : null,
        getRehearsal: () => rehearsal.map(event => ({ ...event })),
        clearLive: () => { clear(); emit(); return snapshot(); },
        reset: () => { clear(); program = null; rehearsal = []; recording = false; revision++; emit(); },
        dispose: clearTimer
    };
}

module.exports = { createCreditCueTransport };
