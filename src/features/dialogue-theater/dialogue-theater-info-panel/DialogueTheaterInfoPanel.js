/**
 * Dialogue Theater — left info panel (#eventSlide) for editing conversation entries.
 */

import { dismissAllPanelsExcept } from '../../system-interface/interface-shared/dismissAllPanelsExcept.js';
import { isEventSlideEditDevHost } from '../../system-interface/interface-info-display/isEventSlideEditDevHost.js';
import { updateStatus } from '../../universal-features/atlas-mode-runtime/statusFeed.js';
import { dialogueTheaterDataService } from '../data/DialogueTheaterDataService.js';
import {
    autoStartDialogueTheaterViewPlayAll,
    collectDialogueTheaterEditPanel,
    isDialogueTheaterViewPlaybackActive,
    mountDialogueTheaterPanel,
    playDialogueTheaterViewConversation,
    refreshDialogueTheaterEditStageFromHost,
    stopDialogueTheaterViewPlayback,
    unmountDialogueTheaterPanel,
    updateDialogueTheaterViewPathSelection,
    wireDialogueTheaterDeleteEntry,
} from './DialogueTheaterEditPanel.js?v=3';
import { hasConversationVariationPaths } from '../data/dialogueTheaterPathHelpers.js';
import { isBeforeTheCrisisConversation } from './beforeTheCrisisPathConfig.js';
import { isFavoriteAnimalConversation } from './dialogueTheaterGroupedPathPicker.js';
import { isPeriodicTableConversation } from './periodicTablePathConfig.js';
import { pickRandomPeriodicTablePathId } from './dialogueTheaterPeriodicTablePicker.js';
import { usesStandardRandomRoutePlay, pickRandomConversationPathId } from './dialogueTheaterRandomRoutePlay.js';
import { pickConversationPathForCharacterFilters } from './dialogueTheaterFilteredPathPick.js';
import { refreshDialogueTheaterStage } from '../dialogue-theater-stage/dialogueTheaterStageOverlay.js?v=3';
import {
    hideDialogueTheaterImageOverlay,
    showDialogueTheaterImageOverlay,
} from '../dialogue-theater-stage/dialogueTheaterImageOverlayBridge.js?v=3';
import { readPersistedGlobalImageToggleState } from '../../system-interface/interface-load-unload/mountGlobalImageToggle.js';
import {
    updateEventSlideFactionTypeDisplay,
    updateEventSlideNpcCategoryDisplay,
    updateEventSlideHeroBirthdayDisplay,
    updateEventSlideHeroRoleDisplay,
} from '../../system-interface/interface-info-display/eventSlideMetaDisplays.js';
import { isChatterEntry } from '../data/dialogueTheaterEntryType.js';
import {
    syncEventSlidePaneHeadingsMode,
    syncEventSlideSectionJumpsMode,
} from '../../system-interface/interface-event-slide/standalone-slide/display/wireEventSlideSectionJumps.js';

/** @type {string|null} */
let activeConversationId = null;

/** @type {boolean} */
let isEditing = false;

/** @type {((options?: { soft?: boolean }) => void)|null} */
let onListRefresh = null;

/** @type {import('../data/DialogueTheaterDataService.js').DialogueConversation|null} */
let editSnapshot = null;

/**
 * @param {((options?: { soft?: boolean }) => void)|null} fn
 */
export function setDialogueTheaterInfoPanelListRefresh(fn) {
    onListRefresh = fn;
}

/**
 * @param {HTMLElement | null | undefined} el
 * @returns {string}
 */
function readPlainText(el) {
    if (!el) return '';
    return String(el.innerText ?? el.textContent ?? '').replace(/\r\n/g, '\n').trim();
}

function getEditBtn() {
    return document.getElementById('eventSlideEditBtn');
}

function getSaveBtn() {
    return document.getElementById('eventSlideSaveBtn');
}

