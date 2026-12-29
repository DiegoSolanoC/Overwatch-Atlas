/**
 * Floating heroes-archive intel (left) and connections (right) on the Gallery stage.
 * Local dev: each panel has its own Edit / Save / Cancel.
 */

import { createHeroBirthdayFieldSet } from '../../system-interface/interface-shared/bio-archive/HeroBirthdayFieldSet.js';
import { getHeroBirthdayRawFromEntry } from '../../system-interface/interface-shared/bio-archive/HeroBirthdayAge.js';
import { isHeroBiographyLocalDev } from './heroBiographyLocalDev.js';
import {
    saveBioArchiveEntryPatchFromBiographyStage,
    saveBioArchiveConnectionCanvasFromGallery,
} from './heroBiographyArchivePersist.js?v=2';
import { createGalleryIntelCategoryControls } from './galleryIntelCategoryControls.js';
import { createHeroRoleIcon } from '../../shared/hero-role-select/heroRoleIcons.js';
import { refreshHeroBiographyCategoryChipsIfActive } from './HeroBiographyHeroFilterBar.js?v=71';
import { transferGalleryEntityKindFromUi } from './galleryEntityKindTransfer.js?v=15';
import {
    archiveEntryWithConnections,
    resolveConnectionsForArchiveEntry,
    saveCodexConnectionsForSubject,
} from '../../codex/codex-connections/CodexConnectionAccess.js';
import {
    clearHeroBiographyConnectionsView,
    renderHeroBiographyConnectionsView,
} from './heroBiographyArchiveConnectionsView.js?v=2';
import { createGalleryConnectionCanvas } from './galleryConnectionCanvas.js?v=2';
import { refreshGalleryConnectionPortraitLooks } from './heroBiographyConnectionPortraitLooks.js';
import { createInfoDescriptionTextScaleControls } from '../../system-interface/interface-shared/accessibility/infoDescriptionTextScale.js';
import { listDisplayableConnectionEntities } from './galleryConnectionCanvasModel.js';
import {
    resetAllGalleryConnectionCanvasesToCodex,
    resetGalleryConnectionCanvasToCodex,
} from './galleryConnectionCanvasReset.js?v=2';
import { normalizeBioBiographyCategory } from './bioBiographyCategories.js';
import {
    clearBioArchiveEventsCache,
    findBioArchiveEntryByFilterKey,
    getHeroArchiveBioDescription,
    getHeroArchiveBirthdayAgeDisplay,
    loadBioArchiveEvents,
} from './heroBiographyArchiveData.js?v=2';
import {
    configureHeroBiographyArchiveIoBar,
    createGalleryArchiveIoButtonGroup,
    destroyGalleryArchiveIoControls,
} from './heroBiographyArchiveIoBar.js?v=14';
import {
    intelPerfBegin,
    intelPerfEnd,
    intelPerfMark,
} from './intelEntitySwapPerfProbe.js';
import {
    chaptersForIntel,
    chaptersForSave,
    createEmptyChapter,
    readIntelChapterEditor,
    renderIntelChapterEditor,
    renderIntelChapterView,
} from './heroBiographyChapters.js';

/** @type {HTMLElement | null} */
let intelPanelEl = null;

/** @type {HTMLElement | null} */
let connectionsPanelEl = null;

/** @type {HTMLElement | null} */
let intelToolbarEl = null;

/** @type {HTMLButtonElement | null} */
let intelEditBtn = null;

/** @type {HTMLButtonElement | null} */
let intelSaveBtn = null;

/** @type {HTMLButtonElement | null} */
let intelCancelBtn = null;

/** @type {HTMLElement | null} */
let connectionsToolbarEl = null;

/** @type {HTMLButtonElement | null} */
let connectionsEditBtn = null;

/** @type {HTMLButtonElement | null} */
let connectionsSaveBtn = null;

/** @type {HTMLButtonElement | null} */
let connectionsCancelBtn = null;

/** @type {HTMLElement | null} */
let viewBirthdayMetaEl = null;

/** @type {HTMLElement | null} */
let viewCategoryMetaEl = null;

/** @type {HTMLElement | null} */
let editBirthdayEl = null;

/** @type {ReturnType<typeof createGalleryIntelCategoryControls> | null} */
let categoryControls = null;

/** @type {ReturnType<typeof createHeroBirthdayFieldSet> | null} */
let birthdayFields = null;

/** @type {HTMLElement | null} */
let viewBodyEl = null;

/** @type {HTMLElement | null} */
let viewChaptersEl = null;

/** @type {HTMLElement | null} */
let editChaptersEl = null;

/** @type {HTMLElement | null} */
let connectionsViewEl = null;

/** @type {HTMLElement | null} */
let connectionsBodyEl = null;

/** @type {HTMLElement | null} */
let connectionsEditEl = null;

/** @type {HTMLElement | null} */
let connectionsEditMount = null;

/** @type {'one' | 'all'} */
let chapterViewMode = 'one';

/** @type {number} */
let selectedChapterIndex = 0;

/** @type {string} */
let chapterViewKey = '';

/** @type {{ id: string, title: string, body: string }[]} */
let editingChapters = [];

/** @type {HTMLElement | null} */
let intelScrollEl = null;

/** @type {HTMLElement | null} */
let intelEmptyEl = null;

/** @type {HTMLElement | null} */
let connectionsEmptyEl = null;

/** @type {HTMLElement | null} */
let connectionsListWrapEl = null;

/** @type {HTMLElement | null} */
let connectionsPanesEl = null;

/** @type {HTMLElement | null} */
let connectionsCanvasMountEl = null;

/** @type {HTMLElement | null} */
let connectionsViewToggleEl = null;

/** @type {ReturnType<typeof createGalleryConnectionCanvas> | null} */
let connectionsCanvasController = null;

/** @type {HTMLButtonElement | null} */
let connectionsResetAllBtn = null;

/** @type {'list' | 'canvas'} */
let connectionsViewMode = 'list';

let canvasLayoutSaveInFlight = false;

/** @type {object | null} */
let currentEntry = null;

/** Entry with resolved Codex connections (same data as list view). */
/** @type {object | null} */
let currentViewEntry = null;

/** @type {import('./bioBiographyCategories.js').BioBiographyArchiveCategory} */
let currentCategory = 'heroes';

/** @type {string | null} */
let currentFilterKey = null;

/** @type {string} */
let currentDisplayName = '';

let isIntelEditing = false;

let isConnectionsEditing = false;

/** @type {{ description: string, birthdayRaw: string } | null} */
let intelEditDraft = null;

let intelSaveInFlight = false;

let connectionsSaveInFlight = false;

let loadGeneration = 0;

function canEditGalleryArchive() {
    return isHeroBiographyLocalDev();
}

/**
 * @param {HTMLElement | null} panel
 * @param {boolean} show
 */
function setPanelVisible(panel, show) {
    if (!panel) return;
    panel.classList.toggle('is-visible', show);
    panel.setAttribute('aria-hidden', show ? 'false' : 'true');
}

function setIntelPanelVisible(show) {
    setPanelVisible(intelPanelEl, show);
}

function setConnectionsPanelVisible(show) {
    setPanelVisible(connectionsPanelEl, show);
}

function setBirthdayFieldsEnabled(enabled) {
    if (!birthdayFields) return;
    birthdayFields.dayInput.disabled = !enabled;
    birthdayFields.monthInput.disabled = !enabled;
    birthdayFields.yearInput.disabled = !enabled;
}

