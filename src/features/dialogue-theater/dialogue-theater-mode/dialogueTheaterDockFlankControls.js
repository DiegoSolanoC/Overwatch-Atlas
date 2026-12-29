/**
 * Theater dock trap flanks — Character A + Back (left), Dialogue List + Character B (right).
 * Selection screen: Back grayed; Dialogue List opens the curated or full list.
 * List: Back returns to the character menu; A/B fields can change or clear the pair live.
 */

import {
    backToTheaterCharacterSelect,
    confirmTheaterCharacterSelection,
    getTheaterCharacterSlots,
    getTheaterSelectedHeroIds,
    isTheaterCharacterSelectVisible,
    isTheaterListVisible,
    setTheaterCharacterSlot,
} from '../dialogue-theater-list/dialogueTheaterCharacterSelection.js?v=3';
import { closeDialogueTheaterInfoPanel } from '../dialogue-theater-info-panel/DialogueTheaterInfoPanel.js';
import {
    heroFilterIconUrl,
    loadDialogueTheaterHeroes,
} from '../data/loadDialogueTheaterAssets.js';
import { setupSingleValueAutocomplete } from '../dialogue-theater-info-panel/dialogueTheaterSingleAutocomplete.js?v=4';
import {
    buildDialogueTheaterSpeakerOptions,
    resolveExactRosterHero,
} from '../dialogue-theater-list/dialogueTheaterPairSearch.js';

const BACK_ICON_SRC = 'src/assets/images/Icons/Utility%20Icons/Back%20Arrow.png';
const DIALOGUE_LIST_ICON_SRC = 'src/assets/images/Icons/Mode%20Icons/Theater.png';
const HERO_ICON_FALLBACK = 'src/assets/images/Icons/Filter Icons/Heroes Icon.png';

/** @type {HTMLButtonElement | null} */
let backBtn = null;

/** @type {HTMLButtonElement | null} */
let confirmBtn = null;

/** @type {HTMLElement | null} */
let slotAEl = null;

/** @type {HTMLElement | null} */
let slotBEl = null;

/** @type {string[]} */
let manifestHeroes = [];

/** @type {boolean} */
let heroesReady = false;

/**
 * @param {object} opts
 * @param {string} opts.id
 * @param {string} opts.label
 * @param {string} opts.title
 * @param {string} opts.iconPath
 * @param {string} opts.iconSpanId
 * @returns {HTMLButtonElement}
 */
function buildFlankButton({ id, label, title, iconPath, iconSpanId }) {
    const existing = document.getElementById(id);
    if (existing instanceof HTMLButtonElement) return existing;

    const btn = document.createElement('button');
    btn.id = id;
    btn.type = 'button';
    btn.className = 'globe-control-btn dock-trap-flank__btn theater-dock-flank-btn';
    btn.title = title;
    btn.setAttribute('aria-label', title);

    const iconWrap = document.createElement('span');
    iconWrap.id = iconSpanId;
    iconWrap.setAttribute('aria-hidden', 'true');
    const img = document.createElement('img');
    img.src = iconPath;
    img.alt = '';
    img.decoding = 'async';
    iconWrap.appendChild(img);

    const labelEl = document.createElement('span');
    labelEl.className = 'globe-control-btn__label';
    labelEl.textContent = label;

    btn.append(iconWrap, labelEl);
    return btn;
}

/**
 * @param {'A'|'B'} slot
 * @returns {HTMLElement}
 */
function buildCharacterSlot(slot) {
    const id = slot === 'A' ? 'theaterDockCharacterA' : 'theaterDockCharacterB';
    const existing = document.getElementById(id);
    if (existing instanceof HTMLElement) return existing;

    const wrap = document.createElement('div');
    wrap.id = id;
    wrap.className = `theater-dock-character theater-dock-character--${slot.toLowerCase()}`;
    wrap.dataset.slot = slot;

    const chip = document.createElement('span');
    chip.className = 'theater-dock-character__chip';
    chip.hidden = true;

    const icon = document.createElement('img');
    icon.className = 'theater-dock-character__icon';
    icon.alt = '';
    icon.decoding = 'async';
    chip.appendChild(icon);

    const field = document.createElement('div');
    field.className = 'theater-dock-character__field';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'theater-dock-character__input';
    input.id = slot === 'A' ? 'theaterDockCharacterAInput' : 'theaterDockCharacterBInput';
    input.placeholder = `Character ${slot}`;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('aria-label', `Character ${slot}`);

    field.appendChild(input);
    wrap.append(chip, field);
    return wrap;
}