function getScrollable() {
    return document.getElementById('eventSlideScrollable');
}

function isDialogueTheaterPanelOpen() {
    return document.getElementById('eventSlide')?.classList.contains('event-slide--dialogue-theater');
}

/**
 * @param {{ preserveStage?: boolean }} [options]
 */
async function syncDialogueTheaterStageOverlayFromGlobalToggle(options = {}) {
    if (readPersistedGlobalImageToggleState()) {
        await showDialogueTheaterImageOverlay(window.standaloneEventSlide, options);
    } else {
        hideDialogueTheaterImageOverlay();
    }
}

/** Drop story / bio / timeline sections left over from a prior #eventSlide entry. */
function clearStaleEventSlideSections() {
    const hideEl = (id) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.style.display = 'none';
        el.setAttribute('hidden', 'hidden');
    };
    const clearInner = (id) => {
        const el = document.getElementById(id);
        if (el) el.innerHTML = '';
    };

    hideEl('eventRelevantLocationsSection');
    hideEl('eventBioConnectionsSection');
    hideEl('eventStoryFilterPlacesSection');
    hideEl('eventSourcesSection');
    hideEl('eventFiltersSection');
    hideEl('eventCommentarySection');

    clearInner('eventSlideRelevantLocations');
    clearInner('eventSlideBioConnections');
    clearInner('eventSourcesList');
    clearInner('eventFiltersList');
    clearInner('eventSlideCommentary');

    window.LocationFlagHelpers?.clearBioConnectionsSlideDom?.();
    window.LocationFlagHelpers?.clearStoryFilterPlacesSlideDom?.();

    updateEventSlideFactionTypeDisplay(null, 0);
    updateEventSlideNpcCategoryDisplay(null, 0);
    updateEventSlideHeroRoleDisplay(null, 0);
    updateEventSlideHeroBirthdayDisplay(null, 0);

    const heroLocEdit = document.getElementById('eventSlideHeroLocationsEdit');
    if (heroLocEdit) {
        heroLocEdit.setAttribute('hidden', '');
        heroLocEdit.style.display = 'none';
    }

    const variantToggles = document.getElementById('eventVariantToggles');
    if (variantToggles) variantToggles.innerHTML = '';
}

async function onConversationPathChange(pathId, options = {}) {
    const autoPlay = options.autoPlay !== false;
    if (!activeConversationId) return;
    stopDialogueTheaterViewPlayback();
    // Path picks stay in memory only — do not POST the full corpus on every route change.
    dialogueTheaterDataService.updateConversation(activeConversationId, { selectedPathId: pathId });
    const row = dialogueTheaterDataService.getConversationById(activeConversationId);
    if (!row) return;

    const host = document.getElementById('dialogueTheaterEditHost');
    if (host && hasConversationVariationPaths(row)) {
        updateDialogueTheaterViewPathSelection(host, row, pathId);
        await refreshDialogueTheaterStage(row);
        if (autoPlay) {
            void playDialogueTheaterViewConversation(row);
        }
        return;
    }

    const scrollable = getScrollable();
    if (!scrollable) return;

    unmountDialogueTheaterPanel();
    await mountDialogueTheaterPanel(scrollable, row, 'view', {
        onPathChange: onConversationPathChange,
    });
    await refreshDialogueTheaterStage(row);
    void autoStartDialogueTheaterViewPlayAll(row);
}