function setIntelEditingMode(editing) {
    isIntelEditing = editing;
    if (!intelPanelEl) return;
    intelPanelEl.classList.toggle('is-editing', editing);
    const isHero = currentCategory === 'heroes';
    if (viewBirthdayMetaEl) viewBirthdayMetaEl.hidden = editing || !isHero;
    if (viewCategoryMetaEl) viewCategoryMetaEl.hidden = editing;
    if (editBirthdayEl) {
        const showBirthday = editing && isHero;
        editBirthdayEl.hidden = !showBirthday;
        editBirthdayEl.classList.toggle('is-active', showBirthday);
    }
    setBirthdayFieldsEnabled(editing && isHero);
    categoryControls?.setVisible(editing);
    if (intelEditBtn) intelEditBtn.hidden = editing;
    if (intelSaveBtn) intelSaveBtn.hidden = !editing;
    if (intelCancelBtn) intelCancelBtn.hidden = !editing;
    refreshIntelViewVisibility();
    if (intelEmptyEl) intelEmptyEl.hidden = editing;
}

function refreshIntelViewVisibility() {
    const showingEditor = isIntelEditing;
    const hasChapters = !!(viewChaptersEl && viewChaptersEl.childElementCount > 0);
    if (editChaptersEl) editChaptersEl.hidden = !showingEditor;
    if (viewChaptersEl) viewChaptersEl.hidden = showingEditor || !hasChapters;
    if (viewBodyEl) viewBodyEl.hidden = showingEditor || hasChapters;
}

function setConnectionsEditingMode(editing) {
    isConnectionsEditing = editing;
    if (!connectionsPanelEl) return;
    connectionsPanelEl.classList.toggle('is-editing', editing);
    if (connectionsViewEl) connectionsViewEl.hidden = editing;
    if (connectionsEditEl) connectionsEditEl.hidden = !editing;
    if (connectionsEditBtn) connectionsEditBtn.hidden = editing;
    if (connectionsSaveBtn) connectionsSaveBtn.hidden = !editing;
    if (connectionsCancelBtn) connectionsCancelBtn.hidden = !editing;
    if (connectionsEmptyEl) connectionsEmptyEl.hidden = editing;
    if (connectionsViewToggleEl) connectionsViewToggleEl.hidden = editing;
    if (editing && connectionsViewMode === 'canvas') {
        setConnectionsViewMode('list');
    }
}

/**
 * @param {object | null} entry
 * @returns {Promise<object | null>}
 */
async function resolveViewEntryForConnections(entry) {
    const cat = normalizeBioBiographyCategory(currentCategory);
    if (!entry || !(cat === 'heroes' || cat === 'factions' || cat === 'npcs')) {
        return entry;
    }
    const connections = await resolveConnectionsForArchiveEntry(
        cat,
        entry,
        currentDisplayName,
    );
    return archiveEntryWithConnections(entry, cat, connections);
}

/**
 * Sync List/Canvas pane visibility. Canvas stays layout-warm while inactive
 * (absolute + invisible) so List→Canvas does not rebuild from a zero-size mount.
 * @param {'list' | 'canvas'} mode
 */
function applyConnectionsPaneVisibility(mode) {
    const canvasActive = mode === 'canvas';
    if (connectionsListWrapEl) {
        connectionsListWrapEl.hidden = canvasActive;
        connectionsListWrapEl.classList.toggle('is-active-pane', !canvasActive);
    }
    if (connectionsCanvasMountEl) {
        connectionsCanvasMountEl.hidden = false;
        connectionsCanvasMountEl.classList.toggle('is-active-pane', canvasActive);
        connectionsCanvasMountEl.classList.toggle('is-warm-pane', !canvasActive);
        connectionsCanvasMountEl.setAttribute('aria-hidden', canvasActive ? 'false' : 'true');
    }
}

/**
 * @param {'list' | 'canvas'} mode
 */
function setConnectionsViewMode(mode) {
    connectionsViewMode = mode === 'canvas' ? 'canvas' : 'list';
    applyConnectionsPaneVisibility(connectionsViewMode);
    if (connectionsViewToggleEl) {
        connectionsViewToggleEl.querySelectorAll('[data-conn-view]').forEach((btn) => {
            const isActive = btn.getAttribute('data-conn-view') === connectionsViewMode;
            btn.classList.toggle('is-active', isActive);
            btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
        });
    }
    if (connectionsViewMode === 'canvas') {
        const already =
            connectionsCanvasController?.isLoadedFor?.(
                currentViewEntry ?? currentEntry,
                currentCategory,
                currentFilterKey || '',
            );
        if (already) {
            connectionsCanvasController.resumeView();
            requestAnimationFrame(() => {
                connectionsCanvasMountEl?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            });
            applyConnectionsEmptyState(currentViewEntry ?? currentEntry);
            return;
        }
        void refreshConnectionsCanvas().then(() => {
            requestAnimationFrame(() => {
                connectionsCanvasMountEl?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            });
        });
    } else {
        connectionsCanvasController?.pauseView?.();
        applyConnectionsEmptyState(currentViewEntry ?? currentEntry);
    }
}

/**
 * View-mode node click: open that entity's Intel page.
 * @param {{ kind?: string, name?: string } | null | undefined} entity
 */
async function openIntelPageFromConnectionNode(entity) {
    const name = String(entity?.name || '').trim();
    if (!name) return;
    const rawKind = String(entity?.kind || 'hero').toLowerCase();
    const kind = rawKind === 'faction' || rawKind === 'factions'
        ? 'factions'
        : rawKind === 'npc' || rawKind === 'npcs'
            ? 'npcs'
            : 'heroes';
    const mod = await import('./openBioEntityInGallery.js');
    await mod.focusBioEntityInOpenGallery(kind, name);
}

/**
 * @param {{ kind?: string, name?: string } | null | undefined} entity
 */
function highlightGalleryConnectionListRow(entity) {
    const name = String(entity?.name || '').trim();
    if (!name || !connectionsBodyEl) return;
    setConnectionsViewMode('list');
    const highlight = window.__SlideBioConnections?.highlightBioConnectionRow;
    const row = typeof highlight === 'function'
        ? highlight(connectionsBodyEl, { kind: entity?.kind || 'hero', name })
        : null;
    row?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
}

/**
 * Ensure the gallery canvas controller exists (shared by show + prewarm).
 */
function ensureConnectionsCanvasController() {
    if (!connectionsCanvasMountEl) return null;
    if (!connectionsCanvasController) {
        connectionsCanvasController = createGalleryConnectionCanvas(connectionsCanvasMountEl, {
            canEdit: canEditGalleryArchive(),
            onDirty: () => {
                const saveBtn = connectionsCanvasController?.getSaveButton();
                if (saveBtn) {
                    saveBtn.hidden = !canEditGalleryArchive()
                        || connectionsCanvasController?.isNodeEditMode?.() === false;
                }
            },
            onViewParked: () => {
                if (canEditGalleryArchive()) {
                    void handleCanvasLayoutSave({ parked: true });
                    return;
                }
                const snapshot = connectionsCanvasController?.collectSnapshot?.();
                if (snapshot && currentViewEntry) {
                    currentViewEntry = {
                        ...currentViewEntry,
                        connectionCanvas: snapshot,
                    };
                }
                window.updateAppStatus?.('Canvas view parked for this session.', 'success');
            },
            onViewNodeActivate: (entity) => {
                void openIntelPageFromConnectionNode(entity);
            },
            onViewCordActivate: (entity) => {
                highlightGalleryConnectionListRow(entity);
            },
        });
        const canvasSaveBtn = connectionsCanvasController.getSaveButton();
        canvasSaveBtn?.addEventListener('click', () => void handleCanvasLayoutSave());
        const canvasResetBtn = connectionsCanvasController.getResetCodexButton();
        canvasResetBtn?.addEventListener('click', () => void handleCanvasResetToCodex());
    }
    return connectionsCanvasController;
}

/**
 * @param {object | null} [presetViewEntry] Pre-resolved entry (e.g. from renderConnectionsBody).
 * @param {{ prewarm?: boolean }} [opts]
 */
