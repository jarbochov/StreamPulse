'use strict';

/**
 * Modular Run-of-Show / Schedule Timeline Designer for StreamPulse Display Library.
 *
 * Provides granular power-user controls for:
 *  - Source mode, layout, event windowing & max visible event count across all layouts
 *  - Current vs. Upcoming visual emphasis, opacity hierarchy, and custom labels
 *  - Independent typography sizing, weights, alignment, spacing, and card radii
 *  - Fine-grained metadata visibility (System, Hardware, Year, Players, Hosts, Commentators, Subtitle)
 *  - Dedicated Current & Upcoming color overrides (with #RRGGBBAA, Transparent, and Var binding)
 */

import { esc } from './broadcast-designer-shared.js';
import { rowScopeOptionsHtml } from './display-form.js';

const WEIGHT_OPTIONS = [
    ['inherit', 'Inherit Base Weight'],
    ['400', '400 (Normal)'],
    ['500', '500 (Medium)'],
    ['600', '600 (Semi-Bold)'],
    ['700', '700 (Bold)'],
    ['800', '800 (Extra-Bold)'],
    ['900', '900 (Black)']
];

function optColorRow(label, key, value, { allowVar = true, fallbackHex = '#38bdf8' } = {}) {
    const clean = String(value || '').trim();
    const hex6 = /^#[a-f0-9]{6}/i.test(clean) ? clean.slice(0, 7) : fallbackHex;
    return `
        <label class="field-label">
            <span>${esc(label)}</span>
            <div class="color-row">
                <input type="color" data-bc-f-color-pick="${esc(key)}" value="${esc(hex6)}">
                <input type="text" class="input" data-bc-f="${esc(key)}" value="${esc(clean)}" placeholder="Theme default">
                <button type="button" class="btn btn-secondary btn-sm" data-bc-f-set-color="${esc(key)}" data-bc-f-val="transparent" title="Transparent">None</button>
                <button type="button" class="btn btn-secondary btn-sm" data-bc-f-set-color="${esc(key)}" data-bc-f-val="" title="Reset to theme default">Auto</button>
                ${allowVar ? `<button type="button" class="btn btn-secondary btn-sm" data-bc-f-var-color="${esc(key)}" title="Bind to a Color Variable">Var</button>` : ''}
            </div>
        </label>`;
}