async function refreshPanelContent(mode) {
    if (!activeConversationId) return;
    const row = dialogueTheaterDataService.getConversationById(activeConversationId);
    const scrollable = getScrollable();
    if (!row || !scrollable) return;
    const playbackActive = isDialogueTheaterViewPlaybackActive();
    unmountDialogueTheaterPanel({ preservePlayback: playbackActive });
    const host = await mountDialogueTheaterPanel(scrollable, row, mode, {
        onPathChange: mode === 'view' ? onConversationPathChange : undefined,
    });
    await syncDialogueTheaterStageOverlayFromGlobalToggle({
        preserveStage: playbackActive,
    });
    if (mode === 'edit' && !playbackActive) {
        await refreshDialogueTheaterEditStageFromHost(host, row);
    }
    if (mode === 'edit') {
        wireDialogueTheaterDeleteEntry(() => {
            const name = row.name || 'Untitled conversation';
            if (!window.confirm(`Delete conversation "${name}"? This cannot be undone.`)) return;
            dialogueTheaterDataService.removeConversation(activeConversationId);
            void dialogueTheaterDataService.save({ patch: true }).then(() => {
                closeDialogueTheaterInfoPanel();
                onListRefresh?.();
                updateStatus('Conversation deleted.', 'success');
            });
        }, host);
    }
}

function cancelDialogueTheaterEdit() {
    const eventSlide = document.getElementById('eventSlide');
    const titleEl = document.getElementById('eventSlideTitle');
    const editBtn = getEditBtn();
    const saveBtn = getSaveBtn();

    isEditing = false;
    eventSlide?.classList.remove('event-slide--inline-editing');

    if (titleEl && editSnapshot) {
        titleEl.contentEditable = 'false';
        titleEl.textContent = editSnapshot.name;
    }

    if (editBtn) {
        editBtn.style.display = isEventSlideEditDevHost() ? '' : 'none';
        editBtn.textContent = 'Edit';
    }
    if (saveBtn) {
        saveBtn.style.display = 'none';
    }

    editSnapshot = null;
    void refreshPanelContent('view');
}

/**
 * @param {boolean} [focusTitle=false]
 */
async function enterDialogueTheaterEditMode(focusTitle = true) {
    if (!isEventSlideEditDevHost()) {
        updateStatus('Editing is not available on this host.', 'warning');
        return;
    }
    if (!activeConversationId) return;

    const row = dialogueTheaterDataService.getConversationById(activeConversationId);
    if (!row) return;

    const eventSlide = document.getElementById('eventSlide');
    const titleEl = document.getElementById('eventSlideTitle');
    const editBtn = getEditBtn();
    const saveBtn = getSaveBtn();

    isEditing = true;
    editSnapshot = JSON.parse(JSON.stringify(row));
    eventSlide?.classList.add('event-slide--inline-editing');

    if (titleEl) {
        titleEl.textContent = row.name;
        titleEl.contentEditable = 'true';
        titleEl.setAttribute('spellcheck', 'true');
        if (focusTitle) {
            requestAnimationFrame(() => {
                titleEl.focus();
                const sel = window.getSelection?.();
                const range = document.createRange?.();
                if (sel && range && titleEl.firstChild) {
                    range.selectNodeContents(titleEl);
                    range.collapse(false);
                    sel.removeAllRanges();
                    sel.addRange(range);
                }
            });
        }
    }

    if (editBtn) editBtn.style.display = 'none';
    if (saveBtn) saveBtn.style.display = '';

    await refreshPanelContent('edit');
}

