import { F, setPath, esc } from './display-form.js';

export function badgeVisualControls(element, { fontOptions, inheritFontOptions }, sets, catalogId) {
    const ig = element.imageGroup, style = element.style || {};
    const fields = sets.find(set => set.id === catalogId)?.fields || [];
    const showAvatar = ig.showAvatar !== false;
    const fallbackMode = ['skip', 'hide-image', 'initials', 'icon', 'placeholder', 'blank'].includes(ig.fallbackMode)
        ? ig.fallbackMode
        : 'initials';
    let fallbackControls = '';
    if (showAvatar && fallbackMode === 'initials') {
        fallbackControls = F.text('imageGroup.fallbackInitials', 'Custom initials / text (blank = auto, or @field)', ig.fallbackInitials || '', { placeholder: 'Auto, TBD, or @code' })
            + `<div class="grid2">${F.select('imageGroup.initialsMaxChars', 'Auto initials length', String(ig.initialsMaxChars ?? 2), [['1', '1 char'], ['2', '2 chars'], ['3', '3 chars'], ['4', '4 chars']])}${F.select('imageGroup.initialsTextTransform', 'Initials casing', ig.initialsTextTransform || 'uppercase', [['uppercase', 'UPPERCASE'], ['none', 'As typed'], ['capitalize', 'Capitalize'], ['lowercase', 'lowercase']])}</div>`
            + `<div class="grid2">${F.number('imageGroup.initialsSize', 'Initials size (%)', ig.initialsSize ?? 38, { min: 15, max: 90, step: 2 })}${F.number('imageGroup.initialsLetterSpacing', 'Initials spacing (px)', ig.initialsLetterSpacing ?? 0, { min: -4, max: 16, step: 0.5 })}</div>`
            + `<div class="grid2"><label class="field"><span>Initials font</span><select data-path="imageGroup.initialsFontFamily" data-font-picker>${inheritFontOptions(ig.initialsFontFamily)}</select></label>${F.select('imageGroup.initialsFontWeight', 'Initials weight', String(ig.initialsFontWeight || '400'), [['400', 'Normal'], ['600', 'Semi-bold'], ['700', 'Bold'], ['900', 'Black']])}</div>`
            + `<div class="grid2">${F.color('imageGroup.initialsColor', 'Initials text color', ig.initialsColor || '', { clear: true, clearValue: '', clearLabel: 'Auto' })}${F.color('imageGroup.avatarBg', 'Initials / frame background', ig.avatarBg ?? '#1e293b', { clear: true, clearValue: 'transparent', clearLabel: 'None' })}</div>`;
    } else if (showAvatar && fallbackMode === 'icon') {
        const iconVal = String(ig.fallbackIcon || 'fa-solid fa-user').trim();
        const previewCls = window.OverlayShared?.sanitizeIconClass?.(iconVal) || 'fa-solid fa-user';
        window.IconPicker?.ensureFont?.();
        fallbackControls = `<div class="field"><span>Fallback icon (Font Awesome class, @field, or {{var.x}})</span><span class="badge-inline-field"><button type="button" class="badge-icon-btn" data-badge-pick-icon="1" title="Choose fallback icon"><i class="${esc(previewCls)}" aria-hidden="true"></i><span>Pick icon</span></button><input data-path="imageGroup.fallbackIcon" value="${esc(iconVal)}" placeholder="fa-solid fa-user or @icon" aria-label="Fallback icon class" spellcheck="false"><button type="button" data-clear="imageGroup.fallbackIcon" data-clear-value="fa-solid fa-user">Reset</button></span></div>`
            + `<div class="grid2">${F.number('imageGroup.fallbackIconSize', 'Icon size (%)', ig.fallbackIconSize ?? 48, { min: 15, max: 95, step: 2 })}${F.color('imageGroup.fallbackIconColor', 'Icon color', ig.fallbackIconColor || '', { clear: true, clearValue: '', clearLabel: 'Auto' })}</div>`
            + F.color('imageGroup.avatarBg', 'Icon / frame background', ig.avatarBg ?? '#1e293b', { clear: true, clearValue: 'transparent', clearLabel: 'None' });
    } else if (showAvatar && fallbackMode === 'placeholder') {
        fallbackControls = `<div class="field"><span>Fallback image URL</span><span class="badge-inline-field"><input data-path="imageGroup.fallbackImage" value="${esc(ig.fallbackImage || '')}" placeholder="/assets/... or https://..." aria-label="Fallback image URL"><button type="button" data-badge-pick-fallback="1">Pick / Upload</button><button type="button" data-clear="imageGroup.fallbackImage" data-clear-value="">Clear</button></span></div>`;
    } else if (showAvatar && fallbackMode === 'blank') {
        fallbackControls = F.color('imageGroup.avatarBg', 'Empty frame background', ig.avatarBg ?? '#1e293b', { clear: true, clearValue: 'transparent', clearLabel: 'None' });
    }
    return F.section('badgePrimary', 'Badge image & text defaults',
        F.check('imageGroup.showAvatar', 'Show primary image / avatar', showAvatar)
        + (showAvatar
            ? F.select('imageGroup.imageField', 'Primary image field', ig.imageField || 'image', fields.map(field => [field.key, field.label || field.key]))
                + F.select('imageGroup.fallbackMode', 'Missing images', fallbackMode, [
                    ['skip', 'Skip entries without an image'],
                    ['hide-image', 'No image (show text only)'],
                    ['initials', 'Show initials'],
                    ['icon', 'Show fallback icon'],
                    ['placeholder', 'Show fallback image'],
                    ['blank', 'Keep empty frame']
                ])
                + fallbackControls
            : '')
        + F.check('imageGroup.showLabels', 'Show member text fields', ig.showLabels !== false)
        + `<label class="field"><span>Base font</span><select data-path="style.fontFamily" data-font-picker>${fontOptions(style.fontFamily || 'sans-serif')}</select></label>`
        + `<label class="field"><span>Subtitle font</span><select data-path="imageGroup.subFontFamily" data-font-picker>${inheritFontOptions(ig.subFontFamily)}</select></label>`
        + `<label class="field"><span>Pill font</span><select data-path="imageGroup.badgeFontFamily" data-font-picker>${inheritFontOptions(ig.badgeFontFamily)}</select></label>`
        + F.text('style.fontFamily', 'Custom / variable font', style.fontFamily || 'sans-serif')
        + '<label class="field"><span>Upload font</span><input id="badge-font-upload" type="file" accept=".ttf,.otf,.woff,.woff2"></label>'
        + F.number('style.fontSize', 'Default field font size', style.fontSize || 20, { min: 8, max: 400 })
        + F.select('style.fontWeight', 'Font weight', style.fontWeight || '400', [['400', 'Normal'], ['600', 'Semi-bold'], ['700', 'Bold'], ['900', 'Black']])
        + F.color('style.color', 'Default field text color', style.color ?? '#ffffff', { clear: true, clearValue: '', clearLabel: 'Auto' })
        + F.check('imageGroup.autoTextContrast', 'Auto-contrast text on light/dark backgrounds', ig.autoTextContrast !== false)
        + F.number('style.lineHeight', 'Line height', style.lineHeight || 1.2, { min: .5, max: 3, step: .1 })
        + F.number('style.letterSpacing', 'Letter spacing', style.letterSpacing || 0, { min: -10, max: 50, step: .5 })
        + F.check('style.tabularNums', 'Tabular numbers', style.tabularNums)
        + (() => {
            const tsBlur = Number(style.textShadow?.blur) || 0;
            const strokeW = Number(style.textStroke?.width) || 0;
            return `<div class="field" style="margin-top:8px;"><span>Field text shadow presets</span><span class="sp-chip-row"><button type="button" class="btn btn-sm" data-badge-text-shadow-preset="none">None</button><button type="button" class="btn btn-sm" data-badge-text-shadow-preset="soft">Soft</button><button type="button" class="btn btn-sm" data-badge-text-shadow-preset="hard">Hard Drop</button><button type="button" class="btn btn-sm" data-badge-text-shadow-preset="glow">Glow</button></span></div>`
                + `<div class="grid2">${F.number('style.textShadow.blur', 'Text shadow blur (px)', tsBlur, { min: 0, max: 60 })}${tsBlur > 0 ? F.color('style.textShadow.color', 'Shadow color', style.textShadow?.color || 'rgba(0,0,0,0.75)') : '<span></span>'}</div>`
                + (tsBlur > 0 ? `<div class="grid2">${F.number('style.textShadow.x', 'Shadow X (px)', style.textShadow?.x ?? 0, { min: -40, max: 40 })}${F.number('style.textShadow.y', 'Shadow Y (px)', style.textShadow?.y ?? 2, { min: -40, max: 40 })}</div>` : '')
                + `<div class="grid2">${F.number('style.textStroke.width', 'Text outline (px)', strokeW, { min: 0, max: 20, step: 0.5 })}${strokeW > 0 ? F.color('style.textStroke.color', 'Outline color', style.textStroke?.color || '#000000') : '<span></span>'}</div>`;
        })());
}

