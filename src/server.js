/**
 * Node.js HTTP Server for Overwatch Atlas
 * Handles custom routes and serves static files
 */
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const url = require('url');
const { diffStoryArchivesVsCodex } = require('../scripts/server-bio-codex-sync.js');
const { buildImageAssetMap } = require('../scripts/image-asset-map.cjs');
const { transferGalleryEntityKind } = require('../scripts/gallery-entity-kind-transfer.cjs');
const {
    absFromPublic,
    FILES,
    STORY_ARCHIVE_WRITE_FILES,
} = require('./data/registry.cjs');

const PORT = 8000;
const REPO_ROOT = path.resolve(__dirname, '..');

/**
 * True when candidate is repoRoot or a file/folder inside it (allows "..." in names).
 * @param {string} repoRoot
 * @param {string} candidate
 */
function isPathUnderRoot(repoRoot, candidate) {
    const rel = path.relative(repoRoot, candidate);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

// MIME types
const mimeTypes = {
    '.html': 'text/html',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.glb': 'model/gltf-binary',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.eot': 'application/vnd.ms-fontobject',
    '.pdf': 'application/pdf',
};

/**
 * Atomic JSON write with OneDrive/Windows rename fallback.
 * @param {string} outPath
 * @param {string} json
 */
function writeJsonFileAtomic(outPath, json) {
    const tmpPath = `${outPath}.tmp`;
    try {
        fs.writeFileSync(tmpPath, json, 'utf8');
        fs.renameSync(tmpPath, outPath);
    } catch (err) {
        try {
            if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch (_) { /* ignore */ }
        if (err && (err.code === 'EPERM' || err.code === 'EACCES' || err.code === 'EBUSY')) {
            fs.writeFileSync(outPath, json, 'utf8');
            return;
        }
        throw err;
    }
}

function sendJson(res, code, data) {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data, null, 2) + '\n');
}

function readJsonBody(req, res, cb) {
    let body = '';
    req.on('data', (chunk) => {
        body += chunk;
        // Basic size guard (10MB)
        if (body.length > 10 * 1024 * 1024) {
            sendJson(res, 413, { error: 'Payload too large' });
            req.destroy();
        }
    });
    req.on('end', () => {
        try {
            const parsed = body ? JSON.parse(body) : null;
            cb(parsed);
        } catch (e) {
            sendJson(res, 400, { error: 'Invalid JSON' });
        }
    });
}

function writeEventsJson(events, res) {
    if (!Array.isArray(events)) {
        sendJson(res, 400, { error: 'Expected { events: [...] } or an array' });
        return;
    }

    const outPath = absFromPublic(FILES.eventSystem.timelineEvents);
    const payload = { events };
    const json = JSON.stringify(payload, null, 2) + '\n';

    try {
        writeJsonFileAtomic(outPath, json);
        sendJson(res, 200, { ok: true, eventsCount: events.length });
    } catch (e) {
        sendJson(res, 500, { ok: false, error: 'Write failed', detail: e?.message || String(e) });
    }
}

function writeStoryArchiveJson(body, res) {
    const archive = body && typeof body.archive === 'string' ? body.archive.trim() : '';
    const events = Array.isArray(body?.events) ? body.events : null;
    const fileName = STORY_ARCHIVE_WRITE_FILES[archive];
    if (!fileName || !events) {
        sendJson(res, 400, {
            error: 'Expected { archive: "heroes"|"factions"|"npcs"|"locations", events: [...] }',
        });
        return;
    }

    const outPath = path.join(__dirname, 'data', 'story-archive', fileName);
    const payload = { events };
    const json = JSON.stringify(payload, null, 2) + '\n';
    try {
        writeJsonFileAtomic(outPath, json);
        sendJson(res, 200, { ok: true, archive, eventsCount: events.length });
    } catch (e) {
        sendJson(res, 500, {
            ok: false,
            error: 'Write failed',
            detail: e?.message || String(e),
        });
    }
}

function conversationRichness(row) {
    const pathCount = Array.isArray(row?.paths) ? row.paths.length : 0;
    const lineCount = Array.isArray(row?.lines) ? row.lines.length : 0;
    return pathCount * 1000 + lineCount;
}

function pickRicherConversation(a, b) {
    const scoreA = conversationRichness(a);
    const scoreB = conversationRichness(b);
    if (scoreB > scoreA) return b;
    if (scoreA > scoreB) return a;
    return b;
}

function mergeDialogueTheaterConversations(incoming, existing) {
    const existingById = new Map(existing.map((row) => [row.id, row]));
    const incomingIds = new Set();
    /** @type {typeof incoming} */
    const merged = incoming.map((row) => {
        incomingIds.add(row.id);
        const prev = existingById.get(row.id);
        return prev ? pickRicherConversation(prev, row) : row;
    });
    return merged;
}

/**
 * Raw conversations.json text kept in memory so a one-entry save splices that
 * row instead of parsing and pretty-printing the whole file. Dropped when mtime changes.
 * @type {{ mtimeMs: number, raw: string } | null}
 */
let dialogueTheaterFileCache = null;

function dialogueTheaterFilePath() {
    return absFromPublic(FILES.dialogueTheater.conversations);
}

function readDialogueTheaterFileCache() {
    const outPath = dialogueTheaterFilePath();
    let mtimeMs = 0;
    try {
        if (fs.existsSync(outPath)) mtimeMs = fs.statSync(outPath).mtimeMs;
    } catch (_) {
        mtimeMs = 0;
    }
    if (dialogueTheaterFileCache && dialogueTheaterFileCache.mtimeMs === mtimeMs && dialogueTheaterFileCache.raw) {
        return dialogueTheaterFileCache;
    }
    let raw = '{\n  "conversations": [\n  ]\n}\n';
    try {
        if (mtimeMs && fs.existsSync(outPath)) {
            raw = fs.readFileSync(outPath, 'utf8');
        }
    } catch (e) {
        console.warn('[server] dialogue-theater read failed:', e?.message || e);
    }
    dialogueTheaterFileCache = { mtimeMs, raw };
    return dialogueTheaterFileCache;
}

function matchJsonObjectEnd(raw, start) {
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let i = start; i < raw.length; i += 1) {
        const c = raw[i];
        if (inStr) {
            if (esc) {
                esc = false;
                continue;
            }
            if (c === '\\') {
                esc = true;
                continue;
            }
            if (c === '"') inStr = false;
            continue;
        }
        if (c === '"') {
            inStr = true;
            continue;
        }
        if (c === '{') depth += 1;
        else if (c === '}') {
            depth -= 1;
            if (depth === 0) return i + 1;
        }
    }
    return -1;
}

