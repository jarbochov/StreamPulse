import { createObsSourcePicker } from './obs-layout-source-picker.js';

const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

const CONFLICT_LABELS = { swap: 'Swap', exclusive: 'Exclusive', allow: 'Allow duplicate' };
const TR_KINDS = [
    ['none', 'None (Instant)'],
    ['fade_transition', 'Fade'],
    ['slide_transition', 'Slide'],
    ['swipe_transition', 'Swipe'],
    ['fade_to_color_transition', 'Fade to Color'],
    ['wipe_transition', 'Luma Wipe'],
    ['cut_transition', 'Cut']
];
const TR_LABEL = Object.fromEntries(TR_KINDS);
const HAS_DIR = kind => kind === 'slide_transition' || kind === 'swipe_transition';
const FIT_LABELS = { fill: 'Fill', fit: 'Fit', stretch: 'Stretch' };

const THUMBS_STORAGE_KEY = 'sp_obs_layout_slot_thumbs';
const COLLAPSED_STORAGE_KEY = 'sp_obs_layout_collapsed_slots';
const FOCUSED_STORAGE_KEY = 'sp_obs_layout_focused_slot';
const ICONS = {
    check: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>',
    warn: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    video: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="6" width="14" height="12" rx="2"/><path d="m16 10 6-3v10l-6-3Z"/></svg>',
    eye: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z"/><circle cx="12" cy="12" r="3"/></svg>',
    eyeOff: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>',
    mic: '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/></svg>',
    micOff: '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="1" y1="1" x2="23" y2="23"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12"/><path d="M15 9.34V4a3 3 0 0 0-5.94-.6"/><path d="M17 16.95A7 7 0 0 1 5 12v-2"/></svg>',
    frame: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><rect x="7" y="7" width="10" height="10" rx="1"/></svg>',
    bare: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>',
    grip: '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><circle cx="8" cy="5" r="2"/><circle cx="16" cy="5" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="19" r="2"/><circle cx="16" cy="19" r="2"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>',
    focus: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M3 9V5a2 2 0 0 1 2-2h4"/><path d="M15 3h4a2 2 0 0 1 2 2v4"/><path d="M21 15v4a2 2 0 0 1-2 2h-4"/><path d="M9 21H5a2 2 0 0 1-2-2v-4"/></svg>',
    volumeOn: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>',
    volumeOff: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>',
    close: '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg>'
};

