const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function formatTime(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}:${String(rem).padStart(2, '0')}`;
}

export function createPresentationLive({
    root,
    getProject,
    getSelectedSlide,
    runCommand,
    onError = () => {}
}) {
    let active = false;
    let monitorLoaded = false;
    let monitorMuted = true;
    let lastStatus = null;
    let selectedVideoId = 'all';
    let pollTimer = null;
    let scrubbing = false;

    const MONITOR_URL = muted => `/overlays/credit-suite.html?${muted ? 'mute=1&' : ''}follow=1&presentation=1&monitorAuthority=1&preload=0`;

    root.innerHTML = `
        <div class="ps-live-header">
            <div class="ps-live-status-group">
                <span class="ps-live-pill" id="ps-live-pill">STANDBY</span>
                <strong id="ps-live-slide-title">No slide on air</strong>
                <span class="ps-live-meta" id="ps-live-meta"></span>
            </div>
            <div class="ps-live-header-actions">
                <button type="button" id="ps-live-monitor-audio" title="Toggle local monitor audio">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>
                    <span>Monitor Muted</span>
                </button>
                <button type="button" id="ps-live-copy-url" title="Copy OBS Browser Source URL">Copy OBS URL</button>
                <a id="ps-live-open-output" class="ps-live-link" href="/overlays/credit-suite.html" target="_blank" rel="noopener">Open Output</a>
            </div>
        </div>
        <div class="ps-live-viewport-wrap">
            <div class="ps-live-viewport" id="ps-live-viewport">
                <iframe id="ps-live-frame" title="Live broadcast 1:1 program output" src="about:blank" allow="autoplay"></iframe>
                <div class="ps-live-standby" id="ps-live-standby">
                    <span>Output is clear. Take a slide to go live.</span>
                </div>
            </div>
        </div>
        <div class="ps-live-media" id="ps-live-media" hidden>
            <div class="ps-live-media-label">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><polygon points="10 9 15 12 10 15 10 9" fill="currentColor"/></svg>
                <span id="ps-media-title">Video</span>
                <select id="ps-media-select" aria-label="Live video element" hidden></select>
            </div>
            <div class="ps-live-media-btns">
                <button type="button" id="ps-media-play" title="Play / Pause live video">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>
                    <span>Play</span>
                </button>
                <button type="button" id="ps-media-restart" title="Restart live video from beginning">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
                    <span>Restart</span>
                </button>
                <button type="button" id="ps-media-stop" title="Stop live video">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="1.5"/></svg>
                    <span>Stop</span>
                </button>
                <button type="button" id="ps-media-mute" title="Mute / Unmute live output video">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>
                    <span>Audio</span>
                </button>
            </div>
            <div class="ps-live-media-scrub">
                <span class="ps-live-media-time" id="ps-media-cur">0:00</span>
                <input type="range" id="ps-media-seek" min="0" max="100" step="0.1" value="0" aria-label="Seek live video">
                <span class="ps-live-media-time" id="ps-media-dur">0:00</span>
            </div>
        </div>
        <div class="ps-live-transport">
            <button type="button" id="ps-live-take" class="primary">Take Selected Slide</button>
            <button type="button" data-live-cmd="previous">Previous Slide</button>
            <button type="button" data-live-cmd="builds/previous" id="ps-live-prev-rev">Previous Reveal</button>
            <button type="button" data-live-cmd="builds/next" id="ps-live-next-rev">Next Reveal</button>
            <button type="button" data-live-cmd="next">Next Slide</button>
            <span class="spacer"></span>
            <button type="button" data-live-cmd="restart">Restart Cue</button>
            <button type="button" id="ps-live-pause-btn" data-live-cmd="pause">Pause</button>
            <button type="button" data-live-cmd="update">Update Live</button>
            <button type="button" data-live-cmd="clear" class="danger">Clear Output</button>
        </div>
    `;

    const pillEl = root.querySelector('#ps-live-pill');
    const titleEl = root.querySelector('#ps-live-slide-title');
    const metaEl = root.querySelector('#ps-live-meta');
    const viewportEl = root.querySelector('#ps-live-viewport');
    const frameEl = root.querySelector('#ps-live-frame');
    const standbyEl = root.querySelector('#ps-live-standby');
    const monitorAudioBtn = root.querySelector('#ps-live-monitor-audio');
    const copyUrlBtn = root.querySelector('#ps-live-copy-url');
    const openOutputEl = root.querySelector('#ps-live-open-output');
    const mediaBar = root.querySelector('#ps-live-media');
    const mediaTitle = root.querySelector('#ps-media-title');
    const mediaSelect = root.querySelector('#ps-media-select');
    const mediaPlayBtn = root.querySelector('#ps-media-play');
    const mediaRestartBtn = root.querySelector('#ps-media-restart');
    const mediaStopBtn = root.querySelector('#ps-media-stop');
    const mediaMuteBtn = root.querySelector('#ps-media-mute');
    const mediaCurEl = root.querySelector('#ps-media-cur');
    const mediaDurEl = root.querySelector('#ps-media-dur');
    const mediaSeekEl = root.querySelector('#ps-media-seek');
    const prevRevBtn = root.querySelector('#ps-live-prev-rev');
    const nextRevBtn = root.querySelector('#ps-live-next-rev');
    const pauseBtn = root.querySelector('#ps-live-pause-btn');

    function outputUrl() {
        const project = getProject();
        return project
            ? `/overlays/credit-suite.html?project=${encodeURIComponent(project.id)}&mediaAuthority=1`
            : '/overlays/credit-suite.html?follow=1&presentation=1';
    }

    function updateAspect() {
        const project = getProject();
        const w = Number(project?.canvas?.width) || 1920;
        const h = Number(project?.canvas?.height) || 1080;
        viewportEl.style.aspectRatio = `${w} / ${h}`;
        openOutputEl.href = outputUrl();
    }

    async function sendMediaCommand(action, extra = {}) {
        try {
            const payload = { action, element: selectedVideoId || 'all', ...extra };
            const response = await fetch('/api/credit-suite/cues/media', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.error || `Media command failed (${response.status})`);
            onError('');
        } catch (err) {
            onError(err.message);
        }
    }

    function liveVideoElements() {
        const list = [];
        try {
            const doc = frameEl.contentDocument;
            if (doc) {
                doc.querySelectorAll('.overlay-video, .overlay-embed').forEach(node => {
                    const video = node.querySelector('video');
                    const iframe = node.querySelector('iframe');
                    if (!video && !iframe) return;
                    const id = node.dataset.elementId || '';
                    list.push({ id, video, iframe, label: node.dataset.elementName || id || 'Video' });
                });
            }
        } catch {}
        if (!list.length && lastStatus?.cueId) {
            const project = getProject();
            const block = project?.blocks?.find(b => b.id === lastStatus.cueId);
            (block?.nativeCanvas?.elements || [])
                .filter(el => el && el.visible !== false && el.type === 'video')
                .forEach(el => list.push({ id: el.id, video: null, iframe: null, label: el.name || el.id || 'Video' }));
        }
        return list;
    }

    function syncMediaBar() {
        if (!active || !lastStatus?.cueId) {
            mediaBar.hidden = true;
            return;
        }
        const videos = liveVideoElements();
        if (!videos.length) {
            mediaBar.hidden = true;
            return;
        }
        mediaBar.hidden = false;
        const project = getProject();
        const block = project?.blocks?.find(b => b.id === lastStatus.cueId);
        const nameOf = id => {
            const el = block?.nativeCanvas?.elements?.find(e => e.id === id);
            if (el?.name) return el.name;
            if (el?.src) return el.src.split('/').pop().slice(0, 36);
            return id || 'Video';
        };
        if (videos.length > 1) {
            mediaSelect.hidden = false;
            const sig = videos.map(v => v.id).join(',');
            if (mediaSelect.dataset.sig !== sig) {
                mediaSelect.dataset.sig = sig;
                mediaSelect.innerHTML = `<option value="all">All Videos (${videos.length})</option>` +
                    videos.map(v => `<option value="${esc(v.id)}">${esc(nameOf(v.id))}</option>`).join('');
                if (selectedVideoId !== 'all' && !videos.some(v => v.id === selectedVideoId)) selectedVideoId = 'all';
                mediaSelect.value = selectedVideoId;
            }
            mediaTitle.textContent = 'Media';
        } else {
            mediaSelect.hidden = true;
            selectedVideoId = videos[0].id || 'all';
            mediaTitle.textContent = nameOf(videos[0].id);
        }

        const primary = videos.find(v => v.id === selectedVideoId) || videos[0];
        const v = primary?.video;
        if (v) {
            const playing = !v.paused && !v.ended;
            mediaPlayBtn.innerHTML = playing
                ? '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg><span>Pause</span>'
                : '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg><span>Play</span>';
            const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
            const cur = Number.isFinite(v.currentTime) ? v.currentTime : 0;
            mediaCurEl.textContent = formatTime(cur);
            mediaDurEl.textContent = formatTime(dur);
            mediaSeekEl.disabled = dur <= 0;
            if (!scrubbing && dur > 0) {
                mediaSeekEl.max = String(dur);
                mediaSeekEl.value = String(Math.min(dur, cur));
            }
        } else {
            mediaCurEl.textContent = '0:00';
            mediaDurEl.textContent = '--:--';
            mediaSeekEl.disabled = true;
        }
    }

    function updateStatus(status) {
        lastStatus = status || null;
        const onAir = Boolean(status?.cueId);
        pillEl.textContent = onAir ? (status.playing ? 'ON AIR' : 'PAUSED') : 'STANDBY';
        pillEl.classList.toggle('is-live', onAir && status.playing);
        pillEl.classList.toggle('is-paused', onAir && !status.playing);
        standbyEl.hidden = onAir;
        if (!onAir) {
            titleEl.textContent = 'No slide on air';
            metaEl.textContent = '';
        } else {
            titleEl.textContent = status.cueName || status.cueId;
            const parts = [];
            if (status.cueCount) parts.push(`Slide ${(status.cueIndex ?? 0) + 1} of ${status.cueCount}`);
            if (status.buildCount) {
                const done = Math.max(0, status.buildCount - (status.remainingBuilds || 0));
                parts.push(`Reveals ${done}/${status.buildCount}`);
            }
            if (status.waitingForMedia) parts.push('Advances when video finishes');
            else if (status.durationSec) parts.push(`Auto (${Math.ceil(status.remainingSec ?? status.durationSec)}s)`);
            metaEl.textContent = parts.join(' • ');
        }
        prevRevBtn.disabled = !onAir || !(status.buildCount && status.buildCount > (status.remainingBuilds || 0));
        nextRevBtn.disabled = !onAir || !(status.remainingBuilds > 0);
        pauseBtn.dataset.liveCmd = status?.playing ? 'pause' : 'resume';
        pauseBtn.textContent = status?.playing ? 'Pause' : 'Resume';
        pauseBtn.disabled = !onAir;
        updateAspect();
        syncMediaBar();
    }

    function startPolling() {
        if (pollTimer) return;
        pollTimer = setInterval(syncMediaBar, 250);
    }

    function stopPolling() {
        if (!pollTimer) return;
        clearInterval(pollTimer);
        pollTimer = null;
    }

    function setActive(next) {
        active = Boolean(next);
        root.hidden = !active;
        if (active) {
            updateAspect();
            if (!monitorLoaded) {
                monitorLoaded = true;
                frameEl.src = MONITOR_URL(monitorMuted);
            }
            startPolling();
            syncMediaBar();
        } else {
            stopPolling();
            if (monitorLoaded) {
                monitorLoaded = false;
                frameEl.src = 'about:blank';
            }
        }
    }

    monitorAudioBtn.addEventListener('click', () => {
        monitorMuted = !monitorMuted;
        monitorAudioBtn.innerHTML = monitorMuted
            ? '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg><span>Monitor Muted</span>'
            : '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg><span>Monitor Audio On</span>';
        if (active && monitorLoaded) {
            frameEl.src = MONITOR_URL(monitorMuted);
        }
    });

    copyUrlBtn.addEventListener('click', async () => {
        const full = `${window.location.origin}${outputUrl()}`;
        try {
            await navigator.clipboard.writeText(full);
            copyUrlBtn.textContent = 'Copied!';
            setTimeout(() => { copyUrlBtn.textContent = 'Copy OBS URL'; }, 1400);
        } catch {
            copyUrlBtn.textContent = 'Copy failed';
            setTimeout(() => { copyUrlBtn.textContent = 'Copy OBS URL'; }, 1400);
        }
    });

    mediaSelect.addEventListener('change', () => {
        selectedVideoId = mediaSelect.value || 'all';
        syncMediaBar();
    });
    mediaPlayBtn.addEventListener('click', () => sendMediaCommand('toggle'));
    mediaRestartBtn.addEventListener('click', () => sendMediaCommand('restart'));
    mediaStopBtn.addEventListener('click', () => sendMediaCommand('stop'));
    mediaMuteBtn.addEventListener('click', () => sendMediaCommand('toggle-mute'));
    mediaSeekEl.addEventListener('pointerdown', () => { scrubbing = true; });
    mediaSeekEl.addEventListener('input', () => {
        mediaCurEl.textContent = formatTime(mediaSeekEl.value);
    });
    mediaSeekEl.addEventListener('change', () => {
        scrubbing = false;
        sendMediaCommand('seek', { timeSec: Number(mediaSeekEl.value) || 0 });
    });

    root.querySelector('#ps-live-take').addEventListener('click', () => {
        const slide = getSelectedSlide();
        if (slide) runCommand('take', { cueId: slide.id });
    });
    root.querySelectorAll('[data-live-cmd]').forEach(btn => {
        btn.addEventListener('click', () => runCommand(btn.dataset.liveCmd));
    });

    return {
        setActive,
        isActive: () => active,
        updateStatus,
        refresh: () => { updateAspect(); syncMediaBar(); },
        destroy: () => { stopPolling(); }
    };
}