export function bindBadgeControls(root, primary, render, changed, uploadFont, getStatus, pickColor) {
    const resolveSwatchHex = raw => {
        const str = String(raw || '').trim();
        if (/^#[a-f\d]{6}(?:[a-f\d]{2})?$/i.test(str)) return str.slice(0, 7);
        const shared = window.OverlayShared;
        if (shared?.resolveColorToken && (str.includes('{') || str.startsWith('@') || /^var:/i.test(str) || str.includes('|'))) {
            const st = getStatus?.() || {};
            const sets = Array.isArray(st.variableSets) ? st.variableSets : [];
            const setObj = sets.find(s => s && s.id === primary()?.imageGroup?.setId) || sets[0] || null;
            const sample = setObj?.roster?.find(m => m && m.enabled !== false) || setObj?.roster?.[0] || null;
            const resolved = shared.resolveColorToken(str, st, {}, sample, setObj);
            if (/^#[a-f\d]{6}(?:[a-f\d]{2})?$/i.test(resolved || '')) return resolved.slice(0, 7);
        }
        return '';
    };
    const syncDuplicateInputs = (path, value, sourceInput) => {
        const swatchHex = resolveSwatchHex(value);
        for (const el of root.querySelectorAll(`[data-path="${CSS.escape(path)}"]`)) {
            if (el === sourceInput) continue;
            if (el.type === 'color') {
                if (swatchHex) el.value = swatchHex;
            } else if (el.type === 'checkbox') {
                el.checked = Boolean(value);
            } else {
                el.value = value ?? '';
            }
        }
    };
    const edit = event => {
        const input = event.target.closest('[data-path]');
        if (!input || input.type === 'file') return;
        if (event.type === 'input' && input.tagName === 'SELECT') return;
        const value = input.dataset.kind === 'check' ? input.checked : input.dataset.kind === 'number' ? (input.value === '' ? 0 : Number(input.value) * (Number(input.dataset.scale) || 1)) : input.value;
        if (typeof value === 'number' && !Number.isFinite(value)) return;
        setPath(primary(), input.dataset.path, value);
        if (input.dataset.path === 'imageGroup.autoScaleMode') {
            setPath(primary(), 'imageGroup.autoScale', value !== 'off');
        }
        const pair = input.closest('.color-field');
        if (pair) {
            const textEl = pair.querySelector('.color-text');
            const swatchEl = pair.querySelector('[type=color]');
            if (input.type === 'color' && textEl) textEl.value = value;
            else if (swatchEl) {
                const hex = resolveSwatchHex(value);
                if (hex) swatchEl.value = hex;
            }
        }
        syncDuplicateInputs(input.dataset.path, value, input);
        if (input.dataset.path === 'imageGroup.fallbackIcon') {
            const previewIcon = root.querySelector('[data-badge-pick-icon] i');
            const cls = window.OverlayShared?.sanitizeIconClass?.(String(value || '').trim());
            if (previewIcon && cls) previewIcon.className = cls;
        }
        if (/fontFamily$/.test(input.dataset.path)) window.OverlayShared?.loadGoogleFont?.(String(value));
        changed();
        if (event.type === 'change' && (input.type === 'checkbox' || input.tagName === 'SELECT' || /(?:Width|blur)$/.test(input.dataset.path))) render();
    };
    root.addEventListener('input', edit);
    root.addEventListener('change', edit);
    root.addEventListener('change', async event => {
        if (event.target.id === 'badge-font-upload' && event.target.files[0]) {
            await uploadFont(event.target.files[0]);
            render();
        }
    });
    root.addEventListener('click', event => {
        const tsPreset = event.target.closest('[data-badge-text-shadow-preset]');
        if (tsPreset) {
            const mode = tsPreset.dataset.badgeTextShadowPreset;
            const el = primary();
            const curColor = el?.style?.color && el.style.color !== 'transparent' ? el.style.color : '#38bdf8';
            if (mode === 'none') setPath(el, 'style.textShadow', { blur: 0, x: 0, y: 2, color: 'rgba(0,0,0,0.75)' });
            else if (mode === 'soft') setPath(el, 'style.textShadow', { blur: 8, x: 0, y: 2, color: 'rgba(0,0,0,0.78)' });
            else if (mode === 'hard') setPath(el, 'style.textShadow', { blur: 2, x: 3, y: 3, color: 'rgba(0,0,0,0.92)' });
            else if (mode === 'glow') setPath(el, 'style.textShadow', { blur: 14, x: 0, y: 0, color: curColor });
            changed();
            render();
            return;
        }
        const pickIcon = event.target.closest('[data-badge-pick-icon]');
        if (pickIcon) {
            const curVal = String(primary()?.imageGroup?.fallbackIcon || 'fa-solid fa-user').trim();
            window.IconPicker?.open({
                value: window.OverlayShared?.sanitizeIconClass?.(curVal) || 'fa-solid fa-user',
                onPick: cls => {
                    setPath(primary(), 'imageGroup.fallbackIcon', cls || 'fa-solid fa-user');
                    changed();
                    render();
                }
            });
            return;
        }
        const pickFallback = event.target.closest('[data-badge-pick-fallback]');
        if (pickFallback) {
            pickBadgeAsset(url => {
                setPath(primary(), 'imageGroup.fallbackImage', url);
                changed();
                render();
            });
            return;
        }
        const color = event.target.closest('[data-badge-color-pick]');
        if (color) pickColor({
            allowMember: color.dataset.badgeColorPick.startsWith('imageGroup.'),
            onSelect: value => {
                const input = color.closest('.color-field').querySelector('.color-text');
                input.value = value;
                input.dispatchEvent(new Event('input', { bubbles: true }));
            }
        });
        const number = event.target.closest('[data-badge-number-pick], [data-badge-number-unbind]');
        if (number) {
            const spec = window.OverlayShared?.numericBindingField?.(number.dataset.badgeNumberPick || number.dataset.badgeNumberUnbind);
            if (!spec) return;
            const apply = name => {
                const config = primary()[spec.domain];
                config.numberBindings ||= {};
                if (name) config.numberBindings[spec.key] = name;
                else delete config.numberBindings[spec.key];
                changed(); render();
            };
            if (number.dataset.badgeNumberUnbind) apply('');
            else window.PlaceholderPicker?.open({ filter: 'number', getStatus, title: 'Bind Number variable', onPick: key => apply(key.replace(/^var\./, '')) });
        }
        const button = event.target.closest('[data-seg-value], [data-clear]');
        const mid = event.target.closest('[data-grad-mid-toggle]');
        if (mid) { setPath(primary(), mid.dataset.gradMidToggle, mid.checked ? '#ffffff' : ''); changed(); render(); }
        if (button) {
            const path = button.dataset.clear || button.closest('[data-seg-path]').dataset.segPath;
            const raw = button.dataset.clear ? button.dataset.clearValue : button.dataset.segValue;
            setPath(primary(), path, raw === 'true' ? true : raw === 'false' ? false : raw);
            changed(); render();
        }
    });
}

export async function uploadBadgeAsset(file) {
    const fontTypes = { ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2' };
    const type = fontTypes[file.name.split('.').at(-1).toLowerCase()] || file.type || 'application/octet-stream';
    const response = await fetch('/api/custom-overlays/assets', {
        method: 'POST', headers: { 'Content-Type': type, 'X-Asset-Name': file.name.replace(/[^\x20-\x7e]+/g, '-') }, body: file
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Upload failed');
    await window.OverlayShared?.loadAssetFonts?.(true);
    return result;
}

export async function pickBadgeAsset(onPick) {
    const { mountAssetBrowser } = await import('../asset-browser.js');
    const dialog = document.createElement('dialog');
    dialog.className = 'badge-assets-dialog';
    dialog.innerHTML = '<div class="builder-card-heading"><h3>Image assets</h3><button class="btn" type="button" data-close>Close</button></div><label class="field">Upload image<input type="file" accept="image/*" data-upload></label><div class="badge-assets-grid">Loading assets…</div>';
    document.body.append(dialog);
    dialog.addEventListener('close', () => { browser.destroy(); dialog.remove(); }, { once: true });
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    dialog.showModal();
    let files = [];
    const browser = mountAssetBrowser({ container: dialog, key: 'badge-images', onChange: render });
    dialog.querySelector('.builder-card-heading').after(browser.element);
    function render() {
        const list = browser.filter(files);
        dialog.querySelector('.badge-assets-grid').innerHTML = list.map(asset => `<button type="button" data-url="${esc(asset.url)}"><img src="${esc(asset.url)}" loading="lazy" decoding="async" alt=""><span>${esc(asset.label || asset.name || 'Image')}</span></button>`).join('') || '<p>No matching images. Upload one or change the filters.</p>';
    }
    const choose = url => { onPick(url); dialog.close(); };
    dialog.querySelector('[data-upload]').onchange = async event => {
        const file = event.target.files[0];
        if (file) {
            try { const result = await uploadBadgeAsset(file); if (dialog.isConnected) choose(result.url); }
            catch (error) { if (dialog.isConnected) dialog.querySelector('.badge-assets-grid').textContent = error.message; }
        }
    };
    try {
        const response = await fetch('/api/custom-overlays/assets', { cache: 'no-store' });
        const data = await response.json();
        if (!dialog.isConnected) return;
        files = (Array.isArray(data) ? data : data.assets || []).filter(asset => asset.kind === 'image' || asset.type === 'image' || /\.(png|jpe?g|gif|webp|svg)$/i.test(asset.name || asset.url || ''));
        render();
        dialog.querySelector('.badge-assets-grid').onclick = event => { const button = event.target.closest('[data-url]'); if (button) choose(button.dataset.url); };
    } catch (error) { if (dialog.isConnected) dialog.querySelector('.badge-assets-grid').textContent = error.message; }
}
