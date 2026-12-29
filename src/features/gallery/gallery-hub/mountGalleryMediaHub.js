/**
 * Gallery media hub. Section chips sit on the dock flanks. Entries use the
 * same thumbnail list as Story and Theater. The title sits under the image,
 * a title search filters the open section, and cards can be dragged into a
 * new order that is saved in the gallery order file.
 */

import { triggerHomeExit } from '../../universal-features/atlas-header/triggerHomeExit.js';
import { openExternalUrlAfterConfirm } from '../../system-interface/interface-shared/dialogs/ExternalLinkConfirm.js';
import {
    clearEventSourceMediaEmbed,
    isEventPdfOverlayActive,
    isEventSourceMediaOverlayActive,
    isEventYouTubeOverlayActive,
    runShowPdfOverlay,
    runShowYouTubeOverlay,
} from '../../system-interface/interface-event-slide/standalone-slide/image-overlay/eventSourceMediaOverlay.js?v=10';
import { pdfSourceKey } from '../../system-interface/interface-event-slide/standalone-slide/sources/pdfSourceUtils.js?v=11';
import { parseYouTubeVideoId } from '../../system-interface/interface-event-slide/standalone-slide/sources/youtubeSourceUtils.js';
import { getEventListSpinnerGifSrc } from '../../universal-features/atlas-ui/loadingGifAssets.js';
import { setupEventManagerImageLazyLoading } from '../../system-interface/interface-left-panel/event-system/render/eventManagerImageLazyLoad.js';
import { showSaveSuccessFeedback } from '../../system-interface/interface-left-panel/coordinator/flashSaveSuccess.js';
import { floatArchiveFileActions, unfloatArchiveFileActions } from '../../data-workshop/archive-support/archiveFileActionsFloat.js';
import { loadGalleryMediaCatalog } from './galleryMediaCatalog.js?v=9';

const HOST_ID = 'atlasGalleryMediaHub';
const LIST_ID = 'atlasGalleryMediaList';
const ORDER_IDS = ['novels', 'shortStories', 'comics', 'cinematics', 'webtoon'];
const LAZY_PLACEHOLDER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

const SECTIONS = [
    { id: 'novels', label: 'Novels', side: 'left', icon: 'src/assets/images/Icons/Gallery%20Icons/Novels%20Icon.png' },
    { id: 'shortStories', label: 'Short Stories', lines: ['Short', 'Stories'], side: 'left', icon: 'src/assets/images/Icons/Gallery%20Icons/Short%20Stories%20Icon.png' },
    { id: 'database', label: 'Database', side: 'left', icon: 'src/assets/images/Icons/Gallery%20Icons/Database%20Icon.png' },
    { id: 'comics', label: 'Comics', side: 'right', icon: 'src/assets/images/Icons/Gallery%20Icons/Comics%20Icon.png' },
    { id: 'cinematics', label: 'Cinematics', side: 'right', icon: 'src/assets/images/Icons/Gallery%20Icons/Cinematics%20Icon.png' },
    { id: 'webtoon', label: 'Webtoon', side: 'right', icon: 'src/assets/images/Icons/Utility%20Icons/WebToon%20Icon.png' },
];

const mediaSlide = {
    activePdfSourceUrl: '',
    activeYouTubeVideoId: '',
    currentImagePath: '',
};

const CLOSE_ICON = 'src/assets/images/Icons/Utility%20Icons/Close%20Icon.png';
const COMICS_ICON = 'src/assets/images/Icons/Gallery%20Icons/Comics%20Icon.png';
const SHORT_STORIES_ICON = 'src/assets/images/Icons/Gallery%20Icons/Short%20Stories%20Icon.png';
const VIDEO_ICON = 'src/assets/images/Icons/Gallery%20Icons/Cinematics%20Icon.png';
const FULLSCREEN_ENTER_SVG = `
    <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
`;
const FULLSCREEN_EXIT_SVG = `
    <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
`;

let activeMediaItem = null;
let activeMediaKind = '';
let activeMediaSection = '';
let overlayHomeParent = null;
let overlayHomeNext = null;

const lazyHost = { _eventManagerImgObserver: null };

