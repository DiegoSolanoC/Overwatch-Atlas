/**
 * Dialogue Theater stage — uses #eventImageOverlay like story entries.
 * Scene fills the frame; dialogue renders alternate bottom-left / bottom-right.
 */

import {
    loadDialogueTheaterAssets,
    heroFilterIconUrl,
    sceneImageUrl,
} from '../data/loadDialogueTheaterAssets.js';
import {
    getLineRenderSrc,
    getSoloPreviewLine,
    sideForLineIndex,
    buildSpeakerSideMap,
    speakerSideKeyAt,
    usesSoloSpeakerPreview,
} from './dialogueTheaterRenderHelpers.js';
import { resolveActiveConversationLines } from '../data/dialogueTheaterPathHelpers.js';
import { formatDialogueSubtitleHtml } from '../data/dialogueSubtitleFormatting.js';
import {
    resolveLineVoiceFile,
    voicelineFilenameToSubtitles,
} from '../data/theaterVoicelineParsing.js';
import {
    isLegacyNameLinesEnabled,
    resolveEffectiveDialogueLine,
} from '../data/dialogueTheaterLegacyName.js';
import { alignTheaterRenderSlot } from './alignTheaterRenderSlot.js';
import { isChatterEntry } from '../data/dialogueTheaterEntryType.js';
import {
    CHATTER_PARTNER_MODE_AND,
    CHATTER_PARTNER_MODE_HYBRID,
    CHATTER_PARTNER_MODE_OR,
    CHATTER_PARTNER_MODE_VAGUE,
    getPartnerHeroRenderSrc,
    lineHasChatterPartners,
    normalizeChatterPartnerMode,
    resolveChatterPartnerDisplayHeroes,
} from '../data/dialogueTheaterChatterPartners.js';

/** @type {import('../data/loadDialogueTheaterAssets.js').DialogueTheaterAssets|null} */
let stageAssets = null;

/** Stable OR partner pick per line id while that line stays active. */
/** @type {Map<string, string>} */
const activeOrPartnerPickByLineId = new Map();
/** Stable multi-hero picks for vague / hybrid modes. */
/** @type {Map<string, string[]>} */
const activePartnerSetByLineId = new Map();
/** @type {string} */
let activePartnerLineKey = '';

const STAGE_DIALOGUE_BOX_HTML = `
    <div class="dialogue-theater-stage__dialogue" hidden>
        <div class="dialogue-theater-stage__dialogue-head">
            <div class="dialogue-theater-stage__dialogue-icon-wrap">
                <img class="dialogue-theater-stage__dialogue-icon" alt="" />
            </div>
            <span class="dialogue-theater-stage__dialogue-name"></span>
        </div>
        <p class="dialogue-theater-stage__dialogue-text"></p>
    </div>
`;

/**
 * Mobile subtitle box — parked between the image strip and the scrolling info panel
 * (outside #eventSlideScrollable so audio progress does not drag it away).
 */
export const PANEL_DIALOGUE_BOX_HTML = `
    <div class="dialogue-theater-stage__dialogue dialogue-theater-panel__dialogue" id="dialogueTheaterPanelDialogue" hidden>
        <div class="dialogue-theater-stage__dialogue-head">
            <div class="dialogue-theater-stage__dialogue-icon-wrap">
                <img class="dialogue-theater-stage__dialogue-icon" alt="" />
            </div>
            <span class="dialogue-theater-stage__dialogue-name"></span>
        </div>
        <p class="dialogue-theater-stage__dialogue-text"></p>
        <button type="button" class="dialogue-theater-panel__dialogue-replay" aria-hidden="true" tabindex="-1" disabled aria-label="Replay dialogue">↻ Replay</button>
    </div>
`;

/** @type {number|null} */
let lastPanelDialogueLineIndex = null;
/** @type {import('../data/DialogueTheaterDataService.js').DialogueConversation|null} */
let lastPanelDialogueConversation = null;
/** @type {(() => void)|null} */
let panelDialogueReplayHandler = null;