async function saveDialogueTheaterEdit() {
    if (!activeConversationId || !isEditing) return;

    const titleEl = document.getElementById('eventSlideTitle');
    const nextName = readPlainText(titleEl) || 'Untitled conversation';
    const previousName = String(editSnapshot?.name || '').trim();
    const host = document.getElementById('dialogueTheaterEditHost');
    const patch = host ? collectDialogueTheaterEditPanel(host) : {};
    const saveBtn = getSaveBtn();
    const editBtn = getEditBtn();

    dialogueTheaterDataService.updateConversation(activeConversationId, {
        name: nextName,
        ...patch,
    });

    if (titleEl) {
        titleEl.textContent = nextName;
    }

    // Await disk write so a failed POST cannot look like a successful save
    // (edits were exiting edit mode immediately, then reappearing on reload).
    if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = 'Saving…';
    }

    try {
        await dialogueTheaterDataService.save({ patch: true });
    } catch {
        // Status already shown by DataService; stay in edit mode.
        if (saveBtn) {
            saveBtn.disabled = false;
            saveBtn.textContent = 'Save';
        }
        return;
    }

    isEditing = false;
    editSnapshot = null;
    document.getElementById('eventSlide')?.classList.remove('event-slide--inline-editing');

    if (editBtn) {
        editBtn.style.display = isEventSlideEditDevHost() ? '' : 'none';
        editBtn.textContent = 'Edit';
    }
    if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save';
        saveBtn.style.display = 'none';
    }
    if (titleEl) titleEl.contentEditable = 'false';

    await refreshPanelContent('view');
    onListRefresh?.({ cards: activeConversationId ? [activeConversationId] : [] });

    if (previousName && previousName !== nextName) {
        void import('../dialogue-theater-list/dialogueTheaterStoryCommentaryRefs.js')
            .then(({ rewriteStoryCommentaryOnTheaterRename }) =>
                rewriteStoryCommentaryOnTheaterRename(
                    activeConversationId,
                    previousName,
                    nextName,
                ),
            )
            .catch((err) => {
                console.warn('[theater] commentary rename rewrite failed', err);
            });
    }
}

function wirePanelButtons() {
    const editBtn = getEditBtn();
    const saveBtn = getSaveBtn();
    const closeBtn = document.getElementById('eventSlideClose');

    if (editBtn?.parentNode && saveBtn?.parentNode) {
        const newEditBtn = editBtn.cloneNode(true);
        const newSaveBtn = saveBtn.cloneNode(true);
        editBtn.parentNode.replaceChild(newEditBtn, editBtn);
        saveBtn.parentNode.replaceChild(newSaveBtn, saveBtn);

        newEditBtn.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (isEditing) {
                cancelDialogueTheaterEdit();
            } else {
                void enterDialogueTheaterEditMode(true);
            }
        };

        newSaveBtn.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            void saveDialogueTheaterEdit();
        };
    }

    if (closeBtn) {
        closeBtn.onclick = () => {
            const nav = window.StoryCommentaryTheaterNav;
            if (nav && typeof nav.closeDialogueTheaterOrRestoreStoryHistory === 'function') {
                void nav.closeDialogueTheaterOrRestoreStoryHistory();
                return;
            }
            closeDialogueTheaterInfoPanel();
        };
    }
}

