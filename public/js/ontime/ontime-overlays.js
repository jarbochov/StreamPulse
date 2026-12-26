/**
 * Ontime Studio — Schedule Overlays Tab
 *
 * Manages provider-agnostic Display Library Schedule Overlays
 * (Full Marathon Schedule + Rotating Up-Next Strip), OBS Browser Source URLs,
 * 1-click preset creation, and an embedded live preview.
 */

import { esc } from '../shared/client-core.js';

export function getScheduleDisplays(allDisplays) {
    return (Array.isArray(allDisplays) ? allDisplays : []).filter(d =>
        d && d.kind === 'timeline' && (d.timeline?.sourceMode === 'schedule' || d.timeline?.layout === 'stacked-schedule' || d.timeline?.layout === 'rotating-strip')
    );
}

export function renderOverlaysTab({
    host,
    displays,
    selectedOverlayId,
    scheduleSnapshot
}) {
    if (!host) return;
    const schedDisplays = getScheduleDisplays(displays);
    const active = schedDisplays.find(d => d.id === selectedOverlayId) || schedDisplays[0] || null;
    const origin = window.location.origin;
    const provider = scheduleSnapshot?.provider || 'none';
    const curTitle = scheduleSnapshot?.current?.title || '';
    const upcomingCount = (scheduleSnapshot?.upcoming || []).length;

    const layoutLabel = d => {
        const lay = d?.timeline?.layout || 'horizontal';
        if (lay === 'stacked-schedule') return 'Full Schedule (Stacked)';
        if (lay === 'rotating-strip') return 'Up-Next Rotating Strip';
        return lay;
    };

    const activeUrl = active ? `${origin}/overlays/display.html?id=${encodeURIComponent(active.id)}` : '';
    const activePreviewUrl = active ? `/overlays/display.html?id=${encodeURIComponent(active.id)}&preview=1` : '';
    const isStrip = active?.timeline?.layout === 'rotating-strip';

    host.innerHTML = `
        <div class="ot-card">
            <div class="ot-card-head">
                <div>
                    <strong>Broadcast Schedule Overlays</strong>
                    <div style="font-size:0.78rem;color:var(--text-muted);">
                        Powered by StreamPulse's Display Library &amp; Shared Themes. Works with Ontime or any external scheduler pushed to <code>/api/schedule/feed</code>, and updates live whenever you swap people or cues.
                    </div>
                </div>
                <div class="ot-toolbar">
                    <button type="button" class="btn btn-primary btn-sm" data-ot-act="create-overlay-stacked">+ Create Full Schedule Overlay</button>
                    <button type="button" class="btn btn-sm" data-ot-act="create-overlay-strip">+ Create Up-Next Strip</button>
                    <a class="btn btn-sm" href="/variable-displays.html" target="_blank" rel="noopener">Open Display Library</a>
                </div>
            </div>

            <div class="ot-toolbar" style="justify-content:space-between;padding-top:0.25rem;border-top:1px solid var(--border);font-size:0.78rem;color:var(--text-muted);">
                <div>
                    Live Feed Status:
                    <span class="ot-pill ${curTitle ? 'is-live' : ''}" style="margin-left:0.3rem;">${curTitle ? `Active (${esc(provider)})` : 'Waiting for schedule data'}</span>
                    ${curTitle ? `<span style="margin-left:0.45rem;">Now: <strong>${esc(curTitle)}</strong> · ${upcomingCount} upcoming</span>` : ''}
                </div>
                <span>Shared Display Themes &amp; Custom Fonts apply automatically in Display Library.</span>
            </div>
        </div>

        ${schedDisplays.length ? `
            <div class="ot-overlay-layout">
                <div class="ot-card">
                    <div class="ot-card-head">
                        <strong>Saved Schedule Overlays (${schedDisplays.length})</strong>
                    </div>
                    <div class="ot-overlay-list">
                        ${schedDisplays.map(d => {
                            const url = `${origin}/overlays/display.html?id=${encodeURIComponent(d.id)}`;
                            const isSelected = active?.id === d.id;
                            return `
                                <div class="ot-overlay-card${isSelected ? ' is-selected' : ''}">
                                    <div class="ot-card-head-plain">
                                        <div>
                                            <strong>${esc(d.name || d.id)}</strong>
                                            <div style="margin-top:0.2rem;"><span class="ot-pill is-accent">${esc(layoutLabel(d))}</span></div>
                                        </div>
                                        <div class="ot-toolbar">
                                            <button type="button" class="btn btn-sm${isSelected ? ' btn-primary' : ''}" data-ot-select-overlay="${esc(d.id)}">${isSelected ? 'Previewing' : 'Preview'}</button>
                                            <a class="btn btn-sm" href="/variable-displays.html?id=${encodeURIComponent(d.id)}" target="_blank" rel="noopener">Customize</a>
                                        </div>
                                    </div>
                                    <div class="ot-url-row">
                                        <input type="text" readonly value="${esc(url)}" aria-label="OBS Browser Source URL for ${esc(d.name || d.id)}">
                                        <button type="button" class="btn btn-sm" data-ot-copy-url="${esc(url)}">Copy OBS URL</button>
                                        <a class="btn btn-sm" href="${esc(url)}" target="_blank" rel="noopener">Open</a>
                                    </div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                </div>

                <div class="ot-card">
                    <div class="ot-card-head">
                        <div>
                            <strong>Live Preview — ${esc(active?.name || '')}</strong>
                            <div style="font-size:0.76rem;color:var(--text-muted);">Recommended OBS Browser Source size: ${isStrip ? '1920 × 160 (Lower Strip)' : '1280 × 720 or 1920 × 1080 (Full Schedule)'}</div>
                        </div>
                        <div class="ot-toolbar">
                            <button type="button" class="btn btn-sm" data-ot-copy-url="${esc(activeUrl)}">Copy OBS URL</button>
                            <a class="btn btn-sm" href="/variable-displays.html?id=${encodeURIComponent(active.id)}" target="_blank" rel="noopener">Edit Style &amp; Theme</a>
                            <a class="btn btn-sm" href="${esc(activeUrl)}" target="_blank" rel="noopener">Open Full Tab</a>
                        </div>
                    </div>
                    <div class="ot-preview-stage${isStrip ? ' is-strip' : ''}">
                        <iframe class="ot-preview-frame" src="${esc(activePreviewUrl)}" title="Schedule Overlay Live Preview"></iframe>
                    </div>
                </div>
            </div>
        ` : `
            <div class="ot-card" style="text-align:center;padding:2rem 1.25rem;gap:0.75rem;justify-items:center;">
                <strong style="font-size:1rem;">No Schedule Overlays Created Yet</strong>
                <div style="font-size:0.84rem;color:var(--text-muted);max-width:540px;">
                    Create a ready-to-use Schedule Overlay in 1 click. You can add its OBS Browser Source URL right away and customize fonts, colors, borders, or Shared Themes anytime in the Display Library.
                </div>
                <div class="ot-toolbar" style="justify-content:center;margin-top:0.25rem;">
                    <button type="button" class="btn btn-primary" data-ot-act="create-overlay-stacked">+ Create Full Schedule Overlay</button>
                    <button type="button" class="btn" data-ot-act="create-overlay-strip">+ Create Up-Next Rotating Strip</button>
                </div>
            </div>
        `}
    `;
}
