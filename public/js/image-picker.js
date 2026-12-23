/* Shared image picker: choose from the asset library or upload a file from this computer. */
(function () {
    const STYLE_ID = 'image-picker-style';

    function injectStyle() {
        if (document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
.mp-backdrop { position: fixed; inset: 0; background: rgba(0,0,0,.6); z-index: 100000; display: flex; align-items: center; justify-content: center; padding: 16px; }
.mp-dialog { background: var(--bg-card, #1c2128); color: var(--text, #e6edf3); border: 1px solid var(--border, #30363d); border-radius: 10px; width: min(720px, 100%); max-height: min(640px, 90vh); display: flex; flex-direction: column; box-shadow: 0 20px 60px rgba(0,0,0,.5); }
.mp-head, .mp-foot { display: flex; gap: 8px; padding: 12px; align-items: center; }
.mp-head { flex-wrap: wrap; border-bottom: 1px solid var(--border, #30363d); }
.mp-foot { border-top: 1px solid var(--border, #30363d); font-size: 12px; color: var(--text-muted, #8b949e); }
.mp-head input[type=search] { flex: 1; min-width: 0; padding: 8px 10px; background: var(--bg-inset, #0d1117); border: 1px solid var(--border, #30363d); border-radius: 6px; color: inherit; font: inherit; }
.mp-dialog button, .mp-upload { background: var(--bg-raised, #21262d); color: inherit; border: 1px solid var(--border, #30363d); border-radius: 6px; padding: 7px 12px; cursor: pointer; font: inherit; }
.mp-grid { overflow: auto; padding: 12px; display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 8px; }
.mp-grid button { padding: 0; overflow: hidden; display: flex; flex-direction: column; text-align: left; background: var(--bg-inset, #0d1117); }
.mp-grid button:hover, .mp-grid button:focus-visible, .mp-grid button.on { border-color: var(--accent, #58a6ff); outline: none; }
.mp-thumb { height: 84px; background: repeating-conic-gradient(#2a2f36 0 25%, #1c2128 0 50%) 0 0 / 14px 14px; }
.mp-thumb img, .mp-thumb video { width: 100%; height: 100%; object-fit: contain; display: block; }
.mp-cap { padding: 4px 6px; font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mp-empty { grid-column: 1 / -1; text-align: center; color: var(--text-muted, #8b949e); padding: 20px; }
.mp-status { margin-right: auto; }
.mf { display: flex; flex-direction: column; gap: 6px; flex: 1; min-width: 0; }
.mf-tabs { display: inline-flex; border: 1px solid var(--border, #30363d); border-radius: 6px; overflow: hidden; align-self: flex-start; }
.mf-tabs button { background: transparent; color: inherit; border: 0; padding: 4px 10px; cursor: pointer; font: inherit; font-size: 12px; }
.mf-tabs button[aria-pressed=true] { background: var(--accent, #58a6ff); color: #fff; }
.mf-body { display: flex; flex-direction: column; gap: 6px; }
.mf-row { display: flex; gap: 6px; align-items: center; }
.mf-row input[type=text] { flex: 1; min-width: 0; }
.mf-hint { font-size: 11px; color: var(--text-muted, #8b949e); }
.mf-preview { max-width: 12rem; max-height: 6rem; border: 1px solid var(--border, #30363d); border-radius: 6px; align-self: flex-start; }`;
        document.head.appendChild(style);
    }

    const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const safeHeaderName = name => String(name || 'asset').replace(/[^\x20-\x7E]/g, '-').slice(0, 180) || 'asset';
    const safeDecode = s => { try { return decodeURIComponent(String(s || '')); } catch { return String(s || ''); } };

    let activeClose = null;

    function open({ value = '', kind = 'image', onPick }) {
        injectStyle();
        if (typeof activeClose === 'function') {
            try { activeClose(); } catch {}
        }
        const isVideo = kind === 'video';
        const isAudio = kind === 'audio';
        const isMedia = kind === 'media';
        const noun = isVideo ? 'video' : (isAudio ? 'audio file' : (isMedia ? 'media file' : 'image'));
        const plural = isVideo ? 'Videos' : (isAudio ? 'Audio files' : (isMedia ? 'Images and videos' : 'Images'));
        const accept = isVideo
            ? 'video/mp4,video/webm,video/ogg'
            : (isAudio
                ? 'audio/*,.mp3,.wav,.m4a,.aac,.oga'
                : (isMedia ? 'image/*,video/mp4,video/webm,video/ogg' : 'image/*'));
        const browserKey = isVideo ? 'videos' : (isAudio ? 'audio' : (isMedia ? 'media' : 'images'));

        const backdrop = document.createElement('div');
        backdrop.className = 'mp-backdrop';
        backdrop.innerHTML = `<div class="mp-dialog" role="dialog" aria-label="Choose a ${noun}">
            <div class="mp-head"><input type="search" placeholder="Filter by name" aria-label="Filter ${plural.toLowerCase()}"><label class="mp-upload">Upload from computer<input type="file" accept="${accept}" hidden></label><button type="button" data-clear>Clear</button><button type="button" data-close>Cancel</button></div>
            <div class="mp-grid" role="listbox"><div class="mp-empty">Loading…</div></div>
            <div class="mp-foot"><span class="mp-status">${plural} from the Asset Library. Uploads are saved there too.</span><a href="/assets.html" target="_blank" rel="noopener" style="color:var(--accent,#58a6ff);text-decoration:none;font-weight:600;">Manage Library</a></div>
        </div>`;
        const input = backdrop.querySelector('input[type=search]');
        const file = backdrop.querySelector('input[type=file]');
        const grid = backdrop.querySelector('.mp-grid');
        const status = backdrop.querySelector('.mp-status');
        let assets = [];
        let closed = false, loaded = false, browser = null;
        let previewAudio = null;
        let previewAudioUrl = '';
        const stopPreviewAudio = () => {
            if (previewAudio) {
                try { previewAudio.pause(); previewAudio.removeAttribute('src'); previewAudio.load(); } catch {}
                previewAudio = null;
                previewAudioUrl = '';
            }
        };
        import('/js/asset-browser.js').then(({ mountAssetBrowser }) => {
            if (closed) return;
            browser = mountAssetBrowser({ search: input, key: browserKey, onChange: draw });
            backdrop.querySelector('input[type=search]')?.focus();
            if (loaded) draw();
        }).catch(() => {
            if (!closed) grid.innerHTML = '<div class="mp-empty">Could not load browsing controls. Close and try again.</div>';
        });

        const close = () => {
            if (closed) return;
            closed = true;
            if (activeClose === close) activeClose = null;
            stopPreviewAudio();
            browser?.destroy();
            grid.innerHTML = '';
            assets = [];
            backdrop.remove();
            document.removeEventListener('keydown', onKey, true);
        };
        activeClose = close;
        const pick = url => { close(); onPick && onPick(url); };
        function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }

        function draw() {
            if (!browser) return;
            const list = browser.filter(assets);
            grid.innerHTML = list.length ? '' : `<div class="mp-empty">No ${plural.toLowerCase()} match. Change the search or tag, or upload a ${noun}.</div>`;
            list.forEach(a => {
                const b = document.createElement('button');
                b.type = 'button';
                b.setAttribute('role', 'option');
                if (a.url === value) b.classList.add('on');
                if (a.kind === 'audio') {
                    const isPlayingThis = previewAudio && previewAudioUrl === a.url && !previewAudio.paused;
                    b.innerHTML = `<div class="mp-thumb" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;position:relative;">
                        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" style="color:var(--accent,#58a6ff);opacity:0.9;"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>
                        <span data-audio-preview style="font-size:10px;padding:2px 8px;border-radius:999px;border:1px solid var(--border,#30363d);background:var(--bg-card,#1c2128);color:var(--text,#e6edf3);">${isPlayingThis ? 'Stop' : 'Preview'}</span>
                    </div><div class="mp-cap" title="${esc(a.label || a.name)}">${esc(a.label || a.name)}</div>`;
                    const prevBtn = b.querySelector('[data-audio-preview]');
                    prevBtn.addEventListener('click', ev => {
                        ev.stopPropagation();
                        if (previewAudio && previewAudioUrl === a.url && !previewAudio.paused) {
                            stopPreviewAudio();
                            draw();
                            return;
                        }
                        stopPreviewAudio();
                        previewAudio = new Audio(a.url);
                        previewAudioUrl = a.url;
                        previewAudio.onended = () => { stopPreviewAudio(); if (!closed) draw(); };
                        previewAudio.play().catch(() => {});
                        draw();
                    });
                } else {
                    const thumb = a.kind === 'video'
                        ? `<video src="${esc(a.url)}" muted preload="metadata"></video>`
                        : `<img src="${esc(a.url)}" alt="" loading="lazy" decoding="async">`;
                    b.innerHTML = `<div class="mp-thumb">${thumb}</div><div class="mp-cap" title="${esc(a.label || a.name)}">${esc(a.label || a.name)}</div>`;
                }
                b.onclick = () => pick(a.url);
                grid.appendChild(b);
            });
        }

        fetch('/api/custom-overlays/assets', { cache: 'no-store' })
            .then(r => {
                if (!r.ok) throw new Error(`HTTP ${r.status}`);
                return r.json();
            })
            .then(list => {
                if (!closed) {
                    const arr = Array.isArray(list) ? list : (list?.assets || []);
                    assets = arr.filter(a => (isMedia ? (a.kind === 'image' || a.kind === 'video') : a.kind === kind));
                    loaded = true;
                    draw();
                }
            })
            .catch(() => { if (!closed) grid.innerHTML = '<div class="mp-empty">Could not load the Asset Library.</div>'; });

        file.addEventListener('change', async () => {
            const f = file.files[0];
            if (!f) return;
            status.textContent = 'Uploading…';
            try {
                const res = await fetch('/api/custom-overlays/assets', {
                    method: 'POST',
                    headers: { 'Content-Type': f.type || 'application/octet-stream', 'X-Asset-Name': safeHeaderName(f.name) },
                    body: f
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(data.error || 'Upload failed');
                if (!closed) pick(data.url);
            } catch (err) {
                if (!closed) status.textContent = err.message;
            } finally {
                file.value = '';
            }
        });

        backdrop.querySelector('[data-clear]').onclick = () => pick('');
        backdrop.querySelector('[data-close]').onclick = close;
        backdrop.addEventListener('mousedown', e => { if (e.target === backdrop) close(); });
        document.addEventListener('keydown', onKey, true);
        document.body.appendChild(backdrop);
        input.focus();
    }

    const LOCAL = '/local-file?path=';
    const friendly = url => safeDecode(String(url).split('/').pop()).replace(/^[a-z0-9]{6,}-/, '');

    // Turns a hidden/text input into a three-way image source field: library, file on this computer, or web URL.
    function mount(input) {
        injectStyle();
        input.type = 'hidden';
        const host = document.createElement('div');
        host.className = 'mf';
        input.after(host);
        const kindOf = v => !v ? 'library' : v.startsWith('/custom-overlay-assets/') ? 'library' : v.startsWith(LOCAL) ? 'file' : 'url';
        let tab = kindOf(input.value);
        const set = v => { input.value = v; input.dispatchEvent(new Event('change', { bubbles: true })); draw(); };

        function draw() {
            const v = input.value;
            host.innerHTML = `<div class="mf-tabs">${[['library', 'Library & upload'], ['file', 'File on computer'], ['url', 'Web URL']].map(([k, l]) => `<button type="button" data-tab="${k}" aria-pressed="${tab === k}">${l}</button>`).join('')}</div><div class="mf-body"></div>`;
            const body = host.querySelector('.mf-body');
            if (tab === 'file') {
                body.innerHTML = `<div class="mf-row"><input type="text" placeholder="/Users/you/Pictures/logo.png" spellcheck="false" value="${esc(v.startsWith(LOCAL) ? safeDecode(v.slice(LOCAL.length)) : '')}"><button type="button" class="btn" data-browse style="width:auto;padding:0.2rem 0.6rem;">Browse…</button></div><div class="mf-hint">Uses the file in place, nothing is uploaded. If you move or delete it, the image disappears.</div>`;
                const t = body.querySelector('input');
                t.onchange = () => t.value.trim() && set(LOCAL + encodeURIComponent(t.value.trim()));
                body.querySelector('[data-browse]').onclick = async e => {
                    const b = e.currentTarget; b.disabled = true; b.textContent = 'Choosing…';
                    try {
                        const r = await fetch('/api/system/choose-file', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'media' }) });
                        const d = await r.json().catch(() => ({}));
                        if (d.path) { set(LOCAL + encodeURIComponent(d.path)); return; }
                    } catch { /* fall through */ }
                    b.disabled = false; b.textContent = 'Browse…';
                };
            } else if (tab === 'url') {
                body.innerHTML = '<div class="mf-row"><input type="text" placeholder="https://example.com/image.png" spellcheck="false"></div>';
                const t = body.querySelector('input');
                t.value = kindOf(v) === 'url' ? v : '';
                t.onchange = () => set(t.value.trim());
            } else {
                body.innerHTML = `<div class="mf-row"><input type="text" readonly placeholder="Nothing chosen" value="${esc(v.startsWith('/custom-overlay-assets/') ? friendly(v) : '')}"><button type="button" class="btn" data-lib style="width:auto;padding:0.2rem 0.6rem;">Library…</button><label class="btn" style="width:auto;padding:0.2rem 0.6rem;cursor:pointer;margin:0;">Upload new…<input type="file" accept="image/*" hidden></label></div><div class="mf-hint">Pick from the Asset Library or upload a new image (saved to the library).</div>`;
                const hint = body.querySelector('.mf-hint');
                body.querySelector('[data-lib]').onclick = () => open({ value: v, onPick: set });
                body.querySelector('input[type=file]').onchange = async e => {
                    const f = e.target.files[0]; if (!f) return;
                    if (hint) hint.textContent = 'Uploading…';
                    try {
                        const r = await fetch('/api/custom-overlays/assets', { method: 'POST', headers: { 'Content-Type': f.type || 'application/octet-stream', 'X-Asset-Name': safeHeaderName(f.name) }, body: f });
                        const d = await r.json().catch(() => ({}));
                        if (!r.ok) throw new Error(d.error || 'Upload failed');
                        set(d.url);
                    } catch (err) {
                        if (hint) hint.textContent = err.message || 'Upload failed';
                    } finally {
                        e.target.value = '';
                    }
                };
            }
            if (v) {
                const img = document.createElement('img');
                img.className = 'mf-preview'; img.alt = ''; img.src = v;
                img.onerror = () => { img.style.display = 'none'; };
                body.appendChild(img);
                const clear = document.createElement('button');
                clear.type = 'button'; clear.className = 'btn'; clear.textContent = 'Remove image';
                clear.style.cssText = 'width:auto;padding:0.15rem 0.6rem;align-self:flex-start;';
                clear.onclick = () => set('');
                body.appendChild(clear);
            }
            host.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; draw(); });
        }
        draw();
    }

    window.ImagePicker = { open, mount };
})();
