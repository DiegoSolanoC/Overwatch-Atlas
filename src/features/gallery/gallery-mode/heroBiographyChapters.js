/**
 * Intel chapter list: one chapter at a time, or every chapter in order.
 * Chapter buttons match the music category tabs. Titles use the active palette.
 * Chapters are stored separately from the existing description text.
 */

import { normalizeArchiveChapters } from '../../system-interface/interface-left-panel/event-system/data/normalizeBioArchives.js';

/**
 * @param {object | null | undefined} entry
 * @returns {{ id: string, title: string, body: string }[]}
 */
export function readArchiveChapters(entry) {
    return normalizeArchiveChapters(entry) || [];
}

/**
 * Stored chapters, or the current description as one editable chapter.
 * The description is not kept as a separate locked block.
 * @param {object | null | undefined} entry
 * @param {string | null | undefined} descriptionText
 * @returns {{ id: string, title: string, body: string }[]}
 */
export function chaptersForIntel(entry, descriptionText) {
    const stored = readArchiveChapters(entry);
    if (stored.length) return stored.map((chapter) => ({ ...chapter }));
    const body = String(descriptionText || '').replace(/\r\n/g, '\n').trim();
    if (!body) return [];
    return [{ id: 'description', title: '', body }];
}

export function createEmptyChapter() {
    const id = `ch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    return { id, title: '', body: '' };
}

/**
 * @param {unknown} chapters
 * @returns {{ id: string, title: string, body: string }[]}
 */
export function chaptersForSave(chapters) {
    return normalizeArchiveChapters({ chapters }) || [];
}

/**
 * @param {{ title?: string }} chapter
 * @param {number} index
 */
function chapterLabel(chapter, index) {
    const title = String(chapter?.title || '').trim();
    return title || `Chapter ${index + 1}`;
}

/** Same cue as switching a music category tab. */
function playChapterSwitchSound() {
    try {
        window.SoundEffectsManager?.play?.('filterPick');
    } catch (_) { /* ignore */ }
}

/**
 * @param {HTMLElement | null} host
 * @param {{ id: string, title: string, body: string }[]} chapters
 * @param {{ mode: 'one' | 'all', index: number }} state
 * @param {{ onSelect: (index: number) => void, onToggleAll: () => void }} callbacks
 */
export function renderIntelChapterView(host, chapters, state, callbacks) {
    if (!host) return;
    host.replaceChildren();
    if (!chapters.length) {
        host.hidden = true;
        return;
    }
    host.hidden = false;

    const hasTitle = chapters.some((chapter) => String(chapter.title || '').trim());
    const showChooser = chapters.length > 1 || hasTitle;
    if (!showChooser) {
        const text = document.createElement('div');
        text.className = 'gallery-mode__archive-description-body gallery-mode__chapter-body';
        text.textContent = chapters[0]?.body || '';
        host.append(text);
        return;
    }

    const nav = document.createElement('div');
    nav.className = 'music-category-tabs gallery-mode__chapter-nav';
    nav.setAttribute('role', 'tablist');
    nav.setAttribute('aria-label', 'Chapters');

    chapters.forEach((chapter, index) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'music-category-tab music-category-tab--slant';
        btn.setAttribute('role', 'tab');
        const selected = state.mode !== 'all' && state.index === index;
        btn.classList.toggle('active', selected);
        btn.setAttribute('aria-selected', selected ? 'true' : 'false');
        const label = document.createElement('span');
        label.className = 'music-category-tab-label';
        label.textContent = chapterLabel(chapter, index);
        btn.append(label);
        btn.addEventListener('click', () => {
            const already = state.mode !== 'all' && state.index === index;
            if (!already) playChapterSwitchSound();
            callbacks.onSelect(index);
        });
        nav.append(btn);
    });

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'music-category-tab music-category-tab--slant gallery-mode__chapter-all';
    allBtn.title = 'Show every chapter in order';
    const showingAll = state.mode === 'all';
    allBtn.classList.toggle('active', showingAll);
    allBtn.setAttribute('aria-pressed', showingAll ? 'true' : 'false');
    const allLabel = document.createElement('span');
    allLabel.className = 'music-category-tab-label';
    allLabel.textContent = 'All';
    allBtn.append(allLabel);
    allBtn.addEventListener('click', () => {
        playChapterSwitchSound();
        callbacks.onToggleAll();
    });
    nav.append(allBtn);
    host.append(nav);

    const readout = document.createElement('div');
    readout.className = 'gallery-mode__chapter-readout';
    const indexes = showingAll ? chapters.map((_, index) => index) : [state.index];
    indexes.forEach((index) => {
        const chapter = chapters[index];
        if (!chapter) return;
        const title = document.createElement('h3');
        title.className = 'gallery-mode__chapter-heading';
        title.textContent = chapterLabel(chapter, index);
        const text = document.createElement('div');
        text.className = 'gallery-mode__archive-description-body gallery-mode__chapter-body';
        text.textContent = chapter.body || '';
        readout.append(title, text);
    });
    host.append(readout);
}

/**
 * @param {HTMLElement | null} host
 * @returns {{ id: string, title: string, body: string }[]}
 */
export function readIntelChapterEditor(host) {
    if (!host) return [];
    return [...host.querySelectorAll('.gallery-mode__chapter-card')].map((card) => {
        const title = card.querySelector('.gallery-mode__chapter-title-input');
        const body = card.querySelector('.gallery-mode__chapter-body-input');
        return {
            id: card.getAttribute('data-chapter-id') || createEmptyChapter().id,
            title: title instanceof HTMLInputElement ? title.value : '',
            body: body instanceof HTMLTextAreaElement ? body.value : '',
        };
    });
}

/**
 * @param {HTMLElement | null} host
 * @param {{ id: string, title: string, body: string }[]} chapters
 * @param {{
 *   onMove: (index: number, delta: number) => void,
 *   onDelete: (index: number) => void,
 *   onAdd: () => void,
 * }} callbacks
 */
export function renderIntelChapterEditor(host, chapters, callbacks) {
    if (!host) return;
    host.replaceChildren();

    const list = document.createElement('div');
    list.className = 'gallery-mode__chapter-editor-list';

    chapters.forEach((chapter, index) => {
        const card = document.createElement('article');
        card.className = 'gallery-mode__chapter-card';
        card.setAttribute('data-chapter-id', chapter.id);

        const tools = document.createElement('div');
        tools.className = 'gallery-mode__chapter-card-tools';

        const up = document.createElement('button');
        up.type = 'button';
        up.className = 'gallery-mode__archive-description-btn gallery-mode__chapter-tool';
        up.textContent = 'Up';
        up.disabled = index === 0;
        up.addEventListener('click', () => callbacks.onMove(index, -1));

        const down = document.createElement('button');
        down.type = 'button';
        down.className = 'gallery-mode__archive-description-btn gallery-mode__chapter-tool';
        down.textContent = 'Down';
        down.disabled = index === chapters.length - 1;
        down.addEventListener('click', () => callbacks.onMove(index, 1));

        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'gallery-mode__archive-description-btn gallery-mode__archive-description-btn--danger gallery-mode__chapter-tool';
        remove.textContent = 'Delete';
        remove.addEventListener('click', () => callbacks.onDelete(index));

        tools.append(up, down, remove);

        const title = document.createElement('input');
        title.type = 'text';
        title.className = 'gallery-mode__chapter-title-input';
        title.value = chapter.title || '';
        title.placeholder = 'Chapter title';
        title.setAttribute('aria-label', `Title for chapter ${index + 1}`);

        const body = document.createElement('textarea');
        body.className = 'gallery-mode__chapter-body-input';
        body.value = chapter.body || '';
        body.placeholder = 'Chapter text';
        body.setAttribute('aria-label', `Text for chapter ${index + 1}`);
        body.rows = 6;

        card.append(tools, title, body);
        list.append(card);
    });

    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'gallery-mode__archive-description-btn gallery-mode__chapter-add';
    add.textContent = 'Add chapter';
    add.addEventListener('click', () => callbacks.onAdd());

    host.append(list, add);
}
