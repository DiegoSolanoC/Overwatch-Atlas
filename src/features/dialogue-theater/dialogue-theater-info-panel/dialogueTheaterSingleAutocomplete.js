/**
 * Single-value predictive text (hero / voiceline) — same row UI as filter autocomplete.
 */

import { buildMatches, normalizeForPredictiveMatch } from '../../system-interface/interface-left-panel/event-system/form/autocomplete/tokenInputMatching.js';
import { renderTokenPickRow } from '../../system-interface/interface-left-panel/event-system/form/autocomplete/renderTokenPickRow.js';
import {
    dismissOtherDialogueTheaterAutocompletes,
    registerAutocompleteDismiss,
    unregisterAutocompleteDismiss,
} from './dialogueTheaterAutocompleteDismiss.js';

function playFilterPickSound() {
    if (typeof window !== 'undefined') {
        window.SoundEffectsManager?.play?.('filterPick');
    }
}

/**
 * @param {string} value
 * @param {string[]} options
 * @returns {string|null}
 */
function findExactHeroMatch(value, options) {
    const needle = normalizeForPredictiveMatch(value);
    if (!needle) return null;
    const match = options.find(
        (option) => normalizeForPredictiveMatch(option) === needle,
    );
    return match ? String(match).trim() : null;
}

/**
 * @param {HTMLInputElement} input
 * @param {string[]} options
 */
function maybePlayFilterPickForExactHero(input, options) {
    const exact = findExactHeroMatch(input.value, options);
    if (!exact) {
        input.dataset.heroFilterSoundMatch = '';
        return;
    }
    const key = exact.toLowerCase();
    if (input.dataset.heroFilterSoundMatch === key) return;
    input.dataset.heroFilterSoundMatch = key;
    playFilterPickSound();
}

/**
 * @param {HTMLInputElement} input
 * @param {string[]} options
 */
export function updateSingleValueAutocompleteOptions(input, options) {
    if (input) input._singleAutocompleteOptions = options;
}

/**
 * @param {HTMLInputElement} input
 * @param {string[]} options
 * @param {'heroes'|'voicelines'} type
 * @param {{ placement?: 'fixed'|'inline'|'overlay'|'above' }} [config]
 */
