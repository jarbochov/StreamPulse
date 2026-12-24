'use strict';

const MIN_AUDIO_SEC = 0.01;
const MAX_AUDIO_POINTS = 64;
const roundTime = value => Math.round(value * 1e6) / 1e6;

function normalizeAudioPoints(raw) {
    const points = new Map();
    for (const point of (Array.isArray(raw) ? raw.slice(0, MAX_AUDIO_POINTS) : [])) {
        if (!point || typeof point !== 'object' || !Number.isFinite(point.timeSec) || !Number.isFinite(point.volume)) continue;
        const timeSec = roundTime(Math.max(0, Math.min(36000, point.timeSec)));
        points.set(timeSec, {
            timeSec,
            volume: Math.max(0, Math.min(100, point.volume)),
            curve: point.curve === 'hold' ? 'hold' : 'linear'
        });
    }
    return [...points.values()].sort((a, b) => a.timeSec - b.timeSec);
}

function audioPointIndex(points, timeSec) {
    let lo = 0;
    let hi = points.length - 1;
    while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (points[mid].timeSec <= timeSec) lo = mid;
        else hi = mid - 1;
    }
    return lo;
}

function audioPointAt(points, timeSec) {
    if (!points?.length) return { volume: 100, curve: 'linear' };
    if (timeSec < points[0].timeSec) return { volume: points[0].volume, curve: 'hold' };
    const index = audioPointIndex(points, timeSec);
    const left = points[index];
    const right = points[index + 1];
    const fraction = right ? Math.max(0, Math.min(1, (timeSec - left.timeSec) / (right.timeSec - left.timeSec))) : 0;
    return {
        volume: !right || left.curve === 'hold' ? left.volume : left.volume + (right.volume - left.volume) * fraction,
        curve: left.curve
    };
}

function evaluateAudioAutomation(points, timeSec) {
    if (!points?.length) return 1;
    if (timeSec < points[0].timeSec) return points[0].volume / 100;
    const index = audioPointIndex(points, timeSec);
    const left = points[index];
    const right = points[index + 1];
    if (!right || left.curve === 'hold') return left.volume / 100;
    const fraction = Math.max(0, Math.min(1, (timeSec - left.timeSec) / (right.timeSec - left.timeSec)));
    return (left.volume + (right.volume - left.volume) * fraction) / 100;
}

function sliceAudioClip(clip, durationSec, fromSec, toSec, startSec, id = clip.id) {
    const points = normalizeAudioPoints(clip.audioGainPoints);
    const candidates = points.length ? [
        { timeSec: 0, ...audioPointAt(points, fromSec) },
        ...points.filter(p => p.timeSec > fromSec && p.timeSec < toSec)
            .map(p => ({ ...p, timeSec: roundTime(p.timeSec - fromSec) })),
        { timeSec: roundTime(toSec - fromSec), ...audioPointAt(points, toSec) }
    ] : [];
    if (candidates.length > 1 && candidates[0].volume === candidates[1].volume) candidates.shift();
    if (candidates.length > 1 && candidates.at(-1).volume === candidates.at(-2).volume) candidates.pop();
    const slicedPoints = normalizeAudioPoints(candidates);
    return {
        ...JSON.parse(JSON.stringify(clip)),
        id,
        elementType: 'audio',
        timingMode: 'timecode',
        startSec: roundTime(startSec),
        durationSec: roundTime(toSec - fromSec),
        audioStartSec: roundTime((Number(clip.audioStartSec) || 0) + fromSec * (Number(clip.audioRate) || 1)),
        audioFadeOffsetSec: roundTime((Number(clip.audioFadeOffsetSec) || 0) + fromSec),
        audioFadeDurationSec: Number(clip.audioFadeDurationSec) || durationSec,
        audioGainPoints: slicedPoints
    };
}