function conversationBounds(raw, id) {
    const needle = `"id": ${JSON.stringify(String(id || ''))}`;
    const idAt = raw.indexOf(needle);
    if (idAt < 0) return null;
    const start = raw.lastIndexOf('{', idAt);
    if (start < 0) return null;
    const end = matchJsonObjectEnd(raw, start);
    if (end < 0) return null;
    return { start, end };
}

function indentConversationJson(row) {
    return JSON.stringify(row, null, 2)
        .split('\n')
        .map((line, index) => (index === 0 ? line : `    ${line}`))
        .join('\n');
}

function conversationsArrayEnd(raw) {
    const withMeta = raw.indexOf('\n  ],\n  "_meta"');
    if (withMeta >= 0) return withMeta;
    return raw.lastIndexOf('\n  ]\n}');
}

/**
 * @param {string} raw
 * @param {object} row
 * @returns {string|null}
 */
function upsertConversationText(raw, row) {
    const id = String(row?.id || '').trim();
    if (!id) return null;
    const pretty = indentConversationJson(row);
    const bounds = conversationBounds(raw, id);
    if (bounds) {
        return raw.slice(0, bounds.start) + pretty + raw.slice(bounds.end);
    }
    const at = conversationsArrayEnd(raw);
    if (at < 0) return null;
    const prev = raw[at - 1];
    const insert = (prev === '[' ? '\n    ' : ',\n    ') + pretty;
    return raw.slice(0, at) + insert + raw.slice(at);
}

/**
 * @param {string} raw
 * @param {string} id
 * @returns {string|null}
 */
function removeConversationText(raw, id) {
    const bounds = conversationBounds(raw, id);
    if (!bounds) return raw;
    let from = bounds.start;
    while (from > 0 && raw[from - 1] === ' ') from -= 1;
    let to = bounds.end;
    if (raw[to] === ',') {
        to += 1;
        if (raw[to] === '\n') to += 1;
    } else {
        let cursor = from - 1;
        while (cursor >= 0 && (raw[cursor] === ' ' || raw[cursor] === '\n')) cursor -= 1;
        if (raw[cursor] === ',') from = cursor;
    }
    return raw.slice(0, from) + raw.slice(to);
}

function writeDialogueTheaterRaw(raw, res, count) {
    const outPath = dialogueTheaterFilePath();
    const tmpPath = `${outPath}.tmp`;
    fs.promises.mkdir(path.dirname(outPath), { recursive: true })
        .then(() => fs.promises.writeFile(tmpPath, raw, 'utf8'))
        .then(() => fs.promises.rename(tmpPath, outPath).catch((err) => {
            try {
                if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
            } catch (_) { /* ignore */ }
            if (err && (err.code === 'EPERM' || err.code === 'EACCES' || err.code === 'EBUSY')) {
                return fs.promises.writeFile(outPath, raw, 'utf8');
            }
            throw err;
        }))
        .then(() => fs.promises.stat(outPath))
        .then((stat) => {
            dialogueTheaterFileCache = { mtimeMs: stat.mtimeMs, raw };
            sendJson(res, 200, { ok: true, conversationsCount: count });
        })
        .catch((e) => {
            sendJson(res, 500, { ok: false, error: 'Write failed', detail: e?.message || String(e) });
        });
}

function writeDialogueTheaterPayload(conversations, meta, res) {
    const outPath = dialogueTheaterFilePath();
    const payload = { conversations };
    if (meta && typeof meta === 'object' && Object.keys(meta).length) {
        payload._meta = meta;
    }
    const json = JSON.stringify(payload, null, 2) + '\n';
    try {
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        writeJsonFileAtomic(outPath, json);
        let mtimeMs = 0;
        try {
            mtimeMs = fs.statSync(outPath).mtimeMs;
        } catch (_) {
            mtimeMs = Date.now();
        }
        dialogueTheaterFileCache = {
            mtimeMs,
            conversations,
            meta: meta && typeof meta === 'object' ? meta : {},
        };
        sendJson(res, 200, { ok: true, conversationsCount: conversations.length });
    } catch (e) {
        sendJson(res, 500, { ok: false, error: 'Write failed', detail: e?.message || String(e) });
    }
}

/**
 * One-entry (or a handful of dirty rows) update. Avoids shipping and
 * re-parsing the full theater corpus on every Save.
 * @param {object} body
 * @param {import('http').ServerResponse} res
 */
function patchDialogueTheaterJson(body, res) {
    const cache = readDialogueTheaterFileCache();
    const removeIds = (Array.isArray(body?.removeIds) ? body.removeIds : [])
        .map((id) => String(id || '').trim())
        .filter(Boolean);
    const upserts = (Array.isArray(body?.upserts) ? body.upserts : [])
        .filter((row) => row && row.id && !removeIds.includes(String(row.id)));
    let raw = cache.raw || '';
    for (const id of removeIds) {
        const next = removeConversationText(raw, id);
        if (typeof next !== 'string') {
            sendJson(res, 500, { ok: false, error: 'Could not update conversations.json' });
            return;
        }
        raw = next;
    }
    for (const row of upserts) {
        const next = upsertConversationText(raw, row);
        if (!next) {
            sendJson(res, 500, { ok: false, error: 'Could not update conversations.json' });
            return;
        }
        raw = next;
    }
    writeDialogueTheaterRaw(raw, res, upserts.length);
}

function writeDialogueTheaterJson(body, res) {
    if (body && body.patch === true) {
        patchDialogueTheaterJson(body, res);
        return;
    }

    const conversations = Array.isArray(body?.conversations)
        ? body.conversations
        : Array.isArray(body)
            ? body
            : null;
    if (!conversations) {
        sendJson(res, 400, { error: 'Expected { conversations: [...] }' });
        return;
    }

    const outPath = dialogueTheaterFilePath();
    // Client posts the full in-memory list. Default: trust it (skip 6MB re-read +
    // merge — that was the main per-save stall under OneDrive). Opt into legacy
    // merge with `{ replace: false }`.
    const replace = body?.replace !== false;
    /** @type {typeof conversations} */
    let mergedConversations = conversations;
    /** @type {Record<string, unknown>} */
    let existingMeta = {};
    const bodyMeta = body?._meta && typeof body._meta === 'object' ? body._meta : {};

    if (!replace) {
        try {
            if (fs.existsSync(outPath)) {
                const onDisk = JSON.parse(fs.readFileSync(outPath, 'utf8'));
                const existing = Array.isArray(onDisk?.conversations) ? onDisk.conversations : [];
                if (existing.length > 0) {
                    mergedConversations = mergeDialogueTheaterConversations(conversations, existing);
                }
                if (onDisk?._meta && typeof onDisk._meta === 'object') {
                    existingMeta = onDisk._meta;
                }
            }
        } catch (e) {
            console.warn('[server] dialogue-theater merge read failed:', e?.message || e);
        }
    }

    const mergedMeta = { ...existingMeta, ...bodyMeta };
    writeDialogueTheaterPayload(
        mergedConversations,
        Object.keys(mergedMeta).length ? mergedMeta : {},
        res,
    );
}