function isMobileTheaterLayout() {
    return window.innerWidth <= 768;
}

function isDialogueTheaterEventSlide() {
    return Boolean(document.getElementById('eventSlide')?.classList.contains('event-slide--dialogue-theater'));
}

/**
 * Mobile subtitle parks in the info panel for dialogue-theater entries and for
 * Story Commentary Direct Play (same format — between image strip and info).
 */
function shouldUseMobilePanelDialogue() {
    if (!isMobileTheaterLayout()) return false;
    if (isDialogueTheaterEventSlide()) return true;
    return document.getElementById('eventImageOverlay')?.dataset.storyCommentaryDirectPlay === '1';
}

/**
 * Ensure the mobile subtitle slot lives at the top of #eventSlideContent
 * (between the image strip and title / scrolling info).
 * @returns {HTMLElement|null}
 */
export function ensureMobilePanelDialogueSlot() {
    if (!shouldUseMobilePanelDialogue()) return null;

    const content = document.getElementById('eventSlideContent');
    if (!content) return null;

    let box = document.getElementById('dialogueTheaterPanelDialogue');
    if (!(box instanceof HTMLElement)) {
        content.insertAdjacentHTML('afterbegin', PANEL_DIALOGUE_BOX_HTML);
        box = document.getElementById('dialogueTheaterPanelDialogue');
    }
    if (!(box instanceof HTMLElement)) return null;

    const top = document.getElementById('eventSlideTop');
    if (box.parentElement !== content || (top && box.nextElementSibling !== top)) {
        content.insertBefore(box, top || content.firstChild);
    }

    // Normalize replay control so older markup with [hidden] still reserves space.
    const replayBtn = box.querySelector('.dialogue-theater-panel__dialogue-replay');
    if (replayBtn instanceof HTMLButtonElement) {
        replayBtn.hidden = false;
        if (!box.classList.contains('dialogue-theater-panel__dialogue--replay')) {
            replayBtn.disabled = true;
            replayBtn.tabIndex = -1;
            replayBtn.setAttribute('aria-hidden', 'true');
        }
    }
    return box;
}

/**
 * @param {HTMLElement} box
 * @param {boolean} enabled
 */
function setPanelDialogueReplayUi(box, enabled) {
    box.classList.toggle('dialogue-theater-panel__dialogue--replay', enabled);
    const btn = box.querySelector('.dialogue-theater-panel__dialogue-replay');
    if (btn instanceof HTMLButtonElement) {
        // Keep in layout (no [hidden]) so Replay never resizes the subtitle box.
        btn.hidden = false;
        btn.disabled = !enabled;
        btn.tabIndex = enabled ? 0 : -1;
        btn.setAttribute('aria-hidden', enabled ? 'false' : 'true');
    }
}

/**
 * Keep the last subtitle visible and offer replay after playback ends.
 * @param {(() => void)|null} onReplay
 */
export function armDialoguePanelReplay(onReplay) {
    const box = ensureMobilePanelDialogueSlot();
    if (!(box instanceof HTMLElement)) return;

    const conversation = lastPanelDialogueConversation;
    const lineIndex = lastPanelDialogueLineIndex;
    if (conversation && lineIndex != null) {
        syncPanelDialogue(conversation, lineIndex, { replay: true });
    } else if (!box.hidden) {
        setPanelDialogueReplayUi(box, true);
    } else {
        return;
    }

    panelDialogueReplayHandler = typeof onReplay === 'function' ? onReplay : null;
    const btn = box.querySelector('.dialogue-theater-panel__dialogue-replay');
    if (btn instanceof HTMLButtonElement) {
        btn.onclick = (event) => {
            event.preventDefault();
            event.stopPropagation();
            const replay = panelDialogueReplayHandler;
            clearDialoguePanelReplay();
            replay?.();
        };
    }
}

