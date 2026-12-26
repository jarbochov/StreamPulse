/**
 * Ontime Studio — Schedule Cue Filters, Timing Rules & Ontime Field Schema Map
 * Dedicated tab (#filters) separated cleanly from Variable Set Catalogs & Sync (#catalogs).
 */

import { esc } from '../shared/client-core.js';
import { DEFAULT_FIELD_MAP, getOntimeFieldChoices } from './ontime-mappings.js';

export function renderFiltersTab({ host, ontimeState, filterDraft }) {
    if (!host) return;
    const cfg = ontimeState?.config || {};
    const fm = { ...DEFAULT_FIELD_MAP, ...(cfg.fieldMap || {}) };
    const ontimeFields = getOntimeFieldChoices(ontimeState);
    const detectedCustom = ontimeState?.availableFields?.custom || [];
    const filters = Array.isArray(filterDraft) ? filterDraft : (cfg.filters || []);

    const hasCustomFieldMap = Boolean(
        fm.title !== DEFAULT_FIELD_MAP.title
        || fm.category !== DEFAULT_FIELD_MAP.category
        || fm.system !== DEFAULT_FIELD_MAP.system
        || fm.systemTech !== DEFAULT_FIELD_MAP.systemTech
        || fm.year !== DEFAULT_FIELD_MAP.year
        || fm.tags !== DEFAULT_FIELD_MAP.tags
        || fm.players !== DEFAULT_FIELD_MAP.players
        || fm.hosts !== DEFAULT_FIELD_MAP.hosts
        || fm.commentators !== DEFAULT_FIELD_MAP.commentators
        || (Array.isArray(fm.extraFields) && fm.extraFields.length > 0)
    );

    host.innerHTML = `
        <datalist id="ot-filters-fields-list">
            ${ontimeFields.map(f => `<option value="${esc(f)}"></option>`).join('')}
        </datalist>

        <div class="ot-card">
            <div class="ot-card-head">
                <div>
                    <strong class="ot-card-title">1. Schedule Cue Filters &amp; Timing Rules</strong>
                    <div class="ot-subtext">Hide non-game cues (breaks, tech checks, sponsors, setup blocks) from Schedule Overlays and Twitch auto-sync while keeping linked delays and countdowns accurate.</div>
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
                            <input type="text" list="ot-filters-fields-list" data-ot-flt-field="${idx}" value="${esc(rule.field)}" placeholder="System_Original or title">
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
                <label class="ot-field">
                    <span>Imminent / &ldquo;Soon&rdquo; Text</span>
                    <input type="text" id="ot-soon-label" value="${esc(cfg.soonLabel || 'SOON')}" placeholder="SOON">
                </label>
                <label class="ot-field">
                    <span>Show &ldquo;Soon&rdquo; Under (minutes)</span>
                    <input type="number" id="ot-soon-min" min="0" max="120" value="${Number(cfg.soonThresholdMin) || 0}">
                </label>
            </div>
        </div>

        <div class="ot-card">
            <div class="ot-card-head">
                <div>
                    <strong class="ot-card-title">2. Ontime Field Schema Map</strong>
                    <div class="ot-subtext">
                        Choose which Ontime fields populate Game Title, Category, System (Original &amp; Tech), Release Year, Tags (e.g. <code>#speedrun #any%</code>), Players, Hosts, Commentators, and extra custom fields (<code>{{schedule.now.custom.&lt;field&gt;}}</code>).
                    </div>
                </div>
                <div class="ot-toolbar">
                    <span class="ot-pill">${detectedCustom.length ? `${detectedCustom.length} custom fields detected` : 'Marathon defaults'}</span>
                    ${hasCustomFieldMap ? '<span class="ot-pill is-accent">Customized</span>' : ''}
                    <button type="button" class="btn btn-sm" data-ot-act="reset-field-map">Reset Defaults</button>
                    <button type="button" class="btn btn-primary btn-sm" data-ot-act="save-field-map">Save Field Map</button>
                </div>
            </div>

            ${detectedCustom.length ? `
                <div class="ot-chip-row">
                    <span style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--text-muted);margin-right:0.2rem;">Detected Ontime Fields:</span>
                    ${detectedCustom.map(f => `<span class="ot-chip"><code>${esc(f)}</code></span>`).join('')}
                </div>
            ` : ''}

            <div class="ot-form-grid">
                <label class="ot-field">
                    <span>Title Field</span>
                    <input type="text" id="ot-fm-title" list="ot-filters-fields-list" value="${esc(fm.title)}" placeholder="title">
                </label>
                <label class="ot-field">
                    <span>Category / Subtitle Field</span>
                    <input type="text" id="ot-fm-category" list="ot-filters-fields-list" value="${esc(fm.category)}" placeholder="Game_Type">
                </label>
                <label class="ot-field">
                    <span>System (Original) Field</span>
                    <input type="text" id="ot-fm-system" list="ot-filters-fields-list" value="${esc(fm.system)}" placeholder="System_Original">
                </label>
                <label class="ot-field">
                    <span>System (Tech / Hardware) Field</span>
                    <input type="text" id="ot-fm-system-tech" list="ot-filters-fields-list" value="${esc(fm.systemTech)}" placeholder="System_Tech">
                </label>
                <label class="ot-field">
                    <span>Release Year Field</span>
                    <input type="text" id="ot-fm-year" list="ot-filters-fields-list" value="${esc(fm.year)}" placeholder="Release_Year">
                </label>
                <label class="ot-field">
                    <span>Tags / Hashtags Field (multi-value)</span>
                    <input type="text" id="ot-fm-tags" list="ot-filters-fields-list" value="${esc(fm.tags || 'Tags')}" placeholder="Tags (e.g. #speedrun #any%)">
                </label>
                <label class="ot-field">
                    <span>Players Fields (prefix or comma list)</span>
                    <input type="text" id="ot-fm-players" list="ot-filters-fields-list" value="${esc(fm.players)}" placeholder="Player_1, Player_2, Player_3, Player_4, Player_5">
                </label>
                <label class="ot-field">
                    <span>Hosts Fields</span>
                    <input type="text" id="ot-fm-hosts" list="ot-filters-fields-list" value="${esc(fm.hosts)}" placeholder="Host_1, Host_2">
                </label>
                <label class="ot-field">
                    <span>Commentators Fields</span>
                    <input type="text" id="ot-fm-commentators" list="ot-filters-fields-list" value="${esc(fm.commentators)}" placeholder="Commentator_1, Commentator_2, Commentator_3">
                </label>
                <label class="ot-field" style="grid-column:1 / -1;">
                    <span>Extra Custom Pass-Through Fields (comma-separated)</span>
                    <input type="text" id="ot-fm-extra" list="ot-filters-fields-list" value="${esc((fm.extraFields || []).join(', '))}" placeholder="e.g. Incentive, Tech_Notes, Donation_Goal">
                </label>
            </div>
        </div>
    `;
}
