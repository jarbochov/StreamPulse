'use strict';

const motion = require('./element-motion.cjs');
const bounded = (value, min, max, fallback) => Number.isFinite(Number(value)) ? Math.max(min, Math.min(max, Number(value))) : fallback;
const copy = value => JSON.parse(JSON.stringify(value));

function normalizeCue(raw = {}, block = {}) {
    return {
        advance: ['auto', 'media'].includes(raw.advance) ? raw.advance : 'hold',
        mediaClipId: String(raw.mediaClipId || '').slice(0, 64),
        dwellSec: bounded(raw.dwellSec, 0.1, 3600, block.duration || 8),
        exportDurationSec: raw.exportDurationSec === '' || raw.exportDurationSec == null ? null : bounded(raw.exportDurationSec, 0.1, 3600, 8),
        transition: raw.transition?.type === 'inherit' || !raw.transition ? { type: 'inherit' } : motion.normalizeEffect(raw.transition, { type: 'slide', durationSec: 0.6, direction: 'right', distance: 100 }),
        exportBuildTimes: (Array.isArray(raw.exportBuildTimes) ? raw.exportBuildTimes : []).slice(0, 64).map(value => value === '' || value == null ? null : bounded(value, 0, 3600, null))
    };
}

function normalizePresentation(raw = {}) {
    return {
        transition: motion.normalizeEffect(raw.transition, { type: 'slide', durationSec: 0.6, direction: 'right', distance: 100 }),
        layerDefaults: {
            enter: motion.normalizeEffect(raw.layerDefaults?.enter),
            exit: motion.normalizeEffect(raw.layerDefaults?.exit)
        },
        endBehavior: ['hold', 'clear', 'loop'].includes(raw.endBehavior) ? raw.endBehavior : 'hold',
        useRecordedTake: raw.useRecordedTake === true,
        recordedTake: Array.isArray(raw.recordedTake) ? raw.recordedTake.slice(0, 2000).filter(event => event && ['take', 'build', 'build-reset', 'clear'].includes(event.action)).map(event => ({
            action: event.action, cueId: String(event.cueId || '').slice(0, 64),
            timeSec: bounded(event.timeSec, 0, 86400, 0), buildIndex: Math.round(bounded(event.buildIndex, 0, 64, 0))
        })) : []
    };
}

function cueClips(project, cueId) {
    return project.tracks.flatMap(track => track.visible === false ? [] : track.clips.filter(clip =>
        clip.enabled !== false && clip.cueMedia?.scope !== 'bed' && clip.anchorBlockId === cueId));
}

function cueInfo(project, block) {
    const tracks = motion.solveItemTracks(block, cueClips(project, block.id), project.presentation.layerDefaults);
    const builds = [...new Set(tracks.map(track => track.buildIndex).filter(Boolean))].sort((a, b) => a - b);
    const transition = block.cue.transition.type === 'inherit' ? project.presentation.transition : block.cue.transition;
    const automaticEndSec = Math.max(0, ...tracks.filter(track => !track.buildIndex).map(track => track.endSec));
    const exitDurationSec = Math.max(0, ...tracks.map(track => track.motion.exit.type === 'none' ? 0 : track.motion.exit.delaySec + track.motion.exit.durationSec));
    return { block, tracks, builds, transition, automaticEndSec, exitDurationSec };
}

function cueTransitionTiming(info, previous) {
    const incomingSec = info.transition.delaySec + info.transition.durationSec;
    const exitSec = previous ? Math.max(incomingSec, previous.exitDurationSec) : 0;
    return { exitSec, entranceSec: exitSec + incomingSec };
}

function validateCue(project, block, { exporting = false } = {}) {
    const info = cueInfo(project, block);
    const errors = [];
    if (block.cue.advance === 'media') {
        const hasClip = cueClips(project, block.id).some(clip =>
            clip.id === block.cue.mediaClipId && clip.elementType === 'video');
        const hasNativeVideo = block.cue.mediaClipId.startsWith('native:') &&
            (block.nativeCanvas?.elements || []).some(el =>
                el && el.visible !== false && el.type === 'video' && `native:${el.id}` === block.cue.mediaClipId);
        if (!hasClip && !hasNativeVideo) {
            errors.push(`"${block.title || block.id}" needs a video selected for When Video Finishes.`);
        }
    }
    const duration = block.cue.advance === 'auto' ? block.cue.dwellSec : block.cue.exportDurationSec;
    if ((exporting || block.cue.advance === 'auto') && duration == null) errors.push(`"${block.title || block.id}" needs an export duration for its manual hold.`);
    if (exporting || block.cue.advance === 'auto') {
        if (info.builds.length > block.cue.exportBuildTimes.length) errors.push(`"${block.title || block.id}" needs a timing for each manual build.`);
        if (duration != null && info.automaticEndSec > duration) errors.push(`"${block.title || block.id}" has item entrances beyond its ${duration}s dwell.`);
        let previous = 0;
        info.builds.forEach((build, index) => {
            const at = block.cue.exportBuildTimes[index];
            if (at == null) { errors.push(`"${block.title || block.id}" needs a timing for build ${build}.`); return; }
            if (at < previous) errors.push(`"${block.title || block.id}" build timings must be in order.`);
            const end = Math.max(0, ...info.tracks.filter(track => track.buildIndex === build).map(track => track.endSec));
            if (duration != null && at + end > duration) errors.push(`"${block.title || block.id}" build ${build} finishes beyond its dwell.`);
            previous = at;
        });
    }
    return errors;
}

