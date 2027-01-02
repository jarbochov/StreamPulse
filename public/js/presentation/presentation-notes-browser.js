const MAX_NOTES_LEN = 20000;
const BROWSE_PREFS_KEY = 'streampulse_presentation_notes_browse_prefs';

function loadBrowsePrefs() {
    try {
        return JSON.parse(localStorage.getItem(BROWSE_PREFS_KEY) || '{}') || {};
    } catch {
        return {};
    }
}

function saveBrowsePrefs(next) {
    try {
        localStorage.setItem(BROWSE_PREFS_KEY, JSON.stringify(next));
    } catch {}
}

function extractStepsForSlide(block) {
    const map = new Map();
    for (const step of block?.cue?.steps || []) {
        const idx = Number(step?.index);
        if (Number.isInteger(idx) && idx > 0) {
            map.set(idx, {
                index: idx,
                name: (step.name || '').trim() || `Step ${idx}`,
                notes: String(step.notes || '')
            });
        }
    }
    for (const el of block?.nativeCanvas?.elements || []) {
        if (el?.motion?.startMode === 'build') {
            const idx = Number(el.motion.buildIndex);
            if (Number.isInteger(idx) && idx > 0 && !map.has(idx)) {
                map.set(idx, { index: idx, name: `Step ${idx}`, notes: '' });
            }
        }
        if (el?.stepStates && typeof el.stepStates === 'object') {
            for (const rawKey of Object.keys(el.stepStates)) {
                const idx = Number.parseInt(rawKey, 10);
                if (Number.isInteger(idx) && idx > 0 && !map.has(idx)) {
                    map.set(idx, { index: idx, name: `Step ${idx}`, notes: '' });
                }
            }
        }
    }
    return [...map.values()].sort((a, b) => a.index - b.index);
}

function slideWordStats(block) {
    const parts = [String(block?.cue?.notes || '')];
    for (const step of block?.cue?.steps || []) {
        if (step?.notes) parts.push(String(step.notes));
    }
    const clean = parts.join(' ').replace(/\{\{[^}]+\}\}/g, 'word').trim();
    if (!clean) return { words: 0, seconds: 0 };
    const words = clean.split(/\s+/).filter(Boolean).length;
    return { words, seconds: Math.max(1, Math.round((words / 130) * 60)) };
}

