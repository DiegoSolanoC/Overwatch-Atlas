/**
 * Gallery media hub catalog, built from timeline source links.
 * Written PDFs are the micro stories, lore bites, transcripts, and single-page
 * pieces. The other PDFs are the illustrated comics. A YouTube URL that shares
 * a source row with a PDF is that work's video, not its own cinematic.
 * Protector of Kanezaka still cites MangaDex in the timeline; the gallery
 * lists the saved local PDF, the same file the story source opens.
 */

import { FILES } from '../../../data/registry.js';
import {
    localizePdfUrl,
    panelPdfUrlForSource,
    undividedEpisodePdfPath,
} from '../../system-interface/interface-event-slide/standalone-slide/sources/pdfSourceUtils.js?v=11';

const WEBTOON_LIST = 'https://www.webtoons.com/en/action/overwatch/list?title_no=9843';
const WEBTOON_RELEASED = 43;
const WEBTOON_TOTAL = 43;

/** Story novels. Overwatch Declassified is a reference book, not one of these. */
const NOVEL_IDS = [
    { id: '133857597X', title: 'Hero of Numbani' },
    { id: 'B0912HD7Q2', title: 'Deadlock Rebels' },
    { id: '195691630X', title: 'Luck of the Draw' },
    { id: 'B0BKBYZYWP', title: "Sojourn's Novel" },
];

function sourceUrls(source) {
    const urls = [];
    const add = (raw) => {
        const trimmed = String(raw || '').trim();
        if (trimmed && !urls.includes(trimmed)) urls.push(trimmed);
    };
    add(source?.url);
    if (Array.isArray(source?.urls)) source.urls.forEach(add);
    return urls;
}