function solvePresentation(project, { strict = false } = {}) {
    const cues = project.blocks.filter(block => block.enabled !== false && block.type !== 'spacer').map(block => cueInfo(project, block));
    let time = 0, indefinite = false;
    const errors = [];
    const segments = cues.map((info, index) => {
        errors.push(...validateCue(project, info.block, { exporting: strict }));
        const dwellSec = info.block.cue.advance === 'auto' ? info.block.cue.dwellSec : info.block.cue.exportDurationSec;
        if (dwellSec == null) indefinite = true;
        const startSec = time;
        const { exitSec, entranceSec } = cueTransitionTiming(info, cues[index - 1]);
        if (dwellSec != null) time += entranceSec + dwellSec;
        return {
            id: `cue-${info.block.id}`, kind: 'card', blockId: info.block.id, block: info.block, info,
            startSec, endSec: indefinite ? null : time, durationSec: dwellSec == null ? null : entranceSec + dwellSec,
            dwellSec, exitSec, entranceSec, buildTimes: Object.fromEntries(info.builds.map((build, index) => [build, info.block.cue.exportBuildTimes[index]]))
        };
    });
    if (strict && errors.length) {
        const error = new Error(`Presentation timings incomplete: ${errors.join(' ')}`);
        error.statusCode = 400; error.details = errors; throw error;
    }
    return {
        mode: 'presentation', totalDurationSec: indefinite ? null : time, segments, cues,
        markers: segments.filter(segment => segment.block.marker).map(segment => ({ name: segment.block.marker, timeSec: segment.startSec, blockId: segment.blockId })),
        resolvedClips: [], errors, blockTimings: Object.fromEntries(segments.map(segment => [segment.blockId, segment]))
    };
}

function exportPresentationFrames(project) {
    let solved;
    if (project.presentation.useRecordedTake) {
        const events = project.presentation.recordedTake;
        const errors = [];
        if (!events.length || events[0].action !== 'take' || events.at(-1).action !== 'clear') errors.push('Record and finish a rehearsal first.');
        const segments = [];
        let previousTime = -1;
        for (const event of events) {
            if (event.timeSec < previousTime) errors.push('Rehearsal timestamps must be in order.');
            previousTime = event.timeSec;
            if (event.action === 'take') {
                const block = project.blocks.find(block => block.id === event.cueId && block.enabled && block.type !== 'spacer');
                if (!block) { errors.push(`Recorded slide "${event.cueId}" is missing or disabled.`); continue; }
                const info = cueInfo(project, block), previous = segments.at(-1);
                const { exitSec, entranceSec } = cueTransitionTiming(info, previous?.info);
                if (previous) previous.endSec = event.timeSec;
                segments.push({ id: `take-${segments.length}`, kind: 'card', blockId: block.id, block, info, startSec: event.timeSec, exitSec, entranceSec, buildTimes: {}, buildEvents: [] });
            } else {
                const segment = segments.at(-1);
                if (!segment) continue;
                if (event.action === 'clear') segment.endSec = event.timeSec;
                else {
                    if (event.cueId !== segment.blockId || !segment.info.builds.includes(event.buildIndex)) errors.push(`Recorded build ${event.buildIndex} no longer exists on "${event.cueId}".`);
                    const timeSec = Math.max(0, event.timeSec - segment.startSec - segment.entranceSec);
                    segment.buildEvents.push({ ...event, timeSec });
                    if (event.action === 'build') segment.buildTimes[event.buildIndex] = timeSec;
                    else for (const build of segment.info.builds) if (build >= event.buildIndex) delete segment.buildTimes[build];
                }
            }
        }
        for (const segment of segments) {
            segment.durationSec = segment.endSec - segment.startSec;
            segment.dwellSec = segment.durationSec - segment.entranceSec;
            if (!Number.isFinite(segment.durationSec) || segment.dwellSec < 0) errors.push(`Recorded slide "${segment.block.title}" ends before its entrance completes.`);
        }
        if (errors.length) throw Object.assign(new Error(`Presentation timings incomplete: ${errors.join(' ')}`), { statusCode: 400, details: errors });
        solved = { mode: 'presentation', totalDurationSec: events.at(-1).timeSec, segments, cues: segments.map(segment => segment.info), errors: [], blockTimings: Object.fromEntries(segments.map(segment => [segment.blockId, segment])) };
    } else solved = solvePresentation(project, { strict: true });
    solved.resolvedClips = [];
    for (const track of project.tracks.filter(track => track.visible)) for (const clip of track.clips.filter(clip => clip.enabled)) {
        const bed = clip.cueMedia?.scope === 'bed';
        const append = (startSec, endSec, suffix, minimumStart = 0) => {
            const actualStart = Math.max(startSec, minimumStart), skipped = actualStart - startSec;
            const loop = clip.audioLoop || bed && clip.cueMedia?.continueOnHold;
            const durationSec = Math.min(endSec - actualStart, loop || clip.cueMedia?.continueOnHold ? Infinity : clip.durationSec - skipped);
            if (durationSec > 0) solved.resolvedClips.push({
                trackId: track.id, layer: track.layer,
                clip: { ...clip, id: `${clip.id}${suffix}`, audioLoop: Boolean(loop),
                    audioStartSec: (clip.audioStartSec || 0) + skipped * (clip.audioRate || 1),
                    audioFadeOffsetSec: clip.audioFadeOffsetSec || 0, audioFadeDurationSec: clip.audioFadeDurationSec || clip.durationSec,
                    audioAutomationOffsetSec: skipped, audioCycleSec: loop ? clip.durationSec : 0 },
                startSec: actualStart, endSec: actualStart + durationSec, durationSec
            });
        };
        if (bed) append(clip.startSec, solved.totalDurationSec, '');
        else solved.segments.forEach((segment, index) => {
            const item = segment.info.tracks.find(item => item.id === clip.id && item.isClip);
            if (!item) return;
            const origin = segment.startSec + segment.entranceSec;
            const end = Math.min(solved.totalDurationSec, segment.endSec + (solved.segments[index + 1]?.exitSec || 0));
            const ranges = [];
            if (item.buildIndex && segment.buildEvents) {
                let anchor = null;
                for (const event of segment.buildEvents) {
                    if (event.action === 'build-reset' && event.buildIndex <= item.buildIndex && anchor !== null) {
                        ranges.push({ anchor, end: origin + event.timeSec }); anchor = null;
                    } else if (event.action === 'build' && event.buildIndex === item.buildIndex) anchor = event.timeSec;
                }
                if (anchor !== null) ranges.push({ anchor, end });
            } else {
                const anchor = item.buildIndex ? segment.buildTimes[item.buildIndex] : 0;
                if (Number.isFinite(anchor)) ranges.push({ anchor, end });
            }
            ranges.forEach((range, part) => append(origin + range.anchor + item.startSec + clip.anchorOffsetSec,
                range.end, `-take-${index}-${part}`, origin + range.anchor));
        });
    }
    return solved;
}

