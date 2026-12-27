/**
 * Content-hash map for site images.
 *
 * Each image URL gets `?v=<hash>`. When the file bytes change, the hash
 * changes, so a cached copy is skipped and the latest file is fetched.
 * Unchanged files keep the same URL and stay cached.
 *
 * Local server rebuilds this map from disk. GitHub Pages rebuilds it on
 * every push via `npm run build:pages`.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']);

/** @type {{ fingerprint: string, payload: object } | null} */
let memory = null;

function shortHash(buf) {
    return crypto.createHash('sha1').update(buf).digest('hex').slice(0, 10);
}

function walkImages(dir, out) {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
            walkImages(full, out);
            continue;
        }
        if (!IMAGE_EXT.has(path.extname(ent.name).toLowerCase())) continue;
        out.push(full);
    }
}

function toKey(imagesRoot, abs) {
    const rel = path.relative(imagesRoot, abs).split(path.sep).join('/');
    return `src/assets/images/${rel}`;
}

function fingerprintFiles(files) {
    const hash = crypto.createHash('sha1');
    for (const file of files) {
        const stat = fs.statSync(file);
        hash.update(file);
        hash.update(String(stat.size));
        hash.update(String(stat.mtimeMs));
    }
    return hash.digest('hex');
}

/**
 * @param {string} repoRoot
 * @returns {{ generatedAt: string, assetCount: number, assets: Record<string, { v: string }> }}
 */
function buildImageAssetMap(repoRoot) {
    const imagesRoot = path.join(repoRoot, 'src', 'assets', 'images');
    const files = [];
    walkImages(imagesRoot, files);
    files.sort((a, b) => a.localeCompare(b));

    const fingerprint = fingerprintFiles(files);
    if (memory && memory.fingerprint === fingerprint) return memory.payload;

    /** @type {Record<string, { v: string }>} */
    const assets = {};
    for (const file of files) {
        const buf = fs.readFileSync(file);
        assets[toKey(imagesRoot, file)] = { v: shortHash(buf) };
    }

    const payload = {
        generatedAt: new Date().toISOString(),
        assetCount: Object.keys(assets).length,
        assets,
    };
    memory = { fingerprint, payload };
    return payload;
}

module.exports = { buildImageAssetMap };