function hideMenuAndGlobe() {
    const testContainer = document.querySelector('.test-container');
    if (testContainer) testContainer.style.display = 'none';
    const eventManagerBtn = document.getElementById('eventsManageToggle');
    if (eventManagerBtn) eventManagerBtn.style.setProperty('display', 'none', 'important');
    document.getElementById('eventsManagePanel')?.classList.remove('open');
    const globeContainer = document.getElementById('globe-container');
    if (globeContainer) globeContainer.style.display = 'none';
}

function isGalleryMediaFullscreen() {
    return document.body.classList.contains('gallery-media-fullscreen');
}

function syncGalleryFullscreenButton() {
    const btn = document.getElementById('galleryMediaFullscreenBtn');
    if (!(btn instanceof HTMLButtonElement)) return;
    const on = isGalleryMediaFullscreen();
    btn.innerHTML = on ? FULLSCREEN_EXIT_SVG : FULLSCREEN_ENTER_SVG;
    btn.title = on ? 'Exit full screen' : 'Full screen';
    btn.setAttribute('aria-label', btn.title);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
}

function restoreGalleryOverlayHome() {
    const overlay = document.getElementById('eventImageOverlay');
    if (!overlay || !overlayHomeParent) return;
    if (overlayHomeNext && overlayHomeNext.parentNode === overlayHomeParent) {
        overlayHomeParent.insertBefore(overlay, overlayHomeNext);
    } else {
        overlayHomeParent.appendChild(overlay);
    }
    overlayHomeParent = null;
    overlayHomeNext = null;
}

function setGalleryMediaFullscreen(on) {
    const overlay = document.getElementById('eventImageOverlay');
    const enable = Boolean(on);
    if (enable && overlay && overlay.parentElement !== document.body) {
        overlayHomeParent = overlay.parentElement;
        overlayHomeNext = overlay.nextSibling;
        document.body.appendChild(overlay);
    }
    document.body.classList.toggle('gallery-media-fullscreen', enable);
    if (!enable) restoreGalleryOverlayHome();
    syncGalleryFullscreenButton();
}

function hideGalleryMediaChrome() {
    document.getElementById('galleryMediaCloseBtn')?.remove();
    document.getElementById('galleryMediaFullscreenBtn')?.remove();
    document.getElementById('galleryMediaFormatToggle')?.remove();
    setGalleryMediaFullscreen(false);
    activeMediaItem = null;
    activeMediaKind = '';
}

function dismissMediaOverlay() {
    clearEventSourceMediaEmbed();
    mediaSlide.activePdfSourceUrl = '';
    mediaSlide.activeYouTubeVideoId = '';
    hideGalleryMediaChrome();
    activeMediaSection = '';
    const overlay = document.getElementById('eventImageOverlay');
    if (!overlay) return;
    overlay.classList.remove('open', 'slide-open', 'fade-in', 'fade-out');
    overlay.style.display = 'none';
    overlay.style.opacity = '0';
    delete overlay.dataset.mediaMode;
}

function itemHasDualFormat(item) {
    return Boolean(item?.url && item?.videoUrl && item.coverKind === 'pdf');
}

function readIconForActiveMedia() {
    return activeMediaSection === 'shortStories' ? SHORT_STORIES_ICON : COMICS_ICON;
}

