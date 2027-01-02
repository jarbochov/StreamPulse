import { renderSlideThumbHtml } from './presentation-filmstrip.js';
import { resolveNotesText } from './presentation-notes-ui.js';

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
    getLiveStatus = () => ({}),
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
                <button type="button" id="ps-live-arm-btn" class="ps-arm-btn is-armed" title="Toggle external Companion, OBS Layout, and Webhook actions (Shortcut: A)">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
                    <span id="ps-live-arm-label">Actions Armed</span>
                </button>
                <button type="button" id="ps-live-monitor-audio" title="Toggle local monitor audio">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>
                    <span>Monitor Muted</span>
                </button>
                <button type="button" id="ps-live-copy-url" title="Copy OBS Browser Source URL">Copy OBS URL</button>
                <a id="ps-live-open-notes" class="ps-live-link" href="/overlays/presentation-notes.html" target="_blank" rel="noopener">Open Teleprompter</a>
                <a id="ps-live-open-output" class="ps-live-link" href="/overlays/credit-suite.html" target="_blank" rel="noopener">Open Output</a>
            </div>
        </div>
        <div class="ps-live-switcher-body">
            <div class="ps-live-monitors">
                <div class="ps-monitor-card ps-monitor-program" id="ps-program-card">
                    <div class="ps-monitor-head">
                        <span class="ps-tally ps-tally-pgm">PROGRAM · ON AIR</span>
                        <span class="ps-monitor-sub" id="ps-pgm-sub">Standby</span>
                    </div>
                    <div class="ps-live-viewport" id="ps-live-viewport">
                        <iframe id="ps-live-frame" title="Live broadcast 1:1 program output" src="about:blank" allow="autoplay"></iframe>
                        <div class="ps-live-standby" id="ps-live-standby">
                            <span>Output is clear. Take a slide to go live.</span>
                        </div>
                    </div>
                </div>
                <div class="ps-monitor-card ps-monitor-preview">
                    <div class="ps-monitor-head">
                        <span class="ps-tally ps-tally-pvw">UP NEXT · PREVIEW</span>
                        <span class="ps-monitor-sub" id="ps-pvw-sub">No slide queued</span>
                    </div>
                    <div class="ps-preview-viewport" id="ps-preview-viewport">
                        <div class="ps-preview-empty">Select or take a slide to preview the next step or slide.</div>
                    </div>
                    <div class="ps-upcoming-box">
                        <div class="ps-upcoming-head">
                            <strong>Next Cue Actions</strong>
                            <span id="ps-upcoming-state" class="ps-upcoming-state">Armed</span>
                        </div>
                        <div id="ps-upcoming-list" class="ps-upcoming-list">
                            <span class="hint">No external actions queued for the next press.</span>
                        </div>
                    </div>
                </div>
            </div>
            <div class="ps-live-notes-strip">
                <div class="ps-live-notes-head">
                    <strong>Speaker Notes</strong>
                    <span id="ps-live-notes-step" class="ps-notes-step-badge" hidden></span>
                </div>
                <div id="ps-live-notes-text" class="ps-live-notes-text is-empty">No speaker notes for the active slide.</div>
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
            <button type="button" id="ps-live-take">Take Selected</button>
            <button type="button" data-live-cmd="previous" title="Previous Slide">Prev Slide</button>
            <button type="button" data-live-cmd="builds/previous" id="ps-live-prev-rev" title="Previous Step (Left Arrow)">Prev Step</button>
            <button type="button" id="ps-live-smart-next" class="primary ps-smart-next-btn" title="Advance Next Step or Next Slide (Space / Right Arrow)">Next Step (Space)</button>
            <button type="button" data-live-cmd="builds/next" id="ps-live-next-rev" hidden>Next Step</button>
            <button type="button" data-live-cmd="next" id="ps-live-next-slide" title="Jump directly to Next Slide">Next Slide</button>
            <span class="spacer"></span>
            <button type="button" data-live-cmd="restart">Restart</button>
            <button type="button" id="ps-live-pause-btn" data-live-cmd="pause">Pause</button>
            <button type="button" data-live-cmd="update">Update Live</button>
            <button type="button" data-live-cmd="clear" class="danger" title="Clear Live Output (Esc)">Clear (Esc)</button>
        </div>
    `;

    const pillEl = root.querySelector('#ps-live-pill');
    const titleEl = root.querySelector('#ps-live-slide-title');
    const metaEl = root.querySelector('#ps-live-meta');
    const armBtn = root.querySelector('#ps-live-arm-btn');
    const armLabel = root.querySelector('#ps-live-arm-label');
    const pgmCard = root.querySelector('#ps-program-card');
    const pgmSub = root.querySelector('#ps-pgm-sub');
    const pvwSub = root.querySelector('#ps-pvw-sub');
    const pvwViewport = root.querySelector('#ps-preview-viewport');
    const upcomingState = root.querySelector('#ps-upcoming-state');
    const upcomingList = root.querySelector('#ps-upcoming-list');
    const notesStepBadge = root.querySelector('#ps-live-notes-step');
    const notesText = root.querySelector('#ps-live-notes-text');
    const viewportEl = root.querySelector('#ps-live-viewport');
    const frameEl = root.querySelector('#ps-live-frame');
    const standbyEl = root.querySelector('#ps-live-standby');
    const monitorAudioBtn = root.querySelector('#ps-live-monitor-audio');
    const copyUrlBtn = root.querySelector('#ps-live-copy-url');
    const openNotesEl = root.querySelector('#ps-live-open-notes');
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
    const smartNextBtn = root.querySelector('#ps-live-smart-next');
    const nextSlideBtn = root.querySelector('#ps-live-next-slide');
    const pauseBtn = root.querySelector('#ps-live-pause-btn');

    function outputUrl() {
        const project = getProject();
        return project
            ? `/overlays/credit-suite.html?project=${encodeURIComponent(project.id)}&mediaAuthority=1`
            : '/overlays/credit-suite.html?follow=1&presentation=1';
    }

    function notesUrl() {
        const project = getProject();
        return project
            ? `/overlays/presentation-notes.html?project=${encodeURIComponent(project.id)}`
            : '/overlays/presentation-notes.html';
    }

    function updateAspect() {
        const project = getProject();
        const w = Number(project?.canvas?.width) || 1920;
        const h = Number(project?.canvas?.height) || 1080;
        viewportEl.style.aspectRatio = `${w} / ${h}`;
        openOutputEl.href = outputUrl();
        openNotesEl.href = notesUrl();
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

        const primaryVid = videos.find(v => v.id === selectedVideoId) || videos[0];
        const v = primaryVid?.video;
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

    function renderNextPreview(status) {
        const project = getProject();
        if (!project) {
            pvwSub.textContent = 'No deck loaded';
            pvwViewport.innerHTML = '<div class="ps-preview-empty">Load a presentation deck to preview upcoming cues.</div>';
            return;
        }
        const slides = (project.blocks || []).filter(b => b.enabled !== false && b.type !== 'spacer');
        if (!status?.cueId) {
            const target = getSelectedSlide() || slides[0];
            if (!target) {
                pvwSub.textContent = 'No slides';
                pvwViewport.innerHTML = '<div class="ps-preview-empty">Add a slide to go live.</div>';
                return;
            }
            pvwSub.textContent = `Ready: ${target.title || target.id}`;
            pvwViewport.innerHTML = renderSlideThumbHtml(project, target, null, target.cue, 0);
            return;
        }
        if (status.nextStepIndex !== null && status.nextStepIndex !== undefined) {
            const currentSlide = slides.find(b => b.id === status.cueId);
            pvwSub.textContent = `Next Step: ${status.nextStepName || `Step ${status.nextStepIndex}`}`;
            if (currentSlide) {
                pvwViewport.innerHTML = renderSlideThumbHtml(project, currentSlide, null, currentSlide.cue, status.nextStepIndex);
            }
            return;
        }
        const nextSlide = status.nextCueId ? slides.find(b => b.id === status.nextCueId) : null;
        if (nextSlide) {
            pvwSub.textContent = `Next Slide: ${nextSlide.title || nextSlide.id}`;
            pvwViewport.innerHTML = renderSlideThumbHtml(project, nextSlide, null, nextSlide.cue, 0);
        } else {
            pvwSub.textContent = 'End of deck';
            pvwViewport.innerHTML = '<div class="ps-preview-empty">Final slide is on air.</div>';
        }
    }

    function renderUpcomingActions(status) {
        const armed = status?.actionsArmed !== false;
        upcomingState.textContent = armed ? 'Armed' : 'Disarmed';
        upcomingState.className = `ps-upcoming-state ${armed ? 'is-armed' : 'is-disarmed'}`;
        const list = Array.isArray(status?.upcomingActions) ? status.upcomingActions : [];
        if (!list.length) {
            upcomingList.innerHTML = '<span class="hint">No external actions queued for the next press.</span>';
            return;
        }
        upcomingList.innerHTML = list.map(act => `
            <span class="ps-upcoming-chip${armed ? '' : ' is-disarmed'}" title="${esc(act.scope)}${act.delayMs ? ` · +${act.delayMs}ms` : ''}">
                <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
                <span>${esc(act.label || act.type)}</span>
                ${act.delayMs ? `<small>+${act.delayMs}ms</small>` : ''}
            </span>
        `).join('');
    }

    function renderSpeakerNotes(status) {
        if (!status?.cueId) {
            notesStepBadge.hidden = true;
            notesText.className = 'ps-live-notes-text is-empty';
            notesText.textContent = 'Take a slide to display speaker notes.';
            return;
        }
        const liveStatus = getLiveStatus() || {};
        const stepNotes = resolveNotesText(status.stepNotes || '', liveStatus).trim();
        const cueNotes = resolveNotesText(status.cueNotes || '', liveStatus).trim();
        if (status.activeStepIndex > 0) {
            notesStepBadge.hidden = false;
            notesStepBadge.textContent = status.activeStepName || `Step ${status.activeStepIndex}`;
        } else {
            notesStepBadge.hidden = true;
        }
        const combined = [stepNotes ? `[${status.activeStepName || `Step ${status.activeStepIndex}`}] ${stepNotes}` : '', cueNotes].filter(Boolean).join('\n\n');
        if (combined) {
            notesText.className = 'ps-live-notes-text';
            notesText.textContent = combined;
        } else {
            notesText.className = 'ps-live-notes-text is-empty';
            notesText.textContent = 'No speaker notes written for this slide.';
        }
    }

    function smartAdvance() {
        if (!lastStatus?.cueId) {
            const slide = getSelectedSlide();
            if (slide) runCommand('take', { cueId: slide.id });
            return;
        }
        if ((lastStatus.remainingBuilds || 0) > 0) {
            runCommand('builds/next');
        } else if (lastStatus.nextCueId) {
            runCommand('next');
        }
    }

    function smartPrevious() {
        if (!lastStatus?.cueId) return;
        const doneBuilds = Math.max(0, (lastStatus.buildCount || 0) - (lastStatus.remainingBuilds || 0));
        if (doneBuilds > 0) runCommand('builds/previous');
        else runCommand('previous');
    }

    function updateStatus(status) {
        lastStatus = status || null;
        const onAir = Boolean(status?.cueId);
        const armed = status?.actionsArmed !== false;
        pillEl.textContent = onAir ? (status.playing ? 'ON AIR' : 'PAUSED') : 'STANDBY';
        pillEl.classList.toggle('is-live', onAir && status.playing);
        pillEl.classList.toggle('is-paused', onAir && !status.playing);
        pgmCard.classList.toggle('is-on-air', onAir && status.playing);
        standbyEl.hidden = onAir;

        armBtn.classList.toggle('is-armed', armed);
        armBtn.classList.toggle('is-disarmed', !armed);
        armLabel.textContent = armed ? 'Actions Armed' : 'Actions Disarmed';

        if (!onAir) {
            titleEl.textContent = 'No slide on air';
            metaEl.textContent = '';
            pgmSub.textContent = 'Standby';
            smartNextBtn.textContent = 'Take Slide (Space)';
            smartNextBtn.disabled = false;
        } else {
            titleEl.textContent = status.cueName || status.cueId;
            const parts = [];
            if (status.cueCount) parts.push(`Slide ${(status.cueIndex ?? 0) + 1} / ${status.cueCount}`);
            if (status.buildCount) {
                const done = Math.max(0, status.buildCount - (status.remainingBuilds || 0));
                parts.push(`${status.activeStepName || (done ? `Step ${done}` : 'Base')} (${done}/${status.buildCount})`);
            }
            if (status.waitingForMedia) parts.push('Advances on video end');
            else if (status.durationSec) parts.push(`Auto (${Math.ceil(status.remainingSec ?? status.durationSec)}s)`);
            metaEl.textContent = parts.join(' · ');
            pgmSub.textContent = `${status.cueName || status.cueId}${status.activeStepIndex ? ` · ${status.activeStepName || `Step ${status.activeStepIndex}`}` : ''}`;

            if ((status.remainingBuilds || 0) > 0) {
                smartNextBtn.textContent = `Next Step: ${status.nextStepName || `Step ${status.nextStepIndex}`} (Space)`;
                smartNextBtn.disabled = false;
            } else if (status.nextCueId) {
                smartNextBtn.textContent = `Next Slide: ${(status.nextCueName || status.nextCueId).slice(0, 26)} (Space)`;
                smartNextBtn.disabled = false;
            } else {
                smartNextBtn.textContent = 'End of Deck';
                smartNextBtn.disabled = true;
            }
        }
        prevRevBtn.disabled = !onAir || !(status.buildCount && status.buildCount > (status.remainingBuilds || 0));
        nextRevBtn.disabled = !onAir || !(status.remainingBuilds > 0);
        nextSlideBtn.disabled = !onAir || !status.nextCueId;
        pauseBtn.dataset.liveCmd = status?.playing ? 'pause' : 'resume';
        pauseBtn.textContent = status?.playing ? 'Pause' : 'Resume';
        pauseBtn.disabled = !onAir;

        updateAspect();
        renderNextPreview(status);
        renderUpcomingActions(status);
        renderSpeakerNotes(status);
        syncMediaBar();
    }

    function onKeyDown(event) {
        if (!active) return;
        if (event.target?.matches('input, textarea, select, [contenteditable="true"]')) return;
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        if (event.code === 'Space' || event.key === 'ArrowRight' || event.key === 'PageDown') {
            event.preventDefault();
            smartAdvance();
        } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
            event.preventDefault();
            smartPrevious();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            runCommand('clear');
        } else if (event.key === 'a' || event.key === 'A') {
            event.preventDefault();
            runCommand('toggle-arm');
        }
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
            renderNextPreview(lastStatus);
        } else {
            stopPolling();
            if (monitorLoaded) {
                monitorLoaded = false;
                frameEl.src = 'about:blank';
            }
        }
    }

    armBtn.addEventListener('click', () => runCommand('toggle-arm'));
    smartNextBtn.addEventListener('click', smartAdvance);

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

    document.addEventListener('keydown', onKeyDown);

    return {
        setActive,
        isActive: () => active,
        updateStatus,
        refresh: () => { updateAspect(); renderNextPreview(lastStatus); syncMediaBar(); },
        destroy: () => {
            stopPolling();
            document.removeEventListener('keydown', onKeyDown);
        }
    };
}