/**
 * @param {HTMLElement} wrap
 * @param {string} heroId
 */
function syncCharacterSlotChrome(wrap, heroId) {
    const icon = wrap.querySelector('.theater-dock-character__icon');
    const input = wrap.querySelector('.theater-dock-character__input');
    if (input instanceof HTMLInputElement && document.activeElement !== input) {
        input.value = heroId || '';
    }
    const chip = wrap.querySelector('.theater-dock-character__chip');
    if (!(icon instanceof HTMLImageElement)) return;
    const src = heroId ? heroFilterIconUrl(heroId) : '';
    if (!src) {
        if (chip instanceof HTMLElement) chip.hidden = true;
        icon.removeAttribute('src');
        icon.alt = '';
        return;
    }
    if (chip instanceof HTMLElement) chip.hidden = false;
    icon.alt = heroId;
    icon.src = src;
    icon.onerror = () => {
        icon.onerror = null;
        icon.src = HERO_ICON_FALLBACK;
    };
}

/**
 * @param {HTMLElement} wrap
 * @param {'A'|'B'} slot
 */
function wireCharacterSlot(wrap, slot) {
    const input = wrap.querySelector('.theater-dock-character__input');
    if (!(input instanceof HTMLInputElement) || input.dataset.theaterSlotWired === '1') return;
    input.dataset.theaterSlotWired = '1';

    const applyFromInput = () => {
        const raw = input.value;
        if (!String(raw || '').trim()) {
            setTheaterCharacterSlot(slot, '');
            syncCharacterSlotChrome(wrap, '');
            return;
        }
        const resolved = resolveExactRosterHero(raw, manifestHeroes);
        if (!resolved) {
            const chip = wrap.querySelector('.theater-dock-character__chip');
            if (chip instanceof HTMLElement) chip.hidden = true;
            return;
        }
        setTheaterCharacterSlot(slot, resolved);
        syncCharacterSlotChrome(wrap, resolved);
    };

    let debounceTimer = 0;
    input.addEventListener('input', () => {
        window.clearTimeout(debounceTimer);
        debounceTimer = window.setTimeout(applyFromInput, 120);
    });
    input.addEventListener('change', applyFromInput);
}

function ensureBackButton() {
    if (backBtn?.isConnected) return backBtn;
    backBtn = buildFlankButton({
        id: 'theaterDockBackBtn',
        label: 'Back',
        title: 'Back to character select',
        iconPath: BACK_ICON_SRC,
        iconSpanId: 'theaterDockBackIcon',
    });
    backBtn.addEventListener('click', () => {
        if (backBtn?.disabled) return;
        window.SoundEffectsManager?.play?.('eventClick');
        closeDialogueTheaterInfoPanel();
        backToTheaterCharacterSelect();
    });
    return backBtn;
}

function paintDialogueListButton(btn) {
    if (!(btn instanceof HTMLButtonElement)) return;
    btn.title = 'Open dialogue list';
    btn.setAttribute('aria-label', 'Open dialogue list');
    const labelEl = btn.querySelector('.globe-control-btn__label');
    if (labelEl) {
        labelEl.replaceChildren();
        const line1 = document.createElement('span');
        line1.textContent = 'Dialogue';
        const line2 = document.createElement('span');
        line2.textContent = 'List';
        labelEl.append(line1, line2);
    }
    const img = btn.querySelector('img');
    if (img instanceof HTMLImageElement) img.src = DIALOGUE_LIST_ICON_SRC;
}

function ensureConfirmButton() {
    if (confirmBtn?.isConnected) {
        paintDialogueListButton(confirmBtn);
        return confirmBtn;
    }
    confirmBtn = buildFlankButton({
        id: 'theaterDockConfirmBtn',
        label: 'Dialogue',
        title: 'Open dialogue list',
        iconPath: DIALOGUE_LIST_ICON_SRC,
        iconSpanId: 'theaterDockConfirmIcon',
    });
    paintDialogueListButton(confirmBtn);
    confirmBtn.addEventListener('click', () => {
        if (confirmBtn?.disabled) return;
        window.SoundEffectsManager?.play?.('eventClick');
        closeDialogueTheaterInfoPanel();
        confirmTheaterCharacterSelection();
    });
    return confirmBtn;
}

