/**
 * Audit: commentary reused across multiple timeline events.
 * Groups by theaterId (+ lineId when present), else normalized name.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '../..');
const CHATTER_SEP = ' · ';

function normalizeForPredictiveMatch(value) {
    return String(value || '')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function looksLikeChatterCommentaryName(name) {
    return String(name || '').trim().includes(CHATTER_SEP);
}

function isChatterRow(row) {
    const t = String(row?.entryType || '').trim().toLowerCase();
    return t === 'chatter' || t === 'chatters';
}

function getEntries(obj) {
    const raw = obj?.commentary;
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const item of raw) {
        if (typeof item === 'string') {
            const name = item.trim();
            if (name) out.push({ name });
            continue;
        }
        if (!item || typeof item !== 'object') continue;
        const name = String(item.name || '').trim();
        const theaterId = String(item.theaterId || item.conversationId || '').trim();
        if (!name && !theaterId) continue;
        /** @type {{ name: string, theaterId?: string, lineId?: string }} */
        const e = { name: name || theaterId };
        if (theaterId) e.theaterId = theaterId;
        const lineId = String(item.lineId || '').trim();
        if (lineId) e.lineId = lineId;
        out.push(e);
    }
    return out;
}

const events = JSON.parse(
    readFileSync(join(root, 'src/data/event-system/timeline-events.json'), 'utf8'),
).events;
const conversations = JSON.parse(
    readFileSync(join(root, 'src/data/dialogue-theater/conversations.json'), 'utf8'),
).conversations;

const byId = new Map(conversations.map((c) => [c.id, c]));
/** @type {Map<string, any[]>} */
const byName = new Map();
for (const c of conversations) {
    const n = normalizeForPredictiveMatch(c.name);
    if (!n) continue;
    if (!byName.has(n)) byName.set(n, []);
    byName.get(n).push(c);
}

/**
 * @typedef {{
 *   key: string,
 *   displayName: string,
 *   kind: 'dialogue' | 'chatter' | 'unknown',
 *   theaterId: string,
 *   lineId: string,
 *   events: Map<string, number>,
 *   slots: number,
 * }} RepeatBucket
 */

/** @type {Map<string, RepeatBucket>} */
const buckets = new Map();

/**
 * @param {{ name: string, theaterId?: string, lineId?: string }} entry
 * @param {string} eventName
 */
function consider(entry, eventName) {
    const name = String(entry.name || '').trim();
    const tid = String(entry.theaterId || '').trim();
    const lineId = String(entry.lineId || '').trim();

    let resolved = tid ? byId.get(tid) : null;
    if (!resolved && name) {
        const nn = normalizeForPredictiveMatch(name);
        const hits = nn ? byName.get(nn) : null;
        if (hits?.length === 1) resolved = hits[0];
        else if (hits?.length) {
            // Prefer dialogue over chatter when names collide.
            resolved = hits.find((h) => !isChatterRow(h)) || hits[0];
        }
    }

    const kind = resolved
        ? isChatterRow(resolved) || looksLikeChatterCommentaryName(name)
            ? 'chatter'
            : 'dialogue'
        : looksLikeChatterCommentaryName(name)
          ? 'chatter'
          : 'unknown';

    const displayName = String(resolved?.name || name || tid || '(unnamed)').trim();
    const keyTid = tid || (resolved?.id ? String(resolved.id) : '');
    const key =
        keyTid
            ? `id:${keyTid}${lineId ? `#${lineId}` : ''}`
            : `name:${normalizeForPredictiveMatch(displayName)}${lineId ? `#${lineId}` : ''}`;

    let bucket = buckets.get(key);
    if (!bucket) {
        bucket = {
            key,
            displayName,
            kind,
            theaterId: keyTid,
            lineId,
            events: new Map(),
            slots: 0,
        };
        buckets.set(key, bucket);
    } else if (
        displayName &&
        displayName !== '(unnamed)' &&
        (bucket.displayName === '(unnamed)' || bucket.displayName.length < displayName.length)
    ) {
        bucket.displayName = displayName;
    }
    if (bucket.kind === 'unknown' && kind !== 'unknown') bucket.kind = kind;

    bucket.slots += 1;
    bucket.events.set(eventName, (bucket.events.get(eventName) || 0) + 1);
}

for (let i = 0; i < events.length; i += 1) {
    const event = events[i];
    const ename = String(event.name || `event#${i}`).trim() || `event#${i}`;
    for (const e of getEntries(event)) consider(e, ename);
    const variants = Array.isArray(event.variants) ? event.variants : [];
    for (let v = 0; v < variants.length; v += 1) {
        for (const e of getEntries(variants[v])) consider(e, ename);
    }
}

const repeats = [...buckets.values()]
    .filter((b) => b.events.size >= 2)
    .map((b) => {
        const eventNames = [...b.events.keys()].sort((a, c) =>
            a.localeCompare(c, undefined, { sensitivity: 'base' }),
        );
        return {
            name: b.displayName,
            kind: b.kind,
            theaterId: b.theaterId,
            lineId: b.lineId,
            eventCount: eventNames.length,
            slotCount: b.slots,
            events: eventNames,
            eventsJoined: eventNames.join(' · '),
        };
    })
    .sort((a, b) => {
        if (b.eventCount !== a.eventCount) return b.eventCount - a.eventCount;
        if (b.slotCount !== a.slotCount) return b.slotCount - a.slotCount;
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });

const uniqueCommentary = buckets.size;
const usedOnce = [...buckets.values()].filter((b) => b.events.size === 1).length;
const report = {
    eventsTotal: events.length,
    commentaryKeys: uniqueCommentary,
    usedOnce,
    repeatedKeys: repeats.length,
    repeatedDialogue: repeats.filter((r) => r.kind === 'dialogue').length,
    repeatedChatter: repeats.filter((r) => r.kind === 'chatter').length,
    repeatedUnknown: repeats.filter((r) => r.kind === 'unknown').length,
    maxEventReuse: repeats[0]?.eventCount || 0,
    totalRepeatSlots: repeats.reduce((s, r) => s + r.slotCount, 0),
};

mkdirSync(__dirname, { recursive: true });
writeFileSync(
    join(__dirname, 'commentary-repeats.json'),
    JSON.stringify({ report, repeats }, null, 2),
);
writeFileSync(
    join(__dirname, 'commentary-repeats.txt'),
    repeats
        .map(
            (r, i) =>
                `${String(i + 1).padStart(3, ' ')}. [${r.kind}] ${r.name}  ×${r.eventCount}\n` +
                `     → ${r.eventsJoined}`,
        )
        .join('\n\n') + '\n',
);

console.log(JSON.stringify(report, null, 2));
console.log(`Repeats: scripts/_cache/commentary-repeats.txt (${repeats.length})`);