export function clearDialoguePanelReplay() {
    panelDialogueReplayHandler = null;
    const box = document.getElementById('dialogueTheaterPanelDialogue');
    if (box instanceof HTMLElement) {
        setPanelDialogueReplayUi(box, false);
    }
}

export function hideMobilePanelDialogueSlot() {
    clearDialoguePanelReplay();
    lastPanelDialogueLineIndex = null;
    lastPanelDialogueConversation = null;
    const box = document.getElementById('dialogueTheaterPanelDialogue');
    if (box instanceof HTMLElement) {
        box.hidden = true;
    }
}

/**
 * @param {HTMLElement} box
 * @param {import('../data/DialogueTheaterDataService.js').DialogueLine|null} line
 */
function fillDialogueBox(box, line) {
    if (!line) {
        box.hidden = true;
        return;
    }

    const hero = String(line.hero || '').trim();
    const text = getLineDialogueText(line);
    const icon = box.querySelector('.dialogue-theater-stage__dialogue-icon');
    const iconWrap = box.querySelector('.dialogue-theater-stage__dialogue-icon-wrap');
    const nameEl = box.querySelector('.dialogue-theater-stage__dialogue-name');
    const textEl = box.querySelector('.dialogue-theater-stage__dialogue-text');

    box.hidden = false;
    if (nameEl instanceof HTMLElement) {
        nameEl.textContent = hero || 'Unknown';
    }
    if (textEl instanceof HTMLElement) {
        if (text) {
            textEl.innerHTML = formatDialogueSubtitleHtml(text, { hero });
        } else {
            textEl.textContent = '…';
        }
    }
    if (icon instanceof HTMLImageElement) {
        if (hero) {
            icon.src = heroFilterIconUrl(hero);
            icon.alt = hero;
            icon.hidden = false;
            iconWrap?.classList.remove('dialogue-theater-stage__dialogue-icon-wrap--empty');
        } else {
            icon.hidden = true;
            icon.removeAttribute('src');
            iconWrap?.classList.add('dialogue-theater-stage__dialogue-icon-wrap--empty');
        }
    }
}

function clearPanelDialogueHighlight() {
    document
        .querySelectorAll('.dialogue-theater-edit__view-line--active')
        .forEach((row) => row.classList.remove('dialogue-theater-edit__view-line--active'));
}

/**
 * @param {import('../data/DialogueTheaterDataService.js').DialogueConversation} conversation
 * @param {number|null} activeLineIndex
 * @param {{ replay?: boolean }} [options]
 */
function syncPanelDialogue(conversation, activeLineIndex, options = {}) {
    const existingBox = document.getElementById('dialogueTheaterPanelDialogue');

    // Story Commentary Direct Play (and non-theater slides): stage subtitle only.
    if (!shouldUseMobilePanelDialogue()) {
        if (existingBox instanceof HTMLElement) {
            existingBox.hidden = true;
            setPanelDialogueReplayUi(existingBox, false);
        }
        clearPanelDialogueHighlight();
        clearDialoguePanelReplay();
        return;
    }

    const panelBox = ensureMobilePanelDialogueSlot()
        || existingBox;

    if (activeLineIndex == null || !(panelBox instanceof HTMLElement)) {
        if (panelBox instanceof HTMLElement && !options.replay) {
            panelBox.hidden = true;
            setPanelDialogueReplayUi(panelBox, false);
        }
        clearPanelDialogueHighlight();
        return;
    }

    const lines = resolveActiveConversationLines(conversation);
    const line = lines[activeLineIndex];
    if (!line) {
        if (!options.replay) {
            panelBox.hidden = true;
            setPanelDialogueReplayUi(panelBox, false);
        }
        clearPanelDialogueHighlight();
        return;
    }

    lastPanelDialogueLineIndex = activeLineIndex;
    lastPanelDialogueConversation = conversation;
    if (!options.replay) {
        clearDialoguePanelReplay();
    }
    fillDialogueBox(panelBox, line);
    setPanelDialogueReplayUi(panelBox, options.replay === true);

    /* Highlight the active list row — do not auto-scroll the info panel. */
    const host = document.getElementById('dialogueTheaterEditHost');
    host?.querySelectorAll('.dialogue-theater-edit__view-line').forEach((row, idx) => {
        row.classList.toggle('dialogue-theater-edit__view-line--active', idx === activeLineIndex);
    });
}