async function prepareEventSlideForConversation(row, options = {}) {
    window.standaloneEventSlide?.cancelEdit?.();

    const eventSlide = document.getElementById('eventSlide');
    const stayingInTheater = !!(
        eventSlide?.classList.contains('event-slide--dialogue-theater')
        && eventSlide?.classList.contains('open')
    );

    // Hiding the overlay on every switch collapses full-bleed → slide layout and
    // makes stage characters jump. Only tear it down when entering theater fresh.
    if (!stayingInTheater) {
        window.standaloneEventSlide?.hideImageOverlay?.();
    }

    clearStaleEventSlideSections();

    const titleEl = document.getElementById('eventSlideTitle');
    const textEl = document.getElementById('eventSlideText');
    const editBtn = getEditBtn();
    const saveBtn = getSaveBtn();
    const scrollable = getScrollable();
    const highlightLineId = String(options.highlightLineId || '').trim();

    dismissAllPanelsExcept('eventSlide');

    if (titleEl) {
        titleEl.contentEditable = 'false';
        titleEl.textContent = row.name;
    }
    if (textEl) {
        textEl.textContent = '';
        textEl.style.display = 'none';
    }

    const loc = document.getElementById('eventSlideLocation');
    const meta = document.getElementById('eventSlideTimelineMeta');
    if (loc) loc.style.display = 'none';
    if (meta) meta.style.display = 'none';

    if (editBtn) {
        editBtn.style.display = isEventSlideEditDevHost() ? '' : 'none';
        editBtn.textContent = 'Edit';
    }
    if (saveBtn) {
        saveBtn.style.display = 'none';
    }

    isEditing = false;
    editSnapshot = null;
    unmountDialogueTheaterPanel();

    // Open panel first (same as story entries), then paint stage with slide-open locked.
    eventSlide?.classList.add('event-slide--dialogue-theater');
    eventSlide?.setAttribute('data-dialogue-theater-conversation-id', row.id);
    eventSlide?.classList.remove('event-slide--inline-editing');
    eventSlide?.classList.add('open');
    syncEventSlideSectionJumpsMode('theater', { isChatter: isChatterEntry(row) });
    if (scrollable) {
        // Drop leftover story scroll + pin spacer so chatter doesn't open onto blank space.
        scrollable.scrollTop = 0;
        const spacer = document.getElementById('eventSlideScrollPinSpacer');
        if (spacer) {
            spacer.style.height = '0px';
            spacer.hidden = true;
        }
    }

    const overlay = document.getElementById('eventImageOverlay');
    const showImage = readPersistedGlobalImageToggleState();
    if (showImage && overlay) {
        overlay.classList.add('slide-open');
        if (window.innerWidth <= 768) {
            eventSlide?.classList.remove('full-screen');
        }
    }

    if (scrollable) {
        scrollable.scrollTop = 0;
        await mountDialogueTheaterPanel(scrollable, row, 'view', {
            onPathChange: onConversationPathChange,
            highlightLineId,
        });
        scrollable.scrollTop = 0;
        void syncDialogueTheaterStageOverlayFromGlobalToggle();
    }

    if (window.SoundEffectsManager?.play) {
        window.SoundEffectsManager.play('eventClick');
    }
}

/**
 * @param {string} conversationId
 * @param {{ startEditing?: boolean, characterFilters?: string[], playLineId?: string, selectedPathId?: string }} [options]
 */
export async function openDialogueTheaterInfoPanel(conversationId, options = {}) {
    let row = dialogueTheaterDataService.getConversationById(conversationId);
    if (!row) {
        updateStatus('Conversation not found.', 'warning');
        return;
    }

    activeConversationId = conversationId;
    wirePanelButtons();

    const pathCount = row.paths?.length || 0;
    const characterFilters = (options.characterFilters || [])
        .map((value) => String(value || '').trim())
        .filter(Boolean);
    const playLineId = String(options.playLineId || '').trim();
    const manifestHeroes =
        typeof window !== 'undefined' && Array.isArray(window.FilterService?.heroes)
            ? window.FilterService.heroes
            : [];

    const pinnedPathId = String(options.selectedPathId || '').trim();
    const pinnedPath = pinnedPathId && (row.paths || []).some((path) => path.id === pinnedPathId)
        ? pinnedPathId
        : '';

    // Path picks stay in memory only — do not POST the full 6MB corpus on every open.
    if (!options.startEditing && pinnedPath) {
        dialogueTheaterDataService.updateConversation(conversationId, { selectedPathId: pinnedPath });
        row = dialogueTheaterDataService.getConversationById(conversationId) || row;
    } else if (!options.startEditing && pathCount > 1 && characterFilters.length > 0) {
        const pathId = pickConversationPathForCharacterFilters(row, characterFilters, manifestHeroes);
        if (pathId) {
            dialogueTheaterDataService.updateConversation(conversationId, { selectedPathId: pathId });
            row = dialogueTheaterDataService.getConversationById(conversationId) || row;
        }
    } else if (!options.startEditing && !playLineId && usesStandardRandomRoutePlay(row)) {
        const pathId = pickRandomConversationPathId(row);
        dialogueTheaterDataService.updateConversation(conversationId, { selectedPathId: pathId });
        row = dialogueTheaterDataService.getConversationById(conversationId) || row;
    }

    if (!options.startEditing && !playLineId && !pinnedPath && isPeriodicTableConversation(row) && characterFilters.length === 0) {
        const pathId = pickRandomPeriodicTablePathId(row);
        dialogueTheaterDataService.updateConversation(conversationId, { selectedPathId: pathId });
        row = dialogueTheaterDataService.getConversationById(conversationId) || row;
    }

    await prepareEventSlideForConversation(row, {
        highlightLineId: playLineId,
    });

    if (options.startEditing) {
        await enterDialogueTheaterEditMode(true);
    } else if (playLineId) {
        const line = (row.lines || []).find((entry) => entry?.id === playLineId);
        await refreshDialogueTheaterStage(row);
        if (line) {
            void playDialogueTheaterViewConversation({
                ...row,
                paths: undefined,
                selectedPathId: '',
                lines: [line],
                __pinPlaybackLines: true,
            });
        }
    } else if (isChatterEntry(row)) {
        // Chatters are manual / random picks later — don't auto-play the full list in sequence.
        await refreshDialogueTheaterStage(row);
    } else {
        void autoStartDialogueTheaterViewPlayAll(row, {
            masterPlay: !pinnedPath && (isFavoriteAnimalConversation(row) || isBeforeTheCrisisConversation(row)),
            randomRoutePlay: !pinnedPath && usesStandardRandomRoutePlay(row),
            periodicTablePlay: !pinnedPath && isPeriodicTableConversation(row),
        });
    }
}