const THEATER_ASSET_ROOT = path.join(__dirname, 'assets');
const THEATER_SCENE_DIR = path.join(THEATER_ASSET_ROOT, 'images', 'Theater', 'Scene');
const THEATER_RENDERS_DIR = path.join(THEATER_ASSET_ROOT, 'images', 'Theater', 'Renders');
const THEATER_VOICELINES_DIR = path.join(THEATER_ASSET_ROOT, 'audio', 'Theater', 'Voicelines');

const THEATER_IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const THEATER_AUDIO_EXT = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.webm']);

function listFilesInDir(dirPath, allowedExt) {
    try {
        return fs.readdirSync(dirPath, { withFileTypes: true })
            .filter((d) => d.isFile())
            .map((d) => d.name)
            .filter((name) => allowedExt.has(path.extname(name).toLowerCase()))
            .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    } catch (_) {
        return [];
    }
}

function scanDialogueTheaterAssets() {
    const scenes = listFilesInDir(THEATER_SCENE_DIR, THEATER_IMAGE_EXT);
    /** @type {Record<string, string[]>} */
    const renders = {};
    try {
        const heroDirs = fs.readdirSync(THEATER_RENDERS_DIR, { withFileTypes: true })
            .filter((d) => d.isDirectory());
        for (let i = 0; i < heroDirs.length; i += 1) {
            const hero = heroDirs[i].name;
            const files = listFilesInDir(path.join(THEATER_RENDERS_DIR, hero), THEATER_IMAGE_EXT);
            if (files.length > 0) renders[hero] = files;
        }
    } catch (_) {
        /* no renders root */
    }

    /** @type {string[]} */
    const voicelines = [];
    function walkVoicelines(dir, prefix) {
        let entries = [];
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch (_) {
            return;
        }
        for (let i = 0; i < entries.length; i += 1) {
            const entry = entries[i];
            const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                walkVoicelines(full, rel);
            } else if (entry.isFile() && THEATER_AUDIO_EXT.has(path.extname(entry.name).toLowerCase())) {
                voicelines.push(rel.replace(/\\/g, '/'));
            }
        }
    }
    walkVoicelines(THEATER_VOICELINES_DIR, '');

    return { scenes, voicelines: voicelines.sort(), renders };
}

function writeCodexStateJson(body, res) {
    let nodes = null;
    let edges = [];
    if (Array.isArray(body)) {
        nodes = body;
    } else if (body && typeof body === 'object') {
        if (Array.isArray(body.nodes)) nodes = body.nodes;
        else if (Array.isArray(body.labels)) nodes = body.labels;
        if (Array.isArray(body.edges)) edges = body.edges;
    }
    if (!Array.isArray(nodes)) {
        sendJson(res, 400, { error: 'Expected { nodes: [...], edges?: [...] } or { labels: [...] }' });
        return;
    }

    const outPath = absFromPublic(FILES.connectionCodex.codexLabels);
    const connections = Array.isArray(body.connections) ? body.connections : [];
    const vOut = typeof body.v === 'number' && body.v >= 4 ? body.v : 5;
    const payload = { v: vOut, nodes, edges, connections };
    const json = JSON.stringify(payload, null, 2) + '\n';
    try {
        writeJsonFileAtomic(outPath, json);
        sendJson(res, 200, {
            ok: true,
            nodesCount: nodes.length,
            edgesCount: edges.length,
            connectionsCount: connections.length,
        });
    } catch (e) {
        sendJson(res, 500, { ok: false, error: 'Write failed', detail: e?.message || String(e) });
    }
}

/** Site chrome standard — same collab write path as Codex / Story archives. */
function writeUiTweaksJson(body, res) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        sendJson(res, 400, { error: 'Expected UI Tweaks object { kind, version, badge, sides, panels }' });
        return;
    }
    if (body.kind != null && body.kind !== 'atlas-ui-tweaks') {
        sendJson(res, 400, { error: 'Expected kind "atlas-ui-tweaks"' });
        return;
    }
    if (!body.badge || typeof body.badge !== 'object' || Array.isArray(body.badge)) {
        sendJson(res, 400, { error: 'Expected badge object' });
        return;
    }
    if (!body.sides || typeof body.sides !== 'object' || Array.isArray(body.sides)) {
        sendJson(res, 400, { error: 'Expected sides object' });
        return;
    }
    if (!body.panels || typeof body.panels !== 'object' || Array.isArray(body.panels)) {
        sendJson(res, 400, { error: 'Expected panels object' });
        return;
    }

    const outPath = path.join(REPO_ROOT, 'src', 'data', 'platform', 'atlas-ui-tweaks.json');
    const version = Number(body.version);
    const payload = {
        kind: 'atlas-ui-tweaks',
        version: Number.isFinite(version) && version > 0 ? Math.floor(version) : 1,
        note: 'Site chrome standard. Save in UI Tweaks (localhost) writes this file; push to ship for everyone.',
        exportedAt: typeof body.exportedAt === 'string' ? body.exportedAt : new Date().toISOString(),
        badge: body.badge,
        sides: body.sides,
        panels: body.panels,
    };
    const json = `${JSON.stringify(payload, null, 2)}\n`;
    try {
        writeJsonFileAtomic(outPath, json);
        sendJson(res, 200, { ok: true, version: payload.version, path: 'src/data/platform/atlas-ui-tweaks.json' });
    } catch (e) {
        sendJson(res, 500, { ok: false, error: 'Write failed', detail: e?.message || String(e) });
    }
}


function isAllowedRemotePdfHost(hostname) {
    const host = String(hostname || '').toLowerCase();
    return host === 'static.playoverwatch.com'
        || host === 'playoverwatch.com'
        || host.endsWith('.playoverwatch.com')
        || host.endsWith('.akamaized.net')
        || host.endsWith('.blizzard.com');
}