async function ensureHeroOptions() {
    if (!heroesReady) {
        manifestHeroes = await loadDialogueTheaterHeroes();
        heroesReady = true;
    }
    const options = buildDialogueTheaterSpeakerOptions(manifestHeroes);
    const inputA = document.getElementById('theaterDockCharacterAInput');
    const inputB = document.getElementById('theaterDockCharacterBInput');
    if (inputA instanceof HTMLInputElement) {
        setupSingleValueAutocomplete(inputA, options, 'heroes', { placement: 'above' });
    }
    if (inputB instanceof HTMLInputElement) {
        setupSingleValueAutocomplete(inputB, options, 'heroes', { placement: 'above' });
    }
}

/**
 * Place Character A + Back left, Confirm + Character B right.
 */
export function mountDialogueTheaterDockFlankControls() {
    const left = document.getElementById('dockTrapFlankLeft');
    const right = document.getElementById('dockTrapFlankRight');
    if (!left || !right) return;

    slotAEl = buildCharacterSlot('A');
    slotBEl = buildCharacterSlot('B');
    wireCharacterSlot(slotAEl, 'A');
    wireCharacterSlot(slotBEl, 'B');

    const back = ensureBackButton();
    const confirm = ensureConfirmButton();

    if (slotAEl.parentElement !== left) left.appendChild(slotAEl);
    if (back.parentElement !== left) left.appendChild(back);
    if (confirm.parentElement !== right) right.appendChild(confirm);
    if (slotBEl.parentElement !== right) right.appendChild(slotBEl);

    void ensureHeroOptions().then(() => {
        syncDialogueTheaterDockFlankControls();
    });
    syncDialogueTheaterDockFlankControls();
}

export function unmountDialogueTheaterDockFlankControls() {
    backBtn?.remove();
    confirmBtn?.remove();
    slotAEl?.remove();
    slotBEl?.remove();
    backBtn = null;
    confirmBtn = null;
    slotAEl = null;
    slotBEl = null;
}

export function syncDialogueTheaterDockFlankControls() {
    const onSelectScreen = isTheaterCharacterSelectVisible();
    const selectedCount = getTheaterSelectedHeroIds().length;
    const slots = getTheaterCharacterSlots();

    const back = backBtn || document.getElementById('theaterDockBackBtn');
    if (back instanceof HTMLButtonElement) {
        back.disabled = onSelectScreen;
        back.classList.toggle('toggle-off', onSelectScreen);
        back.title = onSelectScreen
            ? 'Open the dialogue list first'
            : 'Back to character select';
        back.setAttribute('aria-label', back.title);
    }

    const confirm = confirmBtn || document.getElementById('theaterDockConfirmBtn');
    if (confirm instanceof HTMLButtonElement) {
        paintDialogueListButton(confirm);
        const canOpenList = onSelectScreen;
        confirm.disabled = !canOpenList;
        confirm.classList.toggle('toggle-off', !canOpenList);
        confirm.title = !onSelectScreen
            ? 'Dialogue list already open'
            : selectedCount === 0
                ? 'Open the full dialogue list'
                : selectedCount === 1
                    ? 'Open this character’s interactions'
                    : 'Open interactions between these characters';
        confirm.setAttribute('aria-label', confirm.title);
    }

    const wrapA = slotAEl || document.getElementById('theaterDockCharacterA');
    const wrapB = slotBEl || document.getElementById('theaterDockCharacterB');
    if (wrapA instanceof HTMLElement) syncCharacterSlotChrome(wrapA, slots.a);
    if (wrapB instanceof HTMLElement) syncCharacterSlotChrome(wrapB, slots.b);

    const listOpen = isTheaterListVisible();
    wrapA?.classList.toggle('theater-dock-character--live', listOpen);
    wrapB?.classList.toggle('theater-dock-character--live', listOpen);
}