function syncGalleryMediaChrome() {
    const overlay = document.getElementById('eventImageOverlay');
    if (!overlay || !isEventSourceMediaOverlayActive()) {
        hideGalleryMediaChrome();
        return;
    }

    let closeBtn = document.getElementById('galleryMediaCloseBtn');
    if (!(closeBtn instanceof HTMLButtonElement)) {
        closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.id = 'galleryMediaCloseBtn';
        closeBtn.title = 'Close';
        closeBtn.setAttribute('aria-label', 'Close');
        const icon = document.createElement('img');
        icon.src = CLOSE_ICON;
        icon.alt = '';
        closeBtn.appendChild(icon);
        closeBtn.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            dismissMediaOverlay();
        });
        overlay.appendChild(closeBtn);
    }

    let fullscreenBtn = document.getElementById('galleryMediaFullscreenBtn');
    if (!(fullscreenBtn instanceof HTMLButtonElement)) {
        fullscreenBtn = document.createElement('button');
        fullscreenBtn.type = 'button';
        fullscreenBtn.id = 'galleryMediaFullscreenBtn';
        fullscreenBtn.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            setGalleryMediaFullscreen(!isGalleryMediaFullscreen());
        });
        overlay.appendChild(fullscreenBtn);
    }
    syncGalleryFullscreenButton();

    const dual = itemHasDualFormat(activeMediaItem);
    let formatBtn = document.getElementById('galleryMediaFormatToggle');
    if (!dual) {
        formatBtn?.remove();
        return;
    }
    if (!(formatBtn instanceof HTMLButtonElement)) {
        formatBtn = document.createElement('button');
        formatBtn.type = 'button';
        formatBtn.id = 'galleryMediaFormatToggle';
        formatBtn.innerHTML = `
            <span id="galleryMediaFormatToggleIcon" aria-hidden="true"><img alt="" /></span>
            <span id="galleryMediaFormatToggleLabel"></span>
        `;
        formatBtn.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (!itemHasDualFormat(activeMediaItem)) return;
            if (activeMediaKind === 'video') openPdf(activeMediaItem.url, activeMediaItem, false);
            else openVideo(activeMediaItem.videoUrl, activeMediaItem, false);
        });
        overlay.appendChild(formatBtn);
    }

    const viewingVideo = activeMediaKind === 'video';
    const label = formatBtn.querySelector('#galleryMediaFormatToggleLabel');
    const icon = formatBtn.querySelector('#galleryMediaFormatToggleIcon img');
    if (label) label.textContent = viewingVideo ? 'Video' : 'Read';
    if (icon) icon.src = viewingVideo ? VIDEO_ICON : readIconForActiveMedia();
    formatBtn.title = viewingVideo ? 'Read the pages' : 'Watch the video reading';
    formatBtn.setAttribute('aria-label', formatBtn.title);
    formatBtn.setAttribute('aria-pressed', viewingVideo ? 'true' : 'false');
}

function openPdf(url, item = activeMediaItem, allowToggle = true) {
    const key = pdfSourceKey(url);
    if (allowToggle && isEventPdfOverlayActive() && mediaSlide.activePdfSourceUrl === key) {
        dismissMediaOverlay();
        return;
    }
    const keepSection = activeMediaSection;
    if (allowToggle) dismissMediaOverlay();
    else {
        clearEventSourceMediaEmbed();
        mediaSlide.activePdfSourceUrl = '';
        mediaSlide.activeYouTubeVideoId = '';
    }
    activeMediaSection = keepSection;
    activeMediaItem = item || null;
    activeMediaKind = 'pdf';
    runShowPdfOverlay(mediaSlide, url);
    syncGalleryMediaChrome();
}

function openVideo(url, item = activeMediaItem, allowToggle = true) {
    const videoId = parseYouTubeVideoId(url);
    if (allowToggle && isEventYouTubeOverlayActive() && mediaSlide.activeYouTubeVideoId === videoId) {
        dismissMediaOverlay();
        return;
    }
    const keepSection = activeMediaSection;
    if (allowToggle) dismissMediaOverlay();
    else {
        clearEventSourceMediaEmbed();
        mediaSlide.activePdfSourceUrl = '';
        mediaSlide.activeYouTubeVideoId = '';
    }
    activeMediaSection = keepSection;
    activeMediaItem = item || null;
    activeMediaKind = 'video';
    runShowYouTubeOverlay(mediaSlide, url);
    syncGalleryMediaChrome();
}