/**
 * Same-origin PDF proxy. Blizzard CDNs support range reads but do not expose
 * Accept-Ranges / Content-Range to browser scripts, so PDF.js downloads the
 * whole comic before page 1. This forwards Range and lets the viewer start early.
 * @param {import('http').IncomingMessage} req
 * @param {import('http').ServerResponse} res
 * @param {string} src
 * @param {number} [redirectsLeft]
 */
function proxyRemotePdf(req, res, src, redirectsLeft = 3) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendJson(res, 405, { error: 'Method not allowed' });
        return;
    }
    let target;
    try {
        target = new URL(src);
    } catch {
        sendJson(res, 400, { error: 'Invalid PDF url' });
        return;
    }
    if (target.protocol !== 'https:' || !isAllowedRemotePdfHost(target.hostname)) {
        sendJson(res, 403, { error: 'PDF host is not allowed' });
        return;
    }

    const headers = {
        'User-Agent': 'Overwatch-Atlas',
        Accept: 'application/pdf,*/*',
    };
    if (req.headers.range) headers.Range = req.headers.range;

    const upstreamReq = https.request(target, { method: req.method, headers }, (upstream) => {
        const status = upstream.statusCode || 502;
        const location = upstream.headers.location;
        if ((status === 301 || status === 302 || status === 307 || status === 308) && location && redirectsLeft > 0) {
            upstream.resume();
            proxyRemotePdf(req, res, new URL(location, target).href, redirectsLeft - 1);
            return;
        }
        const out = {
            'Content-Type': upstream.headers['content-type'] || 'application/pdf',
            'Accept-Ranges': upstream.headers['accept-ranges'] || 'bytes',
            'Cache-Control': 'public, max-age=86400',
        };
        if (upstream.headers['content-length']) out['Content-Length'] = upstream.headers['content-length'];
        if (upstream.headers['content-range']) out['Content-Range'] = upstream.headers['content-range'];
        res.writeHead(status, out);
        if (req.method === 'HEAD') {
            upstream.resume();
            res.end();
            return;
        }
        upstream.pipe(res);
    });
    upstreamReq.on('error', () => {
        if (!res.headersSent) sendJson(res, 502, { error: 'PDF fetch failed' });
        else res.end();
    });
    upstreamReq.end();
}

