'use strict';

const motion = require('./element-motion.cjs');
const infoCache = new WeakMap();

function evaluateCueFrame(engine, project, cueId, timeSec, buildTimes = {}, { exitTime, programTimeSec = timeSec } = {}) {
    const block = project.blocks.find(item => item.id === cueId);
    const empty = {
        timeSec, durationSec: null, progress: 0, ended: false,
        reflow: { mode: 'full', zone: 'center', widthRatio: 1, centerXPercent: 50 },
        activeRuns: [], activeCards: [], activeClips: [], activeAudio: [], items: [],
        needsAnimation: false, nextWakeSec: null, bgMotion: null
    };
    if (!block) return empty;
    let entries = infoCache.get(project);
    if (!entries) { entries = new Map(); infoCache.set(project, entries); }
    let info = entries.get(cueId);
    if (!info) { info = engine.cueInfo(project, block); entries.set(cueId, info); }
    const frame = { ...empty, durationSec: block.cue.advance === 'auto' ? block.cue.dwellSec : null };
    frame.activeCards.push({ blockId: cueId, opacity: 1, translateX: 0, translateY: 0, scale: 1, blur: 0, clipPath: '', localTime: timeSec });
    const wake = at => {
        if (at > timeSec && (frame.nextWakeSec === null || at < frame.nextWakeSec)) frame.nextWakeSec = at;
    };
    for (const track of info.tracks) {
        const anchor = track.buildIndex ? buildTimes[track.buildIndex] : 0;
        if (Number.isFinite(anchor)) {
            wake(anchor + track.startSec + track.motion.enter.delaySec);
            if (track.motion.emphasis.type !== 'none') wake(anchor + track.endSec + track.motion.emphasis.delaySec);
        }
        const pose = motion.evaluateItemTrack(track, timeSec, buildTimes, {
            width: track.isNative ? project.canvas.width : block.composite?.canvasWidth || project.canvas.width,
            height: track.isNative ? project.canvas.height : block.composite?.canvasHeight || project.canvas.height, exitTime
        });
        frame.needsAnimation ||= pose.animating;
        if (!track.isClip) frame.items.push({ id: track.id, pose });
    }
    for (const track of project.tracks) {
        if (track.visible === false) continue;
        for (const clip of track.clips) {
            if (clip.enabled === false) continue;
            const bed = clip.cueMedia?.scope === 'bed';
            const item = info.tracks.find(item => item.id === clip.id && item.isClip);
            if (!bed && !item) continue;
            const clock = bed ? programTimeSec : timeSec;
            const anchor = item?.buildIndex ? buildTimes[item.buildIndex] : 0;
            if (!bed && !Number.isFinite(anchor)) continue;
            const start = bed ? clip.startSec : anchor + item.startSec + clip.anchorOffsetSec;
            const local = clock - start;
            const wakeMedia = at => wake(timeSec + at - clock);
            wakeMedia(start);
            const duration = Math.max(0.1, clip.durationSec || 8);
            const audio = track.layer === 'audio' || clip.elementType === 'audio';
            if (local < 0 || (local >= duration && !clip.cueMedia?.continueOnHold && audio && !clip.audioLoop)) continue;
            const pose = bed ? { opacity: 1, x: 0, y: 0, scale: 1, blur: 0, clipPath: '', visible: true }
                : motion.evaluateItemTrack(item, timeSec - clip.anchorOffsetSec, buildTimes, { width: project.canvas.width, height: project.canvas.height, exitTime });
            if (!pose.visible) continue;
            if (audio) {
                const loop = clip.audioLoop === true || bed && clip.cueMedia?.continueOnHold;
                const envelopeTime = loop ? local % duration : local;
                const gain = engine.computeAudioEnvelope(envelopeTime + (clip.audioFadeOffsetSec || 0), clip.audioFadeDurationSec || duration, clip.audioFadeInSec, clip.audioFadeOutSec)
                    * engine.evaluateAudioAutomation(clip.audioGainPoints, envelopeTime) * (clip.audioVolume ?? 80) / 100;
                frame.activeAudio.push({
                    clip, trackId: track.id, localTime: local, duration,
                    startSec: start, endSec: start + duration,
                    mediaTime: (clip.audioStartSec || 0) + local * (clip.audioRate || 1),
                    gain: clip.audioMuted ? 0 : gain, muted: Boolean(clip.audioMuted)
                });
                const cycleStart = loop ? start + Math.floor(local / duration) * duration : start;
                const fadeDuration = clip.audioFadeDurationSec || duration, fadeOffset = clip.audioFadeOffsetSec || 0;
                const fadeInEnd = Math.min(clip.audioFadeInSec || 0, fadeDuration / 2) - fadeOffset;
                const fadeOutStart = fadeDuration - Math.min(clip.audioFadeOutSec || 0, fadeDuration / 2) - fadeOffset;
                const points = clip.audioGainPoints || [];
                const changingGain = points.some((point, index) => {
                    const next = points[index + 1];
                    return next && point.curve !== 'hold' && point.volume !== next.volume && envelopeTime >= point.timeSec && envelopeTime < next.timeSec;
                });
                frame.needsAnimation ||= envelopeTime < fadeInEnd && envelopeTime + fadeOffset >= 0
                    || envelopeTime >= fadeOutStart && envelopeTime < fadeDuration - fadeOffset || changingGain;
                for (const point of points) if (point.timeSec < duration) wakeMedia(cycleStart + point.timeSec);
                if (-fadeOffset < duration) wakeMedia(cycleStart - fadeOffset);
                if (fadeOutStart < duration) wakeMedia(cycleStart + fadeOutStart);
                if (!loop || clip.audioFadeInSec || clip.audioFadeOutSec || points.some(point => point.volume !== points[0].volume)) wakeMedia(cycleStart + duration);
            } else {
                const inner = engine.evaluateMediaMotion(clip.kenBurns, local, duration, clip.motionSpeed || 1, Boolean(clip.motionTile));
                const path = engine.evaluateClipScrollPath(clip.clipScrollPath, local, duration, clip.clipScrollSpeed || 1, project.canvas.width, project.canvas.height, clip);
                const continueMedia = clip.videoLoop !== false || local < duration || clip.cueMedia?.continueOnHold;
                wakeMedia(start + duration);
                frame.activeClips.push({
                    clip, trackId: track.id, layer: track.layer, localTime: local, duration,
                    mediaTime: (clip.videoStartSec || 0) + (continueMedia ? local : duration) * (clip.videoRate || 1),
                    mediaPlaying: continueMedia,
                    opacity: (clip.opacity ?? 1) * pose.opacity, translateX: pose.x + path.dx, translateY: pose.y + path.dy,
                    pathRotDeg: path.rotDeg, scale: pose.scale, blur: pose.blur, clipPath: pose.clipPath,
                    kbScale: inner.scale, kbX: inner.xPct, kbY: inner.yPct, kbRotDeg: inner.rotDeg, tileX: inner.tileX, tileY: inner.tileY
                });
                frame.needsAnimation ||= pose.animating || clip.kenBurns !== 'none' || clip.clipScrollPath !== 'none' || ['pattern', 'slideshow'].includes(clip.elementType);
            }
        }
    }
    frame.bgMotion = engine.evaluateMediaMotion(project.background?.mediaMotion || 'none', timeSec, block.cue.dwellSec, project.background?.mediaMotionSpeed || 1, Boolean(project.background?.mediaTile));
    frame.needsAnimation ||= project.background?.mediaMotion !== 'none' && Boolean(project.background?.mediaMotion)
        || project.background?.type === 'pattern' || block.edgeAttachments?.some(item => item.enabled && item.animation !== 'none');
    frame.needsAnimation = Boolean(frame.needsAnimation);
    return frame;
}

module.exports = { evaluateCueFrame };
