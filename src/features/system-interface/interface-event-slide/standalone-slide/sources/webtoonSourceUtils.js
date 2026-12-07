/**
 * Official WEBTOON episode pages for Overwatch: Undivided.
 * The reader sends X-Frame-Options: SAMEORIGIN, so the page cannot sit in
 * the image panel the way a PDF can. The view control opens it on WEBTOON.
 */

export const WEBTOON_ICON_PATH = 'src/assets/images/Icons/Utility%20Icons/WebToon%20Icon.png';

/**
 * @param {string} url
 * @returns {boolean}
 */
/**
 * Series list or a specific episode on the Undivided WEBTOON title.
 * @param {string} url
 * @returns {boolean}
 */
export function isWebtoonSourceUrl(url) {
    try {
        const parsed = new URL(String(url || '').trim());
        return parsed.hostname === 'www.webtoons.com'
            && parsed.searchParams.get('title_no') === '9843';
    } catch {
        return false;
    }
}

/**
 * @param {string} url
 * @returns {boolean}
 */
export function isWebtoonEpisodeUrl(url) {
    try {
        const parsed = new URL(String(url || '').trim());
        return parsed.hostname === 'www.webtoons.com'
            && /\/viewer$/i.test(parsed.pathname)
            && parsed.searchParams.get('title_no') === '9843'
            && parsed.searchParams.has('episode_no');
    } catch {
        return false;
    }
}

/**
 * @param {string} url
 * @returns {boolean}
 */
export function openWebtoonEpisode(url) {
    const clean = String(url || '').trim();
    if (!isWebtoonEpisodeUrl(clean)) return false;
    window.open(clean, '_blank', 'noopener,noreferrer');
    return true;
}
