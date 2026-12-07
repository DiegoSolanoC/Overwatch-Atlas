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

const KANEZAKA_CHAPTER = 'bdd4f526-5f60-4677-9453-0dd5a8145055';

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
 * @param {{ text?: string, url?: string, urls?: string[] } | null | undefined} source
 * @returns {string}
 */
export function panelPdfUrlForSource(source) {
    const urls = sourceUrlList(source);
    const pdf = urls.find((url) => isPdfSourceUrl(url));
    if (pdf) return pdf;
    const title = String(source?.text || '').trim().toLowerCase();
    const isKanezaka = title === 'protector of kanezaka'
        || urls.some((url) => url.includes(KANEZAKA_CHAPTER));
    return isKanezaka ? PROTECTOR_OF_KANEZAKA_PDF : '';
}

/**
 * Stable key for matching active PDF source buttons.
 * @param {string} url
 * @returns {string}
 */
export function pdfSourceKey(url) {
    return String(url || '').trim();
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