/**
 * @param {import('../data/DialogueTheaterDataService.js').DialogueLine} line
 * @returns {string}
 */
function getLineDialogueText(line) {
    const effective = resolveEffectiveDialogueLine(line, isLegacyNameLinesEnabled());
    const voicelines = stageAssets?.voicelines || [];
    const resolvedVoice = resolveLineVoiceFile(effective, voicelines);
    return (
        String(effective?.subtitles || '').trim() ||
        (resolvedVoice ? voicelineFilenameToSubtitles(resolvedVoice) : '')
    );
}

/**
 * @param {HTMLElement} stage
 * @param {import('../data/DialogueTheaterDataService.js').DialogueLine|null} line
 */
function setStageDialogue(stage, line) {
    const box = stage.querySelector('.dialogue-theater-stage__dialogue');
    if (!(box instanceof HTMLElement)) return;

    // Mobile: subtitle lives in the info panel (theater entries + commentary Direct Play).
    if (isMobileTheaterLayout()) {
        box.hidden = true;
        return;
    }

    fillDialogueBox(box, line);
}

/**
 * @param {{ keepEventImageSrc?: boolean }} [options]
 */
function ensureStageDom(options = {}) {
    const container = document.getElementById('eventImageContainer');
    const defaultImg = document.getElementById('eventImage');
    if (defaultImg) {
        defaultImg.style.display = 'none';
        // Story Direct Play keeps the event image src so we can restore it after teardown.
        if (!options.keepEventImageSrc) {
            defaultImg.removeAttribute('src');
        }
    }
    if (!container) return null;

    let stage = document.getElementById('dialogueTheaterStage');
    if (!stage) {
        stage = document.createElement('div');
        stage.id = 'dialogueTheaterStage';
        stage.className = 'dialogue-theater-stage';
        stage.innerHTML = `
            <img class="dialogue-theater-stage__scene" alt="" />
            <div class="dialogue-theater-stage__scene-gradient" aria-hidden="true"></div>
            <span class="dialogue-theater-stage__render-slot dialogue-theater-stage__render-slot--left">
                <img class="dialogue-theater-stage__render dialogue-theater-stage__render--left" alt="" hidden />
            </span>
            <span class="dialogue-theater-stage__render-slot dialogue-theater-stage__render-slot--right">
                <img class="dialogue-theater-stage__render dialogue-theater-stage__render--right" alt="" hidden />
            </span>
            <div class="dialogue-theater-stage__partner-stack dialogue-theater-stage__partner-stack--right" hidden></div>
            ${STAGE_DIALOGUE_BOX_HTML}
        `;
        container.appendChild(stage);
    } else {
        if (!stage.querySelector('.dialogue-theater-stage__scene-gradient')) {
            const sceneEl = stage.querySelector('.dialogue-theater-stage__scene');
            const gradient = document.createElement('div');
            gradient.className = 'dialogue-theater-stage__scene-gradient';
            gradient.setAttribute('aria-hidden', 'true');
            if (sceneEl instanceof HTMLElement) {
                sceneEl.insertAdjacentElement('afterend', gradient);
            } else {
                stage.prepend(gradient);
            }
        }
        if (!stage.querySelector('.dialogue-theater-stage__partner-stack')) {
            const rightImg = stage.querySelector('.dialogue-theater-stage__render--right');
            const stack = document.createElement('div');
            stack.className =
                'dialogue-theater-stage__partner-stack dialogue-theater-stage__partner-stack--right';
            stack.hidden = true;
            if (rightImg instanceof HTMLElement) {
                rightImg.insertAdjacentElement('afterend', stack);
            } else {
                stage.appendChild(stack);
            }
        }
        if (!stage.querySelector('.dialogue-theater-stage__dialogue')) {
            stage.insertAdjacentHTML('beforeend', STAGE_DIALOGUE_BOX_HTML);
        }
    }
    return stage;
}

