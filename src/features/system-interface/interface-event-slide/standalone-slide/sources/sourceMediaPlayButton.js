/** Story mode header icon — used for in-panel PDF sources. */
export const STORY_MODE_ICON_PATH = 'src/assets/images/Icons/Mode%20Icons/Story.png';
const WEBTOON_ICON_PATH = 'src/assets/images/Icons/Utility%20Icons/WebToon%20Icon.png';
const CLOSE_ICON_PATH = 'src/assets/images/Icons/Utility%20Icons/Close%20Icon.png';

/**
 * @param {HTMLButtonElement} btn
 * @param {'youtube'|'pdf'|'webtoon'} mediaKind
 * @param {boolean} isActive
 */
export function renderSourceMediaPlayButtonFace(btn, mediaKind, isActive) {
    btn.replaceChildren();
    btn.classList.toggle('event-source-media-play--pdf', mediaKind === 'pdf' && !isActive);
    btn.classList.toggle('event-source-media-play--webtoon', mediaKind === 'webtoon' && !isActive);

    if (isActive) {
        const closeImg = document.createElement('img');
        closeImg.className = 'ui-close-icon event-source-media-play__close';
        closeImg.src = CLOSE_ICON_PATH;
        closeImg.alt = '';
        closeImg.width = 20;
        closeImg.height = 20;
        closeImg.decoding = 'async';
        closeImg.draggable = false;
        closeImg.setAttribute('aria-hidden', 'true');
        btn.appendChild(closeImg);
        return;
    }

    if (mediaKind === 'pdf' || mediaKind === 'webtoon') {
        const img = document.createElement('img');
        img.src = mediaKind === 'webtoon' ? WEBTOON_ICON_PATH : STORY_MODE_ICON_PATH;
        img.alt = '';
        img.className = 'event-source-media-play__icon';
        img.width = 20;
        img.height = 20;
        img.decoding = 'async';
        img.draggable = false;
        btn.appendChild(img);
        return;
    }

    btn.textContent = '▶';
}