async function refreshConnectionsCanvas(presetViewEntry, opts = {}) {
    if (!connectionsCanvasMountEl) return;
    if (!opts.prewarm && connectionsViewMode !== 'canvas') return;

    intelPerfBegin(opts.prewarm ? 'canvasPrewarmLoad' : 'canvasActiveLoad');
    const viewEntry = presetViewEntry ?? await resolveViewEntryForConnections(currentEntry);
    currentViewEntry = viewEntry;

    const controller = ensureConnectionsCanvasController();
    if (!controller) {
        intelPerfEnd(opts.prewarm ? 'canvasPrewarmLoad' : 'canvasActiveLoad');
        return;
    }

    if (
        opts.prewarm
        && controller.isLoadedFor?.(viewEntry, currentCategory, currentFilterKey || '')
    ) {
        intelPerfMark('canvasLoad:skipped-already-loaded');
        intelPerfEnd(opts.prewarm ? 'canvasPrewarmLoad' : 'canvasActiveLoad');
        return;
    }

    await controller.load(
        viewEntry,
        currentCategory,
        currentDisplayName,
        currentFilterKey || '',
        viewEntry?.connectionCanvas,
        { prewarm: opts.prewarm === true || connectionsViewMode !== 'canvas' },
    );
    void refreshGalleryConnectionPortraitLooks();
    if (!opts.prewarm) applyConnectionsEmptyState(viewEntry);
    intelPerfEnd(opts.prewarm ? 'canvasPrewarmLoad' : 'canvasActiveLoad');
}

/** @type {number} */
let canvasPrewarmGeneration = 0;
/** @type {number | ReturnType<typeof requestIdleCallback> | null} */
let canvasPrewarmHandle = null;
/** @type {'idle' | 'timeout' | null} */
let canvasPrewarmKind = null;

function cancelScheduledCanvasPrewarm() {
    if (canvasPrewarmHandle == null) return;
    if (canvasPrewarmKind === 'idle' && typeof cancelIdleCallback === 'function') {
        cancelIdleCallback(canvasPrewarmHandle);
    } else {
        clearTimeout(canvasPrewarmHandle);
    }
    canvasPrewarmHandle = null;
    canvasPrewarmKind = null;
}

/**
 * Build the board while List is still showing so the first Canvas click is instant.
 * Deferred to idle so rapid Intel entity swaps don't rebuild every personal canvas
 * on the critical path (that was thrashing layout via offsetWidth per node/edge).
 * @param {object | null} viewEntry
 */
function prewarmConnectionsCanvas(viewEntry) {
    if (!connectionsCanvasMountEl || !viewEntry) return;
    if (connectionsViewMode === 'canvas') return;
    applyConnectionsPaneVisibility('list');

    cancelScheduledCanvasPrewarm();
    const gen = ++canvasPrewarmGeneration;
    const filterKeyAtSchedule = currentFilterKey || '';
    const categoryAtSchedule = currentCategory;
    const run = () => {
        canvasPrewarmHandle = null;
        canvasPrewarmKind = null;
        if (gen !== canvasPrewarmGeneration) return;
        if (connectionsViewMode === 'canvas') return;
        if (currentFilterKey !== filterKeyAtSchedule || currentCategory !== categoryAtSchedule) {
            return;
        }
        intelPerfMark('connectionsCanvas:prewarm-run');
        void refreshConnectionsCanvas(viewEntry, { prewarm: true });
    };

    if (typeof requestIdleCallback === 'function') {
        canvasPrewarmKind = 'idle';
        canvasPrewarmHandle = requestIdleCallback(run, { timeout: 900 });
    } else {
        canvasPrewarmKind = 'timeout';
        canvasPrewarmHandle = window.setTimeout(run, 180);
    }
}

/**
 * @param {object | null} [viewEntry]
 */
function applyConnectionsEmptyState(viewEntry = currentEntry) {
    if (!connectionsEmptyEl || isConnectionsEditing) return;
    if (connectionsViewMode === 'canvas') {
        const hasLinks = listDisplayableConnectionEntities(viewEntry).length > 0;
        const hasCanvas = connectionsCanvasController?.hasContent?.() ?? false;
        connectionsEmptyEl.hidden = hasLinks || hasCanvas;
        return;
    }
    if (!connectionsBodyEl) return;
    const hasConnections = !!connectionsBodyEl.querySelector('.event-slide-bio-connections__group');
    connectionsEmptyEl.hidden = hasConnections;
}

function applyIntelEmptyState() {
    if (!intelEmptyEl || !viewBodyEl || isIntelEditing) return;
    const hasChapters = !!(viewChaptersEl && !viewChaptersEl.hidden);
    const hasDescription = !viewBodyEl.hidden && !!(viewBodyEl.textContent || '').trim();
    const hasBirthday = viewBirthdayMetaEl && !viewBirthdayMetaEl.hidden;
    intelEmptyEl.hidden = hasChapters || hasDescription || hasBirthday;
}

function renderIntelBody(description) {
    if (!viewBodyEl) return;
    viewBodyEl.textContent = description || '';
    refreshIntelViewVisibility();
    applyIntelEmptyState();
}

function renderIntelChapters(chapters) {
    renderIntelChapterView(viewChaptersEl, chapters, {
        mode: chapterViewMode,
        index: selectedChapterIndex,
    }, {
        onSelect: (index) => {
            selectedChapterIndex = index;
            chapterViewMode = 'one';
            renderIntelChapters(chapters);
        },
        onToggleAll: () => {
            chapterViewMode = chapterViewMode === 'all' ? 'one' : 'all';
            renderIntelChapters(chapters);
        },
    });
    refreshIntelViewVisibility();
    applyIntelEmptyState();
}

function paintChapterEditor() {
    renderIntelChapterEditor(
        editChaptersEl,
        editingChapters,
        {
            onMove: (index, delta) => {
                const next = readIntelChapterEditor(editChaptersEl);
                const target = index + delta;
                if (target < 0 || target >= next.length) return;
                const [moved] = next.splice(index, 1);
                next.splice(target, 0, moved);
                editingChapters = next;
                paintChapterEditor();
                const cards = editChaptersEl?.querySelectorAll('.gallery-mode__chapter-card');
                const title = cards?.[target]?.querySelector('.gallery-mode__chapter-title-input');
                if (title instanceof HTMLElement) title.focus();
            },
            onDelete: (index) => {
                const next = readIntelChapterEditor(editChaptersEl);
                const chapter = next[index];
                const label = String(chapter?.title || '').trim() || `Chapter ${index + 1}`;
                const hasText = !!(chapter && (String(chapter.title || '').trim() || String(chapter.body || '').trim()));
                if (hasText && !window.confirm(`Delete “${label}”?`)) return;
                next.splice(index, 1);
                editingChapters = next;
                paintChapterEditor();
            },
            onAdd: () => {
                const next = readIntelChapterEditor(editChaptersEl);
                next.push(createEmptyChapter());
                editingChapters = next;
                paintChapterEditor();
                const titles = editChaptersEl?.querySelectorAll('.gallery-mode__chapter-title-input');
                const title = titles?.[titles.length - 1];
                if (title instanceof HTMLElement) title.focus();
            },
        },
    );
}

/**
 * @param {import('./bioBiographyCategories.js').BioBiographyArchiveCategory} category
 */
function updateConnectionsEmptyCopy(category) {
    if (!connectionsEmptyEl) return;
    const cat = normalizeBioBiographyCategory(category);
    const label =
        cat === 'factions' ? 'faction' : cat === 'npcs' ? 'NPC' : 'hero';
    connectionsEmptyEl.textContent = `No connections recorded for this ${label}.`;
}

/**
 * @param {object | null} entry
 * @param {import('./bioBiographyCategories.js').BioBiographyArchiveCategory} category
 */