function isPdf(url) {
    return /\.pdf(\?|#|$)/i.test(url);
}

/** Undivided lives in the Webtoon section, even when a local PDF is saved. */
function isUndividedComicPdf(url) {
    return /(?:^|\/)comics\/Undivided\//i.test(String(url || '').replace(/\\/g, '/'));
}

function isVideo(url) {
    return /youtu\.be|youtube\.com/i.test(url);
}

function isAmazon(url) {
    return /amazon\./i.test(url);
}

function isBlizzardShortStory(url) {
    return /overwatch\.blizzard\.com\/.+\/media\/short-story\//i.test(url);
}

/** Written piece rather than an illustrated comic. */
function isWrittenPdf(url) {
    const file = decodeURIComponent(url.split('/').pop() || '');
    return /micro|lorebite|lore-bite|singlepage|_single\.pdf|transcript/i.test(file);
}

/**
 * Written stories whose filenames do not carry the micro/transcript markers.
 * The Deadlock Rebels novel stays a novel; only the PDF uses this title.
 */
const SHORT_STORY_TITLES = new Set([
    'all that follows',
    'ambush',
    'as you are',
    'bastet',
    'deadlock rebels',
    'a friendly rivalry',
    'friendly rivalry',
    'futures past',
    'lost ghosts',
    'lucky man',
    'rebuilding ruins',
    'signs of life',
    'successors',
    'stone by stone',
    'terms of justice',
    'the fall of the sparrow',
    'fall of the sparrow',
    'unity',
    'what you left behind',
    'where honor lives',
    'yokai',
    'thoughtless gods',
    'thoughless gods',
    'valkyrie',
    'code of violence',
    'ultimatum',
    'crucible',
]);

function normTitle(title) {
    return String(title || '')
        .toLowerCase()
        .replace(/['’]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

function isShortStoryPdf(row) {
    return isWrittenPdf(row.url) || SHORT_STORY_TITLES.has(normTitle(row.title));
}

function novelId(url) {
    return NOVEL_IDS.find((novel) => url.includes(novel.id)) || null;
}

function episodeUrl(n) {
    return `https://www.webtoons.com/en/action/overwatch/episode-${n}/viewer?title_no=9843&episode_no=${n}`;
}

function byTitle(a, b) {
    return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
}

const ORDER_SECTIONS = ['novels', 'shortStories', 'comics', 'cinematics', 'webtoon'];

function applySectionOrder(items, keys, dates) {
    const byKey = new Map(items.map((item) => [item.key, item]));
    const seen = new Set();
    const ordered = [];
    for (const rawKey of keys || []) {
        const key = localizePdfUrl(rawKey) || rawKey;
        const item = byKey.get(key);
        if (!item || seen.has(key)) continue;
        ordered.push(item);
        seen.add(key);
    }
    const rest = items.filter((item) => !seen.has(item.key));
    rest.sort((a, b) => {
        const da = dates?.[a.key] || '9999-99-99';
        const db = dates?.[b.key] || '9999-99-99';
        if (da !== db) return da < db ? -1 : 1;
        return byTitle(a, b);
    });
    return ordered.concat(rest);
}

/**
 * @param {unknown} data
 * @param {{ novels?: Record<string, string>, webtoon?: Record<string, string>, pdfs?: Record<string, string>, videos?: Record<string, string> }} [covers]
 * @param {{ order?: Record<string, string[]>, released?: Record<string, string> }} [saved]
 */
export function buildGalleryMediaCatalog(data, covers = {}, saved = {}) {
    const events = Array.isArray(data) ? data : data?.events || [];
    /** @type {Map<string, { title: string, url: string, videoUrl: string }>} */
    const pdfs = new Map();
    /** @type {Map<string, { title: string, url: string }>} */
    const videos = new Map();
    /** @type {Set<string>} */
    const bundledVideos = new Set();
    /** @type {Map<string, { title: string, url: string }>} */
    const novels = new Map();
    /** @type {Map<string, { title: string, url: string }>} */
    const webStories = new Map();

    const visit = (entry) => {
        for (const source of entry?.sources || []) {
            const title = String(source?.text || '').trim();
            const urls = sourceUrls(source);
            const pdfUrls = urls.filter(isPdf).map(localizePdfUrl);
            const panelPdf = panelPdfUrlForSource(source);
            if (panelPdf && !pdfUrls.includes(panelPdf) && !isUndividedComicPdf(panelPdf)) {
                pdfUrls.push(panelPdf);
            }
            const videoUrls = urls.filter(isVideo);
            if (pdfUrls.length && videoUrls.length) {
                videoUrls.forEach((url) => bundledVideos.add(url));
            }
            for (const url of pdfUrls) {
                if (!pdfs.has(url)) {
                    pdfs.set(url, {
                        title: title || 'Untitled PDF',
                        url,
                        videoUrl: '',
                        coverKind: 'pdf',
                        coverUrl: covers.pdfs?.[url] || '',
                    });
                }
                const row = pdfs.get(url);
                if (videoUrls[0] && !row.videoUrl) row.videoUrl = videoUrls[0];
                if (title && row.title === 'Untitled PDF') row.title = title;
            }
            for (const url of videoUrls) {
                if (!videos.has(url)) videos.set(url, { title: title || 'Untitled video', url });
            }
            for (const url of urls) {
                if (isBlizzardShortStory(url) && !webStories.has(url)) {
                    webStories.set(url, { title: title || 'Untitled story', url });
                }
                if (!isAmazon(url)) continue;
                const novel = novelId(url);
                if (!novel || novels.has(novel.id)) continue;
                novels.set(novel.id, { title: novel.title, url });
            }
        }
        for (const variant of entry?.variants || []) visit(variant);
    };
    events.forEach(visit);

    const shortStories = [];
    const comics = [];
    for (const row of pdfs.values()) {
        (isShortStoryPdf(row) ? shortStories : comics).push({ ...row, key: row.url });
    }
    const writtenTitles = new Set(shortStories.map((row) => normTitle(row.title).replace(/^the /, '')));
    for (const row of webStories.values()) {
        if (writtenTitles.has(normTitle(row.title).replace(/^the /, ''))) continue;
        shortStories.push({
            ...row,
            key: row.url,
            videoUrl: '',
            coverKind: 'page',
            external: true,
            coverUrl: covers.links?.[row.url] || '',
            openTitle: `Open ${row.title}?`,
            openBody: 'This story stays on the Overwatch site. Atlas will open it in a new tab.',
        });
    }

    const cinematics = [...videos.values()]
        .filter((row) => !bundledVideos.has(row.url))
        .map((row) => ({ ...row, key: row.url, coverUrl: covers.videos?.[row.url] || '' }));

    const webtoon = [];
    for (let n = 1; n <= WEBTOON_TOTAL; n += 1) {
        const pdf = undividedEpisodePdfPath(n);
        const released = Boolean(pdf) || n <= WEBTOON_RELEASED;
        webtoon.push({
            key: `webtoon:${n}`,
            title: `Episode ${n}`,
            url: pdf || (released ? episodeUrl(n) : WEBTOON_LIST),
            released,
            coverKind: pdf ? 'pdf' : '',
            coverUrl: covers.webtoon?.[String(n)] || '',
        });
    }

    const novelList = NOVEL_IDS.map((novel) => {
        const row = novels.get(novel.id);
        if (!row) return null;
        return { ...row, key: row.url, coverUrl: covers.novels?.[novel.id] || '' };
    }).filter(Boolean);

    const built = {
        novels: novelList,
        webtoon,
        shortStories,
        comics,
        cinematics,
    };
    const dates = saved?.released || {};
    const order = saved?.order || {};
    for (const sectionId of ORDER_SECTIONS) {
        built[sectionId] = applySectionOrder(built[sectionId], order[sectionId], dates);
    }
    return built;
}

export async function loadGalleryMediaCatalog() {
    const [timelineRes, coversRes, orderRes] = await Promise.all([
        fetch(FILES.eventSystem.timelineEvents, { cache: 'no-store' }),
        fetch(FILES.gallery.mediaCovers, { cache: 'no-store' }),
        fetch(FILES.gallery.mediaOrder, { cache: 'no-store' }),
    ]);
    if (!timelineRes.ok) throw new Error(`Timeline fetch failed (${timelineRes.status})`);
    const covers = coversRes.ok ? await coversRes.json() : {};
    const saved = orderRes.ok ? await orderRes.json() : {};
    return buildGalleryMediaCatalog(await timelineRes.json(), covers, saved);
}