export function createSourceSlotsManager(hooks) {
    let catalog = { connected: false, checkedAt: 0, currentProgramScene: '', activeProgramScenes: [], scenes: [], inputs: [], audioInputs: [], slotSync: {}, audioMutes: {} };
    let borderState = null;
    let busy = false;
    let editingPoolId = null;
    let editingSlotId = null;
    let poolDraftSources = [];
    let poolDraftExclusiveAudio = [];
    let editingSceneAudioId = null;
    let saDraftScenes = [];
    let saDraftMute = [];
    let saDraftUnmute = [];
    let slotDraftSources = [];
    let draftDrag = null;
    let slotCardDrag = null;
    let tabActive = false;
    let thumbsEnabled = false;
    let thumbTimer = null;
    let thumbInFlight = false;
    const thumbnails = new Map();
    const collapsedSlotIds = new Set();
    let focusedSlotId = '';

    try { thumbsEnabled = localStorage.getItem(THUMBS_STORAGE_KEY) === '1'; } catch { /* Optional storage. */ }
    try {
        const rawCollapsed = JSON.parse(localStorage.getItem(COLLAPSED_STORAGE_KEY) || '[]');
        if (Array.isArray(rawCollapsed)) {
            rawCollapsed.forEach(id => { if (typeof id === 'string' && id) collapsedSlotIds.add(id); });
        }
    } catch { /* Optional storage. */ }
    try {
        focusedSlotId = String(localStorage.getItem(FOCUSED_STORAGE_KEY) || '');
    } catch { /* Optional storage. */ }
    if ($('ol-mgr-thumbs-toggle')) $('ol-mgr-thumbs-toggle').checked = thumbsEnabled;

    const persistCollapsedSlots = () => {
        try { localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify([...collapsedSlotIds])); } catch { /* Optional storage. */ }
    };
    const persistFocusedSlot = () => {
        try {
            if (focusedSlotId) localStorage.setItem(FOCUSED_STORAGE_KEY, focusedSlotId);
            else localStorage.removeItem(FOCUSED_STORAGE_KEY);
        } catch { /* Optional storage. */ }
    };

    const state = () => hooks.getState();
    const pools = () => state().sourcePools || [];
    const sceneAudioRules = () => state().sceneAudioRules || [];
    const slots = () => state().sourceSlots || [];
    const presets = () => state().sourceSlotPresets || [];
    const listen = (el, ev, fn) => el?.addEventListener(ev, fn);

    function isHelperScene(name) {
        if (!name) return false;
        if (name.startsWith('Slot: ') || name.startsWith('Frame: ')) return true;
        return slots().some(s => s.slotScene === name);
    }

    function hostSceneChoices() {
        const all = catalog.scenes || [];
        const regular = all.filter(sc => !isHelperScene(sc));
        return regular.length ? regular : all;
    }

    function obsSourceCatalogItems(excludeName = '') {
        const excluded = String(excludeName || '').trim();
        const items = [];
        for (const inp of (catalog.inputs || [])) {
            if (!inp?.inputName || inp.inputName === excluded) continue;
            items.push({
                name: inp.inputName,
                inputKind: inp.inputKind || '',
                isAudio: Boolean(inp.isAudio),
                isScene: false
            });
        }
        for (const sc of (catalog.scenes || [])) {
            if (!sc || sc === excluded || isHelperScene(sc)) continue;
            items.push({
                name: sc,
                inputKind: 'scene',
                isAudio: false,
                isScene: true
            });
        }
        return items;
    }

    function createDefaultDraftSource(sourceName) {
        return {
            sourceName,
            fit: 'fill',
            zoom: 1,
            panX: 0,
            panY: 0,
            cropLeft: 0,
            cropRight: 0,
            cropTop: 0,
            cropBottom: 0,
            audioSources: [],
            audioMode: 'follow'
        };
    }

    function audioInputChoices() {
        const audioFirst = (catalog.inputs || []).filter(i => i.isAudio).map(i => i.inputName);
        const other = (catalog.inputs || []).filter(i => !i.isAudio).map(i => i.inputName);
        return [...new Set([...audioFirst, ...other])];
    }

    async function refreshCatalog() {
        try {
            const [cat, bordersRes] = await Promise.all([
                hooks.api('/api/obs-layout/source-slots/obs-catalog'),
                fetch('/api/obs-borders', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null)
            ]);
            catalog = {
                connected: true,
                checkedAt: cat?.checkedAt || Date.now(),
                currentProgramScene: cat?.currentProgramScene || '',
                activeProgramScenes: Array.isArray(cat?.activeProgramScenes) ? cat.activeProgramScenes : (cat?.currentProgramScene ? [cat.currentProgramScene] : []),
                scenes: cat?.scenes || [],
                inputs: cat?.inputs || [],
                audioInputs: cat?.audioInputs || [],
                slotSync: cat?.slotSync || {},
                audioMutes: cat?.audioMutes || {}
            };
            if (bordersRes) borderState = bordersRes;
        } catch {
            catalog = { ...catalog, connected: false, slotSync: {}, audioMutes: {} };
        }
        render();
        scheduleThumbnails();
    }

    function stopThumbnails() {
        if (thumbTimer) { clearTimeout(thumbTimer); thumbTimer = null; }
    }

    function updateThumbImgsInDom() {
        const list = $('ol-mgr-slot-list');
        if (!list) return;
        list.querySelectorAll('img[data-thumb-src]').forEach(img => {
            const url = thumbnails.get(img.dataset.thumbSrc);
            if (url) {
                if (img.src !== url) img.src = url;
                img.hidden = false;
            }
        });
    }

    function expandedVisibleSlots() {
        const all = slots();
        if (focusedSlotId) {
            const focused = all.find(sl => sl.id === focusedSlotId);
            if (focused) return [focused];
        }
        return all.filter(sl => !collapsedSlotIds.has(sl.id));
    }

    async function pollThumbnailsNow() {
        stopThumbnails();
        if (!thumbsEnabled || !tabActive || document.hidden || !catalog.connected || thumbInFlight) return;
        const sourceNames = [...new Set(expandedVisibleSlots().flatMap(sl => [
            ...(sl.sources || []).map(s => s.sourceName),
            sl.standbySource
        ]).filter(Boolean))].slice(0, 16);
        if (!sourceNames.length) return;
        thumbInFlight = true;
        try {
            const res = await hooks.api('/api/obs-layout/source-slots/thumbnails', {
                method: 'POST',
                body: JSON.stringify({ sources: sourceNames, width: 220 })
            });
            for (const [name, dataUrl] of Object.entries(res?.thumbnails || {})) {
                if (dataUrl) thumbnails.set(name, dataUrl);
            }
            updateThumbImgsInDom();
        } catch { /* Best-effort preview snapshots. */ }
        finally {
            thumbInFlight = false;
            scheduleThumbnails();
        }
    }

    function scheduleThumbnails(immediate = false) {
        stopThumbnails();
        if (!thumbsEnabled || !tabActive || document.hidden || !catalog.connected) return;
        thumbTimer = setTimeout(() => void pollThumbnailsNow(), immediate ? 120 : 3000);
    }

    function setActive(active) {
        tabActive = Boolean(active);
        if (!tabActive) stopThumbnails();
        else scheduleThumbnails(true);
    }

    document.addEventListener('visibilitychange', () => {
        if (document.hidden) stopThumbnails();
        else scheduleThumbnails(true);
    });
    window.addEventListener('pagehide', stopThumbnails);

    function renderAudioBadge(src) {
        const list = Array.isArray(src.audioSources) ? src.audioSources.filter(Boolean) : [];
        if (!list.length) return '';
        const isAlwaysOn = src.audioMode === 'always-on';
        const first = list[0];
        const extra = list.length > 1 ? ` +${list.length - 1}` : '';
        const titleNames = list.join(', ');
        const muted = catalog.audioMutes?.[first];
        if (!catalog.connected || muted === undefined) {
            return `<span class="ol-audio-badge" title="${esc(titleNames)} (${isAlwaysOn ? 'Always on' : 'Follow slot'})">${ICONS.mic}<span>${esc(first)}${extra}</span></span>`;
        }
        const anyLive = list.some(name => catalog.audioMutes?.[name] === false);
        return `<span class="ol-audio-badge ${anyLive ? 'is-live' : 'is-muted'}" title="${esc(titleNames)}: ${anyLive ? 'Live (Unmuted in OBS)' : 'Muted in OBS'}${isAlwaysOn ? ' · Always on' : ' · Follows slot'}">${anyLive ? ICONS.mic : ICONS.micOff}<span>${esc(first)}${extra}</span></span>`;
    }

    function isPresetActive(preset) {
        const assignments = preset?.assignments || [];
        if (!assignments.length) return false;
        const allSlots = slots();
        return assignments.every(a => {
            const sl = allSlots.find(s => s.id === a.slotId);
            return sl && String(sl.selectedSource || '') === String(a.sourceName || '')
                && (sl.selectedSource || (sl.emptyMode || 'hidden') === (a.emptyMode || 'hidden'));
        });
    }

    function renderRoutingStrip() {
        const allPresets = presets();
        const allSlots = slots();
        if ($('ol-mgr-preset-count')) $('ol-mgr-preset-count').textContent = String(allPresets.length);
        if ($('ol-mgr-preset-new')) $('ol-mgr-preset-new').disabled = busy || !allSlots.length;
        const previewEl = $('ol-mgr-preset-preview');
        if (previewEl) {
            previewEl.innerHTML = allSlots.length
                ? allSlots.map(s => {
                    const isHidden = !s.selectedSource;
                    return `<span class="ol-preset-route-pill${isHidden ? ' is-hidden-route' : ''}">
                        <span class="ol-preset-route-slot">${esc(s.name)}</span>
                        <span class="ol-preset-route-arrow" aria-hidden="true">&rarr;</span>
                        <strong class="ol-preset-route-src">${esc(s.selectedSource || (s.emptyMode === 'standby' ? 'Standby' : 'Hidden'))}</strong>
                    </span>`;
                }).join('')
                : '<span class="ol-state-help" style="margin:0;">Create at least one Global Slot first.</span>';
        }
        const list = $('ol-mgr-preset-list');
        if (list) {
            if (!allPresets.length) {
                list.innerHTML = '<div class="ol-state-help">No routing presets saved yet. Set your slots how you want them, then click "Save Current Routing".</div>';
            } else {
                const slotById = new Map(allSlots.map(s => [s.id, s]));
                list.innerHTML = allPresets.map(p => {
                    const active = isPresetActive(p);
                    const assignments = Array.isArray(p.assignments) ? p.assignments : [];
                    const slotCount = assignments.length;
                    let hasDrift = false;
                    const routePills = assignments.map(a => {
                        const sl = slotById.get(a.slotId);
                        const missingSlot = !sl;
                        const isHidden = !a.sourceName;
                        const missingSource = Boolean(sl && !isHidden && !(sl.sources || []).some(src => src.sourceName === a.sourceName));
                        if (missingSlot || missingSource) hasDrift = true;
                        const warnTitle = missingSlot
                            ? `Slot "${a.slotId}" was removed`
                            : missingSource
                                ? `"${a.sourceName}" is no longer in "${sl.name}"`
                                : `${sl.name} → ${a.sourceName || (a.emptyMode === 'standby' ? 'Standby' : 'Hidden')}`;
                        return `<span class="ol-preset-route-pill${isHidden ? ' is-hidden-route' : ''}${(missingSlot || missingSource) ? ' is-missing' : ''}" title="${esc(warnTitle)}">
                            ${(missingSlot || missingSource) ? ICONS.warn : ''}
                            <span class="ol-preset-route-slot">${esc(sl?.name || a.slotId)}</span>
                            <span class="ol-preset-route-arrow" aria-hidden="true">&rarr;</span>
                            <strong class="ol-preset-route-src">${esc(a.sourceName || (a.emptyMode === 'standby' ? 'Standby' : 'Hidden'))}</strong>
                        </span>`;
                    }).join('');
                    return `<div class="ol-mgr-card${active ? ' is-active-preset' : ''}${hasDrift ? ' is-drift' : ''}" data-preset-id="${esc(p.id)}">
                        <div class="ol-mgr-card-head">
                            <div class="ol-mgr-card-title">
                                <strong>${esc(p.name)}</strong>
                                ${p.description ? `<span>${esc(p.description)}</span>` : `<span>${slotCount} slot${slotCount === 1 ? '' : 's'} captured</span>`}
                            </div>
                            <div class="ol-toolbar-group">
                                ${active ? `<span class="ol-sync-pill is-ok">${ICONS.check}Active</span>` : ''}
                                ${hasDrift ? `<span class="ol-sync-pill is-warn" title="One or more slots or inputs changed since saving — click Update">${ICONS.warn}Needs Update</span>` : ''}
                                <span class="ol-pill">${slotCount} slot${slotCount === 1 ? '' : 's'}</span>
                            </div>
                        </div>
                        <div class="ol-preset-routes">${routePills || '<span class="ol-state-help" style="margin:0;">Empty preset (click Update to capture current slots)</span>'}</div>
                        <div class="ol-toolbar-group">
                            <button type="button" class="btn ${active ? 'btn-secondary' : 'btn-primary'} btn-sm" data-preset-apply="${esc(p.id)}"${busy ? ' disabled' : ''}>${active ? 'Re-apply' : 'Recall'}</button>
                            <button type="button" class="btn btn-secondary btn-sm" data-preset-update="${esc(p.id)}"${busy || !allSlots.length ? ' disabled' : ''} title="Overwrite this preset with your current live slot routing">Update from Live</button>
                            <button type="button" class="btn btn-secondary btn-sm" data-preset-delete="${esc(p.id)}"${busy ? ' disabled' : ''}>Delete</button>
                        </div>
                    </div>`;
                }).join('');
            }
        }
        const swapBox = $('ol-mgr-swap-box');
        if (swapBox) {
            swapBox.hidden = allSlots.length < 2;
            if (allSlots.length >= 2) {
                const selA = $('ol-mgr-swap-a');
                const selB = $('ol-mgr-swap-b');
                const opts = allSlots.map(s => `<option value="${esc(s.id)}">${esc(s.name)} (${esc(s.selectedSource || (s.emptyMode === 'standby' ? 'Standby' : 'Hidden'))})</option>`).join('');
                if (selA) {
                    const prevA = selA.value;
                    selA.innerHTML = opts;
                    selA.value = allSlots.some(s => s.id === prevA) ? prevA : allSlots[0].id;
                }
                if (selB) {
                    const prevB = selB.value;
                    selB.innerHTML = opts;
                    const fallbackB = allSlots.find(s => s.id !== selA?.value)?.id || allSlots[1].id;
                    selB.value = allSlots.some(s => s.id === prevB) && prevB !== selA?.value ? prevB : fallbackB;
                }
                if ($('ol-mgr-swap-btn')) $('ol-mgr-swap-btn').disabled = busy || !selA?.value || !selB?.value || selA.value === selB.value;
            }
        }
    }

    function renderSyncBar() {
        const obsPill = $('ol-mgr-obs-pill');
        const summary = $('ol-mgr-sync-summary');
        const timeEl = $('ol-mgr-sync-time');
        const syncAllBtn = $('ol-mgr-sync-all');
        const allSlots = slots();
        const allPools = pools();
        const syncMap = catalog.slotSync || {};

        if (!catalog.connected) {
            if (obsPill) {
                obsPill.className = 'ol-sync-pill is-off';
                obsPill.innerHTML = '<span class="ol-sync-dot"></span>OBS Offline';
            }
            if (summary) summary.textContent = 'Connect OBS WebSocket to verify live slot scenes, inputs, placements, and linked audio.';
            if (timeEl) timeEl.textContent = '';
            if (syncAllBtn) syncAllBtn.hidden = true;
            return;
        }

        const drifted = allSlots.filter(s => syncMap[s.id] && syncMap[s.id].status !== 'in_sync');
        const totalPlacements = allSlots.reduce((acc, s) => acc + (syncMap[s.id]?.placements?.length || 0), 0);

        if (obsPill) {
            if (!allSlots.length) {
                obsPill.className = 'ol-sync-pill is-ok';
                obsPill.innerHTML = '<span class="ol-sync-dot"></span>OBS Connected';
            } else if (!drifted.length) {
                obsPill.className = 'ol-sync-pill is-ok';
                obsPill.innerHTML = `${ICONS.check}All ${allSlots.length} Slot${allSlots.length === 1 ? '' : 's'} in Sync`;
            } else {
                obsPill.className = 'ol-sync-pill is-warn';
                obsPill.innerHTML = `${ICONS.warn}${drifted.length} of ${allSlots.length} Need Sync`;
            }
        }
        if (summary) {
            summary.textContent = `${allPools.length} pool${allPools.length === 1 ? '' : 's'} · ${allSlots.length} global slot${allSlots.length === 1 ? '' : 's'} · ${totalPlacements} live OBS placement${totalPlacements === 1 ? '' : 's'}`;
        }
        if (timeEl && catalog.checkedAt) {
            timeEl.textContent = `Checked ${new Date(catalog.checkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
        }
        if (syncAllBtn) {
            syncAllBtn.hidden = !drifted.length;
            syncAllBtn.disabled = busy;
        }
    }

    function renderSourceDraftRows(containerId, list, { withAudio = true, withFraming = false } = {}) {
        const el = $(containerId);
        if (!el) return;
        const openFramingSources = new Set(
            [...el.querySelectorAll('.ol-mgr-framing-details[open]')]
                .map(d => d.dataset.draftFramingSource)
                .filter(Boolean)
        );
        if (!list.length) {
            el.innerHTML = '<div class="ol-state-help">No inputs selected yet. Check one or more OBS sources above.</div>';
            return;
        }
        const audioOpts = audioInputChoices();
        el.innerHTML = list.map((src, idx) => {
            const linkedAudio = Array.isArray(src.audioSources) ? src.audioSources.filter(Boolean) : [];
            const availableAudio = audioOpts.filter(name => !linkedAudio.includes(name));
            const framingOpen = openFramingSources.has(src.sourceName);
            return `
            <div class="ol-mgr-source-row" data-draft-idx="${idx}" draggable="false">
                <div class="ol-mgr-source-top">
                    <button type="button" class="ol-state-grip" draggable="true" data-draft-grip="${idx}" title="Drag to reorder (sets Cycle Next/Prev order)" aria-label="Drag to reorder ${esc(src.sourceName)}">${ICONS.grip}</button>
                    <span class="ol-slot-source-name" title="${esc(src.sourceName)}">${esc(src.sourceName)}</span>
                    <div class="ol-toolbar-group">
                        <select class="input" data-draft-fit aria-label="Fit mode for ${esc(src.sourceName)}" style="width:92px;padding:3px 5px;font-size:11px;">
                            <option value="fill"${src.fit === 'fill' ? ' selected' : ''}>Fill / Crop</option>
                            <option value="fit"${src.fit === 'fit' ? ' selected' : ''}>Fit</option>
                            <option value="stretch"${src.fit === 'stretch' ? ' selected' : ''}>Stretch</option>
                        </select>
                        <button type="button" class="btn btn-secondary btn-sm" data-draft-remove="${idx}" aria-label="Remove ${esc(src.sourceName)}">&times;</button>
                    </div>
                </div>
                ${withAudio ? `
                <div class="ol-mgr-audio-wrap">
                    ${linkedAudio.length ? `<div class="ol-audio-chips">
                        ${linkedAudio.map((name, aIdx) => `<span class="ol-audio-chip">${ICONS.mic}<span>${esc(name)}</span><button type="button" data-draft-audio-remove="${aIdx}" aria-label="Unlink ${esc(name)}">${ICONS.close}</button></span>`).join('')}
                    </div>` : ''}
                    <div class="ol-mgr-audio-row">
                        <div class="ol-audio-combo">
                            <input type="search" class="input ol-audio-combo-input" data-draft-audio-search aria-label="Filter and link audio track for ${esc(src.sourceName)}" placeholder="${linkedAudio.length ? 'Filter & link another audio track…' : 'Filter & link audio track (optional)…'}" autocomplete="off">
                            <div class="ol-audio-combo-list" data-draft-audio-results hidden role="listbox"></div>
                        </div>
                        <select class="input" data-draft-audio-mode aria-label="Audio behavior for ${esc(src.sourceName)}" style="font-size:11px;padding:3px 5px;"${linkedAudio.length ? '' : ' hidden'}>
                            <option value="follow"${src.audioMode !== 'always-on' ? ' selected' : ''}>Follow slot</option>
                            <option value="always-on"${src.audioMode === 'always-on' ? ' selected' : ''}>Always on</option>
                        </select>
                    </div>
                </div>` : ''}
                ${withFraming ? `
                <details class="ol-mgr-framing-details" data-draft-framing-source="${esc(src.sourceName)}"${framingOpen ? ' open' : ''}>
                    <summary>Framing (Zoom ${Number(src.zoom || 1).toFixed(2)}x${(src.panX || src.panY) ? ` · Pan ${src.panX || 0}%,${src.panY || 0}%` : ''}${(src.cropLeft || src.cropRight || src.cropTop || src.cropBottom) ? ` · Crop ${src.cropLeft || 0}/${src.cropRight || 0}/${src.cropTop || 0}/${src.cropBottom || 0}` : ''})</summary>
                    <div class="ol-grid2" style="margin-top:6px;">
                        ${[['zoom', 'Zoom', 0.1, 5, 0.05], ['panX', 'Pan X %', -100, 100, 1], ['panY', 'Pan Y %', -100, 100, 1], ['cropLeft', 'Crop left', 0, 8192, 1], ['cropRight', 'Crop right', 0, 8192, 1], ['cropTop', 'Crop top', 0, 8192, 1], ['cropBottom', 'Crop bottom', 0, 8192, 1]]
                            .map(([key, label, min, max, step]) => `<label class="ol-field">${label}<input class="input" type="number" min="${min}" max="${max}" step="${step}" data-draft-framing="${key}" value="${Number(src[key] ?? (key === 'zoom' ? 1 : 0))}"></label>`).join('')}
                    </div>
                    <div style="margin-top:6px;display:flex;justify-content:flex-end;">
                        <button type="button" class="btn btn-secondary btn-sm" data-draft-auto-crop="${idx}" title="Scan live OBS screenshot of ${esc(src.sourceName)} and fill asymmetric black-bar crops">Auto-Crop Black Bars</button>
                    </div>
                </details>` : ''}
            </div>`;
        }).join('');
    }

    const poolSourcePicker = createObsSourcePicker($('ol-mgr-pool-source-picker'), {
        getItems: () => obsSourceCatalogItems(),
        getSelectedNames: () => poolDraftSources.map(s => s.sourceName),
        onToggle: (name, checked) => {
            if (checked) {
                if (!poolDraftSources.some(s => s.sourceName === name)) {
                    poolDraftSources.push(createDefaultDraftSource(name));
                }
            } else {
                poolDraftSources = poolDraftSources.filter(s => s.sourceName !== name);
            }
            renderSourceDraftRows('ol-mgr-pool-sources', poolDraftSources, { withAudio: true });
        },
        onBulkAdd: names => {
            for (const name of names) {
                if (!poolDraftSources.some(s => s.sourceName === name)) {
                    poolDraftSources.push(createDefaultDraftSource(name));
                }
            }
            renderSourceDraftRows('ol-mgr-pool-sources', poolDraftSources, { withAudio: true });
        },
        onClearAll: () => {
            poolDraftSources = [];
            renderSourceDraftRows('ol-mgr-pool-sources', poolDraftSources, { withAudio: true });
        }
    });

    const slotSourcePicker = createObsSourcePicker($('ol-mgr-slot-source-picker'), {
        getItems: () => obsSourceCatalogItems($('ol-mgr-slot-scene')?.value || ''),
        getSelectedNames: () => slotDraftSources.map(s => s.sourceName),
        onToggle: (name, checked) => {
            if (checked) {
                if (!slotDraftSources.some(s => s.sourceName === name)) {
                    slotDraftSources.push(createDefaultDraftSource(name));
                }
            } else {
                slotDraftSources = slotDraftSources.filter(s => s.sourceName !== name);
            }
            renderSourceDraftRows('ol-mgr-slot-draft-sources', slotDraftSources, { withAudio: true, withFraming: true });
        },
        onBulkAdd: names => {
            for (const name of names) {
                if (!slotDraftSources.some(s => s.sourceName === name)) {
                    slotDraftSources.push(createDefaultDraftSource(name));
                }
            }
            renderSourceDraftRows('ol-mgr-slot-draft-sources', slotDraftSources, { withAudio: true, withFraming: true });
        },
        onClearAll: () => {
            slotDraftSources = [];
            renderSourceDraftRows('ol-mgr-slot-draft-sources', slotDraftSources, { withAudio: true, withFraming: true });
        }
    });

    function allAudioCandidates() {
        return [...new Set([
            ...(catalog.audioInputs || []),
            ...(catalog.inputs || []).map(i => (typeof i === 'string' ? i : (i?.inputName || i?.name || ''))).filter(Boolean)
        ])].sort((a, b) => a.localeCompare(b));
    }

    function renderAudioComboOptions(listEl, available, query, attrName) {
        if (!listEl) return;
        const q = String(query || '').trim().toLowerCase();
        const matches = q ? available.filter(name => name.toLowerCase().includes(q)) : available;
        if (!matches.length) {
            listEl.innerHTML = `<div class="ol-audio-combo-empty">${available.length ? 'No matching audio inputs.' : 'No remaining audio inputs.'}</div>`;
            return;
        }
        listEl.innerHTML = matches.slice(0, 60).map(name =>
            `<button type="button" class="ol-audio-combo-opt" ${attrName}="${esc(name)}" role="option">${ICONS.mic}<span>${esc(name)}</span></button>`
        ).join('');
    }

    function renderPoolExclusiveAudio(openResults = false) {
        const chipsEl = $('ol-mgr-pool-exclusive-chips');
        const searchEl = $('ol-mgr-pool-exclusive-search');
        const resultsEl = $('ol-mgr-pool-exclusive-results');
        if (chipsEl) {
            chipsEl.innerHTML = poolDraftExclusiveAudio.map((name, idx) =>
                `<span class="ol-audio-chip">${ICONS.volumeOff}<span>${esc(name)}</span><button type="button" data-pool-excl-remove="${idx}" aria-label="Remove ${esc(name)}">${ICONS.close}</button></span>`
            ).join('');
            chipsEl.hidden = poolDraftExclusiveAudio.length === 0;
        }
        if (searchEl) {
            searchEl.placeholder = poolDraftExclusiveAudio.length
                ? 'Filter & add another exclusive audio input…'
                : 'Filter & add exclusive audio (e.g. Music)…';
        }
        if (resultsEl) {
            const available = allAudioCandidates().filter(name => !poolDraftExclusiveAudio.includes(name));
            renderAudioComboOptions(resultsEl, available, searchEl?.value || '', 'data-pool-excl-pick');
            if (!openResults) resultsEl.hidden = true;
        }
    }

    function renderPoolEditor() {
        poolSourcePicker.render();
        renderSourceDraftRows('ol-mgr-pool-sources', poolDraftSources, { withAudio: true });
        renderPoolExclusiveAudio();
    }

    function renderSlotWizard() {
        const standbySelect = $('ol-mgr-slot-standby-source');
        if (standbySelect) {
            const prev = standbySelect.value;
            const choices = [...new Set([prev, ...(catalog.inputs || []).filter(i => !i.isAudio).map(i => i.inputName), ...hostSceneChoices()])]
                .filter(name => name && name !== $('ol-mgr-slot-scene')?.value);
            standbySelect.innerHTML = '<option value="">Border profile\'s standby background</option>' + choices.map(name => `<option value="${esc(name)}">${esc(name)}</option>`).join('');
            standbySelect.value = prev;
            if ($('ol-mgr-slot-standby-fit-wrap')) $('ol-mgr-slot-standby-fit-wrap').hidden = !prev;
        }
        const poolSelect = $('ol-mgr-slot-pool');
        if (poolSelect) {
            const prev = poolSelect.value;
            poolSelect.innerHTML = '<option value="">Custom inputs (no pool)</option>'
                + pools().map(p => `<option value="${esc(p.id)}">${esc(p.name)} (${p.sources.length} inputs · ${CONFLICT_LABELS[p.conflictMode] || p.conflictMode})</option>`).join('');
            if (prev && pools().some(p => p.id === prev)) poolSelect.value = prev;
        }
        const usingPool = Boolean(poolSelect?.value);
        if ($('ol-mgr-slot-custom-inputs')) $('ol-mgr-slot-custom-inputs').hidden = usingPool;
        if ($('ol-mgr-slot-conflict-wrap')) $('ol-mgr-slot-conflict-wrap').hidden = usingPool;

        slotSourcePicker.render();
        renderSourceDraftRows('ol-mgr-slot-draft-sources', slotDraftSources, { withAudio: true, withFraming: true });

        const placeSel = $('ol-mgr-slot-place-scene');
        const placeField = placeSel?.closest('.ol-grid2');
        if (placeField) placeField.hidden = Boolean(editingSlotId);
        if (placeSel) {
            const prev = placeSel.value;
            const currentScene = hooks.getContext().sceneName || '';
            const scenes = hostSceneChoices();
            placeSel.innerHTML = '<option value="">Do not place yet</option>'
                + scenes.map(sc => `<option value="${esc(sc)}">${esc(sc)}${sc === currentScene ? ' (current)' : ''}</option>`).join('');
            if (prev && scenes.includes(prev)) placeSel.value = prev;
        }
        const placing = !editingSlotId && Boolean(placeSel?.value);
        if ($('ol-mgr-slot-place-mode-wrap')) $('ol-mgr-slot-place-mode-wrap').hidden = !placing;
        const bordered = placing && $('ol-mgr-slot-place-mode')?.value === 'bordered';
        if ($('ol-mgr-slot-border-wrap')) $('ol-mgr-slot-border-wrap').hidden = !bordered;
        const borderSel = $('ol-mgr-slot-border-profile');
        if (borderSel && borderState) {
            const prev = borderSel.value;
            borderSel.innerHTML = '<option value="none">No Border</option>'
                + (borderState.profiles || []).map(p => `<option value="${esc(p.id)}">${esc(p.name || p.id)}</option>`).join('');
            if (prev) borderSel.value = prev;
        }
    }

    function renderSceneAudioCombo(chipsId, searchId, resultsId, items, candidates, pickAttr, removeAttr, iconHtml, placeholderEmpty, placeholderMore, openResults = false) {
        const chipsEl = $(chipsId);
        const searchEl = $(searchId);
        const resultsEl = $(resultsId);
        if (chipsEl) {
            chipsEl.innerHTML = items.map((name, idx) =>
                `<span class="ol-audio-chip">${iconHtml}<span>${esc(name)}</span><button type="button" ${removeAttr}="${idx}" aria-label="Remove ${esc(name)}">${ICONS.close}</button></span>`
            ).join('');
            chipsEl.hidden = items.length === 0;
        }
        if (searchEl) searchEl.placeholder = items.length ? placeholderMore : placeholderEmpty;
        if (resultsEl) {
            const available = candidates.filter(name => !items.includes(name));
            renderAudioComboOptions(resultsEl, available, searchEl?.value || '', pickAttr);
            if (!openResults) resultsEl.hidden = true;
        }
    }

    function renderSceneAudioEditor() {
        const scenes = [...new Set([...(catalog.scenes || []).map(s => s.sceneName || s), ...hostSceneChoices()].filter(Boolean))].sort((a, b) => a.localeCompare(b));
        const audioList = allAudioCandidates();
        renderSceneAudioCombo('ol-mgr-sa-scenes-chips', 'ol-mgr-sa-scenes-search', 'ol-mgr-sa-scenes-results', saDraftScenes, scenes, 'data-sa-scene-pick', 'data-sa-scene-remove', ICONS.video, 'Filter & add OBS scene…', 'Filter & add another OBS scene…');
        renderSceneAudioCombo('ol-mgr-sa-mute-chips', 'ol-mgr-sa-mute-search', 'ol-mgr-sa-mute-results', saDraftMute, audioList, 'data-sa-mute-pick', 'data-sa-mute-remove', ICONS.volumeOff, 'Filter & add audio to mute (e.g. Music)…', 'Filter & add another input to mute…');
        renderSceneAudioCombo('ol-mgr-sa-unmute-chips', 'ol-mgr-sa-unmute-search', 'ol-mgr-sa-unmute-results', saDraftUnmute, audioList, 'data-sa-unmute-pick', 'data-sa-unmute-remove', ICONS.volumeOn, 'Filter & add audio to unmute (e.g. Safari Audio)…', 'Filter & add another input to unmute…');
    }

    function renderSceneAudioList() {
        const list = $('ol-mgr-scene-audio-list');
        if (!list) return;
        const allRules = sceneAudioRules();
        if ($('ol-mgr-scene-audio-count')) $('ol-mgr-scene-audio-count').textContent = String(allRules.length);
        if (!allRules.length) {
            list.innerHTML = '<div class="ol-state-help">No scene audio rules yet. Use this for standalone scenes without a Source Slot that should auto-mute Music or unmute app audio when live.</div>';
            return;
        }
        const activeScenes = new Set(catalog.activeProgramScenes || []);
        if (catalog.currentProgramScene) activeScenes.add(catalog.currentProgramScene);
        list.innerHTML = allRules.map(rule => {
            const isEnabled = rule.enabled !== false;
            const isLive = isEnabled && (rule.scenes || []).some(sc => activeScenes.has(sc));
            const muteCount = (rule.muteSources || []).length;
            const unmuteCount = (rule.unmuteSources || []).length;
            return `<div class="ol-mgr-card" data-sa-rule-id="${esc(rule.id)}" style="${isEnabled ? '' : 'opacity:0.65;'}">
                <div class="ol-mgr-card-head">
                    <div class="ol-mgr-card-title">
                        <strong>${esc(rule.name)}</strong>
                        <span>${esc((rule.scenes || []).join(', '))}</span>
                    </div>
                    <div class="ol-toolbar-group">
                        ${isLive ? '<span class="ol-sync-pill is-ok" style="padding:1px 7px;font-size:10px;">Live</span>' : ''}
                        ${!isEnabled ? '<span class="ol-pill">Disabled</span>' : ''}
                        ${muteCount ? `<span class="ol-pill" title="Auto-mutes: ${esc(rule.muteSources.join(', '))}${rule.restoreOnExit !== false ? ' (auto-restores on exit)' : ''}">Mute: ${esc(muteCount === 1 ? rule.muteSources[0] : `${muteCount} inputs`)}</span>` : ''}
                        ${unmuteCount ? `<span class="ol-pill beta" title="Auto-unmutes: ${esc(rule.unmuteSources.join(', '))}">Unmute: ${esc(unmuteCount === 1 ? rule.unmuteSources[0] : `${unmuteCount} inputs`)}</span>` : ''}
                    </div>
                </div>
                <div class="ol-toolbar-group">
                    <button type="button" class="btn btn-secondary btn-sm" data-sa-toggle="${esc(rule.id)}"${busy ? ' disabled' : ''}>${isEnabled ? 'Disable' : 'Enable'}</button>
                    <button type="button" class="btn btn-secondary btn-sm" data-sa-edit="${esc(rule.id)}">Edit</button>
                    <button type="button" class="btn btn-secondary btn-sm" data-sa-delete="${esc(rule.id)}">Delete</button>
                </div>
            </div>`;
        }).join('');
    }

    function renderPoolsList() {
        const list = $('ol-mgr-pool-list');
        if (!list) return;
        const allPools = pools();
        if ($('ol-mgr-pool-count')) $('ol-mgr-pool-count').textContent = String(allPools.length);
        if (!allPools.length) {
            list.innerHTML = '<div class="ol-state-help">No source pools yet. Create a pool (for example "Cameras" or "Consoles") to share inputs, audio routing, and Swap/Exclusive rules across multiple slots.</div>';
            return;
        }
        list.innerHTML = allPools.map(pool => {
            const linkedSlots = slots().filter(s => s.poolId === pool.id);
            const audioCount = pool.sources.filter(s => (s.audioSources || []).length && s.audioMode === 'follow').length;
            const disabledCount = pool.sources.filter(s => s.disabled).length;
            const activeCount = pool.sources.length - disabledCount;
            const inputSummary = disabledCount
                ? `${activeCount}/${pool.sources.length} enabled`
                : `${pool.sources.length} input${pool.sources.length === 1 ? '' : 's'}`;
            return `<div class="ol-mgr-card" data-pool-id="${esc(pool.id)}">
                <div class="ol-mgr-card-head">
                    <div class="ol-mgr-card-title">
                        <strong>${esc(pool.name)}</strong>
                        <span>${inputSummary} · ${linkedSlots.length} linked slot${linkedSlots.length === 1 ? '' : 's'}</span>
                    </div>
                    <div class="ol-toolbar-group">
                        <span class="ol-pill">${esc(CONFLICT_LABELS[pool.conflictMode] || pool.conflictMode)}</span>
                        ${audioCount ? `<span class="ol-pill beta">Audio-Follow (${audioCount})</span>` : ''}
                        ${(pool.exclusiveAudioSources || []).length ? `<span class="ol-pill" title="Mutually exclusive with: ${esc(pool.exclusiveAudioSources.join(', '))}${pool.restoreExclusiveAudio ? ' (auto-restores when silent/PiP)' : ''}">Exclusive: ${esc(pool.exclusiveAudioSources.length === 1 ? pool.exclusiveAudioSources[0] : `${pool.exclusiveAudioSources.length} inputs`)}</span>` : ''}
                    </div>
                </div>
                <div class="ol-pool-bus">
                    ${pool.sources.map(src => {
                        const owners = linkedSlots.filter(sl => sl.selectedSource === src.sourceName);
                        const routed = owners.length > 0;
                        const isDisabled = Boolean(src.disabled);
                        return `<div class="ol-pool-node${routed ? ' is-routed' : ''}${isDisabled ? ' is-disabled' : ''}">
                            <div class="ol-pool-node-head">
                                <span style="color:${isDisabled ? 'var(--text-muted)' : (routed ? '#4ade80' : 'var(--text-muted)')};display:inline-flex;">${ICONS.video}</span>
                                <span class="ol-pool-node-name" title="${esc(src.sourceName)}">${esc(src.sourceName)}</span>
                                <button type="button" class="ol-pool-toggle-btn${isDisabled ? ' is-disabled' : ''}" data-pool-toggle-source="${esc(pool.id)}" data-pool-source-name="${esc(src.sourceName)}" aria-pressed="${!isDisabled}" title="${isDisabled ? `Enable "${esc(src.sourceName)}" in "${esc(pool.name)}"` : `Disable "${esc(src.sourceName)}" in "${esc(pool.name)}" (skips in cycle & switchers, keeps settings)`}" aria-label="${isDisabled ? 'Enable' : 'Disable'} ${esc(src.sourceName)}"${busy ? ' disabled' : ''}>${isDisabled ? ICONS.eyeOff : ICONS.eye}</button>
                            </div>
                            <div class="ol-pool-node-meta">
                                ${isDisabled ? '<span class="ol-mini-tag" style="color:#f87171;border-color:rgba(248,113,113,0.4);">Disabled</span>' : ''}
                                ${routed
                                    ? owners.map(sl => `<span class="ol-sync-pill is-ok" style="padding:1px 6px;font-size:10px;">${ICONS.check}${esc(sl.name)}</span>`).join('')
                                    : (!isDisabled ? '<span class="ol-mini-tag">Idle</span>' : '')}
                                ${renderAudioBadge(src)}
                            </div>
                        </div>`;
                    }).join('')}
                </div>
                <div class="ol-toolbar-group">
                    <button type="button" class="btn btn-secondary btn-sm" data-pool-edit="${esc(pool.id)}">Edit Pool</button>
                    <button type="button" class="btn btn-secondary btn-sm" data-pool-delete="${esc(pool.id)}">Delete</button>
                </div>
            </div>`;
        }).join('');
    }

    function renderSlotsList() {
        const list = $('ol-mgr-slot-list');
        if (!list) return;
        const allSlots = slots();
        const allPools = pools();
        if ($('ol-mgr-slot-count')) $('ol-mgr-slot-count').textContent = String(allSlots.length);
        if ($('ol-slots-tab-count')) $('ol-slots-tab-count').textContent = String(allSlots.length);

        // Validate focus target still exists
        if (focusedSlotId && !allSlots.some(s => s.id === focusedSlotId)) {
            focusedSlotId = '';
            persistFocusedSlot();
        }
        const focusBar = $('ol-mgr-slot-focus-bar');
        const focusSelect = $('ol-mgr-slot-focus-select');
        const toggleCollapseBtn = $('ol-mgr-slots-toggle-collapse');

        if (!allSlots.length) {
            if (focusBar) focusBar.hidden = true;
            if (toggleCollapseBtn) toggleCollapseBtn.hidden = true;
            list.innerHTML = '<div class="ol-state-help">No global slots yet. Click "Create Slot in OBS" to let StreamPulse create the nested OBS scene and add your inputs automatically.</div>';
            return;
        }

        if (focusBar) {
            focusBar.hidden = !focusedSlotId;
            if (focusedSlotId && focusSelect) {
                focusSelect.innerHTML = allSlots.map(s => `<option value="${esc(s.id)}"${s.id === focusedSlotId ? ' selected' : ''}>${esc(s.name)}</option>`).join('');
            }
        }
        if (toggleCollapseBtn) {
            const showCollapseAll = allSlots.length > 1 && !focusedSlotId;
            toggleCollapseBtn.hidden = !showCollapseAll;
            if (showCollapseAll) {
                const allCollapsed = allSlots.every(s => collapsedSlotIds.has(s.id));
                toggleCollapseBtn.textContent = allCollapsed ? 'Expand All' : 'Collapse All';
            }
        }

        const visibleSlots = focusedSlotId ? allSlots.filter(s => s.id === focusedSlotId) : allSlots;
        const canReorder = allSlots.length > 1 && !focusedSlotId;
        const canFocus = allSlots.length > 1 || Boolean(focusedSlotId);
        const scenes = hostSceneChoices();
        const currentScene = hooks.getContext().sceneName || '';
        const borderProfiles = borderState?.profiles || [];
        const profileNameById = new Map(borderProfiles.map(p => [p.id, p.name || p.id]));

        list.innerHTML = visibleSlots.map(slot => {
            const pool = slot.poolId ? allPools.find(p => p.id === slot.poolId) : null;
            const mode = pool?.conflictMode || slot.conflictMode || 'swap';
            const sync = catalog.connected ? (catalog.slotSync?.[slot.id] || null) : null;
            const isInSync = sync?.status === 'in_sync';
            const isDrift = Boolean(sync && sync.status !== 'in_sync');
            const missingSet = new Set(sync?.missingSources || []);
            const placements = sync?.placements || [];
            const isFocused = focusedSlotId === slot.id;
            const isCollapsed = !isFocused && collapsedSlotIds.has(slot.id);

            let syncPill = '<span class="ol-sync-pill is-off"><span class="ol-sync-dot"></span>OBS Offline</span>';
            if (sync) {
                if (sync.status === 'in_sync') {
                    syncPill = `<span class="ol-sync-pill is-ok" title="${esc(sync.detail)}">${ICONS.check}In Sync</span>`;
                } else if (sync.status === 'missing_scene') {
                    syncPill = `<span class="ol-sync-pill is-err" title="${esc(sync.detail)}">${ICONS.warn}Not in OBS</span>`;
                } else if (sync.status === 'missing_inputs') {
                    syncPill = `<span class="ol-sync-pill is-warn" title="${esc(sync.detail)}">${ICONS.warn}Missing Inputs</span>`;
                } else if (sync.status === 'extra_inputs') {
                    syncPill = `<span class="ol-sync-pill is-warn" title="${esc(sync.detail)}">${ICONS.warn}Extra in OBS</span>`;
                } else {
                    syncPill = `<span class="ol-sync-pill is-warn" title="${esc(sync.detail)}">${ICONS.warn}OBS Drift</span>`;
                }
            }

            const tr = slot.transition || {};
            const showKind = tr.showKind || 'none';
            const hideKind = tr.hideKind || 'none';
            const trSummary = (showKind === 'none' && hideKind === 'none')
                ? 'Switch transition: Instant'
                : `Switch transition: ${TR_LABEL[showKind] || showKind} (${tr.showDurationMs ?? 300}ms) / ${TR_LABEL[hideKind] || hideKind} (${tr.hideDurationMs ?? 300}ms)`;
            const kindOpts = cur => TR_KINDS.map(([val, label]) => `<option value="${val}"${cur === val ? ' selected' : ''}>${label}</option>`).join('');

            const isHiddenActive = slot.selectedSource === '' && slot.emptyMode !== 'standby';
            const isStandbyActive = slot.selectedSource === '' && slot.emptyMode === 'standby';
            const showPlaceByDefault = catalog.connected && placements.length === 0;
            const activeRouteLabel = slot.selectedSource
                ? slot.selectedSource
                : (isStandbyActive ? (slot.standbySource ? `Standby · ${slot.standbySource}` : 'Standby') : 'Hidden');
            const activeRouteClass = slot.selectedSource
                ? ''
                : (isStandbyActive ? ' is-standby' : ' is-hidden-route');
            const hasFollowAudio = (slot.sources || []).some(s => s.audioMode === 'follow' && (s.audioSources || []).length > 0);
            const mutedScenesSet = new Set(Array.isArray(slot.mutedScenes) ? slot.mutedScenes : []);
            const activeScenesList = Array.isArray(catalog.activeProgramScenes) && catalog.activeProgramScenes.length
                ? catalog.activeProgramScenes
                : (catalog.currentProgramScene ? [catalog.currentProgramScene] : []);
            const matchedMutedScene = activeScenesList.find(sc => mutedScenesSet.has(sc)) || '';
            const mutedByProgramScene = Boolean(matchedMutedScene);
            const audioBtnClass = slot.audioMuted ? ' is-muted' : (mutedByProgramScene ? ' is-scene-muted' : ' is-live');
            const audioBtnLabel = slot.audioMuted ? 'Muted' : (mutedByProgramScene ? 'PiP Muted' : 'Audio');
            const audioBtnTitle = slot.audioMuted
                ? 'Slot linked audio is muted — click to unmute'
                : (mutedByProgramScene
                    ? `Auto-muted by active OBS scene "${matchedMutedScene}" (PiP) — click to mute slot everywhere`
                    : 'Linked follow audio is active — click to mute this slot');

            return `<div class="ol-mgr-card${isDrift ? ' is-drift' : ''}${isCollapsed ? ' is-collapsed' : ''}${isFocused ? ' is-focused' : ''}" data-mgr-slot-id="${esc(slot.id)}">
                <div class="ol-mgr-card-head">
                    <div class="ol-mgr-card-head-left">
                        ${canReorder ? `<button type="button" class="ol-state-grip ol-mgr-slot-grip" draggable="true" data-mgr-slot-grip="${esc(slot.id)}" title="Drag to reorder slot" aria-label="Drag to reorder ${esc(slot.name)}"${busy ? ' disabled' : ''}>${ICONS.grip}</button>` : ''}
                        ${!isFocused ? `<button type="button" class="ol-icon-btn ol-mgr-collapse-btn" data-mgr-slot-collapse="${esc(slot.id)}" aria-expanded="${!isCollapsed}" title="${isCollapsed ? 'Expand slot' : 'Collapse slot'}" aria-label="${isCollapsed ? 'Expand' : 'Collapse'} ${esc(slot.name)}">${ICONS.chevron}</button>` : ''}
                        <div class="ol-mgr-card-title"${isCollapsed ? ` title="Click to expand ${esc(slot.name)}"` : ''}>
                            <strong>${esc(slot.name)}</strong>
                            ${!isCollapsed ? `<span title="OBS nested scene: ${esc(slot.slotScene)} · ${slot.width}×${slot.height} · Rule: ${esc(CONFLICT_LABELS[mode] || mode)}">${esc(slot.slotScene)} · ${slot.width}&times;${slot.height}${pool ? ` · ${esc(pool.name)}` : ` · ${esc(CONFLICT_LABELS[mode] || mode)}`}</span>` : ''}
                        </div>
                    </div>
                    <div class="ol-toolbar-group">
                        ${isCollapsed ? `<span class="ol-mgr-slot-active-pill${activeRouteClass}" title="Active route: ${esc(activeRouteLabel)}">${esc(activeRouteLabel)}</span>` : ''}
                        ${hasFollowAudio ? `<button type="button" class="ol-slot-audio-pill${audioBtnClass}" data-mgr-slot-audio="${esc(slot.id)}" aria-pressed="${Boolean(slot.audioMuted)}" title="${esc(audioBtnTitle)}"${busy ? ' disabled' : ''}>${(slot.audioMuted || mutedByProgramScene) ? ICONS.volumeOff : ICONS.volumeOn}<span>${audioBtnLabel}</span></button>` : ''}
                        ${syncPill}
                        ${canFocus ? `<button type="button" class="ol-icon-btn ol-mgr-focus-btn${isFocused ? ' is-active' : ''}" data-mgr-slot-focus="${esc(slot.id)}" aria-pressed="${isFocused}" title="${isFocused ? 'Exit focus mode (show all slots)' : 'Focus only this slot'}" aria-label="${isFocused ? 'Exit focus for' : 'Focus'} ${esc(slot.name)}">${ICONS.focus}</button>` : ''}
                        <button type="button" class="btn btn-secondary btn-sm" data-mgr-edit-btn="${esc(slot.id)}"${busy ? ' disabled' : ''}>Edit</button>
                    </div>
                </div>
                <div class="ol-mgr-slot-body"${isCollapsed ? ' hidden' : ''}>
                    ${isDrift ? `<div class="ol-mgr-drift-banner">${ICONS.warn}<span>${esc(sync.detail)}</span><button type="button" class="btn btn-primary btn-sm" data-mgr-sync-btn="${esc(slot.id)}"${busy ? ' disabled' : ''} style="margin-left:auto;">Sync to OBS</button></div>` : ''}
                    <div class="ol-slot-bus" role="group" aria-label="Active source switcher for ${esc(slot.name)}">
                        ${slot.sources.filter(src => !src.disabled || slot.selectedSource === src.sourceName).map(src => {
                            const active = slot.selectedSource === src.sourceName;
                            const missing = missingSet.has(src.sourceName);
                            const thumbUrl = thumbsEnabled ? (thumbnails.get(src.sourceName) || '') : '';
                            return `<button type="button" class="ol-slot-tile${active ? ' is-active' : ''}${missing ? ' is-missing' : ''}${thumbsEnabled ? ' has-thumb' : ''}" data-mgr-slot-tile="${esc(slot.id)}" data-mgr-slot-source="${esc(src.sourceName)}"${busy ? ' disabled' : ''} aria-pressed="${active ? 'true' : 'false'}" title="${esc(src.sourceName)}${src.disabled ? ' — Disabled in pool' : ''}${missing ? ' — Missing in OBS (click Sync to OBS)' : ''}">
                                ${thumbsEnabled ? `<div class="ol-slot-tile-preview"><img class="ol-slot-tile-thumb" data-thumb-src="${esc(src.sourceName)}"${thumbUrl ? ` src="${esc(thumbUrl)}"` : ' hidden'} alt=""></div>` : ''}
                                <div class="ol-slot-tile-top">
                                    <span class="ol-slot-tile-icon">${active ? ICONS.check : ICONS.video}</span>
                                    <span class="ol-mini-tag">${esc(FIT_LABELS[src.fit] || 'Fill')}</span>
                                </div>
                                <span class="ol-slot-tile-name">${esc(src.sourceName)}</span>
                                <div class="ol-slot-tile-sub">
                                    ${src.disabled ? '<span class="ol-mini-tag" style="color:#f87171;border-color:rgba(248,113,113,0.4);">Disabled</span>' : ''}
                                    ${missing ? '<span class="ol-mini-tag" style="color:#fbbf24;border-color:rgba(251,191,36,0.45);">Not in OBS</span>' : ''}
                                    ${renderAudioBadge(src)}
                                </div>
                            </button>`;
                        }).join('')}
                    </div>
                    <div class="ol-slot-empty-bar" role="group" aria-label="Empty modes for ${esc(slot.name)}">
                        <button type="button" class="ol-slot-empty-btn is-hidden-tile${isHiddenActive ? ' is-active' : ''}" data-mgr-slot-tile="${esc(slot.id)}" data-mgr-slot-source="" data-empty-mode="hidden"${busy ? ' disabled' : ''} aria-pressed="${isHiddenActive ? 'true' : 'false'}" title="Hide content and all frame decoration">
                            <span class="ol-slot-tile-icon">${isHiddenActive ? ICONS.check : ICONS.eyeOff}</span>
                            <span>Hidden</span>
                        </button>
                        <button type="button" class="ol-slot-empty-btn is-standby-tile${isStandbyActive ? ' is-active' : ''}" data-mgr-slot-tile="${esc(slot.id)}" data-mgr-slot-source="" data-empty-mode="standby"${busy ? ' disabled' : ''} aria-pressed="${isStandbyActive ? 'true' : 'false'}" title="Keep the border; show ${esc(slot.standbySource || 'the border profile standby background')}">
                            <span class="ol-slot-tile-icon">${isStandbyActive ? ICONS.check : ICONS.frame}</span>
                            <span>Standby${slot.standbySource ? ` · ${esc(slot.standbySource)}` : ''}</span>
                        </button>
                    </div>
                    <div class="ol-slot-placements-bar">
                        <div class="ol-slot-placements-left">
                            <span class="ol-slot-placements-label">Scenes</span>
                            ${catalog.connected && placements.length ? `<div class="ol-placement-chips">
                                ${placements.map(pl => {
                                    const profLabel = pl.borderProfileId && pl.borderProfileId !== 'none'
                                        ? ` · ${profileNameById.get(pl.borderProfileId) || pl.borderProfileId}`
                                        : '';
                                    const isSceneMuted = mutedScenesSet.has(pl.sceneName);
                                    const chipHtml = `<button type="button" class="ol-placement-chip ${pl.mode === 'bordered' ? 'is-bordered' : 'is-bare'}" data-mgr-inspect-scene="${esc(pl.sceneName)}" data-mgr-inspect-source="${esc(pl.sourceName)}" title="Inspect ${esc(pl.sourceName)} on Stage in ${esc(pl.sceneName)}">
                                        ${pl.mode === 'bordered' ? ICONS.frame : ICONS.bare}
                                        <span>${esc(pl.sceneName)}</span>
                                        <span style="opacity:0.75;font-weight:500;">${pl.mode === 'bordered' ? `Border${esc(profLabel)}` : 'Bare'}</span>
                                    </button>`;
                                    if (!hasFollowAudio) return chipHtml;
                                    return `<span class="ol-placement-group">${chipHtml}<button type="button" class="ol-placement-audio-btn${isSceneMuted ? ' is-muted' : ''}" data-mgr-scene-mute-slot="${esc(slot.id)}" data-mgr-scene-mute-name="${esc(pl.sceneName)}" aria-pressed="${isSceneMuted}" title="${isSceneMuted ? `PiP audio muted on "${esc(pl.sceneName)}" — click to allow audio here` : `Mute "${esc(slot.name)}" audio when OBS is on "${esc(pl.sceneName)}" (PiP)`}"${busy ? ' disabled' : ''}>${isSceneMuted ? `${ICONS.volumeOff}<span>PiP</span>` : ICONS.volumeOn}</button></span>`;
                                }).join('')}
                            </div>` : `<span class="ol-slot-placements-empty">${catalog.connected ? 'Not placed yet' : 'Connect OBS to inspect'}</span>`}
                        </div>
                        <button type="button" class="btn btn-secondary btn-sm ol-place-toggle-btn" data-mgr-place-toggle="${esc(slot.id)}" aria-expanded="${showPlaceByDefault ? 'true' : 'false'}"${busy ? ' disabled' : ''}>+ Place</button>
                    </div>
                    <div class="ol-mgr-place-row" data-mgr-place-panel="${esc(slot.id)}"${showPlaceByDefault ? '' : ' hidden'}>
                        <select class="input" data-mgr-place-scene aria-label="Target scene for ${esc(slot.name)}">
                            ${scenes.filter(sc => sc !== slot.slotScene).map(sc => `<option value="${esc(sc)}"${sc === currentScene ? ' selected' : ''}>${esc(sc)}</option>`).join('') || '<option value="">No host scenes</option>'}
                        </select>
                        <select class="input" data-mgr-place-mode aria-label="Placement mode for ${esc(slot.name)}">
                            <option value="bare">Bare (Fullscreen / Borderless)</option>
                            ${borderProfiles.length
                                ? borderProfiles.map(p => `<option value="bordered:${esc(p.id)}">Border Frame: ${esc(p.name || p.id)}</option>`).join('')
                                : '<option value="bordered:none">Border Frame (assign later)</option>'}
                        </select>
                        <button type="button" class="btn btn-primary btn-sm" data-mgr-place-btn="${esc(slot.id)}"${busy ? ' disabled' : ''}>Place in Scene</button>
                    </div>
                    <div class="ol-mgr-card-foot">
                        <details class="ol-mgr-tr-details">
                            <summary>${esc(trSummary)}</summary>
                            <div class="ol-mgr-tr-body">
                                <div class="ol-grid2">
                                    <label class="ol-field">Show incoming<select class="input" data-mgr-tr-show-kind>${kindOpts(showKind)}</select></label>
                                    <label class="ol-field">Show (ms)<input class="input" type="number" min="0" max="3000" step="50" data-mgr-tr-show-dur value="${Number(tr.showDurationMs ?? 300)}"></label>
                                </div>
                                <label class="ol-field" data-mgr-tr-show-dir-wrap${HAS_DIR(showKind) ? '' : ' hidden'}>Show direction
                                    <select class="input" data-mgr-tr-show-dir>
                                        <option value="right"${(tr.showDir || 'right') === 'right' ? ' selected' : ''}>From Left (Move Right)</option>
                                        <option value="left"${tr.showDir === 'left' ? ' selected' : ''}>From Right (Move Left)</option>
                                        <option value="down"${tr.showDir === 'down' ? ' selected' : ''}>From Top (Move Down)</option>
                                        <option value="up"${tr.showDir === 'up' ? ' selected' : ''}>From Bottom (Move Up)</option>
                                    </select>
                                </label>
                                <div class="ol-grid2">
                                    <label class="ol-field">Hide outgoing<select class="input" data-mgr-tr-hide-kind>${kindOpts(hideKind)}</select></label>
                                    <label class="ol-field">Hide (ms)<input class="input" type="number" min="0" max="3000" step="50" data-mgr-tr-hide-dur value="${Number(tr.hideDurationMs ?? 300)}"></label>
                                </div>
                                <label class="ol-field" data-mgr-tr-hide-dir-wrap${HAS_DIR(hideKind) ? '' : ' hidden'}>Hide direction
                                    <select class="input" data-mgr-tr-hide-dir>
                                        <option value="left"${(tr.hideDir || 'left') === 'left' ? ' selected' : ''}>To Left</option>
                                        <option value="right"${tr.hideDir === 'right' ? ' selected' : ''}>To Right</option>
                                        <option value="up"${tr.hideDir === 'up' ? ' selected' : ''}>To Top</option>
                                        <option value="down"${tr.hideDir === 'down' ? ' selected' : ''}>To Bottom</option>
                                    </select>
                                </label>
                                <button type="button" class="btn btn-secondary btn-sm" data-mgr-tr-apply="${esc(slot.id)}"${busy ? ' disabled' : ''}>Apply Show/Hide to Slot</button>
                            </div>
                        </details>
                        <div class="ol-toolbar-group ol-mgr-quiet-actions">
                            <button type="button" class="btn btn-secondary btn-sm" data-mgr-autocrop-btn="${esc(slot.id)}"${busy || !catalog.connected || !slot.selectedSource ? ' disabled' : ''} title="${slot.selectedSource ? `Auto-detect and trim black bars on ${esc(slot.name)}` : 'Select an input before auto-cropping'}">Auto-Crop</button>
                            ${!isDrift ? `<button type="button" class="btn btn-secondary btn-sm" data-mgr-sync-btn="${esc(slot.id)}"${busy ? ' disabled' : ''} title="Re-sync slot scene inputs in OBS">${isInSync ? 'Re-sync' : 'Sync OBS'}</button>` : ''}
                            <button type="button" class="btn btn-secondary btn-sm" data-mgr-delete-btn="${esc(slot.id)}"${busy ? ' disabled' : ''}>Remove</button>
                        </div>
                    </div>
                </div>
            </div>`;
        }).join('');
    }

    function render() {
        renderSyncBar();
        renderRoutingStrip();
        renderPoolEditor();
        renderSlotWizard();
        renderPoolsList();
        renderSceneAudioEditor();
        renderSceneAudioList();
        renderSlotsList();
    }

    // --- THUMBNAILS, ROUTING PRESETS & QUICK SWAP EVENTS ---
    listen($('ol-mgr-thumbs-toggle'), 'change', e => {
        thumbsEnabled = Boolean(e.target.checked);
        try { localStorage.setItem(THUMBS_STORAGE_KEY, thumbsEnabled ? '1' : '0'); } catch { /* Optional storage. */ }
        renderSlotsList();
        if (thumbsEnabled) scheduleThumbnails(true);
        else stopThumbnails();
    });
    listen($('ol-mgr-preset-new'), 'click', () => {
        if ($('ol-mgr-preset-name')) $('ol-mgr-preset-name').value = '';
        if ($('ol-mgr-preset-desc')) $('ol-mgr-preset-desc').value = '';
        if ($('ol-mgr-preset-form')) $('ol-mgr-preset-form').hidden = false;
        renderRoutingStrip();
        $('ol-mgr-preset-name')?.focus();
    });
    listen($('ol-mgr-preset-cancel'), 'click', () => {
        if ($('ol-mgr-preset-form')) $('ol-mgr-preset-form').hidden = true;
    });
    listen($('ol-mgr-preset-save'), 'click', async () => {
        if (busy) return;
        const name = $('ol-mgr-preset-name')?.value.trim();
        const description = $('ol-mgr-preset-desc')?.value.trim() || '';
        if (!name) { hooks.notice('Give this Slot Routing Preset a name.'); return; }
        busy = true; render();
        try {
            const res = await hooks.api('/api/obs-layout/source-slot-presets', {
                method: 'POST',
                body: JSON.stringify({ name, description, captureCurrent: true })
            });
            hooks.setState(res.state);
            if ($('ol-mgr-preset-form')) $('ol-mgr-preset-form').hidden = true;
            hooks.notice(`Saved Slot Routing Preset "${res.preset.name}".`);
        } catch (err) {
            hooks.notice(`Routing Preset: ${err.message}`);
        } finally {
            busy = false; render();
        }
    });
    listen($('ol-mgr-preset-list'), 'click', async e => {
        const applyBtn = e.target.closest('[data-preset-apply]');
        if (applyBtn && !busy) {
            const id = applyBtn.dataset.presetApply;
            busy = true; render();
            try {
                const res = await hooks.api('/api/obs-layout/source-slot-presets/apply', {
                    method: 'POST',
                    body: JSON.stringify({ id })
                });
                hooks.setState(res.state);
                await refreshCatalog();
                const skippedNote = res.skipped?.length ? ` (${res.skipped.length} skipped)` : '';
                hooks.notice(`Recalled routing preset "${res.preset.name}" across ${res.updatedSlots?.length || 0} slot(s)${skippedNote}.`);
            } catch (err) {
                hooks.notice(`Routing Preset: ${err.message}`);
            } finally {
                busy = false; render();
            }
            return;
        }
        const updateBtn = e.target.closest('[data-preset-update]');
        if (updateBtn && !busy) {
            const preset = presets().find(p => p.id === updateBtn.dataset.presetUpdate);
            if (!preset) return;
            busy = true; render();
            try {
                const assignments = slots().map(s => ({ slotId: s.id, sourceName: s.selectedSource ?? '', ...(s.emptyMode === 'standby' ? { emptyMode: 'standby' } : {}) }));
                const res = await hooks.api('/api/obs-layout/source-slot-presets', {
                    method: 'POST',
                    body: JSON.stringify({
                        id: preset.id,
                        name: preset.name,
                        description: preset.description || '',
                        assignments
                    })
                });
                hooks.setState(res.state);
                hooks.notice(`Updated routing preset "${res.preset.name}" from current live slots.`);
            } catch (err) {
                hooks.notice(`Routing Preset: ${err.message}`);
            } finally {
                busy = false; render();
            }
            return;
        }
        const delBtn = e.target.closest('[data-preset-delete]');
        if (delBtn && !busy) {
            const preset = presets().find(p => p.id === delBtn.dataset.presetDelete);
            if (!preset) return;
            hooks.confirm({
                title: `Delete Routing Preset "${preset.name}"?`,
                desc: 'Companion triggers referencing this preset ID will stop working. Your Source Slots are unaffected.',
                okLabel: 'Delete Preset',
                danger: true,
                onConfirm: async () => {
                    busy = true; render();
                    try {
                        const res = await hooks.api(`/api/obs-layout/source-slot-presets/${encodeURIComponent(preset.id)}`, { method: 'DELETE' });
                        hooks.setState(res.state);
                        hooks.notice(`Deleted routing preset "${preset.name}".`);
                    } catch (err) {
                        hooks.notice(`Routing Preset: ${err.message}`);
                    } finally {
                        busy = false; render();
                    }
                }
            });
        }
    });
    listen($('ol-mgr-swap-a'), 'change', () => {
        const a = $('ol-mgr-swap-a')?.value;
        const b = $('ol-mgr-swap-b')?.value;
        if ($('ol-mgr-swap-btn')) $('ol-mgr-swap-btn').disabled = busy || !a || !b || a === b;
    });
    listen($('ol-mgr-swap-b'), 'change', () => {
        const a = $('ol-mgr-swap-a')?.value;
        const b = $('ol-mgr-swap-b')?.value;
        if ($('ol-mgr-swap-btn')) $('ol-mgr-swap-btn').disabled = busy || !a || !b || a === b;
    });
    listen($('ol-mgr-swap-btn'), 'click', async () => {
        if (busy) return;
        const slotA = $('ol-mgr-swap-a')?.value;
        const slotB = $('ol-mgr-swap-b')?.value;
        if (!slotA || !slotB || slotA === slotB) return;
        busy = true; render();
        try {
            const res = await hooks.api('/api/obs-layout/source-slots/swap', {
                method: 'POST',
                body: JSON.stringify({ slotA, slotB })
            });
            hooks.setState(res.state);
            await refreshCatalog();
            const aName = slots().find(s => s.id === slotA)?.name || slotA;
            const bName = slots().find(s => s.id === slotB)?.name || slotB;
            hooks.notice(`Swapped active inputs between "${aName}" and "${bName}".`);
        } catch (err) {
            hooks.notice(`Swap Slots: ${err.message}`);
        } finally {
            busy = false; render();
        }
    });

    // Shared drag-and-drop, multi-audio, and framing bindings for draft source lists
    function bindDraftSourceList(containerId, getList, onRender) {
        const container = $(containerId);
        listen(container, 'mousedown', e => {
            if (e.target.closest('[data-draft-audio-pick]')) e.preventDefault();
        });
        listen(container, 'click', async e => {
            const autoCropBtn = e.target.closest('[data-draft-auto-crop]');
            if (autoCropBtn) {
                const idx = Number(autoCropBtn.dataset.draftAutoCrop);
                const src = getList()[idx];
                if (!src) return;
                autoCropBtn.disabled = true;
                try {
                    const res = await hooks.api('/api/obs-layout/auto-crop', {
                        method: 'POST',
                        body: JSON.stringify({ sourceName: src.sourceName, mode: 'slot', dryRun: true })
                    });
                    src.cropLeft = res.cropLeft || 0;
                    src.cropRight = res.cropRight || 0;
                    src.cropTop = res.cropTop || 0;
                    src.cropBottom = res.cropBottom || 0;
                    onRender();
                    hooks.notice(`Detected crop for "${src.sourceName}": L:${src.cropLeft} R:${src.cropRight} T:${src.cropTop} B:${src.cropBottom}. Save slot to apply.`);
                } catch (err) {
                    hooks.notice(`Auto-Crop: ${err.message}`);
                } finally {
                    autoCropBtn.disabled = false;
                }
                return;
            }
            const rm = e.target.closest('[data-draft-remove]');
            if (rm) {
                getList().splice(Number(rm.dataset.draftRemove), 1);
                onRender();
                return;
            }
            const audioPick = e.target.closest('[data-draft-audio-pick]');
            if (audioPick) {
                const row = audioPick.closest('[data-draft-idx]');
                const src = row && getList()[Number(row.dataset.draftIdx)];
                const added = audioPick.dataset.draftAudioPick;
                if (src && added) {
                    src.audioSources = Array.isArray(src.audioSources) ? src.audioSources : [];
                    if (!src.audioSources.includes(added) && src.audioSources.length < 16) {
                        src.audioSources.push(added);
                    }
                    onRender();
                }
                return;
            }
            const audioRm = e.target.closest('[data-draft-audio-remove]');
            if (audioRm) {
                const row = audioRm.closest('[data-draft-idx]');
                const src = row && getList()[Number(row.dataset.draftIdx)];
                if (src && Array.isArray(src.audioSources)) {
                    src.audioSources.splice(Number(audioRm.dataset.draftAudioRemove), 1);
                    onRender();
                }
            }
        });
        const updateDraftAudioSearch = inputEl => {
            const row = inputEl?.closest('[data-draft-idx]');
            const src = row && getList()[Number(row.dataset.draftIdx)];
            const resultsEl = inputEl?.parentElement?.querySelector('[data-draft-audio-results]');
            if (!src || !resultsEl) return;
            const linked = Array.isArray(src.audioSources) ? src.audioSources : [];
            const available = allAudioCandidates().filter(name => !linked.includes(name));
            renderAudioComboOptions(resultsEl, available, inputEl.value, 'data-draft-audio-pick');
            resultsEl.hidden = false;
        };
        listen(container, 'focusin', e => {
            if (e.target.dataset?.draftAudioSearch !== undefined) updateDraftAudioSearch(e.target);
        });
        listen(container, 'input', e => {
            if (e.target.dataset?.draftAudioSearch !== undefined) updateDraftAudioSearch(e.target);
        });
        listen(container, 'keydown', e => {
            if (e.target.dataset?.draftAudioSearch === undefined) return;
            const resultsEl = e.target.parentElement?.querySelector('[data-draft-audio-results]');
            if (e.key === 'Escape' && resultsEl) {
                resultsEl.hidden = true;
                e.target.blur();
            } else if (e.key === 'Enter' && resultsEl) {
                const firstOpt = resultsEl.querySelector('[data-draft-audio-pick]');
                if (firstOpt) {
                    e.preventDefault();
                    firstOpt.click();
                }
            }
        });
        listen(container, 'focusout', e => {
            const combo = e.target.closest?.('.ol-audio-combo');
            if (!combo) return;
            const next = e.relatedTarget;
            if (next && combo.contains(next)) return;
            const resultsEl = combo.querySelector('[data-draft-audio-results]');
            if (resultsEl) resultsEl.hidden = true;
        });
        listen(container, 'change', e => {
            const row = e.target.closest('[data-draft-idx]');
            if (!row) return;
            const src = getList()[Number(row.dataset.draftIdx)];
            if (!src) return;
            if (e.target.dataset.draftFit !== undefined) src.fit = e.target.value;
            if (e.target.dataset.draftAudioAdd !== undefined) {
                const added = e.target.value;
                if (added) {
                    src.audioSources = Array.isArray(src.audioSources) ? src.audioSources : [];
                    if (!src.audioSources.includes(added) && src.audioSources.length < 16) {
                        src.audioSources.push(added);
                    }
                    onRender();
                }
            }
            if (e.target.dataset.draftAudioMode !== undefined) src.audioMode = e.target.value;
            if (e.target.dataset.draftFraming !== undefined && Number.isFinite(e.target.valueAsNumber)) {
                src[e.target.dataset.draftFraming] = e.target.valueAsNumber;
            }
        });
        listen(container, 'dragstart', e => {
            const grip = e.target.closest('[data-draft-grip]');
            if (!grip) { e.preventDefault(); return; }
            draftDrag = { containerId, fromIdx: Number(grip.dataset.draftGrip) };
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', String(draftDrag.fromIdx));
            grip.closest('.ol-mgr-source-row')?.classList.add('is-dragging');
        });
        listen(container, 'dragover', e => {
            if (!draftDrag || draftDrag.containerId !== containerId) return;
            const row = e.target.closest('[data-draft-idx]');
            if (!row) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
        });
        listen(container, 'drop', e => {
            if (!draftDrag || draftDrag.containerId !== containerId) return;
            const row = e.target.closest('[data-draft-idx]');
            if (!row) return;
            e.preventDefault();
            const toIdx = Number(row.dataset.draftIdx);
            const fromIdx = draftDrag.fromIdx;
            draftDrag = null;
            if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0) return;
            const list = getList();
            const [moved] = list.splice(fromIdx, 1);
            if (moved) list.splice(toIdx, 0, moved);
            onRender();
        });
        listen(container, 'dragend', () => {
            draftDrag = null;
            container?.querySelectorAll('.is-dragging').forEach(el => el.classList.remove('is-dragging'));
        });
    }

    // --- POOL EDITOR EVENTS ---
    listen($('ol-mgr-refresh-catalog'), 'click', () => void refreshCatalog());
    listen($('ol-mgr-sync-all'), 'click', async () => {
        if (busy) return;
        const syncMap = catalog.slotSync || {};
        const drifted = slots().filter(s => syncMap[s.id] && syncMap[s.id].status !== 'in_sync');
        if (!drifted.length) return;
        busy = true; render();
        try {
            let synced = 0;
            for (const sl of drifted) {
                await hooks.api('/api/obs-layout/source-slots/sync-obs', {
                    method: 'POST',
                    body: JSON.stringify({ id: sl.id })
                });
                synced++;
            }
            await refreshCatalog();
            hooks.notice(`Synced ${synced} global slot${synced === 1 ? '' : 's'} with OBS.`);
        } catch (err) {
            hooks.notice(`Sync All: ${err.message}`);
        } finally {
            busy = false; render();
        }
    });
    listen($('ol-mgr-new-pool'), 'click', () => {
        editingPoolId = null;
        poolDraftSources = [];
        poolDraftExclusiveAudio = [];
        if ($('ol-mgr-pool-form-title')) $('ol-mgr-pool-form-title').textContent = 'Create Source Pool';
        if ($('ol-mgr-pool-name')) $('ol-mgr-pool-name').value = '';
        if ($('ol-mgr-pool-conflict')) $('ol-mgr-pool-conflict').value = 'swap';
        if ($('ol-mgr-pool-exclusive-restore')) $('ol-mgr-pool-exclusive-restore').checked = false;
        if ($('ol-mgr-pool-editor')) $('ol-mgr-pool-editor').hidden = false;
        poolSourcePicker.resetFilters();
        renderPoolEditor();
    });
    listen($('ol-mgr-pool-exclusive-search'), 'focus', () => {
        const resultsEl = $('ol-mgr-pool-exclusive-results');
        renderPoolExclusiveAudio(true);
        if (resultsEl) resultsEl.hidden = false;
    });
    listen($('ol-mgr-pool-exclusive-search'), 'input', () => {
        const resultsEl = $('ol-mgr-pool-exclusive-results');
        renderPoolExclusiveAudio(true);
        if (resultsEl) resultsEl.hidden = false;
    });
    listen($('ol-mgr-pool-exclusive-search'), 'keydown', e => {
        const resultsEl = $('ol-mgr-pool-exclusive-results');
        if (e.key === 'Escape' && resultsEl) {
            resultsEl.hidden = true;
            e.target.blur();
        } else if (e.key === 'Enter' && resultsEl) {
            const firstOpt = resultsEl.querySelector('[data-pool-excl-pick]');
            if (firstOpt) {
                e.preventDefault();
                firstOpt.click();
            }
        }
    });
    listen($('ol-mgr-pool-exclusive-search')?.parentElement, 'focusout', e => {
        const combo = $('ol-mgr-pool-exclusive-search')?.parentElement;
        if (!combo || (e.relatedTarget && combo.contains(e.relatedTarget))) return;
        const resultsEl = $('ol-mgr-pool-exclusive-results');
        if (resultsEl) resultsEl.hidden = true;
    });
    listen($('ol-mgr-pool-exclusive-results'), 'mousedown', e => {
        if (e.target.closest('[data-pool-excl-pick]')) e.preventDefault();
    });
    listen($('ol-mgr-pool-exclusive-results'), 'click', e => {
        const opt = e.target.closest('[data-pool-excl-pick]');
        if (!opt) return;
        const val = String(opt.dataset.poolExclPick || '').trim();
        if (val && !poolDraftExclusiveAudio.includes(val)) poolDraftExclusiveAudio.push(val);
        if ($('ol-mgr-pool-exclusive-search')) $('ol-mgr-pool-exclusive-search').value = '';
        renderPoolExclusiveAudio(false);
    });
    listen($('ol-mgr-pool-exclusive-chips'), 'click', e => {
        const rm = e.target.closest('[data-pool-excl-remove]');
        if (!rm) return;
        const idx = Number(rm.dataset.poolExclRemove);
        if (Number.isInteger(idx) && idx >= 0) {
            poolDraftExclusiveAudio.splice(idx, 1);
            renderPoolExclusiveAudio();
        }
    });
    listen($('ol-mgr-pool-cancel'), 'click', () => {
        if ($('ol-mgr-pool-editor')) $('ol-mgr-pool-editor').hidden = true;
    });
    bindDraftSourceList('ol-mgr-pool-sources', () => poolDraftSources, () => {
        renderSourceDraftRows('ol-mgr-pool-sources', poolDraftSources, { withAudio: true });
        poolSourcePicker.syncSelection();
    });
    listen($('ol-mgr-pool-save'), 'click', async () => {
        if (busy) return;
        const name = $('ol-mgr-pool-name')?.value.trim();
        const conflictMode = $('ol-mgr-pool-conflict')?.value || 'swap';
        if (!name) { hooks.notice('Give this Source Pool a name.'); return; }
        if (!poolDraftSources.length) { hooks.notice('Add at least one OBS input to this Source Pool.'); return; }
        busy = true; render();
        try {
            const res = await hooks.api('/api/obs-layout/source-pools', {
                method: 'POST',
                body: JSON.stringify({
                    ...(editingPoolId ? { id: editingPoolId } : {}),
                    name,
                    conflictMode,
                    exclusiveAudioSources: poolDraftExclusiveAudio,
                    restoreExclusiveAudio: Boolean($('ol-mgr-pool-exclusive-restore')?.checked),
                    sources: poolDraftSources,
                    syncObs: true
                })
            });
            hooks.setState(res.state);
            if ($('ol-mgr-pool-editor')) $('ol-mgr-pool-editor').hidden = true;
            await refreshCatalog();
            hooks.notice(`Saved Source Pool "${res.sourcePool.name}"${res.syncedSlots?.length ? ` and synced ${res.syncedSlots.length} linked slot${res.syncedSlots.length === 1 ? '' : 's'} in OBS` : ''}.`);
        } catch (err) {
            hooks.notice(`Source Pool: ${err.message}`);
        } finally {
            busy = false; render();
        }
    });
    listen($('ol-mgr-pool-list'), 'click', async e => {
        const toggleBtn = e.target.closest('[data-pool-toggle-source]');
        if (toggleBtn && !busy) {
            const poolId = toggleBtn.dataset.poolToggleSource;
            const sourceName = toggleBtn.dataset.poolSourceName;
            const pool = pools().find(p => p.id === poolId);
            if (!pool || !sourceName) return;
            busy = true; render();
            try {
                const res = await hooks.api('/api/obs-layout/source-pools/toggle-source', {
                    method: 'POST',
                    body: JSON.stringify({ poolId, sourceName })
                });
                if (res.state) hooks.setState(res.state);
                hooks.notice(`${res.disabled ? 'Disabled' : 'Enabled'} "${sourceName}" in "${pool.name}".`);
            } catch (err) {
                hooks.notice(`Source Pool: ${err.message}`);
            } finally {
                busy = false; render();
            }
            return;
        }
        const editBtn = e.target.closest('[data-pool-edit]');
        if (editBtn) {
            const pool = pools().find(p => p.id === editBtn.dataset.poolEdit);
            if (!pool) return;
            editingPoolId = pool.id;
            poolDraftSources = pool.sources.map(s => ({ ...s, audioSources: [...(s.audioSources || [])] }));
            poolDraftExclusiveAudio = [...(pool.exclusiveAudioSources || [])];
            if ($('ol-mgr-pool-form-title')) $('ol-mgr-pool-form-title').textContent = `Edit Pool: ${pool.name}`;
            if ($('ol-mgr-pool-name')) $('ol-mgr-pool-name').value = pool.name;
            if ($('ol-mgr-pool-conflict')) $('ol-mgr-pool-conflict').value = pool.conflictMode || 'swap';
            if ($('ol-mgr-pool-exclusive-restore')) $('ol-mgr-pool-exclusive-restore').checked = Boolean(pool.restoreExclusiveAudio);
            if ($('ol-mgr-pool-editor')) {
                $('ol-mgr-pool-editor').hidden = false;
                $('ol-mgr-pool-editor').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
            poolSourcePicker.resetFilters();
            renderPoolEditor();
            return;
        }
        const delBtn = e.target.closest('[data-pool-delete]');
        if (delBtn && !busy) {
            const pool = pools().find(p => p.id === delBtn.dataset.poolDelete);
            if (!pool) return;
            hooks.confirm({
                title: `Delete Source Pool "${pool.name}"?`,
                desc: 'Linked slots will remain intact as standalone slots with their current inputs.',
                okLabel: 'Delete Pool',
                danger: true,
                onConfirm: async () => {
                    busy = true; render();
                    try {
                        const res = await hooks.api(`/api/obs-layout/source-pools/${encodeURIComponent(pool.id)}`, { method: 'DELETE' });
                        hooks.setState(res.state);
                        hooks.notice(`Deleted Source Pool "${pool.name}".`);
                    } catch (err) {
                        hooks.notice(`Source Pool: ${err.message}`);
                    } finally {
                        busy = false; render();
                    }
                }
            });
        }
    });

    // --- SCENE AUDIO RULES EVENTS (Non-Slot) ---
    function bindSceneAudioCombo(chipsId, searchId, resultsId, getList, getCandidates, pickAttr, removeAttr, iconHtml, placeholderEmpty, placeholderMore) {
        const searchEl = $(searchId);
        const resultsEl = $(resultsId);
        const refresh = open => renderSceneAudioCombo(chipsId, searchId, resultsId, getList(), getCandidates(), pickAttr, removeAttr, iconHtml, placeholderEmpty, placeholderMore, open);
        listen(searchEl, 'focus', () => { refresh(true); if (resultsEl) resultsEl.hidden = false; });
        listen(searchEl, 'input', () => { refresh(true); if (resultsEl) resultsEl.hidden = false; });
        listen(searchEl, 'keydown', e => {
            if (e.key === 'Escape' && resultsEl) { resultsEl.hidden = true; e.target.blur(); }
            else if (e.key === 'Enter' && resultsEl) {
                const firstOpt = resultsEl.querySelector(`[${pickAttr}]`);
                if (firstOpt) { e.preventDefault(); firstOpt.click(); }
            }
        });
        listen(searchEl?.parentElement, 'focusout', e => {
            const combo = searchEl?.parentElement;
            if (!combo || (e.relatedTarget && combo.contains(e.relatedTarget))) return;
            if (resultsEl) resultsEl.hidden = true;
        });
        listen(resultsEl, 'mousedown', e => {
            if (e.target.closest(`[${pickAttr}]`)) e.preventDefault();
        });
        listen(resultsEl, 'click', e => {
            const opt = e.target.closest(`[${pickAttr}]`);
            if (!opt) return;
            const val = String(opt.getAttribute(pickAttr) || '').trim();
            const list = getList();
            if (val && !list.includes(val)) list.push(val);
            if (searchEl) searchEl.value = '';
            refresh(false);
        });
        listen($(chipsId), 'click', e => {
            const rm = e.target.closest(`[${removeAttr}]`);
            if (!rm) return;
            const idx = Number(rm.getAttribute(removeAttr));
            if (Number.isInteger(idx) && idx >= 0) {
                getList().splice(idx, 1);
                refresh(false);
            }
        });
    }
    const getSceneChoicesForRule = () => [...new Set([...(catalog.scenes || []).map(s => s.sceneName || s), ...hostSceneChoices()].filter(Boolean))].sort((a, b) => a.localeCompare(b));
    bindSceneAudioCombo('ol-mgr-sa-scenes-chips', 'ol-mgr-sa-scenes-search', 'ol-mgr-sa-scenes-results', () => saDraftScenes, getSceneChoicesForRule, 'data-sa-scene-pick', 'data-sa-scene-remove', ICONS.video, 'Filter & add OBS scene…', 'Filter & add another OBS scene…');
    bindSceneAudioCombo('ol-mgr-sa-mute-chips', 'ol-mgr-sa-mute-search', 'ol-mgr-sa-mute-results', () => saDraftMute, allAudioCandidates, 'data-sa-mute-pick', 'data-sa-mute-remove', ICONS.volumeOff, 'Filter & add audio to mute (e.g. Music)…', 'Filter & add another input to mute…');
    bindSceneAudioCombo('ol-mgr-sa-unmute-chips', 'ol-mgr-sa-unmute-search', 'ol-mgr-sa-unmute-results', () => saDraftUnmute, allAudioCandidates, 'data-sa-unmute-pick', 'data-sa-unmute-remove', ICONS.volumeOn, 'Filter & add audio to unmute (e.g. Safari Audio)…', 'Filter & add another input to unmute…');

    listen($('ol-mgr-scene-audio-new'), 'click', () => {
        editingSceneAudioId = null;
        saDraftScenes = [];
        saDraftMute = [];
        saDraftUnmute = [];
        if ($('ol-mgr-scene-audio-form-title')) $('ol-mgr-scene-audio-form-title').textContent = 'New Scene Audio Rule';
        if ($('ol-mgr-scene-audio-name')) $('ol-mgr-scene-audio-name').value = '';
        if ($('ol-mgr-sa-restore')) $('ol-mgr-sa-restore').checked = true;
        if ($('ol-mgr-scene-audio-editor')) {
            $('ol-mgr-scene-audio-editor').hidden = false;
            $('ol-mgr-scene-audio-editor').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        renderSceneAudioEditor();
    });
    listen($('ol-mgr-scene-audio-cancel'), 'click', () => {
        if ($('ol-mgr-scene-audio-editor')) $('ol-mgr-scene-audio-editor').hidden = true;
    });
    listen($('ol-mgr-scene-audio-save'), 'click', async () => {
        if (busy) return;
        const name = String($('ol-mgr-scene-audio-name')?.value || '').trim();
        if (!name) { hooks.notice('Give this scene audio rule a name.'); return; }
        if (!saDraftScenes.length) { hooks.notice('Select at least one OBS scene for this rule.'); return; }
        if (!saDraftMute.length && !saDraftUnmute.length) { hooks.notice('Add at least one audio input to mute or unmute.'); return; }
        busy = true; render();
        try {
            const res = await hooks.api('/api/obs-layout/scene-audio-rules', {
                method: 'POST',
                body: JSON.stringify({
                    id: editingSceneAudioId || undefined,
                    name,
                    scenes: saDraftScenes,
                    muteSources: saDraftMute,
                    unmuteSources: saDraftUnmute,
                    restoreOnExit: Boolean($('ol-mgr-sa-restore')?.checked)
                })
            });
            hooks.setState(res.state);
            if ($('ol-mgr-scene-audio-editor')) $('ol-mgr-scene-audio-editor').hidden = true;
            hooks.notice(`Saved Scene Audio Rule "${res.sceneAudioRule.name}".`);
        } catch (err) {
            hooks.notice(`Scene Audio Rule: ${err.message}`);
        } finally {
            busy = false; render();
        }
    });
    listen($('ol-mgr-scene-audio-list'), 'click', async e => {
        const toggleBtn = e.target.closest('[data-sa-toggle]');
        if (toggleBtn && !busy) {
            const id = toggleBtn.dataset.saToggle;
            busy = true; render();
            try {
                const res = await hooks.api('/api/obs-layout/scene-audio-rules/toggle', {
                    method: 'POST',
                    body: JSON.stringify({ id })
                });
                if (res.state) hooks.setState(res.state);
                hooks.notice(`${res.sceneAudioRule?.enabled === false ? 'Disabled' : 'Enabled'} "${res.sceneAudioRule?.name || 'rule'}".`);
            } catch (err) {
                hooks.notice(`Scene Audio Rule: ${err.message}`);
            } finally {
                busy = false; render();
            }
            return;
        }
        const editBtn = e.target.closest('[data-sa-edit]');
        if (editBtn) {
            const rule = sceneAudioRules().find(r => r.id === editBtn.dataset.saEdit);
            if (!rule) return;
            editingSceneAudioId = rule.id;
            saDraftScenes = [...(rule.scenes || [])];
            saDraftMute = [...(rule.muteSources || [])];
            saDraftUnmute = [...(rule.unmuteSources || [])];
            if ($('ol-mgr-scene-audio-form-title')) $('ol-mgr-scene-audio-form-title').textContent = `Edit Rule: ${rule.name}`;
            if ($('ol-mgr-scene-audio-name')) $('ol-mgr-scene-audio-name').value = rule.name;
            if ($('ol-mgr-sa-restore')) $('ol-mgr-sa-restore').checked = rule.restoreOnExit !== false;
            if ($('ol-mgr-scene-audio-editor')) {
                $('ol-mgr-scene-audio-editor').hidden = false;
                $('ol-mgr-scene-audio-editor').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
            renderSceneAudioEditor();
            return;
        }
        const delBtn = e.target.closest('[data-sa-delete]');
        if (delBtn && !busy) {
            const rule = sceneAudioRules().find(r => r.id === delBtn.dataset.saDelete);
            if (!rule) return;
            hooks.confirm({
                title: `Delete Scene Audio Rule "${rule.name}"?`,
                desc: 'Standalone scenes will no longer automatically mute or unmute these inputs.',
                okLabel: 'Delete Rule',
                danger: true,
                onConfirm: async () => {
                    busy = true; render();
                    try {
                        const res = await hooks.api(`/api/obs-layout/scene-audio-rules?id=${encodeURIComponent(rule.id)}`, { method: 'DELETE' });
                        hooks.setState(res.state);
                        hooks.notice(`Deleted Scene Audio Rule "${rule.name}".`);
                    } catch (err) {
                        hooks.notice(`Scene Audio Rule: ${err.message}`);
                    } finally {
                        busy = false; render();
                    }
                }
            });
        }
    });

    // --- SLOT WIZARD EVENTS ---
    listen($('ol-mgr-slot-standby-source'), 'change', renderSlotWizard);
    listen($('ol-mgr-new-slot'), 'click', () => {
        if ($('ol-mgr-slot-standby-source')) $('ol-mgr-slot-standby-source').value = '';
        if ($('ol-mgr-slot-standby-fit')) $('ol-mgr-slot-standby-fit').value = 'fit';
        editingSlotId = null;
        slotDraftSources = [];
        const canvas = hooks.getCanvasSize();
        if ($('ol-mgr-slot-form-title')) $('ol-mgr-slot-form-title').textContent = 'Create Global Slot in OBS';
        if ($('ol-mgr-slot-create-submit')) $('ol-mgr-slot-create-submit').textContent = 'Create Slot in OBS';
        if ($('ol-mgr-slot-name')) $('ol-mgr-slot-name').value = '';
        if ($('ol-mgr-slot-scene')) {
            $('ol-mgr-slot-scene').value = '';
            delete $('ol-mgr-slot-scene').dataset.touched;
        }
        if ($('ol-mgr-slot-pool')) $('ol-mgr-slot-pool').value = '';
        if ($('ol-mgr-slot-conflict')) $('ol-mgr-slot-conflict').value = 'swap';
        if ($('ol-mgr-slot-width')) $('ol-mgr-slot-width').value = String(canvas.width || 1920);
        if ($('ol-mgr-slot-height')) $('ol-mgr-slot-height').value = String(canvas.height || 1080);
        if ($('ol-mgr-slot-place-scene')) $('ol-mgr-slot-place-scene').value = '';
        if ($('ol-mgr-slot-place-mode')) $('ol-mgr-slot-place-mode').value = 'bare';
        if ($('ol-mgr-slot-border-profile')) $('ol-mgr-slot-border-profile').value = 'none';
        if ($('ol-mgr-slot-wizard')) $('ol-mgr-slot-wizard').hidden = false;
        slotSourcePicker.resetFilters();
        renderSlotWizard();
    });
    listen($('ol-mgr-slot-cancel'), 'click', () => {
        editingSlotId = null;
        if ($('ol-mgr-slot-wizard')) $('ol-mgr-slot-wizard').hidden = true;
    });
    listen($('ol-mgr-slot-name'), 'input', () => {
        const name = $('ol-mgr-slot-name')?.value.trim();
        const sceneInput = $('ol-mgr-slot-scene');
        if (sceneInput && (!sceneInput.dataset.touched || !sceneInput.value.trim())) {
            sceneInput.value = name ? `Slot: ${name}` : '';
        }
    });
    listen($('ol-mgr-slot-scene'), 'input', () => {
        if ($('ol-mgr-slot-scene')) $('ol-mgr-slot-scene').dataset.touched = '1';
    });
    listen($('ol-mgr-slot-pool'), 'change', renderSlotWizard);
    listen($('ol-mgr-slot-place-scene'), 'change', renderSlotWizard);
    listen($('ol-mgr-slot-place-mode'), 'change', renderSlotWizard);
    bindDraftSourceList('ol-mgr-slot-draft-sources', () => slotDraftSources, () => {
        renderSourceDraftRows('ol-mgr-slot-draft-sources', slotDraftSources, { withAudio: true, withFraming: true });
        slotSourcePicker.syncSelection();
    });
    listen($('ol-mgr-slot-create-submit'), 'click', async () => {
        if (busy) return;
        const name = $('ol-mgr-slot-name')?.value.trim();
        const slotScene = $('ol-mgr-slot-scene')?.value.trim() || (name ? `Slot: ${name}` : '');
        const poolId = $('ol-mgr-slot-pool')?.value || null;
        const conflictMode = $('ol-mgr-slot-conflict')?.value || 'swap';
        const width = Math.max(8, Math.round(Number($('ol-mgr-slot-width')?.value) || 1920));
        const height = Math.max(8, Math.round(Number($('ol-mgr-slot-height')?.value) || 1080));
        const placeInScene = editingSlotId ? '' : ($('ol-mgr-slot-place-scene')?.value || '');
        const placementMode = $('ol-mgr-slot-place-mode')?.value || 'bare';
        const borderProfileId = $('ol-mgr-slot-border-profile')?.value || '';
        const standbySource = $('ol-mgr-slot-standby-source')?.value || '';
        const standbyFit = $('ol-mgr-slot-standby-fit')?.value || 'fit';
        if (!name) { hooks.notice('Enter a Slot name.'); return; }
        if (!poolId && !slotDraftSources.length) { hooks.notice('Pick a Source Pool or add at least one OBS input.'); return; }
        busy = true; render();
        try {
            if (editingSlotId) {
                const existing = slots().find(s => s.id === editingSlotId);
                const res = await hooks.api('/api/obs-layout/source-slots', {
                    method: 'POST',
                    body: JSON.stringify({
                        id: editingSlotId,
                        name,
                        slotScene,
                        poolId,
                        conflictMode,
                        width,
                        height,
                        selectedSource: existing?.selectedSource ?? '',
                        emptyMode: existing?.emptyMode || 'hidden',
                        standbySource,
                        standbyFit,
                        transition: existing?.transition,
                        ...(poolId ? {} : { sources: slotDraftSources }),
                        syncObs: true
                    })
                });
                hooks.setState(res.state);
                editingSlotId = null;
                if ($('ol-mgr-slot-wizard')) $('ol-mgr-slot-wizard').hidden = true;
                await refreshCatalog();
                hooks.notice(`Updated global slot "${res.sourceSlot.name}" and synced OBS inputs.`);
            } else {
                const res = await hooks.api('/api/obs-layout/source-slots/provision', {
                    method: 'POST',
                    body: JSON.stringify({
                        name,
                        slotScene,
                        standbySource,
                        standbyFit,
                        poolId,
                        conflictMode,
                        width,
                        height,
                        ...(poolId ? {} : { sources: slotDraftSources }),
                        ...(placeInScene ? { placeInScene, placementMode, borderProfileId } : {})
                    })
                });
                hooks.setState(res.state);
                if (focusedSlotId && res.sourceSlot?.id) {
                    focusedSlotId = res.sourceSlot.id;
                    persistFocusedSlot();
                }
                if ($('ol-mgr-slot-wizard')) $('ol-mgr-slot-wizard').hidden = true;
                if ($('ol-mgr-slot-scene')) delete $('ol-mgr-slot-scene').dataset.touched;
                await refreshCatalog();
                if (placeInScene && placeInScene === hooks.getContext().sceneName) {
                    await hooks.refreshScene();
                }
                hooks.notice(`Created global slot "${res.sourceSlot.name}" in OBS scene "${res.sourceSlot.slotScene}"${res.placement ? ` and placed it in "${res.placement.hostScene}"` : ''}.`);
            }
        } catch (err) {
            hooks.notice(`${editingSlotId ? 'Update' : 'Create'} Slot: ${err.message}`);
        } finally {
            busy = false; render();
        }
    });

    // --- GLOBAL SLOT COLLAPSE, FOCUS & DRAG REORDER ---
    listen($('ol-mgr-slots-toggle-collapse'), 'click', () => {
        const allSlots = slots();
        if (allSlots.length < 2 || focusedSlotId) return;
        const allCollapsed = allSlots.every(s => collapsedSlotIds.has(s.id));
        if (allCollapsed) {
            allSlots.forEach(s => collapsedSlotIds.delete(s.id));
        } else {
            allSlots.forEach(s => collapsedSlotIds.add(s.id));
        }
        persistCollapsedSlots();
        renderSlotsList();
        if (!allCollapsed) stopThumbnails();
        else if (thumbsEnabled) scheduleThumbnails(true);
    });
    listen($('ol-mgr-slot-focus-select'), 'change', e => {
        focusedSlotId = String(e.target.value || '');
        persistFocusedSlot();
        renderSlotsList();
        if (thumbsEnabled) scheduleThumbnails(true);
    });
    listen($('ol-mgr-slot-focus-clear'), 'click', () => {
        focusedSlotId = '';
        persistFocusedSlot();
        renderSlotsList();
        if (thumbsEnabled) scheduleThumbnails(true);
    });

    const clearSlotDragMarkers = () => {
        const list = $('ol-mgr-slot-list');
        list?.querySelectorAll('.is-dragging, .is-drop-before, .is-drop-after').forEach(el => {
            el.classList.remove('is-dragging', 'is-drop-before', 'is-drop-after');
        });
    };

    listen($('ol-mgr-slot-list'), 'dragstart', e => {
        const grip = e.target.closest('[data-mgr-slot-grip]');
        if (!grip || busy || focusedSlotId) {
            if (grip) e.preventDefault();
            return;
        }
        const fromId = grip.dataset.mgrSlotGrip || '';
        const card = grip.closest('[data-mgr-slot-id]');
        if (!fromId || !card) { e.preventDefault(); return; }
        slotCardDrag = { fromId };
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', fromId);
        if (typeof e.dataTransfer.setDragImage === 'function') {
            try { e.dataTransfer.setDragImage(card, 24, 20); } catch { /* Optional drag preview. */ }
        }
        card.classList.add('is-dragging');
    });

    listen($('ol-mgr-slot-list'), 'dragover', e => {
        if (!slotCardDrag) return;
        const card = e.target.closest('[data-mgr-slot-id]');
        if (!card || card.dataset.mgrSlotId === slotCardDrag.fromId) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const rect = card.getBoundingClientRect();
        const placeAfter = e.clientY >= rect.top + rect.height / 2;
        const list = $('ol-mgr-slot-list');
        list?.querySelectorAll('.is-drop-before, .is-drop-after').forEach(el => {
            if (el !== card) el.classList.remove('is-drop-before', 'is-drop-after');
        });
        card.classList.toggle('is-drop-after', placeAfter);
        card.classList.toggle('is-drop-before', !placeAfter);
    });

    listen($('ol-mgr-slot-list'), 'dragleave', e => {
        if (!slotCardDrag) return;
        const card = e.target.closest('[data-mgr-slot-id]');
        if (!card) return;
        if (e.relatedTarget && card.contains(e.relatedTarget)) return;
        card.classList.remove('is-drop-before', 'is-drop-after');
    });

    listen($('ol-mgr-slot-list'), 'drop', async e => {
        if (!slotCardDrag) return;
        const card = e.target.closest('[data-mgr-slot-id]');
        const fromId = slotCardDrag.fromId;
        slotCardDrag = null;
        clearSlotDragMarkers();
        if (!card || busy) return;
        e.preventDefault();
        const targetId = card.dataset.mgrSlotId || '';
        if (!targetId || targetId === fromId) return;
        const currentIds = slots().map(s => s.id);
        if (!currentIds.includes(fromId) || !currentIds.includes(targetId)) return;
        const rect = card.getBoundingClientRect();
        const placeAfter = e.clientY >= rect.top + rect.height / 2;
        const nextIds = currentIds.filter(id => id !== fromId);
        const targetIdx = nextIds.indexOf(targetId);
        nextIds.splice(placeAfter ? targetIdx + 1 : targetIdx, 0, fromId);
        if (nextIds.every((id, idx) => id === currentIds[idx])) return;
        busy = true; render();
        try {
            const res = await hooks.api('/api/obs-layout/source-slots/reorder', {
                method: 'POST',
                body: JSON.stringify({ ids: nextIds })
            });
            hooks.setState(res.state);
            hooks.notice('Reordered Global Source Slots.');
        } catch (err) {
            hooks.notice(`Reorder Slots: ${err.message}`);
        } finally {
            busy = false; render();
        }
    });

    listen($('ol-mgr-slot-list'), 'dragend', () => {
        slotCardDrag = null;
        clearSlotDragMarkers();
    });

    // --- GLOBAL SLOT LIST ACTIONS ---
    listen($('ol-mgr-slot-list'), 'change', e => {
        const card = e.target.closest('[data-mgr-slot-id]');
        if (card && e.target.matches('[data-mgr-tr-show-kind]')) {
            const wrap = card.querySelector('[data-mgr-tr-show-dir-wrap]');
            if (wrap) wrap.hidden = !HAS_DIR(e.target.value);
            return;
        }
        if (card && e.target.matches('[data-mgr-tr-hide-kind]')) {
            const wrap = card.querySelector('[data-mgr-tr-hide-dir-wrap]');
            if (wrap) wrap.hidden = !HAS_DIR(e.target.value);
        }
    });

    listen($('ol-mgr-slot-list'), 'click', async e => {
        const audioToggleBtn = e.target.closest('[data-mgr-slot-audio]');
        if (audioToggleBtn && !busy) {
            const id = audioToggleBtn.dataset.mgrSlotAudio;
            const slot = slots().find(s => s.id === id);
            if (!slot) return;
            busy = true; render();
            try {
                const res = await hooks.api('/api/obs-layout/source-slots/audio', {
                    method: 'POST',
                    body: JSON.stringify({ id: slot.id, muted: !slot.audioMuted })
                });
                hooks.setState(res.state);
                await refreshCatalog();
                hooks.notice(res.sourceSlot.audioMuted
                    ? `Muted "${slot.name}" linked audio.`
                    : `Unmuted "${slot.name}" linked audio.`);
            } catch (err) {
                hooks.notice(`Slot Audio: ${err.message}`);
            } finally {
                busy = false; render();
            }
            return;
        }
        const sceneMuteBtn = e.target.closest('[data-mgr-scene-mute-slot]');
        if (sceneMuteBtn && !busy) {
            const slotId = sceneMuteBtn.dataset.mgrSceneMuteSlot;
            const sceneName = sceneMuteBtn.dataset.mgrSceneMuteName;
            const slot = slots().find(s => s.id === slotId);
            if (!slot || !sceneName) return;
            busy = true; render();
            try {
                const res = await hooks.api('/api/obs-layout/source-slots/audio', {
                    method: 'POST',
                    body: JSON.stringify({ id: slot.id, scene: sceneName, sceneMuted: 'toggle' })
                });
                hooks.setState(res.state);
                await refreshCatalog();
                const mutedNow = (res.sourceSlot.mutedScenes || []).includes(sceneName);
                hooks.notice(mutedNow
                    ? `"${slot.name}" audio will auto-mute in "${sceneName}" (PiP).`
                    : `"${slot.name}" audio enabled in "${sceneName}".`);
            } catch (err) {
                hooks.notice(`Scene Audio: ${err.message}`);
            } finally {
                busy = false; render();
            }
            return;
        }
        const collapseBtn = e.target.closest('[data-mgr-slot-collapse]');
        if (collapseBtn) {
            const id = collapseBtn.dataset.mgrSlotCollapse;
            if (!id) return;
            const expanding = collapsedSlotIds.has(id);
            if (expanding) collapsedSlotIds.delete(id);
            else collapsedSlotIds.add(id);
            persistCollapsedSlots();
            renderSlotsList();
            if (expanding && thumbsEnabled) scheduleThumbnails(true);
            return;
        }
        const focusBtn = e.target.closest('[data-mgr-slot-focus]');
        if (focusBtn) {
            const id = focusBtn.dataset.mgrSlotFocus;
            if (!id) return;
            focusedSlotId = focusedSlotId === id ? '' : id;
            persistFocusedSlot();
            renderSlotsList();
            if (thumbsEnabled) scheduleThumbnails(true);
            return;
        }
        const collapsedTitle = e.target.closest('.ol-mgr-card.is-collapsed .ol-mgr-card-title');
        if (collapsedTitle) {
            const id = collapsedTitle.closest('[data-mgr-slot-id]')?.dataset.mgrSlotId;
            if (id && collapsedSlotIds.has(id)) {
                collapsedSlotIds.delete(id);
                persistCollapsedSlots();
                renderSlotsList();
                if (thumbsEnabled) scheduleThumbnails(true);
            }
            return;
        }
        const placeToggle = e.target.closest('[data-mgr-place-toggle]');
        if (placeToggle) {
            const card = placeToggle.closest('[data-mgr-slot-id]');
            const panel = card?.querySelector('[data-mgr-place-panel]');
            if (panel) {
                panel.hidden = !panel.hidden;
                placeToggle.setAttribute('aria-expanded', String(!panel.hidden));
            }
            return;
        }
        const inspectChip = e.target.closest('[data-mgr-inspect-scene]');
        if (inspectChip && !busy) {
            const sceneName = inspectChip.dataset.mgrInspectScene;
            const sourceName = inspectChip.dataset.mgrInspectSource;
            if (sceneName && typeof hooks.inspectSlotOnStage === 'function') {
                await hooks.inspectSlotOnStage(sceneName, sourceName);
            }
            return;
        }
        const tileBtn = e.target.closest('[data-mgr-slot-tile]');
        if (tileBtn && !busy) {
            const slotId = tileBtn.dataset.mgrSlotTile;
            const sourceName = tileBtn.dataset.mgrSlotSource ?? '';
            busy = true; render();
            try {
                const res = await hooks.api('/api/obs-layout/source-slots/select', {
                    method: 'POST',
                    body: JSON.stringify({ id: slotId, sourceName, emptyMode: tileBtn.dataset.emptyMode || 'hidden' })
                });
                hooks.setState(res.state);
                await refreshCatalog();
                const swapped = (res.updatedSlots || []).length > 1 ? ` (swapped/updated ${res.updatedSlots.length} slots)` : '';
                const audioNote = (res.audioChanges || []).filter(c => c.ok).length ? ` · synced ${res.audioChanges.filter(c => c.ok).length} audio input(s)` : '';
                hooks.notice(`Switched "${res.sourceSlot.name}" to ${res.sourceSlot.selectedSource || (res.sourceSlot.emptyMode === 'standby' ? 'Standby' : 'Hidden')}${swapped}${audioNote}.`);
            } catch (err) {
                hooks.notice(`Source Slot: ${err.message}`);
            } finally {
                busy = false; render();
            }
            return;
        }
        const autoCropBtn = e.target.closest('[data-mgr-autocrop-btn]');
        if (autoCropBtn && !busy) {
            const slotId = autoCropBtn.dataset.mgrAutocropBtn;
            const slot = slots().find(s => s.id === slotId);
            if (!slot || !slot.selectedSource) return;
            busy = true; render();
            try {
                const res = await hooks.api('/api/obs-layout/auto-crop', {
                    method: 'POST',
                    body: JSON.stringify({ slotId })
                });
                if (res?.state) hooks.setState(res.state);
                hooks.notice(res?.detectedBars === false
                    ? `No black bars detected on "${slot.name}".`
                    : `Auto-cropped "${slot.name}" (L${res.cropLeft || 0} R${res.cropRight || 0} T${res.cropTop || 0} B${res.cropBottom || 0}).`);
            } catch (err) {
                hooks.notice(`Auto-Crop: ${err.message}`);
            } finally {
                busy = false; render();
            }
            return;
        }
        const editBtn = e.target.closest('[data-mgr-edit-btn]');
        if (editBtn && !busy) {
            const slot = slots().find(s => s.id === editBtn.dataset.mgrEditBtn);
            if (!slot) return;
            editingSlotId = slot.id;
            slotDraftSources = (slot.sources || []).map(s => ({ ...s, audioSources: [...(s.audioSources || [])] }));
            if ($('ol-mgr-slot-form-title')) $('ol-mgr-slot-form-title').textContent = `Edit Slot: ${slot.name}`;
            if ($('ol-mgr-slot-create-submit')) $('ol-mgr-slot-create-submit').textContent = 'Save Slot & Sync OBS';
            if ($('ol-mgr-slot-name')) $('ol-mgr-slot-name').value = slot.name || '';
            if ($('ol-mgr-slot-scene')) {
                $('ol-mgr-slot-scene').value = slot.slotScene || '';
                $('ol-mgr-slot-scene').dataset.touched = '1';
            }
            if ($('ol-mgr-slot-pool')) $('ol-mgr-slot-pool').value = slot.poolId || '';
            if ($('ol-mgr-slot-conflict')) $('ol-mgr-slot-conflict').value = slot.conflictMode || 'swap';
            if ($('ol-mgr-slot-width')) $('ol-mgr-slot-width').value = String(slot.width || 1920);
            if ($('ol-mgr-slot-height')) $('ol-mgr-slot-height').value = String(slot.height || 1080);
            if ($('ol-mgr-slot-standby-source')) {
                $('ol-mgr-slot-standby-source').innerHTML = `<option value="${esc(slot.standbySource || '')}"></option>`;
                $('ol-mgr-slot-standby-source').value = slot.standbySource || '';
            }
            if ($('ol-mgr-slot-standby-fit')) $('ol-mgr-slot-standby-fit').value = slot.standbyFit || 'fit';
            if ($('ol-mgr-slot-wizard')) {
                $('ol-mgr-slot-wizard').hidden = false;
                $('ol-mgr-slot-wizard').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
            slotSourcePicker.resetFilters();
            renderSlotWizard();
            return;
        }
        const trBtn = e.target.closest('[data-mgr-tr-apply]');
        if (trBtn && !busy) {
            const card = trBtn.closest('[data-mgr-slot-id]');
            const slotId = trBtn.dataset.mgrTrApply;
            const payload = {
                id: slotId,
                showKind: card?.querySelector('[data-mgr-tr-show-kind]')?.value || 'none',
                showDurationMs: Number(card?.querySelector('[data-mgr-tr-show-dur]')?.value) || 0,
                showDir: card?.querySelector('[data-mgr-tr-show-dir]')?.value || 'right',
                hideKind: card?.querySelector('[data-mgr-tr-hide-kind]')?.value || 'none',
                hideDurationMs: Number(card?.querySelector('[data-mgr-tr-hide-dur]')?.value) || 0,
                hideDir: card?.querySelector('[data-mgr-tr-hide-dir]')?.value || 'left'
            };
            busy = true; render();
            try {
                const res = await hooks.api('/api/obs-layout/source-slots/transition', {
                    method: 'POST',
                    body: JSON.stringify(payload)
                });
                hooks.setState(res.state);
                hooks.notice(`Applied Show/Hide transition to all sources in "${res.sourceSlot.slotScene}".`);
            } catch (err) {
                hooks.notice(`Slot transition: ${err.message}`);
            } finally {
                busy = false; render();
            }
            return;
        }
        const placeBtn = e.target.closest('[data-mgr-place-btn]');
        if (placeBtn && !busy) {
            const card = placeBtn.closest('[data-mgr-slot-id]');
            const slotId = placeBtn.dataset.mgrPlaceBtn;
            const sceneName = card?.querySelector('[data-mgr-place-scene]')?.value || '';
            const rawMode = card?.querySelector('[data-mgr-place-mode]')?.value || 'bare';
            const isBordered = rawMode.startsWith('bordered:');
            const borderProfileId = isBordered ? rawMode.slice('bordered:'.length) : '';
            if (!sceneName) { hooks.notice('Pick a target OBS scene first.'); return; }
            busy = true; render();
            try {
                const res = await hooks.api('/api/obs-layout/source-slots/place', {
                    method: 'POST',
                    body: JSON.stringify({
                        slotId,
                        sceneName,
                        mode: isBordered ? 'bordered' : 'bare',
                        borderProfileId
                    })
                });
                await refreshCatalog();
                if (sceneName === hooks.getContext().sceneName) await hooks.refreshScene();
                hooks.notice(res.placement.alreadyPlaced
                    ? `"${res.placement.placedSourceName}" is already in "${sceneName}".`
                    : `Placed "${res.placement.placedSourceName}" into "${sceneName}"${res.placement.borderApplied ? ' with a reusable border frame' : ''}.`);
            } catch (err) {
                hooks.notice(`Place Slot: ${err.message}`);
            } finally {
                busy = false; render();
            }
            return;
        }
        const syncBtn = e.target.closest('[data-mgr-sync-btn]');
        if (syncBtn && !busy) {
            const slotId = syncBtn.dataset.mgrSyncBtn;
            busy = true; render();
            try {
                const res = await hooks.api('/api/obs-layout/source-slots/sync-obs', {
                    method: 'POST',
                    body: JSON.stringify({ id: slotId })
                });
                await refreshCatalog();
                const addedCount = res.obsProvision?.added?.length || 0;
                const removedCount = res.obsProvision?.removed?.length || 0;
                const parts = [];
                if (addedCount) parts.push(`added ${addedCount} input${addedCount === 1 ? '' : 's'}`);
                if (removedCount) parts.push(`removed ${removedCount} orphaned item${removedCount === 1 ? '' : 's'}`);
                hooks.notice(parts.length
                    ? `Synced "${res.slot.name}": ${parts.join(', ')} in OBS scene "${res.slot.slotScene}".`
                    : `Synced "${res.slot.name}" with OBS scene "${res.slot.slotScene}".`);
            } catch (err) {
                hooks.notice(`Sync Slot: ${err.message}`);
            } finally {
                busy = false; render();
            }
            return;
        }
        const delBtn = e.target.closest('[data-mgr-delete-btn]');
        if (delBtn && !busy) {
            const slot = slots().find(s => s.id === delBtn.dataset.mgrDeleteBtn);
            if (!slot) return;
            hooks.confirm({
                title: `Remove Source Slot "${slot.name}"?`,
                desc: 'This removes the slot definition from StreamPulse. Any Companion buttons or Routing Presets referencing this slot ID will stop targeting it.',
                okLabel: 'Remove Slot',
                danger: true,
                checkboxLabel: `Also delete helper scene "${slot.slotScene}" and unused Frame wrappers in OBS`,
                onConfirm: async ({ checked } = {}) => {
                    busy = true; render();
                    try {
                        const query = checked ? '?deleteObsScenes=1' : '';
                        const res = await hooks.api(`/api/obs-layout/source-slots/${encodeURIComponent(slot.id)}${query}`, { method: 'DELETE' });
                        hooks.setState(res.state);
                        await refreshCatalog();
                        const deletedNote = res.obsDeletedScenes?.length
                            ? ` and removed ${res.obsDeletedScenes.length} helper scene(s) from OBS`
                            : ' (OBS scenes unchanged)';
                        hooks.notice(`Removed Source Slot "${slot.name}"${deletedNote}.`);
                    } catch (err) {
                        hooks.notice(`Source Slot: ${err.message}`);
                    } finally {
                        busy = false; render();
                    }
                }
            });
        }
    });

    return { render, refreshCatalog, setActive, dispose: stopThumbnails };
}