async function renderConnectionsBody(entry, category) {
    if (!connectionsBodyEl) return;
    intelPerfBegin('renderConnectionsBody');
    const cat = normalizeBioBiographyCategory(category);
    intelPerfBegin('resolveViewEntry');
    const viewEntry = await resolveViewEntryForConnections(entry);
    intelPerfEnd('resolveViewEntry');
    currentViewEntry = viewEntry;
    intelPerfBegin('connectionsListHtml');
    renderHeroBiographyConnectionsView(connectionsBodyEl, viewEntry, category);
    intelPerfEnd('connectionsListHtml');
    if (connectionsViewMode === 'canvas') {
        intelPerfMark('connectionsCanvas:load-now');
        void refreshConnectionsCanvas(viewEntry);
    } else {
        intelPerfMark('connectionsCanvas:prewarm-scheduled');
        prewarmConnectionsCanvas(viewEntry);
    }
    applyConnectionsEmptyState(viewEntry);
    intelPerfEnd('renderConnectionsBody');
}

function renderBirthdayMeta(display) {
    if (!viewBirthdayMetaEl) return;
    if (!display) {
        viewBirthdayMetaEl.hidden = true;
        viewBirthdayMetaEl.replaceChildren();
        applyIntelEmptyState();
        return;
    }
    viewBirthdayMetaEl.hidden = false;
    viewBirthdayMetaEl.replaceChildren();

    const birthdayRow = document.createElement('p');
    birthdayRow.className = 'gallery-mode__archive-birthday-line';
    birthdayRow.textContent = `Birthday: ${display.birthdayText}`;

    viewBirthdayMetaEl.append(birthdayRow);
    if (display.age != null) {
        const ageRow = document.createElement('p');
        ageRow.className = 'gallery-mode__archive-age-line';
        ageRow.textContent = `Age: ${display.age}`;
        viewBirthdayMetaEl.append(ageRow);
    }
    applyIntelEmptyState();
}

/**
 * @param {object | null} entry
 */
function renderCategoryMeta(entry) {
    if (!viewCategoryMetaEl) return;
    viewCategoryMetaEl.replaceChildren();
    if (!entry) {
        viewCategoryMetaEl.hidden = true;
        return;
    }
    let text = '';
    let role = '';
    if (currentCategory === 'heroes') {
        role = String(entry.heroRole || '').trim();
        const sub = String(entry.heroSubRole || '').trim();
        text = [role, sub].filter(Boolean).join(' · ');
    } else if (currentCategory === 'factions') {
        text = String(entry.factionType || '').trim();
    } else if (currentCategory === 'npcs') {
        text = String(entry.npcCategory || '').trim();
    }
    if (!text) {
        viewCategoryMetaEl.hidden = true;
        return;
    }
    const line = document.createElement('p');
    line.className = 'gallery-mode__archive-category-line';
    const icon = currentCategory === 'heroes'
        ? createHeroRoleIcon(role, 'gallery-mode__archive-role-icon')
        : null;
    if (icon) {
        line.appendChild(icon);
        const label = document.createElement('span');
        label.textContent = text;
        line.appendChild(label);
    } else {
        line.textContent = text;
    }
    viewCategoryMetaEl.append(line);
    viewCategoryMetaEl.hidden = false;
}

async function populateIntelEditFields(entry, descriptionText) {
    const raw = entry ? getHeroBirthdayRawFromEntry(entry) : '';
    birthdayFields?.populate(raw);
    editingChapters = chaptersForIntel(entry, descriptionText);
    paintChapterEditor();
    let events = [];
    try {
        events = await loadBioArchiveEvents(currentCategory);
    } catch {
        events = [];
    }
    categoryControls?.populate(currentCategory, entry, events);
}

function exitIntelEditMode() {
    intelEditDraft = null;
    setIntelEditingMode(false);
}

function exitConnectionsEditMode() {
    if (connectionsEditMount) {
        connectionsEditMount.replaceChildren();
    }
    setConnectionsEditingMode(false);
}

function exitAllEditModes() {
    exitIntelEditMode();
    exitConnectionsEditMode();
}

async function beginIntelEditMode(entry, descriptionText) {
    const cat = normalizeBioBiographyCategory(currentCategory);
    if (
        !canEditGalleryArchive()
        || !currentFilterKey
        || (cat !== 'heroes' && cat !== 'factions' && cat !== 'npcs')
    ) {
        return;
    }
    if (isConnectionsEditing) exitConnectionsEditMode();
    intelEditDraft = {
        description: descriptionText || '',
        birthdayRaw: entry ? getHeroBirthdayRawFromEntry(entry) : '',
        categoryPatch: categoryControls?.read(cat) || {},
    };
    await populateIntelEditFields(entry, descriptionText);
    setIntelEditingMode(true);
    editChaptersEl?.querySelector('.gallery-mode__chapter-title-input, .gallery-mode__chapter-add')
        ?.focus();
}

async function beginConnectionsEditMode() {
    const cat = normalizeBioBiographyCategory(currentCategory);
    if (
        !canEditGalleryArchive()
        || !currentFilterKey
        || (cat !== 'heroes' && cat !== 'factions' && cat !== 'npcs')
        || !currentEntry
    ) {
        return;
    }
    if (isIntelEditing) exitIntelEditMode();

    const editor = window.BioArchiveConnectionsEditor;
    if (!editor?.render || !connectionsEditMount) return;

    const conns = await resolveConnectionsForArchiveEntry(cat, currentEntry, currentDisplayName, {
        forEdit: true,
    });
    const bioOpts =
        editor.subjectOptsFromArchiveRow?.(currentEntry, cat) || {
            subjectName: currentDisplayName || currentFilterKey,
            subjectKind: cat === 'factions' ? 'faction' : cat === 'npcs' ? 'npc' : 'hero',
        };

    connectionsEditMount.replaceChildren();
    editor.render(connectionsEditMount, conns, bioOpts);
    setConnectionsEditingMode(true);
}

async function handleIntelSave() {
    const cat = normalizeBioBiographyCategory(currentCategory);
    if (
        !canEditGalleryArchive()
        || !currentFilterKey
        || (cat !== 'heroes' && cat !== 'factions' && cat !== 'npcs')
        || intelSaveInFlight
        || !editChaptersEl
    ) {
        return;
    }

    if (cat === 'heroes' && birthdayFields?.isIncomplete()) {
        window.updateAppStatus?.(
            'Birthday needs a valid day, month, and year (example: 12 May 2048).',
            'warning',
        );
        birthdayFields.dayInput.focus();
        return;
    }

    const categoryPatch = categoryControls?.read(cat) || {};
    const editedChapters = readIntelChapterEditor(editChaptersEl);
    const chapters = chaptersForSave(editedChapters);
    /** @type {Record<string, unknown>} */
    const patch = {
        chapters,
        description: editedChapters
            .map((chapter) => String(chapter.body || '').trim())
            .filter(Boolean)
            .join('\n\n'),
        ...categoryPatch,
    };
    if (cat === 'heroes' && birthdayFields) {
        patch.birthday = birthdayFields.readNormalized();
    }

    intelSaveInFlight = true;
    if (intelSaveBtn) intelSaveBtn.disabled = true;

    try {
        const result = await saveBioArchiveEntryPatchFromBiographyStage(
            cat,
            currentFilterKey,
            currentDisplayName,
            patch,
        );
        if (!result.ok) {
            window.updateAppStatus?.(result.error || 'Could not save bio.', 'warning');
            return;
        }

        if (result.entry) currentEntry = result.entry;
        clearBioArchiveEventsCache(cat);
        exitIntelEditMode();
        renderCategoryMeta(currentEntry);
        void refreshHeroBiographyCategoryChipsIfActive(cat);
        window.SoundEffectsManager?.play?.('save');
        if (intelSaveBtn && window.flashButton) {
            window.flashButton(intelSaveBtn, 'flash-green');
        }
        await setBioBiographyArchiveDescription(cat, currentFilterKey, currentDisplayName);
    } catch (err) {
        console.warn('[gallery] Bio save failed:', err);
        window.updateAppStatus?.('Could not save bio.', 'warning');
    } finally {
        intelSaveInFlight = false;
        if (intelSaveBtn) intelSaveBtn.disabled = false;
    }
}

