/**
 * Theater character picks — independent A/B slots, then Dialogue List to open the list.
 * Clearing a slot on the list drops that character; clearing both shows every interaction.
 * Dialogue List with no characters opens the full interaction list.
 */

/** @type {string} */
let slotA = '';

/** @type {string} */
let slotB = '';

/** @type {boolean} */
let listOpen = false;

/** @type {Set<() => void>} */
const listeners = new Set();

function notify() {
    for (const listener of listeners) {
        try {
            listener();
        } catch (_) { /* ignore */ }
    }
}

/**
 * @returns {{ a: string, b: string }}
 */
export function getTheaterCharacterSlots() {
    return { a: slotA, b: slotB };
}

/**
 * Compact selected ids (A then B), skipping empty slots.
 * @returns {string[]}
 */
export function getTheaterSelectedHeroIds() {
    return [slotA, slotB].filter(Boolean);
}

/**
 * Active list filters. Empty while the character menu is showing.
 * @returns {string[]}
 */
export function getTheaterConfirmedHeroIds() {
    return listOpen ? getTheaterSelectedHeroIds() : [];
}

/**
 * @returns {boolean}
 */
export function isTheaterListVisible() {
    return listOpen;
}

/**
 * True when the curated/all-interactions list is showing.
 * Kept as the previous name used by list/dock callers.
 * @returns {boolean}
 */
export function isTheaterSelectionConfirmed() {
    return listOpen;
}

/**
 * @returns {boolean}
 */
export function isTheaterCharacterSelectVisible() {
    return !listOpen;
}

/**
 * @param {'A'|'B'|string} slot
 * @param {string} heroId
 */
export function setTheaterCharacterSlot(slot, heroId) {
    const id = String(heroId || '').trim();
    const key = String(slot || '').trim().toUpperCase();
    if (key === 'A') {
        if (slotA === id) return;
        slotA = id;
        if (slotA && slotA === slotB) slotB = '';
    } else if (key === 'B') {
        if (slotB === id) return;
        slotB = id;
        if (slotB && slotB === slotA) slotA = '';
    } else {
        return;
    }
    notify();
}

/**
 * Toggle a roster hero. First empty slot is A, then B. A third pick replaces B.
 * Clicking a selected hero clears that slot.
 *
 * @param {string} heroId
 */
export function toggleTheaterCharacter(heroId) {
    const id = String(heroId || '').trim();
    if (!id) return;

    if (slotA === id) slotA = '';
    else if (slotB === id) slotB = '';
    else if (!slotA) slotA = id;
    else if (!slotB) slotB = id;
    else slotB = id;

    listOpen = false;
    notify();
}

/**
 * @returns {boolean}
 */
export function confirmTheaterCharacterSelection() {
    listOpen = true;
    notify();
    return true;
}

export function backToTheaterCharacterSelect() {
    if (!listOpen) return;
    listOpen = false;
    notify();
}

export function resetTheaterCharacterSelection() {
    slotA = '';
    slotB = '';
    listOpen = false;
    notify();
}

/**
 * @param {() => void} listener
 * @returns {() => void}
 */
export function subscribeTheaterCharacterSelection(listener) {
    if (typeof listener !== 'function') return () => {};
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