export function setupSingleValueAutocomplete(input, options, type, config = {}) {
    if (!input) return;

    if (input.dataset.singleAutocompleteWired === '1') {
        updateSingleValueAutocompleteOptions(input, options);
        return;
    }
    input.dataset.singleAutocompleteWired = '1';
    input._singleAutocompleteOptions = options;

    const placement =
        config.placement === 'overlay'
            ? 'overlay'
            : config.placement === 'inline'
              ? 'inline'
              : config.placement === 'above'
                ? 'above'
                : 'fixed';

    /** @type {HTMLElement|null} */
    let listEl = null;

    const getAboveField = () => {
        const field = input.closest('.theater-dock-character__field');
        return field instanceof HTMLElement ? field : input;
    };

    const setAboveSuggesting = (on) => {
        const dockSlot = input.closest('.theater-dock-character');
        if (dockSlot instanceof HTMLElement) {
            dockSlot.classList.toggle('theater-dock-character--suggesting', on);
        }
    };

    const readBodyScale = () => {
        const transform = typeof window !== 'undefined'
            ? window.getComputedStyle(document.body).transform
            : '';
        const matrix = String(transform || '').match(/matrix\(([^)]+)\)/);
        if (matrix) {
            const scale = Number(matrix[1].split(',')[0]);
            if (Number.isFinite(scale) && scale > 0) return scale;
        }
        const raw = typeof window !== 'undefined'
            ? window.getComputedStyle(document.documentElement).getPropertyValue('--desktop-scale')
            : '';
        const scale = Number(raw);
        return Number.isFinite(scale) && scale > 0 ? scale : 1;
    };

    const positionAboveList = () => {
        if (!(listEl instanceof HTMLElement) || placement !== 'above') return;
        const field = getAboveField();
        const scale = readBodyScale();
        const rect = field.getBoundingClientRect();
        const localLeft = rect.left / scale;
        const localTop = rect.top / scale;
        const localWidth = rect.width / scale;
        const width = Math.max(localWidth, 220);
        const left = localLeft + (localWidth - width) / 2;
        listEl.style.position = 'fixed';
        listEl.style.left = `${left}px`;
        listEl.style.right = 'auto';
        listEl.style.width = `${width}px`;
        listEl.style.bottom = 'auto';
        const listHeight = listEl.offsetHeight || 240;
        listEl.style.top = `${Math.max(8, localTop - listHeight - 8)}px`;
        listEl.style.zIndex = '10050';
        listEl.style.pointerEvents = 'auto';
        listEl.style.lineHeight = 'normal';
    };

    const removeList = () => {
        listEl?.remove();
        listEl = null;
        setAboveSuggesting(false);
        unregisterAutocompleteDismiss(removeList);
    };

    const getOptions = () =>
        Array.isArray(input._singleAutocompleteOptions) ? input._singleAutocompleteOptions : options;

    const getOverlayAnchor = () => {
        const heroWrap = input.closest('.dialogue-theater-line__hero-input-wrap');
        if (heroWrap instanceof HTMLElement) return heroWrap;
        const pairWrap = input.closest('.dialogue-theater-pair-search-col__input-wrap');
        if (pairWrap instanceof HTMLElement) return pairWrap;
        const heroField = input.closest('.dialogue-theater-line__hero-field');
        if (heroField instanceof HTMLElement) return heroField;
        const col = input.closest('.dialogue-theater-pair-search-col');
        if (col instanceof HTMLElement) return col;
        const wrap = input.closest('.dialogue-theater-pair-search-slot__input-wrap');
        if (wrap instanceof HTMLElement) return wrap;
        const field = input.closest('.dialogue-theater-pair-search-slot__field');
        return field instanceof HTMLElement ? field : input.parentElement;
    };

    const getInlineAnchor = () => {
        const heroWrap = input.closest('.dialogue-theater-line__hero-input-wrap');
        if (heroWrap instanceof HTMLElement) return heroWrap;
        const pairWrap = input.closest('.dialogue-theater-pair-search-col__input-wrap');
        if (pairWrap instanceof HTMLElement) return pairWrap;
        const col = input.closest('.dialogue-theater-pair-search-col');
        if (col instanceof HTMLElement) return col;
        const field = input.closest('.dialogue-theater-pair-search-slot__field');
        return field instanceof HTMLElement ? field : input.parentElement;
    };

    const positionOverlayList = () => {
        if (!(listEl instanceof HTMLElement) || placement !== 'overlay') return;
        const anchor = getOverlayAnchor();
        if (!(anchor instanceof HTMLElement)) return;

        const anchorRect = anchor.getBoundingClientRect();
        const inputRect = input.getBoundingClientRect();
        listEl.style.position = 'absolute';
        listEl.style.left = '0';
        listEl.style.right = '0';
        listEl.style.top = `${inputRect.bottom - anchorRect.top + 4}px`;
        listEl.style.width = '100%';
    };

    const onInput = () => {
        removeList();
        const value = input.value;
        const matchType = type === 'heroes' ? 'heroes' : 'countries';
        const currentOptions = getOptions();
        const matches = buildMatches(value, currentOptions, matchType).slice(0, 8);
        if (type === 'heroes') {
            maybePlayFilterPickForExactHero(input, currentOptions);
        }
        if (matches.length === 0) return;

        dismissOtherDialogueTheaterAutocompletes(removeList);

        listEl = document.createElement('div');
        listEl.className = 'filter-autocomplete-list dialogue-theater-autocomplete-list';
        if (placement === 'overlay') {
            listEl.classList.add('dialogue-theater-autocomplete-list--overlay');
            listEl.style.minWidth = '0';
        } else if (placement === 'inline') {
            listEl.classList.add('dialogue-theater-autocomplete-list--inline');
            listEl.style.minWidth = '0';
            listEl.style.width = '100%';
        } else if (placement === 'above') {
            listEl.classList.add('dialogue-theater-autocomplete-list--above');
            listEl.style.minWidth = '0';
        } else {
            const rect = input.getBoundingClientRect();
            listEl.style.left = `${rect.left}px`;
            listEl.style.top = `${rect.bottom + 4}px`;
            listEl.style.width = `${Math.max(rect.width, 220)}px`;
        }

        if (type === 'heroes') {
            matches.forEach((hero) => {
                renderTokenPickRow(listEl, {
                    matchHeroName: hero,
                    onPick: () => {
                        input.value = hero;
                        input.dataset.heroFilterSoundMatch = String(hero).trim().toLowerCase();
                        playFilterPickSound();
                        input.dispatchEvent(new Event('input', { bubbles: true }));
                        input.dispatchEvent(new Event('change', { bubbles: true }));
                        removeList();
                        input.focus();
                    },
                });
            });
        } else {
            matches.forEach((file) => {
                const row = document.createElement('button');
                row.type = 'button';
                row.className = 'filter-autocomplete-item dialogue-theater-voice-item';
                row.textContent = file;
                row.addEventListener('mousedown', (e) => e.preventDefault());
                row.addEventListener('click', () => {
                    input.value = file;
                    input.dispatchEvent(new Event('input', { bubbles: true }));
                    input.dispatchEvent(new Event('change', { bubbles: true }));
                    removeList();
                    input.focus();
                });
                listEl.appendChild(row);
            });
        }

        registerAutocompleteDismiss(removeList);

        if (placement === 'overlay') {
            getOverlayAnchor()?.appendChild(listEl);
            positionOverlayList();
        } else if (placement === 'inline') {
            getInlineAnchor()?.appendChild(listEl);
        } else if (placement === 'above') {
            document.body.appendChild(listEl);
            setAboveSuggesting(true);
            positionAboveList();
        } else {
            document.body.appendChild(listEl);
        }
    };

    const onBlur = () => {
        setTimeout(removeList, 200);
    };

    input.addEventListener('input', onInput);
    input.addEventListener('focus', () => {
        if (placement === 'above' && String(input.value || '').trim()) onInput();
    });
    input.addEventListener('blur', onBlur);
}