async function handleConnectionsSave() {
    const cat = normalizeBioBiographyCategory(currentCategory);
    if (
        !canEditGalleryArchive()
        || !currentFilterKey
        || (cat !== 'heroes' && cat !== 'factions' && cat !== 'npcs')
        || connectionsSaveInFlight
        || !connectionsEditMount
    ) {
        return;
    }

    const editor = window.BioArchiveConnectionsEditor;
    const connections = editor?.collect?.(connectionsEditMount) ?? [];
    const subjectName =
        currentEntry?.name != null && String(currentEntry.name).trim()
            ? String(currentEntry.name).trim()
            : currentDisplayName || currentFilterKey;

    connectionsSaveInFlight = true;
    if (connectionsSaveBtn) connectionsSaveBtn.disabled = true;

    try {
        const result = await saveCodexConnectionsForSubject(cat, subjectName, connections);
        if (!result.ok) {
            window.updateAppStatus?.(result.error || 'Could not save connections.', 'warning');
            return;
        }

        if (result.writtenToDisk) {
            window.updateAppStatus?.('Connection metadata saved to codex-labels.json.', 'success');
        } else {
            window.updateAppStatus?.(
                'Connection metadata saved in this browser. Export Codex JSON to share, or save from localhost to update the repo file.',
                'success',
            );
        }

        exitConnectionsEditMode();
        window.SoundEffectsManager?.play?.('save');
        if (connectionsSaveBtn && window.flashButton) {
            window.flashButton(connectionsSaveBtn, 'flash-green');
        }
        await renderConnectionsBody(currentEntry, currentCategory);
    } catch (err) {
        console.warn('[gallery] Connections save failed:', err);
        window.updateAppStatus?.('Could not save connections.', 'warning');
    } finally {
        connectionsSaveInFlight = false;
        if (connectionsSaveBtn) connectionsSaveBtn.disabled = false;
    }
}

function handleIntelCancel() {
    if (!intelEditDraft) {
        exitIntelEditMode();
        return;
    }
    birthdayFields?.populate(intelEditDraft.birthdayRaw);
    editingChapters = [];
    exitIntelEditMode();
}

async function handleEntityKindTransfer() {
    const cat = normalizeBioBiographyCategory(currentCategory);
    const name = String(currentDisplayName || currentFilterKey || '').trim();
    if (!canEditGalleryArchive() || !name) return;
    if (cat !== 'heroes' && cat !== 'npcs') return;

    const direction = cat === 'npcs' ? 'promote' : 'demote';
    const label = direction === 'promote' ? 'Promote to Hero' : 'Demote to NPC';
    const ok = window.confirm(
        `${label}: “${name}”?\n\nFilter chip and archive entry move.\nStory event relevancies stay as-is (orange glow marks mismatches until you fix them).`,
    );
    if (!ok) return;

    const btn = categoryControls?.transferBtn;
    if (btn) btn.disabled = true;
    try {
        const result = await transferGalleryEntityKindFromUi(direction, name);
        if (!result.ok) {
            window.updateAppStatus?.(result.error || `Could not ${direction}.`, 'warning');
            return;
        }
        window.SoundEffectsManager?.play?.('save');
        window.updateAppStatus?.(
            direction === 'promote'
                ? `Promoted “${name}” to Hero. Check story events for orange mismatch glow.`
                : `Demoted “${name}” to NPC. Check story events for orange mismatch glow.`,
            'success',
        );
        exitIntelEditMode();
        const nextCat = direction === 'promote' ? 'heroes' : 'npcs';
        await setBioBiographyArchiveDescription(nextCat, name, name);
    } catch (err) {
        console.warn('[gallery] entity kind transfer failed:', err);
        window.updateAppStatus?.(`Could not ${direction} “${name}”.`, 'warning');
    } finally {
        if (btn) btn.disabled = false;
    }
}

function handleConnectionsCancel() {
    exitConnectionsEditMode();
}

async function handleCanvasLayoutSave(options = {}) {
    if (
        !canEditGalleryArchive()
        || !currentFilterKey
        || canvasLayoutSaveInFlight
        || !connectionsCanvasController
        || currentCategory === 'locations'
    ) {
        return;
    }

    const snapshot = connectionsCanvasController.collectSnapshot();
    canvasLayoutSaveInFlight = true;
    const canvasSaveBtn = connectionsCanvasController.getSaveButton();
    if (canvasSaveBtn) canvasSaveBtn.disabled = true;

    try {
        const result = await saveBioArchiveConnectionCanvasFromGallery(
            currentCategory,
            currentFilterKey,
            currentDisplayName,
            { connectionCanvas: snapshot },
        );
        if (!result.ok) {
            window.updateAppStatus?.(result.error || 'Could not save canvas layout.', 'warning');
            return;
        }
        if (result.entry) {
            currentEntry = result.entry;
            if (currentViewEntry) {
                currentViewEntry = {
                    ...currentViewEntry,
                    connectionCanvas: snapshot,
                };
            }
        }
        clearBioArchiveEventsCache(currentCategory);
        connectionsCanvasController.clearDirtyState();
        window.SoundEffectsManager?.play?.('save');
        if (canvasSaveBtn && window.flashButton) {
            window.flashButton(canvasSaveBtn, 'flash-green');
        }
        window.updateAppStatus?.(
            options.parked ? 'Canvas view parked and saved.' : 'Personal connection layout saved.',
            'success',
        );
    } catch (err) {
        console.warn('[gallery] Canvas layout save failed:', err);
        window.updateAppStatus?.('Could not save canvas layout.', 'warning');
    } finally {
        canvasLayoutSaveInFlight = false;
        if (canvasSaveBtn) canvasSaveBtn.disabled = false;
    }
}

async function handleCanvasResetToCodex() {
    if (
        !canEditGalleryArchive()
        || !currentFilterKey
        || canvasLayoutSaveInFlight
        || currentCategory === 'locations'
    ) {
        return;
    }

    const ok = window.confirm(
        `Reset this gallery canvas to the live Codex layout for "${currentDisplayName || currentFilterKey}"?\n\nPersonal node positions and breaks will be replaced.`,
    );
    if (!ok) return;

    canvasLayoutSaveInFlight = true;
    const resetBtn = connectionsCanvasController?.getResetCodexButton?.();
    const saveBtn = connectionsCanvasController?.getSaveButton?.();
    if (resetBtn) resetBtn.disabled = true;
    if (saveBtn) saveBtn.disabled = true;
    window.updateAppStatus?.('Rebuilding canvas from Codex…', 'info');

    try {
        const result = await resetGalleryConnectionCanvasToCodex({
            category: currentCategory,
            filterKey: currentFilterKey,
            displayName: currentDisplayName,
            entry: currentViewEntry || currentEntry,
        });
        if (!result.ok) {
            window.updateAppStatus?.(result.error || 'Could not reset canvas.', 'warning');
            return;
        }
        if (result.entry) {
            currentEntry = result.entry;
            currentViewEntry = {
                ...(currentViewEntry || currentEntry || {}),
                ...result.entry,
                connectionCanvas: result.snapshot,
            };
        } else if (result.snapshot && currentViewEntry) {
            currentViewEntry = {
                ...currentViewEntry,
                connectionCanvas: result.snapshot,
            };
        }
        clearBioArchiveEventsCache(currentCategory);
        connectionsCanvasController?.invalidateLoadedEntry?.();
        connectionsCanvasController?.clearDirtyState?.();
        await refreshConnectionsCanvas(currentViewEntry);
        window.SoundEffectsManager?.play?.('save');
        if (resetBtn && window.flashButton) {
            window.flashButton(resetBtn, 'flash-green');
        }
        window.updateAppStatus?.(
            `Canvas reset to Codex default for ${currentDisplayName || currentFilterKey}.`,
            'success',
        );
    } catch (err) {
        console.warn('[gallery] Canvas Codex reset failed:', err);
        window.updateAppStatus?.('Could not reset canvas from Codex.', 'warning');
    } finally {
        canvasLayoutSaveInFlight = false;
        if (resetBtn) resetBtn.disabled = false;
        if (saveBtn) saveBtn.disabled = false;
    }
}