/**
 * @param {HTMLElement} stage
 * @param {'left'|'right'} side
 * @param {string} src
 * @param {boolean} speaking
 */
function setStageRender(stage, side, src, speaking = false) {
    const img = stage.querySelector(`.dialogue-theater-stage__render--${side}`);
    if (!(img instanceof HTMLImageElement)) return;

    const slot = img.closest('.dialogue-theater-stage__render-slot');
    if (!src) {
        img.hidden = true;
        img.removeAttribute('src');
        img.classList.remove('dialogue-theater-stage__render--speaking');
        slot?.classList.remove('dialogue-theater-stage__render-slot--speaking');
        if (slot instanceof HTMLElement) slot.hidden = true;
        return;
    }

    img.hidden = false;
    if (slot instanceof HTMLElement) slot.hidden = false;
    if (img.getAttribute('src') !== src) {
        img.src = src;
    }
    img.style.opacity = '1';
    img.classList.add('fade-in');
    img.classList.toggle('dialogue-theater-stage__render--speaking', speaking);
    slot?.classList.toggle('dialogue-theater-stage__render-slot--speaking', speaking);
    alignTheaterRenderSlot(img);
}

/**
 * @param {HTMLElement} stage
 */
function clearPartnerStack(stage) {
    const stack = stage.querySelector('.dialogue-theater-stage__partner-stack');
    if (!(stack instanceof HTMLElement)) return;
    stack.innerHTML = '';
    stack.hidden = true;
}

/**
 * Paint partner heroes on the right (OR = one, AND = stacked).
 * @param {HTMLElement} stage
 * @param {import('../data/DialogueTheaterDataService.js').DialogueLine} line
 * @param {Record<string, string[]>} rendersMap
 */
function paintChatterPartners(stage, line, rendersMap) {
    const stack = stage.querySelector('.dialogue-theater-stage__partner-stack');
    const rightImg = stage.querySelector('.dialogue-theater-stage__render--right');
    if (!(stack instanceof HTMLElement)) return;

    const mode = normalizeChatterPartnerMode(line.partnerMode) || CHATTER_PARTNER_MODE_OR;
    const lineKey = String(line.id || '');
    if (lineKey !== activePartnerLineKey) {
        activeOrPartnerPickByLineId.clear();
        activePartnerSetByLineId.clear();
        activePartnerLineKey = lineKey;
    }

    let stablePick = '';
    /** @type {string[]} */
    let stableSet = [];

    if (mode === CHATTER_PARTNER_MODE_VAGUE || mode === CHATTER_PARTNER_MODE_HYBRID) {
        stableSet = activePartnerSetByLineId.get(lineKey) || [];
        if (stableSet.length === 0) {
            stableSet = resolveChatterPartnerDisplayHeroes(line, { randomize: true });
            if (stableSet.length) activePartnerSetByLineId.set(lineKey, stableSet);
        }
    } else if (mode !== CHATTER_PARTNER_MODE_AND) {
        stablePick = activeOrPartnerPickByLineId.get(lineKey) || '';
        if (!stablePick) {
            const [picked] = resolveChatterPartnerDisplayHeroes(line, { randomize: true });
            stablePick = picked || '';
            if (stablePick) activeOrPartnerPickByLineId.set(lineKey, stablePick);
        }
    }

    const heroes = resolveChatterPartnerDisplayHeroes(line, {
        stablePick,
        stableSet,
        randomize: false,
    });

    if (heroes.length === 0) {
        clearPartnerStack(stage);
        return;
    }

    if (rightImg instanceof HTMLImageElement) {
        rightImg.hidden = true;
        rightImg.removeAttribute('src');
        rightImg.classList.remove('dialogue-theater-stage__render--speaking');
        const rightSlot = rightImg.closest('.dialogue-theater-stage__render-slot');
        rightSlot?.classList.remove('dialogue-theater-stage__render-slot--speaking');
        if (rightSlot instanceof HTMLElement) rightSlot.hidden = true;
    }

    stack.hidden = false;
    stack.replaceChildren();
    const total = heroes.length;
    heroes.forEach((hero, index) => {
        const src = getPartnerHeroRenderSrc(hero, rendersMap);
        if (!src) return;
        const slot = document.createElement('span');
        slot.className =
            'dialogue-theater-stage__render-slot dialogue-theater-stage__render-slot--partner';
        const img = document.createElement('img');
        img.className =
            'dialogue-theater-stage__render dialogue-theater-stage__render--partner fade-in';
        img.alt = hero;
        img.src = src;
        img.draggable = false;
        // index 0 = back, last = on top
        slot.style.zIndex = String(2 + index);
        slot.style.setProperty('--partner-stack-index', String(index));
        slot.style.setProperty('--partner-stack-count', String(total));
        slot.style.setProperty('--partner-stack-from-front', String(total - 1 - index));
        slot.appendChild(img);
        stack.appendChild(slot);
        alignTheaterRenderSlot(img);
    });
}

