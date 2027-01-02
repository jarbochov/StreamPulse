(function () {
    'use strict';

    const TAB_STORAGE_KEY = 'streampulse:obs-borders:tab';
    const INSPECTOR_TAB_KEY = 'streampulse:obs-borders:inspector-tab';
    const ADV_STORAGE_KEY = 'streampulse:obs-borders:adv-open';
    const BG_STORAGE_KEY = 'streampulse:obs-borders:bg';
    const VIEW_STORAGE_KEY = 'streampulse:obs-borders:view';
    const FILTER_STORAGE_KEY = 'streampulse:obs-borders:filter';

    const SHARED = window.StreamPulseBorderCatalog || window.OverlayShared || {};
    const BORDER_STYLE_GROUPS = Array.isArray(SHARED.BORDER_STYLE_GROUPS) ? SHARED.BORDER_STYLE_GROUPS : [];
    const BORDER_ANIMATION_GROUPS = Array.isArray(SHARED.BORDER_ANIMATION_GROUPS) ? SHARED.BORDER_ANIMATION_GROUPS : [];
    const STYLE_CODE_MAP = SHARED.STYLE_CODE_MAP || { solid: 0 };
    const ANIM_CODE_MAP = SHARED.ANIM_CODE_MAP || { none: 0 };
    const SHADOW_MODES = Array.isArray(SHARED.SHADOW_MODES) ? SHARED.SHADOW_MODES : [
        { id: 'soft', label: 'Soft Drop (Feathered)', code: 0 },
        { id: 'hard', label: 'Hard Offset (Solid Card)', code: 1 },
        { id: 'layered', label: 'Layered Elevation (Contact + Soft)', code: 2 },
        { id: 'inset', label: 'Inner Shadow (Inset over Source)', code: 3 }
    ];
    const SHADOW_MODE_MAP = SHARED.SHADOW_MODE_MAP || { soft: 0, hard: 1, layered: 2, inset: 3 };
    const BACKGROUND_MODE_MAP = SHARED.BACKGROUND_MODE_MAP || {
        none: 0,
        person: 1,
        solid: 2,
        gradient: 3,
        'tv-static': 4
    };

    const PLACEMENT_HINTS = {
        outside: 'Expands the OBS canvas evenly outward so borders sit outside your 16:9 video cleanly.',
        center: 'Straddles the source edge half inside and half outside; auto-expands for the outer half + glow.',
        inside: 'Renders strictly inside your 16:9 source dimensions (0px expansion — outer shadows & external glow are unavailable; Inner Glow & Inner Shadow still work).'
    };

    function parseTabFromHash() {
        const h = String(window.location.hash || '').replace(/^#/, '').trim().toLowerCase();
        if (h === 'sources' || h === 'live' || h === 'obs') return 'sources';
        if (h === 'designer' || h === 'profiles' || h === 'editor') return 'designer';
        if (h === 'setup' || h === 'api' || h === 'script') return 'setup';
        return '';
    }

    let studioState = null;
    let selectedProfileId = '';
    let workingProfile = null;
    let variableValues = {};

    function setStudioState(nextState) {
        if (!nextState || typeof nextState !== 'object') return;
        const prevBuiltins = studioState?.builtinPalettes || studioState?.palettes || null;
        const nextBuiltins = (nextState.palettes && Object.keys(nextState.palettes).length)
            ? { ...nextState.palettes }
            : (prevBuiltins ? { ...prevBuiltins } : {});
        studioState = nextState;
        studioState.builtinPalettes = nextBuiltins;
        mergeSharedPalettesIntoState();
    }
    let variableSettingsEnabled = true;
    let obsFilterStatuses = {};
    let obsByScene = {};
    let currentProgramScene = '';
    let obsConnected = false;
    let activeTab = parseTabFromHash() || localStorage.getItem(TAB_STORAGE_KEY) || 'sources';
    let activeInspectorTab = localStorage.getItem(INSPECTOR_TAB_KEY) || 'geometry';
    let sourceViewMode = localStorage.getItem(VIEW_STORAGE_KEY) || 'sources';
    let sourceFilter = localStorage.getItem(FILTER_STORAGE_KEY) || 'all';
    const expandedDrawers = new Set();
    const collapsedGroups = new Set(['grp:scenes']);
    let previewBg = localStorage.getItem(BG_STORAGE_KEY) || 'cam';
    let showGuides = true;
    let animFrameId = null;
    let animOriginMs = performance.now();
    let previewPaused = false;
    let pausedElapsedMs = 0;
    let varBinderMounted = false;
    let isPopulating = false;

    const VAR_TOKEN_RE = /^(?:var:([a-zA-Z0-9_.-]+)(?:\|(.*))?|\{\{\s*var\.([a-zA-Z0-9_.-]+)(?:\|([\s\S]*?))?\s*\}\})$/;

    function showToast(msg) {
        const el = document.getElementById('ob-toast');
        if (!el) return;
        el.textContent = msg;
        el.classList.add('show');
        clearTimeout(el._t);
        el._t = setTimeout(() => el.classList.remove('show'), 2600);
    }

    function normalizePlacement(p) {
        if (p === 'outside' || p === 'outset') return 'outside';
        if (p === 'center' || p === 'middle') return 'center';
        if (p === 'inside' || p === 'inset') return 'inside';
        return 'outside';
    }

    function normalizeStyleAlias(style) {
        if (style === 'gradient' || style === 'conic-gradient') return 'solid';
        if (style === 'outset-bevel') return 'outset';
        if (style === 'inset-bevel') return 'inset';
        if (style === 'corners') return 'corner-brackets';
        return STYLE_CODE_MAP[style] !== undefined ? style : 'solid';
    }

    function normalizeAnimAlias(type) {
        if (type === 'rotate-gradient') return 'rotating';
        if (type === 'pulse-glow') return 'pulsing';
        if (type === 'shimmer-bevel') return 'laser-scan';
        if (type === 'color-cycle') return 'gradient';
        return ANIM_CODE_MAP[type] !== undefined ? type : 'none';
    }

    function populateStyleSelects() {
        document.querySelectorAll('select.ob-style-select').forEach(sel => {
            sel.innerHTML = '';
            for (const grp of BORDER_STYLE_GROUPS) {
                const og = document.createElement('optgroup');
                og.label = grp.label;
                for (const opt of grp.options) {
                    const o = document.createElement('option');
                    o.value = opt.id ?? opt[0];
                    o.textContent = opt.label ?? opt[1];
                    og.appendChild(o);
                }
                sel.appendChild(og);
            }
        });

        const animSel = document.getElementById('ob-anim-type');
        if (animSel) {
            animSel.innerHTML = '';
            const noneOpt = document.createElement('option');
            noneOpt.value = 'none';
            noneOpt.textContent = 'None (static)';
            animSel.appendChild(noneOpt);
            for (const grp of BORDER_ANIMATION_GROUPS) {
                const og = document.createElement('optgroup');
                og.label = grp.label;
                for (const opt of grp.options) {
                    const o = document.createElement('option');
                    o.value = opt.id ?? opt[0];
                    o.textContent = opt.label ?? opt[1];
                    og.appendChild(o);
                }
                animSel.appendChild(og);
            }
        }

        const shSel = document.getElementById('ob-shadow-mode');
        if (shSel) {
            shSel.innerHTML = '';
            for (const m of SHADOW_MODES) {
                const o = document.createElement('option');
                o.value = m.id;
                o.textContent = m.label;
                shSel.appendChild(o);
            }
        }
    }

    function updateBgFieldVisibility(bgMode) {
        const mode = bgMode || 'none';
        const iconWrap = document.getElementById('ob-bg-icon-wrap');
        const colorsWrap = document.getElementById('ob-bg-colors-wrap');
        const c2Wrap = document.getElementById('ob-bg-c2-wrap');
        const angleWrap = document.getElementById('ob-bg-angle-wrap');
        const staticWrap = document.getElementById('ob-bg-static-wrap');
        if (iconWrap) iconWrap.hidden = mode !== 'person';
        if (colorsWrap) colorsWrap.hidden = mode === 'none';
        if (c2Wrap) c2Wrap.hidden = mode === 'solid' || mode === 'tv-static';
        if (angleWrap) angleWrap.hidden = mode !== 'gradient' && mode !== 'person';
        if (staticWrap) staticWrap.hidden = mode !== 'tv-static';
    }

    function updatePadFieldVisibility(placement, autoPad) {
        const isInside = normalizePlacement(placement) === 'inside';
        const autoRow = document.getElementById('ob-auto-pad-row');
        const autoWrap = document.getElementById('ob-pad-auto-wrap');
        const manualWrap = document.getElementById('ob-pad-manual-wrap');
        if (autoRow) autoRow.style.opacity = isInside ? '0.45' : '1';
        if (autoWrap) autoWrap.hidden = isInside || !autoPad;
        if (manualWrap) manualWrap.hidden = isInside || autoPad;
    }

    function updateBorderDesignerVisibility(profile) {
        const p = profile || workingProfile;
        if (!p) return;
        const innerOn = Boolean(p.inner?.enabled);
        const outerOn = Boolean(p.outer?.enabled);
        const glowOn = Boolean(p.glow?.enabled);
        const animOn = normalizeAnimAlias(p.animation?.type || 'none') !== 'none';

        const toggleSect = (sectId, bodyId, on) => {
            const sect = document.getElementById(sectId);
            const body = document.getElementById(bodyId);
            if (sect) sect.classList.toggle('is-disabled', !on);
            if (body) body.hidden = !on;
        };
        toggleSect('ob-sect-inner', 'ob-inner-body', innerOn);
        toggleSect('ob-sect-outer', 'ob-outer-body', outerOn);
        toggleSect('ob-sect-icons', 'ob-icons-body', Boolean(p.icons?.enabled));
        toggleSect('ob-sect-glow', 'ob-glow-body', glowOn);
        toggleSect('ob-sect-shadow', 'ob-shadow-body', Boolean(p.shadow?.enabled));

        const shMode = p.shadow?.mode || 'soft';
        const isInside = normalizePlacement(p.placement) === 'inside';
        const shBlurWrap = document.getElementById('ob-shadow-blur-wrap');
        if (shBlurWrap) shBlurWrap.hidden = shMode === 'hard';
        const shInsetWrap = document.getElementById('ob-shadow-inset-wrap');
        if (shInsetWrap) shInsetWrap.hidden = shMode !== 'inset';
        const glowInsideNote = document.getElementById('ob-glow-inside-note');
        if (glowInsideNote) glowInsideNote.hidden = !isInside || Boolean(p.glow?.inner);
        const shInsideNote = document.getElementById('ob-shadow-inside-note');
        if (shInsideNote) shInsideNote.hidden = !isInside || shMode === 'inset';
        document.querySelectorAll('#ob-shadow-mode option').forEach(opt => {
            if (opt.value !== 'inset') opt.disabled = isInside;
        });

        // Auto-migrate & disable "Match Primary Border" when Primary Border is OFF
        const copyPrimaryPalTo = (targetLayer, maxStops) => {
            if (!targetLayer || !p.inner) return;
            targetLayer.palette = p.inner.palette || 'neon';
            if (Array.isArray(p.inner.paletteColors) && p.inner.paletteColors.length >= 2) {
                targetLayer.paletteColors = p.inner.paletteColors.slice(0, maxStops);
            }
            targetLayer.gradientMode = p.inner.gradientMode || 'smooth';
            targetLayer.gradientSpread = p.inner.gradientSpread ?? 1;
        };
        const outerInheritOpt = document.querySelector('#ob-outer-pal-mode option[value="inherit"]');
        if (outerInheritOpt) outerInheritOpt.disabled = !innerOn;
        if (!innerOn && p.outer?.paletteMode === 'inherit') {
            p.outer.paletteMode = 'palette';
            copyPrimaryPalTo(p.outer, 8);
            const sel = document.getElementById('ob-outer-pal-mode');
            if (sel) sel.value = 'palette';
            const pSel = document.getElementById('ob-outer-pal-preset');
            if (pSel) pSel.value = p.outer.palette;
            renderPaletteStops('outer', 8);
        }
        const glowInheritOpt = document.querySelector('#ob-glow-pal-mode option[value="inherit"]');
        if (glowInheritOpt) glowInheritOpt.disabled = !innerOn;
        if (!innerOn && p.glow?.paletteMode === 'inherit') {
            p.glow.paletteMode = 'palette';
            copyPrimaryPalTo(p.glow, 8);
            const sel = document.getElementById('ob-glow-pal-mode');
            if (sel) sel.value = 'palette';
            const pSel = document.getElementById('ob-glow-pal-preset');
            if (pSel) pSel.value = p.glow.palette;
            renderPaletteStops('glow', 8);
        }
        const iconsInheritOpt = document.querySelector('#ob-icons-color-mode option[value="palette"]');
        if (iconsInheritOpt) iconsInheritOpt.disabled = !innerOn;
        if (!innerOn && p.icons?.colorMode === 'palette') {
            p.icons.colorMode = 'custom-palette';
            copyPrimaryPalTo(p.icons, 8);
            const sel = document.getElementById('ob-icons-color-mode');
            if (sel) sel.value = 'custom-palette';
            const pSel = document.getElementById('ob-icons-pal-preset');
            if (pSel) pSel.value = p.icons.palette;
            renderPaletteStops('icons', 8);
        }

        const punchoutOpt = document.querySelector('#ob-icons-blend option[value="punchout"]');
        if (punchoutOpt) punchoutOpt.disabled = !innerOn && !outerOn;
        if (!innerOn && !outerOn && p.icons?.blendMode === 'punchout') {
            p.icons.blendMode = 'normal';
            const bSel = document.getElementById('ob-icons-blend');
            if (bSel) bSel.value = 'normal';
        }

        const inPalOn = p.inner?.paletteMode === 'palette';
        const outPalMode = p.outer?.paletteMode || 'two-color';
        const glPalMode = p.glow?.paletteMode || 'solid';
        const icColorMode = p.icons?.colorMode || 'per-icon';

        const inTwoCol = document.getElementById('ob-inner-twocolor-wrap');
        if (inTwoCol) inTwoCol.hidden = inPalOn;
        const innerAng = document.getElementById('ob-inner-angle-wrap');
        if (innerAng) innerAng.hidden = !(p.inner?.gradient || inPalOn);
        const innerAngField = document.getElementById('ob-inner-angle-field');
        if (innerAngField) innerAngField.hidden = p.inner?.gradientMapping === 'perimeter';
        const inPresetWrap = document.getElementById('ob-inner-pal-preset-wrap');
        if (inPresetWrap) inPresetWrap.hidden = !inPalOn;
        const inStopsWrap = document.getElementById('ob-inner-pal-stops-wrap');
        if (inStopsWrap) inStopsWrap.hidden = !(inPalOn && p.inner?.palette === 'custom');

        const outTwoCol = document.getElementById('ob-outer-twocolor-wrap');
        if (outTwoCol) outTwoCol.hidden = outPalMode !== 'two-color';
        const outerAng = document.getElementById('ob-outer-angle-wrap');
        if (outerAng) outerAng.hidden = !((outPalMode === 'two-color' && p.outer?.gradient) || outPalMode === 'palette');
        const outerAngField = document.getElementById('ob-outer-angle-field');
        if (outerAngField) outerAngField.hidden = p.outer?.gradientMapping === 'perimeter';
        const outPresetWrap = document.getElementById('ob-outer-pal-preset-wrap');
        if (outPresetWrap) outPresetWrap.hidden = outPalMode !== 'palette';
        const outStopsWrap = document.getElementById('ob-outer-pal-stops-wrap');
        if (outStopsWrap) outStopsWrap.hidden = !(outPalMode === 'palette' && p.outer?.palette === 'custom');

        const glSolidWrap = document.getElementById('ob-glow-solid-wrap');
        if (glSolidWrap) glSolidWrap.hidden = glPalMode !== 'solid';
        const glPresetWrap = document.getElementById('ob-glow-pal-preset-wrap');
        if (glPresetWrap) glPresetWrap.hidden = glPalMode !== 'palette';
        const glBarRow = document.getElementById('ob-glow-pal-bar-row');
        if (glBarRow) glBarRow.hidden = glPalMode !== 'palette';
        const glStopsWrap = document.getElementById('ob-glow-pal-stops-wrap');
        if (glStopsWrap) glStopsWrap.hidden = !(glPalMode === 'palette' && p.glow?.palette === 'custom');
        const glOptsWrap = document.getElementById('ob-glow-pal-opts-wrap');
        if (glOptsWrap) glOptsWrap.hidden = glPalMode !== 'palette';

        const icPalOn = icColorMode === 'custom-palette';
        const icPresetWrap = document.getElementById('ob-icons-pal-preset-wrap');
        if (icPresetWrap) icPresetWrap.hidden = !icPalOn;
        const icStopsWrap = document.getElementById('ob-icons-pal-stops-wrap');
        if (icStopsWrap) icStopsWrap.hidden = !(icPalOn && p.icons?.palette === 'custom');
        const icSpreadField = document.getElementById('ob-icons-spread-field');
        const icGradMode = p.icons?.gradientMode || 'smooth';
        if (icSpreadField) icSpreadField.hidden = icGradMode === 'per-icon-order' || icGradMode === 'per-icon-random';
        document.querySelectorAll('#ob-icons-list input[data-icon-color]').forEach(el => {
            el.hidden = icColorMode !== 'per-icon';
        });

        const icLayout = p.icons?.layout || 'perimeter';
        const icSpacingField = document.getElementById('ob-icons-spacing-field');
        if (icSpacingField) icSpacingField.hidden = icLayout === 'corners';
        const icSpeedField = document.getElementById('ob-icons-speed-field');
        if (icSpeedField) icSpeedField.hidden = icLayout === 'corners';
        const icCornerWrap = document.getElementById('ob-icons-corner-wrap');
        if (icCornerWrap) icCornerWrap.hidden = icLayout === 'perimeter';
        const icCornerMotionWrap = document.getElementById('ob-icons-corner-motion-wrap');
        if (icCornerMotionWrap) icCornerMotionWrap.hidden = icLayout === 'perimeter';
        const icCornerTuckWrap = document.getElementById('ob-icons-corner-tuck-wrap');
        if (icCornerTuckWrap) icCornerTuckWrap.hidden = icLayout !== 'corners-edges';
        const icFollowEdgeWrap = document.getElementById('ob-icons-follow-edge')?.closest('label');
        if (icFollowEdgeWrap) icFollowEdgeWrap.hidden = icLayout === 'corners';
        const icMotionSect = document.getElementById('ob-sect-icon-motion');
        if (icMotionSect) icMotionSect.hidden = !Boolean(p.icons?.enabled);
        const icMotion = p.icons?.motion || 'none';
        const icMotionParams = document.getElementById('ob-icons-motion-params');
        if (icMotionParams) icMotionParams.hidden = icMotion === 'none';
        const icMotionAmtField = document.getElementById('ob-icons-motion-amt-field');
        if (icMotionAmtField) icMotionAmtField.hidden = icMotion === 'spin';

        const animSpeed = document.getElementById('ob-anim-speed-wrap');
        const animParams = document.getElementById('ob-anim-params-wrap');
        if (animSpeed) animSpeed.hidden = !animOn;
        if (animParams) animParams.hidden = !animOn;
        const animCode = ANIM_CODE_MAP[normalizeAnimAlias(p.animation?.type || 'none')] || 0;
        const animC2Field = document.getElementById('ob-anim-c2-field');
        if (animC2Field) animC2Field.hidden = [6, 9, 11, 14, 15, 17, 18, 19].includes(animCode);
        const animSizeField = document.getElementById('ob-anim-size-field');
        if (animSizeField) animSizeField.hidden = animCode === 11;
        const animDirField = document.getElementById('ob-anim-dir-field');
        if (animDirField) animDirField.hidden = [6, 7, 13, 14, 15, 17, 18].includes(animCode);
        const animSizeLabel = document.querySelector('label[for="ob-anim-size"]');
        if (animSizeLabel) {
            const sizeLabels = {
                1: 'Beam Arc (%)',
                2: 'Beam Arc (%)',
                3: 'Laser Width (%)',
                4: 'Wave Intensity (%)',
                5: 'Beam Arc (%)',
                6: 'Pulse Depth (%)',
                7: 'Flash Intensity (%)',
                8: 'Wave Intensity (%)',
                9: 'Rainbow Blend (%)',
                10: 'Dash Scale (%)',
                12: 'Glint Width (%)',
                13: 'Sparkle Density (%)',
                14: 'Flicker Depth (%)',
                15: 'Pulse Depth (%)',
                16: 'Beam Arc (%)',
                17: 'Glitch Intensity (%)',
                18: 'Wobble Angle (%)',
                19: 'Bounce Amount (%)'
            };
            animSizeLabel.textContent = sizeLabels[animCode] || 'Beam Arc (%)';
        }
    }

    function isWorkingProfileDirty() {
        if (!workingProfile || !studioState?.profiles) return false;
        const saved = studioState.profiles.find(p => p.id === selectedProfileId);
        if (!saved) return true;
        // The form rewrites legacy placement names such as "outset", which is not an edit.
        const comparable = p => JSON.stringify({ ...p, placement: normalizePlacement(p.placement) });
        return comparable(workingProfile) !== comparable(saved);
    }

    async function confirmDiscardChanges() {
        if (!isWorkingProfileDirty()) return true;
        return window.StreamPulse.confirm(
            'Discard Unsaved Changes',
            `Discard unsaved changes to "${workingProfile.name || 'this profile'}"?`,
            { danger: true, confirmText: 'Discard' }
        );
    }

    function updateDirtyIndicators() {
        const dirty = isWorkingProfileDirty();
        const topPill = document.getElementById('ob-dirty-pill');
        const prevPill = document.getElementById('ob-preview-sync-pill');
        if (topPill) {
            topPill.textContent = dirty ? 'Unsaved Changes' : 'Synced';
            topPill.classList.toggle('is-dirty', dirty);
            topPill.classList.toggle('is-synced', !dirty);
        }
        if (prevPill) {
            prevPill.textContent = dirty ? 'Unsaved edits' : 'Synced with OBS';
            prevPill.classList.toggle('is-dirty', dirty);
            prevPill.classList.toggle('is-synced', !dirty);
        }
    }

    function switchInspectorTab(tab) {
        const valid = ['geometry', 'layers', 'fx', 'standby'];
        const clean = valid.includes(tab) ? tab : 'geometry';
        activeInspectorTab = clean;
        try { localStorage.setItem(INSPECTOR_TAB_KEY, clean); } catch {}
        document.querySelectorAll('#ob-inspector-tabs [data-ob-inspector]').forEach(btn => {
            const on = btn.dataset.obInspector === clean;
            btn.classList.toggle('active', on);
            btn.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        valid.forEach(k => {
            const pane = document.getElementById(`ob-inspector-${k}`);
            if (pane) pane.hidden = k !== clean;
        });
    }

    function updatePreviewPauseButtonUI() {
        const btn = document.getElementById('ob-btn-preview-pause');
        if (!btn) return;
        btn.classList.toggle('active', previewPaused);
        btn.innerHTML = previewPaused
            ? '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2"><polygon points="6 4 20 12 6 20 6 4"/></svg><span>Resume</span>'
            : '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg><span>Pause</span>';
    }

    function resolveToken(raw, fallback) {
        if (typeof raw === 'string') {
            const m = raw.trim().match(VAR_TOKEN_RE);
            if (m) {
                const key = m[1] || m[3] || '';
                const fb = (m[2] !== undefined ? m[2] : m[4]) ?? '';
                if (variableSettingsEnabled && variableValues[key] !== undefined && String(variableValues[key]).trim() !== '') {
                    return String(variableValues[key]).trim();
                }
                if (fb !== '') return fb;
                return fallback;
            }
        }
        return raw !== undefined && raw !== null && raw !== '' ? raw : fallback;
    }

    function resolveNum(raw, fallback, min, max) {
        const v = Number(resolveToken(raw, fallback));
        if (!Number.isFinite(v)) return fallback;
        return Math.max(min, Math.min(max, v));
    }

    function resolveColor(raw, fallback) {
        const c = String(resolveToken(raw, fallback) || fallback).trim();
        return /^#[0-9a-fA-F]{3,8}$/.test(c) ? c : fallback;
    }

    function hexToRgbaFloats(hex) {
        let h = String(hex || '#ffffffff').trim().replace(/^#/, '');
        if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2] + 'ff';
        else if (h.length === 4) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
        else if (h.length === 6) h += 'ff';
        if (h.length !== 8 || !/^[0-9a-fA-F]{8}$/.test(h)) return [1, 1, 1, 1];
        return [
            parseInt(h.slice(0, 2), 16) / 255,
            parseInt(h.slice(2, 4), 16) / 255,
            parseInt(h.slice(4, 6), 16) / 255,
            parseInt(h.slice(6, 8), 16) / 255
        ];
    }

    function colorPickHex(hex) {
        const c = resolveColor(hex, '#ffffff');
        const h = c.replace(/^#/, '');
        if (h.length === 3) return '#' + h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
        if (h.length >= 6) return '#' + h.slice(0, 6);
        return '#ffffff';
    }

    function cloneProfile(p) {
        return JSON.parse(JSON.stringify(p));
    }

    function setSegPressed(containerId, attr, val) {
        const container = document.getElementById(containerId);
        if (!container) return;
        container.querySelectorAll('button').forEach(btn => {
            btn.setAttribute('aria-pressed', btn.getAttribute(attr) === val ? 'true' : 'false');
        });
    }

    function setControlValue(id, rawVal, fallbackNumOrColor, { isColor = false } = {}) {
        const el = document.getElementById(id);
        if (!el) return;
        if (el.type === 'checkbox') {
            el.checked = Boolean(rawVal);
            return;
        }
        const rawStr = rawVal === undefined || rawVal === null ? '' : String(rawVal);
        if (VAR_TOKEN_RE.test(rawStr.trim())) {
            el.dataset.varToken = rawStr.trim();
            const resolved = resolveToken(rawStr, fallbackNumOrColor);
            el.value = isColor ? resolved : String(Number(resolved) || fallbackNumOrColor);
        } else {
            if (el.dataset.varToken) delete el.dataset.varToken;
            el.value = rawStr !== '' ? rawStr : String(fallbackNumOrColor ?? '');
        }
    }

    function syncColorPicker(textId, pickId) {
        const textEl = document.getElementById(textId);
        const pickEl = document.getElementById(pickId);
        if (!textEl || !pickEl) return;
        pickEl.value = colorPickHex(textEl.dataset.varToken || textEl.value);
    }

    function getFieldRawValue(id, fallback) {
        if (window.WizardVariableBinder) {
            const v = window.WizardVariableBinder.readValue(id);
            if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
        }
        const el = document.getElementById(id);
        return el ? el.value : fallback;
    }

    function syncWorkingProfileFromDom() {
        if (!workingProfile || isPopulating) return;
        const p = workingProfile;
        p.name = document.getElementById('ob-name')?.value || p.name;
        p.id = document.getElementById('ob-id')?.value || p.id;
        p.autoPad = Boolean(document.getElementById('ob-auto-pad')?.checked ?? true);
        p.autoScale = Boolean(document.getElementById('ob-auto-scale')?.checked ?? true);
        p.extraPad = getFieldRawValue('ob-extra-pad', 0);
        p.pad = getFieldRawValue('ob-pad', 48);
        p.seamOverlap = Number(document.getElementById('ob-seam')?.value) || 0;
        p.baseWidth = Number(document.getElementById('ob-base-w')?.value) || 1920;
        p.baseHeight = Number(document.getElementById('ob-base-h')?.value) || 1080;
        p.perCornerRadius = Boolean(document.getElementById('ob-per-corner')?.checked);
        p.radius = getFieldRawValue('ob-radius', 20);
        p.radiusTL = getFieldRawValue('ob-r-tl', p.radius);
        p.radiusTR = getFieldRawValue('ob-r-tr', p.radius);
        p.radiusBL = getFieldRawValue('ob-r-bl', p.radius);
        p.radiusBR = getFieldRawValue('ob-r-br', p.radius);

        p.inner.enabled = Boolean(document.getElementById('ob-inner-enabled')?.checked);
        p.inner.style = document.getElementById('ob-inner-style')?.value || 'solid';
        p.inner.gradient = Boolean(document.getElementById('ob-inner-grad')?.checked);
        p.inner.thickness = getFieldRawValue('ob-inner-thickness', 12);
        p.inner.gap = getFieldRawValue('ob-inner-gap', 0);
        p.inner.angle = getFieldRawValue('ob-inner-angle', 180);
        p.inner.paletteMode = document.getElementById('ob-inner-pal-mode')?.value || 'two-color';
        p.inner.palette = document.getElementById('ob-inner-pal-preset')?.value || p.inner.palette || 'neon';
        p.inner.gradientMode = document.getElementById('ob-inner-grad-mode')?.value || 'smooth';
        p.inner.gradientMapping = document.getElementById('ob-inner-grad-map')?.value || 'linear';
        p.inner.gradientSpread = Number(document.getElementById('ob-inner-spread')?.value) || 1;
        p.inner.color1 = getFieldRawValue('ob-inner-c1', '#FFFFFFFF');
        p.inner.color2 = getFieldRawValue('ob-inner-c2', '#999999FF');

        p.outer.enabled = Boolean(document.getElementById('ob-outer-enabled')?.checked);
        p.outer.style = document.getElementById('ob-outer-style')?.value || 'solid';
        p.outer.gradient = Boolean(document.getElementById('ob-outer-grad')?.checked);
        p.outer.thickness = getFieldRawValue('ob-outer-thickness', 2);
        p.outer.gap = getFieldRawValue('ob-outer-gap', 0);
        p.outer.angle = getFieldRawValue('ob-outer-angle', 180);
        p.outer.paletteMode = document.getElementById('ob-outer-pal-mode')?.value || 'two-color';
        p.outer.palette = document.getElementById('ob-outer-pal-preset')?.value || p.outer.palette || 'neon';
        p.outer.gradientMode = document.getElementById('ob-outer-grad-mode')?.value || 'smooth';
        p.outer.gradientMapping = document.getElementById('ob-outer-grad-map')?.value || 'linear';
        p.outer.gradientSpread = Number(document.getElementById('ob-outer-spread')?.value) || 1;
        p.outer.color1 = getFieldRawValue('ob-outer-c1', '#99A443FF');
        p.outer.color2 = getFieldRawValue('ob-outer-c2', '#026E54FF');

        p.glow.enabled = Boolean(document.getElementById('ob-glow-enabled')?.checked);
        p.glow.color = getFieldRawValue('ob-glow-color', '#38BDF8FF');
        p.glow.blur = getFieldRawValue('ob-glow-blur', 16);
        p.glow.paletteMode = document.getElementById('ob-glow-pal-mode')?.value || 'solid';
        p.glow.palette = document.getElementById('ob-glow-pal-preset')?.value || p.glow.palette || 'neon';
        p.glow.gradientMode = document.getElementById('ob-glow-grad-mode')?.value || 'smooth';
        p.glow.gradientSpread = Number(document.getElementById('ob-glow-spread')?.value) || 1;
        p.icons = p.icons || { items: [] };
        p.icons.enabled = Boolean(document.getElementById('ob-icons-enabled')?.checked);
        p.icons.size = Number(document.getElementById('ob-icons-size')?.value) || 28;
        p.icons.spacing = Number(document.getElementById('ob-icons-spacing')?.value) || 0;
        p.icons.offset = Number(document.getElementById('ob-icons-offset')?.value) || 0;
        p.icons.rotation = Number(document.getElementById('ob-icons-rot')?.value) || 0;
        p.icons.speed = Number(document.getElementById('ob-icons-speed')?.value) || 0;
        p.icons.opacity = Number(document.getElementById('ob-icons-opacity')?.value ?? 1);
        p.icons.colorMode = document.getElementById('ob-icons-color-mode')?.value || 'per-icon';
        p.icons.palette = document.getElementById('ob-icons-pal-preset')?.value || p.icons.palette || 'neon';
        p.icons.gradientMode = document.getElementById('ob-icons-grad-mode')?.value || 'smooth';
        p.icons.gradientSpread = Number(document.getElementById('ob-icons-spread')?.value) || 1;
        p.icons.blendMode = document.getElementById('ob-icons-blend')?.value || 'normal';
        p.icons.layout = document.getElementById('ob-icons-layout')?.value || 'perimeter';
        p.icons.cornerScale = Number(document.getElementById('ob-icons-corner-scale')?.value) || 1;
        p.icons.cornerOrient = document.getElementById('ob-icons-corner-orient')?.value || 'upright';
        p.icons.cornerRotation = Number(document.getElementById('ob-icons-corner-rot')?.value) || 0;
        p.icons.cornerMotion = document.getElementById('ob-icons-corner-motion')?.value || 'synced';
        p.icons.cornerTuck = document.getElementById('ob-icons-corner-tuck')?.checked !== false;
        p.icons.desaturate = Boolean(document.getElementById('ob-icons-desaturate')?.checked);
        p.icons.motion = document.getElementById('ob-icons-motion')?.value || 'none';
        p.icons.motionSpeed = Number(document.getElementById('ob-icons-motion-speed')?.value) || 2.5;
        p.icons.motionAmount = Number(document.getElementById('ob-icons-motion-amount')?.value) || 40;
        p.icons.followEdge = Boolean(document.getElementById('ob-icons-follow-edge')?.checked);
        p.icons.applyBorderAnim = document.getElementById('ob-icons-apply-anim')?.checked !== false;
        p.glow.neon = Boolean(document.getElementById('ob-glow-neon')?.checked);
        p.glow.inner = Boolean(document.getElementById('ob-glow-inner')?.checked);

        if (!p.shadow || typeof p.shadow !== 'object') p.shadow = {};
        p.shadow.enabled = Boolean(document.getElementById('ob-shadow-enabled')?.checked);
        p.shadow.mode = document.getElementById('ob-shadow-mode')?.value || 'soft';
        p.shadow.color = getFieldRawValue('ob-shadow-color', '#000000B3');
        p.shadow.offsetX = getFieldRawValue('ob-shadow-x', 10);
        p.shadow.offsetY = getFieldRawValue('ob-shadow-y', 14);
        p.shadow.blur = getFieldRawValue('ob-shadow-blur', 24);
        p.shadow.spread = getFieldRawValue('ob-shadow-spread', 0);
        p.shadow.multiply = Boolean(document.getElementById('ob-shadow-multiply')?.checked ?? true);

        p.animation.type = document.getElementById('ob-anim-type')?.value || 'none';
        p.animation.speed = getFieldRawValue('ob-anim-speed', 4);
        p.animation.size = getFieldRawValue('ob-anim-size', 35);
        p.animation.color2 = getFieldRawValue('ob-anim-c2', '#FFFFFFFF');

        if (!p.background || typeof p.background !== 'object') p.background = {};
        p.background.mode = document.getElementById('ob-bg-mode')?.value || 'none';
        p.background.standby = Boolean(document.getElementById('ob-bg-standby')?.checked);
        p.background.color1 = getFieldRawValue('ob-bg-c1', '#16202FFF');
        p.background.color2 = getFieldRawValue('ob-bg-c2', '#0B101BFF');
        p.background.angle = Number(document.getElementById('ob-bg-angle')?.value ?? 135);
        p.background.iconColor = getFieldRawValue('ob-bg-icon-color', '#64748BFF');
        p.background.staticNoise = Number(document.getElementById('ob-bg-static-noise')?.value ?? 75);
        p.background.staticScale = Number(document.getElementById('ob-bg-static-scale')?.value ?? 3);
        p.background.staticSpeed = Number(document.getElementById('ob-bg-static-speed')?.value ?? 16);
        p.background.staticGlitch = Number(document.getElementById('ob-bg-static-glitch')?.value ?? 35);
        p.background.staticColor = Boolean(document.getElementById('ob-bg-static-color')?.checked);

        updatePadFieldVisibility(p.placement, p.autoPad);
        updateBgFieldVisibility(p.background.mode);
        updateBorderDesignerVisibility(p);
        updateDirtyIndicators();
        schedulePreviewDraw();
    }

    function initVariableBinderOnce() {
        if (varBinderMounted || !window.WizardVariableBinder) return;
        varBinderMounted = true;
        const bindings = [
            { id: 'ob-extra-pad', kind: 'number', label: 'Extra Bleed Margin', defaultFallback: '0' },
            { id: 'ob-pad', kind: 'number', label: 'Outer Bleed Padding', defaultFallback: '48' },
            { id: 'ob-radius', kind: 'number', label: 'Corner Radius', defaultFallback: '20' },
            { id: 'ob-r-tl', kind: 'number', label: 'Top-Left Radius', defaultFallback: '13' },
            { id: 'ob-r-tr', kind: 'number', label: 'Top-Right Radius', defaultFallback: '13' },
            { id: 'ob-r-bl', kind: 'number', label: 'Bottom-Left Radius', defaultFallback: '68' },
            { id: 'ob-r-br', kind: 'number', label: 'Bottom-Right Radius', defaultFallback: '87' },
            { id: 'ob-inner-thickness', kind: 'number', label: 'Primary Border Width', defaultFallback: '12' },
            { id: 'ob-inner-angle', kind: 'number', label: 'Primary Gradient Angle', defaultFallback: '180' },
            { id: 'ob-inner-gap', kind: 'number', label: 'Inner Gap', defaultFallback: '0' },
            { id: 'ob-inner-c1', kind: 'color', label: 'Primary Color 1', pairColorId: 'ob-inner-c1-pick', defaultFallback: '#FFFFFFFF' },
            { id: 'ob-inner-c2', kind: 'color', label: 'Primary Color 2', pairColorId: 'ob-inner-c2-pick', defaultFallback: '#999999FF' },
            { id: 'ob-outer-thickness', kind: 'number', label: 'Outer Ring Width', defaultFallback: '2' },
            { id: 'ob-outer-angle', kind: 'number', label: 'Outer Gradient Angle', defaultFallback: '180' },
            { id: 'ob-outer-gap', kind: 'number', label: 'Outer Ring Gap', defaultFallback: '0' },
            { id: 'ob-outer-c1', kind: 'color', label: 'Outer Ring Color 1', pairColorId: 'ob-outer-c1-pick', defaultFallback: '#99A443FF' },
            { id: 'ob-outer-c2', kind: 'color', label: 'Outer Ring Color 2', pairColorId: 'ob-outer-c2-pick', defaultFallback: '#026E54FF' },
            { id: 'ob-glow-color', kind: 'color', label: 'Glow Color', pairColorId: 'ob-glow-color-pick', defaultFallback: '#38BDF8FF' },
            { id: 'ob-glow-blur', kind: 'number', label: 'Glow Blur', defaultFallback: '16' },
            { id: 'ob-shadow-color', kind: 'color', label: 'Drop Shadow Color', pairColorId: 'ob-shadow-color-pick', defaultFallback: '#000000B3' },
            { id: 'ob-shadow-x', kind: 'number', label: 'Shadow Offset X', defaultFallback: '10' },
            { id: 'ob-shadow-y', kind: 'number', label: 'Shadow Offset Y', defaultFallback: '14' },
            { id: 'ob-shadow-blur', kind: 'number', label: 'Shadow Blur', defaultFallback: '24' },
            { id: 'ob-shadow-spread', kind: 'number', label: 'Shadow Spread', defaultFallback: '0' },
            { id: 'ob-anim-speed', kind: 'number', label: 'Animation Speed', defaultFallback: '4' },
            { id: 'ob-anim-c2', kind: 'color', label: 'Beam Color', pairColorId: 'ob-anim-c2-pick', defaultFallback: '#FFFFFFFF' },
            { id: 'ob-anim-size', kind: 'number', label: 'Beam Arc', defaultFallback: '35' },
            { id: 'ob-bg-c1', kind: 'color', label: 'Background Color 1', pairColorId: 'ob-bg-c1-pick', defaultFallback: '#16202FFF' },
            { id: 'ob-bg-c2', kind: 'color', label: 'Background Color 2', pairColorId: 'ob-bg-c2-pick', defaultFallback: '#0B101BFF' },
            { id: 'ob-bg-icon-color', kind: 'color', label: 'Placeholder Person Color', pairColorId: 'ob-bg-icon-color-pick', defaultFallback: '#64748BFF' }
        ];
        window.WizardVariableBinder.mount({
            storageKey: 'streampulse:obs-borders:vars',
            bindings,
            onChange: () => {
                syncWorkingProfileFromDom();
            }
        });
    }

    function populateFormFromProfile() {
        if (!workingProfile) return;
        isPopulating = true;
        const p = workingProfile;
        const placement = normalizePlacement(p.placement);
        p.placement = placement;

        setControlValue('ob-name', p.name, 'Border Profile');
        setControlValue('ob-id', p.id, 'profile');
        setSegPressed('ob-placement-seg', 'data-placement', placement);
        const hintEl = document.getElementById('ob-placement-hint');
        if (hintEl) hintEl.textContent = PLACEMENT_HINTS[placement] || '';

        const autoPadOn = p.autoPad !== false;
        const autoScaleOn = p.autoScale !== false;
        setControlValue('ob-auto-pad', autoPadOn, true);
        setControlValue('ob-auto-scale', autoScaleOn, true);
        setControlValue('ob-extra-pad', p.extraPad ?? 0, 0);
        setControlValue('ob-pad', p.pad, 48);
        setControlValue('ob-seam', p.seamOverlap, 1);
        updatePadFieldVisibility(placement, autoPadOn);
        setControlValue('ob-base-w', p.baseWidth, 1920);
        setControlValue('ob-base-h', p.baseHeight, 1080);
        setControlValue('ob-per-corner', p.perCornerRadius, false);
        setControlValue('ob-radius', p.radius, 20);
        setControlValue('ob-r-tl', p.radiusTL, p.radius ?? 20);
        setControlValue('ob-r-tr', p.radiusTR, p.radius ?? 20);
        setControlValue('ob-r-br', p.radiusBR, p.radius ?? 20);
        setControlValue('ob-r-bl', p.radiusBL, p.radius ?? 20);

        document.getElementById('ob-radius-uniform-wrap').hidden = Boolean(p.perCornerRadius);
        document.getElementById('ob-radius-percorner-wrap').hidden = !p.perCornerRadius;

        setControlValue('ob-inner-enabled', p.inner?.enabled, true);
        setControlValue('ob-inner-style', normalizeStyleAlias(p.inner?.style), 'solid');
        setControlValue('ob-inner-grad', Boolean(p.inner?.gradient), false);
        setControlValue('ob-inner-thickness', p.inner?.thickness, 12);
        setControlValue('ob-inner-gap', p.inner?.gap, 0);
        setControlValue('ob-inner-angle', p.inner?.angle, 180);
        setControlValue('ob-inner-c1', p.inner?.color1, '#FFFFFFFF', { isColor: true });
        setControlValue('ob-inner-c2', p.inner?.color2, '#999999FF', { isColor: true });
        syncColorPicker('ob-inner-c1', 'ob-inner-c1-pick');
        syncColorPicker('ob-inner-c2', 'ob-inner-c2-pick');

        setControlValue('ob-outer-enabled', p.outer?.enabled, false);
        setControlValue('ob-outer-style', normalizeStyleAlias(p.outer?.style), 'solid');
        setControlValue('ob-outer-grad', Boolean(p.outer?.gradient), false);
        setControlValue('ob-outer-thickness', p.outer?.thickness, 2);
        setControlValue('ob-outer-gap', p.outer?.gap, 0);
        setControlValue('ob-outer-angle', p.outer?.angle, 180);
        setControlValue('ob-outer-c1', p.outer?.color1, '#99A443FF', { isColor: true });
        setControlValue('ob-outer-c2', p.outer?.color2, '#026E54FF', { isColor: true });
        syncColorPicker('ob-outer-c1', 'ob-outer-c1-pick');
        syncColorPicker('ob-outer-c2', 'ob-outer-c2-pick');

        setControlValue('ob-glow-enabled', p.glow?.enabled, false);
        setControlValue('ob-glow-color', p.glow?.color, '#38BDF8FF', { isColor: true });
        syncColorPicker('ob-glow-color', 'ob-glow-color-pick');
        setControlValue('ob-glow-blur', p.glow?.blur ?? 16, 16);
        populatePaletteSelects(true);
        const setSel = (id, v) => { const el = document.getElementById(id); if (el) el.value = String(v ?? ''); };
        const setPalSel = (id, v, fallback = 'neon') => {
            const el = document.getElementById(id);
            if (!el) return;
            const target = String(v || fallback);
            el.value = [...el.options].some(o => o.value === target) ? target : 'custom';
        };
        setSel('ob-inner-pal-mode', p.inner?.paletteMode || 'two-color');
        setPalSel('ob-inner-pal-preset', p.inner?.palette || 'neon');
        setSel('ob-inner-grad-mode', p.inner?.gradientMode || 'smooth');
        setSel('ob-inner-grad-map', p.inner?.gradientMapping || 'linear');
        setSel('ob-inner-spread', p.inner?.gradientSpread ?? 1);
        setSel('ob-inner-spread-num', p.inner?.gradientSpread ?? 1);
        if (document.getElementById('ob-inner-spread-val')) document.getElementById('ob-inner-spread-val').textContent = Number(p.inner?.gradientSpread ?? 1).toFixed(2).replace(/\.00$/, '.0');

        setSel('ob-outer-pal-mode', p.outer?.paletteMode || 'two-color');
        setPalSel('ob-outer-pal-preset', p.outer?.palette || 'neon');
        setSel('ob-outer-grad-mode', p.outer?.gradientMode || 'smooth');
        setSel('ob-outer-grad-map', p.outer?.gradientMapping || 'linear');
        setSel('ob-outer-spread', p.outer?.gradientSpread ?? 1);
        setSel('ob-outer-spread-num', p.outer?.gradientSpread ?? 1);
        if (document.getElementById('ob-outer-spread-val')) document.getElementById('ob-outer-spread-val').textContent = Number(p.outer?.gradientSpread ?? 1).toFixed(2).replace(/\.00$/, '.0');

        setSel('ob-glow-pal-mode', p.glow?.paletteMode || 'solid');
        setPalSel('ob-glow-pal-preset', p.glow?.palette || 'neon');
        setSel('ob-glow-grad-mode', p.glow?.gradientMode || 'smooth');
        setSel('ob-glow-spread', p.glow?.gradientSpread ?? 1);
        setSel('ob-glow-spread-num', p.glow?.gradientSpread ?? 1);
        if (document.getElementById('ob-glow-spread-val')) document.getElementById('ob-glow-spread-val').textContent = Number(p.glow?.gradientSpread ?? 1).toFixed(2).replace(/\.00$/, '.0');

        renderPaletteStops('inner', 8);
        renderPaletteStops('outer', 8);
        renderPaletteStops('glow', 8);

        const ic = p.icons || {};
        if (document.getElementById('ob-icons-enabled')) document.getElementById('ob-icons-enabled').checked = Boolean(ic.enabled);
        setSel('ob-icons-size', ic.size ?? 28);
        if (document.getElementById('ob-icons-size-val')) document.getElementById('ob-icons-size-val').textContent = String(ic.size ?? 28);
        setSel('ob-icons-spacing', ic.spacing ?? 16);
        if (document.getElementById('ob-icons-spacing-val')) document.getElementById('ob-icons-spacing-val').textContent = String(ic.spacing ?? 16);
        setSel('ob-icons-offset', ic.offset ?? 0);
        if (document.getElementById('ob-icons-offset-val')) document.getElementById('ob-icons-offset-val').textContent = String(ic.offset ?? 0);
        setSel('ob-icons-rot', ic.rotation ?? 0);
        if (document.getElementById('ob-icons-rot-val')) document.getElementById('ob-icons-rot-val').textContent = String(ic.rotation ?? 0);
        setSel('ob-icons-speed', ic.speed ?? 0);
        if (document.getElementById('ob-icons-speed-val')) document.getElementById('ob-icons-speed-val').textContent = String(ic.speed ?? 0);
        setSel('ob-icons-opacity', ic.opacity ?? 1);
        if (document.getElementById('ob-icons-opacity-val')) document.getElementById('ob-icons-opacity-val').textContent = String(Math.round((ic.opacity ?? 1) * 100));
        setSel('ob-icons-color-mode', ic.colorMode || 'per-icon');
        setPalSel('ob-icons-pal-preset', ic.palette || 'neon');
        setSel('ob-icons-grad-mode', ic.gradientMode || 'smooth');
        setSel('ob-icons-spread', ic.gradientSpread ?? 1);
        setSel('ob-icons-spread-num', ic.gradientSpread ?? 1);
        if (document.getElementById('ob-icons-spread-val')) document.getElementById('ob-icons-spread-val').textContent = Number(ic.gradientSpread ?? 1).toFixed(2).replace(/\.00$/, '.0');
        setSel('ob-icons-blend', ic.blendMode || 'normal');
        setSel('ob-icons-layout', ic.layout || 'perimeter');
        setSel('ob-icons-corner-scale', ic.cornerScale ?? 1);
        if (document.getElementById('ob-icons-corner-scale-val')) document.getElementById('ob-icons-corner-scale-val').textContent = Number(ic.cornerScale ?? 1).toFixed(2).replace(/\.00$/, '.0');
        setSel('ob-icons-corner-orient', ic.cornerOrient || 'upright');
        setSel('ob-icons-corner-rot', ic.cornerRotation ?? 0);
        if (document.getElementById('ob-icons-corner-rot-val')) document.getElementById('ob-icons-corner-rot-val').textContent = String(ic.cornerRotation ?? 0);
        setSel('ob-icons-corner-motion', ic.cornerMotion || 'synced');
        if (document.getElementById('ob-icons-corner-tuck')) document.getElementById('ob-icons-corner-tuck').checked = ic.cornerTuck !== false;
        if (document.getElementById('ob-icons-desaturate')) document.getElementById('ob-icons-desaturate').checked = Boolean(ic.desaturate);
        setSel('ob-icons-motion', ic.motion || 'none');
        setSel('ob-icons-motion-speed', ic.motionSpeed ?? 2.5);
        if (document.getElementById('ob-icons-motion-speed-val')) document.getElementById('ob-icons-motion-speed-val').textContent = String(ic.motionSpeed ?? 2.5);
        setSel('ob-icons-motion-amount', ic.motionAmount ?? 40);
        if (document.getElementById('ob-icons-motion-amount-val')) document.getElementById('ob-icons-motion-amount-val').textContent = String(ic.motionAmount ?? 40);
        if (document.getElementById('ob-icons-follow-edge')) document.getElementById('ob-icons-follow-edge').checked = ic.followEdge !== false;
        if (document.getElementById('ob-icons-apply-anim')) document.getElementById('ob-icons-apply-anim').checked = ic.applyBorderAnim !== false;
        renderPaletteStops('icons', 8);
        renderIconSequenceList();
        if (ic.enabled) rebuildBorderIconAtlas(false);
        setControlValue('ob-glow-neon', Boolean(p.glow?.neon), false);
        setControlValue('ob-glow-inner', Boolean(p.glow?.inner), false);

        const sh = p.shadow || {};
        setControlValue('ob-shadow-enabled', Boolean(sh.enabled), false);
        setControlValue('ob-shadow-mode', SHADOW_MODE_MAP[sh.mode] !== undefined ? sh.mode : 'soft', 'soft');
        setControlValue('ob-shadow-color', sh.color, '#000000B3', { isColor: true });
        syncColorPicker('ob-shadow-color', 'ob-shadow-color-pick');
        setControlValue('ob-shadow-x', sh.offsetX ?? 10, 10);
        setControlValue('ob-shadow-y', sh.offsetY ?? 14, 14);
        setControlValue('ob-shadow-blur', sh.blur ?? 24, 24);
        setControlValue('ob-shadow-spread', sh.spread ?? 0, 0);
        setControlValue('ob-shadow-multiply', sh.multiply !== undefined ? Boolean(sh.multiply) : true, true);

        setControlValue('ob-anim-type', normalizeAnimAlias(p.animation?.type || 'none'), 'none');
        setControlValue('ob-anim-speed', p.animation?.speed ?? 4, 4);
        setControlValue('ob-anim-c2', p.animation?.color2, '#FFFFFFFF', { isColor: true });
        syncColorPicker('ob-anim-c2', 'ob-anim-c2-pick');
        setControlValue('ob-anim-size', p.animation?.size ?? 35, 35);
        setSegPressed('ob-anim-dir-seg', 'data-dir', p.animation?.direction || 'cw');

        const bg = p.background || {};
        const bgMode = bg.mode || 'none';
        setControlValue('ob-bg-mode', bgMode, 'none');
        setControlValue('ob-bg-standby', Boolean(bg.standby), false);
        setControlValue('ob-bg-c1', bg.color1 || '#16202FFF', '#16202FFF', { isColor: true });
        setControlValue('ob-bg-c2', bg.color2 || '#0B101BFF', '#0B101BFF', { isColor: true });
        syncColorPicker('ob-bg-c1', 'ob-bg-c1-pick');
        syncColorPicker('ob-bg-c2', 'ob-bg-c2-pick');
        setControlValue('ob-bg-angle', bg.angle ?? 135, 135);
        setControlValue('ob-bg-icon-color', bg.iconColor || '#64748BFF', '#64748BFF', { isColor: true });
        syncColorPicker('ob-bg-icon-color', 'ob-bg-icon-color-pick');
        setControlValue('ob-bg-static-noise', bg.staticNoise ?? 75, 75);
        setControlValue('ob-bg-static-scale', bg.staticScale ?? 3, 3);
        setControlValue('ob-bg-static-speed', bg.staticSpeed ?? 16, 16);
        setControlValue('ob-bg-static-glitch', bg.staticGlitch ?? 35, 35);
        setControlValue('ob-bg-static-color', Boolean(bg.staticColor), false);
        updateBgFieldVisibility(bgMode);
        updateBorderDesignerVisibility(p);

        if (window.WizardVariableBinder) {
            window.WizardVariableBinder.refreshAllBoundControlsUI();
        }
        isPopulating = false;
        updateDirtyIndicators();
        schedulePreviewDraw();
    }

    function renderProfileSelector() {
        const sel = document.getElementById('ob-profile-select');
        if (!sel || !studioState) return;
        sel.innerHTML = '';
        for (const prof of studioState.profiles) {
            const opt = document.createElement('option');
            opt.value = prof.id;
            opt.textContent = prof.id === studioState.activeProfileId
                ? `${prof.name} (Default)`
                : prof.name;
            sel.appendChild(opt);
        }
        sel.value = selectedProfileId;
        const activeProf = studioState.profiles.find(p => p.id === studioState.activeProfileId);
        const pill = document.getElementById('ob-active-pill');
        if (pill) pill.textContent = `Default: ${activeProf ? activeProf.name : '—'}`;
    }

    function buildProfileOptions(sel, { includeInherit = false, includeOff = true } = {}) {
        sel.innerHTML = '';
        if (includeInherit) {
            const o = document.createElement('option');
            o.value = 'inherit';
            o.textContent = 'Inherit Source Default';
            sel.appendChild(o);
        }
        if (includeOff) {
            const o = document.createElement('option');
            o.value = 'none';
            o.textContent = 'Off (No Border)';
            sel.appendChild(o);
        }
        for (const p of (studioState?.profiles || [])) {
            const o = document.createElement('option');
            o.value = p.id;
            o.textContent = p.name;
            sel.appendChild(o);
        }
    }

    async function saveAssignment(sourceName, sceneName, profileId) {
        try {
            const res = await fetch('/api/obs-borders/assign', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sourceName, sceneName, profileId })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to save assignment');
            setStudioState(data.state);
            if (obsConnected && profileId && profileId !== 'none' && profileId !== 'inherit') {
                obsFilterStatuses[sourceName] = {
                    ...(obsFilterStatuses[sourceName] || {}),
                    hasStreamPulseBorder: true,
                    filterEnabled: true
                };
            }
            showToast(sceneName
                ? `Updated "${sourceName}" on scene "${sceneName}"`
                : `Assigned "${sourceName}"`);
            renderSourceList();
        } catch (err) {
            showToast(err.message || 'Assignment failed');
        }
    }

    const ICON_CAM = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>';
    const ICON_BROWSER = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>';
    const ICON_SCENE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>';
    const ICON_MEDIA = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 8l7 4-7 4V8z"/></svg>';

    function classifyTargetKind(name) {
        const scenes = studioState?.knownScenes || [];
        const kind = String(studioState?.sourceKinds?.[name] || '');
        if (scenes.includes(name) || kind === 'scene') return 'scenes';
        if (/avcapture|video|camera|dshow|v4l2|screen|window|display|game_capture|syphon/i.test(kind)) return 'video';
        if (/browser/i.test(kind)) return 'browser';
        return 'media';
    }

    function iconForKind(kind) {
        if (kind === 'scenes') return ICON_SCENE;
        if (kind === 'video') return ICON_CAM;
        if (kind === 'browser') return ICON_BROWSER;
        return ICON_MEDIA;
    }

    function swatchColorForProfile(profileId) {
        if (!profileId || profileId === 'none') return 'transparent';
        const prof = (studioState?.resolvedProfiles || studioState?.profiles || []).find(p => p.id === profileId);
        if (!prof) return '#58a6ff';
        const layer = prof.inner?.enabled ? prof.inner : prof.outer;
        return resolveColor(layer?.color1, '#58a6ff');
    }

    function buildSourceRow(name, cfg, scenesForSource, fStatus) {
        const kind = classifyTargetKind(name);
        const overrideKeys = Object.keys(cfg.sceneOverrides || {});
        const hasAnyBorder = Boolean(fStatus?.hasStreamPulseBorder || (cfg.defaultProfileId && cfg.defaultProfileId !== 'none') || overrideKeys.length > 0);
        const drawerKey = `src:${name}`;
        const isOpen = expandedDrawers.has(drawerKey);

        const row = document.createElement('div');
        row.className = 'ob-row';

        const main = document.createElement('div');
        main.className = 'ob-row-main';

        const info = document.createElement('div');
        info.className = 'ob-row-info';

        const ico = document.createElement('span');
        ico.className = `ob-src-icon${hasAnyBorder ? ' is-active' : ''}`;
        ico.innerHTML = iconForKind(kind);
        info.appendChild(ico);

        const title = document.createElement('strong');
        title.style.fontSize = '0.88rem';
        title.textContent = name;
        info.appendChild(title);

        if (kind === 'scenes') {
            const scPill = document.createElement('span');
            scPill.className = 'ob-pill';
            scPill.textContent = name === currentProgramScene ? 'Live Scene' : 'Scene';
            if (name === currentProgramScene) scPill.classList.add('live-scene');
            info.appendChild(scPill);
        }

        if (fStatus) {
            const badge = document.createElement('span');
            badge.className = 'ob-pill';
            if (fStatus.hasStreamPulseBorder && fStatus.filterEnabled) {
                const pinnedProf = fStatus.filterProfileId && fStatus.filterProfileId !== 'auto' && fStatus.filterProfileId !== 'none'
                    ? studioState.profiles.find(p => p.id === fStatus.filterProfileId)
                    : null;
                badge.textContent = pinnedProf && fStatus.filterProfileId !== cfg.defaultProfileId
                    ? `OBS Active (${pinnedProf.name})`
                    : 'OBS Active';
                badge.style.color = '#3fb950';
                badge.style.borderColor = 'rgba(63,185,80,0.4)';
            } else if (fStatus.hasStreamPulseBorder) {
                badge.textContent = 'OBS Disabled';
            } else if (fStatus.hasLegacyShader) {
                badge.textContent = 'Legacy Shader';
                badge.style.color = '#d29922';
            }
            if (badge.textContent) info.appendChild(badge);
        }

        const baseScenes = scenesForSource.length ? scenesForSource : (studioState.knownScenes || []);
        const sceneCandidates = [...new Set([...baseScenes, ...overrideKeys])];
        let drawerBtn = null;
        if (sceneCandidates.length > 0) {
            drawerBtn = document.createElement('button');
            drawerBtn.type = 'button';
            drawerBtn.className = `ob-scenes-toggle${overrideKeys.length ? ' has-overrides' : ''}`;
            drawerBtn.textContent = overrideKeys.length
                ? `${overrideKeys.length} scene override${overrideKeys.length === 1 ? '' : 's'} ${isOpen ? '▴' : '▾'}`
                : `${sceneCandidates.length} scene${sceneCandidates.length === 1 ? '' : 's'} ${isOpen ? '▴' : '▾'}`;
            drawerBtn.addEventListener('click', () => {
                if (expandedDrawers.has(drawerKey)) expandedDrawers.delete(drawerKey);
                else expandedDrawers.add(drawerKey);
                renderSourceList();
            });
            info.appendChild(drawerBtn);
        }

        const controls = document.createElement('div');
        controls.className = 'ob-source-controls';

        const swatch = document.createElement('span');
        swatch.className = 'ob-swatch';
        const swCol = swatchColorForProfile(cfg.defaultProfileId);
        swatch.style.borderColor = swCol === 'transparent' ? 'var(--border)' : swCol;
        controls.appendChild(swatch);

        const sel = document.createElement('select');
        buildProfileOptions(sel, { includeInherit: false, includeOff: true });
        sel.value = cfg.defaultProfileId || 'none';
        sel.addEventListener('change', () => saveAssignment(name, '', sel.value));
        controls.appendChild(sel);

        if (cfg.defaultProfileId && cfg.defaultProfileId !== 'none') {
            const editBtn = document.createElement('button');
            editBtn.type = 'button';
            editBtn.className = 'btn btn-sm';
            editBtn.textContent = 'Edit';
            editBtn.title = 'Open assigned Border Profile in Designer';
            editBtn.addEventListener('click', async () => {
                if (!await confirmDiscardChanges()) return;
                const prof = studioState.profiles.find(p => p.id === cfg.defaultProfileId);
                if (prof) {
                    selectedProfileId = prof.id;
                    workingProfile = cloneProfile(prof);
                    renderProfileSelector();
                    populateFormFromProfile();
                    switchTab('designer');
                }
            });
            controls.appendChild(editBtn);
        }

        const applyBtn = document.createElement('button');
        applyBtn.type = 'button';
        applyBtn.className = `btn btn-sm${fStatus?.hasStreamPulseBorder ? '' : ' primary'}`;
        applyBtn.textContent = fStatus?.hasStreamPulseBorder ? 'Sync Filter' : 'Apply Filter';
        applyBtn.disabled = !obsConnected;
        applyBtn.addEventListener('click', () => applyFiltersInObs([name], 'apply'));
        controls.appendChild(applyBtn);

        if (fStatus?.hasStreamPulseBorder) {
            const remBtn = document.createElement('button');
            remBtn.type = 'button';
            remBtn.className = 'btn btn-sm';
            remBtn.textContent = 'Remove';
            remBtn.disabled = !obsConnected;
            remBtn.addEventListener('click', () => applyFiltersInObs([name], 'remove'));
            controls.appendChild(remBtn);
        }

        main.appendChild(info);
        main.appendChild(controls);
        row.appendChild(main);

        if (isOpen && sceneCandidates.length > 0) {
            const drawer = document.createElement('div');
            drawer.className = 'ob-drawer';
            const dHead = document.createElement('div');
            dHead.className = 'ob-drawer-head';
            dHead.style.display = 'flex';
            dHead.style.alignItems = 'center';
            dHead.style.justifyContent = 'space-between';
            const dTitle = document.createElement('span');
            dTitle.textContent = `Per-Scene Border Overrides for "${name}"`;
            dHead.appendChild(dTitle);
            if (overrideKeys.length > 0) {
                const clrBtn = document.createElement('button');
                clrBtn.type = 'button';
                clrBtn.className = 'ob-scenes-toggle';
                clrBtn.textContent = 'Clear Overrides';
                clrBtn.addEventListener('click', () => saveAssignment(name, '__all__', 'inherit'));
                dHead.appendChild(clrBtn);
            }
            drawer.appendChild(dHead);

            const scGrid = document.createElement('div');
            scGrid.className = 'ob-source-scenes';
            for (const scName of sceneCandidates) {
                const item = document.createElement('div');
                item.className = 'ob-scene-override-item';

                const scLabel = document.createElement('span');
                scLabel.className = 'ob-scene-override-name';
                const txt = document.createElement('span');
                txt.textContent = scName;
                scLabel.appendChild(txt);
                if (scName === currentProgramScene) {
                    const livePill = document.createElement('span');
                    livePill.className = 'ob-pill live-scene';
                    livePill.textContent = 'Live';
                    scLabel.appendChild(livePill);
                } else if (scenesForSource.length > 0 && !scenesForSource.includes(scName)) {
                    const stalePill = document.createElement('span');
                    stalePill.className = 'ob-pill';
                    stalePill.textContent = 'Not in Scene';
                    scLabel.appendChild(stalePill);
                }

                const scSel = document.createElement('select');
                buildProfileOptions(scSel, { includeInherit: true, includeOff: true });
                scSel.value = cfg.sceneOverrides?.[scName] || 'inherit';
                scSel.addEventListener('change', () => saveAssignment(name, scName, scSel.value));

                item.appendChild(scLabel);
                item.appendChild(scSel);
                scGrid.appendChild(item);
            }
            drawer.appendChild(scGrid);
            row.appendChild(drawer);
        }

        return row;
    }

    function renderGroupSection(titleText, countText, bodyNodes, { groupKey = '' } = {}) {
        const key = groupKey || `grp:${titleText}`;
        const sect = document.createElement('section');
        sect.className = 'sect';
        sect.style.marginBottom = '0';

        const head = document.createElement('div');
        head.className = 'sect-head';
        head.style.cursor = 'pointer';

        const isCollapsed = collapsedGroups.has(key);
        const titleSpan = document.createElement('span');
        titleSpan.className = 'sect-title';
        titleSpan.textContent = `${isCollapsed ? '▸' : '▾'} ${titleText}`;

        const rightSpan = document.createElement('span');
        rightSpan.className = 'ob-pill';
        rightSpan.textContent = countText;

        head.appendChild(titleSpan);
        head.appendChild(rightSpan);

        const body = document.createElement('div');
        body.hidden = isCollapsed;
        for (const n of bodyNodes) body.appendChild(n);

        head.addEventListener('click', () => {
            const nextCollapsed = !body.hidden;
            body.hidden = nextCollapsed;
            if (nextCollapsed) collapsedGroups.add(key);
            else collapsedGroups.delete(key);
            titleSpan.textContent = `${nextCollapsed ? '▸' : '▾'} ${titleText}`;
        });

        sect.appendChild(head);
        sect.appendChild(body);
        return sect;
    }

    function expandAllGroups() {
        collapsedGroups.clear();
        const assignments = studioState?.assignments || {};
        const names = [...new Set([...(studioState?.knownSources || []), ...(studioState?.knownScenes || []), ...Object.keys(assignments)])];
        for (const name of names) {
            expandedDrawers.add(`src:${name}`);
        }
        renderSourceList();
    }

    function collapseAllGroups() {
        expandedDrawers.clear();
        collapsedGroups.add('grp:active');
        collapsedGroups.add('grp:video');
        collapsedGroups.add('grp:other');
        collapsedGroups.add('grp:scenes');
        for (const sc of (studioState?.knownScenes || [])) {
            collapsedGroups.add(`scene:${sc}`);
        }
        renderSourceList();
    }

    function renderSceneCentricList(host, query) {
        const scenes = [...(studioState.knownScenes || [])]
            .filter(sc => !query || sc.toLowerCase().includes(query) || (obsByScene[sc] || []).some(it => String(it.sourceName || '').toLowerCase().includes(query)))
            .sort((a, b) => {
                if (a === currentProgramScene) return -1;
                if (b === currentProgramScene) return 1;
                return a.localeCompare(b);
            });

        if (!scenes.length) {
            host.innerHTML = '<div class="hint">No OBS scenes match this search filter.</div>';
            return;
        }

        host.innerHTML = '';
        const assignments = studioState.assignments || {};

        for (const scName of scenes) {
            const items = (obsByScene[scName] || []).filter(it => {
                const k = String(it?.inputKind || '');
                return !(/audio|wasapi|coreaudio|pulseaudio|alsa/i.test(k));
            });

            const rows = [];
            if (!items.length) {
                const empty = document.createElement('div');
                empty.className = 'ob-row hint';
                empty.textContent = 'No visual video sources in this scene.';
                rows.push(empty);
            } else {
                for (const item of items) {
                    const srcName = item.sourceName;
                    const cfg = assignments[srcName] || { defaultProfileId: 'none', sceneOverrides: {} };
                    const fStatus = obsFilterStatuses[srcName];
                    const row = document.createElement('div');
                    row.className = 'ob-row';

                    const main = document.createElement('div');
                    main.className = 'ob-row-main';

                    const info = document.createElement('div');
                    info.className = 'ob-row-info';

                    const ico = document.createElement('span');
                    ico.className = `ob-src-icon${fStatus?.hasStreamPulseBorder ? ' is-active' : ''}`;
                    ico.innerHTML = iconForKind(classifyTargetKind(srcName));
                    info.appendChild(ico);

                    const title = document.createElement('strong');
                    title.style.fontSize = '0.86rem';
                    title.textContent = srcName;
                    info.appendChild(title);

                    const defLabel = document.createElement('span');
                    defLabel.className = 'hint';
                    const defProf = studioState.profiles.find(p => p.id === cfg.defaultProfileId);
                    defLabel.textContent = `Default: ${defProf ? defProf.name : 'Off'}`;
                    info.appendChild(defLabel);

                    if (fStatus?.hasStreamPulseBorder) {
                        const b = document.createElement('span');
                        b.className = 'ob-pill';
                        b.textContent = 'OBS Active';
                        b.style.color = '#3fb950';
                        b.style.borderColor = 'rgba(63,185,80,0.4)';
                        info.appendChild(b);
                    }

                    const controls = document.createElement('div');
                    controls.className = 'ob-source-controls';

                    const effId = cfg.sceneOverrides?.[scName] && cfg.sceneOverrides[scName] !== 'inherit'
                        ? cfg.sceneOverrides[scName]
                        : cfg.defaultProfileId;
                    const swatch = document.createElement('span');
                    swatch.className = 'ob-swatch';
                    const swCol = swatchColorForProfile(effId);
                    swatch.style.borderColor = swCol === 'transparent' ? 'var(--border)' : swCol;
                    controls.appendChild(swatch);

                    const scSel = document.createElement('select');
                    buildProfileOptions(scSel, { includeInherit: true, includeOff: true });
                    scSel.value = cfg.sceneOverrides?.[scName] || 'inherit';
                    scSel.addEventListener('change', () => saveAssignment(srcName, scName, scSel.value));
                    controls.appendChild(scSel);

                    const applyBtn = document.createElement('button');
                    applyBtn.type = 'button';
                    applyBtn.className = `btn btn-sm${fStatus?.hasStreamPulseBorder ? '' : ' primary'}`;
                    applyBtn.textContent = fStatus?.hasStreamPulseBorder ? 'Sync Filter' : 'Apply Filter';
                    applyBtn.disabled = !obsConnected;
                    applyBtn.addEventListener('click', () => applyFiltersInObs([srcName], 'apply'));
                    controls.appendChild(applyBtn);

                    main.appendChild(info);
                    main.appendChild(controls);
                    row.appendChild(main);
                    rows.push(row);
                }
            }

            const titleBadge = scName === currentProgramScene ? `${scName} (LIVE IN OBS)` : scName;
            const sect = renderGroupSection(titleBadge, `${items.length} visual source${items.length === 1 ? '' : 's'}`, rows, { groupKey: `scene:${scName}` });
            if (scName === currentProgramScene) {
                sect.style.borderColor = 'rgba(63,185,80,0.45)';
            }
            host.appendChild(sect);
        }
    }

    function updateFilterChipCounts(allNames) {
        const assignments = studioState?.assignments || {};
        const scenes = studioState?.knownScenes || [];
        let activeCount = 0;
        let videoCount = 0;
        let otherCount = 0;
        let sceneCount = 0;

        for (const name of allNames) {
            const fStatus = obsFilterStatuses[name];
            const cfg = assignments[name] || {};
            const isActive = Boolean(fStatus?.hasStreamPulseBorder || (cfg.defaultProfileId && cfg.defaultProfileId !== 'none') || Object.keys(cfg.sceneOverrides || {}).length > 0);
            if (isActive) activeCount++;
            const k = classifyTargetKind(name);
            if (k === 'scenes' || scenes.includes(name)) sceneCount++;
            else if (k === 'video') videoCount++;
            else otherCount++;
        }

        const counts = {
            all: allNames.length,
            active: activeCount,
            video: videoCount,
            other: otherCount,
            scenes: sceneCount
        };
        document.querySelectorAll('#ob-source-filter-chips .ob-chip').forEach(chip => {
            const key = chip.dataset.filter;
            const baseLabel = {
                all: 'All',
                active: 'Active / Assigned',
                video: 'Cameras & Video',
                other: 'Browser & Media',
                scenes: 'Scenes'
            }[key] || key;
            chip.textContent = `${baseLabel} (${counts[key] ?? 0})`;
            chip.classList.toggle('active', key === sourceFilter);
        });
    }

    function renderSourceList() {
        const host = document.getElementById('ob-source-list');
        if (!host || !studioState) return;

        setSegPressed('ob-view-seg', 'data-view', sourceViewMode);

        const filter = (document.getElementById('ob-source-search')?.value || '').trim().toLowerCase();
        const assignments = studioState.assignments || {};
        const sourceSceneMap = studioState.sourceSceneMap || {};

        if (sourceViewMode === 'scenes') {
            document.getElementById('ob-source-filter-chips').hidden = true;
            renderSceneCentricList(host, filter);
            return;
        }
        document.getElementById('ob-source-filter-chips').hidden = false;

        // Deduplicated set: all visual sources + assigned targets + scenes (in their own group)
        const allNames = [...new Set([
            ...(studioState.knownSources || []),
            ...(studioState.knownScenes || []),
            ...Object.keys(assignments)
        ])].sort((a, b) => a.localeCompare(b));

        updateFilterChipCounts(allNames);

        if (!allNames.length) {
            host.innerHTML = obsConnected
                ? '<div class="hint">No OBS sources found. Click <strong>Sync Live OBS</strong> above.</div>'
                : '<div class="hint">OBS WebSocket is not connected yet. Start OBS Studio, ensure WebSocket is enabled under <a href="/config-editor.html#connection" style="color:var(--accent);">System Config</a>, then click <strong>Sync Live OBS</strong>.</div>';
            return;
        }

        const groups = {
            active: [],
            video: [],
            other: [],
            scenes: []
        };

        for (const name of allNames) {
            if (filter && !name.toLowerCase().includes(filter)) continue;
            const cfg = assignments[name] || { defaultProfileId: 'none', sceneOverrides: {} };
            const fStatus = obsFilterStatuses[name];
            const isAssignedOrActive = Boolean(fStatus?.hasStreamPulseBorder || (cfg.defaultProfileId && cfg.defaultProfileId !== 'none') || Object.keys(cfg.sceneOverrides || {}).length > 0);
            const kind = classifyTargetKind(name);

            if (sourceFilter === 'active' && !isAssignedOrActive) continue;
            if (sourceFilter === 'video' && kind !== 'video') continue;
            if (sourceFilter === 'other' && (kind === 'video' || kind === 'scenes')) continue;
            if (sourceFilter === 'scenes' && kind !== 'scenes') continue;

            const row = buildSourceRow(name, cfg, sourceSceneMap[name] || [], fStatus);
            if (isAssignedOrActive && sourceFilter === 'all') {
                groups.active.push(row);
            } else if (kind === 'scenes') {
                groups.scenes.push(row);
            } else if (kind === 'video') {
                groups.video.push(row);
            } else {
                groups.other.push(row);
            }
        }

        host.innerHTML = '';
        if (groups.active.length) {
            host.appendChild(renderGroupSection('Active & Assigned Borders', `${groups.active.length}`, groups.active, { groupKey: 'grp:active' }));
        }
        if (groups.video.length) {
            host.appendChild(renderGroupSection('Cameras & Video Capture', `${groups.video.length}`, groups.video, { groupKey: 'grp:video' }));
        }
        if (groups.other.length) {
            host.appendChild(renderGroupSection('Browser, Media & Other Sources', `${groups.other.length}`, groups.other, { groupKey: 'grp:other' }));
        }
        if (groups.scenes.length) {
            host.appendChild(renderGroupSection('OBS Scenes & Nested Bundles', `${groups.scenes.length}`, groups.scenes, { groupKey: 'grp:scenes' }));
        }

        if (!host.children.length) {
            host.innerHTML = '<div class="hint">No OBS sources or scenes match the active filter.</div>';
        }
    }

    function renderSetupInfo() {
        if (!studioState) return;
        const pathsBox = document.getElementById('ob-file-paths');
        if (pathsBox) {
            pathsBox.textContent = `Lua Script: ${studioState.luaScriptPath}\nManifest JSON: ${studioState.manifestPath}`;
        }
    }

    async function refreshManifestPreview() {
        const box = document.getElementById('ob-manifest-preview');
        if (!box) return;
        try {
            const res = await fetch('/api/obs-borders/manifest', { cache: 'no-store' });
            const json = await res.json();
            box.textContent = JSON.stringify(json, null, 2);
        } catch {
            box.textContent = 'Manifest preview unavailable.';
        }
    }

    // ------------------------------------------------------------------------
    // WebGL 1:1 SDF Shader Preview (Pixel-Exact Match to OBS Filter Shader)
    // ------------------------------------------------------------------------
    const VERT_GLSL = `
        attribute vec2 a_pos;
        varying vec2 v_uv;
        void main() {
            v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
            gl_Position = vec4(a_pos, 0.0, 1.0);
        }
    `;

    const FRAG_GLSL = `
        precision highp float;
        varying vec2 v_uv;
        uniform sampler2D u_tex;

        uniform vec2 base_size;
        uniform vec2 total_size;
        uniform vec2 pad_xy;
        uniform vec4 radii;
        uniform float seam_overlap;
        uniform float placement_code;

        uniform float inner_enabled;
        uniform float inner_style;
        uniform float inner_grad;
        uniform float inner_thickness;
        uniform float inner_gap;
        uniform vec4 inner_color1;
        uniform vec4 inner_color2;
        uniform float inner_angle_rad;

        uniform float outer_enabled;
        uniform float outer_style;
        uniform float outer_grad;
        uniform float outer_thickness;
        uniform float outer_gap;
        uniform vec4 outer_color1;
        uniform vec4 outer_color2;
        uniform float outer_angle_rad;

        uniform float glow_enabled;
        uniform vec4 glow_color;
        uniform float glow_blur;
        uniform float glow_neon;
        uniform float glow_inner;

        uniform float shadow_enabled;
        uniform float shadow_mode;
        uniform vec4 shadow_color;
        uniform vec2 shadow_offset;
        uniform float shadow_blur;
        uniform float shadow_spread;
        uniform float shadow_multiply;

        uniform float anim_type;
        uniform float anim_time;
        uniform float anim_speed;
        uniform float anim_size;
        uniform float anim_dir;
        uniform vec4 anim_color2;

        uniform float bg_mode;
        uniform float bg_standby;
        uniform vec4 bg_color1;
        uniform vec4 bg_color2;
        uniform float bg_angle_rad;
        uniform vec4 bg_icon_color;
        uniform float bg_static_noise;
        uniform float bg_static_scale;
        uniform float bg_static_speed;
        uniform float bg_static_color;
        uniform float bg_static_glitch;

        uniform float inner_pal_mode;
        uniform float inner_pal_count;
        uniform float inner_grad_stepped;
        uniform float inner_grad_spread;
        uniform float inner_grad_perim;
        uniform vec4 in_pal0;
        uniform vec4 in_pal1;
        uniform vec4 in_pal2;
        uniform vec4 in_pal3;
        uniform vec4 in_pal4;
        uniform vec4 in_pal5;
        uniform vec4 in_pal6;
        uniform vec4 in_pal7;

        uniform float outer_pal_mode;
        uniform float outer_pal_count;
        uniform float outer_grad_stepped;
        uniform float outer_grad_spread;
        uniform float outer_grad_perim;
        uniform vec4 out_pal0;
        uniform vec4 out_pal1;
        uniform vec4 out_pal2;
        uniform vec4 out_pal3;
        uniform vec4 out_pal4;
        uniform vec4 out_pal5;
        uniform vec4 out_pal6;
        uniform vec4 out_pal7;

        uniform float glow_pal_mode;
        uniform float glow_pal_count;
        uniform float glow_grad_stepped;
        uniform float glow_grad_spread;
        uniform float glow_grad_perim;
        uniform float glow_angle_rad;
        uniform vec4 glow_pal0;
        uniform vec4 glow_pal1;
        uniform vec4 glow_pal2;
        uniform vec4 glow_pal3;
        uniform vec4 glow_pal4;
        uniform vec4 glow_pal5;
        uniform vec4 glow_pal6;
        uniform vec4 glow_pal7;

        uniform sampler2D icon_atlas;
        uniform float icons_enabled;
        uniform float icons_has_tex;
        uniform float icons_count;
        uniform float icons_size;
        uniform float icons_spacing;
        uniform float icons_offset;
        uniform float icons_rot_rad;
        uniform float icons_follow_edge;
        uniform float icons_speed;
        uniform float icons_color_mode;
        uniform float icons_pal_count;
        uniform float icons_grad_stepped;
        uniform float icons_grad_spread;
        uniform float icons_blend;
        uniform float icons_layout;
        uniform float icons_corner_scale;
        uniform float icons_corner_orient;
        uniform float icons_corner_rot_rad;
        uniform float icons_corner_motion;
        uniform float icons_corner_tuck;
        uniform float icons_desaturate;
        uniform vec4 icons_corner_slots;
        uniform vec4 icons_edge_slots0;
        uniform vec4 icons_edge_slots1;
        uniform float icons_edge_count;
        uniform float icons_motion;
        uniform float icons_motion_speed;
        uniform float icons_motion_amount;
        uniform float icons_apply_anim;
        uniform float icons_opacity;
        uniform vec4 icon_col0;
        uniform vec4 icon_col1;
        uniform vec4 icon_col2;
        uniform vec4 icon_col3;
        uniform vec4 icon_col4;
        uniform vec4 icon_col5;
        uniform vec4 icon_col6;
        uniform vec4 icon_col7;

        uniform float show_guides;

        float sdRoundedBox(vec2 p, vec2 b, vec4 r) {
            vec2 r_sel = (p.x > 0.0) ? vec2(r.y, r.z) : vec2(r.x, r.w);
            float rad = (p.y > 0.0) ? r_sel.y : r_sel.x;
            rad = min(rad, min(b.x, b.y));
            vec2 q = abs(p) - b + rad;
            return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - rad;
        }

        float sdShapeBox(vec2 p, vec2 b, vec4 r, float sharp_zero) {
            vec2 r_sel = (p.x > 0.0) ? vec2(r.y, r.z) : vec2(r.x, r.w);
            float rad = (p.y > 0.0) ? r_sel.y : r_sel.x;
            rad = min(rad, min(b.x, b.y));
            vec2 q = abs(p) - b + rad;
            if (sharp_zero > 0.5 && rad <= 0.001) {
                return max(q.x, q.y);
            }
            return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - rad;
        }

        float sdChamferBox(vec2 p, vec2 b, float ch) {
            vec2 ap = abs(p);
            float d_rect = max(ap.x - b.x, ap.y - b.y);
            float c = clamp(max(ch, 34.0), 12.0, min(b.x, b.y) * 0.45);
            float d_diag = (ap.x - b.x + ap.y - b.y + c) * 0.70710678;
            return max(d_rect, d_diag);
        }

        float sdNotchedBox(vec2 p, vec2 b, float ch) {
            vec2 ap = abs(p);
            float d_rect = max(ap.x - b.x, ap.y - b.y);
            float c = clamp(max(ch * 1.15, 32.0), 14.0, min(b.x, b.y) * 0.4);
            float cut1 = max((b.x - c * 0.65) - ap.x, (b.y - c) - ap.y);
            float cut2 = max((b.x - c) - ap.x, (b.y - c * 0.65) - ap.y);
            float d_cut_corner = min(cut1, cut2);
            float mid_w = clamp(b.x * 0.22, 40.0, 180.0);
            float notch_depth = 10.0;
            float d_cut_mid = max(ap.x - mid_w, (b.y - notch_depth) - ap.y);
            float d_cut = min(d_cut_corner, d_cut_mid);
            return max(d_rect, -d_cut);
        }

        float sdPixelBox(vec2 p, vec2 b, float step_sz) {
            vec2 ap = abs(p);
            float s = clamp(max(step_sz, 12.0), 10.0, min(b.x, b.y) * 0.22);
            float d_rect = max(ap.x - b.x, ap.y - b.y);
            float c = s * 2.0;
            float cut1 = max((b.x - s) - ap.x, (b.y - c) - ap.y);
            float cut2 = max((b.x - c) - ap.x, (b.y - s) - ap.y);
            float d_cut = min(cut1, cut2);
            return max(d_rect, -d_cut);
        }

        float evalShapeSDF(vec2 p, vec2 half_base, vec4 r, float clip_style, float inner_en, float in_t, float out_t, float sharp_zero) {
            if (clip_style > 11.5 && clip_style < 12.5) {
                return sdChamferBox(p, half_base, r.x);
            } else if (clip_style > 12.5 && clip_style < 13.5) {
                return sdNotchedBox(p, half_base, r.x);
            } else if (clip_style > 18.5 && clip_style < 19.5) {
                float st = (inner_en > 0.5) ? in_t : out_t;
                return sdPixelBox(p, half_base, st);
            }
            return sdShapeBox(p, half_base, r, sharp_zero);
        }

        float evalSoftShadowAlpha(float dist, float blur_px) {
            if (blur_px < 0.75) {
                return 1.0 - smoothstep(-0.75, 0.75, dist);
            }
            float b = max(blur_px, 1.0);
            float sigma = max(b * 0.45, 0.75);
            float x = max(0.0, dist + b * 0.15);
            float fade = 1.0 - smoothstep(b * 1.15, b * 1.65, max(0.0, dist));
            return clamp(exp(-(x * x) / (2.0 * sigma * sigma)) * fade, 0.0, 1.0);
        }

        float clockwisePerimDist(vec2 p, vec2 half_base) {
            float hx = max(half_base.x, 1.0);
            float hy = max(half_base.y, 1.0);
            if (abs(p.y) / hy >= abs(p.x) / hx) {
                if (p.y < 0.0) {
                    return (p.x + hx);
                }
                return (hx * 2.0) + (hy * 2.0) + (hx - p.x);
            }
            if (p.x >= 0.0) {
                return (hx * 2.0) + (p.y + hy);
            }
            return (hx * 4.0) + (hy * 2.0) + (hy - p.y);
        }

        vec4 hslRainbow(float h) {
            float r = clamp(abs(fract(h + 0.0) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
            float g = clamp(abs(fract(h + 0.6666667) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
            float b = clamp(abs(fract(h + 0.3333333) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
            return vec4(r, g, b, 1.0);
        }

        vec4 applyBorderAnimOverlay(
            vec4 base_col, vec2 p, vec2 half_base,
            float a_type, float a_time, float a_speed, float a_size, float a_dir, vec4 a_color2
        ) {
            if (a_type < 0.5 || base_col.a <= 0.001) return base_col;
            float dur = max(a_speed, 0.25);
            float cyc_raw = a_time / dur;
            float dir_sign = (a_dir < 0.0) ? -1.0 : 1.0;
            float phase = cyc_raw * 6.2831853 * dir_sign;
            if (a_dir > 1.5) phase = sin(cyc_raw * 6.2831853) * 3.14159265;

            float theta = atan(p.y, p.x);
            float norm_ang = (theta + 3.14159265) / 6.2831853;
            float base_a = base_col.a;
            vec3 anim_rgb = base_col.rgb;
            float anim_a = base_a;
            float accent_a = clamp(a_color2.a, 0.0, 1.0);
            float size_norm = clamp(a_size / 100.0, 0.05, 1.0);

            if (a_type < 1.5 || (a_type > 4.5 && a_type < 5.5)) {
                float arc = clamp(a_size / 100.0, 0.08, 1.0);
                float d = abs(fract(norm_ang - phase / 6.2831853 + 0.5) - 0.5);
                float beam = smoothstep(arc * 0.5, 0.0, d);
                anim_rgb = mix(base_col.rgb, a_color2.rgb, beam * accent_a);
            } else if (a_type < 2.5) {
                float arc = clamp(a_size / 100.0, 0.08, 0.8);
                float offset = phase / 6.2831853;
                float d1 = abs(fract(norm_ang - offset + 0.5) - 0.5);
                float d2 = abs(fract(norm_ang - offset) - 0.5);
                float beam = max(smoothstep(arc * 0.4, 0.0, d1), smoothstep(arc * 0.4, 0.0, d2));
                anim_rgb = mix(base_col.rgb, a_color2.rgb, beam * accent_a);
            } else if (a_type < 3.5) {
                vec2 norm_p = p / max(half_base, vec2(1.0, 1.0));
                float sweep_pos = fract(cyc_raw * dir_sign) * 3.2 - 1.6;
                float laser_d = (norm_p.x + norm_p.y * 0.7) - sweep_pos;
                float sharpness = mix(42.0, 4.0, size_norm);
                float laser = exp(-laser_d * laser_d * sharpness);
                anim_rgb = mix(base_col.rgb, a_color2.rgb, clamp(laser * 0.92, 0.0, 1.0) * accent_a);
            } else if (a_type < 4.5) {
                float wave = 0.5 + 0.5 * sin(norm_ang * 18.8495 + phase * 2.0) * cos(norm_ang * 12.566 - phase * 1.4);
                anim_rgb = mix(base_col.rgb, a_color2.rgb, wave * size_norm * accent_a);
            } else if (a_type < 6.5) {
                float wave01 = 0.5 + 0.5 * sin(phase);
                float pulse = mix(1.0 - size_norm, 1.0, wave01);
                anim_rgb = base_col.rgb * mix(1.0 - size_norm * 0.25, 1.0 + size_norm * 0.15, wave01);
                anim_a = base_a * pulse;
            } else if (a_type < 7.5) {
                float f = fract(cyc_raw);
                float surge = (f < 0.10 || (f > 0.18 && f < 0.28)) ? 1.0 : 0.0;
                anim_rgb = mix(base_col.rgb, a_color2.rgb, surge * size_norm * accent_a);
            } else if (a_type < 8.5) {
                float cyc = 0.5 + 0.5 * sin(norm_ang * 6.2831853 + phase);
                anim_rgb = mix(base_col.rgb, a_color2.rgb, cyc * size_norm * accent_a);
            } else if (a_type < 9.5) {
                vec4 rb = hslRainbow(norm_ang + phase / 6.2831853);
                float lum = dot(base_col.rgb, vec3(0.299, 0.587, 0.114));
                vec3 rb_lit = rb.rgb * mix(0.55, 1.15, clamp(lum, 0.0, 1.0));
                anim_rgb = mix(base_col.rgb, rb_lit, size_norm);
            } else if (a_type < 10.5) {
                float dash_pitch = mix(14.0, 56.0, size_norm);
                float coord = clockwisePerimDist(p, half_base) / dash_pitch;
                float dash = step(0.5, fract(coord - cyc_raw * 6.0 * dir_sign));
                anim_rgb = mix(base_col.rgb * 0.3, a_color2.rgb, dash * accent_a);
                anim_a = base_a * (0.25 + 0.75 * dash);
            } else if (a_type < 11.5) {
                return base_col;
            } else if (a_type < 12.5) {
                vec2 norm_p = p / max(half_base, vec2(1.0, 1.0));
                float cyc = fract(cyc_raw);
                float sweep = ((dir_sign < 0.0) ? (1.0 - cyc / 0.42) : (cyc / 0.42)) * 3.4 - 1.7;
                float d = (norm_p.x + norm_p.y * 0.65) - sweep;
                float sharp = mix(60.0, 8.0, size_norm);
                float glint = (cyc < 0.44) ? exp(-d * d * sharp) : 0.0;
                anim_rgb = mix(base_col.rgb, a_color2.rgb, clamp(glint * 0.95, 0.0, 1.0) * accent_a);
            } else if (a_type < 13.5) {
                float cell_w = mix(42.0, 12.0, size_norm);
                float perim = clockwisePerimDist(p, half_base);
                float id = floor(perim / cell_w);
                float local = abs(fract(perim / cell_w) - 0.5) * 2.0;
                float rnd = fract(sin(id * 127.1 + 311.7) * 43758.5453);
                float tw = pow(max(0.0, sin((cyc_raw + rnd) * 6.2831853)), 6.0);
                float spk = smoothstep(0.65, 0.0, local) * tw;
                anim_rgb = mix(base_col.rgb, a_color2.rgb, clamp(spk * 1.15, 0.0, 1.0) * accent_a);
            } else if (a_type < 14.5) {
                float t = cyc_raw * 6.2831853;
                float hum = 0.5 + 0.5 * sin(t * 7.0) * sin(t * 17.3 + 1.2);
                float f = fract(cyc_raw);
                float dip = ((f > 0.14 && f < 0.17) || (f > 0.19 && f < 0.21) || (f > 0.72 && f < 0.745)) ? 1.0 : 0.0;
                float flick = 1.0 - size_norm * (dip * 0.85 + hum * 0.15);
                anim_rgb = base_col.rgb * clamp(flick, 0.15, 1.15);
                anim_a = base_a * clamp(flick, 0.1, 1.0);
            } else if (a_type < 15.5) {
                float f = fract(cyc_raw);
                float b1 = exp(-pow((f - 0.14) / 0.055, 2.0));
                float b2 = 0.75 * exp(-pow((f - 0.30) / 0.065, 2.0));
                float hb = clamp(max(b1, b2), 0.0, 1.0);
                anim_rgb = base_col.rgb * mix(1.0 - size_norm * 0.2, 1.0 + size_norm * 0.25, hb);
                anim_a = base_a * mix(1.0 - size_norm, 1.0, hb);
            } else if (a_type < 16.5) {
                float arc = clamp(a_size / 100.0, 0.08, 0.9);
                float d = abs(fract(norm_ang * 4.0 - phase / 6.2831853 + 0.5) - 0.5);
                float beam = smoothstep(arc * 0.45, 0.0, d);
                anim_rgb = mix(base_col.rgb, a_color2.rgb, beam * accent_a);
            } else if (a_type < 17.5) {
                float f = fract(cyc_raw);
                float burst = ((f > 0.08 && f < 0.14) || (f > 0.55 && f < 0.59)) ? 1.0 : 0.0;
                float band = floor(p.y / 14.0);
                float j = fract(sin(band * 91.7 + floor(a_time * 24.0) * 17.3) * 43758.5453);
                float split = burst * step(0.45, j) * size_norm;
                vec3 rgb_shift = vec3(clamp(base_col.r + 0.45, 0.0, 1.0), base_col.g * 0.55, clamp(base_col.b + 0.55, 0.0, 1.0));
                anim_rgb = mix(base_col.rgb, rgb_shift, split);
            } else {
                return base_col;
            }
            return vec4(anim_rgb, clamp(anim_a, 0.0, 1.0));
        }

        vec4 pickInPal(int idx) {
            if (idx <= 0) return in_pal0;
            if (idx == 1) return in_pal1;
            if (idx == 2) return in_pal2;
            if (idx == 3) return in_pal3;
            if (idx == 4) return in_pal4;
            if (idx == 5) return in_pal5;
            if (idx == 6) return in_pal6;
            return in_pal7;
        }
        vec4 pickOutPal(int idx) {
            if (idx <= 0) return out_pal0;
            if (idx == 1) return out_pal1;
            if (idx == 2) return out_pal2;
            if (idx == 3) return out_pal3;
            if (idx == 4) return out_pal4;
            if (idx == 5) return out_pal5;
            if (idx == 6) return out_pal6;
            return out_pal7;
        }
        vec4 pickGlowPal(int idx) {
            if (idx <= 0) return glow_pal0;
            if (idx == 1) return glow_pal1;
            if (idx == 2) return glow_pal2;
            if (idx == 3) return glow_pal3;
            if (idx == 4) return glow_pal4;
            if (idx == 5) return glow_pal5;
            if (idx == 6) return glow_pal6;
            return glow_pal7;
        }
        vec4 pickIconCol(int idx) {
            if (idx <= 0) return icon_col0;
            if (idx == 1) return icon_col1;
            if (idx == 2) return icon_col2;
            if (idx == 3) return icon_col3;
            if (idx == 4) return icon_col4;
            if (idx == 5) return icon_col5;
            if (idx == 6) return icon_col6;
            return icon_col7;
        }
        float computeGradT(vec2 p, vec2 half_base, float angle_rad, float use_perim) {
            float flow_off = 0.0;
            if (anim_type > 10.5 && anim_type < 11.5) {
                float dur = max(anim_speed, 0.25);
                float dir_sign = (anim_dir < 0.0) ? -1.0 : 1.0;
                flow_off = (anim_dir > 1.5) ? (0.5 * sin(anim_time / dur * 6.2831853)) : (anim_time / dur * dir_sign);
            }
            if (use_perim > 0.5) {
                float total_p = max(1.0, 4.0 * (half_base.x + half_base.y));
                return fract(clockwisePerimDist(p, half_base) / total_p - flow_off);
            }
            vec2 dir = vec2(sin(angle_rad), -cos(angle_rad));
            vec2 norm_p = p / max(half_base, vec2(1.0));
            float max_proj = max(0.001, abs(dir.x) + abs(dir.y));
            float t = dot(norm_p, dir) / max_proj * 0.5 + 0.5;
            return (anim_type > 10.5 && anim_type < 11.5) ? fract(t - flow_off) : t;
        }
        vec4 sampleInnerPalette(float t, float count_f, float stepped, float spread, float use_perim) {
            int cnt = int(clamp(floor(count_f + 0.5), 2.0, 8.0));
            float sp = max(0.05, spread);
            bool wrap = (use_perim > 0.5) || (sp > 1.001) || (anim_type > 10.5 && anim_type < 11.5);
            float u = wrap ? fract(t * sp) : clamp((t - 0.5) * sp + 0.5, 0.0, 0.99999);
            if (stepped > 0.5) {
                int idx = int(clamp(floor(u * float(cnt)), 0.0, float(cnt - 1)));
                return pickInPal(idx);
            }
            if (wrap) {
                float sc = u * float(cnt);
                int i0 = int(clamp(floor(sc), 0.0, float(cnt - 1)));
                int i1 = (i0 + 1 >= cnt) ? 0 : (i0 + 1);
                return mix(pickInPal(i0), pickInPal(i1), fract(sc));
            }
            float sc = u * float(cnt - 1);
            int i0 = int(clamp(floor(sc), 0.0, float(cnt - 2)));
            return mix(pickInPal(i0), pickInPal(i0 + 1), clamp(sc - float(i0), 0.0, 1.0));
        }
        vec4 sampleOuterPalette(float t, float count_f, float stepped, float spread, float use_perim) {
            int cnt = int(clamp(floor(count_f + 0.5), 2.0, 8.0));
            float sp = max(0.05, spread);
            bool wrap = (use_perim > 0.5) || (sp > 1.001) || (anim_type > 10.5 && anim_type < 11.5);
            float u = wrap ? fract(t * sp) : clamp((t - 0.5) * sp + 0.5, 0.0, 0.99999);
            if (stepped > 0.5) {
                int idx = int(clamp(floor(u * float(cnt)), 0.0, float(cnt - 1)));
                return pickOutPal(idx);
            }
            if (wrap) {
                float sc = u * float(cnt);
                int i0 = int(clamp(floor(sc), 0.0, float(cnt - 1)));
                int i1 = (i0 + 1 >= cnt) ? 0 : (i0 + 1);
                return mix(pickOutPal(i0), pickOutPal(i1), fract(sc));
            }
            float sc = u * float(cnt - 1);
            int i0 = int(clamp(floor(sc), 0.0, float(cnt - 2)));
            return mix(pickOutPal(i0), pickOutPal(i0 + 1), clamp(sc - float(i0), 0.0, 1.0));
        }
        vec4 sampleGlowPalette(float t, float count_f, float stepped, float spread, float use_perim) {
            int cnt = int(clamp(floor(count_f + 0.5), 2.0, 8.0));
            float sp = max(0.05, spread);
            bool wrap = (use_perim > 0.5) || (sp > 1.001) || (anim_type > 10.5 && anim_type < 11.5);
            float u = wrap ? fract(t * sp) : clamp((t - 0.5) * sp + 0.5, 0.0, 0.99999);
            if (stepped > 0.5) {
                int idx = int(clamp(floor(u * float(cnt)), 0.0, float(cnt - 1)));
                return pickGlowPal(idx);
            }
            if (wrap) {
                float sc = u * float(cnt);
                int i0 = int(clamp(floor(sc), 0.0, float(cnt - 1)));
                int i1 = (i0 + 1 >= cnt) ? 0 : (i0 + 1);
                return mix(pickGlowPal(i0), pickGlowPal(i1), fract(sc));
            }
            float sc = u * float(cnt - 1);
            int i0 = int(clamp(floor(sc), 0.0, float(cnt - 2)));
            return mix(pickGlowPal(i0), pickGlowPal(i0 + 1), clamp(sc - float(i0), 0.0, 1.0));
        }
        vec4 sampleIconPalette(float t, float count_f, float mode_f, float spread, float cell_idx) {
            int cnt = int(clamp(floor(count_f + 0.5), 2.0, 8.0));
            if (mode_f > 2.5) {
                float h = fract(sin(cell_idx * 127.1 + 311.7) * 43758.5453);
                int idx = int(clamp(floor(h * float(cnt)), 0.0, float(cnt - 1)));
                return pickIconCol(idx);
            }
            if (mode_f > 1.5) {
                int idx = int(floor(cell_idx - floor(cell_idx / float(cnt)) * float(cnt) + 0.5));
                return pickIconCol(int(clamp(float(idx), 0.0, float(cnt - 1))));
            }
            float sp = max(0.05, spread);
            float u = fract(t * sp);
            if (mode_f > 0.5) {
                int idx = int(clamp(floor(u * float(cnt)), 0.0, float(cnt - 1)));
                return pickIconCol(idx);
            }
            float sc = u * float(cnt);
            int i0 = int(clamp(floor(sc), 0.0, float(cnt - 1)));
            int i1 = (i0 + 1 >= cnt) ? 0 : (i0 + 1);
            return mix(pickIconCol(i0), pickIconCol(i1), fract(sc));
        }
        int pickEdgeAtlasSlot(int eidx) {
            if (eidx == 0) return int(icons_edge_slots0.x + 0.5);
            if (eidx == 1) return int(icons_edge_slots0.y + 0.5);
            if (eidx == 2) return int(icons_edge_slots0.z + 0.5);
            if (eidx == 3) return int(icons_edge_slots0.w + 0.5);
            if (eidx == 4) return int(icons_edge_slots1.x + 0.5);
            if (eidx == 5) return int(icons_edge_slots1.y + 0.5);
            if (eidx == 6) return int(icons_edge_slots1.z + 0.5);
            return int(icons_edge_slots1.w + 0.5);
        }
        int pickCornerAtlasSlot(int cidx) {
            float raw = icons_corner_slots.x;
            if (cidx == 1) raw = icons_corner_slots.y;
            else if (cidx == 2) raw = icons_corner_slots.z;
            else if (cidx == 3) raw = icons_corner_slots.w;
            if (raw < -0.5) return -1;
            return int(raw + 0.5);
        }
        vec4 sampleSingleIconCell(
            vec2 p, vec2 half_base, float d_shape, float center_d,
            float p_dist, float total_p, float adj_pitch, float cell_idx, float lx_px, float edge_only_slots
        ) {
            float lx = lx_px / max(icons_size, 1.0);
            if (abs(lx) > 0.75) return vec4(0.0);

            float m_dur = max(icons_motion_speed, 0.25);
            float m_amt = clamp(icons_motion_amount / 100.0, 0.05, 1.0);
            float m_phase = anim_time / m_dur * 6.2831853;
            float bob_off = (icons_motion > 3.5 && icons_motion < 4.5)
                ? (sin(m_phase - cell_idx * 0.85) * icons_size * 0.22 * m_amt)
                : 0.0;

            float ly = -(d_shape - (center_d + icons_offset + bob_off)) / max(icons_size, 1.0);
            if (abs(ly) > 0.75) return vec4(0.0);
            float rot = icons_rot_rad;
            if (icons_follow_edge < 0.5) {
                float hx = max(half_base.x, 1.0);
                float hy = max(half_base.y, 1.0);
                if (abs(p.y) / hy >= abs(p.x) / hx) {
                    if (p.y >= 0.0) rot += 3.14159265;
                } else {
                    rot += (p.x >= 0.0) ? -1.5707963 : 1.5707963;
                }
            }
            if (icons_motion > 0.5 && icons_motion < 1.5) {
                rot += sin(m_phase + cell_idx * 0.9) * m_amt * 0.65;
            } else if (icons_motion > 2.5 && icons_motion < 3.5) {
                rot += m_phase;
            }
            float slx = lx;
            float sly = ly;
            if (icons_motion > 1.5 && icons_motion < 2.5) {
                float b_wave = 0.5 + 0.5 * sin(m_phase - cell_idx * 0.75);
                float b_scale = mix(1.0 - m_amt * 0.45, 1.0, b_wave);
                slx = lx / max(0.25, b_scale);
                sly = ly / max(0.25, b_scale);
            }
            float cr = cos(rot);
            float sr = sin(rot);
            vec2 ruv = vec2(slx * cr + sly * sr, -slx * sr + sly * cr) + vec2(0.5);
            if (ruv.x < 0.0 || ruv.x > 1.0 || ruv.y < 0.0 || ruv.y > 1.0) return vec4(0.0);
            int cnt = int(clamp(floor(icons_count + 0.5), 1.0, 8.0));
            int slot = 0;
            if (edge_only_slots > 0.5) {
                int ecnt = int(clamp(floor(icons_edge_count + 0.5), 0.0, 8.0));
                if (ecnt <= 0) return vec4(0.0);
                int eidx = int(floor(mod(cell_idx, float(ecnt)) + 0.5));
                slot = int(clamp(float(pickEdgeAtlasSlot(int(clamp(float(eidx), 0.0, float(ecnt - 1))))), 0.0, float(cnt - 1)));
            } else {
                slot = int(floor(mod(cell_idx, float(cnt)) + 0.5));
                slot = int(clamp(float(slot), 0.0, float(cnt - 1)));
            }
            vec2 atlas_uv = vec2((float(slot) + ruv.x) / float(cnt), ruv.y);
            vec4 samp = texture2D(icon_atlas, atlas_uv);
            float tw_mult = (icons_motion > 4.5 && icons_motion < 5.5)
                ? mix(1.0 - m_amt, 1.0, 0.5 + 0.5 * sin(m_phase + fract(sin(cell_idx * 127.1 + 311.7) * 43758.5453) * 6.2831853))
                : 1.0;
            float mask_a = samp.a * clamp(icons_opacity, 0.0, 1.0) * tw_mult;
            if (mask_a <= 0.002) return vec4(0.0);
            vec4 tint = pickIconCol(slot);
            if (icons_color_mode > 1.5) {
                float flow_off = (anim_type > 10.5 && anim_type < 11.5) ? (anim_time / max(anim_speed, 0.25) * ((anim_dir < 0.0) ? -1.0 : 1.0)) : 0.0;
                float pt = fract(p_dist / total_p - flow_off);
                tint = sampleIconPalette(pt, icons_pal_count, icons_grad_stepped, icons_grad_spread, cell_idx);
            } else if (icons_color_mode > 0.5) {
                float flow_off = (anim_type > 10.5 && anim_type < 11.5) ? (anim_time / max(anim_speed, 0.25) * ((anim_dir < 0.0) ? -1.0 : 1.0)) : 0.0;
                float pt = fract(p_dist / total_p - flow_off);
                tint = sampleInnerPalette(pt, inner_pal_count, inner_grad_stepped, inner_grad_spread, 1.0);
            }
            vec3 src_rgb = samp.rgb;
            if (icons_desaturate > 0.5) {
                float lum = dot(src_rgb, vec3(0.299, 0.587, 0.114));
                src_rgb = vec3(mix(lum, 1.0, 0.28));
            }
            float a = clamp(mask_a * tint.a, 0.0, 1.0);
            return vec4(src_rgb * tint.rgb * a, a);
        }
        vec2 cornerAnchorPoint(vec2 p, vec2 half_base, vec4 corner_radii, float c_off) {
            float sx = (p.x >= 0.0) ? 1.0 : -1.0;
            float sy = (p.y >= 0.0) ? 1.0 : -1.0;
            float r_raw = corner_radii.x;
            if (sx > 0.0 && sy < 0.0) r_raw = corner_radii.y;
            else if (sx > 0.0 && sy > 0.0) r_raw = corner_radii.z;
            else if (sx < 0.0 && sy > 0.0) r_raw = corner_radii.w;
            float cr_lim = clamp(r_raw, 0.0, min(half_base.x, half_base.y));
            vec2 arc_c = vec2(sx * (half_base.x - cr_lim), sy * (half_base.y - cr_lim));
            float eff_r = cr_lim + c_off;
            return (eff_r > 0.0)
                ? (arc_c + vec2(sx, sy) * (0.70710678 * eff_r))
                : vec2(sx * (half_base.x + c_off), sy * (half_base.y + c_off));
        }
        vec4 evalCornerIcon(vec2 p, vec2 half_base, vec4 corner_radii, float center_d, float pinned_first_only) {
            float sx = (p.x >= 0.0) ? 1.0 : -1.0;
            float sy = (p.y >= 0.0) ? 1.0 : -1.0;
            int corner_idx = 0;
            float diag_ang = -0.78539816;
            if (sx > 0.0 && sy < 0.0) { corner_idx = 1; diag_ang = 0.78539816; }
            else if (sx > 0.0 && sy > 0.0) { corner_idx = 2; diag_ang = 2.35619449; }
            else if (sx < 0.0 && sy > 0.0) { corner_idx = 3; diag_ang = -2.35619449; }

            float c_size = max(4.0, icons_size * clamp(icons_corner_scale, 0.5, 2.0));
            float m_dur = max(icons_motion_speed, 0.25);
            float m_amt = clamp(icons_motion_amount / 100.0, 0.05, 1.0);
            float m_phase = anim_time / m_dur * 6.2831853;
            float c_idx_f = float(corner_idx);
            bool c_anim_on = icons_corner_motion < 1.5;
            float c_stagger = (icons_corner_motion > 0.5 && icons_corner_motion < 1.5) ? (c_idx_f * 1.5707963) : 0.0;
            float bob_off = (c_anim_on && icons_motion > 3.5 && icons_motion < 4.5)
                ? (sin(m_phase - c_stagger) * c_size * 0.22 * m_amt)
                : 0.0;

            vec2 anchor = cornerAnchorPoint(p, half_base, corner_radii, center_d + icons_offset + bob_off);
            vec2 delta = (p - anchor) / c_size;
            if (abs(delta.x) > 0.75 || abs(delta.y) > 0.75) return vec4(0.0);

            float orient_ang = 0.0;
            if (icons_corner_orient > 0.5 && icons_corner_orient < 1.5) orient_ang = diag_ang;
            else if (icons_corner_orient >= 1.5) orient_ang = diag_ang + 3.14159265;
            float rot = icons_corner_rot_rad + orient_ang;
            if (c_anim_on && icons_motion > 0.5 && icons_motion < 1.5) {
                rot += sin(m_phase + c_stagger) * m_amt * 0.65;
            } else if (c_anim_on && icons_motion > 2.5 && icons_motion < 3.5) {
                rot += m_phase;
            }
            float slx = delta.x;
            float sly = delta.y;
            if (c_anim_on && icons_motion > 1.5 && icons_motion < 2.5) {
                float b_wave = 0.5 + 0.5 * sin(m_phase - c_stagger);
                float b_scale = mix(1.0 - m_amt * 0.45, 1.0, b_wave);
                slx = delta.x / max(0.25, b_scale);
                sly = delta.y / max(0.25, b_scale);
            }
            float cr = cos(rot);
            float sr = sin(rot);
            vec2 ruv = vec2(slx * cr + sly * sr, -slx * sr + sly * cr) + vec2(0.5);
            if (ruv.x < 0.0 || ruv.x > 1.0 || ruv.y < 0.0 || ruv.y > 1.0) return vec4(0.0);

            int cnt = int(clamp(floor(icons_count + 0.5), 1.0, 8.0));
            int slot = (pinned_first_only > 0.5) ? pickCornerAtlasSlot(corner_idx) : int(floor(mod(c_idx_f, float(cnt)) + 0.5));
            if (slot < 0) return vec4(0.0);
            slot = int(clamp(float(slot), 0.0, float(cnt - 1)));
            vec2 atlas_uv = vec2((float(slot) + ruv.x) / float(cnt), ruv.y);
            vec4 samp = texture2D(icon_atlas, atlas_uv);
            float tw_mult = (c_anim_on && icons_motion > 4.5 && icons_motion < 5.5)
                ? mix(1.0 - m_amt, 1.0, 0.5 + 0.5 * sin(m_phase + c_stagger))
                : 1.0;
            float mask_a = samp.a * clamp(icons_opacity, 0.0, 1.0) * tw_mult;
            if (mask_a <= 0.002) return vec4(0.0);

            vec4 tint = pickIconCol(slot);
            if (icons_color_mode > 1.5) {
                float flow_off = (anim_type > 10.5 && anim_type < 11.5) ? (anim_time / max(anim_speed, 0.25) * ((anim_dir < 0.0) ? -1.0 : 1.0)) : 0.0;
                float pt = fract(c_idx_f * 0.25 - flow_off);
                tint = sampleIconPalette(pt, icons_pal_count, icons_grad_stepped, icons_grad_spread, c_idx_f);
            } else if (icons_color_mode > 0.5) {
                float flow_off = (anim_type > 10.5 && anim_type < 11.5) ? (anim_time / max(anim_speed, 0.25) * ((anim_dir < 0.0) ? -1.0 : 1.0)) : 0.0;
                float pt = fract(c_idx_f * 0.25 - flow_off);
                tint = sampleInnerPalette(pt, inner_pal_count, inner_grad_stepped, inner_grad_spread, 1.0);
            }
            vec3 src_rgb = samp.rgb;
            if (icons_desaturate > 0.5) {
                float lum = dot(src_rgb, vec3(0.299, 0.587, 0.114));
                src_rgb = vec3(mix(lum, 1.0, 0.28));
            }
            float a = clamp(mask_a * tint.a, 0.0, 1.0);
            return vec4(src_rgb * tint.rgb * a, a);
        }
        vec4 evalIconBorder(vec2 p, vec2 half_base, vec4 corner_radii, float d_shape, float center_d) {
            if (icons_enabled < 0.5 || icons_has_tex < 0.5 || icons_size < 4.0) return vec4(0.0);
            if (icons_layout > 0.5 && icons_layout < 1.5) {
                return evalCornerIcon(p, half_base, corner_radii, center_d, 0.0);
            }
            vec4 corner_col = vec4(0.0);
            float edge_only_slots = 0.0;
            float edge_fade = 1.0;
            if (icons_layout >= 1.5) {
                corner_col = evalCornerIcon(p, half_base, corner_radii, center_d, 1.0);
                edge_only_slots = 1.0;
                if (icons_corner_tuck > 0.5) {
                    vec2 c_anchor = cornerAnchorPoint(p, half_base, corner_radii, center_d + icons_offset);
                    float c_size = max(4.0, icons_size * clamp(icons_corner_scale, 0.5, 2.0));
                    float d_corner = length(p - c_anchor);
                    edge_fade = smoothstep(c_size * 0.42, c_size * 0.88, d_corner);
                }
            }
            float approx_ly = (d_shape - (center_d + icons_offset)) / max(icons_size, 1.0);
            if (abs(approx_ly) > 1.05 || edge_fade <= 0.002) return corner_col;
            float total_p = max(1.0, 4.0 * (half_base.x + half_base.y));
            float pitch = max(max(8.0, icons_size * 0.25), icons_size + icons_spacing);
            float cell_cnt = max(4.0, floor(total_p / pitch + 0.5));
            float adj_pitch = total_p / cell_cnt;
            float p_dist = clockwisePerimDist(p, half_base);
            float s = p_dist + anim_time * icons_speed * 80.0;
            float cell_f = s / adj_pitch;
            float cell_idx = floor(cell_f);
            float frac_f = fract(cell_f);
            float lx0_px = (frac_f - 0.5) * adj_pitch;
            vec4 c_cur = sampleSingleIconCell(p, half_base, d_shape, center_d, p_dist, total_p, adj_pitch, cell_idx, lx0_px, edge_only_slots);
            float lx_prev = lx0_px + adj_pitch;
            float lx_next = lx0_px - adj_pitch;
            vec4 edge_col = vec4(0.0);
            if (abs(lx_prev) <= icons_size * 0.75) {
                edge_col = sampleSingleIconCell(p, half_base, d_shape, center_d, p_dist, total_p, adj_pitch, cell_idx - 1.0, lx_prev, edge_only_slots);
            }
            edge_col = c_cur + edge_col * (1.0 - c_cur.a);
            if (abs(lx_next) <= icons_size * 0.75) {
                vec4 c_next = sampleSingleIconCell(p, half_base, d_shape, center_d, p_dist, total_p, adj_pitch, cell_idx + 1.0, lx_next, edge_only_slots);
                edge_col = c_next + edge_col * (1.0 - c_next.a);
            }
            edge_col *= edge_fade;
            return corner_col + edge_col * (1.0 - corner_col.a);
        }

        vec4 compositeIconOver(vec4 dst, vec4 src, float mode) {
            if (src.a <= 0.001) return dst;
            if (mode > 5.5) return dst * (1.0 - clamp(src.a, 0.0, 1.0));
            if (mode < 0.5) return src + dst * (1.0 - src.a);
            if (mode < 1.5) return vec4(clamp(dst.rgb + src.rgb, 0.0, 1.0), clamp(dst.a + src.a * (1.0 - dst.a), 0.0, 1.0));
            vec3 Cs = src.rgb / max(src.a, 0.0005);
            vec3 Cb = (dst.a > 0.0005) ? (dst.rgb / dst.a) : vec3(0.0);
            vec3 B = Cs;
            if (mode < 2.5) B = 1.0 - (1.0 - Cb) * (1.0 - Cs);
            else if (mode < 3.5) B = Cb * Cs;
            else if (mode < 4.5) B = mix(2.0 * Cb * Cs, 1.0 - 2.0 * (1.0 - Cb) * (1.0 - Cs), step(0.5, Cb));
            else B = (1.0 - 2.0 * Cs) * Cb * Cb + 2.0 * Cs * Cb;
            float out_a = clamp(src.a + dst.a * (1.0 - src.a), 0.0, 1.0);
            vec3 out_rgb = dst.rgb * (1.0 - src.a) + src.rgb * (1.0 - dst.a) + (src.a * dst.a) * clamp(B, 0.0, 1.0);
            return vec4(clamp(out_rgb, 0.0, 1.0), out_a);
        }

        vec4 evalStyledLayer(
            vec2 p, vec2 half_base, float band_t, float thickness,
            float style_code, float use_grad, vec4 c1, vec4 c2, float angle_rad
        ) {
            vec4 col = c1;
            if (use_grad > 0.5) {
                vec2 dir = vec2(sin(angle_rad), -cos(angle_rad));
                vec2 norm_p = p / max(half_base, vec2(1.0, 1.0));
                float max_proj = max(0.001, abs(dir.x) + abs(dir.y));
                float proj = clamp(dot(norm_p, dir) / max_proj * 0.5 + 0.5, 0.0, 1.0);
                col = mix(c1, c2, proj);
            }

            float p_dist = clockwisePerimDist(p, half_base);

            if (style_code > 0.5 && style_code < 1.5) {
                float pitch = max(thickness * 3.2, 24.0);
                float f = fract(p_dist / pitch);
                col.a *= step(0.42, f);
                return col;
            }
            if (style_code > 1.5 && style_code < 2.5) {
                float pitch = max(thickness * 1.5, 14.0);
                float cell_x = (fract(p_dist / pitch) - 0.5) * pitch;
                float cell_y = (band_t - 0.5) * thickness;
                float r = max(thickness * 0.38, 2.0);
                float dist_dot = length(vec2(cell_x, cell_y));
                col.a *= (1.0 - smoothstep(r - 0.8, r + 0.8, dist_dot));
                return col;
            }
            if ((style_code > 2.5 && style_code < 3.5) || (style_code > 8.5 && style_code < 9.5)) {
                if (band_t > 0.34 && band_t < 0.66) {
                    if (style_code > 8.5) { col.rgb *= 0.18; col.a *= 0.45; }
                    else col.a = 0.0;
                }
                return col;
            }
            if (style_code > 3.5 && style_code < 7.5) {
                vec2 dist_edge = half_base - abs(p);
                float is_tl = 0.0;
                if (abs(dist_edge.x - dist_edge.y) < 1.0) is_tl = ((p.x + p.y) < 0.0) ? 1.0 : 0.0;
                else if (dist_edge.x < dist_edge.y) is_tl = (p.x < 0.0) ? 1.0 : 0.0;
                else is_tl = (p.y < 0.0) ? 1.0 : 0.0;
                float invert = 0.0;
                if (style_code > 5.5 && style_code < 6.5) invert = 1.0;
                if (style_code > 3.5 && style_code < 4.5 && band_t < 0.5) invert = 1.0;
                if (style_code > 4.5 && style_code < 5.5 && band_t >= 0.5) invert = 1.0;
                float use_light = (invert > 0.5) ? (1.0 - is_tl) : is_tl;
                bool same_col = length(c2.rgb - c1.rgb) < 0.04;
                vec4 light_c = same_col ? vec4(mix(c1.rgb, vec3(1.0, 1.0, 1.0), 0.42), c1.a) : c1;
                vec4 dark_c = same_col ? vec4(c1.rgb * 0.38, c1.a) : c2;
                return (use_light > 0.5) ? light_c : dark_c;
            }
            if (style_code > 7.5 && style_code < 8.5) {
                float core = 1.0 - smoothstep(0.10, 0.36, abs(band_t - 0.5));
                col.rgb = mix(col.rgb, vec3(1.0, 1.0, 1.0), core * 0.88);
                return col;
            }
            if (style_code > 9.5 && style_code < 10.5) {
                vec2 corner_dist = half_base - abs(p);
                float span = clamp(min(half_base.x, half_base.y) * 0.28, 30.0, 220.0);
                if (corner_dist.x > span || corner_dist.y > span) col.a = 0.0;
                return col;
            }
            if (style_code > 10.5 && style_code < 11.5) {
                vec2 corner_dist = half_base - abs(p);
                float span = clamp(min(half_base.x, half_base.y) * 0.25, 28.0, 200.0);
                if (corner_dist.x > span || corner_dist.y > span) {
                    bool mid_bar = (abs(p.x) < half_base.x * 0.16 && abs(p.y) > half_base.y * 0.5);
                    if (!mid_bar && (band_t < 0.36 || band_t > 0.64)) col.a = 0.0;
                    else col.a *= (mid_bar ? 0.95 : 0.48);
                }
                return col;
            }
            if (style_code > 11.5 && style_code < 12.5) {
                if (band_t < 0.28) col.rgb = mix(col.rgb, vec3(1.0, 1.0, 1.0), 0.35);
                return col;
            }
            if (style_code > 12.5 && style_code < 13.5) {
                if (abs(p.x) < half_base.x * 0.22 && abs(p.y) > half_base.y * 0.5) {
                    col.rgb = mix(col.rgb, vec3(1.0, 1.0, 1.0), 0.35);
                } else if (band_t > 0.35 && band_t < 0.65) {
                    col.a *= 0.4;
                }
                return col;
            }
            if (style_code > 13.5 && style_code < 14.5) {
                vec2 corner_dist = half_base - abs(p);
                float arm = clamp(min(half_base.x, half_base.y) * 0.2, 24.0, 160.0);
                bool in_corner = (corner_dist.x < arm && corner_dist.y < arm);
                bool in_reticle = (abs(p.x) < 24.0 || abs(p.y) < 24.0);
                if (!in_corner && !in_reticle) {
                    if (band_t < 0.32 || band_t > 0.68) col.a = 0.0;
                    else col.a *= 0.45;
                }
                if (abs(p.x) < 4.0 || abs(p.y) < 4.0) {
                    col.rgb = mix(col.rgb, vec3(1.0, 1.0, 1.0), 0.65);
                }
                return col;
            }
            if (style_code > 14.5 && style_code < 15.5) {
                float pitch = max(thickness * 1.8, 18.0);
                float stripe = step(0.5, fract((p.x + p.y) / pitch));
                vec4 c_alt = (use_grad > 0.5 && length(c2.rgb - c1.rgb) > 0.04) ? c2 : vec4(0.08, 0.09, 0.11, c1.a);
                return (stripe > 0.5) ? c1 : c_alt;
            }
            if (style_code > 15.5 && style_code < 16.5) {
                float pitch = max(thickness * 1.8, 18.0);
                float v = fract((p_dist - abs(band_t - 0.5) * thickness * 1.4) / pitch);
                vec4 dark = (use_grad > 0.5 && length(c2.rgb - c1.rgb) > 0.04) ? c2 : vec4(c1.rgb * 0.28, c1.a);
                return (v < 0.52) ? c1 : dark;
            }
            if (style_code > 16.5 && style_code < 17.5) {
                float pitch = max(thickness * 1.4, 16.0);
                float dx = (fract(p_dist / pitch) - 0.5) * 2.0;
                float bump = sqrt(max(0.0, 1.0 - dx * dx));
                if (band_t > (0.45 + bump * 0.55)) col.a = 0.0;
                return col;
            }
            if (style_code > 17.5 && style_code < 18.5) {
                if (band_t > 0.24 && band_t < 0.56) {
                    float pitch = max(thickness * 2.2, 26.0);
                    float fx = abs(fract(p_dist / pitch) - 0.5) * 2.0;
                    float fy = abs((band_t - 0.40) / 0.16);
                    if ((fx + fy) > 0.72) col.a = 0.0;
                } else if (band_t <= 0.24) {
                    col.a *= 0.80;
                }
                return col;
            }
            if (style_code > 18.5 && style_code < 19.5) {
                float pitch = max(thickness * 1.1, 12.0);
                float px = step(0.18, fract(p_dist / pitch));
                col.a *= px;
                return col;
            }
            if (style_code > 19.5 && style_code < 20.5) {
                float hx_norm = max(half_base.x, 1.0);
                float hy_norm = max(half_base.y, 1.0);
                bool on_horiz = (abs(p.y) / hy_norm) >= (abs(p.x) / hx_norm);
                if (!on_horiz) {
                    if (band_t < 0.62) col.a = 0.0;
                    else col.a *= 0.78;
                    return col;
                }
                float pitch = max(thickness * 2.4, 28.0);
                float hx = abs(fract(p_dist / pitch) - 0.5);
                float hy = abs(band_t - 0.5);
                float mx = smoothstep(0.22, 0.28, hx);
                float my = smoothstep(0.24, 0.30, hy);
                float hole_keep = max(mx, my);
                col.a *= hole_keep;
                return col;
            }
            if (style_code > 20.5 && style_code < 21.5) {
                float pitch = max(thickness * 1.65, 16.0);
                float bx = (fract(p_dist / pitch) - 0.5) * pitch;
                float by = (band_t - 0.5) * thickness;
                float br = max(thickness * 0.28, 1.8);
                float bulb = 1.0 - smoothstep(br - 0.8, br + 0.8, length(vec2(bx, by)));
                bool is_rail = (band_t < 0.16 || band_t > 0.84);
                col.rgb = mix(col.rgb, vec3(1.0, 1.0, 1.0), bulb * 0.42);
                col.a *= max(bulb, is_rail ? 0.76 : 0.24);
                return col;
            }
            if (style_code > 21.5 && style_code < 22.5) {
                vec2 corner_dist = half_base - abs(p);
                float span = clamp(min(half_base.x, half_base.y) * 0.24, 24.0, 180.0);
                if (corner_dist.x <= span && corner_dist.y <= span && band_t < 0.48) {
                    return col;
                }
                float tick_pitch = max(thickness * 0.95, 10.0);
                bool in_tick = fract(p_dist / tick_pitch) < 0.28;
                bool major_tick = fract(p_dist / (tick_pitch * 5.0)) < 0.20;
                if (band_t < 0.22) {
                    col.a *= 0.48;
                    return col;
                }
                if (in_tick && band_t <= (major_tick ? 0.96 : 0.58)) {
                    col.a *= (major_tick ? 1.0 : 0.72);
                    return col;
                }
                col.a = 0.0;
                return col;
            }
            if (style_code > 22.5 && style_code < 23.5) {
                float pitch = max(thickness * 2.2, 24.0);
                float u = fract(p_dist / pitch);
                float lane = step(0.5, fract(p_dist / (pitch * 2.0)));
                float target_t = (lane > 0.5) ? 0.72 : 0.28;
                if (u > 0.82) {
                    float k = (u - 0.82) / 0.18;
                    target_t = mix(target_t, (lane > 0.5) ? 0.28 : 0.72, k);
                }
                float d_trace = abs(band_t - target_t);
                float m_trace = 1.0 - smoothstep(0.11, 0.20, d_trace);
                float px_c = (u - 0.25) * pitch;
                float py_c = (band_t - target_t) * thickness;
                float pad_r = max(thickness * 0.24, 2.0);
                float m_pad = 1.0 - smoothstep(pad_r - 0.7, pad_r + 0.7, length(vec2(px_c, py_c)));
                float rail_a = (band_t < 0.16) ? 0.34 : 0.0;
                col.a *= max(max(m_trace, m_pad), rail_a);
                return col;
            }
            if (style_code > 23.5 && style_code < 24.5) {
                bool in_outer = band_t < 0.34;
                bool in_inner = band_t > 0.76;
                vec2 corner_dist = half_base - abs(p);
                float step_span = clamp(min(half_base.x, half_base.y) * 0.22, 24.0, 140.0);
                bool in_corner_step = (corner_dist.x < step_span && corner_dist.y < step_span * 0.38)
                                   || (corner_dist.y < step_span && corner_dist.x < step_span * 0.38)
                                   || (corner_dist.x < step_span * 0.65 && corner_dist.y < step_span * 0.65);
                bool in_keystone = (abs(p.x) < max(thickness * 1.3, 18.0)) || (abs(p.y) < max(thickness * 1.3, 18.0));
                if (!in_outer && !in_inner && !in_corner_step && !in_keystone) {
                    col.a = 0.0;
                }
                return col;
            }
            if (style_code > 24.5 && style_code < 25.5) {
                float pitch = max(thickness * 2.2, 24.0);
                float bx = (fract(p_dist / pitch) - 0.5) * pitch;
                float by = (band_t - 0.5) * thickness;
                float d_r = length(vec2(bx, by));
                float r_halo = max(thickness * 0.32, 2.4);
                float r_stud = max(thickness * 0.18, 1.4);
                float stud_m = 1.0 - smoothstep(r_stud - 0.6, r_stud + 0.6, d_r);
                float groove_m = (1.0 - smoothstep(r_halo - 0.6, r_halo + 0.6, d_r)) * smoothstep(r_stud - 0.4, r_stud + 0.4, d_r);
                col.rgb *= (0.86 + 0.16 * (1.0 - band_t));
                if (band_t < 0.15 || band_t > 0.85) {
                    col.a *= 0.96;
                } else {
                    col.rgb = mix(col.rgb, vec3(1.0, 1.0, 1.0), stud_m * 0.35);
                    col.a *= mix(0.76, 0.28, groove_m);
                }
                return col;
            }
            if (style_code > 25.5 && style_code < 26.5) {
                if (band_t < 0.14 || band_t > 0.86) {
                    col.a *= 0.65;
                    return col;
                }
                float pitch = max(thickness * 2.0, 22.0);
                float ang = (p_dist / pitch) * 6.2831853;
                float w1 = abs(band_t - (0.5 + 0.28 * sin(ang)));
                float w2 = abs(band_t - (0.5 - 0.28 * sin(ang)));
                float s1 = 1.0 - smoothstep(0.14, 0.22, w1);
                float s2 = 1.0 - smoothstep(0.14, 0.22, w2);
                float top_s = (cos(ang) >= 0.0) ? max(s1, s2 * 0.65) : max(s2, s1 * 0.65);
                col.a *= max(0.18, top_s);
                return col;
            }
            if (style_code > 26.5 && style_code < 27.5) {
                float pitch = max(thickness * 1.45, 16.0);
                float tri = abs(fract(p_dist / pitch) - 0.5) * 2.0;
                float target_t = 0.18 + 0.64 * tri;
                float m = 1.0 - smoothstep(0.15, 0.26, abs(band_t - target_t));
                col.a *= m;
                return col;
            }
            if (style_code > 27.5 && style_code < 28.5) {
                float pitch = max(thickness * 2.2, 22.0);
                float wv = 0.5 + 0.30 * sin((p_dist / pitch) * 6.2831853);
                float m = 1.0 - smoothstep(0.16, 0.27, abs(band_t - wv));
                float rail_a = (band_t < 0.12) ? 0.22 : 0.0;
                col.a *= max(m, rail_a);
                return col;
            }
            if (style_code > 28.5 && style_code < 29.5) {
                float j1 = 0.50 + 0.15 * sin(p_dist * 0.17) + 0.08 * cos(p_dist * 0.41);
                float j2 = 0.46 + 0.14 * cos(p_dist * 0.23) + 0.09 * sin(p_dist * 0.37);
                float m1 = 1.0 - smoothstep(0.14, 0.24, abs(band_t - j1));
                float m2 = (1.0 - smoothstep(0.10, 0.20, abs(band_t - j2))) * 0.68;
                col.a *= clamp(max(m1, m2), 0.0, 1.0);
                return col;
            }
            if (style_code > 29.5) {
                float pitch = max(thickness * 2.1, 20.0);
                float f = fract(p_dist / pitch);
                float seg = smoothstep(0.14, 0.18, f) * (1.0 - smoothstep(0.84, 0.88, f));
                float bar_m = (band_t >= 0.08 && band_t <= 0.92) ? seg : 0.0;
                col.a *= max(0.14, bar_m);
                return col;
            }
            return col;
        }

        float ornateOrnamentMask(vec2 p, vec2 half_base, vec4 radii, float band_mid, float thickness) {
            vec2 ap = abs(p);
            float pull = min(radii.x * 0.28, max(band_mid + 10.0, 14.0));
            vec2 anchor = vec2(half_base.x + band_mid - pull * 0.35, half_base.y + band_mid - pull * 0.35);
            vec2 cd = abs(ap - anchor);
            float d_size = clamp(max(thickness * 1.45, 22.0), 14.0, 48.0);
            float d_corner = (cd.x + cd.y) - d_size;

            float fin_len = d_size * 2.2;
            float dx_in = anchor.x - ap.x;
            float d_fin_x = (dx_in >= 0.0 && dx_in <= fin_len) ? (cd.y - d_size * 0.42 * (1.0 - dx_in / fin_len)) : 1000.0;
            float dy_in = anchor.y - ap.y;
            float d_fin_y = (dy_in >= 0.0 && dy_in <= fin_len) ? (cd.x - d_size * 0.42 * (1.0 - dy_in / fin_len)) : 1000.0;

            float md_size = d_size * 0.72;
            float d_tb_mid = (ap.x + abs(ap.y - (half_base.y + band_mid))) - md_size;
            float d_lr_mid = (abs(ap.x - (half_base.x + band_mid)) + ap.y) - md_size;

            float d_orn = min(min(d_corner, min(d_fin_x, d_fin_y)), min(d_tb_mid, d_lr_mid));
            return 1.0 - smoothstep(-0.75, 0.75, d_orn);
        }

        float hash21(vec2 co) {
            vec2 k = vec2(12.9898, 78.233);
            float dt = dot(co, k);
            return fract(sin(dt) * 43758.5453);
        }

        vec4 evalBackgroundFill(vec2 p, vec2 half_base, float a_time) {
            if (bg_mode < 0.5) return vec4(0.0);
            vec2 dir = vec2(sin(bg_angle_rad), -cos(bg_angle_rad));
            vec2 norm_p = p / max(half_base, vec2(1.0, 1.0));
            float proj = clamp(dot(norm_p, dir) * 0.5 + 0.5, 0.0, 1.0);

            if (bg_mode > 1.5 && bg_mode < 2.5) return bg_color1;
            if (bg_mode > 2.5 && bg_mode < 3.5) return mix(bg_color1, bg_color2, proj);
            if (bg_mode > 3.5) {
                float sc = max(1.0, bg_static_scale);
                float s_speed = max(2.0, bg_static_speed);
                float t_stat = floor(a_time * s_speed);
                vec2 px = p + half_base;
                if (bg_static_glitch > 0.01) {
                    float band = floor(px.y / (8.0 * sc));
                    float gh = hash21(vec2(band, t_stat));
                    if (gh > (1.0 - bg_static_glitch * 0.35)) {
                        px.x += (gh - 0.5) * 120.0 * bg_static_glitch;
                    }
                }
                vec2 nc = floor(px / sc);
                vec2 seed = vec2(fract(t_stat * 0.1983), fract(t_stat * 0.3571)) * 1000.0;
                float wn = hash21(nc + seed);
                vec3 snow = vec3(wn, wn, wn);
                if (bg_static_color > 0.5) {
                    snow.g = hash21(nc + seed + vec2(13.1, 7.3));
                    snow.b = hash21(nc + seed + vec2(37.9, 19.4));
                }
                float scan = 0.90 + 0.10 * sin(px.y * 0.95);
                vec3 out_rgb = mix(bg_color1.rgb, snow * scan, clamp(bg_static_noise, 0.0, 1.0));
                return vec4(out_rgb * bg_color1.a, bg_color1.a);
            }

            vec4 card = mix(bg_color1, bg_color2, proj);
            float min_d = min(half_base.x, half_base.y);
            float head_r = min_d * 0.165;
            float d_head = length(p - vec2(0.0, -min_d * 0.15)) - head_r;
            vec2 torso_b = vec2(min_d * 0.28, min_d * 0.21);
            float d_torso = sdRoundedBox(
                p - vec2(0.0, min_d * 0.26),
                torso_b,
                vec4(min_d * 0.19, min_d * 0.19, min_d * 0.05, min_d * 0.05)
            );
            float d_person = min(d_head, d_torso);
            float p_mask = (1.0 - smoothstep(-1.2, 1.2, d_person)) * bg_icon_color.a;
            vec3 person_rgb = mix(card.rgb, bg_icon_color.rgb, p_mask);
            return vec4(person_rgb * card.a, card.a);
        }

        void main() {
            vec2 pixel_pos = v_uv * total_size;
            vec2 center = total_size * 0.5;
            vec2 p = pixel_pos - center;
            vec2 half_base = base_size * 0.5;

            float clip_style = (inner_enabled > 0.5) ? inner_style : outer_style;
            float d_shape = evalShapeSDF(p, half_base, radii, clip_style, inner_enabled, inner_thickness, outer_thickness, 1.0);

            vec2 video_uv = (pixel_pos - pad_xy) / max(base_size, vec2(1.0, 1.0));
            vec4 video_col = vec4(0.0);
            if (video_uv.x >= 0.0 && video_uv.x <= 1.0 && video_uv.y >= 0.0 && video_uv.y <= 1.0) {
                video_col = texture2D(u_tex, clamp(video_uv, 0.0, 1.0));
            }
            float video_mask = 1.0 - smoothstep(-0.75, 0.75, d_shape);
            video_col *= video_mask;

            if (bg_mode > 0.5) {
                vec4 bg_col = evalBackgroundFill(p, half_base, anim_time) * video_mask;
                if (bg_standby > 0.5) {
                    video_col = bg_col;
                } else {
                    video_col = video_col + bg_col * (1.0 - clamp(video_col.a, 0.0, 1.0));
                }
            }

            float total_inner = (inner_enabled > 0.5) ? inner_thickness : 0.0;
            float total_outer = (outer_enabled > 0.5) ? outer_thickness : 0.0;
            float shift = -seam_overlap;
            if (placement_code > 0.5 && placement_code < 1.5) shift = -0.5 * (total_inner + total_outer);
            else if (placement_code > 1.5) shift = -(total_inner + total_outer + inner_gap + outer_gap);

            vec4 border_pm = vec4(0.0);

            float in_start = shift + inner_gap;
            float in_end = in_start + total_inner;
            if (inner_enabled > 0.5 && total_inner > 0.0) {
                float band_mask = smoothstep(in_start - 0.65, in_start + 0.65, d_shape)
                                * (1.0 - smoothstep(in_end - 0.65, in_end + 0.65, d_shape));
                float orn_mask = (inner_style > 17.5 && inner_style < 18.5)
                    ? ornateOrnamentMask(p, half_base, radii, in_start + total_inner * 0.5, total_inner)
                    : 0.0;
                float in_mask = max(band_mask, orn_mask);
                if (in_mask > 0.001) {
                    float band_t = clamp((d_shape - in_start) / max(total_inner, 0.001), 0.0, 1.0);
                    float eff_style = (orn_mask > 0.5) ? 0.0 : inner_style;
                    vec4 ic1 = inner_color1;
                    vec4 ic2 = inner_color2;
                    float i_use_grad = inner_grad;
                    if (inner_pal_mode > 0.5) {
                        float it = computeGradT(p, half_base, inner_angle_rad, inner_grad_perim);
                        ic1 = sampleInnerPalette(it, inner_pal_count, inner_grad_stepped, inner_grad_spread, inner_grad_perim);
                        ic2 = ic1;
                        i_use_grad = 0.0;
                    } else if (inner_grad > 0.5 && (inner_grad_stepped > 0.5 || abs(inner_grad_spread - 1.0) > 0.01 || inner_grad_perim > 0.5)) {
                        float it = computeGradT(p, half_base, inner_angle_rad, inner_grad_perim);
                        float sp = max(0.05, inner_grad_spread);
                        bool wrap = (inner_grad_perim > 0.5) || (sp > 1.001);
                        float u = wrap ? fract(it * sp) : clamp((it - 0.5) * sp + 0.5, 0.0, 0.99999);
                        ic1 = (inner_grad_stepped > 0.5) ? ((u < 0.5) ? inner_color1 : inner_color2) : mix(inner_color1, inner_color2, u);
                        i_use_grad = 0.0;
                    }
                    vec4 ic = evalStyledLayer(p, half_base, band_t, total_inner, eff_style, i_use_grad, ic1, ic2, inner_angle_rad);
                    ic = applyBorderAnimOverlay(ic, p, half_base, anim_type, anim_time, anim_speed, anim_size, anim_dir, anim_color2);
                    float a = clamp(ic.a * in_mask, 0.0, 1.0);
                    border_pm = vec4(ic.rgb * a, a);
                }
            }

            float out_start = in_end + outer_gap;
            float out_end = out_start + total_outer;
            if (outer_enabled > 0.5 && total_outer > 0.0) {
                float band_mask = smoothstep(out_start - 0.65, out_start + 0.65, d_shape)
                                * (1.0 - smoothstep(out_end - 0.65, out_end + 0.65, d_shape));
                float orn_mask = (outer_style > 17.5 && outer_style < 18.5)
                    ? ornateOrnamentMask(p, half_base, radii, out_start + total_outer * 0.5, total_outer)
                    : 0.0;
                float out_mask = max(band_mask, orn_mask);
                if (out_mask > 0.001) {
                    float band_t = clamp((d_shape - out_start) / max(total_outer, 0.001), 0.0, 1.0);
                    float eff_style = (orn_mask > 0.5) ? 0.0 : outer_style;
                    vec4 oc1 = outer_color1;
                    vec4 oc2 = outer_color2;
                    float o_use_grad = outer_grad;
                    if (outer_pal_mode > 0.5 && outer_pal_mode < 1.5) {
                        float ot = computeGradT(p, half_base, outer_angle_rad, inner_grad_perim);
                        oc1 = sampleInnerPalette(ot, inner_pal_count, inner_grad_stepped, inner_grad_spread, inner_grad_perim);
                        oc2 = oc1;
                        o_use_grad = 0.0;
                    } else if (outer_pal_mode >= 1.5) {
                        float ot = computeGradT(p, half_base, outer_angle_rad, outer_grad_perim);
                        oc1 = sampleOuterPalette(ot, outer_pal_count, outer_grad_stepped, outer_grad_spread, outer_grad_perim);
                        oc2 = oc1;
                        o_use_grad = 0.0;
                    } else if (outer_grad > 0.5 && (outer_grad_stepped > 0.5 || abs(outer_grad_spread - 1.0) > 0.01 || outer_grad_perim > 0.5)) {
                        float ot = computeGradT(p, half_base, outer_angle_rad, outer_grad_perim);
                        float sp = max(0.05, outer_grad_spread);
                        bool wrap = (outer_grad_perim > 0.5) || (sp > 1.001);
                        float u = wrap ? fract(ot * sp) : clamp((ot - 0.5) * sp + 0.5, 0.0, 0.99999);
                        oc1 = (outer_grad_stepped > 0.5) ? ((u < 0.5) ? outer_color1 : outer_color2) : mix(outer_color1, outer_color2, u);
                        o_use_grad = 0.0;
                    }
                    vec4 oc = evalStyledLayer(p, half_base, band_t, total_outer, eff_style, o_use_grad, oc1, oc2, outer_angle_rad);
                    oc = applyBorderAnimOverlay(oc, p, half_base, anim_type, anim_time, anim_speed, anim_size, anim_dir, anim_color2);
                    float oa = clamp(oc.a * out_mask, 0.0, 1.0);
                    vec4 oc_pm = vec4(oc.rgb * oa, oa);
                    border_pm = oc_pm + border_pm * (1.0 - oa);
                }
            }

            float glow_edge = (outer_enabled > 0.5 && total_outer > 0.0) ? out_end : in_end;
            float shadow_edge = (outer_enabled > 0.5 && total_outer > 0.0)
                ? out_end
                : ((inner_enabled > 0.5 && total_inner > 0.0) ? in_end : 0.0);
            float inset_edge = (inner_enabled > 0.5 && total_inner > 0.0)
                ? min(0.0, in_start)
                : ((outer_enabled > 0.5 && total_outer > 0.0) ? min(0.0, out_start) : 0.0);

            if (shadow_enabled > 0.5 && shadow_mode >= 2.5 && d_shape <= inset_edge + 0.75) {
                float sharp_in = (shadow_blur < 0.75) ? 1.0 : 0.0;
                float d_in_sh = evalShapeSDF(p - shadow_offset, half_base, radii, clip_style, inner_enabled, inner_thickness, outer_thickness, sharp_in) - (inset_edge - shadow_spread);
                float sa_in = evalSoftShadowAlpha(-d_in_sh, shadow_blur);
                float sh_ia = clamp(shadow_color.a * sa_in, 0.0, 1.0) * video_mask;
                if (shadow_multiply > 0.5) {
                    video_col.rgb *= mix(vec3(1.0), shadow_color.rgb, sh_ia);
                } else {
                    vec4 is_pm = vec4(shadow_color.rgb * sh_ia, sh_ia);
                    video_col = is_pm + video_col * (1.0 - sh_ia);
                }
            }

            vec4 shadow_pm = vec4(0.0);
            if (shadow_enabled > 0.5 && shadow_mode < 2.5 && placement_code < 1.5) {
                float edge = shadow_edge + shadow_spread;
                float sa_out = 0.0;
                if (shadow_mode > 1.5) {
                    float d_c = evalShapeSDF(p - shadow_offset * 0.35, half_base, radii, clip_style, inner_enabled, inner_thickness, outer_thickness, 0.0);
                    float d_a = evalShapeSDF(p - shadow_offset, half_base, radii, clip_style, inner_enabled, inner_thickness, outer_thickness, 0.0);
                    float c_a = evalSoftShadowAlpha(d_c - edge, max(2.0, shadow_blur * 0.28));
                    float a_a = evalSoftShadowAlpha(d_a - edge, shadow_blur);
                    sa_out = clamp(max(c_a * 0.65, a_a * 0.75) + 0.2 * c_a * a_a, 0.0, 1.0);
                } else {
                    float is_hard = (shadow_mode > 0.5 && shadow_mode < 1.5) ? 1.0 : 0.0;
                    float eff_blur = (is_hard > 0.5) ? 0.0 : shadow_blur;
                    float sharp_out = (eff_blur < 0.75) ? 1.0 : 0.0;
                    float d_sh = evalShapeSDF(p - shadow_offset, half_base, radii, clip_style, inner_enabled, inner_thickness, outer_thickness, sharp_out);
                    sa_out = evalSoftShadowAlpha(d_sh - edge, eff_blur);
                }
                float sh_a = clamp(shadow_color.a * sa_out, 0.0, 1.0) * (1.0 - video_mask);
                shadow_pm = vec4(shadow_color.rgb * sh_a, sh_a);
            }

            vec4 glow_pm = vec4(0.0);
            if (glow_enabled > 0.5 && glow_blur > 0.5) {
                vec4 g_col = glow_color;
                if (glow_pal_mode > 0.5 && glow_pal_mode < 1.5) {
                    float gt = computeGradT(p, half_base, glow_angle_rad, inner_grad_perim);
                    g_col = sampleInnerPalette(gt, inner_pal_count, inner_grad_stepped, inner_grad_spread, inner_grad_perim);
                } else if (glow_pal_mode >= 1.5) {
                    float gt = computeGradT(p, half_base, glow_angle_rad, glow_grad_perim);
                    g_col = sampleGlowPalette(gt, glow_pal_count, glow_grad_stepped, glow_grad_spread, glow_grad_perim);
                }
                float pulse_depth = clamp(anim_size / 100.0, 0.05, 1.0);
                float pulse = 1.0;
                if (anim_type > 5.5 && anim_type < 6.5) {
                    pulse = mix(1.0 - pulse_depth, 1.0, 0.5 + 0.5 * sin(anim_time / max(anim_speed, 0.25) * 6.2831853));
                } else if (anim_type > 14.5 && anim_type < 15.5) {
                    float hf = fract(anim_time / max(anim_speed, 0.25));
                    float hb = clamp(max(exp(-pow((hf - 0.14) / 0.055, 2.0)), 0.75 * exp(-pow((hf - 0.30) / 0.065, 2.0))), 0.0, 1.0);
                    pulse = mix(1.0 - pulse_depth, 1.0, hb);
                }
                if (glow_inner > 0.5 && d_shape < in_start) {
                    float gd_in = max(0.0, in_start - d_shape);
                    float ga = exp(-gd_in / max(glow_blur * 0.45, 1.0)) * 0.65 * pulse;
                    ga *= (1.0 - smoothstep(glow_blur * 1.4, glow_blur * 1.9, gd_in));
                    float a = clamp(g_col.a * ga, 0.0, 1.0);
                    glow_pm = vec4(g_col.rgb * a, a);
                } else if (glow_inner < 0.5 && placement_code < 1.5 && d_shape > glow_edge - 0.5) {
                    float gd_out = max(0.0, d_shape - glow_edge);
                    float ga = exp(-gd_out / max(glow_blur * 0.45, 1.0)) * 0.75 * pulse;
                    ga *= (1.0 - smoothstep(glow_blur * 1.4, glow_blur * 1.9, gd_out));
                    if (glow_neon > 0.5) {
                        float core = exp(-gd_out / max(glow_blur * 0.14, 1.0));
                        float a = clamp(g_col.a * max(ga, core), 0.0, 1.0);
                        vec3 neon_rgb = mix(g_col.rgb, vec3(1.0), core * 0.65);
                        glow_pm = vec4(neon_rgb * a, a);
                    } else {
                        float a = clamp(g_col.a * ga, 0.0, 1.0);
                        glow_pm = vec4(g_col.rgb * a, a);
                    }
                }
            }

            vec4 result = video_col;
            if (glow_inner > 0.5) result = glow_pm + result * (1.0 - glow_pm.a * 0.35);
            else result = result + glow_pm * (1.0 - result.a);
            result = result + shadow_pm * (1.0 - clamp(result.a, 0.0, 1.0));
            vec4 icon_pm = vec4(0.0);
            if (icons_enabled > 0.5 && icons_has_tex > 0.5) {
                float icon_only_d = (placement_code < 0.5) ? (icons_size * 0.5) : ((placement_code < 1.5) ? 0.0 : (-icons_size * 0.5));
                float icon_center_d = (inner_enabled > 0.5 && total_inner > 0.0) ? (in_start + total_inner * 0.5) : icon_only_d;
                icon_pm = evalIconBorder(p, half_base, radii, d_shape, icon_center_d);
                if (icons_apply_anim > 0.5 && anim_type > 0.5 && icon_pm.a > 0.001 && icons_blend < 5.5) {
                    vec4 icon_col = vec4(icon_pm.rgb / icon_pm.a, icon_pm.a);
                    icon_col = applyBorderAnimOverlay(icon_col, p, half_base, anim_type, anim_time, anim_speed, anim_size, anim_dir, anim_color2);
                    float ia = clamp(icon_col.a, 0.0, 1.0);
                    icon_pm = vec4(icon_col.rgb * ia, ia);
                }
                if (icons_blend > 5.5) {
                    border_pm = compositeIconOver(border_pm, icon_pm, icons_blend);
                }
            }
            result = border_pm + result * (1.0 - border_pm.a);
            if (icon_pm.a > 0.001 && icons_blend <= 5.5) {
                result = compositeIconOver(result, icon_pm, icons_blend);
            }

            if (show_guides > 0.5) {
                float d_rect = max(abs(p.x) - half_base.x, abs(p.y) - half_base.y);
                if (abs(d_rect) < 1.2) {
                    float dash = step(0.5, fract((p.x + p.y) / 14.0));
                    if (dash > 0.5) result = mix(result, vec4(0.35, 0.65, 1.0, 1.0), 0.55);
                }
            }

            gl_FragColor = result;
        }
    `;

    let glCtx = null;
    let glProg = null;
    let glTex = null;
    let glIconTex = null;
    let glIconHasTex = false;
    let iconAtlasDirty = false;
    let lastIconAtlasDataUrl = '';
    let lastIconAtlasSig = '';
    let glUniforms = null;
    let glLastBgMode = '';
    let previewDirty = true;
    let lastDimsText = '';
    let lastAutoPillText = '';
    let lastAnimDrawMs = 0;
    let hasSyncedObsOnce = false;

    function createMockSourceCanvas(mode) {
        const c = document.createElement('canvas');
        c.width = 640;
        c.height = 360;
        const ctx = c.getContext('2d');
        if (mode === 'transparent') {
            ctx.clearRect(0, 0, c.width, c.height);
            ctx.fillStyle = 'rgba(255,255,255,0.65)';
            ctx.font = '600 15px -apple-system, BlinkMacSystemFont, sans-serif';
            ctx.fillText('TRANSPARENT ALPHA CUTOUT', 20, 34);
            return c;
        }
        const grad = ctx.createLinearGradient(0, 0, c.width, c.height);
        if (mode === 'cam') {
            grad.addColorStop(0, '#1f2d42');
            grad.addColorStop(0.55, '#2b3e58');
            grad.addColorStop(1, '#182230');
        } else if (mode === 'game') {
            grad.addColorStop(0, '#1a1230');
            grad.addColorStop(0.5, '#3b1f4a');
            grad.addColorStop(1, '#0f2738');
        } else {
            grad.addColorStop(0, '#11161d');
            grad.addColorStop(1, '#11161d');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, c.width, c.height);

        if (mode === 'cam') {
            ctx.fillStyle = 'rgba(255,255,255,0.09)';
            ctx.beginPath();
            ctx.arc(c.width * 0.5, c.height * 0.38, 48, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.ellipse(c.width * 0.5, c.height * 0.80, 92, 76, 0, Math.PI, Math.PI * 2);
            ctx.fill();
        } else if (mode === 'game') {
            ctx.strokeStyle = 'rgba(88,166,255,0.22)';
            ctx.lineWidth = 2;
            for (let i = 1; i < 6; i++) {
                ctx.beginPath();
                ctx.moveTo(0, (c.height * i) / 6);
                ctx.lineTo(c.width, (c.height * i) / 6);
                ctx.stroke();
            }
        }
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.font = '600 16px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.fillText(mode === 'cam' ? 'OBS SOURCE (16:9)' : (mode === 'game' ? 'GAMEPLAY CAPTURE' : 'SOURCE FRAME'), 20, 34);
        return c;
    }

    function ensureWebGL(canvas) {
        if (glCtx) return true;
        const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true });
        if (!gl) return false;

        const compile = (type, src) => {
            const sh = gl.createShader(type);
            gl.shaderSource(sh, src);
            gl.compileShader(sh);
            if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
                console.error('[ObsBorders WebGL]', gl.getShaderInfoLog(sh));
                return null;
            }
            return sh;
        };

        const vs = compile(gl.VERTEX_SHADER, VERT_GLSL);
        const fs = compile(gl.FRAGMENT_SHADER, FRAG_GLSL);
        if (!vs || !fs) return false;

        const prog = gl.createProgram();
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
            console.error('[ObsBorders WebGL Link]', gl.getProgramInfoLog(prog));
            return false;
        }
        gl.useProgram(prog);

        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        const loc = gl.getAttribLocation(prog, 'a_pos');
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

        const names = [
            'u_tex', 'base_size', 'total_size', 'pad_xy', 'radii', 'seam_overlap', 'placement_code',
            'inner_enabled', 'inner_style', 'inner_grad', 'inner_thickness', 'inner_gap',
            'inner_color1', 'inner_color2', 'inner_angle_rad',
            'outer_enabled', 'outer_style', 'outer_grad', 'outer_thickness', 'outer_gap',
            'outer_color1', 'outer_color2', 'outer_angle_rad',
            'glow_enabled', 'glow_color', 'glow_blur', 'glow_neon', 'glow_inner',
            'shadow_enabled', 'shadow_mode', 'shadow_color', 'shadow_offset', 'shadow_blur', 'shadow_spread', 'shadow_multiply',
            'anim_type', 'anim_time', 'anim_speed', 'anim_size', 'anim_dir', 'anim_color2',
            'bg_mode', 'bg_standby', 'bg_color1', 'bg_color2', 'bg_angle_rad', 'bg_icon_color',
            'bg_static_noise', 'bg_static_scale', 'bg_static_speed', 'bg_static_color', 'bg_static_glitch',
            'inner_pal_mode', 'inner_pal_count', 'inner_grad_stepped', 'inner_grad_spread', 'inner_grad_perim',
            'in_pal0', 'in_pal1', 'in_pal2', 'in_pal3', 'in_pal4', 'in_pal5', 'in_pal6', 'in_pal7',
            'outer_pal_mode', 'outer_pal_count', 'outer_grad_stepped', 'outer_grad_spread', 'outer_grad_perim',
            'out_pal0', 'out_pal1', 'out_pal2', 'out_pal3', 'out_pal4', 'out_pal5', 'out_pal6', 'out_pal7',
            'glow_pal_mode', 'glow_pal_count', 'glow_grad_stepped', 'glow_grad_spread', 'glow_grad_perim', 'glow_angle_rad',
            'glow_pal0', 'glow_pal1', 'glow_pal2', 'glow_pal3', 'glow_pal4', 'glow_pal5', 'glow_pal6', 'glow_pal7',
            'icon_atlas', 'icons_enabled', 'icons_has_tex', 'icons_count', 'icons_size', 'icons_spacing',
            'icons_offset', 'icons_rot_rad', 'icons_follow_edge', 'icons_speed', 'icons_color_mode', 'icons_pal_count', 'icons_grad_stepped', 'icons_grad_spread', 'icons_blend', 'icons_layout', 'icons_corner_scale', 'icons_corner_orient', 'icons_corner_rot_rad', 'icons_corner_motion', 'icons_corner_tuck', 'icons_desaturate', 'icons_corner_slots', 'icons_edge_slots0', 'icons_edge_slots1', 'icons_edge_count', 'icons_motion', 'icons_motion_speed', 'icons_motion_amount', 'icons_apply_anim', 'icons_opacity',
            'icon_col0', 'icon_col1', 'icon_col2', 'icon_col3', 'icon_col4', 'icon_col5', 'icon_col6', 'icon_col7',
            'show_guides'
        ];
        glUniforms = {};
        names.forEach(n => { glUniforms[n] = gl.getUniformLocation(prog, n); });

        glTex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, glTex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

        glCtx = gl;
        glProg = prog;
        return true;
    }

    function drawPreviewFrame(nowMs) {
        const canvas = document.getElementById('ob-preview-canvas');
        if (!canvas || !workingProfile) return;
        const needFullUpload = previewDirty || !glCtx;
        if (!ensureWebGL(canvas)) return;
        const gl = glCtx;
        gl.useProgram(glProg);
        const u = glUniforms;

        if (!needFullUpload) {
            const elapsedMs = previewPaused ? pausedElapsedMs : Math.max(0, nowMs - animOriginMs);
            gl.uniform1f(u.anim_time, elapsedMs / 1000);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
            return;
        }
        previewDirty = false;
        const p = workingProfile;

        const refW = Math.max(64, Number(p.baseWidth) || 1920);
        const refH = Math.max(64, Number(p.baseHeight) || 1080);
        const testVal = document.getElementById('ob-preview-test-size')?.value || 'ref';
        let baseW = refW;
        let baseH = refH;
        if (testVal !== 'ref' && testVal.includes('x')) {
            const [tw, th] = testVal.split('x').map(Number);
            if (tw > 0 && th > 0) {
                baseW = tw;
                baseH = th;
            }
        }
        const autoScaleOn = p.autoScale !== false;
        const sizeScale = autoScaleOn
            ? Math.max(0.25, Math.min(4.0, Math.min(baseW, baseH) / Math.max(1, Math.min(refW, refH))))
            : 1.0;

        const placement = normalizePlacement(p.placement);
        const placementCode = placement === 'outside' ? 0 : (placement === 'center' ? 1 : 2);

        const rawInT = p.inner?.enabled ? resolveNum(p.inner.thickness, 12, 0, 200) : 0;
        const rawInGap = resolveNum(p.inner?.gap, 0, 0, 100);
        const rawOutT = p.outer?.enabled ? resolveNum(p.outer.thickness, 2, 0, 200) : 0;
        const rawOutGap = resolveNum(p.outer?.gap, 0, 0, 100);
        const rawGlowBlur = p.glow?.enabled ? resolveNum(p.glow.blur, 16, 0, 120) : 0;
        const shMode = SHADOW_MODE_MAP[p.shadow?.mode] !== undefined ? p.shadow.mode : 'soft';
        const rawShOffX = p.shadow?.enabled ? resolveNum(p.shadow.offsetX, 10, -150, 150) : 0;
        const rawShOffY = p.shadow?.enabled ? resolveNum(p.shadow.offsetY, 14, -150, 150) : 0;
        const rawShBlur = p.shadow?.enabled ? resolveNum(p.shadow.blur, 24, 0, 120) : 0;
        const rawShSpread = p.shadow?.enabled ? resolveNum(p.shadow.spread, 0, -40, 80) : 0;
        const rawSeamOverlap = Number(p.seamOverlap) || 0;

        const inT = rawInT * sizeScale;
        const inGap = rawInGap * sizeScale;
        const outT = rawOutT * sizeScale;
        const outGap = rawOutGap * sizeScale;
        const glowBlur = rawGlowBlur * sizeScale;
        const shOffX = rawShOffX * sizeScale;
        const shOffY = rawShOffY * sizeScale;
        const shBlur = rawShBlur * sizeScale;
        const shSpread = rawShSpread * sizeScale;
        const seamOverlap = rawSeamOverlap * sizeScale;

        const autoPadOn = p.autoPad !== false;
        const manualPad = resolveNum(p.pad, 48, 0, 400);
        const extraPad = resolveNum(p.extraPad, 0, 0, 200);
        const inStyle = normalizeStyleAlias(p.inner?.style);
        const outStyle = normalizeStyleAlias(p.outer?.style);

        let refPad = 0;
        if (typeof SHARED.computeAutoBorderPad === 'function') {
            refPad = SHARED.computeAutoBorderPad({
                placement,
                autoPad: autoPadOn,
                pad: manualPad,
                extraPad,
                seamOverlap: rawSeamOverlap,
                inner: { enabled: Boolean(p.inner?.enabled), style: inStyle, thickness: rawInT, gap: rawInGap },
                outer: { enabled: Boolean(p.outer?.enabled), style: outStyle, thickness: rawOutT, gap: rawOutGap },
                glow: { enabled: Boolean(p.glow?.enabled), inner: Boolean(p.glow?.inner), blur: rawGlowBlur },
                icons: { enabled: Boolean(p.icons?.enabled), size: Number(p.icons?.size ?? 28) || 28, offset: Number(p.icons?.offset ?? 0) || 0, layout: p.icons?.layout || 'perimeter', cornerScale: Number(p.icons?.cornerScale ?? 1) || 1, motion: p.icons?.motion || 'none' },
                shadow: { enabled: Boolean(p.shadow?.enabled), mode: shMode, offsetX: rawShOffX, offsetY: rawShOffY, blur: rawShBlur, spread: rawShSpread }
            });
        } else if (placementCode !== 2) {
            refPad = manualPad;
        }
        const pad = placementCode === 2 ? 0 : Math.ceil(refPad * sizeScale);
        const totalW = baseW + pad * 2;
        const totalH = baseH + pad * 2;

        const nextPillText = placementCode === 2 ? 'Inside: 0px' : `Auto: ${refPad}px`;
        if (nextPillText !== lastAutoPillText) {
            const autoPill = document.getElementById('ob-auto-pad-pill');
            if (autoPill) autoPill.textContent = nextPillText;
            lastAutoPillText = nextPillText;
        }

        const scaleNote = autoScaleOn ? ` • Scale: ${sizeScale.toFixed(2)}×` : ' • Fixed px (1.00×)';
        const nextDimsText = pad > 0
            ? `Source: ${baseW}×${baseH} → Expanded: ${totalW}×${totalH} (+${pad}px pad)${scaleNote}`
            : `Source: ${baseW}×${baseH} (${placementCode === 2 ? '0px expansion — Inside mode' : '0px expansion'})${scaleNote}`;
        if (nextDimsText !== lastDimsText) {
            const dimsEl = document.getElementById('ob-preview-dims');
            if (dimsEl) dimsEl.textContent = nextDimsText;
            lastDimsText = nextDimsText;
        }

        if (glLastBgMode !== previewBg) {
            glLastBgMode = previewBg;
            const srcCanvas = createMockSourceCanvas(previewBg);
            gl.bindTexture(gl.TEXTURE_2D, glTex);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, srcCanvas);
        }

        // Fit expanded aspect cleanly inside 16:9 canvas with viewport centering
        const cw = canvas.width;
        const ch = canvas.height;
        const scale = Math.min(cw / totalW, ch / totalH);
        const vw = Math.round(totalW * scale);
        const vh = Math.round(totalH * scale);
        const vx = Math.floor((cw - vw) / 2);
        const vy = Math.floor((ch - vh) / 2);
        gl.viewport(vx, vy, vw, vh);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);

        const uniR = resolveNum(p.radius, 20, 0, 500);
        const radii = (p.perCornerRadius
            ? [resolveNum(p.radiusTL, uniR, 0, 500), resolveNum(p.radiusTR, uniR, 0, 500), resolveNum(p.radiusBR, uniR, 0, 500), resolveNum(p.radiusBL, uniR, 0, 500)]
            : [uniR, uniR, uniR, uniR]
        ).map(v => v * sizeScale);

        gl.uniform1i(u.u_tex, 0);
        gl.uniform2f(u.base_size, baseW, baseH);
        gl.uniform2f(u.total_size, totalW, totalH);
        gl.uniform2f(u.pad_xy, pad, pad);
        gl.uniform4f(u.radii, radii[0], radii[1], radii[2], radii[3]);
        gl.uniform1f(u.seam_overlap, seamOverlap);
        gl.uniform1f(u.placement_code, placementCode);

        const inC1 = hexToRgbaFloats(resolveColor(p.inner?.color1, '#FFFFFFFF'));
        const inC2 = hexToRgbaFloats(resolveColor(p.inner?.color2, '#999999FF'));
        const outC1 = hexToRgbaFloats(resolveColor(p.outer?.color1, '#99A443FF'));
        const outC2 = hexToRgbaFloats(resolveColor(p.outer?.color2, '#026E54FF'));
        const glC = hexToRgbaFloats(resolveColor(p.glow?.color, '#38BDF8FF'));
        const shC = hexToRgbaFloats(resolveColor(p.shadow?.color, '#000000B3'));
        const animType = normalizeAnimAlias(p.animation?.type || 'none');
        const animC2 = hexToRgbaFloats(resolveColor(p.animation?.color2, '#FFFFFFFF'));
        const animDir = p.animation?.direction === 'ccw' ? -1 : (p.animation?.direction === 'alternate' ? 2 : 1);

        gl.uniform1f(u.inner_enabled, p.inner?.enabled ? 1 : 0);
        gl.uniform1f(u.inner_style, STYLE_CODE_MAP[inStyle] ?? 0);
        gl.uniform1f(u.inner_grad, p.inner?.gradient ? 1 : 0);
        gl.uniform1f(u.inner_thickness, inT);
        gl.uniform1f(u.inner_gap, inGap);
        gl.uniform4f(u.inner_color1, inC1[0], inC1[1], inC1[2], inC1[3]);
        gl.uniform4f(u.inner_color2, inC2[0], inC2[1], inC2[2], inC2[3]);
        gl.uniform1f(u.inner_angle_rad, (resolveNum(p.inner?.angle, 180, -360, 360) * Math.PI) / 180);

        gl.uniform1f(u.outer_enabled, p.outer?.enabled ? 1 : 0);
        gl.uniform1f(u.outer_style, STYLE_CODE_MAP[outStyle] ?? 0);
        gl.uniform1f(u.outer_grad, p.outer?.gradient ? 1 : 0);
        gl.uniform1f(u.outer_thickness, outT);
        gl.uniform1f(u.outer_gap, outGap);
        gl.uniform4f(u.outer_color1, outC1[0], outC1[1], outC1[2], outC1[3]);
        gl.uniform4f(u.outer_color2, outC2[0], outC2[1], outC2[2], outC2[3]);
        gl.uniform1f(u.outer_angle_rad, (resolveNum(p.outer?.angle, 180, -360, 360) * Math.PI) / 180);

        gl.uniform1f(u.glow_enabled, p.glow?.enabled ? 1 : 0);
        gl.uniform4f(u.glow_color, glC[0], glC[1], glC[2], glC[3]);
        gl.uniform1f(u.glow_blur, glowBlur);
        gl.uniform1f(u.glow_neon, p.glow?.neon ? 1 : 0);
        gl.uniform1f(u.glow_inner, p.glow?.inner ? 1 : 0);

        gl.uniform1f(u.shadow_enabled, p.shadow?.enabled ? 1 : 0);
        gl.uniform1f(u.shadow_mode, SHADOW_MODE_MAP[shMode] ?? 0);
        gl.uniform4f(u.shadow_color, shC[0], shC[1], shC[2], shC[3]);
        gl.uniform2f(u.shadow_offset, shOffX, shOffY);
        gl.uniform1f(u.shadow_blur, shBlur);
        gl.uniform1f(u.shadow_spread, shSpread);
        gl.uniform1f(u.shadow_multiply, p.shadow?.multiply !== false ? 1 : 0);

        gl.uniform1f(u.anim_type, ANIM_CODE_MAP[animType] ?? 0);
        const elapsedMs = previewPaused ? pausedElapsedMs : Math.max(0, nowMs - animOriginMs);
        gl.uniform1f(u.anim_time, elapsedMs / 1000);
        gl.uniform1f(u.anim_speed, resolveNum(p.animation?.speed, 4, 0.25, 600));
        gl.uniform1f(u.anim_size, resolveNum(p.animation?.size, 35, 5, 100));
        gl.uniform1f(u.anim_dir, animDir);
        gl.uniform4f(u.anim_color2, animC2[0], animC2[1], animC2[2], animC2[3]);

        const bg = p.background || {};
        const bgModeCode = BACKGROUND_MODE_MAP[bg.mode || 'none'] ?? 0;
        const bgC1 = hexToRgbaFloats(resolveColor(bg.color1, '#16202FFF'));
        const bgC2 = hexToRgbaFloats(resolveColor(bg.color2, '#0B101BFF'));
        const bgIconC = hexToRgbaFloats(resolveColor(bg.iconColor, '#64748BFF'));
        gl.uniform1f(u.bg_mode, bgModeCode);
        gl.uniform1f(u.bg_standby, bg.standby ? 1 : 0);
        gl.uniform4f(u.bg_color1, bgC1[0], bgC1[1], bgC1[2], bgC1[3]);
        gl.uniform4f(u.bg_color2, bgC2[0], bgC2[1], bgC2[2], bgC2[3]);
        gl.uniform1f(u.bg_angle_rad, (Number(bg.angle ?? 135) * Math.PI) / 180);
        gl.uniform4f(u.bg_icon_color, bgIconC[0], bgIconC[1], bgIconC[2], bgIconC[3]);
        gl.uniform1f(u.bg_static_noise, Math.max(0, Math.min(100, Number(bg.staticNoise ?? 75))) / 100);
        gl.uniform1f(u.bg_static_scale, Math.max(1, Math.min(128, Number(bg.staticScale ?? 3))));
        gl.uniform1f(u.bg_static_speed, Math.max(4, Math.min(30, Number(bg.staticSpeed ?? 16))));
        gl.uniform1f(u.bg_static_color, bg.staticColor ? 1 : 0);
        gl.uniform1f(u.bg_static_glitch, Math.max(0, Math.min(100, Number(bg.staticGlitch ?? 35))) / 100);

        // Multi-stop Palettes (Inner 8-stop, Outer 4-stop/inherit, Glow 4-stop/inherit)
        const getPalRgba = (layerObj, fallbackC, maxN) => {
            const pals = studioState?.palettes || {};
            const pName = layerObj?.palette;
            const srcArr = (pName && pName !== 'custom' && pals[pName])
                ? pals[pName]
                : (Array.isArray(layerObj?.paletteColors) && layerObj.paletteColors.length >= 2 ? layerObj.paletteColors : [fallbackC, fallbackC]);
            return srcArr.slice(0, maxN).map(c => hexToRgbaFloats(resolveColor(c, '#FFFFFFFF'), [1, 1, 1, 1]));
        };
        const inPal = p.inner?.paletteMode === 'palette'
            ? getPalRgba(p.inner, '#FFFFFFFF', 8)
            : [inC1, p.inner?.gradient ? inC2 : inC1];
        gl.uniform1f(u.inner_pal_mode, p.inner?.paletteMode === 'palette' ? 1 : 0);
        gl.uniform1f(u.inner_pal_count, Math.max(2, inPal.length));
        gl.uniform1f(u.inner_grad_stepped, p.inner?.gradientMode === 'stepped' ? 1 : 0);
        gl.uniform1f(u.inner_grad_spread, Math.max(0.25, Math.min(64, Number(p.inner?.gradientSpread ?? 1) || 1)));
        gl.uniform1f(u.inner_grad_perim, p.inner?.gradientMapping === 'perimeter' ? 1 : 0);
        for (let i = 0; i < 8; i++) {
            const c = inPal[i] || inPal[inPal.length - 1] || inC1;
            gl.uniform4f(u[`in_pal${i}`], c[0], c[1], c[2], c[3]);
        }

        const outPal = getPalRgba(p.outer, '#FFFFFFFF', 8);
        const outPalMode = p.outer?.paletteMode === 'inherit' ? 1 : (p.outer?.paletteMode === 'palette' ? 2 : 0);
        gl.uniform1f(u.outer_pal_mode, outPalMode);
        gl.uniform1f(u.outer_pal_count, Math.max(2, outPal.length));
        gl.uniform1f(u.outer_grad_stepped, p.outer?.gradientMode === 'stepped' ? 1 : 0);
        gl.uniform1f(u.outer_grad_spread, Math.max(0.25, Math.min(64, Number(p.outer?.gradientSpread ?? 1) || 1)));
        gl.uniform1f(u.outer_grad_perim, p.outer?.gradientMapping === 'perimeter' ? 1 : 0);
        for (let i = 0; i < 8; i++) {
            const c = outPal[i] || outPal[outPal.length - 1] || outC1;
            gl.uniform4f(u[`out_pal${i}`], c[0], c[1], c[2], c[3]);
        }

        const glPal = getPalRgba(p.glow, '#38BDF8FF', 8);
        const glPalMode = p.glow?.paletteMode === 'inherit' ? 1 : (p.glow?.paletteMode === 'palette' ? 2 : 0);
        gl.uniform1f(u.glow_pal_mode, glPalMode);
        gl.uniform1f(u.glow_pal_count, Math.max(2, glPal.length));
        gl.uniform1f(u.glow_grad_stepped, p.glow?.gradientMode === 'stepped' ? 1 : 0);
        gl.uniform1f(u.glow_grad_spread, Math.max(0.25, Math.min(64, Number(p.glow?.gradientSpread ?? 1) || 1)));
        gl.uniform1f(u.glow_grad_perim, p.glow?.gradientMapping === 'linear' ? 0 : 1);
        gl.uniform1f(u.glow_angle_rad, (Number(p.glow?.angle ?? 180) || 180) * Math.PI / 180);
        for (let i = 0; i < 8; i++) {
            const c = glPal[i] || glPal[glPal.length - 1] || glC;
            gl.uniform4f(u[`glow_pal${i}`], c[0], c[1], c[2], c[3]);
        }

        // Font Awesome Perimeter Icon Border
        const ic = p.icons || {};
        const icOn = Boolean(ic.enabled) && Array.isArray(ic.items) && ic.items.length > 0;
        gl.uniform1f(u.icons_enabled, icOn ? 1 : 0);
        gl.uniform1f(u.icons_has_tex, (icOn && glIconHasTex && glIconTex) ? 1 : 0);
        if (icOn && glIconHasTex && glIconTex) {
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, glIconTex);
            gl.uniform1i(u.icon_atlas, 1);
            gl.activeTexture(gl.TEXTURE0);
        }
        gl.uniform1f(u.icons_count, Math.max(1, (ic.items || []).length));
        gl.uniform1f(u.icons_size, (Number(ic.size ?? 28) || 28) * sizeScale);
        gl.uniform1f(u.icons_spacing, (Number(ic.spacing ?? 16) || 0) * sizeScale);
        gl.uniform1f(u.icons_offset, (Number(ic.offset ?? 0) || 0) * sizeScale);
        gl.uniform1f(u.icons_rot_rad, (Number(ic.rotation ?? 0) || 0) * Math.PI / 180);
        gl.uniform1f(u.icons_follow_edge, ic.followEdge !== false ? 1 : 0);
        gl.uniform1f(u.icons_speed, Number(ic.speed ?? 0) || 0);
        const iconBlendMap = { normal: 0, add: 1, screen: 2, multiply: 3, overlay: 4, 'soft-light': 5, punchout: 6 };
        const icGradModeMap = { smooth: 0, stepped: 1, 'per-icon-order': 2, 'per-icon-random': 3 };
        const icColorModeCode = ic.colorMode === 'custom-palette' ? 2 : (ic.colorMode === 'palette' ? 1 : 0);
        const icPal = getPalRgba(ic, '#38BDF8FF', 8);
        gl.uniform1f(u.icons_color_mode, icColorModeCode);
        gl.uniform1f(u.icons_pal_count, Math.max(2, icPal.length));
        gl.uniform1f(u.icons_grad_stepped, icGradModeMap[ic.gradientMode] ?? 0);
        gl.uniform1f(u.icons_grad_spread, Math.max(0.25, Math.min(64, Number(ic.gradientSpread ?? 1) || 1)));
        const iconMotionMap = { none: 0, wobble: 1, bounce: 2, spin: 3, bob: 4, twinkle: 5 };
        const iconLayoutMap = { perimeter: 0, corners: 1, 'corners-edges': 2 };
        const iconCornerOrientMap = { upright: 0, outward: 1, inward: 2 };
        const iconCornerMotionMap = { synced: 0, staggered: 1, stationary: 2 };
        gl.uniform1f(u.icons_blend, iconBlendMap[ic.blendMode] ?? 0);
        gl.uniform1f(u.icons_layout, iconLayoutMap[ic.layout] ?? 0);
        gl.uniform1f(u.icons_corner_scale, Math.max(0.5, Math.min(2, Number(ic.cornerScale ?? 1) || 1)));
        gl.uniform1f(u.icons_corner_orient, iconCornerOrientMap[ic.cornerOrient] ?? 0);
        gl.uniform1f(u.icons_corner_rot_rad, (Number(ic.cornerRotation ?? 0) || 0) * Math.PI / 180);
        gl.uniform1f(u.icons_corner_motion, iconCornerMotionMap[ic.cornerMotion] ?? 0);
        const resolveRoleSlots = (itemsList, layoutMode) => {
            const cnt = Math.max(1, Math.min(8, itemsList.length || 1));
            if (layoutMode === 'corners') {
                return { c: [0 % cnt, 1 % cnt, 2 % cnt, 3 % cnt], e0: [0, 0, 0, 0], e1: [0, 0, 0, 0], ec: 0 };
            }
            if (layoutMode !== 'corners-edges') {
                return { c: [-1, -1, -1, -1], e0: [0, 1, 2, 3], e1: [4, 5, 6, 7], ec: cnt };
            }
            const cIds = [];
            const eIds = [];
            for (let i = 0; i < cnt; i++) {
                const r = itemsList[i]?.role || 'auto';
                const eff = r === 'auto' ? (i === 0 ? 'corner' : 'edge') : r;
                if (eff === 'corner') cIds.push(i);
                else eIds.push(i);
            }
            const c = cIds.length > 0
                ? [cIds[0 % cIds.length], cIds[1 % cIds.length], cIds[2 % cIds.length], cIds[3 % cIds.length]]
                : [-1, -1, -1, -1];
            const el = eIds.length > 0 ? eIds : (cnt === 1 ? [0] : []);
            const f0 = el[0] ?? 0;
            return {
                c,
                e0: [el[0] ?? f0, el[1] ?? f0, el[2] ?? f0, el[3] ?? f0],
                e1: [el[4] ?? f0, el[5] ?? f0, el[6] ?? f0, el[7] ?? f0],
                ec: el.length
            };
        };
        const roleSlots = resolveRoleSlots(Array.isArray(ic.items) ? ic.items : [], ic.layout || 'perimeter');
        gl.uniform1f(u.icons_corner_tuck, ic.cornerTuck !== false ? 1 : 0);
        gl.uniform1f(u.icons_desaturate, 0);
        gl.uniform4f(u.icons_corner_slots, roleSlots.c[0], roleSlots.c[1], roleSlots.c[2], roleSlots.c[3]);
        gl.uniform4f(u.icons_edge_slots0, roleSlots.e0[0], roleSlots.e0[1], roleSlots.e0[2], roleSlots.e0[3]);
        gl.uniform4f(u.icons_edge_slots1, roleSlots.e1[0], roleSlots.e1[1], roleSlots.e1[2], roleSlots.e1[3]);
        gl.uniform1f(u.icons_edge_count, roleSlots.ec);
        gl.uniform1f(u.icons_motion, iconMotionMap[ic.motion] ?? 0);
        gl.uniform1f(u.icons_motion_speed, Math.max(0.25, Number(ic.motionSpeed ?? 2.5) || 2.5));
        gl.uniform1f(u.icons_motion_amount, Math.max(5, Math.min(100, Number(ic.motionAmount ?? 40) || 40)));
        gl.uniform1f(u.icons_apply_anim, ic.applyBorderAnim !== false ? 1 : 0);
        gl.uniform1f(u.icons_opacity, Math.max(0, Math.min(1, Number(ic.opacity ?? 1))));
        const icItems = Array.isArray(ic.items) ? ic.items : [];
        for (let i = 0; i < 8; i++) {
            if (icColorModeCode === 2) {
                const c = icPal[i] || icPal[icPal.length - 1] || [0.22, 0.74, 0.97, 1];
                gl.uniform4f(u[`icon_col${i}`], c[0], c[1], c[2], c[3]);
            } else {
                const itemCol = icItems[i]?.color || icItems[icItems.length - 1]?.color || '#FACC15FF';
                const c = hexToRgbaFloats(resolveColor(itemCol, '#FACC15FF'), [1, 0.8, 0.1, 1]);
                gl.uniform4f(u[`icon_col${i}`], c[0], c[1], c[2], c[3]);
            }
        }

        gl.uniform1f(u.show_guides, showGuides ? 1 : 0);

        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    function stopPreviewAnim() {
        if (animFrameId !== null) {
            cancelAnimationFrame(animFrameId);
            animFrameId = null;
        }
    }

    function schedulePreviewDraw() {
        previewDirty = true;
        stopPreviewAnim();
        if (activeTab !== 'designer' || document.hidden) return;
        const needsLoop = !previewPaused && workingProfile && (
            normalizeAnimAlias(workingProfile.animation?.type) !== 'none'
            || workingProfile.background?.mode === 'tv-static'
            || (workingProfile.icons?.enabled && (
                (workingProfile.icons?.layout !== 'corners' && Math.abs(Number(workingProfile.icons?.speed || 0)) > 0.001)
                || (workingProfile.icons?.motion && workingProfile.icons.motion !== 'none')
            ))
        );
        if (needsLoop) {
            lastAnimDrawMs = 0;
            const tick = (now) => {
                if (activeTab !== 'designer' || document.hidden || previewPaused) {
                    animFrameId = null;
                    return;
                }
                if (previewDirty || (now - lastAnimDrawMs) >= 14.5) {
                    lastAnimDrawMs = now;
                    drawPreviewFrame(now);
                }
                animFrameId = requestAnimationFrame(tick);
            };
            animFrameId = requestAnimationFrame(tick);
        } else {
            drawPreviewFrame(performance.now());
        }
    }

    // ------------------------------------------------------------------------
    // Tab Switching & Live OBS Integration
    // ------------------------------------------------------------------------
    function switchTab(tab, { updateHash = true } = {}) {
        const cleanTab = (tab === 'designer' || tab === 'setup') ? tab : 'sources';
        activeTab = cleanTab;
        try { localStorage.setItem(TAB_STORAGE_KEY, cleanTab); } catch {}
        if (updateHash && window.location.hash !== `#${cleanTab}`) {
            try { history.replaceState(null, '', `#${cleanTab}`); } catch { window.location.hash = cleanTab; }
        }
        document.querySelectorAll('[data-ob-tab]').forEach(btn => {
            const on = btn.dataset.obTab === cleanTab;
            btn.classList.toggle('active', on);
            btn.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        document.getElementById('ob-pane-sources').hidden = cleanTab !== 'sources';
        document.getElementById('ob-pane-designer').hidden = cleanTab !== 'designer';
        document.getElementById('ob-pane-setup').hidden = cleanTab !== 'setup';

        if (cleanTab === 'designer') schedulePreviewDraw();
        else stopPreviewAnim();

        if (cleanTab === 'sources' && obsConnected && !hasSyncedObsOnce && studioState) {
            syncFromObsWebSocket({ quiet: true });
        }
        if (cleanTab === 'setup') refreshManifestPreview();
    }

    async function refreshObsStatus({ autoSyncIfConnected = false } = {}) {
        const badge = document.getElementById('ob-obs-ws-badge');
        try {
            const res = await fetch('/api/obs-borders/obs-status', { cache: 'no-store' });
            const st = await res.json();
            obsConnected = Boolean(st.connected);
            if (badge) {
                badge.textContent = st.connected
                    ? `OBS Connected (${st.obsVersion || 'WebSocket'})`
                    : (st.enabled ? 'OBS Disconnected' : 'OBS Disabled');
                badge.style.color = st.connected ? '#3fb950' : '#d29922';
            }
            const applyAllBtn = document.getElementById('ob-btn-obs-apply-all');
            if (applyAllBtn) applyAllBtn.disabled = !obsConnected;
            if (obsConnected && autoSyncIfConnected) {
                await syncFromObsWebSocket({ quiet: true });
            } else {
                renderSourceList();
            }
        } catch {
            obsConnected = false;
            if (badge) badge.textContent = 'OBS Unavailable';
        }
    }

    async function syncFromObsWebSocket({ quiet = false } = {}) {
        const out = document.getElementById('ob-import-result');
        try {
            const res = await fetch('/api/obs-borders/obs-sync', { method: 'POST' });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'OBS sync failed');
            setStudioState(data.state);
            obsFilterStatuses = data.filterStatuses || {};
            obsByScene = data.byScene || {};
            currentProgramScene = data.currentProgramScene || '';
            obsConnected = true;
            hasSyncedObsOnce = true;
            renderSourceList();
            if (out) {
                out.textContent = `Live OBS synced: ${data.sourcesCount} visual sources across ${data.scenesCount} scenes (program scene: ${data.currentProgramScene || '—'}).`;
            }
            if (!quiet) showToast('Synced scenes & sources from live OBS');
        } catch (err) {
            if (out && !quiet) out.textContent = err.message || 'OBS sync failed';
            if (!quiet) showToast(err.message || 'OBS sync failed');
        }
    }

    async function applyFiltersInObs(targets, action = 'apply') {
        const out = document.getElementById('ob-import-result');
        const disableLegacyShaders = Boolean(document.getElementById('ob-disable-legacy-shaders')?.checked);
        try {
            const reqOpts = {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ targets, action, disableLegacyShaders })
            };
            const res = window.StreamPulseAdminAuth?.fetchWithAuthRetry
                ? await window.StreamPulseAdminAuth.fetchWithAuthRetry('/api/obs-borders/obs-apply', reqOpts)
                : await fetch('/api/obs-borders/obs-apply', reqOpts);
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Operation failed');
            const firstErr = (data.results || []).find(r => !r.ok)?.error;
            const verb = action === 'remove' ? 'Removed' : 'Applied';
            if (out) {
                out.textContent = firstErr
                    ? `${verb} ${data.applied}/${data.total} sources. Note: ${firstErr}`
                    : `${verb} StreamPulse Border filter on ${data.applied}/${data.total} OBS sources.`;
            }
            showToast(`${verb} filter on ${data.applied}/${data.total} OBS sources`);
            await syncFromObsWebSocket({ quiet: true });
        } catch (err) {
            if (out) out.textContent = err.message || 'Operation failed';
            showToast(err.message || 'Operation failed');
        }
    }

    async function loadStudioData() {
        try {
            const varsPromise = window.WizardVariableBinder?.fetchVariables
                ? window.WizardVariableBinder.fetchVariables(false).catch(() => null)
                : fetch('/api/variables', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).catch(() => null);
            const [bordersRes, vData] = await Promise.all([
                fetch('/api/obs-borders', { cache: 'no-store' }),
                varsPromise,
                window.StreamPulsePalettes?.load ? window.StreamPulsePalettes.load().catch(() => null) : Promise.resolve(null)
            ]);
            if (bordersRes.ok) {
                setStudioState(await bordersRes.json());
                variableSettingsEnabled = studioState.variableSettingsEnabled !== false;
                if (!selectedProfileId || !studioState.profiles.some(p => p.id === selectedProfileId)) {
                    selectedProfileId = studioState.activeProfileId || studioState.profiles[0]?.id || '';
                }
                const found = studioState.profiles.find(p => p.id === selectedProfileId) || studioState.profiles[0];
                workingProfile = found ? cloneProfile(found) : null;
            }
            if (vData && typeof vData === 'object') {
                variableValues = vData.values || {};
                if (typeof vData.variableSettingsEnabled === 'boolean') {
                    variableSettingsEnabled = vData.variableSettingsEnabled;
                }
            }
            initVariableBinderOnce();
            renderProfileSelector();
            populateFormFromProfile();
            syncTransformLockControls();
            renderSetupInfo();
            await refreshObsStatus({ autoSyncIfConnected: activeTab === 'sources' });
        } catch (err) {
            console.error('[ObsBorders] Failed to load:', err);
            showToast('Failed to load OBS Border Studio data');
        }
    }

    function syncTransformLockControls() {
        const tl = studioState?.transformLock || { enabled: false, mode: 'outer-border' };
        const en = document.getElementById('ob-tx-lock-enabled');
        const md = document.getElementById('ob-tx-lock-mode');
        if (en) en.checked = Boolean(tl.enabled);
        if (md) {
            md.value = tl.mode === 'content' ? 'content' : 'outer-border';
            md.disabled = !tl.enabled;
        }
    }

    async function persistTransformLock() {
        const enabled = Boolean(document.getElementById('ob-tx-lock-enabled')?.checked);
        const mode = document.getElementById('ob-tx-lock-mode')?.value === 'content' ? 'content' : 'outer-border';
        const md = document.getElementById('ob-tx-lock-mode');
        if (md) md.disabled = !enabled;
        try {
            const res = await fetch('/api/obs-borders/settings', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ transformLock: { enabled, mode } })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
            if (data.state) setStudioState(data.state);
            showToast(enabled ? `OBS Transform Auto-Align enabled (${mode === 'content' ? 'Inner Content' : 'Outer Border'})` : 'OBS Transform Auto-Align disabled');
        } catch (err) {
            syncTransformLockControls();
            showToast(`Could not save Transform Auto-Align: ${err.message}`);
        }
    }

    async function saveWorkingProfile({ setActive = false } = {}) {
        if (!workingProfile) return;
        syncWorkingProfileFromDom();
        try {
            if (workingProfile.icons?.enabled) {
                await rebuildBorderIconAtlas(false);
                if (lastIconAtlasDataUrl && (iconAtlasDirty || !workingProfile.icons.atlasFile)) {
                    const upRes = await fetch('/api/obs-borders/icon-atlas', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ profileId: workingProfile.id || 'border-icons', pngBase64: lastIconAtlasDataUrl })
                    });
                    const upData = await upRes.json().catch(() => ({}));
                    if (upRes.ok && upData.filename) {
                        workingProfile.icons.atlasFile = upData.filename;
                        iconAtlasDirty = false;
                    }
                }
            }
            const res = await fetch('/api/obs-borders/profile', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ profile: workingProfile, setActive })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Save failed');
            setStudioState(data.state);
            selectedProfileId = data.profile.id;
            workingProfile = cloneProfile(data.profile);
            renderProfileSelector();
            populateFormFromProfile();
            renderSourceList();
            renderSetupInfo();
            if (obsConnected) syncFromObsWebSocket({ quiet: true });
            showToast('Saved & synced to OBS manifest');
        } catch (err) {
            showToast(err.message || 'Save failed');
        }
    }

    function bindColorPair(textId, pickId) {
        const textEl = document.getElementById(textId);
        const pickEl = document.getElementById(pickId);
        if (!textEl || !pickEl) return;
        pickEl.addEventListener('input', () => {
            textEl.value = pickEl.value.toUpperCase() + 'FF';
            syncWorkingProfileFromDom();
        });
        textEl.addEventListener('input', () => {
            syncColorPicker(textId, pickId);
            syncWorkingProfileFromDom();
        });
    }

    function bindFormListeners() {
        const pane = document.getElementById('ob-pane-designer');
        if (pane) {
            pane.addEventListener('input', (e) => {
                if (e.target.id === 'ob-profile-select') return;
                syncWorkingProfileFromDom();
            });
            pane.addEventListener('change', (e) => {
                if (e.target.id === 'ob-profile-select') return;
                if (e.target.id === 'ob-per-corner') {
                    document.getElementById('ob-radius-uniform-wrap').hidden = e.target.checked;
                    document.getElementById('ob-radius-percorner-wrap').hidden = !e.target.checked;
                }
                syncWorkingProfileFromDom();
            });

            // Shift + ArrowUp / ArrowDown fast numeric nudge on all <input type="number">
            pane.addEventListener('keydown', (e) => {
                if (e.target.tagName === 'INPUT' && e.target.type === 'number' && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                    if (e.shiftKey) {
                        e.preventDefault();
                        const step = (Number(e.target.step) || 1) * 10;
                        const min = e.target.min !== '' ? Number(e.target.min) : -Infinity;
                        const max = e.target.max !== '' ? Number(e.target.max) : Infinity;
                        const cur = Number(e.target.value) || 0;
                        const next = Math.max(min, Math.min(max, cur + (e.key === 'ArrowUp' ? step : -step)));
                        e.target.value = String(next);
                        e.target.dispatchEvent(new Event('input', { bubbles: true }));
                    }
                }
            });
        }

        // Segmented controls (Border Placement + Animation Direction)
        document.getElementById('ob-placement-seg')?.addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-placement]');
            if (!btn || !workingProfile) return;
            const val = btn.dataset.placement;
            workingProfile.placement = val;
            setSegPressed('ob-placement-seg', 'data-placement', val);
            const hintEl = document.getElementById('ob-placement-hint');
            if (hintEl) hintEl.textContent = PLACEMENT_HINTS[val] || '';
            updatePadFieldVisibility(val, workingProfile.autoPad !== false);
            updateDirtyIndicators();
            schedulePreviewDraw();
        });

        document.getElementById('ob-anim-dir-seg')?.addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-dir]');
            if (!btn || !workingProfile) return;
            const val = btn.dataset.dir;
            workingProfile.animation.direction = val;
            setSegPressed('ob-anim-dir-seg', 'data-dir', val);
            updateDirtyIndicators();
            schedulePreviewDraw();
        });

        bindColorPair('ob-inner-c1', 'ob-inner-c1-pick');
        bindColorPair('ob-inner-c2', 'ob-inner-c2-pick');
        bindColorPair('ob-outer-c1', 'ob-outer-c1-pick');
        bindColorPair('ob-outer-c2', 'ob-outer-c2-pick');
        bindColorPair('ob-glow-color', 'ob-glow-color-pick');
        bindColorPair('ob-shadow-color', 'ob-shadow-color-pick');
        bindColorPair('ob-anim-c2', 'ob-anim-c2-pick');
        bindColorPair('ob-bg-c1', 'ob-bg-c1-pick');
        bindColorPair('ob-bg-c2', 'ob-bg-c2-pick');
        bindColorPair('ob-bg-icon-color', 'ob-bg-icon-color-pick');

        document.getElementById('ob-tx-lock-enabled')?.addEventListener('change', persistTransformLock);
        document.getElementById('ob-tx-lock-mode')?.addEventListener('change', persistTransformLock);

        document.getElementById('ob-btn-expand-all')?.addEventListener('click', expandAllGroups);
        document.getElementById('ob-btn-collapse-all')?.addEventListener('click', collapseAllGroups);

        window.addEventListener('beforeunload', event => {
            if (isWorkingProfileDirty()) {
                event.preventDefault();
                event.returnValue = '';
            }
        });

        window.addEventListener('hashchange', () => {
            const h = parseTabFromHash();
            if (h && h !== activeTab) switchTab(h, { updateHash: false });
        });

        document.getElementById('ob-preview-guides')?.addEventListener('change', (e) => {
            showGuides = e.target.checked;
            schedulePreviewDraw();
        });

        document.getElementById('ob-view-seg')?.addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-view]');
            if (!btn) return;
            sourceViewMode = btn.dataset.view;
            try { localStorage.setItem(VIEW_STORAGE_KEY, sourceViewMode); } catch {}
            renderSourceList();
        });

        document.getElementById('ob-source-filter-chips')?.addEventListener('click', (e) => {
            const chip = e.target.closest('button[data-filter]');
            if (!chip) return;
            sourceFilter = chip.dataset.filter;
            try { localStorage.setItem(FILTER_STORAGE_KEY, sourceFilter); } catch {}
            renderSourceList();
        });

        document.getElementById('ob-source-search')?.addEventListener('input', renderSourceList);

        document.getElementById('ob-profile-select')?.addEventListener('change', async (e) => {
            const nextId = e.target.value;
            if (!await confirmDiscardChanges()) {
                e.target.value = selectedProfileId;
                return;
            }
            const found = studioState.profiles.find(p => p.id === nextId);
            if (found) {
                selectedProfileId = nextId;
                workingProfile = cloneProfile(found);
                populateFormFromProfile();
            }
        });

        document.getElementById('ob-btn-save')?.addEventListener('click', () => saveWorkingProfile());
        document.getElementById('ob-btn-activate')?.addEventListener('click', () => saveWorkingProfile({ setActive: true }));

        document.getElementById('ob-btn-new')?.addEventListener('click', async () => {
            if (!await confirmDiscardChanges()) return;
            const base = cloneProfile(studioState.profiles[0] || workingProfile);
            base.id = `custom-border-${Date.now().toString(36).slice(-4)}`;
            base.name = 'New Border Profile';
            workingProfile = base;
            populateFormFromProfile();
            showToast('Editing new unsaved profile — click Save & Sync OBS');
        });

        document.getElementById('ob-btn-duplicate')?.addEventListener('click', async () => {
            if (!await confirmDiscardChanges()) return;
            try {
                const res = await fetch(`/api/obs-borders/profile/${encodeURIComponent(selectedProfileId)}/duplicate`, { method: 'POST' });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Duplicate failed');
                setStudioState(data.state);
                selectedProfileId = data.profile.id;
                workingProfile = cloneProfile(data.profile);
                renderProfileSelector();
                populateFormFromProfile();
                showToast('Profile duplicated');
            } catch (err) {
                showToast(err.message || 'Duplicate failed');
            }
        });

        document.getElementById('ob-btn-delete')?.addEventListener('click', async () => {
            if (!await window.StreamPulse.confirm('Delete Border Profile', `Delete border profile "${workingProfile?.name || selectedProfileId}"?`, { danger: true, confirmText: 'Delete' })) return;
            try {
                const res = await fetch(`/api/obs-borders/profile/${encodeURIComponent(selectedProfileId)}`, { method: 'DELETE' });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Delete failed');
                setStudioState(data.state);
                selectedProfileId = studioState.activeProfileId;
                const found = studioState.profiles.find(p => p.id === selectedProfileId) || studioState.profiles[0];
                workingProfile = found ? cloneProfile(found) : null;
                renderProfileSelector();
                populateFormFromProfile();
                renderSourceList();
                showToast('Profile deleted');
            } catch (err) {
                showToast(err.message || 'Delete failed');
            }
        });

        document.getElementById('ob-btn-copy-lua-path')?.addEventListener('click', async () => {
            if (!studioState?.luaScriptPath) return;
            try {
                await navigator.clipboard.writeText(studioState.luaScriptPath);
                showToast('Canonical Lua script path copied');
            } catch {
                showToast(studioState.luaScriptPath);
            }
        });

        document.getElementById('ob-btn-reset-defaults')?.addEventListener('click', async () => {
            if (!await window.StreamPulse.confirm('Reset Border Studio', 'Reset all Border Profiles and Assignments back to defaults?', { danger: true, confirmText: 'Reset' })) return;
            try {
                const res = await fetch('/api/obs-borders/reset-defaults', { method: 'POST' });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Reset failed');
                setStudioState(data.state);
                selectedProfileId = studioState.activeProfileId;
                workingProfile = cloneProfile(studioState.profiles[0]);
                renderProfileSelector();
                populateFormFromProfile();
                await syncFromObsWebSocket({ quiet: true });
                showToast('Reset to defaults');
            } catch (err) {
                showToast(err.message || 'Reset failed');
            }
        });

        document.getElementById('ob-btn-import-path')?.addEventListener('click', async () => {
            const filePath = (document.getElementById('ob-import-path')?.value || '').trim();
            if (!filePath) return;
            try {
                const res = await fetch('/api/obs-borders/import-scenes', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ filePath })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Import failed');
                setStudioState(data.state);
                renderSourceList();
                showToast(`Imported ${data.sourcesCount} sources from "${data.collectionName}"`);
            } catch (err) {
                showToast(err.message || 'Import failed');
            }
        });

        document.getElementById('ob-import-file')?.addEventListener('change', async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            try {
                const jsonData = JSON.parse(await file.text());
                const res = await fetch('/api/obs-borders/import-scenes', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ jsonData })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Import failed');
                setStudioState(data.state);
                renderSourceList();
                showToast(`Imported ${data.sourcesCount} sources from "${data.collectionName}"`);
            } catch (err) {
                showToast(err.message || 'Invalid JSON file');
            }
        });

        document.getElementById('ob-btn-refresh-manifest')?.addEventListener('click', refreshManifestPreview);
        document.getElementById('ob-btn-obs-sync')?.addEventListener('click', () => syncFromObsWebSocket({ quiet: false }));
        document.getElementById('ob-btn-obs-apply-all')?.addEventListener('click', () => {
            const assignedTargets = Object.entries(studioState?.assignments || {})
                .filter(([, cfg]) => (cfg.defaultProfileId && cfg.defaultProfileId !== 'none') || Object.keys(cfg.sceneOverrides || {}).length > 0)
                .map(([name]) => name);
            if (!assignedTargets.length) {
                showToast('Assign at least one source to a border profile first');
                return;
            }
            applyFiltersInObs(assignedTargets, 'apply');
        });

        document.querySelectorAll('[data-ob-tab]').forEach(btn => {
            btn.addEventListener('click', () => switchTab(btn.dataset.obTab));
        });

        document.querySelectorAll('#ob-inspector-tabs [data-ob-inspector]').forEach(btn => {
            btn.addEventListener('click', () => switchInspectorTab(btn.dataset.obInspector));
        });

        try {
            const savedAdv = JSON.parse(localStorage.getItem(ADV_STORAGE_KEY) || '{}');
            document.querySelectorAll('#ob-pane-designer details.ob-adv-details[data-adv-key]').forEach(det => {
                const k = det.dataset.advKey;
                if (typeof savedAdv[k] === 'boolean') det.open = savedAdv[k];
                det.addEventListener('toggle', () => {
                    try {
                        const cur = JSON.parse(localStorage.getItem(ADV_STORAGE_KEY) || '{}');
                        cur[k] = det.open;
                        localStorage.setItem(ADV_STORAGE_KEY, JSON.stringify(cur));
                    } catch {}
                });
            });
        } catch {}

        document.getElementById('ob-btn-preview-pause')?.addEventListener('click', () => {
            const now = performance.now();
            if (!previewPaused) {
                pausedElapsedMs = Math.max(0, now - animOriginMs);
                previewPaused = true;
            } else {
                animOriginMs = now - pausedElapsedMs;
                previewPaused = false;
            }
            updatePreviewPauseButtonUI();
            schedulePreviewDraw();
        });

        document.getElementById('ob-btn-preview-restart')?.addEventListener('click', () => {
            pausedElapsedMs = 0;
            animOriginMs = performance.now();
            schedulePreviewDraw();
        });

        document.getElementById('ob-btn-preview-save')?.addEventListener('click', () => saveWorkingProfile());

        document.querySelectorAll('#ob-preview-bg-chips .ob-chip').forEach(chip => {
            chip.classList.toggle('active', chip.dataset.bg === previewBg);
            chip.addEventListener('click', () => {
                previewBg = chip.dataset.bg;
                try { localStorage.setItem(BG_STORAGE_KEY, previewBg); } catch {}
                document.querySelectorAll('#ob-preview-bg-chips .ob-chip').forEach(c => c.classList.toggle('active', c === chip));
                glLastBgMode = '';
                schedulePreviewDraw();
            });
        });

        const STAGE_BG_KEY = 'streampulse_obs_borders_stage_bg';
        let stageBg = 'transparent';
        try {
            const savedStage = localStorage.getItem(STAGE_BG_KEY);
            if (savedStage === 'light' || savedStage === 'dark' || savedStage === 'transparent') stageBg = savedStage;
        } catch {}
        const stageEl = document.getElementById('ob-preview-stage');
        const applyStageBg = (mode) => {
            stageBg = mode;
            if (stageEl) stageEl.dataset.stageBg = mode;
            document.querySelectorAll('#ob-stage-bg-chips .ob-chip').forEach(c => c.classList.toggle('active', c.dataset.stageBg === mode));
        };
        applyStageBg(stageBg);
        document.querySelectorAll('#ob-stage-bg-chips .ob-chip').forEach(chip => {
            chip.addEventListener('click', () => {
                const mode = chip.dataset.stageBg || 'transparent';
                try { localStorage.setItem(STAGE_BG_KEY, mode); } catch {}
                applyStageBg(mode);
            });
        });

        document.addEventListener('visibilitychange', () => {
            if (document.hidden) stopPreviewAnim();
            else schedulePreviewDraw();
        });
        window.addEventListener('pagehide', stopPreviewAnim);
        window.addEventListener('pageshow', schedulePreviewDraw);

        let lastFocusSyncMs = 0;
        window.addEventListener('focus', () => {
            if (activeTab === 'sources' && obsConnected && (Date.now() - lastFocusSyncMs) > 30000) {
                lastFocusSyncMs = Date.now();
                syncFromObsWebSocket({ quiet: true });
            }
        });
    }

    document.addEventListener('DOMContentLoaded', () => {
        const params = new URLSearchParams(window.location.search);
        const linkedSource = (params.get('source') || '').trim();
        if (linkedSource) {
            activeTab = 'sources';
            const search = document.getElementById('ob-source-search');
            if (search) search.value = linkedSource;
        }
        populateStyleSelects();
        bindFormListeners();
        switchInspectorTab(activeInspectorTab);
        updatePreviewPauseButtonUI();
        switchTab(activeTab);
        loadStudioData();
    });

    // ---- Multi-Stop Palettes & Font Awesome Perimeter Icon Border Helpers ----
    const escapeHtml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    let sharedPaletteLabels = {};

    function toHex8(raw, fallback = '#FFFFFFFF') {
        const s = String(raw || '').trim();
        if (!s) return fallback;
        if (VAR_TOKEN_RE.test(s) || /^var:[a-zA-Z0-9_.-]+/.test(s)) return s;
        if (/^#[0-9a-fA-F]{8}$/.test(s)) return s.toUpperCase();
        if (/^#[0-9a-fA-F]{6}$/.test(s)) return `${s.toUpperCase()}FF`;
        if (/^#[0-9a-fA-F]{4}$/.test(s)) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}${s[4]}${s[4]}`.toUpperCase();
        if (/^#[0-9a-fA-F]{3}$/.test(s)) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}FF`.toUpperCase();
        const rgba = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
        if (rgba) {
            const hex2 = n => Math.max(0, Math.min(255, Math.round(Number(n) || 0))).toString(16).padStart(2, '0');
            const a = rgba[4] !== undefined ? Math.round(Math.max(0, Math.min(1, Number(rgba[4]))) * 255) : 255;
            return `#${hex2(rgba[1])}${hex2(rgba[2])}${hex2(rgba[3])}${hex2(a)}`.toUpperCase();
        }
        return fallback;
    }

    function mergeSharedPalettesIntoState() {
        if (!studioState) return;
        const base = studioState.builtinPalettes || studioState.palettes || {};
        const merged = { ...base };
        const labels = {};
        const builtinLabels = {};
        const builtinList = window.StreamPulsePalettes?.getBuiltin?.() || [];
        for (const bp of builtinList) {
            if (bp?.id && bp?.name) builtinLabels[bp.id] = bp.name;
        }
        const customList = window.StreamPulsePalettes?.getCustom?.() || [];
        for (const cp of customList) {
            if (cp?.id && Array.isArray(cp.colors) && cp.colors.length >= 2) {
                merged[cp.id] = cp.colors.map(c => toHex8(c));
                labels[cp.id] = cp.name || cp.id;
            }
        }
        studioState.palettes = merged;
        studioState.builtinPaletteLabels = builtinLabels;
        sharedPaletteLabels = labels;
    }

    function populatePaletteSelects(force = false) {
        const basePals = studioState?.builtinPalettes || studioState?.palettes || {};
        const builtinNames = Object.keys(basePals);
        const builtinLabels = studioState?.builtinPaletteLabels || {};
        const customIds = Object.keys(sharedPaletteLabels);
        const fmtName = k => builtinLabels[k] || k.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
        const savedGroupHtml = customIds.length
            ? `<optgroup label="Saved Palettes">${customIds.map(id => `<option value="${escapeHtml(id)}">${escapeHtml(sharedPaletteLabels[id])}</option>`).join('')}</optgroup>`
            : '';
        const builtinGroupHtml = `<optgroup label="Built-in Palettes">${builtinNames.map(k => `<option value="${escapeHtml(k)}">${escapeHtml(fmtName(k))}</option>`).join('')}</optgroup>`;
        const optionsHtml = `${savedGroupHtml}${builtinGroupHtml}<option value="custom">Custom Stops</option>`;
        const layers = [
            ['ob-inner-pal-preset', 'inner'],
            ['ob-outer-pal-preset', 'outer'],
            ['ob-glow-pal-preset', 'glow'],
            ['ob-icons-pal-preset', 'icons']
        ];
        layers.forEach(([id, layerKey]) => {
            const el = document.getElementById(id);
            if (!el || (!force && el.dataset.populated === '1')) return;
            const desired = workingProfile?.[layerKey]?.palette || el.value || 'neon';
            el.innerHTML = optionsHtml;
            if (desired && [...el.options].some(o => o.value === desired)) {
                el.value = desired;
            } else if (workingProfile?.[layerKey]?.paletteColors?.length >= 2) {
                el.value = 'custom';
            }
            el.dataset.populated = '1';
        });
    }

    function updatePaletteSwatchBar(layerKey, maxStops) {
        const barEl = document.getElementById(`ob-${layerKey}-pal-bar`);
        if (!barEl || !workingProfile) return;
        const stops = getLayerPaletteStops(layerKey, maxStops).map(hex => resolveColor(hex, '#ffffff').slice(0, 7));
        const isStepped = workingProfile?.[layerKey]?.gradientMode === 'stepped';
        if (isStepped) {
            barEl.style.background = '';
            barEl.innerHTML = stops.map(hex => `<span style="flex:1;background:${hex};"></span>`).join('');
        } else {
            barEl.innerHTML = '';
            barEl.style.background = `linear-gradient(90deg, ${stops.join(', ')})`;
        }
    }

    function getLayerPaletteStops(layerKey, maxStops) {
        const layer = workingProfile?.[layerKey];
        if (!layer) return ['#38BDF8', '#A855F7'];
        const pals = studioState?.palettes || {};
        if (layer.palette && layer.palette !== 'custom' && pals[layer.palette]) {
            return pals[layer.palette].slice(0, maxStops);
        }
        return (Array.isArray(layer.paletteColors) && layer.paletteColors.length >= 2)
            ? layer.paletteColors.slice(0, maxStops)
            : ['#38BDF8', '#A855F7'];
    }

    function renderPaletteStops(layerKey, maxStops) {
        const listEl = document.getElementById(`ob-${layerKey}-stop-list`);
        if (!listEl || !workingProfile) return;
        const stops = getLayerPaletteStops(layerKey, maxStops);
        updatePaletteSwatchBar(layerKey, maxStops);
        listEl.innerHTML = stops.map((hex, idx) => {
            const h6 = String(hex || '#ffffff').slice(0, 7);
            return `<span class="ob-stop-chip">
                <input type="color" value="${h6}" data-stop-layer="${layerKey}" data-stop-idx="${idx}" title="Stop ${idx + 1}">
                ${stops.length > 2 ? `<button type="button" data-del-stop="${layerKey}" data-stop-idx="${idx}" title="Remove stop">&times;</button>` : ''}
            </span>`;
        }).join('');
        const addBtn = document.getElementById(`ob-${layerKey}-add-stop`);
        if (addBtn) addBtn.disabled = stops.length >= maxStops;
    }

    function renderIconSequenceList() {
        const listEl = document.getElementById('ob-icons-list');
        if (!listEl || !workingProfile) return;
        const items = workingProfile.icons?.items || [];
        const layout = workingProfile.icons?.layout || 'perimeter';
        const effectiveRole = (it, idx) => {
            const r = it?.role || 'auto';
            return r === 'auto' ? (idx === 0 ? 'corner' : 'edge') : r;
        };
        const cornerList = layout === 'corners-edges'
            ? items.map((it, i) => (effectiveRole(it, i) === 'corner' ? i : -1)).filter(i => i >= 0)
            : [];
        const getRoleBadge = (it, idx) => {
            if (layout === 'corners-edges') {
                const eff = effectiveRole(it, idx);
                if (eff === 'corner') {
                    const pos = cornerList.indexOf(idx);
                    let lbl = 'CORNER';
                    if (cornerList.length === 1) lbl = 'CORNERS';
                    else if (cornerList.length === 2) lbl = pos === 0 ? 'TL·BR' : 'TR·BL';
                    else if (pos < 4) lbl = ['TL', 'TR', 'BR', 'BL'][pos];
                    return `<button type="button" class="ob-icon-role-tag is-clickable" data-toggle-icon-role="${idx}" title="Click to switch between Corner and Edge">${lbl}</button>`;
                }
                return `<button type="button" class="ob-icon-role-tag is-clickable is-edge" data-toggle-icon-role="${idx}" title="Click to switch between Edge and Corner">EDGE</button>`;
            }
            if (layout === 'corners') {
                let lbl = '';
                if (items.length === 1) lbl = 'ALL 4';
                else if (items.length === 2) lbl = idx === 0 ? 'TL·BR' : 'TR·BL';
                else if (idx < 4) lbl = ['TL', 'TR', 'BR', 'BL'][idx];
                else lbl = 'UNUSED';
                return `<span class="ob-icon-role-tag">${lbl}</span>`;
            }
            return '';
        };
        if (window.IconPicker?.ensureFont) window.IconPicker.ensureFont();
        listEl.innerHTML = items.map((it, idx) => {
            const isAsset = it.kind === 'asset' && it.assetUrl;
            const h6 = String(it.color || (isAsset ? '#ffffff' : '#facc15')).slice(0, 7);
            const roleHtml = getRoleBadge(it, idx);
            const dragAttr = items.length > 1 ? `draggable="true" data-icon-idx="${idx}"` : `data-icon-idx="${idx}"`;
            const gripHtml = items.length > 1 ? `<span class="ob-icon-drag-handle" title="Drag to reorder" aria-hidden="true"><svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg></span>` : '';
            if (isAsset) {
                const label = escapeHtml(it.assetName || decodeURIComponent(it.assetUrl.split('/').pop() || 'Asset'));
                const safeUrl = escapeHtml(it.assetUrl);
                const monoOn = Boolean(it.desaturate);
                const contrast = Number.isFinite(Number(it.contrast)) ? Math.max(50, Math.min(250, Math.round(Number(it.contrast)))) : 120;
                const thumbFilter = monoOn ? `filter:grayscale(1) contrast(${contrast}%) brightness(112%);` : '';
                return `<div class="ob-icon-seq-item">
                    <div class="ob-icon-seq-row" ${dragAttr}>
                        ${gripHtml}
                        <span class="ob-icon-seq-preview"><img class="ob-icon-seq-thumb" src="${safeUrl}" alt="" style="${thumbFilter}"></span>
                        ${roleHtml}
                        <button type="button" class="btn btn-secondary btn-sm" data-change-asset="${idx}" title="Swap image asset" style="flex:1;text-align:left;padding:3px 7px;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${label}</button>
                        <button type="button" class="ob-icon-mono-btn${monoOn ? ' is-active' : ''}" data-toggle-asset-mono="${idx}" title="Desaturate this asset for clean tint & palette recoloring">Mono</button>
                        <input type="color" value="${h6}" data-icon-color="${idx}" title="Tint Color (White = original colors)">
                        ${items.length > 1 ? `<button type="button" class="btn btn-secondary btn-sm" data-del-icon="${idx}" style="padding:2px 6px;font-size:11px;">&times;</button>` : ''}
                    </div>
                    ${monoOn ? `<div class="ob-icon-asset-contrast">
                        <span>Contrast</span>
                        <input type="range" min="50" max="250" step="5" value="${contrast}" data-asset-contrast="${idx}">
                        <span data-asset-contrast-val="${idx}">${contrast}%</span>
                    </div>` : ''}
                </div>`;
            }
            const label = escapeHtml(String(it.iconClass || 'fa-solid fa-star').replace(/^fa-\w+\s+fa-/, ''));
            return `<div class="ob-icon-seq-item">
                <div class="ob-icon-seq-row" ${dragAttr}>
                    ${gripHtml}
                    <span class="ob-icon-seq-preview" style="color:${h6};"><i class="${escapeHtml(it.iconClass || 'fa-solid fa-star')}"></i></span>
                    ${roleHtml}
                    <button type="button" class="btn btn-secondary btn-sm" data-change-icon="${idx}" title="Swap icon" style="flex:1;text-align:left;padding:3px 7px;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${label}</button>
                    <input type="color" value="${h6}" data-icon-color="${idx}" title="Icon Color">
                    ${items.length > 1 ? `<button type="button" class="btn btn-secondary btn-sm" data-del-icon="${idx}" style="padding:2px 6px;font-size:11px;">&times;</button>` : ''}
                </div>
            </div>`;
        }).join('');
        const atMax = items.length >= 8;
        const addBtn = document.getElementById('ob-icons-add');
        if (addBtn) addBtn.disabled = atMax;
        const addAssetBtn = document.getElementById('ob-icons-add-asset');
        if (addAssetBtn) addAssetBtn.disabled = atMax;
    }

    let cachedAssetLibrary = null;
    let activeAssetPickCb = null;

    function renderBorderAssetGrid(query = '') {
        const grid = document.getElementById('ob-asset-grid');
        if (!grid) return;
        const q = String(query || '').trim().toLowerCase();
        const list = (cachedAssetLibrary || []).filter(a => !q || String(a.label || a.name || '').toLowerCase().includes(q));
        if (!list.length) {
            grid.innerHTML = '<p class="ob-hint" style="grid-column:1/-1;text-align:center;padding:24px 0;">No image assets found. Upload images in the Asset Library.</p>';
            return;
        }
        grid.innerHTML = list.map(a => `
            <button type="button" class="ob-asset-tile" data-pick-asset-url="${escapeHtml(a.url)}" data-pick-asset-name="${escapeHtml(a.label || a.name)}">
                <img src="${escapeHtml(a.url)}" loading="lazy" decoding="async" alt="">
                <span>${escapeHtml(a.label || a.name)}</span>
            </button>`).join('');
    }

    async function openBorderAssetPicker(onSelect) {
        const dlg = document.getElementById('ob-asset-dialog');
        const grid = document.getElementById('ob-asset-grid');
        const search = document.getElementById('ob-asset-search');
        if (!dlg || !grid) return;
        activeAssetPickCb = onSelect;
        if (search) search.value = '';
        grid.innerHTML = '<p class="ob-hint" style="grid-column:1/-1;text-align:center;padding:24px 0;">Loading Asset Library…</p>';
        if (!dlg.open) dlg.showModal();
        try {
            const res = await fetch('/api/asset-library?kinds=image', { cache: 'no-store' });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            cachedAssetLibrary = await res.json();
            renderBorderAssetGrid('');
        } catch {
            grid.innerHTML = '<p class="ob-hint" style="grid-column:1/-1;text-align:center;padding:24px 0;">Could not load Asset Library.</p>';
        }
    }

    function loadAtlasImage(url) {
        return new Promise(resolve => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve(img);
            img.onerror = () => resolve(null);
            img.src = url;
        });
    }

    let iconAtlasBuildGen = 0;

    async function rebuildBorderIconAtlas(markDirty = true) {
        if (!workingProfile?.icons?.enabled) return;
        const items = workingProfile.icons.items || [];
        if (!items.length) return;
        const sig = items.map(i => (i.kind === 'asset' && i.assetUrl)
            ? `asset:${i.assetUrl}:m${i.desaturate ? 1 : 0}:c${i.contrast ?? 120}`
            : `icon:${i.iconClass}`).join('|');
        if (!markDirty && sig === lastIconAtlasSig && glIconHasTex) return;
        const myGen = ++iconAtlasBuildGen;

        if (items.some(i => i.kind !== 'asset')) {
            if (window.IconPicker?.ensureFont) window.IconPicker.ensureFont();
            if (document.fonts?.ready) await document.fonts.ready;
        }

        const cell = 256;
        const c = document.createElement('canvas');
        c.width = cell * items.length;
        c.height = cell;
        const ctx = c.getContext('2d');
        ctx.clearRect(0, 0, c.width, c.height);

        for (let i = 0; i < items.length; i++) {
            const it = items[i];
            const cx = i * cell + cell * 0.5;
            const cy = cell * 0.5;
            if (it.kind === 'asset' && it.assetUrl) {
                const img = await loadAtlasImage(it.assetUrl);
                if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
                    const maxDim = cell * 0.92;
                    const scale = Math.min(maxDim / img.naturalWidth, maxDim / img.naturalHeight);
                    const dw = img.naturalWidth * scale;
                    const dh = img.naturalHeight * scale;
                    ctx.drawImage(img, cx - dw * 0.5, cy - dh * 0.5, dw, dh);
                    if (it.desaturate) {
                        try {
                            const cFactor = (Number.isFinite(Number(it.contrast)) ? Math.max(50, Math.min(250, Math.round(Number(it.contrast)))) : 120) / 100;
                            const imgData = ctx.getImageData(i * cell, 0, cell, cell);
                            const px = imgData.data;
                            for (let k = 0; k < px.length; k += 4) {
                                if (px[k + 3] === 0) continue;
                                let lum = (0.299 * px[k] + 0.587 * px[k + 1] + 0.114 * px[k + 2]) / 255;
                                lum = (lum - 0.5) * cFactor + 0.5;
                                lum = Math.max(0, Math.min(1, lum * 1.12));
                                const v = Math.round(lum * 255);
                                px[k] = v;
                                px[k + 1] = v;
                                px[k + 2] = v;
                            }
                            ctx.putImageData(imgData, i * cell, 0);
                        } catch { /* fallback if tainted */ }
                    }
                }
                continue;
            }
            const cls = it.iconClass || 'fa-solid fa-star';
            const probe = document.createElement('i');
            probe.className = cls;
            probe.style.cssText = 'position:fixed;left:-9999px;top:-9999px;visibility:hidden;pointer-events:none;font-size:160px;';
            document.body.appendChild(probe);
            let glyph = '';
            let fontFamily = '"Font Awesome 6 Free", "Font Awesome 6 Brands", sans-serif';
            let fontWeight = cls.includes('fa-brands') ? '400' : '900';
            for (let attempt = 0; attempt < 10; attempt++) {
                const bs = getComputedStyle(probe, '::before');
                const es = getComputedStyle(probe);
                const raw = bs.content;
                if (raw && raw !== 'none' && raw !== 'normal') {
                    glyph = raw.replace(/^["']|["']$/g, '');
                    fontFamily = bs.fontFamily || es.fontFamily || fontFamily;
                    fontWeight = bs.fontWeight || es.fontWeight || fontWeight;
                    break;
                }
                await new Promise(r => setTimeout(r, 60));
            }
            probe.remove();
            if (glyph) {
                let fontSize = Math.round(cell * 0.86);
                await document.fonts?.load?.(`${fontWeight} ${fontSize}px ${fontFamily}`).catch(() => {});
                ctx.save();
                ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
                const m = ctx.measureText(glyph);
                const maxW = cell * 0.88;
                if (m.width > maxW && m.width > 0) {
                    fontSize = Math.max(24, Math.floor(fontSize * (maxW / m.width)));
                    ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
                }
                ctx.fillStyle = '#FFFFFF';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(glyph, cx, cy);
                ctx.restore();
            }
        }

        if (myGen !== iconAtlasBuildGen) return;
        lastIconAtlasDataUrl = c.toDataURL('image/png');
        lastIconAtlasSig = sig;
        if (markDirty) iconAtlasDirty = true;

        if (glCtx) {
            if (!glIconTex) glIconTex = glCtx.createTexture();
            glCtx.activeTexture(glCtx.TEXTURE1);
            glCtx.bindTexture(glCtx.TEXTURE_2D, glIconTex);
            glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_WRAP_S, glCtx.CLAMP_TO_EDGE);
            glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_WRAP_T, glCtx.CLAMP_TO_EDGE);
            glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_MIN_FILTER, glCtx.LINEAR);
            glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_MAG_FILTER, glCtx.LINEAR);
            glCtx.texImage2D(glCtx.TEXTURE_2D, 0, glCtx.RGBA, glCtx.RGBA, glCtx.UNSIGNED_BYTE, c);
            glCtx.activeTexture(glCtx.TEXTURE0);
            glIconHasTex = true;
            previewDirty = true;
            schedulePreviewDraw();
        }
    }

    // Bind Palette & FA Icon Border Inspector Events
    function bindPaletteAndIconEvents() {
        const triggerChange = () => {
            syncWorkingProfileFromDom();
            updateBorderDesignerVisibility();
            updateDirtyIndicators();
            previewDirty = true;
            schedulePreviewDraw();
        };

        ['inner', 'outer', 'glow', 'icons'].forEach(layerKey => {
            const maxStops = 8;
            const custBtn = document.getElementById(`ob-${layerKey}-customize-btn`);
            custBtn?.addEventListener('click', () => {
                if (!workingProfile?.[layerKey]) return;
                const curStops = getLayerPaletteStops(layerKey, maxStops).map(c => c.length === 7 ? c + 'FF' : c);
                workingProfile[layerKey].palette = 'custom';
                workingProfile[layerKey].paletteColors = curStops;
                const pSel = document.getElementById(`ob-${layerKey}-pal-preset`);
                if (pSel) pSel.value = 'custom';
                renderPaletteStops(layerKey, maxStops);
                triggerChange();
            });
            if (custBtn && custBtn.parentNode && !document.getElementById(`ob-${layerKey}-shared-pal-btn`)) {
                const libBtn = document.createElement('button');
                libBtn.type = 'button';
                libBtn.id = `ob-${layerKey}-shared-pal-btn`;
                libBtn.className = 'btn btn-secondary btn-sm';
                libBtn.style.whiteSpace = 'nowrap';
                libBtn.title = 'Open Shared Color Palettes Library';
                libBtn.textContent = 'Library';
                custBtn.insertAdjacentElement('afterend', libBtn);
                libBtn.addEventListener('click', () => {
                    if (!workingProfile?.[layerKey] || !window.StreamPulsePalettes?.openManagerModal) return;
                    const curStops = getLayerPaletteStops(layerKey, maxStops);
                    window.StreamPulsePalettes.openManagerModal({
                        title: `Shared Color Palettes (${layerKey})`,
                        currentColors: curStops,
                        onApply: picked => {
                            const stops = (picked.colors || []).slice(0, maxStops).map(c => toHex8(c));
                            if (stops.length < 2) return;
                            if (layerKey === 'icons') {
                                workingProfile.icons.colorMode = 'custom-palette';
                                const mSel = document.getElementById('ob-icons-color-mode');
                                if (mSel) mSel.value = 'custom-palette';
                            } else {
                                workingProfile[layerKey].paletteMode = 'palette';
                                const mSel = document.getElementById(`ob-${layerKey}-pal-mode`);
                                if (mSel) mSel.value = 'palette';
                            }
                            mergeSharedPalettesIntoState();
                            populatePaletteSelects(true);
                            const pSel = document.getElementById(`ob-${layerKey}-pal-preset`);
                            const matchedId = picked.paletteId && studioState?.palettes?.[picked.paletteId] ? picked.paletteId : 'custom';
                            workingProfile[layerKey].palette = matchedId;
                            workingProfile[layerKey].paletteColors = stops;
                            if (pSel) {
                                if (![...pSel.options].some(o => o.value === matchedId)) {
                                    const opt = document.createElement('option');
                                    opt.value = matchedId;
                                    opt.textContent = picked.name || matchedId;
                                    pSel.appendChild(opt);
                                }
                                pSel.value = matchedId;
                            }
                            renderPaletteStops(layerKey, maxStops);
                            triggerChange();
                            showToast(`Applied "${picked.name || matchedId}" palette`);
                        }
                    });
                });
            }
            document.getElementById(`ob-${layerKey}-pal-mode`)?.addEventListener('change', () => {
                triggerChange();
                renderPaletteStops(layerKey, maxStops);
            });
            document.getElementById(`ob-${layerKey}-pal-preset`)?.addEventListener('change', () => {
                const preset = document.getElementById(`ob-${layerKey}-pal-preset`)?.value;
                if (workingProfile?.[layerKey]) {
                    workingProfile[layerKey].palette = preset;
                    const pals = studioState?.palettes || {};
                    if (preset !== 'custom' && pals[preset]) {
                        workingProfile[layerKey].paletteColors = pals[preset].slice(0, maxStops).map(c => c.length === 7 ? c + 'FF' : c);
                    }
                }
                renderPaletteStops(layerKey, maxStops);
                triggerChange();
            });
            document.getElementById(`ob-${layerKey}-grad-mode`)?.addEventListener('change', () => {
                triggerChange();
                renderPaletteStops(layerKey, maxStops);
            });
            document.getElementById(`ob-${layerKey}-reverse-stops`)?.addEventListener('click', () => {
                if (!workingProfile?.[layerKey]) return;
                workingProfile[layerKey].palette = 'custom';
                workingProfile[layerKey].paletteColors = [...getLayerPaletteStops(layerKey, maxStops)].reverse();
                const pSel = document.getElementById(`ob-${layerKey}-pal-preset`);
                if (pSel) pSel.value = 'custom';
                renderPaletteStops(layerKey, maxStops);
                triggerChange();
            });
            document.getElementById(`ob-${layerKey}-shuffle-stops`)?.addEventListener('click', () => {
                if (!workingProfile?.[layerKey]) return;
                const arr = [...getLayerPaletteStops(layerKey, maxStops)];
                for (let i = arr.length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [arr[i], arr[j]] = [arr[j], arr[i]];
                }
                workingProfile[layerKey].palette = 'custom';
                workingProfile[layerKey].paletteColors = arr;
                const pSel = document.getElementById(`ob-${layerKey}-pal-preset`);
                if (pSel) pSel.value = 'custom';
                renderPaletteStops(layerKey, maxStops);
                triggerChange();
            });
            document.getElementById(`ob-${layerKey}-grad-map`)?.addEventListener('change', triggerChange);
            document.getElementById(`ob-${layerKey}-spread`)?.addEventListener('input', e => {
                const v = Number(e.target.value);
                const numEl = document.getElementById(`ob-${layerKey}-spread-num`);
                if (numEl) numEl.value = String(v);
                const vEl = document.getElementById(`ob-${layerKey}-spread-val`);
                if (vEl) vEl.textContent = v.toFixed(2).replace(/\.00$/, '.0');
                triggerChange();
            });
            document.getElementById(`ob-${layerKey}-spread-num`)?.addEventListener('input', e => {
                const raw = Number(e.target.value);
                if (!Number.isFinite(raw)) return;
                const clamped = Math.max(0.25, Math.min(64, raw));
                const rngEl = document.getElementById(`ob-${layerKey}-spread`);
                if (rngEl) rngEl.value = String(clamped);
                const vEl = document.getElementById(`ob-${layerKey}-spread-val`);
                if (vEl) vEl.textContent = clamped.toFixed(2).replace(/\.00$/, '.0');
                triggerChange();
            });
            document.getElementById(`ob-${layerKey}-add-stop`)?.addEventListener('click', () => {
                if (!workingProfile?.[layerKey]) return;
                const cur = getLayerPaletteStops(layerKey, maxStops);
                if (cur.length >= maxStops) return;
                workingProfile[layerKey].palette = 'custom';
                workingProfile[layerKey].paletteColors = [...cur, '#FACC15FF'];
                const pSel = document.getElementById(`ob-${layerKey}-pal-preset`);
                if (pSel) pSel.value = 'custom';
                renderPaletteStops(layerKey, maxStops);
                triggerChange();
            });
            document.getElementById(`ob-${layerKey}-stop-list`)?.addEventListener('input', e => {
                const inp = e.target.closest('[data-stop-idx]');
                if (!inp || !workingProfile?.[layerKey]) return;
                const idx = Number(inp.dataset.stopIdx);
                const cur = [...getLayerPaletteStops(layerKey, maxStops)];
                cur[idx] = inp.value.toUpperCase() + 'FF';
                workingProfile[layerKey].palette = 'custom';
                workingProfile[layerKey].paletteColors = cur;
                const pSel = document.getElementById(`ob-${layerKey}-pal-preset`);
                if (pSel) pSel.value = 'custom';
                updatePaletteSwatchBar(layerKey, maxStops);
                triggerChange();
            });
            document.getElementById(`ob-${layerKey}-stop-list`)?.addEventListener('click', e => {
                const btn = e.target.closest('[data-del-stop]');
                if (!btn || !workingProfile?.[layerKey]) return;
                const idx = Number(btn.dataset.stopIdx);
                const cur = [...getLayerPaletteStops(layerKey, maxStops)];
                if (cur.length <= 2) return;
                cur.splice(idx, 1);
                workingProfile[layerKey].palette = 'custom';
                workingProfile[layerKey].paletteColors = cur;
                const pSel = document.getElementById(`ob-${layerKey}-pal-preset`);
                if (pSel) pSel.value = 'custom';
                renderPaletteStops(layerKey, maxStops);
                triggerChange();
            });
        });

        // Font Awesome Icon Border bindings
        document.getElementById('ob-icons-enabled')?.addEventListener('change', () => {
            triggerChange();
            if (workingProfile?.icons?.enabled) rebuildBorderIconAtlas(true);
        });
        [
            ['ob-icons-size', 'ob-icons-size-val', v => String(v)],
            ['ob-icons-spacing', 'ob-icons-spacing-val', v => String(v)],
            ['ob-icons-offset', 'ob-icons-offset-val', v => String(v)],
            ['ob-icons-rot', 'ob-icons-rot-val', v => String(v)],
            ['ob-icons-speed', 'ob-icons-speed-val', v => String(v)],
            ['ob-icons-corner-scale', 'ob-icons-corner-scale-val', v => Number(v).toFixed(2).replace(/\.00$/, '.0')],
            ['ob-icons-corner-rot', 'ob-icons-corner-rot-val', v => String(v)],
            ['ob-icons-motion-speed', 'ob-icons-motion-speed-val', v => String(v)],
            ['ob-icons-motion-amount', 'ob-icons-motion-amount-val', v => String(v)],
            ['ob-icons-opacity', 'ob-icons-opacity-val', v => String(Math.round(Number(v) * 100))]
        ].forEach(([id, valId, fmt]) => {
            document.getElementById(id)?.addEventListener('input', e => {
                const vEl = document.getElementById(valId);
                if (vEl) vEl.textContent = fmt(e.target.value);
                triggerChange();
            });
        });
        document.getElementById('ob-icons-color-mode')?.addEventListener('change', () => {
            triggerChange();
            renderPaletteStops('icons', 8);
        });
        document.getElementById('ob-icons-blend')?.addEventListener('change', triggerChange);
        document.getElementById('ob-icons-layout')?.addEventListener('change', () => {
            triggerChange();
            renderIconSequenceList();
            updateBorderDesignerVisibility();
        });
        document.getElementById('ob-icons-corner-orient')?.addEventListener('change', triggerChange);
        document.getElementById('ob-icons-corner-motion')?.addEventListener('change', triggerChange);
        document.getElementById('ob-icons-corner-tuck')?.addEventListener('change', triggerChange);
        document.getElementById('ob-icons-desaturate')?.addEventListener('change', triggerChange);
        document.getElementById('ob-icons-motion')?.addEventListener('change', triggerChange);
        document.getElementById('ob-icons-follow-edge')?.addEventListener('change', triggerChange);
        document.getElementById('ob-icons-apply-anim')?.addEventListener('change', triggerChange);

        document.getElementById('ob-icons-add')?.addEventListener('click', () => {
            if (!workingProfile) return;
            workingProfile.icons = workingProfile.icons || { enabled: true, items: [] };
            if (workingProfile.icons.items.length >= 8) return;
            const pick = cls => {
                if (!cls) return;
                workingProfile.icons.items.push({ kind: 'icon', assetUrl: '', assetName: '', iconClass: cls, color: '#38BDF8FF' });
                renderIconSequenceList();
                triggerChange();
                rebuildBorderIconAtlas(true);
            };
            if (window.IconPicker?.open) {
                window.IconPicker.open({ value: '', onPick: pick });
            } else {
                pick('fa-solid fa-star');
            }
        });

        document.getElementById('ob-icons-add-asset')?.addEventListener('click', () => {
            if (!workingProfile) return;
            workingProfile.icons = workingProfile.icons || { enabled: true, items: [] };
            if (workingProfile.icons.items.length >= 8) return;
            openBorderAssetPicker(({ url, name }) => {
                workingProfile.icons.items.push({ kind: 'asset', assetUrl: url, assetName: name, iconClass: '', color: '#FFFFFFFF' });
                renderIconSequenceList();
                triggerChange();
                rebuildBorderIconAtlas(true);
            });
        });

        const assetDlg = document.getElementById('ob-asset-dialog');
        document.getElementById('ob-asset-dialog-close')?.addEventListener('click', () => assetDlg?.close());
        assetDlg?.addEventListener('click', e => {
            if (e.target === assetDlg) assetDlg.close();
        });
        document.getElementById('ob-asset-search')?.addEventListener('input', e => {
            renderBorderAssetGrid(e.target.value);
        });
        document.getElementById('ob-asset-grid')?.addEventListener('click', e => {
            const tile = e.target.closest('[data-pick-asset-url]');
            if (!tile) return;
            const url = tile.dataset.pickAssetUrl;
            const name = tile.dataset.pickAssetName || 'Asset';
            assetDlg?.close();
            if (typeof activeAssetPickCb === 'function') {
                const cb = activeAssetPickCb;
                activeAssetPickCb = null;
                cb({ url, name });
            }
        });

        const iconsListEl = document.getElementById('ob-icons-list');
        let dragIconFromIdx = -1;
        iconsListEl?.addEventListener('dragstart', e => {
            const row = e.target.closest('.ob-icon-seq-row[draggable="true"]');
            if (!row) return;
            dragIconFromIdx = Number(row.dataset.iconIdx);
            row.classList.add('is-dragging');
            if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', String(dragIconFromIdx));
            }
        });
        iconsListEl?.addEventListener('dragover', e => {
            if (dragIconFromIdx < 0) return;
            const row = e.target.closest('.ob-icon-seq-row');
            if (!row) return;
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
            iconsListEl.querySelectorAll('.ob-icon-seq-row.is-drag-over').forEach(el => {
                if (el !== row) el.classList.remove('is-drag-over');
            });
            row.classList.add('is-drag-over');
        });
        iconsListEl?.addEventListener('dragleave', e => {
            const row = e.target.closest('.ob-icon-seq-row');
            if (row && !row.contains(e.relatedTarget)) row.classList.remove('is-drag-over');
        });
        iconsListEl?.addEventListener('drop', e => {
            if (dragIconFromIdx < 0 || !workingProfile?.icons?.items) return;
            const row = e.target.closest('.ob-icon-seq-row');
            if (!row) return;
            e.preventDefault();
            const toIdx = Number(row.dataset.iconIdx);
            const items = workingProfile.icons.items;
            if (Number.isInteger(toIdx) && toIdx !== dragIconFromIdx && dragIconFromIdx >= 0 && dragIconFromIdx < items.length && toIdx >= 0 && toIdx < items.length) {
                const [moved] = items.splice(dragIconFromIdx, 1);
                items.splice(toIdx, 0, moved);
                renderIconSequenceList();
                updateBorderDesignerVisibility();
                triggerChange();
                rebuildBorderIconAtlas(true);
            }
            dragIconFromIdx = -1;
        });
        iconsListEl?.addEventListener('dragend', () => {
            dragIconFromIdx = -1;
            iconsListEl.querySelectorAll('.ob-icon-seq-row').forEach(el => el.classList.remove('is-dragging', 'is-drag-over'));
        });

        iconsListEl?.addEventListener('click', e => {
            if (!workingProfile?.icons?.items) return;
            const roleBtn = e.target.closest('[data-toggle-icon-role]');
            if (roleBtn) {
                const idx = Number(roleBtn.dataset.toggleIconRole);
                const it = workingProfile.icons.items[idx];
                if (it) {
                    const cur = (it.role === 'auto' || !it.role) ? (idx === 0 ? 'corner' : 'edge') : it.role;
                    it.role = cur === 'corner' ? 'edge' : 'corner';
                    renderIconSequenceList();
                    updateBorderDesignerVisibility();
                    triggerChange();
                }
                return;
            }
            const monoBtn = e.target.closest('[data-toggle-asset-mono]');
            if (monoBtn) {
                const idx = Number(monoBtn.dataset.toggleAssetMono);
                const it = workingProfile.icons.items[idx];
                if (it) {
                    it.desaturate = !it.desaturate;
                    if (it.contrast === undefined) it.contrast = 120;
                    renderIconSequenceList();
                    updateBorderDesignerVisibility();
                    triggerChange();
                    rebuildBorderIconAtlas(true);
                }
                return;
            }
            const changeAssetBtn = e.target.closest('[data-change-asset]');
            if (changeAssetBtn) {
                const idx = Number(changeAssetBtn.dataset.changeAsset);
                openBorderAssetPicker(({ url, name }) => {
                    workingProfile.icons.items[idx] = {
                        kind: 'asset',
                        assetUrl: url,
                        assetName: name,
                        iconClass: '',
                        color: workingProfile.icons.items[idx]?.color || '#FFFFFFFF'
                    };
                    renderIconSequenceList();
                    triggerChange();
                    rebuildBorderIconAtlas(true);
                });
                return;
            }
            const changeBtn = e.target.closest('[data-change-icon]');
            if (changeBtn) {
                const idx = Number(changeBtn.dataset.changeIcon);
                if (window.IconPicker?.open) {
                    window.IconPicker.open({
                        value: workingProfile.icons.items[idx]?.iconClass || '',
                        onPick: cls => {
                            if (!cls) return;
                            workingProfile.icons.items[idx] = {
                                kind: 'icon',
                                assetUrl: '',
                                assetName: '',
                                iconClass: cls,
                                color: workingProfile.icons.items[idx]?.color || '#38BDF8FF'
                            };
                            renderIconSequenceList();
                            triggerChange();
                            rebuildBorderIconAtlas(true);
                        }
                    });
                }
                return;
            }
            const delBtn = e.target.closest('[data-del-icon]');
            if (delBtn) {
                const idx = Number(delBtn.dataset.delIcon);
                if (workingProfile.icons.items.length <= 1) return;
                workingProfile.icons.items.splice(idx, 1);
                renderIconSequenceList();
                triggerChange();
                rebuildBorderIconAtlas(true);
            }
        });

        document.getElementById('ob-icons-list')?.addEventListener('input', e => {
            const contrastInp = e.target.closest('[data-asset-contrast]');
            if (contrastInp && workingProfile?.icons?.items) {
                const idx = Number(contrastInp.dataset.assetContrast);
                const val = Math.max(50, Math.min(250, Math.round(Number(contrastInp.value) || 120)));
                if (workingProfile.icons.items[idx]) {
                    workingProfile.icons.items[idx].contrast = val;
                    const vEl = document.querySelector(`[data-asset-contrast-val="${idx}"]`);
                    if (vEl) vEl.textContent = `${val}%`;
                    const thumb = contrastInp.closest('.ob-icon-seq-item')?.querySelector('.ob-icon-seq-thumb');
                    if (thumb) thumb.style.filter = `grayscale(1) contrast(${val}%) brightness(112%)`;
                    triggerChange();
                    rebuildBorderIconAtlas(true);
                }
                return;
            }
            const colInp = e.target.closest('[data-icon-color]');
            if (!colInp || !workingProfile?.icons?.items) return;
            const idx = Number(colInp.dataset.iconColor);
            if (workingProfile.icons.items[idx]) {
                workingProfile.icons.items[idx].color = colInp.value.toUpperCase() + 'FF';
                const row = colInp.closest('.ob-icon-seq-row');
                const prev = row?.querySelector('.ob-icon-seq-preview');
                if (prev) prev.style.color = colInp.value;
                triggerChange();
            }
        });
    }
    bindPaletteAndIconEvents();
    if (window.StreamPulsePalettes?.subscribe) {
        window.StreamPulsePalettes.subscribe(() => {
            if (!studioState) return;
            mergeSharedPalettesIntoState();
            populatePaletteSelects(true);
            if (workingProfile) {
                renderPaletteStops('inner', 8);
                renderPaletteStops('outer', 8);
                renderPaletteStops('glow', 8);
                renderPaletteStops('icons', 8);
            }
        });
    }
})();