async function handleResetAllCanvasesToCodex() {
    if (!canEditGalleryArchive() || canvasLayoutSaveInFlight) return;

    const ok = window.confirm(
        'Reset ALL gallery connection canvases (heroes, factions, NPCs) to the live Codex layouts?\n\nEvery personal canvas will be replaced. This cannot be undone from the UI.',
    );
    if (!ok) return;

    canvasLayoutSaveInFlight = true;
    if (connectionsResetAllBtn) connectionsResetAllBtn.disabled = true;
    const resetBtn = connectionsCanvasController?.getResetCodexButton?.();
    if (resetBtn) resetBtn.disabled = true;
    window.updateAppStatus?.('Resetting all gallery canvases from Codex…', 'info');

    try {
        const result = await resetAllGalleryConnectionCanvasesToCodex();
        if (!result.ok) {
            window.updateAppStatus?.(result.error || 'Could not reset canvases.', 'warning');
            return;
        }
        clearBioArchiveEventsCache();
        if (currentFilterKey) {
            const events = await loadBioArchiveEvents(currentCategory);
            const refreshed =
                findBioArchiveEntryByFilterKey(currentCategory, currentFilterKey, events)
                || null;
            if (refreshed) {
                currentEntry = refreshed;
                currentViewEntry = await resolveViewEntryForConnections(refreshed);
            }
            connectionsCanvasController?.invalidateLoadedEntry?.();
            connectionsCanvasController?.clearDirtyState?.();
            const refreshedEntry = currentViewEntry || currentEntry;
            if (connectionsViewMode === 'canvas') {
                await refreshConnectionsCanvas(refreshedEntry);
            } else {
                await refreshConnectionsCanvas(refreshedEntry, { prewarm: true });
            }
        }
        window.SoundEffectsManager?.play?.('save');
        if (connectionsResetAllBtn && window.flashButton) {
            window.flashButton(connectionsResetAllBtn, 'flash-green');
        }
        window.updateAppStatus?.(
            `Reset ${result.updated} canvas${result.updated === 1 ? '' : 'es'} from Codex`
                + (result.skipped ? ` (${result.skipped} skipped).` : '.'),
            'success',
        );
    } catch (err) {
        console.warn('[gallery] Reset-all canvases failed:', err);
        window.updateAppStatus?.('Could not reset all canvases from Codex.', 'warning');
    } finally {
        canvasLayoutSaveInFlight = false;
        if (connectionsResetAllBtn) connectionsResetAllBtn.disabled = false;
        if (resetBtn) resetBtn.disabled = false;
    }
}

/**
 * @param {HTMLElement} hostEl — `#atlasGalleryHost`
 */