/**
 * @param {HTMLElement} stage
 * @param {import('../data/DialogueTheaterDataService.js').DialogueConversation} conversation
 * @param {number|null} activeLineIndex
 * @param {{ preservePanelDialogue?: boolean }} [options]
 */
function paintStage(stage, conversation, activeLineIndex = null, options = {}) {
    const rendersMap = stageAssets?.renders || {};
    const lines = resolveActiveConversationLines(conversation);
    const sceneEl = stage.querySelector('.dialogue-theater-stage__scene');
    const sceneUrlOverride = String(stage.dataset.sceneUrlOverride || '').trim();
    const scene = String(conversation?.scene || '').trim();

    if (sceneEl instanceof HTMLImageElement) {
        if (sceneUrlOverride) {
            sceneEl.hidden = false;
            if (sceneEl.getAttribute('src') !== sceneUrlOverride) {
                sceneEl.src = sceneUrlOverride;
            }
            sceneEl.alt = conversation.name || 'Event';
            sceneEl.style.opacity = '1';
            sceneEl.classList.add('fade-in');
        } else if (scene) {
            sceneEl.hidden = false;
            sceneEl.src = sceneImageUrl(scene);
            sceneEl.alt = conversation.name || 'Scene';
            sceneEl.style.opacity = '1';
            sceneEl.classList.add('fade-in');
        } else {
            sceneEl.hidden = true;
            sceneEl.removeAttribute('src');
        }
    }

    const leftImg = stage.querySelector('.dialogue-theater-stage__render--left');
    const rightImg = stage.querySelector('.dialogue-theater-stage__render--right');
    if (leftImg instanceof HTMLImageElement) {
        leftImg.classList.remove('dialogue-theater-stage__render--speaking');
        leftImg.closest('.dialogue-theater-stage__render-slot')
            ?.classList.remove('dialogue-theater-stage__render-slot--speaking');
    }
    if (rightImg instanceof HTMLImageElement) {
        rightImg.classList.remove('dialogue-theater-stage__render--speaking');
        rightImg.closest('.dialogue-theater-stage__render-slot')
            ?.classList.remove('dialogue-theater-stage__render-slot--speaking');
    }

    if (activeLineIndex == null) {
        activePartnerLineKey = '';
        activeOrPartnerPickByLineId.clear();
        activePartnerSetByLineId.clear();
        clearPartnerStack(stage);
        const soloSpeaker = usesSoloSpeakerPreview(conversation);
        const sideMap = buildSpeakerSideMap(lines);
        const speakers = [...sideMap.keys()];
        /** @param {string} key */
        const lineForSideKey = (key) => {
            for (let i = 0; i < lines.length; i += 1) {
                if (speakerSideKeyAt(lines, i) === key) return lines[i];
            }
            return null;
        };
        const leftLine = soloSpeaker
            ? getSoloPreviewLine(conversation)
            : speakers[0] != null
              ? lineForSideKey(speakers[0]) || lines[0]
              : lines[0] || null;
        const rightLine =
            !soloSpeaker && speakers[1] != null
                ? lineForSideKey(speakers[1]) || lines[1]
                : null;
        setStageRender(stage, 'left', leftLine ? getLineRenderSrc(leftLine, rendersMap) : '', false);
        setStageRender(stage, 'right', rightLine ? getLineRenderSrc(rightLine, rendersMap) : '', false);
        setStageDialogue(stage, null);
        if (!options.preservePanelDialogue) {
            syncPanelDialogue(conversation, null);
        }
        return;
    }

    const line = lines[activeLineIndex];
    if (!line) return;

    if (isChatterEntry(conversation) && lineHasChatterPartners(line)) {
        // Speaker stays left; partners occupy the right (random OR / stacked AND).
        setStageRender(stage, 'left', getLineRenderSrc(line, rendersMap), true);
        paintChatterPartners(stage, line, rendersMap);
        setStageDialogue(stage, line);
        syncPanelDialogue(conversation, activeLineIndex);
        return;
    }

    clearPartnerStack(stage);
    const side = sideForLineIndex(activeLineIndex, lines);
    setStageRender(stage, side, getLineRenderSrc(line, rendersMap), true);
    setStageDialogue(stage, line);
    syncPanelDialogue(conversation, activeLineIndex);
}