function conversionIssues(project) {
    return project.tracks.flatMap(track => track.clips.filter(clip => clip.enabled !== false && (clip.timingMode !== 'block' ||
        !project.blocks.some(block => block.enabled && block.type !== 'spacer' && block.id === clip.anchorBlockId))).map(clip => ({
        trackId: track.id, clipId: clip.id, name: clip.name, startSec: clip.startSec,
        canUseBed: track.layer === 'audio' || clip.elementType === 'audio'
    })));
}

function createPresentationCopy(project, choices = {}) {
    const result = copy(project), issues = conversionIssues(project);
    for (const issue of issues) {
        const choice = choices[issue.clipId];
        if (!choice || !['omit', 'bed', 'cue'].includes(choice.mode)) throw Object.assign(new Error(`Choose cue, project music bed, or omit for "${issue.name}".`), { statusCode: 400 });
        if (choice.mode === 'bed' && !issue.canUseBed) throw Object.assign(new Error(`Only audio can be a project-wide music bed ("${issue.name}").`), { statusCode: 400 });
        if (choice.mode === 'cue' && !result.blocks.some(block => block.id === choice.cueId && block.enabled !== false && block.type !== 'spacer')) throw Object.assign(new Error(`Choose a valid slide for "${issue.name}".`), { statusCode: 400 });
        const track = result.tracks.find(track => track.id === issue.trackId);
        if (choice.mode === 'omit') track.clips = track.clips.filter(clip => clip.id !== issue.clipId);
        else {
            const clip = track.clips.find(clip => clip.id === issue.clipId);
            clip.cueMedia = { scope: choice.mode === 'bed' ? 'bed' : 'cue', continueOnHold: choice.mode === 'bed', buildIndex: 0 };
            if (choice.mode === 'cue') {
                const offset = choice.offsetSec ?? clip.startSec;
                if (!Number.isFinite(Number(offset)) || Number(offset) < 0 || Number(offset) > 3600) throw Object.assign(new Error(`Choose an explicit cue offset from 0 to 3600 seconds for "${issue.name}".`), { statusCode: 400 });
                clip.timingMode = 'block'; clip.anchorBlockId = choice.cueId; clip.anchorOffsetSec = 0;
                clip.motion = motion.normalizeItemMotion({ ...clip.motion, startMode: 'at', atSec: Number(offset) });
            }
        }
    }
    result.mode = 'presentation';
    result.name = `${project.name} (Presentation Copy)`;
    result.id = `${project.id}-presentation`.slice(0, 64);
    result.presentation = normalizePresentation();
    result.blocks.forEach(block => { block.cue = normalizeCue({}, block); });
    return result;
}

module.exports = {
    ...motion, normalizeCue, normalizePresentation, cueInfo, cueClips, cueTransitionTiming, validateCue, solvePresentation,
    exportPresentationFrames, conversionIssues, createPresentationCopy
};
