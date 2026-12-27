/**
 * Theater character select — Tank | Damage | Support hero grid.
 * Click toggles A/B selection; Dialogue List on the dock opens the curated list.
 */

import { buildHeroRoleSelectBoard } from '../../shared/hero-role-select/buildHeroRoleSelectBoard.js';
import {
    resolveManifestHeroId,
} from '../../system-interface/interface-filter-menu/buttons/filterKeyMapping.js';
import { heroFilterIconUrl } from '../data/loadDialogueTheaterAssets.js';
import { isChatterEntry } from '../data/dialogueTheaterEntryType.js';
import { heroNamesMatch } from './dialogueTheaterHeroFilter.js';
import { getTheaterCharacterSlots } from './dialogueTheaterCharacterSelection.js?v=3';

/**
 * @returns {string[]}
 */
function manifestHeroes() {
    const fs = typeof window !== 'undefined' ? window.FilterService : null;
    return Array.isArray(fs?.heroes) ? fs.heroes : [];
}

/**
 * @param {import('../data/DialogueTheaterDataService.js').DialogueConversation} row
 * @param {string[]} heroes
 * @returns {string}
 */
export function resolveChatterHeroId(row, heroes) {
    const fromName = resolveManifestHeroId(row?.name, heroes);
    if (fromName) return fromName;
    const lineHero = row?.lines?.find((line) => String(line?.hero || '').trim())?.hero;
    return resolveManifestHeroId(lineHero, heroes) || '';
}

/**
 * @param {string} heroId
 * @param {import('../data/DialogueTheaterDataService.js').DialogueConversation[]} rows
 * @param {string[]} [heroes]
 * @returns {import('../data/DialogueTheaterDataService.js').DialogueConversation|null}
 */
export function findChatterForHero(heroId, rows, heroes = manifestHeroes()) {
    const want = String(heroId || '').trim();
    if (!want) return null;
    for (const row of rows || []) {
        if (!isChatterEntry(row)) continue;
        const id = resolveChatterHeroId(row, heroes);
        if (id && (id === want || heroNamesMatch(id, want, heroes))) return row;
        if (heroNamesMatch(row?.name, want, heroes)) return row;
    }
    return null;
}

/**
 * @param {string} label
 * @param {import('../data/DialogueTheaterDataService.js').DialogueConversation} row
 * @param {number} index1Based
 */
function showChatterSummaryBadge(label, row, index1Based) {
    const badge = typeof window !== 'undefined' ? window.SummaryInfoBadge : null;
    if (!badge?.show) return;
    const lineCount = Array.isArray(row?.lines) ? row.lines.length : 0;
    const num = Number.isFinite(index1Based) && index1Based > 0 ? index1Based : null;
    badge.show(
        num,
        label,
        [],
        'Chatter',
        null,
        [],
        lineCount > 0 ? `${lineCount} line${lineCount === 1 ? '' : 's'}` : '',
    );
}

function hideChatterSummaryBadge() {
    window.SummaryInfoBadge?.hide?.();
}

/**
 * Paint A/B selection on an already-mounted hero board.
 * @param {HTMLElement|null|undefined} board
 * @param {string[]} selectedHeroIds
 */
export function syncTheaterCharacterSelectState(board, selectedHeroIds) {
    if (!(board instanceof HTMLElement)) return;
    const slots = getTheaterCharacterSlots();
    const selected = Array.isArray(selectedHeroIds) ? selectedHeroIds : [];
    for (const btn of board.querySelectorAll('.chatters-hero-card')) {
        if (!(btn instanceof HTMLElement)) continue;
        const id = String(btn.dataset.heroId || '').trim();
        const isA = Boolean(slots.a) && id === slots.a;
        const isB = Boolean(slots.b) && id === slots.b;
        const isSelected = isA || isB || selected.includes(id);
        btn.classList.toggle('chatters-hero-card--selected', isSelected);
        btn.classList.toggle('chatters-hero-card--slot-a', isA);
        btn.classList.toggle('chatters-hero-card--slot-b', isB);
        btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    }
}

/**
 * Build Tank | Damage | Support (+ Unassigned if needed) character select board.
 * @param {import('../data/DialogueTheaterDataService.js').DialogueConversation[]} rows
 * @param {{
 *   selectedHeroIds?: string[],
 *   onToggle?: (heroId: string) => void,
 * }} [options]
 * @returns {Promise<HTMLElement>}
 */
export async function buildChattersHeroSelectGrid(rows, options = {}) {
    const heroes = manifestHeroes();
    /** @type {Map<string, import('../data/DialogueTheaterDataService.js').DialogueConversation>} */
    const chatterByHeroId = new Map();

    for (const row of rows || []) {
        if (!isChatterEntry(row)) continue;
        const heroId = resolveChatterHeroId(row, heroes);
        if (heroId && !chatterByHeroId.has(heroId)) {
            chatterByHeroId.set(heroId, row);
        } else if (!heroId) {
            const fallbackId = String(row.name || row.id);
            if (fallbackId && !chatterByHeroId.has(fallbackId)) {
                chatterByHeroId.set(fallbackId, row);
            }
        }
    }

    const rosterIds = heroes.length ? heroes : [...chatterByHeroId.keys()];
    const selectedHeroIds = Array.isArray(options.selectedHeroIds) ? options.selectedHeroIds : [];
    const onToggle = typeof options.onToggle === 'function' ? options.onToggle : () => {};

    /** @type {Map<string, number>} */
    const indexById = new Map();
    let chatterIndex = 0;
    for (const row of rows || []) {
        if (!isChatterEntry(row) || !row?.id) continue;
        chatterIndex += 1;
        indexById.set(row.id, chatterIndex);
    }

    const board = await buildHeroRoleSelectBoard(rosterIds, {
        ariaLabel: 'Theater characters',
        ariaLabelSuffix: 'select',
        iconUrl: (heroId) => {
            const row = chatterByHeroId.get(heroId);
            return heroFilterIconUrl(heroId) || heroFilterIconUrl(row?.name) || '';
        },
        onCardHover: (heroId, label) => {
            const row = chatterByHeroId.get(heroId);
            if (!row) return;
            showChatterSummaryBadge(label, row, indexById.get(row.id) || 0);
        },
        onCardLeave: hideChatterSummaryBadge,
        onSelect: (heroId) => {
            onToggle(heroId);
        },
    });

    syncTheaterCharacterSelectState(board, selectedHeroIds);
    return board;
}