async function ensureStageAssets() {
    stageAssets = await loadDialogueTheaterAssets();
}

function openDialogueTheaterStageOverlay() {
    const overlay = document.getElementById('eventImageOverlay');
    const eventSlide = document.getElementById('eventSlide');
    if (!overlay) return false;

    // Apply slide-open before making the overlay visible so the stage never paints
    // full-bleed and then snaps beside the panel (characters jump).
    const slideOpen = !!eventSlide?.classList.contains('open');
    if (slideOpen) {
        overlay.classList.add('slide-open');
        if (window.innerWidth <= 768) {
            eventSlide.classList.remove('full-screen');
        }
    } else {
        overlay.classList.remove('slide-open');
    }

    overlay.classList.add('open', 'dialogue-theater-stage-overlay');
    overlay.style.display = 'flex';
    overlay.style.opacity = '1';

    return true;
}

/** Keep overlay + stage DOM visible without repainting the current frame. */
export async function ensureDialogueTheaterStageOverlayVisible() {
    await ensureStageAssets();
    const stage = ensureStageDom();
    if (!stage) return false;
    return openDialogueTheaterStageOverlay();
}

/**
 * @param {import('../data/DialogueTheaterDataService.js').DialogueConversation} conversation
 */
export async function showDialogueTheaterStage(conversation) {
    await ensureStageAssets();
    const stage = ensureStageDom();
    if (!stage || !openDialogueTheaterStageOverlay()) return;

    delete stage.dataset.sceneUrlOverride;
    const overlay = document.getElementById('eventImageOverlay');
    if (overlay) delete overlay.dataset.storyCommentaryDirectPlay;

    paintStage(stage, conversation, null);
}

/**
 * Story Commentary Direct Play: theater renders over the event image.
 * On mobile, subtitles use the same info-panel slot as dialogue entries.
 * @param {import('../data/DialogueTheaterDataService.js').DialogueConversation} conversation
 * @param {string} sceneUrl
 */
export async function showDialogueTheaterStageWithSceneUrl(conversation, sceneUrl) {
    await ensureStageAssets();
    const stage = ensureStageDom({ keepEventImageSrc: true });
    if (!stage || !openDialogueTheaterStageOverlay()) return;

    const url = String(sceneUrl || '').trim();
    if (url) stage.dataset.sceneUrlOverride = url;
    else delete stage.dataset.sceneUrlOverride;

    const overlay = document.getElementById('eventImageOverlay');
    if (overlay) overlay.dataset.storyCommentaryDirectPlay = '1';

    paintStage(stage, conversation, null);
}