const server = http.createServer((req, res) => {
    // Parse URL and decode it to handle spaces and special characters
    const parsedUrl = url.parse(req.url, true);
    let decodedPath = decodeURIComponent(parsedUrl.pathname);
    
    console.log(`[${new Date().toLocaleTimeString()}] ${req.method} ${decodedPath}`);
    
    // Handle custom routes

    if (decodedPath === '/api/remote-pdf') {
        const src = typeof parsedUrl.query.src === 'string' ? parsedUrl.query.src : '';
        proxyRemotePdf(req, res, src);
        return;
    }

    // Local API: persist events to data/events.json (works only when running this server)
    if (decodedPath === '/api/events') {
        if (req.method === 'GET') {
            const p = absFromPublic(FILES.eventSystem.timelineEvents);
            try {
                const data = JSON.parse(fs.readFileSync(p, 'utf8'));
                const events = Array.isArray(data) ? data : (Array.isArray(data?.events) ? data.events : []);
                sendJson(res, 200, { events });
            } catch (e) {
                sendJson(res, 500, { error: 'Failed to read events.json' });
            }
            return;
        }

        if (req.method === 'POST' || req.method === 'PUT') {
            readJsonBody(req, res, (body) => {
                const events = Array.isArray(body) ? body : body?.events;
                writeEventsJson(events, res);
            });
            return;
        }

        sendJson(res, 405, { error: 'Method not allowed' });
        return;
    }

    if (decodedPath === '/api/story-archive') {
        if (req.method === 'POST' || req.method === 'PUT') {
            readJsonBody(req, res, (body) => {
                writeStoryArchiveJson(body, res);
            });
            return;
        }
        sendJson(res, 405, { error: 'Method not allowed' });
        return;
    }

    if (decodedPath === '/api/hero-signatures') {
        const signaturesPath = absFromPublic(FILES.gallery.heroSignatures);
        if (req.method === 'GET') {
            try {
                const data = JSON.parse(fs.readFileSync(signaturesPath, 'utf8'));
                sendJson(res, 200, data);
            } catch (e) {
                sendJson(res, 200, { heroes: {} });
            }
            return;
        }
        if (req.method === 'POST' || req.method === 'PUT') {
            readJsonBody(req, res, (body) => {
                const incoming = body?.heroes && typeof body.heroes === 'object' ? body.heroes : null;
                if (!incoming) {
                    sendJson(res, 400, { error: 'Expected { heroes }' });
                    return;
                }
                const heroes = {};
                for (const [key, value] of Object.entries(incoming)) {
                    const id = String(key || '').trim();
                    if (!id || id.length > 80 || !value || typeof value !== 'object') continue;
                    heroes[id] = value;
                }
                try {
                    writeJsonFileAtomic(signaturesPath, JSON.stringify({ heroes }, null, 2) + '\n');
                    sendJson(res, 200, { ok: true });
                } catch (err) {
                    sendJson(res, 500, { error: err?.message || 'Failed to write hero signatures' });
                }
            });
            return;
        }
        sendJson(res, 405, { error: 'Method not allowed' });
        return;
    }

    if (decodedPath === '/api/hero-stamp-library') {
        const libraryPath = absFromPublic(FILES.gallery.heroStampLibrary);
        if (req.method === 'GET') {
            try {
                const data = JSON.parse(fs.readFileSync(libraryPath, 'utf8'));
                sendJson(res, 200, data);
            } catch (e) {
                sendJson(res, 200, { stamps: [] });
            }
            return;
        }
        if (req.method === 'POST' || req.method === 'PUT') {
            readJsonBody(req, res, (body) => {
                const incoming = Array.isArray(body?.stamps) ? body.stamps : null;
                if (!incoming) {
                    sendJson(res, 400, { error: 'Expected { stamps }' });
                    return;
                }
                const stamps = [];
                for (const item of incoming) {
                    if (!item || typeof item !== 'object') continue;
                    const id = String(item.id || '').trim();
                    const image = String(item.image || '').trim();
                    if (!id || id.length > 80 || !/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(image)) continue;
                    stamps.push({
                        id,
                        name: String(item.name || 'Stamp').trim().slice(0, 80) || 'Stamp',
                        image,
                    });
                }
                try {
                    writeJsonFileAtomic(libraryPath, JSON.stringify({ stamps }, null, 2) + '\n');
                    sendJson(res, 200, { ok: true });
                } catch (err) {
                    sendJson(res, 500, { error: err?.message || 'Failed to write stamp library' });
                }
            });
            return;
        }
        sendJson(res, 405, { error: 'Method not allowed' });
        return;
    }

    if (decodedPath === '/api/gallery-order') {
        const orderPath = absFromPublic(FILES.gallery.mediaOrder);
        if (req.method === 'GET') {
            try {
                const data = JSON.parse(fs.readFileSync(orderPath, 'utf8'));
                sendJson(res, 200, data);
            } catch (e) {
                sendJson(res, 200, { order: {}, released: {} });
            }
            return;
        }
        if (req.method === 'POST' || req.method === 'PUT') {
            readJsonBody(req, res, (body) => {
                const sections = ['novels', 'shortStories', 'comics', 'cinematics', 'webtoon'];
                const incoming = body?.order && typeof body.order === 'object' ? body.order : null;
                if (!incoming) {
                    sendJson(res, 400, { error: 'Expected { order }' });
                    return;
                }
                let existing = { order: {}, released: {} };
                try {
                    existing = JSON.parse(fs.readFileSync(orderPath, 'utf8'));
                } catch (_) { /* first save */ }
                const order = { ...(existing.order || {}) };
                for (const id of sections) {
                    const list = incoming[id];
                    if (!Array.isArray(list)) continue;
                    order[id] = list
                        .filter((key) => typeof key === 'string' && key.length > 0 && key.length < 500)
                        .slice(0, 500);
                }
                const next = {
                    order,
                    released: existing.released && typeof existing.released === 'object' ? existing.released : {},
                };
                try {
                    writeJsonFileAtomic(orderPath, JSON.stringify(next, null, 2) + '\n');
                    sendJson(res, 200, { ok: true });
                } catch (err) {
                    sendJson(res, 500, { error: err?.message || 'Failed to write gallery order' });
                }
            });
            return;
        }
        sendJson(res, 405, { error: 'Method not allowed' });
        return;
    }

    if (decodedPath === '/api/gallery-entity-kind') {
        if (req.method === 'POST' || req.method === 'PUT') {
            readJsonBody(req, res, (body) => {
                try {
                    const result = transferGalleryEntityKind({
                        repoRoot: REPO_ROOT,
                        name: body?.name,
                        direction: body?.direction,
                    });
                    if (!result.ok) {
                        sendJson(res, 400, result);
                        return;
                    }
                    sendJson(res, 200, {
                        ok: true,
                        name: result.name,
                        direction: result.direction,
                        kind: result.kind,
                        steps: result.steps,
                        heroes: result.heroes,
                        npcs: result.npcs,
                    });
                } catch (err) {
                    sendJson(res, 500, {
                        ok: false,
                        error: err?.message || String(err),
                    });
                }
            });
            return;
        }
        sendJson(res, 405, { error: 'Method not allowed' });
        return;
    }

    if (decodedPath === '/api/dialogue-theater/assets') {
        if (req.method === 'GET') {
            sendJson(res, 200, scanDialogueTheaterAssets());
            return;
        }
        sendJson(res, 405, { error: 'Method not allowed' });
        return;
    }

    if (decodedPath === '/api/dialogue-theater') {
        if (req.method === 'POST' || req.method === 'PUT') {
            readJsonBody(req, res, (body) => {
                writeDialogueTheaterJson(body, res);
            });
            return;
        }
        sendJson(res, 405, { error: 'Method not allowed' });
        return;
    }

    if (decodedPath === '/api/codex/bio-sync-preview') {
        if (req.method === 'POST' || req.method === 'PUT') {
            readJsonBody(req, res, (body) => {
                try {
                    let nodes = null;
                    let edges = [];
                    if (Array.isArray(body)) {
                        nodes = body;
                    } else if (body && typeof body === 'object') {
                        if (Array.isArray(body.nodes)) nodes = body.nodes;
                        else if (Array.isArray(body.labels)) nodes = body.labels;
                        if (Array.isArray(body.edges)) edges = body.edges;
                    }
                    if (!Array.isArray(nodes)) {
                        sendJson(res, 400, { ok: false, error: 'Expected { nodes: [...], edges?: [...] }' });
                        return;
                    }
                    const dataDir = path.join(__dirname, 'data');
                    const out = diffStoryArchivesVsCodex(dataDir, nodes, edges);
                    sendJson(res, 200, out);
                } catch (e) {
                    sendJson(res, 500, {
                        ok: false,
                        error: e && e.message ? e.message : String(e),
                    });
                }
            });
            return;
        }

        sendJson(res, 405, { error: 'Method not allowed' });
        return;
    }

    if (decodedPath === '/api/codex') {
        if (req.method === 'GET') {
            const p = absFromPublic(FILES.connectionCodex.codexLabels);
            const legacyPath = path.join(__dirname, 'data', 'codex-labels.json');
            let readPath = p;
            try {
                if (!fs.existsSync(p) && fs.existsSync(legacyPath)) {
                    console.warn('[server] GET /api/codex: using legacy path', legacyPath);
                    readPath = legacyPath;
                }
                const data = JSON.parse(fs.readFileSync(readPath, 'utf8'));
                if (Array.isArray(data)) {
                    sendJson(res, 200, { v: 1, labels: data, nodes: data, edges: [] });
                    return;
                }
                const nodes = Array.isArray(data.nodes) ? data.nodes : (Array.isArray(data.labels) ? data.labels : []);
                const edges = Array.isArray(data.edges) ? data.edges : [];
                sendJson(res, 200, { v: data.v || 2, nodes, edges, labels: nodes });
            } catch (e) {
                console.error('[server] GET /api/codex: failed to read', readPath, e.message);
                sendJson(res, 500, { ok: false, error: 'Failed to read codex labels', path: readPath });
            }
            return;
        }

        if (req.method === 'POST' || req.method === 'PUT') {
            readJsonBody(req, res, (body) => {
                writeCodexStateJson(body, res);
            });
            return;
        }

        sendJson(res, 405, { error: 'Method not allowed' });
        return;
    }

    if (decodedPath === '/api/ui-tweaks') {
        const tweaksPath = path.join(REPO_ROOT, 'src', 'data', 'platform', 'atlas-ui-tweaks.json');
        if (req.method === 'GET') {
            try {
                const data = JSON.parse(fs.readFileSync(tweaksPath, 'utf8'));
                sendJson(res, 200, data);
            } catch (e) {
                sendJson(res, 500, { ok: false, error: 'Failed to read atlas-ui-tweaks.json', detail: e?.message || String(e) });
            }
            return;
        }

        if (req.method === 'POST' || req.method === 'PUT') {
            readJsonBody(req, res, (body) => {
                writeUiTweaksJson(body, res);
            });
            return;
        }

        sendJson(res, 405, { error: 'Method not allowed' });
        return;
    }

    if (decodedPath === '/test' || decodedPath === '/test/') {
        serveFile(req, res, './test.html', 'text/html');
        return;
    }
    
    // Timeline app: single HTML entry (`index.html`). Legacy `/main*` URLs kept for bookmarks.
    if (
        decodedPath === '/' ||
        decodedPath === '/index' ||
        decodedPath === '/index.html' ||
        decodedPath === '/main' ||
        decodedPath === '/main/' ||
        decodedPath === '/main.html'
    ) {
        serveFile(req, res, './index.html', 'text/html');
        return;
    }

    // Legacy path compatibility: map old Event Images URLs to archive assets location
    // Requests like /Event%20Images/Foo.png → /src/assets/images/Archive/Events/Foo.png
    if (decodedPath.startsWith('/Event Images/')) {
        const rest = decodedPath.substring('/Event Images/'.length);
        decodedPath = '/src/assets/images/Archive/Events/' + rest;
    }

    // Old direct event image URLs (pre–Archive data layout)
    if (decodedPath.startsWith('/assets/images/events/')) {
        const rest = decodedPath.substring('/assets/images/events/'.length);
        decodedPath = '/src/assets/images/Archive/Events/' + rest;
    }

    // Legacy: root /assets/* now lives under /src/assets/*
    if (decodedPath.startsWith('/assets/')) {
        decodedPath = '/src' + decodedPath;
    }

    // Legacy URLs (older HTML / bookmarks)
    if (decodedPath === '/manifest.json') {
        decodedPath = '/src/data/platform/manifest.json';
    }
    if (decodedPath === '/script.js') {
        decodedPath = '/src/script.js';
    }

    // Legacy image paths (folder renames: Archive, Filters, Categories, patterns, favicon)
    if (decodedPath.startsWith('/src/assets/images/Archive%20data/')) {
        decodedPath = '/src/assets/images/Archive/' + decodedPath.slice('/src/assets/images/Archive%20data/'.length);
    }
    if (decodedPath.startsWith('/src/assets/images/Archive data/')) {
        decodedPath = '/src/assets/images/Archive/' + decodedPath.slice('/src/assets/images/Archive data/'.length);
    }
    if (decodedPath.startsWith('/src/assets/images/data/')) {
        decodedPath = '/src/assets/images/Archive/Categories/' + decodedPath.slice('/src/assets/images/data/'.length);
    }
    if (decodedPath.startsWith('/src/assets/images/heroes/')) {
        decodedPath = '/src/assets/images/Filters/Heroes/' + decodedPath.slice('/src/assets/images/heroes/'.length);
    }
    if (decodedPath.startsWith('/src/assets/images/factions/')) {
        decodedPath = '/src/assets/images/Filters/Factions/' + decodedPath.slice('/src/assets/images/factions/'.length);
    }
    if (decodedPath.startsWith('/src/assets/images/npcs/')) {
        decodedPath = '/src/assets/images/Filters/NPCs/' + decodedPath.slice('/src/assets/images/npcs/'.length);
    }
    if (decodedPath.startsWith('/src/assets/images/flags/')) {
        decodedPath = '/src/assets/images/Filters/Flags/' + decodedPath.slice('/src/assets/images/flags/'.length);
    }
    if (decodedPath.startsWith('/src/assets/images/pattern/')) {
        decodedPath = '/src/assets/images/Background Pattern/' + decodedPath.slice('/src/assets/images/pattern/'.length);
    }
    if (decodedPath.startsWith('/src/assets/images/world/')) {
        decodedPath = '/src/assets/images/World%20View/' + decodedPath.slice('/src/assets/images/world/'.length);
    }
    // Legacy lowercase / mixed-case image folder names → Title Case on disk
    const imageFolderLegacyRewrites = [
        ['/src/assets/images/icons/', '/src/assets/images/Icons/'],
        ['/src/assets/images/maps/', '/src/assets/images/Maps/'],
        ['/src/assets/images/misc/', '/src/assets/images/Misc/'],
        ['/src/assets/images/music/', '/src/assets/images/Music/'],
        ['/src/assets/images/menu/', '/src/assets/images/Menu/'],
        ['/src/assets/images/menu hover/', '/src/assets/images/Menu Hover/'],
        ['/src/assets/images/Background pattern/', '/src/assets/images/Background Pattern/'],
        ['/src/assets/images/Archive/events/', '/src/assets/images/Archive/Events/'],
        ['/src/assets/images/Archive/NPCS/', '/src/assets/images/Archive/NPCs/'],
        ['/src/assets/images/Filters/heroes/', '/src/assets/images/Filters/Heroes/'],
        ['/src/assets/images/Filters/factions/', '/src/assets/images/Filters/Factions/'],
        ['/src/assets/images/Filters/npcs/', '/src/assets/images/Filters/NPCs/'],
        ['/src/assets/images/Filters/flags/', '/src/assets/images/Filters/Flags/'],
    ];
    for (const [from, to] of imageFolderLegacyRewrites) {
        if (decodedPath.startsWith(from)) {
            decodedPath = to + decodedPath.slice(from.length);
        }
    }
    if (decodedPath === '/src/assets/images/Icons/Icon.png') {
        decodedPath = '/src/assets/images/Website%20Logo.png';
    }

    // Legacy flat `maps/` layout → subfolders (Earth Textures for palette MAPs; Utility for normal map)
    if (
        decodedPath === '/src/assets/images/Maps/MAP Normal.png' ||
        decodedPath === '/src/assets/images/Maps/Earth Textures/MAP Normal.png'
    ) {
        decodedPath = '/src/assets/images/Maps/Utility/MAP Normal.png';
    } else if (decodedPath.startsWith('/src/assets/images/Maps/MAP ')) {
        decodedPath = '/src/assets/images/Maps/Earth Textures/MAP ' + decodedPath.slice('/src/assets/images/Maps/MAP '.length);
    }
    if (decodedPath === '/src/assets/images/Maps/Alpha.png') {
        decodedPath = '/src/assets/images/Maps/Utility/Alpha.png';
    }
    if (decodedPath === '/src/assets/images/Maps/Gradient.png') {
        decodedPath = '/src/assets/images/Maps/Utility/Gradient.png';
    }
    if (decodedPath.startsWith('/src/assets/images/Maps/Cloud Map')) {
        decodedPath = '/src/assets/images/Maps/Cloud Textures/' + decodedPath.slice('/src/assets/images/Maps/'.length);
    }
    if (decodedPath.startsWith('/src/assets/images/Maps/Pattern ')) {
        decodedPath = '/src/assets/images/Maps/Pattern Overlay/Pattern ' + decodedPath.slice('/src/assets/images/Maps/Pattern '.length);
    }

    // Legacy flat `misc/` layout → Celestial Panels / UI / Website Icons
    const miscToCelestial = ['Moon.png', 'Mars.png', 'Orbit.png', 'Star.png'];
    for (const leaf of miscToCelestial) {
        if (decodedPath === `/src/assets/images/Misc/${leaf}`) {
            decodedPath = `/src/assets/images/Misc/Celestial Panels/${leaf}`;
            break;
        }
    }
    if (decodedPath === '/src/assets/images/Misc/Website.png' || decodedPath === '/src/assets/images/Misc/Website Crimson.png' || decodedPath === '/src/assets/images/Misc/Website Nulled.png') {
        const leaf = decodedPath.slice('/src/assets/images/Misc/'.length);
        decodedPath = '/src/assets/images/Misc/Website Icons/' + leaf;
    }
    const miscUiLeaves = [
        'Badge Underline.png',
        'Border.png',
        'Controller Border.png',
        'Cut Panel Border.png',
        'Dock Border.png',
        'Drag Border.png',
        'Mirrored Cut Panel Border.png',
        'Mirrored Middle Panel Border.png',
        'Mirrored Panel Border.png',
        'Panel Border.png',
    ];
    for (const leaf of miscUiLeaves) {
        if (decodedPath === `/src/assets/images/Misc/${leaf}`) {
            decodedPath = `/src/assets/images/Misc/UI/${leaf}`;
            break;
        }
    }
    if (decodedPath === '/src/assets/images/Misc/loading.gif') {
        decodedPath = '/src/assets/images/Misc/GIFs/loading.gif';
    }
    if (decodedPath === '/src/assets/images/Misc/loading asset.gif') {
        decodedPath = '/src/assets/images/Misc/GIFs/loading asset.gif';
    }

    const iconsRoot = '/src/assets/images/Icons/';
    if (decodedPath.startsWith(iconsRoot)) {
        if (decodedPath.startsWith(iconsRoot + 'Mode icons/')) {
            decodedPath = iconsRoot + 'Mode Icons/' + decodedPath.slice((iconsRoot + 'Mode icons/').length);
        }
        if (decodedPath === iconsRoot + 'Filter Icons/Image Display Icon.png') {
            decodedPath = iconsRoot + 'Utility Icons/Image Display Icon.png';
        }
        if (decodedPath === iconsRoot + 'Mode Icons/Music Icon.png') {
            decodedPath = iconsRoot + 'Music Icons/Music Icon.png';
        }
        /* Legacy Mode Icons filenames after Scout/Repair / Dialogue Theater renames */
        const modeIconAliases = {
            'Connection Codex.png': 'Codex.png',
            'Data Workshop.png': 'Archive.png',
            'Dialogue Theater.png': 'Theater.png',
            'Concept Gallery.png': 'Gallery.png',
            'Story Timeline.png': 'Story.png',
            'Scout.png': 'Codex.png',
            'Repair.png': 'Archive.png',
        };
        const modeIconsPrefix = iconsRoot + 'Mode Icons/';
        if (decodedPath.startsWith(modeIconsPrefix)) {
            const leaf = decodedPath.slice(modeIconsPrefix.length);
            if (modeIconAliases[leaf]) {
                decodedPath = modeIconsPrefix + modeIconAliases[leaf];
            }
        }
    }

    // Legacy flat `icons/` layout → category subfolders
    const iconLegacyToSubfolder = [
        ['Arrow Icon.png', 'Utility Icons'],
        ['Back Arrow.png', 'Utility Icons'],
        ['Double Arrow.png', 'Utility Icons'],
        ['Page Icon.png', 'Utility Icons'],
        ['Image Display Icon.png', 'Utility Icons'],
        ['Blue Palette Icon.png', 'Palette Icons'],
        ['Dark Palette Icon.png', 'Palette Icons'],
        ['Red Palette Icon.png', 'Palette Icons'],
        ['Purple Palette Icon.png', 'Palette Icons'],
        ['Playing Icon.png', 'Music Icons'],
        ['Pause Icon.png', 'Music Icons'],
        ['Play Icon.png', 'Music Icons'],
        ['Skip Icon.png', 'Music Icons'],
        ['Unmuted Icon.png', 'Music Icons'],
        ['Muted Icon.png', 'Music Icons'],
        ['Loop Icon.png', 'Music Icons'],
        ['Shuffle Icon.png', 'Music Icons'],
        ['Music Icon.png', 'Music Icons'],
        ['Filter Icon.png', 'Filter Icons'],
        ['Heroes Icon.png', 'Filter Icons'],
        ['Factions Icon.png', 'Filter Icons'],
        ['NPC Icon.png', 'Filter Icons'],
        ['Location Icon.png', 'Filter Icons'],
        ['Clear Filter Icon.png', 'Filter Icons'],
        ['Confirm Filter Icon.png', 'Filter Icons'],
        ['Empty Filter Icon.png', 'Filter Icons'],
        ['Rotation Icon.png', 'Worldview Icons'],
        ['Train Icon.png', 'Worldview Icons'],
        ['Weather Icon.png', 'Worldview Icons'],
        ['Lighting Icon.png', 'Worldview Icons'],
        ['Switch to Flat Icon.png', 'Worldview Icons'],
        ['Switch to Globe Icon.png', 'Worldview Icons'],
        ['Palette Icon.png', 'Mode Icons'],
        ['Timeline Icon.png', 'Mode Icons'],
        ['Codex Icon.png', 'Mode Icons'],
        ['Story Icon.png', 'Mode Icons'],
        ['Event Manager Icon.png', 'Mode Icons'],
        ['Home Button.png', 'Mode Icons'],
    ];
    const iconsLegacyPrefix = iconsRoot;
    if (decodedPath.startsWith(iconsLegacyPrefix)) {
        const iconsRest = decodedPath.slice(iconsLegacyPrefix.length);
        if (iconsRest.indexOf('/') === -1) {
            for (const [fileLeaf, sub] of iconLegacyToSubfolder) {
                if (iconsRest === fileLeaf) {
                    decodedPath = `${iconsLegacyPrefix}${sub}/${fileLeaf}`;
                    break;
                }
            }
        }
    }

    // Fresh image hash map. The browser caches `image.png?v=<hash>`, and a
    // changed file produces a new hash on the next map load.
    if (decodedPath === '/src/data/platform/image-asset-map.json') {
        const payload = buildImageAssetMap(REPO_ROOT);
        res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            Pragma: 'no-cache',
            Expires: '0',
        });
        res.end(`${JSON.stringify(payload)}\n`);
        return;
    }

    // Serve static files — resolve under repo root; allow "..." in filenames (not path traversal).
    const filePath = path.resolve(REPO_ROOT, decodedPath.replace(/^\//, ''));
    if (!isPathUnderRoot(REPO_ROOT, filePath)) {
        res.writeHead(403, { 'Content-Type': 'text/html' });
        res.end('<h1>403 - Forbidden</h1>', 'utf-8');
        return;
    }
    
    // Get file extension for MIME type
    const ext = path.extname(filePath).toLowerCase();
    const contentType = mimeTypes[ext] || 'application/octet-stream';
    
    serveFile(req, res, filePath, contentType, parsedUrl.query);
});