export function initHeroBiographyArchiveDescription(hostEl) {
    if (intelPanelEl) return;

    intelPanelEl = document.createElement('aside');
    intelPanelEl.className = 'gallery-mode__archive-description gallery-mode__archive-side-panel';
    intelPanelEl.setAttribute('aria-label', 'Hero biography');
    intelPanelEl.setAttribute('aria-hidden', 'true');

    connectionsPanelEl = document.createElement('aside');
    connectionsPanelEl.className = 'gallery-mode__archive-connections gallery-mode__archive-side-panel';
    connectionsPanelEl.setAttribute('aria-label', 'Archive connections');
    connectionsPanelEl.setAttribute('aria-hidden', 'true');

    const intelHeading = document.createElement('h2');
    intelHeading.className = 'gallery-mode__archive-side-panel-heading';
    intelHeading.textContent = 'Intel';

    const connectionsHeading = document.createElement('h2');
    connectionsHeading.className = 'gallery-mode__archive-side-panel-heading';
    connectionsHeading.textContent = 'Connections';

    configureHeroBiographyArchiveIoBar({
        getActiveCategory: () => currentCategory,
    });

    const intelArchiveIo = createGalleryArchiveIoButtonGroup(hostEl);
    const connectionsArchiveIo = createGalleryArchiveIoButtonGroup(hostEl);

    intelToolbarEl = document.createElement('div');
    intelToolbarEl.className = 'gallery-mode__archive-description-toolbar';

    intelEditBtn = document.createElement('button');
    intelEditBtn.type = 'button';
    intelEditBtn.className = 'gallery-mode__archive-description-btn';
    intelEditBtn.textContent = 'Edit';
    intelEditBtn.addEventListener('click', async () => {
        const cat = normalizeBioBiographyCategory(currentCategory);
        if (
            !currentFilterKey
            || (cat !== 'heroes' && cat !== 'factions' && cat !== 'npcs')
        ) {
            return;
        }
        clearBioArchiveEventsCache(cat);
        const events = await loadBioArchiveEvents(cat);
        const entry = findBioArchiveEntryByFilterKey(cat, currentFilterKey, events);
        const description = getHeroArchiveBioDescription(entry) || '';
        await beginIntelEditMode(entry, description);
    });

    intelSaveBtn = document.createElement('button');
    intelSaveBtn.type = 'button';
    intelSaveBtn.className = 'gallery-mode__archive-description-btn gallery-mode__archive-description-btn--primary';
    intelSaveBtn.textContent = 'Save';
    intelSaveBtn.hidden = true;
    intelSaveBtn.addEventListener('click', () => void handleIntelSave());

    intelCancelBtn = document.createElement('button');
    intelCancelBtn.type = 'button';
    intelCancelBtn.className = 'gallery-mode__archive-description-btn';
    intelCancelBtn.textContent = 'Cancel';
    intelCancelBtn.hidden = true;
    intelCancelBtn.addEventListener('click', handleIntelCancel);

    intelToolbarEl.append(
        createInfoDescriptionTextScaleControls({ compact: true, leading: true }),
        intelEditBtn,
        intelArchiveIo.exportBtn,
        intelArchiveIo.importBtn,
        intelArchiveIo.saveArchiveBtn,
        intelSaveBtn,
        intelCancelBtn,
    );

    connectionsToolbarEl = document.createElement('div');
    connectionsToolbarEl.className = 'gallery-mode__archive-description-toolbar';

    connectionsEditBtn = document.createElement('button');
    connectionsEditBtn.type = 'button';
    connectionsEditBtn.className = 'gallery-mode__archive-description-btn';
    connectionsEditBtn.textContent = 'Edit';
    connectionsEditBtn.addEventListener('click', () => beginConnectionsEditMode());

    connectionsSaveBtn = document.createElement('button');
    connectionsSaveBtn.type = 'button';
    connectionsSaveBtn.className = 'gallery-mode__archive-description-btn gallery-mode__archive-description-btn--primary';
    connectionsSaveBtn.textContent = 'Save';
    connectionsSaveBtn.hidden = true;
    connectionsSaveBtn.addEventListener('click', () => void handleConnectionsSave());

    connectionsCancelBtn = document.createElement('button');
    connectionsCancelBtn.type = 'button';
    connectionsCancelBtn.className = 'gallery-mode__archive-description-btn';
    connectionsCancelBtn.textContent = 'Cancel';
    connectionsCancelBtn.hidden = true;
    connectionsCancelBtn.addEventListener('click', handleConnectionsCancel);

    connectionsResetAllBtn = document.createElement('button');
    connectionsResetAllBtn.type = 'button';
    connectionsResetAllBtn.className =
        'gallery-mode__archive-description-btn gallery-mode__archive-description-btn--danger';
    connectionsResetAllBtn.textContent = 'Reset all canvases';
    connectionsResetAllBtn.title =
        'Rebuild every gallery personal canvas from the live Codex ego layouts';
    connectionsResetAllBtn.addEventListener('click', () => void handleResetAllCanvasesToCodex());

    connectionsToolbarEl.append(
        connectionsEditBtn,
        connectionsArchiveIo.exportBtn,
        connectionsArchiveIo.importBtn,
        connectionsArchiveIo.saveArchiveBtn,
        connectionsSaveBtn,
        connectionsCancelBtn,
        connectionsResetAllBtn,
    );

    if (!canEditGalleryArchive()) {
        intelEditBtn.hidden = true;
        intelEditBtn.disabled = true;
        connectionsEditBtn.hidden = true;
        connectionsEditBtn.disabled = true;
        connectionsResetAllBtn.hidden = true;
        connectionsResetAllBtn.disabled = true;
    }

    const intelHeadingBlock = document.createElement('div');
    intelHeadingBlock.className = 'gallery-mode__archive-side-panel-heading-row';
    intelHeadingBlock.append(intelHeading, intelToolbarEl);

    const connectionsHeadingBlock = document.createElement('div');
    connectionsHeadingBlock.className = 'gallery-mode__archive-side-panel-heading-row';
    connectionsHeadingBlock.append(connectionsHeading, connectionsToolbarEl);

    viewBirthdayMetaEl = document.createElement('div');
    viewBirthdayMetaEl.className = 'gallery-mode__archive-birthday-meta';
    viewBirthdayMetaEl.hidden = true;

    viewCategoryMetaEl = document.createElement('div');
    viewCategoryMetaEl.className = 'gallery-mode__archive-category-meta';
    viewCategoryMetaEl.hidden = true;

    editBirthdayEl = document.createElement('div');
    editBirthdayEl.className = 'gallery-mode__archive-birthday-edit';
    editBirthdayEl.hidden = true;
    const birthdayLabel = document.createElement('span');
    birthdayLabel.className = 'gallery-mode__archive-birthday-edit-label';
    birthdayLabel.textContent = 'Birthday';
    editBirthdayEl.append(birthdayLabel);
    birthdayFields = createHeroBirthdayFieldSet(editBirthdayEl, 'heroBioArchive');
    setBirthdayFieldsEnabled(false);

    categoryControls = createGalleryIntelCategoryControls();
    categoryControls.setVisible(false);
    categoryControls.transferBtn?.addEventListener('click', () => {
        void handleEntityKindTransfer();
    });

    viewBodyEl = document.createElement('div');
    viewBodyEl.className = 'gallery-mode__archive-description-body';

    viewChaptersEl = document.createElement('div');
    viewChaptersEl.className = 'gallery-mode__chapter-view';
    viewChaptersEl.hidden = true;

    editChaptersEl = document.createElement('div');
    editChaptersEl.className = 'gallery-mode__chapter-editor';
    editChaptersEl.hidden = true;
    editChaptersEl.setAttribute('aria-label', 'Biography chapters');

    intelEmptyEl = document.createElement('p');
    intelEmptyEl.className = 'gallery-mode__archive-description-empty';
    intelEmptyEl.textContent = 'No biography written yet for this entry.';

    intelScrollEl = document.createElement('div');
    intelScrollEl.className = 'gallery-mode__archive-panel-scroll scrollbar-custom';
    intelScrollEl.setAttribute('tabindex', '0');
    intelScrollEl.setAttribute('aria-label', 'Intel content');
    intelScrollEl.append(
        viewCategoryMetaEl,
        viewBirthdayMetaEl,
        categoryControls.root,
        editBirthdayEl,
        viewChaptersEl,
        viewBodyEl,
        editChaptersEl,
        intelEmptyEl,
    );

    connectionsViewEl = document.createElement('div');
    connectionsViewEl.className = 'gallery-mode__archive-connections-view';
    connectionsViewEl.setAttribute('tabindex', '0');
    connectionsViewEl.setAttribute('aria-label', 'Archive connections');

    connectionsViewToggleEl = document.createElement('div');
    connectionsViewToggleEl.className = 'gallery-mode__connections-view-toggle';
    connectionsViewToggleEl.setAttribute('role', 'group');
    connectionsViewToggleEl.setAttribute('aria-label', 'Connections display mode');

    const listViewBtn = document.createElement('button');
    listViewBtn.type = 'button';
    listViewBtn.className = 'gallery-mode__connections-view-btn is-active';
    listViewBtn.dataset.connView = 'list';
    listViewBtn.textContent = 'List';
    listViewBtn.setAttribute('aria-pressed', 'true');
    listViewBtn.addEventListener('click', () => setConnectionsViewMode('list'));

    const canvasViewBtn = document.createElement('button');
    canvasViewBtn.type = 'button';
    canvasViewBtn.className = 'gallery-mode__connections-view-btn';
    canvasViewBtn.dataset.connView = 'canvas';
    canvasViewBtn.textContent = 'Canvas';
    canvasViewBtn.setAttribute('aria-pressed', 'false');
    canvasViewBtn.addEventListener('click', () => setConnectionsViewMode('canvas'));

    connectionsViewToggleEl.append(listViewBtn, canvasViewBtn);

    connectionsPanesEl = document.createElement('div');
    connectionsPanesEl.className = 'gallery-mode__connections-panes';

    connectionsListWrapEl = document.createElement('div');
    connectionsListWrapEl.className =
        'gallery-mode__archive-panel-scroll scrollbar-custom gallery-mode__connections-list-wrap';
    connectionsListWrapEl.setAttribute('tabindex', '0');

    connectionsBodyEl = document.createElement('div');
    connectionsBodyEl.className =
        'gallery-mode__archive-description-body gallery-mode__archive-connections-body';
    connectionsBodyEl.setAttribute('aria-label', 'Archive connections list');

    connectionsEmptyEl = document.createElement('p');
    connectionsEmptyEl.className = 'gallery-mode__archive-description-empty';
    connectionsEmptyEl.textContent = 'No connections recorded for this entry.';

    connectionsCanvasMountEl = document.createElement('div');
    connectionsCanvasMountEl.className =
        'gallery-mode__connections-canvas-mount is-warm-pane';
    connectionsCanvasMountEl.hidden = false;
    connectionsCanvasMountEl.setAttribute('aria-hidden', 'true');
    connectionsCanvasMountEl.setAttribute('aria-label', 'Personal connections canvas');

    connectionsListWrapEl.classList.add('is-active-pane');
    connectionsListWrapEl.append(connectionsBodyEl, connectionsEmptyEl);
    connectionsPanesEl.append(connectionsListWrapEl, connectionsCanvasMountEl);
    connectionsViewEl.append(connectionsViewToggleEl, connectionsPanesEl);

    connectionsEditEl = document.createElement('div');
    connectionsEditEl.className =
        'gallery-mode__archive-connections-edit gallery-mode__archive-panel-scroll scrollbar-custom';
    connectionsEditEl.hidden = true;
    connectionsEditEl.setAttribute('tabindex', '0');
    connectionsEditEl.setAttribute('aria-label', 'Edit hero connections');
    connectionsEditMount = document.createElement('div');
    connectionsEditMount.id = 'galleryHeroBioConnectionsEditor';
    connectionsEditMount.className = 'gallery-mode__archive-connections-edit-mount';
    connectionsEditEl.append(connectionsEditMount);

    if (intelToolbarEl) intelPanelEl.append(intelHeadingBlock);
    else intelPanelEl.append(intelHeading);
    intelPanelEl.append(intelScrollEl);

    if (connectionsToolbarEl) {
        connectionsPanelEl.append(connectionsHeadingBlock);
    } else {
        connectionsPanelEl.append(connectionsHeading);
    }
    connectionsPanelEl.append(connectionsViewEl, connectionsEditEl);

    hostEl.append(intelPanelEl, connectionsPanelEl);

    window.addEventListener('atlas-bio-archives-refreshed', (ev) => {
        if (!currentFilterKey || isIntelEditing || isConnectionsEditing) return;
        const archives = ev.detail?.archives;
        if (Array.isArray(archives) && archives.length > 0 && !archives.includes(currentCategory)) {
            return;
        }
        void setBioBiographyArchiveDescription(currentCategory, currentFilterKey, currentDisplayName);
    });
}