function escapeHtml(value) {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function openItem(item, sectionId) {
    activeMediaSection = sectionId || '';
    if (sectionId === 'novels') {
        void openExternalUrlAfterConfirm(item.url, {
            title: 'Open this book?',
            body: 'This is a store page. Atlas will open it in a new tab.',
        });
        return;
    }
    if (sectionId === 'webtoon') {
        if (item.coverKind === 'pdf' && item.url) {
            openPdf(item.url, item);
            return;
        }
        void openExternalUrlAfterConfirm(item.url, {
            title: item.released ? 'Open this episode?' : 'This episode is not out yet',
            body: item.released
                ? 'WEBTOON cannot play inside Atlas. This opens the official episode.'
                : 'This episode is not published yet. This opens the series list.',
        });
        return;
    }
    if (item.external) {
        void openExternalUrlAfterConfirm(item.url, {
            title: item.openTitle || `Open ${item.title}?`,
            body: item.openBody || 'Atlas will open this page in a new tab.',
        });
        return;
    }
    if (sectionId === 'cinematics') {
        openVideo(item.url, item);
        return;
    }
    if (item.coverKind === 'pdf' && item.url) {
        openPdf(item.url, item);
        return;
    }
    if (item.videoUrl) openVideo(item.videoUrl, item);
}

function renderThumbMedia(item) {
    if (!item.coverUrl) {
        return '<div class="event-item-preview-image gallery-media-hub__no-image">No Image</div>';
    }
    const src = escapeHtml(item.coverUrl);
    const spinner = escapeHtml(getEventListSpinnerGifSrc());
    return `<div class="event-item-preview-image event-item-preview-image--loading">
        <img class="event-item-preview-image__spinner" src="${spinner}" alt="" width="56" height="56" decoding="async" draggable="false" />
        <img class="event-item-preview-image__photo" src="${LAZY_PLACEHOLDER}" data-src="${src}" alt="" decoding="async" draggable="false" />
    </div>`;
}

function renderCard(item, sectionId, index, canDrag, onReorder) {
    const article = document.createElement('article');
    article.className = 'event-item';
    article.setAttribute('role', 'listitem');
    article.dataset.index = String(index);
    article.dataset.key = item.key || item.url;
    article.draggable = canDrag;
    article.tabIndex = 0;
    article.title = canDrag ? `${item.title}. Drag to reorder.` : item.title;

    const thumb = document.createElement('div');
    thumb.className = 'event-item__thumb-block';
    thumb.innerHTML = `
        <div class="event-item__thumb-shell">
            <div class="event-item__thumb-visual">
                <div class="event-item__thumb-media">${renderThumbMedia(item)}</div>
            </div>
            <div class="event-item__thumb-chrome"></div>
        </div>
    `;

    const body = document.createElement('div');
    body.className = 'event-item__body';
    body.innerHTML = `
        <div class="event-item-info">
            <div class="event-item-heading">
                <h3 class="event-item-title">${escapeHtml(item.title)}</h3>
            </div>
        </div>
    `;

    let suppressClick = false;
    const open = () => openItem(item, sectionId);
    article.addEventListener('click', (event) => {
        if (suppressClick) {
            event.preventDefault();
            suppressClick = false;
            return;
        }
        open();
    });
    article.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        open();
    });
    article.addEventListener('dragstart', (event) => {
        if (!article.draggable) {
            event.preventDefault();
            return;
        }
        suppressClick = true;
        article.classList.add('dragging');
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', article.dataset.key || '');
    });
    article.addEventListener('dragend', () => {
        article.classList.remove('dragging');
        article.parentElement?.querySelectorAll('.event-item.drag-over').forEach((node) => {
            node.classList.remove('drag-over');
        });
        setTimeout(() => {
            suppressClick = false;
        }, 0);
    });
    article.addEventListener('dragover', (event) => {
        if (!article.draggable) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
        article.classList.add('drag-over');
    });
    article.addEventListener('dragleave', () => article.classList.remove('drag-over'));
    article.addEventListener('drop', (event) => {
        event.preventDefault();
        article.classList.remove('drag-over');
        const fromEl = article.parentElement?.querySelector('.event-item.dragging');
        if (!fromEl || fromEl === article) return;
        const from = Number(fromEl.dataset.index);
        const to = Number(article.dataset.index);
        if (!Number.isInteger(from) || !Number.isInteger(to) || from === to) return;
        onReorder(from, to);
    });

    const photo = thumb.querySelector('.event-item-preview-image__photo');
    photo?.addEventListener('error', () => {
        const wrap = photo.closest('.event-item-preview-image');
        if (!wrap) return;
        wrap.classList.remove('event-item-preview-image--loading');
        wrap.textContent = 'No Image';
        wrap.classList.add('gallery-media-hub__no-image');
    });
    article.append(thumb, body);
    return article;
}

function renderSection(list, catalog, sectionId, query, onReorder) {
    list.replaceChildren();
    const count = document.getElementById('galleryMediaSearchCount');
    if (sectionId === 'database') {
        if (count) count.textContent = '0';
        return;
    }
    const items = catalog[sectionId] || [];
    const needle = String(query || '').trim().toLowerCase();
    const visible = items
        .map((item, index) => ({ item, index }))
        .filter(({ item }) => !needle || item.title.toLowerCase().includes(needle));
    if (count) count.textContent = String(visible.length);
    if (!visible.length) {
        const empty = document.createElement('p');
        empty.className = 'gallery-media-hub__empty';
        empty.textContent = needle ? 'No matches.' : 'Nothing in this section yet.';
        list.appendChild(empty);
        return;
    }
    const canDrag = !needle;
    visible.forEach(({ item, index }) => {
        list.appendChild(renderCard(item, sectionId, index, canDrag, onReorder));
    });
    setupEventManagerImageLazyLoading(lazyHost, list);
}