/**
 * Parse a single `Range: bytes=` request. Multipart ranges are ignored so the
 * caller can fall back to a full 200 response.
 * @param {string|undefined} rangeHeader
 * @param {number} size
 * @returns {{ start: number, end: number } | { unsatisfiable: true } | null}
 */
function parseByteRange(rangeHeader, size) {
    if (!rangeHeader || typeof rangeHeader !== 'string' || !(size > 0)) return null;
    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (!match) return null;

    const startRaw = match[1];
    const endRaw = match[2];
    if (startRaw === '' && endRaw === '') return null;

    let start;
    let end;
    if (startRaw === '') {
        const suffix = Number(endRaw);
        if (!Number.isInteger(suffix) || suffix <= 0) return { unsatisfiable: true };
        start = Math.max(size - suffix, 0);
        end = size - 1;
    } else {
        start = Number(startRaw);
        end = endRaw === '' ? size - 1 : Number(endRaw);
        if (!Number.isInteger(start) || !Number.isInteger(end)) return { unsatisfiable: true };
    }

    if (start < 0 || start >= size || end < start) return { unsatisfiable: true };
    if (end >= size) end = size - 1;
    return { start, end };
}

function serveFile(req, res, filePath, contentType, query) {
    fs.stat(filePath, (err, stat) => {
        if (err || !stat || !stat.isFile()) {
            if (!err || err.code === 'ENOENT' || (stat && !stat.isFile())) {
                res.writeHead(404, { 'Content-Type': 'text/html' });
                res.end('<h1>404 - File Not Found</h1>', 'utf-8');
            } else {
                res.writeHead(500, { 'Content-Type': 'text/html' });
                res.end('<h1>500 - Internal Server Error</h1>', 'utf-8');
            }
            return;
        }

        // Chrome needs Content-Length + Accept-Ranges to seek and loop audio.
        const headers = {
            'Content-Type': contentType,
            'Accept-Ranges': 'bytes',
            'Content-Length': String(stat.size),
        };
        const ext = path.extname(filePath).toLowerCase();
        if (ext === '.js') {
            headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
            headers['Pragma'] = 'no-cache';
            headers['Expires'] = '0';
        } else if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'].includes(ext)) {
            const versioned = query && typeof query.v === 'string' && query.v.trim() !== '';
            headers['Cache-Control'] = versioned
                ? 'public, max-age=31536000, immutable'
                : 'no-cache';
        }

        const sendBody = (status, extraHeaders, start, end) => {
            const out = { ...headers, ...extraHeaders };
            if (typeof start === 'number' && typeof end === 'number') {
                out['Content-Length'] = String(end - start + 1);
            }
            res.writeHead(status, out);
            if (req.method === 'HEAD') {
                res.end();
                return;
            }
            const stream = (typeof start === 'number')
                ? fs.createReadStream(filePath, { start, end })
                : fs.createReadStream(filePath);
            stream.on('error', () => {
                if (!res.headersSent) {
                    res.writeHead(500, { 'Content-Type': 'text/html' });
                    res.end('<h1>500 - Internal Server Error</h1>', 'utf-8');
                } else {
                    res.destroy();
                }
            });
            stream.pipe(res);
        };

        const rangeHeader = req.headers.range;
        if (rangeHeader) {
            const parsed = parseByteRange(rangeHeader, stat.size);
            if (parsed && parsed.unsatisfiable) {
                res.writeHead(416, {
                    'Content-Type': contentType,
                    'Accept-Ranges': 'bytes',
                    'Content-Range': `bytes */${stat.size}`,
                });
                res.end();
                return;
            }
            if (parsed) {
                sendBody(206, {
                    'Content-Range': `bytes ${parsed.start}-${parsed.end}/${stat.size}`,
                }, parsed.start, parsed.end);
                return;
            }
        }

        sendBody(200);
    });
}