function insertAtCursor(textarea, snippet) {
    if (!textarea) return;
    const text = String(snippet ?? '');
    const start = textarea.selectionStart ?? textarea.value.length;
    const end = textarea.selectionEnd ?? textarea.value.length;
    textarea.value = textarea.value.slice(0, start) + text + textarea.value.slice(end);
    const pos = start + text.length;
    textarea.focus();
    textarea.setSelectionRange(pos, pos);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

export function createNotesBrowser({
    els,
    initialProjectId = '',
    initialSlideId = '',
    getLiveStatus = () => ({}),
    getLiveSnapshot = () => null,
    renderFormattedNotes,
    resolvePlaceholders,
    formatClock,
    onRenderBrowseSlide = () => {},
    onEditingChange = () => {}
}) {
    const saved = loadBrowsePrefs();
    let active = false;
    let decks = [];
    let selectedProjectId = initialProjectId || saved.projectId || '';
    let selectedSlideId = initialSlideId || saved.slideId || '';
    let selectedStepIndex = 0; // 0 = Base, >0 = Step N
    let searchQuery = '';
    let sidebarCollapsed = Boolean(saved.sidebarCollapsed);
    let splitPreview = saved.splitPreview !== false;
    let editing = false;
    let editScope = 'slide'; // 'slide' | 'step:N'
    let draft = null; // { title, notes, stepNotes: { [idx]: str } }
    let dirty = false;
    let saving = false;
    let bannerTimer = 0;
    let pendingAction = null;
    let loadedOnce = false;

    function persistPrefs() {
        saveBrowsePrefs({
            projectId: selectedProjectId,
            slideId: selectedSlideId,
            sidebarCollapsed,
            splitPreview
        });
    }

    function currentDeck() {
        return decks.find(p => p.id === selectedProjectId) || decks[0] || null;
    }

    function deckSlides(deck = currentDeck()) {
        return (deck?.blocks || []).filter(b => b && b.enabled !== false && b.type !== 'spacer');
    }

    function currentSlide() {
        const slides = deckSlides();
        return slides.find(s => s.id === selectedSlideId) || slides[0] || null;
    }

    function clearBanner() {
        clearTimeout(bannerTimer);
        bannerTimer = 0;
        pendingAction = null;
        if (els.browseBanner) {
            els.browseBanner.hidden = true;
            els.browseBanner.className = 'pn-browse-banner';
            els.browseBanner.replaceChildren();
        }
    }

    function showBanner(message, kind = 'info', autoHideMs = 0) {
        if (!els.browseBanner) return;
        clearTimeout(bannerTimer);
        bannerTimer = 0;
        pendingAction = null;
        els.browseBanner.hidden = false;
        els.browseBanner.className = `pn-browse-banner${kind === 'error' ? ' is-error' : kind === 'warn' ? ' is-warn' : kind === 'ok' ? ' is-ok' : ''}`;
        const text = document.createElement('span');
        text.textContent = message;
        els.browseBanner.replaceChildren(text);
        if (autoHideMs > 0) {
            bannerTimer = setTimeout(() => {
                bannerTimer = 0;
                if (!pendingAction) clearBanner();
            }, autoHideMs);
        }
    }

    function promptUnsaved(label, proceed) {
        if (!dirty) {
            proceed();
            return;
        }
        if (!els.browseBanner) {
            proceed();
            return;
        }
        clearTimeout(bannerTimer);
        bannerTimer = 0;
        pendingAction = proceed;
        els.browseBanner.hidden = false;
        els.browseBanner.className = 'pn-browse-banner is-warn';
        const msg = document.createElement('span');
        msg.textContent = `You have unsaved script changes. Save before ${label}?`;
        const actions = document.createElement('div');
        actions.className = 'pn-banner-actions';

        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'pn-btn pn-btn-primary';
        saveBtn.textContent = 'Save & Continue';
        saveBtn.addEventListener('click', async () => {
            const ok = await saveCurrentDraft();
            if (ok) {
                const next = pendingAction;
                clearBanner();
                next?.();
            }
        });

        const discardBtn = document.createElement('button');
        discardBtn.type = 'button';
        discardBtn.className = 'pn-btn';
        discardBtn.textContent = 'Discard';
        discardBtn.addEventListener('click', () => {
            const next = pendingAction;
            dirty = false;
            draft = null;
            clearBanner();
            next?.();
        });

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'pn-btn';
        cancelBtn.textContent = 'Stay';
        cancelBtn.addEventListener('click', () => clearBanner());

        actions.append(saveBtn, discardBtn, cancelBtn);
        els.browseBanner.replaceChildren(msg, actions);
    }

    function initDraftFromSlide(slide) {
        if (!slide) {
            draft = null;
            dirty = false;
            return;
        }
        const steps = extractStepsForSlide(slide);
        const stepNotes = {};
        for (const st of steps) stepNotes[String(st.index)] = st.notes;
        draft = {
            title: String(slide.title || ''),
            notes: String(slide.cue?.notes || ''),
            stepNotes
        };
        dirty = false;
    }

    function currentDraftText() {
        if (!draft) return '';
        if (editScope.startsWith('step:')) {
            const key = editScope.slice(5);
            return draft.stepNotes[key] ?? '';
        }
        return draft.notes ?? '';
    }

    function setCurrentDraftText(value) {
        if (!draft) return;
        const clamped = String(value ?? '').slice(0, MAX_NOTES_LEN);
        if (editScope.startsWith('step:')) {
            draft.stepNotes[editScope.slice(5)] = clamped;
        } else {
            draft.notes = clamped;
        }
    }

    function updateEditStatsAndPreview() {
        const text = currentDraftText();
        const clean = text.replace(/\{\{[^}]+\}\}/g, 'word').trim();
        const words = clean ? clean.split(/\s+/).filter(Boolean).length : 0;
        const sec = words ? Math.max(1, Math.round((words / 130) * 60)) : 0;
        if (els.editStats) {
            els.editStats.textContent = `${words} word${words === 1 ? '' : 's'} · ${formatClock(sec)} read · ${text.length.toLocaleString()}/${MAX_NOTES_LEN.toLocaleString()}`;
        }
        if (els.editPreview && splitPreview) {
            if (text.trim()) {
                renderFormattedNotes(els.editPreview, text, { collectSections: false });
            } else {
                els.editPreview.replaceChildren();
                const empty = document.createElement('p');
                empty.className = 'pn-notes-empty';
                empty.textContent = 'Start typing speaker notes or insert live {{placeholders}}...';
                els.editPreview.appendChild(empty);
            }
        }
        if (els.editStatus) {
            if (saving) {
                els.editStatus.textContent = 'Saving...';
                els.editStatus.className = 'pn-edit-status';
            } else if (dirty) {
                els.editStatus.textContent = 'Unsaved changes (Ctrl/Cmd+S to save)';
                els.editStatus.className = 'pn-edit-status is-dirty';
            } else {
                els.editStatus.textContent = 'All changes saved';
                els.editStatus.className = 'pn-edit-status is-ok';
            }
        }
        if (els.editRevert) els.editRevert.disabled = !dirty || saving;
        if (els.editSave) els.editSave.disabled = saving;
    }

    function renderEditor() {
        const slide = currentSlide();
        if (!els.editorPanel) return;
        const showEditor = active && editing && Boolean(slide);
        els.editorPanel.hidden = !showEditor;
        els.app?.classList.toggle('pn-editing', showEditor);
        if (els.editToggle) {
            els.editToggle.classList.toggle('active', showEditor);
            if (els.editToggleLabel) els.editToggleLabel.textContent = showEditor ? 'View Script' : 'Edit Script';
        }
        onEditingChange(showEditor);
        if (!showEditor) return;

        if (!draft) initDraftFromSlide(slide);
        const steps = extractStepsForSlide(slide);
        if (editScope.startsWith('step:')) {
            const idx = Number(editScope.slice(5));
            if (!steps.some(s => s.index === idx)) editScope = 'slide';
        }
        if (els.editTitle) els.editTitle.value = draft.title;

        if (els.editScopeTabs) {
            els.editScopeTabs.replaceChildren();
            const makeTab = (scopeKey, label, hasText) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = `pn-step-tab${editScope === scopeKey ? ' active' : ''}`;
                btn.setAttribute('role', 'tab');
                btn.setAttribute('aria-selected', String(editScope === scopeKey));
                btn.textContent = hasText ? `${label} •` : label;
                btn.addEventListener('click', () => {
                    editScope = scopeKey;
                    selectedStepIndex = scopeKey.startsWith('step:') ? Number(scopeKey.slice(5)) : 0;
                    renderEditor();
                    els.editTextarea?.focus();
                });
                return btn;
            };
            els.editScopeTabs.appendChild(makeTab('slide', 'Slide Script (Base)', Boolean(draft.notes.trim())));
            for (const st of steps) {
                const has = Boolean((draft.stepNotes[String(st.index)] || '').trim());
                els.editScopeTabs.appendChild(makeTab(`step:${st.index}`, st.name, has));
            }
        }

        if (els.editTextarea) els.editTextarea.value = currentDraftText();
        if (els.editorWorkspace) els.editorWorkspace.classList.toggle('is-split', splitPreview);
        if (els.editPreviewPane) els.editPreviewPane.hidden = !splitPreview;
        if (els.editSplitToggle) {
            els.editSplitToggle.classList.toggle('active', splitPreview);
            els.editSplitToggle.setAttribute('aria-pressed', String(splitPreview));
        }
        updateEditStatsAndPreview();
    }

    function renderBrowseBar() {
        const deck = currentDeck();
        const slides = deckSlides(deck);
        const slide = currentSlide();
        const idx = slide ? slides.findIndex(s => s.id === slide.id) : -1;

        if (els.sidebarToggle) {
            els.sidebarToggle.classList.toggle('active', !sidebarCollapsed);
        }
        els.app?.classList.toggle('pn-sidebar-collapsed', sidebarCollapsed);

        if (els.browsePrev) els.browsePrev.disabled = idx <= 0;
        if (els.browseNext) els.browseNext.disabled = idx < 0 || idx >= slides.length - 1;
        if (els.editToggle) els.editToggle.disabled = !slide;
        if (els.browseTake) els.browseTake.disabled = !slide;
        if (els.openStudio) {
            els.openStudio.href = deck && slide
                ? `/tools/presentation-studio.html?project=${encodeURIComponent(deck.id)}&slide=${encodeURIComponent(slide.id)}`
                : '/tools/presentation-studio.html';
        }

        if (els.browseSteps) {
            const steps = slide ? extractStepsForSlide(slide) : [];
            if (!steps.length) {
                els.browseSteps.hidden = true;
                els.browseSteps.replaceChildren();
            } else {
                els.browseSteps.hidden = false;
                if (selectedStepIndex > 0 && !steps.some(s => s.index === selectedStepIndex)) {
                    selectedStepIndex = 0;
                }
                const makeBtn = (stepIdx, label) => {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = `pn-step-tab${selectedStepIndex === stepIdx ? ' active' : ''}`;
                    btn.setAttribute('role', 'tab');
                    btn.setAttribute('aria-selected', String(selectedStepIndex === stepIdx));
                    btn.textContent = label;
                    btn.addEventListener('click', () => {
                        selectedStepIndex = stepIdx;
                        if (editing) {
                            editScope = stepIdx > 0 ? `step:${stepIdx}` : 'slide';
                            renderEditor();
                        }
                        renderBrowseBar();
                        pushBrowseSlideToStage();
                    });
                    return btn;
                };
                els.browseSteps.replaceChildren(
                    makeBtn(0, 'Base'),
                    ...steps.map(st => makeBtn(st.index, st.name))
                );
            }
        }
    }

    function renderSidebar() {
        if (!els.deckSelect || !els.slideList) return;
        const deck = currentDeck();
        const slides = deckSlides(deck);
        const liveSnap = getLiveSnapshot();

        els.deckSelect.replaceChildren();
        if (!decks.length) {
            const opt = document.createElement('option');
            opt.value = '';
            opt.textContent = 'No presentations found';
            els.deckSelect.appendChild(opt);
            els.deckSelect.disabled = true;
        } else {
            els.deckSelect.disabled = false;
            for (const p of decks) {
                const opt = document.createElement('option');
                opt.value = p.id;
                opt.textContent = p.name || p.id;
                if (deck && p.id === deck.id) opt.selected = true;
                els.deckSelect.appendChild(opt);
            }
        }

        let withNotes = 0;
        let totalSec = 0;
        for (const s of slides) {
            const st = slideWordStats(s);
            if (st.words > 0) {
                withNotes++;
                totalSec += st.seconds;
            }
        }
        if (els.deckSummary) {
            els.deckSummary.textContent = slides.length
                ? `${slides.length} slide${slides.length === 1 ? '' : 's'} · ${withNotes} scripted · ~${formatClock(totalSec)} total`
                : 'No slides in this presentation';
        }

        const q = searchQuery.trim().toLowerCase();
        const filtered = slides.map((block, index) => ({ block, index })).filter(({ block }) => {
            if (!q) return true;
            const hay = [
                block.title || '',
                block.cue?.notes || '',
                ...(block.cue?.steps || []).map(s => `${s.name || ''} ${s.notes || ''}`)
            ].join(' ').toLowerCase();
            return hay.includes(q);
        });

        els.slideList.replaceChildren();
        if (!filtered.length) {
            const empty = document.createElement('div');
            empty.className = 'pn-slide-empty';
            empty.textContent = slides.length ? 'No slides match that filter.' : 'Add slides in Presentation Studio to browse and script them here.';
            els.slideList.appendChild(empty);
            return;
        }

        const frag = document.createDocumentFragment();
        const curSlide = currentSlide();
        for (const { block, index } of filtered) {
            const isSelected = curSlide?.id === block.id;
            const isLive = Boolean(liveSnap?.cueId && liveSnap.projectId === deck?.id && liveSnap.cueId === block.id);
            const steps = extractStepsForSlide(block);
            const stats = slideWordStats(block);
            const snippetRaw = String(block.cue?.notes || steps.find(s => s.notes.trim())?.notes || '').trim();
            const snippet = snippetRaw ? resolvePlaceholders(snippetRaw).replace(/\s+/g, ' ').slice(0, 96) : '';

            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `pn-slide-card${isSelected ? ' selected' : ''}${isLive ? ' is-on-air' : ''}`;
            btn.setAttribute('role', 'option');
            btn.setAttribute('aria-selected', String(isSelected));
            btn.dataset.slideId = block.id;

            const top = document.createElement('div');
            top.className = 'pn-slide-card-top';
            const num = document.createElement('span');
            num.className = 'pn-slide-card-num';
            num.textContent = String(index + 1);
            const title = document.createElement('span');
            title.className = 'pn-slide-card-title';
            title.textContent = block.title || `Slide ${index + 1}`;
            top.append(num, title);
            btn.appendChild(top);

            const meta = document.createElement('div');
            meta.className = 'pn-slide-card-meta';
            if (isLive) {
                const liveChip = document.createElement('span');
                liveChip.className = 'pn-mini-chip is-live';
                liveChip.textContent = 'ON AIR';
                meta.appendChild(liveChip);
            }
            if (steps.length) {
                const stChip = document.createElement('span');
                stChip.className = 'pn-mini-chip is-steps';
                stChip.textContent = `${steps.length} ${steps.length === 1 ? 'Step' : 'Steps'}`;
                meta.appendChild(stChip);
            }
            const noteChip = document.createElement('span');
            noteChip.className = `pn-mini-chip${stats.words > 0 ? ' is-notes' : ''}`;
            noteChip.textContent = stats.words > 0 ? `${stats.words}w · ${formatClock(stats.seconds)}` : 'No notes';
            meta.appendChild(noteChip);
            btn.appendChild(meta);

            if (snippet) {
                const snip = document.createElement('div');
                snip.className = 'pn-slide-card-snippet';
                snip.textContent = snippet;
                btn.appendChild(snip);
            }

            btn.addEventListener('click', () => {
                if (block.id === selectedSlideId) return;
                promptUnsaved('switching slides', () => {
                    selectedSlideId = block.id;
                    selectedStepIndex = 0;
                    editScope = 'slide';
                    initDraftFromSlide(currentSlide());
                    persistPrefs();
                    renderAll();
                });
            });
            frag.appendChild(btn);
        }
        els.slideList.appendChild(frag);
    }

    function pushBrowseSlideToStage() {
        if (!active) return;
        const deck = currentDeck();
        const slides = deckSlides(deck);
        const slide = currentSlide();
        const idx = slide ? slides.findIndex(s => s.id === slide.id) : -1;
        const steps = slide ? extractStepsForSlide(slide) : [];
        const activeStep = selectedStepIndex > 0 ? steps.find(s => s.index === selectedStepIndex) : null;
        const nextStep = steps.find(s => s.index > selectedStepIndex) || null;
        const nextSlide = idx >= 0 && idx < slides.length - 1 ? slides[idx + 1] : null;
        const liveSnap = getLiveSnapshot();
        const isLive = Boolean(liveSnap?.cueId && deck && liveSnap.projectId === deck.id && slide && liveSnap.cueId === slide.id);

        onRenderBrowseSlide({
            deck,
            slide,
            slideIndex: idx,
            slideCount: slides.length,
            steps,
            activeStepIndex: activeStep ? activeStep.index : 0,
            activeStepName: activeStep ? activeStep.name : 'Base',
            stepNotes: activeStep ? activeStep.notes : '',
            slideNotes: slide?.cue?.notes || '',
            nextStep,
            nextSlide,
            isLive
        });
    }

    function renderAll() {
        if (!active) return;
        renderSidebar();
        renderBrowseBar();
        renderEditor();
        pushBrowseSlideToStage();
    }

    async function loadDecks({ preserveSelection = true } = {}) {
        try {
            const res = await fetch('/api/credit-suite', { cache: 'no-store' });
            if (!res.ok) throw new Error(`Could not load presentations (${res.status})`);
            const data = await res.json();
            decks = (data.projects || []).filter(p => p && p.mode === 'presentation');
            loadedOnce = true;

            const liveSnap = getLiveSnapshot();
            if (!preserveSelection || !decks.some(p => p.id === selectedProjectId)) {
                selectedProjectId =
                    (initialProjectId && decks.some(p => p.id === initialProjectId) ? initialProjectId : '') ||
                    (liveSnap?.projectId && decks.some(p => p.id === liveSnap.projectId) ? liveSnap.projectId : '') ||
                    decks[0]?.id || '';
            }
            const slides = deckSlides();
            if (!preserveSelection || !slides.some(s => s.id === selectedSlideId)) {
                selectedSlideId =
                    (liveSnap?.projectId === selectedProjectId && liveSnap?.cueId && slides.some(s => s.id === liveSnap.cueId) ? liveSnap.cueId : '') ||
                    slides[0]?.id || '';
                selectedStepIndex = 0;
            }
            if (!dirty) initDraftFromSlide(currentSlide());
            persistPrefs();
            if (active) renderAll();
        } catch (err) {
            if (active) showBanner(err.message || 'Failed to load presentations.', 'error');
        }
    }

    async function saveCurrentDraft() {
        const deck = currentDeck();
        const slide = currentSlide();
        if (!deck || !slide || !draft || saving) return false;
        saving = true;
        updateEditStatsAndPreview();
        try {
            const res = await fetch(`/api/credit-suite/projects/${encodeURIComponent(deck.id)}/slides/${encodeURIComponent(slide.id)}/notes`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    title: draft.title,
                    notes: draft.notes,
                    stepNotes: draft.stepNotes
                })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || `Save failed (${res.status})`);
            if (data.project) {
                decks = decks.map(p => (p.id === data.project.id ? data.project : p));
            }
            dirty = false;
            initDraftFromSlide(currentSlide());
            const liveSnap = getLiveSnapshot();
            const syncedLive = Boolean(liveSnap?.cueId && liveSnap.projectId === deck.id);
            showBanner(
                syncedLive ? 'Notes saved and synced to live teleprompter (OBS visuals untouched).' : 'Slide notes saved.',
                'ok',
                3200
            );
            renderAll();
            return true;
        } catch (err) {
            showBanner(err.message || 'Could not save notes.', 'error');
            if (els.editStatus) {
                els.editStatus.textContent = err.message || 'Save failed';
                els.editStatus.className = 'pn-edit-status is-error';
            }
            return false;
        } finally {
            saving = false;
            updateEditStatsAndPreview();
        }
    }

    async function takeCurrentSlideLive() {
        const deck = currentDeck();
        const slide = currentSlide();
        if (!deck || !slide) return;
        if (dirty) {
            const ok = await saveCurrentDraft();
            if (!ok) return;
        }
        try {
            const res = await fetch('/api/credit-suite/cues/take', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ projectId: deck.id, cueId: slide.id })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || `Could not take slide live (${res.status})`);
            showBanner(`Took "${slide.title || slide.id}" live on OBS output.`, 'ok', 2800);
            renderSidebar();
            pushBrowseSlideToStage();
        } catch (err) {
            showBanner(err.message || 'Could not take slide live.', 'error');
        }
    }

    function stepSlide(delta) {
        const slides = deckSlides();
        const slide = currentSlide();
        if (!slide || !slides.length) return;
        const idx = slides.findIndex(s => s.id === slide.id);
        const next = slides[idx + delta];
        if (!next) return;
        promptUnsaved('switching slides', () => {
            selectedSlideId = next.id;
            selectedStepIndex = 0;
            editScope = 'slide';
            initDraftFromSlide(next);
            persistPrefs();
            renderAll();
        });
    }

    function toggleEditing(forceState = null) {
        if (!active) return;
        const target = forceState === null ? !editing : Boolean(forceState);
        if (target === editing) return;
        if (!target && dirty) {
            promptUnsaved('closing the editor', () => {
                editing = false;
                initDraftFromSlide(currentSlide());
                renderAll();
            });
            return;
        }
        editing = target;
        if (editing) {
            editScope = selectedStepIndex > 0 ? `step:${selectedStepIndex}` : 'slide';
            initDraftFromSlide(currentSlide());
        }
        renderAll();
        if (editing) requestAnimationFrame(() => els.editTextarea?.focus());
    }

    // Event bindings
    els.deckSelect?.addEventListener('change', () => {
        const nextDeckId = els.deckSelect.value;
        if (!nextDeckId || nextDeckId === selectedProjectId) return;
        promptUnsaved('switching decks', () => {
            selectedProjectId = nextDeckId;
            const slides = deckSlides();
            selectedSlideId = slides[0]?.id || '';
            selectedStepIndex = 0;
            editScope = 'slide';
            initDraftFromSlide(currentSlide());
            persistPrefs();
            renderAll();
        });
    });

    els.slideSearch?.addEventListener('input', () => {
        searchQuery = els.slideSearch.value || '';
        renderSidebar();
    });

    els.sidebarToggle?.addEventListener('click', () => {
        sidebarCollapsed = !sidebarCollapsed;
        persistPrefs();
        renderBrowseBar();
    });

    els.browsePrev?.addEventListener('click', () => stepSlide(-1));
    els.browseNext?.addEventListener('click', () => stepSlide(1));
    els.editToggle?.addEventListener('click', () => toggleEditing());
    els.browseTake?.addEventListener('click', () => { void takeCurrentSlideLive(); });

    els.editTitle?.addEventListener('input', () => {
        if (!draft) return;
        draft.title = els.editTitle.value.slice(0, 200);
        dirty = true;
        updateEditStatsAndPreview();
    });

    els.editTextarea?.addEventListener('input', () => {
        if (!draft) return;
        setCurrentDraftText(els.editTextarea.value);
        dirty = true;
        updateEditStatsAndPreview();
    });

    els.editPickVar?.addEventListener('click', () => {
        if (!els.editTextarea || !window.PlaceholderPicker?.open) return;
        window.PlaceholderPicker.open({
            getStatus: getLiveStatus,
            title: 'Insert Live Placeholder into Speaker Notes',
            onPick: token => {
                if (window.PlaceholderPicker?.insertInto) {
                    window.PlaceholderPicker.insertInto(els.editTextarea, token);
                } else {
                    const wrapped = /^\{\{.*\}\}$/.test(String(token)) ? String(token) : `{{${token}}}`;
                    insertAtCursor(els.editTextarea, wrapped);
                }
            }
        });
    });

    els.editorPanel?.querySelectorAll('[data-pn-insert]').forEach(btn => {
        btn.addEventListener('click', () => insertAtCursor(els.editTextarea, btn.dataset.pnInsert));
    });

    els.editSplitToggle?.addEventListener('click', () => {
        splitPreview = !splitPreview;
        persistPrefs();
        renderEditor();
    });

    els.editRevert?.addEventListener('click', () => {
        initDraftFromSlide(currentSlide());
        clearBanner();
        renderEditor();
    });

    els.editSave?.addEventListener('click', () => { void saveCurrentDraft(); });
    els.editDone?.addEventListener('click', () => toggleEditing(false));

    return {
        async setActive(nextActive) {
            const flag = Boolean(nextActive);
            if (active === flag) return;
            active = flag;
            if (els.sidebar) els.sidebar.hidden = !active;
            if (els.browseBar) els.browseBar.hidden = !active;
            if (!active) {
                editing = false;
                clearBanner();
                if (els.editorPanel) els.editorPanel.hidden = true;
                els.app?.classList.remove('pn-editing', 'pn-sidebar-collapsed');
                onEditingChange(false);
                return;
            }
            if (!loadedOnce) {
                await loadDecks({ preserveSelection: true });
            } else {
                renderAll();
            }
        },
        isActive: () => active,
        isEditing: () => active && editing,
        isDirty: () => dirty,
        confirmLeave(label, proceed) {
            promptUnsaved(label, proceed);
        },
        stepSlide,
        toggleEditing,
        save: saveCurrentDraft,
        refreshLiveIndicators() {
            if (!active) return;
            renderSidebar();
            pushBrowseSlideToStage();
        },
        refreshPlaceholders() {
            if (!active) return;
            if (editing) updateEditStatsAndPreview();
            else pushBrowseSlideToStage();
            renderSidebar();
        },
        handleProjectUpdate(payload) {
            if (!Array.isArray(payload?.projects)) return;
            decks = payload.projects.filter(p => p && p.mode === 'presentation');
            loadedOnce = true;
            if (!dirty) initDraftFromSlide(currentSlide());
            if (active) renderAll();
        },
        destroy() {
            clearTimeout(bannerTimer);
        }
    };
}
