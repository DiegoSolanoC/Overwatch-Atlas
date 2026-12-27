import { LOCAL_PDF_MAP } from '../../../../../data/gallery/localPdfMap.js';

/**
 * Prefer the saved local PDF when a source still cites the old remote file.
 * @param {string} url
 * @returns {string}
 */
export function localizePdfUrl(url) {
    const raw = String(url || '').trim();
    if (!raw) return '';
    if (LOCAL_PDF_MAP[raw]) return LOCAL_PDF_MAP[raw];
    try {
        const abs = new URL(raw, 'http://local.invalid').href;
        if (LOCAL_PDF_MAP[abs]) return LOCAL_PDF_MAP[abs];
    } catch {
        /* Keep the original path when it is not a URL. */
    }
    return raw;
}

/**
 * PDF source URLs for in-viewer embed (external CDN links in event sources).
 * @param {string} url
 * @returns {boolean}
 */
export function isPdfSourceUrl(url) {
    const raw = String(url || '').trim();
    if (!raw) return false;
    if (/\.pdf(\?|#|$)/i.test(raw)) return true;
    try {
        const path = new URL(raw).pathname;
        return /\.pdf$/i.test(path);
    } catch {
        return false;
    }
}

/** Local comic used when a story source still cites the old MangaDex chapter. */
export const PROTECTOR_OF_KANEZAKA_PDF = 'src/assets/comics/Protector of Kanezaka.pdf';

/** Saved Undivided episode PDFs. Episode 43 is not in this folder yet. */
export const UNDIVIDED_PDF_EPISODES = 42;

const KANEZAKA_CHAPTER = 'bdd4f526-5f60-4677-9453-0dd5a8145055';

/**
 * Local PDF for a saved Undivided episode.
 * @param {number} episode
 * @returns {string}
 */
export function undividedEpisodePdfPath(episode) {
    const n = Number(episode);
    if (!Number.isInteger(n) || n < 1 || n > UNDIVIDED_PDF_EPISODES) return '';
    return `src/assets/comics/Undivided/Episode ${n}.pdf`;
}

/**
 * True for a saved Undivided episode PDF, including absolute localhost URLs.
 * @param {string} url
 * @returns {boolean}
 */
export function isUndividedPdfUrl(url) {
    const raw = String(url || '').trim();
    if (!raw) return false;
    let path = raw;
    try {
        path = decodeURIComponent(new URL(raw, 'http://local.invalid').pathname);
    } catch {
        try {
            path = decodeURIComponent(raw);
        } catch {
            path = raw;
        }
    }
    return /(?:^|\/)comics\/Undivided\/Episode \d+\.pdf$/i.test(path.replace(/\\/g, '/'));
}

/**
 * @param {string} url
 * @returns {number}
 */
function undividedEpisodeFromUrl(url) {
    try {
        const parsed = new URL(String(url || '').trim());
        if (parsed.hostname !== 'www.webtoons.com') return 0;
        if (parsed.searchParams.get('title_no') !== '9843') return 0;
        const n = Number(parsed.searchParams.get('episode_no'));
        return Number.isInteger(n) && n > 0 ? n : 0;
    } catch {
        return 0;
    }
}

/**
 * @param {string} title
 * @returns {number}
 */
function undividedEpisodeFromTitle(title) {
    const match = String(title || '').trim().match(/undivided\s*#\s*(\d+)/i);
    if (!match) return 0;
    const n = Number(match[1]);
    return Number.isInteger(n) && n > 0 ? n : 0;
}

function sourceUrlList(source) {
    const urls = [];
    const add = (raw) => {
        const trimmed = String(raw || '').trim();
        if (trimmed && !urls.includes(trimmed)) urls.push(trimmed);
    };
    add(source?.url);
    if (Array.isArray(source?.urls)) source.urls.forEach(add);
    return urls;
}

/**
 * PDF opened by the source "View in panel" button.
 * A normal PDF URL is used as-is. Protector of Kanezaka still points at
 * MangaDex in some saved timelines; that source opens the local comic.
 * Undivided episode sources still cite WEBTOON; those open the saved PDFs.
 * @param {{ text?: string, url?: string, urls?: string[] } | null | undefined} source
 * @returns {string}
 */
export function panelPdfUrlForSource(source) {
    const urls = sourceUrlList(source);
    const pdf = urls.find((url) => isPdfSourceUrl(url));
    if (pdf) return localizePdfUrl(pdf);
    const title = String(source?.text || '').trim().toLowerCase();
    const isKanezaka = title === 'protector of kanezaka'
        || urls.some((url) => url.includes(KANEZAKA_CHAPTER));
    if (isKanezaka) return PROTECTOR_OF_KANEZAKA_PDF;
    const episode = undividedEpisodeFromTitle(source?.text)
        || urls.map(undividedEpisodeFromUrl).find(Boolean)
        || 0;
    return undividedEpisodePdfPath(episode);
}

/**
 * Stable key for matching active PDF source buttons.
 * @param {string} url
 * @returns {string}
 */
export function pdfSourceKey(url) {
    return localizePdfUrl(url);
}

/**
 * PDF.js embed viewer URL (two-page spread on load).
 * @param {string} pdfUrl
 * @returns {string}
 */
export function buildPdfViewerEmbedUrl(pdfUrl) {
    const clean = pdfSourceKey(pdfUrl);
    if (!clean) return '';
    let file = clean;
    try {
        file = new URL(clean, window.location.href).href;
    } catch {
        file = clean;
    }
    file = proxyRemotePdfForLocalViewer(file);
    try {
        const viewer = new URL('src/assets/pdf-viewer/embed.html', window.location.href);
        viewer.searchParams.set('file', file);
        viewer.searchParams.set('v', 'pdf-scroll-slider-7');
        if (isUndividedPdfUrl(clean) || isUndividedPdfUrl(file)) {
            viewer.searchParams.set('undivided', '1');
        }
        return viewer.href;
    } catch {
        return file;
    }
}

const REMOTE_PDF_HOST_OK = /(^|\.)((playoverwatch|blizzard)\.com|akamaized\.net)$/i;

/**
 * On localhost, load Blizzard comics through the Atlas server so PDF.js can
 * read byte ranges. GitHub Pages has no server, so those stay direct links.
 * @param {string} absoluteUrl
 * @returns {string}
 */
function proxyRemotePdfForLocalViewer(absoluteUrl) {
    try {
        const host = window.location.hostname;
        if (host !== 'localhost' && host !== '127.0.0.1') return absoluteUrl;
        const file = new URL(absoluteUrl);
        if (file.protocol !== 'https:' || !REMOTE_PDF_HOST_OK.test(file.hostname)) return absoluteUrl;
        const proxy = new URL('/api/remote-pdf', window.location.href);
        proxy.searchParams.set('src', file.href);
        return proxy.href;
    } catch {
        return absoluteUrl;
    }
}