async function saveGalleryOrder(catalog) {
    const order = {};
    ORDER_IDS.forEach((id) => {
        order[id] = (catalog[id] || []).map((item) => item.key);
    });
    const button = document.getElementById('galleryMediaSaveOrder');
    if (button) button.textContent = 'Saving';
    try {
        const res = await fetch('/api/gallery-order', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ order }),
        });
        if (!res.ok) throw new Error(String(res.status));
        if (button) {
            button.textContent = '💾 Save';
            button.classList.remove('save-btn--unsaved');
            button.title = 'Save gallery order';
        }
        showSaveSuccessFeedback('galleryMediaSaveOrder');
        return true;
    } catch (err) {
        console.warn('[gallery] Order save failed:', err);
        if (button) {
            button.textContent = '💾 Save';
            button.classList.add('save-btn--unsaved');
            button.title = 'Save failed. Restart the local server, then try again.';
        }
        return false;
    }
}

function syncGallerySaveButton(dirty) {
    const button = document.getElementById('galleryMediaSaveOrder');
    if (!(button instanceof HTMLButtonElement)) return;
    button.classList.toggle('save-btn--unsaved', dirty);
    button.title = dirty ? 'You have an unsaved order' : 'Save gallery order';
}

function buildSearchBar() {
    const controls = document.createElement('div');
    controls.className = 'events-manage-controls';
    controls.id = 'galleryMediaSearchControls';
    controls.innerHTML = `
        <h3 class="events-manage-controls-title">Search</h3>
        <div class="events-manage-search">
            <div class="events-manage-search-row events-manage-search-row--primary">
                <label for="galleryMediaSearch" class="events-search-label">Search:</label>
                <span id="galleryMediaSearchCount" class="events-search-result-count" aria-live="polite">0</span>
                <input type="text" id="galleryMediaSearch" class="events-search-input events-search-input--title" placeholder="By title..." autocomplete="off" />
                <button type="button" id="galleryMediaSearchClear" class="events-search-clear-btn">Clear</button>
            </div>
        </div>
    `;
    return controls;
}

function buildFlankButton(section) {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = `galleryHubSection-${section.id}`;
    button.className = 'globe-control-btn dock-trap-flank__btn gallery-media-hub-flank';
    button.dataset.section = section.id;
    button.title = section.label;
    button.setAttribute('aria-label', section.label);

    const iconWrap = document.createElement('span');
    iconWrap.id = `galleryHubSectionIcon-${section.id}`;
    iconWrap.setAttribute('aria-hidden', 'true');
    const img = document.createElement('img');
    img.src = section.icon;
    img.alt = '';
    img.decoding = 'async';
    iconWrap.appendChild(img);

    const label = document.createElement('span');
    label.className = 'globe-control-btn__label';
    if (section.lines) {
        section.lines.forEach((line, index) => {
            if (index) label.appendChild(document.createElement('br'));
            label.appendChild(document.createTextNode(line));
        });
    } else {
        label.textContent = section.label;
    }

    button.append(iconWrap, label);
    return button;
}

function mountSectionButtons(onSelect) {
    const left = document.getElementById('dockTrapFlankLeft');
    const right = document.getElementById('dockTrapFlankRight');
    if (!left || !right) return;
    SECTIONS.forEach((section) => {
        const button = buildFlankButton(section);
        button.addEventListener('click', () => {
            window.SoundEffectsManager?.play?.('eventClick');
            onSelect(section.id);
        });
        (section.side === 'left' ? left : right).appendChild(button);
    });
}

function unmountSectionButtons() {
    document.querySelectorAll('.gallery-media-hub-flank').forEach((button) => button.remove());
}