buildImageAssetMap(REPO_ROOT);

server.listen(PORT, () => {
    console.log(`\n=== Overwatch Atlas Server ===`);
    console.log(`Server running at http://localhost:${PORT}/`);
    console.log(`\nAvailable routes:`);
    console.log(`  - http://localhost:${PORT}/            → index.html (default; /main* aliases same)`);
    console.log(`  - http://localhost:${PORT}/index.html → index.html`);
    console.log(`  - http://localhost:${PORT}/main.html → index.html (legacy)`);
    console.log(`  - http://localhost:${PORT}/test      → test.html`);
    console.log(`  - http://localhost:${PORT}/test.html → test.html`);
    console.log(`  - http://localhost:${PORT}/api/events → GET/POST events.json`);
    console.log(`  - http://localhost:${PORT}/api/story-archive → POST story-archive-*.json (Heroes/Factions/NPCs/Locations)`);
    console.log(`  - http://localhost:${PORT}/api/gallery-order → GET/POST gallery media order`);
    console.log(`  - http://localhost:${PORT}/api/hero-signatures → GET/POST hero Intel signatures`);
    console.log(`  - http://localhost:${PORT}/api/hero-stamp-library → GET/POST hero signature stamp library`);
    console.log(`  - http://localhost:${PORT}/api/gallery-entity-kind → POST promote NPC↔Hero / demote`);
    console.log(`  - http://localhost:${PORT}/api/dialogue-theater → POST conversations.json`);
    console.log(`  - http://localhost:${PORT}/api/dialogue-theater/assets → GET theater asset catalog`);
    console.log(`  - http://localhost:${PORT}/api/codex → GET/POST codex-labels.json`);
    console.log(`  - http://localhost:${PORT}/api/ui-tweaks → GET/POST atlas-ui-tweaks.json`);
    console.log(`\nPress Ctrl+C to stop the server\n`);
});