export function renderTimelineDesignerHtml({
    cfg,
    sets,
    setOptions,
    setFieldOptions,
    renderListCard,
    allowVarColor = true
}) {
    const isRotating = cfg.layout === 'rotating-strip';
    const isStacked = cfg.layout === 'stacked-schedule';
    const isScheduleSource = cfg.sourceMode === 'schedule';
    const hasColorOverrides = Boolean(
        cfg.headerColor || cfg.currentBg || cfg.currentBorder || cfg.currentTitleColor || cfg.currentMetaColor
        || cfg.nowBadgeBg || cfg.nowBadgeColor || cfg.upcomingBg || cfg.upcomingBorder
        || cfg.upcomingTitleColor || cfg.upcomingMetaColor || cfg.timePillBg || cfg.timePillColor
    );

    return `
        <div class="inspector-section">
            <div class="micro-head">Source, Layout &amp; Event Window</div>
            <div class="dl-theme-form-grid">
                <label class="field-label">
                    <span>Layout Style</span>
                    <select class="input" data-bc-f="layout" data-bc-rerender="1">
                        ${[
                            ['stacked-schedule', 'Stacked Full Schedule'],
                            ['rotating-strip', 'Rotating Bottom Strip'],
                            ['horizontal', 'Horizontal Broadcast Bar'],
                            ['vertical', 'Vertical Sidebar List'],
                            ['compact', 'Compact Ticker List']
                        ].map(([v, l]) => `<option value="${v}"${cfg.layout === v ? ' selected' : ''}>${l}</option>`).join('')}
                    </select>
                </label>
                <label class="field-label">
                    <span>Data Source</span>
                    <select class="input" data-bc-f="sourceMode" data-bc-rerender="1">
                        <option value="schedule"${cfg.sourceMode === 'schedule' ? ' selected' : ''}>Live Schedule Feed (Ontime / API)</option>
                        <option value="segments"${cfg.sourceMode === 'segments' ? ' selected' : ''}>Custom Show Segments</option>
                        <option value="set"${cfg.sourceMode === 'set' ? ' selected' : ''}>Variable Set</option>
                    </select>
                </label>
                <label class="field-label">
                    <span>Event Filter Window</span>
                    <select class="input" data-bc-f="eventWindow" data-bc-rerender="1">
                        <option value="current-upcoming"${cfg.eventWindow === 'current-upcoming' ? ' selected' : ''}>Current + Upcoming Only</option>
                        <option value="upcoming-only"${cfg.eventWindow === 'upcoming-only' ? ' selected' : ''}>Upcoming Events Only (Hide Current)</option>
                        <option value="all"${cfg.eventWindow === 'all' ? ' selected' : ''}>All Events (Past + Current + Upcoming)</option>
                    </select>
                </label>
                <label class="field-label">
                    <span>Max Visible Events (1–20)</span>
                    <input type="number" class="input" data-bc-num="maxItems" min="1" max="20" value="${Number(cfg.maxItems) || 4}">
                </label>
                <label class="field-label">
                    <span>Text Alignment</span>
                    <select class="input" data-bc-f="align">
                        <option value="left"${cfg.align === 'left' ? ' selected' : ''}>Left Aligned</option>
                        <option value="center"${cfg.align === 'center' ? ' selected' : ''}>Centered</option>
                        <option value="right"${cfg.align === 'right' ? ' selected' : ''}>Right Aligned</option>
                    </select>
                </label>
                ${isRotating ? `
                    <label class="field-label">
                        <span>Strip Arrangement</span>
                        <select class="input" data-bc-f="stripStyle">
                            <option value="horizontal"${cfg.stripStyle === 'horizontal' ? ' selected' : ''}>Horizontal Strip (Tag | Title | Time)</option>
                            <option value="stacked-center"${cfg.stripStyle === 'stacked-center' ? ' selected' : ''}>Stacked Broadcast Bar (Time → Title → Meta)</option>
                        </select>
                    </label>
                    <label class="field-label">
                        <span>Rotate Interval (sec)</span>
                        <input type="number" class="input" data-bc-num="rotateSeconds" min="3" max="120" value="${Number(cfg.rotateSeconds) || 12}">
                    </label>
                    <label class="field-label">
                        <span>Slide Animation</span>
                        <select class="input" data-bc-f="rotateTransition">
                            <option value="choreographed-zoom"${cfg.rotateTransition === 'choreographed-zoom' ? ' selected' : ''}>Broadcast Time-Zoom Choreo (Time → Title → Meta)</option>
                            <option value="slide-up"${cfg.rotateTransition === 'slide-up' ? ' selected' : ''}>Slide Up + Fade</option>
                            <option value="slide-left"${cfg.rotateTransition === 'slide-left' ? ' selected' : ''}>Slide Left + Fade</option>
                            <option value="fade"${cfg.rotateTransition === 'fade' ? ' selected' : ''}>Smooth Crossfade</option>
                            <option value="none"${cfg.rotateTransition === 'none' ? ' selected' : ''}>Instant Cut</option>
                        </select>
                    </label>
                ` : ''}
                ${cfg.sourceMode === 'set' ? `
                    <label class="field-label">
                        <span>Variable Set</span>
                        <select class="input" data-bc-f="setId" data-bc-rerender="1">${setOptions(sets, cfg.setId)}</select>
                    </label>
                    <label class="field-label">
                        <span>Entries to Include</span>
                        <select class="input" data-bc-f="rowScope">${rowScopeOptionsHtml(cfg.rowScope || 'all')}</select>
                    </label>
                    <label class="field-label">
                        <span>Title Field</span>
                        <select class="input" data-bc-f="titleField">${setFieldOptions(sets, cfg.setId, cfg.titleField, { includeLabel: true })}</select>
                    </label>
                    <label class="field-label">
                        <span>Subtitle Field</span>
                        <select class="input" data-bc-f="subtitleField">${setFieldOptions(sets, cfg.setId, cfg.subtitleField, { includeLabel: false })}</select>
                    </label>
                ` : ''}
            </div>
            ${!isScheduleSource ? `
                <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:6px;">
                    <label class="check-row"><input type="checkbox" data-bc-bool="hideCompleted" ${cfg.hideCompleted ? 'checked' : ''}><span>Hide Completed Segments</span></label>
                </div>
            ` : ''}
        </div>

        <div class="inspector-section">
            <div class="micro-head">Current vs. Upcoming Emphasis, Badges &amp; Time</div>
            <div class="dl-theme-form-grid">
                <label class="field-label">
                    <span>Current Event Emphasis</span>
                    <select class="input" data-bc-f="currentEmphasis">
                        <option value="hero-card"${cfg.currentEmphasis === 'hero-card' ? ' selected' : ''}>Hero Card (Elevated Accent Tint)</option>
                        <option value="accent-bar"${cfg.currentEmphasis === 'accent-bar' ? ' selected' : ''}>Accent Rail (Bold Edge Bar)</option>
                        <option value="glow-frame"${cfg.currentEmphasis === 'glow-frame' ? ' selected' : ''}>Glow Frame (Illuminated Border)</option>
                        <option value="solid-accent"${cfg.currentEmphasis === 'solid-accent' ? ' selected' : ''}>Solid Accent Fill (High Contrast)</option>
                        <option value="minimal"${cfg.currentEmphasis === 'minimal' ? ' selected' : ''}>Minimal (Pure Typography)</option>
                    </select>
                </label>
                <label class="field-label">
                    <span>Upcoming Items Style</span>
                    <select class="input" data-bc-f="upcomingStyle">
                        <option value="cards"${cfg.upcomingStyle === 'cards' ? ' selected' : ''}>Bordered Cards</option>
                        <option value="rows"${cfg.upcomingStyle === 'rows' ? ' selected' : ''}>Clean Flat Rows</option>
                        <option value="dividers"${cfg.upcomingStyle === 'dividers' ? ' selected' : ''}>Hairline Dividers</option>
                        <option value="minimal"${cfg.upcomingStyle === 'minimal' ? ' selected' : ''}>Minimal Text List</option>
                    </select>
                </label>
                <label class="field-label">
                    <span>Current Item Badge Mode</span>
                    <select class="input" data-bc-f="currentBadgeMode">
                        <option value="auto"${cfg.currentBadgeMode === 'auto' ? ' selected' : ''}>Auto (NOW live → UP NEXT on breaks)</option>
                        <option value="up-next"${cfg.currentBadgeMode === 'up-next' ? ' selected' : ''}>Always Show UP NEXT on Current Item</option>
                        <option value="now-and-up-next"${cfg.currentBadgeMode === 'now-and-up-next' ? ' selected' : ''}>NOW on Current + UP NEXT on First Upcoming</option>
                    </select>
                </label>
                <label class="field-label">
                    <span>Current Badge Placement</span>
                    <select class="input" data-bc-f="currentBadgePosition">
                        <option value="above"${cfg.currentBadgePosition === 'above' ? ' selected' : ''}>Stacked Above Title</option>
                        <option value="inline"${cfg.currentBadgePosition === 'inline' ? ' selected' : ''}>Inline Before Title</option>
                        <option value="right"${cfg.currentBadgePosition === 'right' ? ' selected' : ''}>Inline Right of Title</option>
                    </select>
                </label>
                <label class="field-label">
                    <span>Current Item Time Display</span>
                    <select class="input" data-bc-f="currentTimeMode">
                        <option value="hidden"${cfg.currentTimeMode === 'hidden' ? ' selected' : ''}>Hidden (No Time on Current Item)</option>
                        <option value="duration"${cfg.currentTimeMode === 'duration' ? ' selected' : ''}>Show Duration / Estimate</option>
                        <option value="remaining"${cfg.currentTimeMode === 'remaining' ? ' selected' : ''}>Show Live Time Remaining</option>
                    </select>
                </label>
                <label class="field-label">
                    <span>Upcoming Time Placement</span>
                    <select class="input" data-bc-f="upcomingTimePosition">
                        <option value="right"${cfg.upcomingTimePosition === 'right' ? ' selected' : ''}>Inline Right</option>
                        <option value="left"${cfg.upcomingTimePosition === 'left' ? ' selected' : ''}>Inline Left (Timetable)</option>
                        <option value="inline-title"${cfg.upcomingTimePosition === 'inline-title' ? ' selected' : ''}>Inline Next to Title</option>
                        <option value="below"${cfg.upcomingTimePosition === 'below' ? ' selected' : ''}>Stacked Below Details</option>
                    </select>
                </label>
                <label class="field-label">
                    <span>Upcoming Dimming (${Number(cfg.upcomingOpacity) || 88}%)</span>
                    <input type="range" data-bc-num="upcomingOpacity" min="30" max="100" step="2" value="${Number(cfg.upcomingOpacity) || 88}">
                </label>
                ${!isScheduleSource ? `
                    <label class="field-label">
                        <span>Past / Done Dimming (${Number(cfg.pastOpacity) || 48}%)</span>
                        <input type="range" data-bc-num="pastOpacity" min="15" max="100" step="2" value="${Number(cfg.pastOpacity) || 48}">
                    </label>
                ` : ''}
                <label class="field-label">
                    <span>Header Title</span>
                    <input type="text" class="input" data-bc-f="title" value="${esc(cfg.title)}" placeholder="RUN OF SHOW">
                </label>
                <label class="field-label">
                    <span>Active Badge Text</span>
                    <input type="text" class="input" data-bc-f="nowLabel" value="${esc(cfg.nowLabel || 'NOW')}" placeholder="NOW PLAYING">
                </label>
                <label class="field-label">
                    <span>Up-Next Badge Text</span>
                    <input type="text" class="input" data-bc-f="upNextLabel" value="${esc(cfg.upNextLabel || 'UP NEXT')}" placeholder="UP NEXT or (Up Next)">
                </label>
                ${isStacked ? `
                    <label class="field-label">
                        <span>Upcoming Section Label (optional)</span>
                        <input type="text" class="input" data-bc-f="upcomingHeader" value="${esc(cfg.upcomingHeader || '')}" placeholder="e.g. COMING UP">
                    </label>
                ` : ''}
            </div>
        </div>

        <div class="inspector-section">
            <div class="micro-head">Typography Sizing, Weights &amp; Card Spacing</div>
            <div class="dl-theme-form-grid">
                <label class="field-label">
                    <span>Current Title Size (px)</span>
                    <input type="number" class="input" data-bc-num="currentTitleSize" min="11" max="56" value="${Number(cfg.currentTitleSize) || 18}">
                </label>
                <label class="field-label">
                    <span>Upcoming Title Size (px)</span>
                    <input type="number" class="input" data-bc-num="upcomingTitleSize" min="10" max="42" value="${Number(cfg.upcomingTitleSize) || 14}">
                </label>
                <label class="field-label">
                    <span>Current Title Weight</span>
                    <select class="input" data-bc-f="currentWeight">
                        ${WEIGHT_OPTIONS.map(([v, l]) => `<option value="${v}"${String(cfg.currentWeight) === v ? ' selected' : ''}>${l}</option>`).join('')}
                    </select>
                </label>
                <label class="field-label">
                    <span>Upcoming Title Weight</span>
                    <select class="input" data-bc-f="upcomingWeight">
                        ${WEIGHT_OPTIONS.map(([v, l]) => `<option value="${v}"${String(cfg.upcomingWeight) === v ? ' selected' : ''}>${l}</option>`).join('')}
                    </select>
                </label>
                <label class="field-label">
                    <span>Metadata Size (px)</span>
                    <input type="number" class="input" data-bc-num="metaSize" min="9" max="28" value="${Number(cfg.metaSize) || 12}">
                </label>
                <label class="field-label">
                    <span>Time / Countdown Size (px)</span>
                    <input type="number" class="input" data-bc-num="timeSize" min="9" max="32" value="${Number(cfg.timeSize) || 12}">
                </label>
                <label class="field-label">
                    <span>Header Size (px)</span>
                    <input type="number" class="input" data-bc-num="headerSize" min="9" max="36" value="${Number(cfg.headerSize) || 13}">
                </label>
                <label class="field-label">
                    <span>Status Badge Size (px)</span>
                    <input type="number" class="input" data-bc-num="badgeSize" min="8" max="24" value="${Number(cfg.badgeSize) || 10}">
                </label>
                <label class="field-label">
                    <span>Current Card Padding (px)</span>
                    <input type="number" class="input" data-bc-num="currentPadding" min="2" max="36" value="${Number(cfg.currentPadding) || 12}">
                </label>
                <label class="field-label">
                    <span>Upcoming Row Padding (px)</span>
                    <input type="number" class="input" data-bc-num="itemPadding" min="2" max="28" value="${Number(cfg.itemPadding) || 9}">
                </label>
                <label class="field-label">
                    <span>Gap Between Events (px)</span>
                    <input type="number" class="input" data-bc-num="itemGap" min="2" max="32" value="${Number(cfg.itemGap) || 8}">
                </label>
                <label class="field-label">
                    <span>Item Corner Radius (px)</span>
                    <input type="number" class="input" data-bc-num="itemRadius" min="0" max="28" value="${Number(cfg.itemRadius) || 8}">
                </label>
            </div>
        </div>

        <div class="inspector-section">
            <div class="micro-head">Elements, Countdown &amp; Schedule Details (Inline vs. Stacked)</div>
            <div class="dl-theme-form-grid" style="margin-bottom:8px;">
                <label class="field-label">
                    <span>Time / Countdown Format</span>
                    <select class="input" data-bc-f="relativeTimeStyle">
                        <option value="pill"${cfg.relativeTimeStyle === 'pill' ? ' selected' : ''}>Badge Pill (45 min)</option>
                        <option value="prefix"${cfg.relativeTimeStyle === 'prefix' ? ' selected' : ''}>Prefixed Text (in 45 min)</option>
                        <option value="plain"${cfg.relativeTimeStyle === 'plain' ? ' selected' : ''}>Clean Plain Text (45 min)</option>
                        <option value="clock"${cfg.relativeTimeStyle === 'clock' ? ' selected' : ''}>Scheduled Clock Time (11:30 PM)</option>
                    </select>
                </label>
                <label class="field-label">
                    <span>Inline Detail Separator</span>
                    <select class="input" data-bc-f="metaSeparator">
                        <option value=" · "${(cfg.metaSeparator || ' · ') === ' · ' ? ' selected' : ''}>Dot ( · )</option>
                        <option value=" | "${cfg.metaSeparator === ' | ' ? ' selected' : ''}>Pipe ( | )</option>
                        <option value=" — "${cfg.metaSeparator === ' — ' ? ' selected' : ''}>Dash ( — )</option>
                        <option value=" / "${cfg.metaSeparator === ' / ' ? ' selected' : ''}>Slash ( / )</option>
                        <option value="  "${cfg.metaSeparator === '  ' ? ' selected' : ''}>Spaces Only</option>
                    </select>
                </label>
            </div>
            <div style="display:flex;gap:10px 14px;flex-wrap:wrap;">
                <label class="check-row"><input type="checkbox" data-bc-bool="showHeader" ${cfg.showHeader ? 'checked' : ''}><span>Header Bar</span></label>
                <label class="check-row"><input type="checkbox" data-bc-bool="showCurrent" ${cfg.showCurrent !== false ? 'checked' : ''}><span>Current Event</span></label>
                <label class="check-row"><input type="checkbox" data-bc-bool="showNowBadge" ${cfg.showNowBadge !== false ? 'checked' : ''}><span>NOW / UP NEXT Badge</span></label>
                <label class="check-row"><input type="checkbox" data-bc-bool="showRelativeTime" ${cfg.showRelativeTime !== false ? 'checked' : ''}><span>Upcoming Countdown / Start Time</span></label>
                <label class="check-row"><input type="checkbox" data-bc-bool="showDuration" ${cfg.showDuration ? 'checked' : ''}><span>Upcoming Fallback Durations</span></label>
                ${!isStacked && !isRotating ? `
                    <label class="check-row"><input type="checkbox" data-bc-bool="showProgress" ${cfg.showProgress ? 'checked' : ''}><span>Progress Counter</span></label>
                    <label class="check-row"><input type="checkbox" data-bc-bool="showNumbers" ${cfg.showNumbers ? 'checked' : ''}><span>Step Numbers</span></label>
                ` : ''}
                ${isRotating ? `<label class="check-row"><input type="checkbox" data-bc-bool="showPager" ${cfg.showPager !== false ? 'checked' : ''}><span>Slide Counter (1/4)</span></label>` : ''}
            </div>
            <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border);display:grid;gap:8px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                    <label class="check-row"><input type="checkbox" data-bc-bool="showMeta" data-bc-rerender="1" ${cfg.showMeta !== false ? 'checked' : ''}><span><strong>Show Schedule Details</strong></span></label>
                    ${cfg.showMeta !== false ? `<label class="check-row"><input type="checkbox" data-bc-bool="showSystemTech" ${cfg.showSystemTech !== false ? 'checked' : ''}><span>Include Hardware / Tech in System</span></label>` : ''}
                </div>
                ${cfg.showMeta !== false ? `
                    <div class="dl-theme-form-grid">
                        ${[
                            ['systemPlacement', 'System', true],
                            ['yearPlacement', 'Release Year', true],
                            ['subtitlePlacement', 'Category / Subtitle', true],
                            ['playersPlacement', 'Players', false],
                            ['hostsPlacement', 'Hosts', false],
                            ['commentatorsPlacement', 'Commentators', false]
                        ].map(([key, label, allowWithTitle]) => `
                            <label class="field-label">
                                <span>${label}</span>
                                <select class="input" data-bc-f="${key}">
                                    <option value="hidden"${cfg[key] === 'hidden' ? ' selected' : ''}>Hidden</option>
                                    <option value="inline"${cfg[key] === 'inline' ? ' selected' : ''}>Inline (Shared Row)</option>
                                    <option value="stacked"${cfg[key] === 'stacked' ? ' selected' : ''}>Stacked (Own Line)</option>
                                    ${allowWithTitle ? `<option value="with-title"${cfg[key] === 'with-title' ? ' selected' : ''}>Inline Next to Title</option>` : ''}
                                </select>
                            </label>
                        `).join('')}
                        <label class="field-label">
                            <span>Players Prefix Label (optional)</span>
                            <input type="text" class="input" data-bc-f="playersLabel" value="${esc(cfg.playersLabel || '')}" placeholder="Blank = names only">
                        </label>
                        <label class="field-label">
                            <span>Hosts Prefix Label</span>
                            <input type="text" class="input" data-bc-f="hostsLabel" value="${esc(cfg.hostsLabel !== undefined ? cfg.hostsLabel : 'Host')}" placeholder="Host">
                        </label>
                        <label class="field-label">
                            <span>Commentators Prefix Label</span>
                            <input type="text" class="input" data-bc-f="commentatorsLabel" value="${esc(cfg.commentatorsLabel !== undefined ? cfg.commentatorsLabel : 'Comms')}" placeholder="Comms">
                        </label>
                    </div>
                ` : ''}
            </div>
        </div>

        <div class="inspector-section">
            <details ${hasColorOverrides ? 'open' : ''}>
                <summary class="micro-head" style="cursor:pointer;display:flex;align-items:center;justify-content:space-between;">
                    <span>Current vs. Upcoming Color Overrides (Optional — Blank Inherits Theme)</span>
                    ${hasColorOverrides ? '<button type="button" class="btn btn-secondary btn-sm" data-bc-tl-reset-colors="1">Reset All to Theme</button>' : ''}
                </summary>
                <div style="display:grid;gap:12px;margin-top:10px;">
                    <div>
                        <div class="micro-head" style="margin-bottom:6px;">Current / Active Event Colors</div>
                        <div class="dl-theme-form-grid">
                            ${optColorRow('Current Card Fill', 'currentBg', cfg.currentBg, { allowVar: allowVarColor, fallbackHex: '#1e3a5f' })}
                            ${optColorRow('Current Border / Rail', 'currentBorder', cfg.currentBorder, { allowVar: allowVarColor, fallbackHex: '#38bdf8' })}
                            ${optColorRow('Current Title Color', 'currentTitleColor', cfg.currentTitleColor, { allowVar: allowVarColor, fallbackHex: '#ffffff' })}
                            ${optColorRow('Current Meta Color', 'currentMetaColor', cfg.currentMetaColor, { allowVar: allowVarColor, fallbackHex: '#cbd5e1' })}
                            ${optColorRow('NOW Badge Fill', 'nowBadgeBg', cfg.nowBadgeBg, { allowVar: allowVarColor, fallbackHex: '#38bdf8' })}
                            ${optColorRow('NOW Badge Text', 'nowBadgeColor', cfg.nowBadgeColor, { allowVar: allowVarColor, fallbackHex: '#090d16' })}
                        </div>
                    </div>
                    <div>
                        <div class="micro-head" style="margin-bottom:6px;">Upcoming Events, Header &amp; Countdown Colors</div>
                        <div class="dl-theme-form-grid">
                            ${optColorRow('Upcoming Card Fill', 'upcomingBg', cfg.upcomingBg, { allowVar: allowVarColor, fallbackHex: '#1e293b' })}
                            ${optColorRow('Upcoming Border / Divider', 'upcomingBorder', cfg.upcomingBorder, { allowVar: allowVarColor, fallbackHex: '#334155' })}
                            ${optColorRow('Upcoming Title Color', 'upcomingTitleColor', cfg.upcomingTitleColor, { allowVar: allowVarColor, fallbackHex: '#f8fafc' })}
                            ${optColorRow('Upcoming Meta Color', 'upcomingMetaColor', cfg.upcomingMetaColor, { allowVar: allowVarColor, fallbackHex: '#94a3b8' })}
                            ${optColorRow('Time Pill Fill', 'timePillBg', cfg.timePillBg, { allowVar: allowVarColor, fallbackHex: '#1e3a5f' })}
                            ${optColorRow('Time Text Color', 'timePillColor', cfg.timePillColor, { allowVar: allowVarColor, fallbackHex: '#38bdf8' })}
                            ${optColorRow('Header Title Color', 'headerColor', cfg.headerColor, { allowVar: allowVarColor, fallbackHex: '#38bdf8' })}
                        </div>
                    </div>
                </div>
            </details>
        </div>

        ${cfg.sourceMode === 'segments' ? `
            <div class="inspector-section">
                <div class="micro-head">Show Segments (Drag Handle to Reorder)</div>
                <div style="display:grid;gap:8px;">
                    ${(cfg.segments || []).map((seg, idx) => renderListCard('segments', idx, `
                        <div style="display:grid;grid-template-columns:1fr 1fr 70px;gap:6px;">
                            <input type="text" class="input" data-bc-item="segments" data-bc-idx="${idx}" data-bc-k="title" value="${esc(seg.title)}" placeholder="Title">
                            <input type="text" class="input" data-bc-item="segments" data-bc-idx="${idx}" data-bc-k="subtitle" value="${esc(seg.subtitle)}" placeholder="Subtitle">
                            <input type="number" class="input" data-bc-item-num="segments" data-bc-idx="${idx}" data-bc-k="durationMin" min="0" max="600" value="${seg.durationMin}" title="Duration (min)">
                        </div>
                    `)).join('')}
                    <button type="button" class="btn btn-secondary btn-sm" data-bc-list-add="segments">+ Add Segment</button>
                </div>
            </div>
        ` : ''}`;
}
