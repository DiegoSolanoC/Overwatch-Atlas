/**
 * Seed src/data/gallery/media-order.json from public release dates.
 * Re-running replaces the saved drag order with that release order.
 * Dates stay in `released` so newly added works can be appended later.
 *
 * Novels: Amazon publication date.
 * Webtoon: the series list dates (episodes 41–43 are not out, so they stay last).
 * Cinematics: YouTube publish date.
 * Stories and comics: the earlier of the PDF creation date and a bundled video's publish date.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildGalleryMediaCatalog } from '../src/features/gallery/gallery-hub/galleryMediaCatalog.js';
import { parseYouTubeVideoId } from '../src/features/system-interface/interface-event-slide/standalone-slide/sources/youtubeSourceUtils.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MONTHS = {
    january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
    july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
    jan: 1, feb: 2, mar: 3, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

function parseLongDate(text) {
    const match = String(text || '').match(/([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/);
    if (!match) return '';
    const month = MONTHS[match[1].toLowerCase()];
    if (!month) return '';
    return `${match[3]}-${String(month).padStart(2, '0')}-${String(match[2]).padStart(2, '0')}`;
}

function pdfDate(raw) {
    const match = String(raw || '').match(/D:(\d{4})(\d{2})(\d{2})/);
    return match ? `${match[1]}-${match[2]}-${match[3]}` : '';
}

async function pool(items, limit, worker) {
    const out = new Array(items.length);
    let next = 0;
    async function run() {
        while (next < items.length) {
            const index = next;
            next += 1;
            try {
                out[index] = await worker(items[index]);
            } catch (err) {
                out[index] = '';
                console.warn('miss', items[index], err?.message || err);
            }
        }
    }
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
    return out;
}

async function youtubeDate(url) {
    const id = parseYouTubeVideoId(url);
    if (!id) return '';
    const res = await fetch(`https://www.youtube.com/watch?v=${id}&hl=en`, {
        headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' },
    });
    if (!res.ok) return '';
    const html = await res.text();
    const match = html.match(/"publishDate":"(\d{4}-\d{2}-\d{2})/);
    return match ? match[1] : '';
}

async function amazonDate(url) {
    const res = await fetch(url, {
        headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' },
    });
    if (!res.ok) return '';
    const html = await res.text();
    const match = html.match(/book_details-publication_date[\s\S]{0,900}?rpi-attribute-value">\s*<span>([^<]+)</);
    return parseLongDate(match?.[1] || '');
}

async function pdfCreationDate(url) {
    const local = !/^https?:/i.test(url);
    const doc = await getDocument({
        ...(local
            ? { data: new Uint8Array(readFileSync(path.resolve(url))) }
            : { url }),
        disableWorker: true,
        isEvalSupported: false,
    }).promise;
    try {
        const meta = await doc.getMetadata();
        return pdfDate(meta?.info?.CreationDate) || pdfDate(meta?.info?.ModDate);
    } finally {
        await doc.destroy();
    }
}

async function webtoonDates() {
    const dates = {};
    for (let page = 1; page <= 6; page += 1) {
        const url = page === 1
            ? 'https://www.webtoons.com/en/action/overwatch/list?title_no=9843'
            : `https://www.webtoons.com/en/action/overwatch/list?title_no=9843&page=${page}`;
        const res = await fetch(url, {
            headers: {
                'User-Agent': UA,
                Referer: 'https://www.webtoons.com/',
                'Accept-Language': 'en-US,en;q=0.9',
            },
        });
        if (!res.ok) break;
        const html = await res.text();
        const found = [...html.matchAll(/episode_no=(\d+)[\s\S]{0,800}?<span class="date">([^<]+)<\/span>/g)];
        if (!found.length) break;
        let added = 0;
        for (const match of found) {
            const key = `webtoon:${Number(match[1])}`;
            const date = parseLongDate(match[2]);
            if (!date || dates[key]) continue;
            dates[key] = date;
            added += 1;
        }
        if (!added) break;
    }
    return dates;
}

async function kanezakaDate(url) {
    const id = String(url).split('/').filter(Boolean).pop();
    if (!id) return '';
    const res = await fetch(`https://api.mangadex.org/chapter/${id}`);
    if (!res.ok) return '';
    const json = await res.json();
    const published = json?.data?.attributes?.publishAt || json?.data?.attributes?.readableAt || '';
    return String(published).slice(0, 10);
}

function earlier(...values) {
    return values.filter(Boolean).sort()[0] || '';
}

const timeline = JSON.parse(readFileSync('src/data/event-system/timeline-events.json', 'utf8'));
const covers = JSON.parse(readFileSync('src/data/gallery/media-covers.json', 'utf8'));
const catalog = buildGalleryMediaCatalog(timeline, covers);

const pdfUrls = [...catalog.shortStories, ...catalog.comics]
    .filter((item) => item.coverKind === 'pdf')
    .map((item) => item.url);
const videoUrls = new Set(catalog.cinematics.map((item) => item.url));
for (const item of [...catalog.shortStories, ...catalog.comics]) {
    if (item.videoUrl) videoUrls.add(item.videoUrl);
}

console.log(`dates: ${pdfUrls.length} pdfs, ${videoUrls.size} videos, ${catalog.novels.length} novels`);

const [pdfList, videoList, novelList, webtoon, kanezaka] = await Promise.all([
    pool(pdfUrls, 4, async (url) => [url, await pdfCreationDate(url)]),
    pool([...videoUrls], 6, async (url) => [url, await youtubeDate(url)]),
    pool(catalog.novels.map((item) => item.url), 2, async (url) => [url, await amazonDate(url)]),
    webtoonDates(),
    kanezakaDate(catalog.comics.find((item) => item.external)?.url || ''),
]);

const pdfDates = Object.fromEntries(pdfList.filter(Boolean));
const videoDates = Object.fromEntries(videoList.filter(Boolean));
const novelDates = Object.fromEntries(novelList.filter(Boolean));

const released = { ...webtoon };
for (const [url, date] of Object.entries(novelDates)) if (date) released[url] = date;
for (const [url, date] of Object.entries(videoDates)) if (date) released[url] = date;
for (const item of [...catalog.shortStories, ...catalog.comics]) {
    if (item.external) {
        if (kanezaka) released[item.key] = kanezaka;
        continue;
    }
    const date = earlier(pdfDates[item.url], item.videoUrl ? videoDates[item.videoUrl] : '');
    if (date) released[item.key] = date;
}

function byRelease(a, b) {
    const da = released[a.key] || '9999-99-99';
    const db = released[b.key] || '9999-99-99';
    if (da !== db) return da < db ? -1 : 1;
    return a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' });
}

const sections = ['novels', 'shortStories', 'comics', 'cinematics', 'webtoon'];
const order = {};
for (const id of sections) {
    const items = [...catalog[id]].sort(byRelease);
    order[id] = items.map((item) => item.key);
    const missing = items.filter((item) => !released[item.key]).map((item) => item.title);
    console.log(id, items.length, 'missing', missing.length, missing.slice(0, 8).join(', '));
    console.log('  first', items.slice(0, 3).map((item) => `${item.title} ${released[item.key] || '?'}`).join(' | '));
    console.log('  last', items.slice(-2).map((item) => `${item.title} ${released[item.key] || '?'}`).join(' | '));
}

const payload = { order, released };
writeFileSync('src/data/gallery/media-order.json', `${JSON.stringify(payload, null, 2)}\n`);
console.log('wrote media-order.json', Object.keys(released).length, 'dates');
