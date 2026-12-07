/**
 * Save Gallery list covers under src/assets/images/Gallery.
 * Novels and Webtoon URLs come from the current media-covers.json (remote).
 * PDF first pages and YouTube thumbnails are fetched from the timeline catalog.
 */
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildGalleryMediaCatalog } from '../src/features/gallery/gallery-hub/galleryMediaCatalog.js';
import { parseYouTubeVideoId } from '../src/features/system-interface/interface-event-slide/standalone-slide/sources/youtubeSourceUtils.js';

const ROOT = process.cwd();
const COVERS_JSON = path.join(ROOT, 'src/data/gallery/media-covers.json');
const TIMELINE = path.join(ROOT, 'src/data/event-system/timeline-events.json');
const OUT_ROOT = path.join(ROOT, 'src/assets/images/Gallery');
const FONT_URL = pathToFileURL(path.join(ROOT, 'node_modules/pdfjs-dist/standard_fonts/')).href;

const remote = JSON.parse(readFileSync(COVERS_JSON, 'utf8'));
const timeline = JSON.parse(readFileSync(TIMELINE, 'utf8'));
const catalog = buildGalleryMediaCatalog(timeline, {});

function safeName(title) {
    return String(title || 'Untitled')
        .replace(/[<>:"/\\|?*]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80) || 'Untitled';
}

function publicPath(folder, filename) {
    return `src/assets/images/Gallery/${folder}/${filename}.jpg`;
}

async function toJpegFile(buffer, dest) {
    mkdirSync(path.dirname(dest), { recursive: true });
    await sharp(buffer)
        .rotate()
        .resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 82 })
        .toFile(dest);
}

async function fetchBuffer(url, headers) {
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error(`${response.status} ${url}`);
    return Buffer.from(await response.arrayBuffer());
}

async function renderPdfPage(url) {
    const data = /^https?:/i.test(url)
        ? await fetchBuffer(url)
        : readFileSync(path.join(ROOT, url));
    const pdf = await getDocument({
        data: new Uint8Array(data),
        disableWorker: true,
        isEvalSupported: false,
        standardFontDataUrl: FONT_URL,
    }).promise;
    try {
        const page = await pdf.getPage(1);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: 640 / base.width });
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        const context = canvas.getContext('2d');
        await page.render({ canvasContext: context, viewport }).promise;
        return canvas.toBuffer('image/jpeg', 82);
    } finally {
        await pdf.destroy();
    }
}

async function pool(items, limit, worker) {
    const queue = [...items];
    const runners = Array.from({ length: limit }, async () => {
        while (queue.length) {
            const item = queue.shift();
            try {
                await worker(item);
            } catch (err) {
                console.warn('skip', item.label, err.message);
            }
        }
    });
    await Promise.all(runners);
}

const novels = {};
const webtoon = {};
const pdfs = {};
const videos = {};
const jobs = [];
const used = new Set();

function claimPath(folder, title) {
    let name = safeName(title);
    let rel = publicPath(folder, name);
    let n = 2;
    while (used.has(rel)) {
        rel = publicPath(folder, `${name} ${n}`);
        n += 1;
    }
    used.add(rel);
    return rel;
}

for (const novel of catalog.novels) {
    const id = novel.url.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i)?.[1]
        || Object.keys(remote.novels || {}).find((key) => novel.url.includes(key));
    const source = id && remote.novels?.[id];
    if (!source || !source.startsWith('http')) continue;
    const rel = claimPath('Novels', novel.title);
    novels[id] = rel;
    jobs.push({
        label: novel.title,
        run: async () => toJpegFile(await fetchBuffer(source), path.join(ROOT, rel)),
    });
}

for (const episode of catalog.webtoon) {
    const n = episode.title.replace(/\D/g, '');
    const source = remote.webtoon?.[n];
    if (!source || !source.startsWith('http')) continue;
    const rel = claimPath('Webtoon', `Episode ${String(n).padStart(2, '0')}`);
    webtoon[n] = rel;
    jobs.push({
        label: episode.title,
        run: async () => toJpegFile(await fetchBuffer(source, {
            Referer: 'https://www.webtoons.com/en/action/overwatch/list?title_no=9843',
            Accept: 'image/png,image/jpeg,image/*',
        }), path.join(ROOT, rel)),
    });
}

for (const row of [...catalog.shortStories, ...catalog.comics]) {
    if (row.coverKind !== 'pdf' || !row.url) continue;
    const folder = catalog.shortStories.includes(row) ? 'Short Stories' : 'Comics';
    const rel = claimPath(folder, row.title);
    pdfs[row.url] = rel;
    jobs.push({
        label: row.title,
        run: async () => {
            const jpeg = await renderPdfPage(row.url);
            await toJpegFile(jpeg, path.join(ROOT, rel));
        },
    });
}

const cinematicRows = catalog.cinematics || [];
for (const row of cinematicRows) {
    const id = parseYouTubeVideoId(row.url);
    if (!id) continue;
    const rel = claimPath('Cinematics', row.title);
    videos[row.url] = rel;
    jobs.push({
        label: row.title,
        run: async () => toJpegFile(
            await fetchBuffer(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`),
            path.join(ROOT, rel),
        ),
    });
}

console.log(`covers to write: ${jobs.length}`);
await pool(jobs, 3, (job) => job.run());

writeFileSync(COVERS_JSON, `${JSON.stringify({ novels, webtoon, pdfs, videos }, null, 2)}\n`);
console.log('wrote', COVERS_JSON);