export function teardownDialogueTheaterEventSlide() {
    if (!isDialogueTheaterPanelOpen()) return;

    stopDialogueTheaterViewPlayback();

    isEditing = false;
    editSnapshot = null;
    activeConversationId = null;
    unmountDialogueTheaterPanel();
    hideDialogueTheaterImageOverlay();

    const eventSlide = document.getElementById('eventSlide');
    const textEl = document.getElementById('eventSlideText');
    eventSlide?.classList.remove('event-slide--dialogue-theater', 'event-slide--inline-editing');
    eventSlide?.removeAttribute('data-dialogue-theater-conversation-id');
    if (textEl) textEl.style.display = '';
    syncEventSlideSectionJumpsMode('story');
    syncEventSlidePaneHeadingsMode('story');
    document.getElementById('eventSlide')?.classList.remove('event-slide--bio-archive');
}

export function closeDialogueTheaterInfoPanel() {
    if (!isDialogueTheaterPanelOpen()) return;

    stopDialogueTheaterViewPlayback();

    isEditing = false;
    editSnapshot = null;
    unmountDialogueTheaterPanel();

    const eventSlide = document.getElementById('eventSlide');
    const titleEl = document.getElementById('eventSlideTitle');
    const textEl = document.getElementById('eventSlideText');
    const editBtn = getEditBtn();
    const saveBtn = getSaveBtn();

    eventSlide?.classList.remove('open', 'event-slide--dialogue-theater', 'event-slide--inline-editing');
    eventSlide?.removeAttribute('data-dialogue-theater-conversation-id');
    syncEventSlideSectionJumpsMode('story');
    syncEventSlidePaneHeadingsMode('story');
    document.getElementById('eventSlide')?.classList.remove('event-slide--bio-archive');
    if (titleEl) titleEl.contentEditable = 'false';
    if (textEl) textEl.style.display = '';
    if (editBtn) editBtn.style.display = '';
    if (saveBtn) saveBtn.style.display = 'none';

    activeConversationId = null;
    hideDialogueTheaterImageOverlay();
    window.standaloneEventSlide?.hideImageOverlay?.();
    window.StoryCommentaryTheaterNav?.onDialogueTheaterPanelClosed?.();

    if (window.SoundEffectsManager?.play) {
        window.SoundEffectsManager.play('eventClick');
    }
}

export function isDialogueTheaterInfoPanelActive() {
    return isDialogueTheaterPanelOpen();
}

export function getActiveDialogueTheaterConversationId() {
    return activeConversationId;
}