/**
 * @param {import('./bioBiographyCategories.js').BioBiographyArchiveCategory | null} category
 * @param {string | null} filterKey
 * @param {string} [displayName]
 */
export async function setBioBiographyArchiveDescription(category, filterKey, displayName = '') {
    const gen = ++loadGeneration;
    cancelScheduledCanvasPrewarm();
    intelPerfBegin('setArchiveDescription');
    if (!intelPanelEl || !viewBodyEl || !intelEmptyEl) {
        intelPerfEnd('setArchiveDescription');
        return;
    }

    if (isIntelEditing || isConnectionsEditing) exitAllEditModes();

    const cat = category ? normalizeBioBiographyCategory(category) : 'heroes';
    const key = filterKey ? String(filterKey).trim() : '';
    currentCategory = cat;
    currentFilterKey = key || null;
    currentDisplayName = key ? String(displayName || key).trim() : '';
    currentEntry = null;
    currentViewEntry = null;

    const isHero = cat === 'heroes';
    const supportsConnections = cat === 'heroes' || cat === 'factions' || cat === 'npcs';
    updateConnectionsEmptyCopy(cat);
    if (viewBirthdayMetaEl) viewBirthdayMetaEl.hidden = !isHero;
    if (editBirthdayEl) {
        editBirthdayEl.hidden = true;
        editBirthdayEl.classList.remove('is-active');
    }
    setBirthdayFieldsEnabled(false);

    if (!key || cat === 'locations') {
        renderBirthdayMeta(null);
        chapterViewMode = 'one';
        selectedChapterIndex = 0;
        chapterViewKey = '';
        renderIntelChapters([]);
        renderIntelBody('');
        clearHeroBiographyConnectionsView(connectionsBodyEl);
        intelEmptyEl.hidden = cat !== 'locations';
        if (cat === 'locations') {
            intelEmptyEl.textContent = 'Location biographies are not available yet.';
        }
        if (intelToolbarEl) intelToolbarEl.hidden = true;
        if (connectionsToolbarEl) connectionsToolbarEl.hidden = true;
        setIntelPanelVisible(cat === 'locations');
        setConnectionsPanelVisible(false);
        intelPerfEnd('setArchiveDescription');
        return;
    }

    if (intelToolbarEl) {
        intelToolbarEl.hidden = !key || cat === 'locations';
    }
    if (connectionsToolbarEl) {
        connectionsToolbarEl.hidden = !key || !supportsConnections;
    }

    if (
        supportsConnections
        && typeof window.BioArchiveConnectionsSync?.repairCrossArchiveMirrorsAllBioArchives ===
            'function'
        && !window.__atlasBioCrossArchiveRepairDone
    ) {
        try {
            await window.BioArchiveConnectionsSync.repairCrossArchiveMirrorsAllBioArchives();
            window.__atlasBioCrossArchiveRepairDone = true;
            clearBioArchiveEventsCache();
        } catch (err) {
            console.warn('[gallery] Cross-archive connection repair failed:', err);
        }
        if (gen !== loadGeneration) return;
    }

    let description = null;
    let chapters = [];
    let birthdayDisplay = null;
    let entry = null;
    try {
        intelPerfBegin('loadBioArchiveEvents');
        const events = await loadBioArchiveEvents(cat);
        intelPerfEnd('loadBioArchiveEvents');
        if (gen !== loadGeneration) {
            intelPerfMark('setArchiveDescription:stale-after-events');
            intelPerfEnd('setArchiveDescription');
            return;
        }
        entry = findBioArchiveEntryByFilterKey(cat, key, events);
        currentEntry = entry;
        description = getHeroArchiveBioDescription(entry);
        chapters = chaptersForIntel(entry, description);
        birthdayDisplay = isHero ? getHeroArchiveBirthdayAgeDisplay(entry) : null;
    } catch (err) {
        console.warn('[gallery] Could not load archive description:', err);
    }

    if (gen !== loadGeneration) {
        intelPerfMark('setArchiveDescription:stale-before-paint');
        intelPerfEnd('setArchiveDescription');
        return;
    }

    const viewKey = `${cat}:${key}`;
    if (viewKey !== chapterViewKey) {
        chapterViewKey = viewKey;
        chapterViewMode = 'one';
        selectedChapterIndex = 0;
    }
    if (selectedChapterIndex >= chapters.length) selectedChapterIndex = 0;

    renderCategoryMeta(entry);
    renderBirthdayMeta(birthdayDisplay);
    renderIntelChapters(chapters);
    renderIntelBody(description || '');
    await renderConnectionsBody(entry, cat);

    const hasCategory =
        !!(entry?.heroRole || entry?.heroSubRole || entry?.factionType || entry?.npcCategory);
    const hasIntel = !!(description || chapters.length || birthdayDisplay || hasCategory);

    setIntelPanelVisible(hasIntel || canEditGalleryArchive() || !isHero);
    setConnectionsPanelVisible(supportsConnections);

    if (intelEditBtn) {
        const canIntel =
            canEditGalleryArchive()
            && (cat === 'heroes' || cat === 'factions' || cat === 'npcs');
        intelEditBtn.hidden = !canIntel;
        intelEditBtn.disabled = !canIntel;
        intelEditBtn.title = canIntel
            ? 'Edit chapters and categorization'
            : 'Editing unavailable';
    }
    if (connectionsEditBtn) {
        connectionsEditBtn.hidden = !canEditGalleryArchive();
        connectionsEditBtn.disabled = !canEditGalleryArchive() || !currentEntry;
        connectionsEditBtn.title = 'Edit connections for this entry';
    }
    if (connectionsResetAllBtn) {
        const canReset = canEditGalleryArchive() && supportsConnections;
        connectionsResetAllBtn.hidden = !canReset;
        connectionsResetAllBtn.disabled = !canReset;
    }
    intelPerfEnd('setArchiveDescription');
}

/**
 * @param {string | null} heroFilterKey
 * @param {string} [heroDisplayName]
 */
export async function setHeroBiographyArchiveDescriptionHero(heroFilterKey, heroDisplayName = '') {
    return setBioBiographyArchiveDescription('heroes', heroFilterKey, heroDisplayName);
}

export function destroyHeroBiographyArchiveDescription() {
    loadGeneration += 1;
    cancelScheduledCanvasPrewarm();
    exitAllEditModes();
    currentCategory = 'heroes';
    currentFilterKey = null;
    currentDisplayName = '';
    intelPanelEl?.remove();
    connectionsPanelEl?.remove();
    intelPanelEl = null;
    connectionsPanelEl = null;
    intelToolbarEl = null;
    intelEditBtn = null;
    intelSaveBtn = null;
    intelCancelBtn = null;
    connectionsToolbarEl = null;
    connectionsEditBtn = null;
    connectionsSaveBtn = null;
    connectionsCancelBtn = null;
    connectionsResetAllBtn = null;
    viewBirthdayMetaEl = null;
    viewCategoryMetaEl = null;
    editBirthdayEl = null;
    birthdayFields = null;
    categoryControls = null;
    viewBodyEl = null;
    viewChaptersEl = null;
    editChaptersEl = null;
    chapterViewMode = 'one';
    selectedChapterIndex = 0;
    chapterViewKey = '';
    editingChapters = [];
    connectionsViewEl = null;
    connectionsBodyEl = null;
    connectionsEditEl = null;
    connectionsEditMount = null;
    connectionsListWrapEl = null;
    connectionsPanesEl = null;
    connectionsCanvasMountEl = null;
    connectionsViewToggleEl = null;
    connectionsViewMode = 'list';
    connectionsCanvasController?.destroy();
    connectionsCanvasController = null;
    intelScrollEl = null;
    intelEmptyEl = null;
    connectionsEmptyEl = null;
    currentEntry = null;
    clearBioArchiveEventsCache();
    destroyGalleryArchiveIoControls();
}