function editAudioClips(track, timings, { clipId, action, timeSec, fromSec = 0, toSec, ripple = false }, makeId) {
    if (track.locked) throw new Error('Unlock this audio track before editing.');
    if (!track.visible) throw new Error('Show this audio track before editing.');
    const selected = timings.find(rc => rc.clip.id === clipId);
    if (!selected || (track.layer !== 'audio' && selected.clip.elementType !== 'audio')) throw new Error('Select an audio clip first.');
    if (selected.clip.enabled === false) throw new Error('Enable this audio clip before editing.');
    const duration = selected.durationSec;
    if (action === 'split') {
        if (track.clips.length >= 100) throw new Error('This track already has 100 clips. Remove an unused clip before splitting.');
        const local = roundTime(Number(timeSec) - selected.startSec);
        if (!Number.isFinite(local) || local < MIN_AUDIO_SEC || duration - local < MIN_AUDIO_SEC - 1e-8) {
            throw new Error('Place the playhead inside the clip, at least 0.01 seconds from either edge.');
        }
        const rightId = makeId(selected.clip.id);
        return {
            selectedClipId: rightId,
            clips: track.clips.flatMap(clip => clip.id !== clipId ? [clip] : [
                sliceAudioClip(clip, duration, 0, local, selected.startSec),
                sliceAudioClip(clip, duration, local, duration, selected.startSec + local, rightId)
            ])
        };
    }
    if (action !== 'delete') throw new Error('Unsupported audio edit.');
    const from = roundTime(Number(fromSec));
    const to = roundTime(Number(toSec));
    if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to > duration + 1e-8 || to - from < MIN_AUDIO_SEC - 1e-8) {
        throw new Error('Enter a range within this clip, at least 0.01 seconds long.');
    }
    const start = selected.startSec + from;
    const end = selected.startSec + to;
    const gap = end - start;
    const resolved = new Map(timings.map(rc => [rc.clip.id, rc]));
    const clips = track.clips.flatMap(clip => {
        if (track.layer !== 'audio' && clip.elementType !== 'audio') return [clip];
        if (!ripple && clip.id !== clipId) return [clip];
        const rc = resolved.get(clip.id);
        if (!rc) return [clip];
        if (rc.endSec <= start) return [clip];
        if (rc.startSec >= end) {
            return ripple ? [{ ...clip, timingMode: 'timecode', startSec: roundTime(rc.startSec - gap), durationSec: rc.durationSec }] : [clip];
        }
        const leftDur = roundTime(Math.max(0, start - rc.startSec));
        const rightFrom = roundTime(Math.min(rc.durationSec, end - rc.startSec));
        const rightDur = roundTime(rc.durationSec - rightFrom);
        if ((leftDur > 0 && leftDur < MIN_AUDIO_SEC) || (rightDur > 0 && rightDur < MIN_AUDIO_SEC)) {
            throw new Error('This cut leaves a fragment shorter than 0.01 seconds. Move the range boundary slightly.');
        }
        const pieces = [];
        if (leftDur >= MIN_AUDIO_SEC) pieces.push(sliceAudioClip(clip, rc.durationSec, 0, leftDur, rc.startSec));
        if (rightDur >= MIN_AUDIO_SEC) {
            pieces.push(sliceAudioClip(clip, rc.durationSec, rightFrom, rc.durationSec,
                rc.startSec + rightFrom - (ripple ? gap : 0), pieces.length ? makeId(clip.id) : clip.id));
        }
        return pieces;
    });
    if (clips.length > 100) throw new Error('This edit would exceed 100 clips on the track. Remove an unused clip first.');
    return { clips, selectedClipId: clips.some(c => c.id === clipId) ? clipId : '' };
}

function buildAudioGainExpression(clip, durationSec) {
    const number = value => String(roundTime(value));
    const points = normalizeAudioPoints(clip.audioGainPoints);
    const segments = [];
    if (points.length) {
        segments.push({ end: points[0].timeSec, expression: number(points[0].volume / 100) });
        for (let i = 0; i < points.length - 1; i++) {
            const a = points[i];
            const b = points[i + 1];
            segments.push({
                end: b.timeSec,
                expression: a.curve === 'hold' ? number(a.volume / 100)
                    : `(${number(a.volume / 100)}+${number((b.volume - a.volume) / 100)}*(t-${number(a.timeSec)})/${number(b.timeSec - a.timeSec)})`
            });
        }
        segments.push({ end: Infinity, expression: number(points[points.length - 1].volume / 100) });
    }
    function tree(lo, hi) {
        if (lo === hi) return segments[lo].expression;
        const mid = Math.floor((lo + hi) / 2);
        return `if(lt(t,${number(segments[mid].end)}),${tree(lo, mid)},${tree(mid + 1, hi)})`;
    }
    const dur = Math.max(0.01, Number(clip.audioFadeDurationSec) || durationSec);
    const offset = Number(clip.audioFadeOffsetSec) || 0;
    const fadeIn = Math.max(0, Math.min(Number(clip.audioFadeInSec) || 0, dur * 0.5));
    const fadeOut = Math.max(0, Math.min(Number(clip.audioFadeOutSec) || 0, dur * 0.5));
    const factors = [number(Math.max(0, Math.min(1, (clip.audioVolume ?? 80) / 100)))];
    if (segments.length) factors.push(`(${tree(0, segments.length - 1)})`);
    if (fadeIn > 0.001) factors.push(`clip((t+${number(offset)})/${number(fadeIn)},0,1)`);
    if (fadeOut > 0.001) factors.push(`clip((${number(dur - offset)}-t)/${number(fadeOut)},0,1)`);
    const offsetClock = clip.audioAutomationOffsetSec ? `(t+${number(clip.audioAutomationOffsetSec)})` : 't';
    const clock = clip.audioCycleSec > 0 ? `mod(${offsetClock},${number(clip.audioCycleSec)})` : offsetClock;
    return factors.join('*').replace(/\bt\b/g, clock);
}

module.exports = {
    MIN_AUDIO_SEC, MAX_AUDIO_POINTS, normalizeAudioPoints, evaluateAudioAutomation,
    sliceAudioClip, editAudioClips, buildAudioGainExpression
};
