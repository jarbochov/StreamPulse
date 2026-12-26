/**
 * Ontime Studio — Schedule Cue Filters, Timing Rules & Auto-Detected Ontime Fields (#filters)
 *
 * Zero hardcoded field schema forms: all Ontime custom fields are auto-detected live from
 * your rundown and made directly available to Catalog Linkers and Schedule Displays.
 */

import { esc } from '../shared/client-core.js';
import { getOntimeFieldChoices } from './ontime-mappings.js';

function slugForPlaceholder(name) {
    return String(name || '').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
}

export function renderFiltersTab({ host, ontimeState, filterDraft }) {
    if (!host) return;
    const cfg = ontimeState?.config || {};
    const ontimeFields = getOntimeFieldChoices(ontimeState);
    const detectedCustom = ontimeState?.availableFields?.custom || [];
    const filters = Array.isArray(filterDraft) ? filterDraft : (cfg.filters || []);
    const sampleEvents = ontimeState?.schedule?.allEvents || [];
    const curEvent = ontimeState?.schedule?.current || sampleEvents[0] || null;

    const sampleValueFor = fieldName => {
        if (curEvent?.custom?.[fieldName]) return curEvent.custom[fieldName];
        for (const ev of sampleEvents) {
            if (ev?.custom?.[fieldName]) return ev.custom[fieldName];
        }
        return '';
    };

    host.innerHTML = `
        <datalist id="ot-filters-fields-list">
            ${ontimeFields.map(f => `<option value="${esc(f)}"></option>`).join('')}
        </datalist>

        <div class="ot-card">
            <div class="ot-card-head">
                <div>
                    <strong class="ot-card-title">1. Schedule Cue Filters &amp; Timing Rules</strong>
                    <div class="ot-subtext">Hide non-game cues (breaks, tech checks, sponsors, setup blocks) from Schedule Overlays and Twitch auto-sync while keeping linked delays and countdowns accurate. Display text (such as &ldquo;Soon&rdquo; or badge labels) is configured per overlay in Display Library.</div>
                </div>
                <div class="ot-toolbar">
                    <button type="button" class="btn btn-sm" data-ot-act="add-filter">+ Add Filter Rule</button>
                    <button type="button" class="btn btn-primary btn-sm" data-ot-act="save-schedule-rules">Save Filters &amp; Timing</button>
                </div>
            </div>

            <div class="ot-filter-list" id="ot-filter-list">
                ${filters.length ? filters.map((rule, idx) => `
                    <div class="ot-filter-row" data-ot-filter-idx="${idx}">
                        <label class="ot-field">
                            <span>Ontime Field</span>
                            <input type="text" list="ot-filters-fields-list" data-ot-flt-field="${idx}" value="${esc(rule.field)}" placeholder="e.g. title or any Ontime field">
                        </label>
                        <label class="ot-field">
                            <span>Hide When Value Contains (comma-separated)</span>
                            <input type="text" data-ot-flt-contains="${idx}" value="${esc(rule.contains)}" placeholder="Break, Tech, Setup, Intermission">
                        </label>
                        <button type="button" class="btn btn-sm" data-ot-del-filter="${idx}" style="align-self:end;">Remove</button>
                    </div>
                `).join('') : '<div style="font-size:0.8rem;color:var(--text-muted);">No cue filters active — all non-skipped Ontime events appear in schedule overlays.</div>'}
            </div>

            <div class="ot-form-grid" style="padding-top:0.65rem;border-top:1px solid var(--border);">
                <label class="ot-field">
                    <span>Overlay Sync Delay (seconds)</span>
                    <input type="number" id="ot-overlay-delay" min="0" max="120" value="${Number(cfg.overlayDelaySeconds) || 0}">
                </label>
                <label class="ot-field">
                    <span>Timezone (optional IANA)</span>
                    <input type="text" id="ot-timezone" value="${esc(cfg.timeZone || '')}" placeholder="Local system time (e.g. America/New_York)">
                </label>
            </div>
        </div>

        <div class="ot-card">
            <div class="ot-card-head">
                <div>
                    <strong class="ot-card-title">2. Auto-Detected Ontime Fields</strong>
                    <div class="ot-subtext">
                        StreamPulse reads every custom field from your Ontime rundown automatically — no manual schema mapping required. Pick any detected field directly in <a href="#catalogs" data-ot-tab="catalogs">Catalogs &amp; Sync</a> or in any Schedule Display&rsquo;s Card Zone Blueprint.
                    </div>
                </div>
                <div class="ot-toolbar">
                    <span class="ot-pill is-accent">${detectedCustom.length} custom field${detectedCustom.length === 1 ? '' : 's'} detected</span>
                    <button type="button" class="btn btn-sm" data-ot-act="refresh">Re-Scan Rundown</button>
                </div>
            </div>

            ${detectedCustom.length ? `
                <div class="ot-table-wrap">
                    <table class="ot-table">
                        <thead>
                            <tr>
                                <th>Ontime Field Name</th>
                                <th>Sample Value</th>
                                <th>Overlay Placeholder</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${detectedCustom.map(fieldName => {
                                const sample = sampleValueFor(fieldName);
                                const token = `{{schedule.now.custom.${slugForPlaceholder(fieldName)}}}`;
                                return `
                                    <tr>
                                        <td><code>${esc(fieldName)}</code></td>
                                        <td style="color:var(--text-muted);">${sample ? esc(sample) : '—'}</td>
                                        <td><code>${esc(token)}</code></td>
                                    </tr>
                                `;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
            ` : '<div class="ot-subtext">No custom fields detected yet. Connect to Ontime or click <strong>Re-Scan Rundown</strong> once your rundown is loaded.</div>'}
        </div>
    `;
}