export function isStoryCommentaryDirectPlayActive() {
    return document.getElementById('eventImageOverlay')?.dataset.storyCommentaryDirectPlay === '1';
}

/**
 * Tear down Direct Play stage DOM and optionally restore #eventImage under an open overlay.
 * Does not stop audio — callers should stop playback first when needed.
 * @param {{ restoreEventImage?: boolean }} [options]
 */
export function endStoryCommentaryDirectPlayStage({ restoreEventImage = true } = {}) {
    const overlay = document.getElementById('eventImageOverlay');
    const wasDirect = overlay?.dataset.storyCommentaryDirectPlay === '1';
    const stage = document.getElementById('dialogueTheaterStage');
    const hadOverride = Boolean(stage?.dataset.sceneUrlOverride);
    if (!wasDirect && !hadOverride) return;

    stage?.remove();
    overlay?.classList.remove('dialogue-theater-stage-overlay');
    if (overlay) delete overlay.dataset.storyCommentaryDirectPlay;
    hideMobilePanelDialogueSlot();

    const defaultImg = document.getElementById('eventImage');
    const slide = window.standaloneEventSlide;
    const imagePath = String(slide?.currentImagePath || '').trim();
    if (
        restoreEventImage
        && defaultImg
        && imagePath
        && overlay?.classList.contains('open')
    ) {
        defaultImg.src = imagePath;
        defaultImg.style.display = 'block';
        defaultImg.style.opacity = '1';
    }
}

export function hideDialogueTheaterStage() {
    const overlay = document.getElementById('eventImageOverlay');
    if (overlay) delete overlay.dataset.storyCommentaryDirectPlay;
    overlay?.classList.remove('open', 'slide-open', 'dialogue-theater-stage-overlay');
    if (overlay) {
        overlay.style.display = 'none';
        overlay.style.opacity = '0';
    }

    document.getElementById('dialogueTheaterStage')?.remove();

    const defaultImg = document.getElementById('eventImage');
    if (defaultImg) {
        defaultImg.style.display = 'none';
        defaultImg.removeAttribute('src');
    }
}

/**
 * @param {import('../data/DialogueTheaterDataService.js').DialogueConversation} conversation
 * @param {number|null} activeLineIndex
 */
async function syncPanelDialogueWhenStageHidden(conversation, activeLineIndex) {
    if (!isMobileTheaterLayout()) return;
    await ensureStageAssets();
    syncPanelDialogue(conversation, activeLineIndex);
}

/**
 * @param {import('../data/DialogueTheaterDataService.js').DialogueConversation} conversation
 * @param {{ preservePanelDialogue?: boolean }} [options]
 */
export function resetDialogueTheaterStageToIdle(conversation, options = {}) {
    const stage = document.getElementById('dialogueTheaterStage');
    if (stage) {
        paintStage(stage, conversation, null, {
            preservePanelDialogue: options.preservePanelDialogue === true,
        });
        return;
    }
    if (!options.preservePanelDialogue) {
        void syncPanelDialogueWhenStageHidden(conversation, null);
    }
}

/**
 * @param {import('../data/DialogueTheaterDataService.js').DialogueConversation} conversation
 * @param {number} lineIndex
 */
export function updateDialogueTheaterStageActiveLine(conversation, lineIndex) {
    const stage = document.getElementById('dialogueTheaterStage');
    if (stage) {
        paintStage(stage, conversation, lineIndex);
        return;
    }
    void syncPanelDialogueWhenStageHidden(conversation, lineIndex);
}

/**
 * @param {import('../data/DialogueTheaterDataService.js').DialogueConversation} conversation
 */
export async function refreshDialogueTheaterStage(conversation) {
    const stage = document.getElementById('dialogueTheaterStage');
    if (!stage) return;
    await ensureStageAssets();
    paintStage(stage, conversation, null);
}