function markActiveSection(sectionId) {
    document.querySelectorAll('.gallery-media-hub-flank').forEach((button) => {
        const on = button.dataset.section === sectionId;
        button.classList.toggle('active', on);
        button.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
}

export async function mountGalleryMediaHub() {
    unmountGalleryMediaHub();
    hideMenuAndGlobe();

    const content = document.getElementById('content');
    if (!content) return;

    const host = document.createElement('div');
    host.id = HOST_ID;
    host.className = 'story-viewer-container gallery-media-hub';
    host.setAttribute('role', 'main');
    host.setAttribute('aria-label', 'Gallery');

    const panel = document.createElement('div');
    panel.className = 'story-viewer-panel-embedded gallery-media-hub-panel open';

    const manage = document.createElement('div');
    manage.className = 'events-manage-content';

    const search = buildSearchBar();
    const list = document.createElement('div');
    list.id = LIST_ID;
    list.className = 'events-list';
    list.setAttribute('role', 'list');

    const bottomBar = document.createElement('div');
    bottomBar.id = 'galleryMediaBottomBar';
    bottomBar.className = 'story-archive-bottom-bar';
    const actions = document.createElement('div');
    actions.className = 'events-manage-actions';
    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.id = 'galleryMediaSaveOrder';
    saveBtn.className = 'events-manage-action-btn save-btn story-viewer-action-btn';
    saveBtn.textContent = '💾 Save';
    saveBtn.title = 'Save gallery order';
    actions.appendChild(saveBtn);
    bottomBar.appendChild(actions);

    manage.append(search, list, bottomBar);
    floatArchiveFileActions(actions, 'gallery');
    panel.appendChild(manage);
    host.appendChild(panel);
    content.appendChild(host);

    let catalog = null;
    let activeId = 'novels';
    let query = '';

    const paint = () => {
        if (!catalog) return;
        renderSection(list, catalog, activeId, query, (from, to) => {
            const items = catalog[activeId];
            if (!items || from < 0 || to < 0 || from >= items.length || to >= items.length) return;
            const [moved] = items.splice(from, 1);
            items.splice(to, 0, moved);
            syncGallerySaveButton(true);
            paint();
        });
    };

    const select = (sectionId) => {
        activeId = sectionId;
        dismissMediaOverlay();
        markActiveSection(sectionId);
        paint();
    };

    const searchInput = search.querySelector('#galleryMediaSearch');
    const clearBtn = search.querySelector('#galleryMediaSearchClear');
    searchInput?.addEventListener('input', () => {
        query = searchInput.value;
        paint();
    });
    clearBtn?.addEventListener('click', () => {
        query = '';
        if (searchInput) searchInput.value = '';
        paint();
        searchInput?.focus();
    });
    saveBtn.addEventListener('click', () => {
        if (!catalog) return;
        void saveGalleryOrder(catalog);
    });

    mountSectionButtons(select);
    markActiveSection('novels');

    const onEscape = (event) => {
        if (event.key !== 'Escape') return;
        if (isEventSourceMediaOverlayActive()) {
            event.preventDefault();
            event.stopPropagation();
            if (isGalleryMediaFullscreen()) {
                setGalleryMediaFullscreen(false);
                return;
            }
            dismissMediaOverlay();
            return;
        }
        event.preventDefault();
        triggerHomeExit();
    };
    document.addEventListener('keydown', onEscape, true);
    host._galleryMediaEscape = onEscape;

    requestAnimationFrame(() => host.classList.add('active'));

    try {
        catalog = await loadGalleryMediaCatalog();
        paint();
    } catch (err) {
        console.warn('[gallery] Media catalog failed:', err);
        list.replaceChildren();
        const note = document.createElement('p');
        note.className = 'gallery-media-hub__empty';
        note.textContent = 'Could not load the timeline sources.';
        list.appendChild(note);
    }
}

export function unmountGalleryMediaHub() {
    unfloatArchiveFileActions('gallery');
    lazyHost._eventManagerImgObserver?.disconnect();
    lazyHost._eventManagerImgObserver = null;
    unmountSectionButtons();
    const host = document.getElementById(HOST_ID);
    if (host?._galleryMediaEscape) {
        document.removeEventListener('keydown', host._galleryMediaEscape, true);
    }
    dismissMediaOverlay();
    host?.remove();

    const eventManagerBtn = document.getElementById('eventsManageToggle');
    if (eventManagerBtn) eventManagerBtn.style.removeProperty('display');
}
