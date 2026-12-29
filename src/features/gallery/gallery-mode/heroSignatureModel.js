/**
 * Hero Intel title signatures. Group styles apply to the whole name;
 * letter entries override only the fields they set.
 */

export const HERO_SIGNATURE_EFFECTS = ['none', 'glitch', 'scanlines', 'papyrus', 'phantom'];
export const HERO_SIGNATURE_FILLS = ['solid', 'gradient'];
export const HERO_SIGNATURE_FADE_TARGETS = ['fill', 'fillTo'];
export const HERO_SIGNATURE_BLENDS = [
    'normal',
    'multiply',
    'screen',
    'overlay',
    'darken',
    'lighten',
    'color-dodge',
    'color-burn',
    'hard-light',
    'soft-light',
    'difference',
    'exclusion',
    'hue',
    'saturation',
    'color',
    'luminosity',
];

/**
 * @typedef {{
 *   fillType: 'solid' | 'gradient',
 *   fill: string,
 *   fillTo: string,
 *   gradientAngle: number,
 *   gradientX: number,
 *   gradientY: number,
 *   gradientProximity: number,
 *   strokeColor: string,
 *   strokeWidth: number,
 *   caving: number,
 *   texture: string,
 *   textureLoop: boolean,
 *   textureScale: number,
 *   textureRotate: number,
 *   textureX: number,
 *   textureY: number,
 *   textureBlend: string,
 *   textureOpacity: number,
 *   textureFade: boolean,
 *   textureFadeTo: 'fill' | 'fillTo',
 *   effect: 'none' | 'glitch' | 'scanlines' | 'papyrus' | 'phantom',
 *   phantomCopies: number,
 *   phantomOffsetX: number,
 *   phantomOffsetY: number,
 *   phantomOpacity: number,
 *   phantomFade: number,
 *   scanlineGap: number,
 *   scanlineThickness: number,
 *   scanlineOpacity: number,
 *   scanlineAngle: number,
 *   scanlineColor: string,
 *   glitchOffset: number,
 *   glitchSplit: number,
 *   glitchOpacity: number,
 *   glitchCyan: string,
 *   glitchRed: string,
 *   papyrusRoughness: number,
 *   papyrusFiber: number,
 *   papyrusWear: number,
 *   papyrusScale: number,
 *   size: number,
 *   shift: number,
 *   shiftX: number,
 *   tracking: number,
 *   rotate: number,
 *   slant: number,
 * }} HeroSignatureStyle
 *
 * @typedef {{
 *   id: string,
 *   libraryId: string,
 *   name: string,
 *   image: string,
 *   x: number,
 *   y: number,
 *   size: number,
 *   rotate: number,
 *   matchToText: boolean,
 *   maskBorder: boolean,
 *   maskApplied: boolean,
 *   maskThickness: number,
 *   maskSize: number,
 *   maskScaleX: number,
 *   maskScaleY: number,
 *   maskOffsetX: number,
 *   maskOffsetY: number,
 *   maskRotate: number,
 *   behindText: boolean,
 *   overrides: Partial<HeroSignatureStyle>,
 * }} HeroSignatureStamp
 *
 * @typedef {{
 *   id: string,
 *   name: string,
 *   image: string,
 * }} HeroStampLibraryItem
 *
 * @typedef {{
 *   enabled: boolean,
 *   copies: number,
 *   offsetX: number,
 *   offsetY: number,
 *   opacity: number,
 *   fade: number,
 * }} HeroSignaturePhantom
 *
 * @typedef {{
 *   group: HeroSignatureStyle,
 *   letters: Record<string, Partial<HeroSignatureStyle>>,
 *   stamps: HeroSignatureStamp[],
 * }} HeroSignature
 */

/** @returns {HeroSignatureStyle} */
export function defaultHeroSignatureStyle() {
    return {
        fillType: 'solid',
        fill: '#f5f5f5',
        fillTo: '#7ec8ff',
        gradientAngle: 180,
        gradientX: 50,
        gradientY: 50,
        gradientProximity: 55,
        strokeColor: '#0b1c33',
        strokeWidth: 0,
        caving: 0,
        texture: '',
        textureLoop: true,
        textureScale: 0.1,
        textureRotate: 0,
        textureX: 50,
        textureY: 50,
        textureBlend: 'multiply',
        textureOpacity: 1,
        textureFade: false,
        textureFadeTo: 'fillTo',
        effect: 'none',
        scanlineGap: 4,
        scanlineThickness: 2,
        scanlineOpacity: 0.55,
        scanlineAngle: 180,
        scanlineColor: '#000000',
        glitchOffset: 3,
        glitchSplit: 50,
        glitchOpacity: 0.72,
        glitchCyan: '#3df0ff',
        glitchRed: '#ff3b6b',
        papyrusRoughness: 2.4,
        papyrusFiber: 0.58,
        papyrusWear: 0.42,
        papyrusScale: 1,
        phantomCopies: 3,
        phantomOffsetX: 0.12,
        phantomOffsetY: 0.08,
        phantomOpacity: 0.42,
        phantomFade: 0.55,
        size: 1,
        shift: 0,
        shiftX: 0,
        tracking: 0.06,
        rotate: 0,
        slant: 0,
    };
}

/** @returns {HeroSignaturePhantom} */
export function defaultHeroSignaturePhantom() {
    return {
        enabled: false,
        copies: 3,
        offsetX: 0.12,
        offsetY: 0.08,
        opacity: 0.42,
        fade: 0.55,
    };
}

/** @returns {HeroSignature} */
export function defaultHeroSignature() {
    return {
        group: defaultHeroSignatureStyle(),
        letters: {},
        stamps: [],
    };
}

/**
 * @returns {string}
 */
export function createHeroSignatureId(prefix = 'stamp') {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * @param {unknown} raw
 * @returns {HeroSignatureStamp | null}
 */
export function normalizeHeroSignatureStamp(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const src = /** @type {Record<string, unknown>} */ (raw);
    const image = asTexture(src.image, '');
    if (!image) return null;
    const id = String(src.id || '').trim() || createHeroSignatureId('stamp');
    return {
        id,
        libraryId: String(src.libraryId || '').trim(),
        name: String(src.name || 'Stamp').trim() || 'Stamp',
        image,
        x: asNumber(src.x, 50, -50, 150),
        y: asNumber(src.y, 50, -50, 150),
        size: asNumber(src.size, 1, 0.05, 12),
        rotate: asNumber(src.rotate, 0, -180, 180),
        matchToText: asBool(src.matchToText, false),
        maskBorder: asBool(src.maskBorder, false),
        maskApplied: asBool(src.maskBorder, false) && (src.maskApplied == null ? true : asBool(src.maskApplied, false)),
        maskThickness: asNumber(src.maskThickness, 6, 0, 32),
        maskSize: asNumber(src.maskSize, asNumber(src.size, 1, 0.05, 12), 0.05, 12),
        maskScaleX: asNumber(src.maskScaleX, 1, 0.2, 4),
        maskScaleY: asNumber(src.maskScaleY, 1, 0.2, 4),
        maskOffsetX: asNumber(src.maskOffsetX, 0, -100, 100),
        maskOffsetY: asNumber(src.maskOffsetY, 0, -100, 100),
        maskRotate: asNumber(src.maskRotate, asNumber(src.rotate, 0, -180, 180), -180, 180),
        behindText: asBool(src.behindText, false),
        overrides: normalizeHeroSignatureLetter(src.overrides),
    };
}

/**
 * @param {unknown} raw
 * @returns {HeroSignaturePhantom}
 */
export function normalizeHeroSignaturePhantom(raw) {
    const base = defaultHeroSignaturePhantom();
    const src = raw && typeof raw === 'object' ? /** @type {Record<string, unknown>} */ (raw) : {};
    return {
        enabled: asBool(src.enabled, base.enabled),
        copies: Math.round(asNumber(src.copies, base.copies, 1, 8)),
        offsetX: asNumber(src.offsetX, base.offsetX, -1.5, 1.5),
        offsetY: asNumber(src.offsetY, base.offsetY, -1.5, 1.5),
        opacity: asNumber(src.opacity, base.opacity, 0, 1),
        fade: asNumber(src.fade, base.fade, 0, 1),
    };
}

/**
 * @param {unknown} raw
 * @returns {HeroStampLibraryItem | null}
 */
export function normalizeHeroStampLibraryItem(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const src = /** @type {Record<string, unknown>} */ (raw);
    const image = asTexture(src.image, '');
    const id = String(src.id || '').trim();
    if (!image || !id) return null;
    return {
        id,
        name: String(src.name || 'Stamp').trim() || 'Stamp',
        image,
    };
}

/**
 * @param {HeroSignature} signature
 * @param {string} stampId
 * @returns {HeroSignatureStyle}
 */
export function resolveHeroSignatureStampStyle(signature, stampId) {
    const group = normalizeHeroSignatureStyle(signature?.group);
    const stamp = signature?.stamps?.find((item) => item.id === stampId);
    return normalizeHeroSignatureStyle({ ...group, ...(stamp?.overrides || {}) }, group);
}

/**
 * @param {unknown} value
 * @param {string} fallback
 * @returns {string}
 */
function asColor(value, fallback) {
    const raw = String(value || '').trim();
    return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(raw) ? raw : fallback;
}

/**
 * @param {unknown} value
 * @param {string} fallback
 * @returns {string}
 */
function asTexture(value, fallback) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    return /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(raw) ? raw : fallback;
}

/**
 * @param {unknown} value
 * @param {boolean} fallback
 * @returns {boolean}
 */
function asBool(value, fallback) {
    if (typeof value === 'boolean') return value;
    if (value === 'true' || value === 1 || value === '1') return true;
    if (value === 'false' || value === 0 || value === '0') return false;
    return fallback;
}

/**
 * @param {unknown} value
 * @param {string} fallback
 * @returns {string}
 */
function asBlend(value, fallback) {
    const raw = String(value || '').trim();
    return HERO_SIGNATURE_BLENDS.includes(raw) ? raw : fallback;
}

/**
 * @param {unknown} value
 * @param {number} fallback
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function asNumber(value, fallback, min, max) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
}

/**
 * Old saves stored scanlines as a texture. Promote that to the effect.
 * @param {Record<string, unknown>} src
 * @param {HeroSignatureStyle} base
 * @returns {'none' | 'glitch' | 'scanlines' | 'papyrus' | 'phantom'}
 */
function resolveEffect(src, base) {
    if (HERO_SIGNATURE_EFFECTS.includes(src.effect)) return src.effect;
    if (src.texture === 'scanlines') return 'scanlines';
    return base.effect;
}

/**
 * @param {unknown} raw
 * @param {HeroSignatureStyle} [base]
 * @returns {HeroSignatureStyle}
 */
export function normalizeHeroSignatureStyle(raw, base = defaultHeroSignatureStyle()) {
    const src = raw && typeof raw === 'object' ? /** @type {Record<string, unknown>} */ (raw) : {};
    const fillType = HERO_SIGNATURE_FILLS.includes(src.fillType) ? src.fillType : base.fillType;
    return {
        fillType,
        fill: asColor(src.fill, base.fill),
        fillTo: asColor(src.fillTo, base.fillTo),
        gradientAngle: asNumber(src.gradientAngle, base.gradientAngle, 0, 360),
        gradientX: asNumber(src.gradientX, base.gradientX, 0, 100),
        gradientY: asNumber(src.gradientY, base.gradientY, 0, 100),
        gradientProximity: asNumber(src.gradientProximity, base.gradientProximity, 0, 100),
        strokeColor: asColor(src.strokeColor, base.strokeColor),
        strokeWidth: asNumber(src.strokeWidth, base.strokeWidth, 0, 8),
        caving: asNumber(src.caving, base.caving, 0, 8),
        texture: asTexture(src.texture, base.texture),
        textureLoop: asBool(src.textureLoop, base.textureLoop),
        textureScale: asNumber(src.textureScale, base.textureScale, 0.04, 0.4),
        textureRotate: asNumber(src.textureRotate, base.textureRotate, 0, 360),
        textureX: asNumber(src.textureX, base.textureX, 0, 100),
        textureY: asNumber(src.textureY, base.textureY, 0, 100),
        textureBlend: asBlend(src.textureBlend, base.textureBlend),
        textureOpacity: asNumber(src.textureOpacity, base.textureOpacity, 0, 1),
        textureFade: asBool(src.textureFade, base.textureFade),
        textureFadeTo: HERO_SIGNATURE_FADE_TARGETS.includes(src.textureFadeTo)
            ? src.textureFadeTo
            : base.textureFadeTo,
        effect: resolveEffect(src, base),
        scanlineGap: asNumber(src.scanlineGap, base.scanlineGap, 2, 16),
        scanlineThickness: asNumber(src.scanlineThickness, base.scanlineThickness, 1, 8),
        scanlineOpacity: asNumber(
            src.scanlineOpacity ?? src.textureOpacity,
            base.scanlineOpacity,
            0,
            1,
        ),
        scanlineAngle: asNumber(src.scanlineAngle, base.scanlineAngle, 0, 360),
        scanlineColor: asColor(src.scanlineColor, base.scanlineColor),
        glitchOffset: asNumber(src.glitchOffset, base.glitchOffset, 0, 16),
        glitchSplit: asNumber(src.glitchSplit, base.glitchSplit, 10, 90),
        glitchOpacity: asNumber(src.glitchOpacity, base.glitchOpacity, 0, 1),
        glitchCyan: asColor(src.glitchCyan, base.glitchCyan),
        glitchRed: asColor(src.glitchRed, base.glitchRed),
        papyrusRoughness: asNumber(src.papyrusRoughness, base.papyrusRoughness, 0, 8),
        papyrusFiber: asNumber(src.papyrusFiber, base.papyrusFiber, 0, 1),
        papyrusWear: asNumber(src.papyrusWear, base.papyrusWear, 0, 1),
        papyrusScale: asNumber(src.papyrusScale, base.papyrusScale, 0.4, 2.5),
        phantomCopies: Math.round(asNumber(src.phantomCopies, base.phantomCopies, 1, 8)),
        phantomOffsetX: asNumber(src.phantomOffsetX, base.phantomOffsetX, -1.5, 1.5),
        phantomOffsetY: asNumber(src.phantomOffsetY, base.phantomOffsetY, -1.5, 1.5),
        phantomOpacity: asNumber(src.phantomOpacity, base.phantomOpacity, 0, 1),
        phantomFade: asNumber(src.phantomFade, base.phantomFade, 0, 1),
        size: asNumber(src.size, base.size, 0.4, 2.2),
        shift: asNumber(src.shift, base.shift, -0.6, 0.6),
        shiftX: asNumber(src.shiftX, base.shiftX, -0.6, 0.6),
        tracking: asNumber(src.tracking, base.tracking, -0.6, 0.4),
        rotate: asNumber(src.rotate, base.rotate, -45, 45),
        slant: asNumber(src.slant, base.slant, -28, 28),
    };
}

/**
 * @param {unknown} raw
 * @returns {Partial<HeroSignatureStyle>}
 */
export function normalizeHeroSignatureLetter(raw) {
    if (!raw || typeof raw !== 'object') return {};
    const full = normalizeHeroSignatureStyle(raw);
    const src = /** @type {Record<string, unknown>} */ (raw);
    /** @type {Partial<HeroSignatureStyle>} */
    const out = {};
    for (const key of Object.keys(full)) {
        if (src[key] != null || (key === 'effect' && src.texture === 'scanlines')) {
            out[key] = full[key];
        }
    }
    return out;
}

/**
 * @param {unknown} raw
 * @returns {HeroSignature}
 */
export function normalizeHeroSignature(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const group = normalizeHeroSignatureStyle(src.group);
    const legacyPhantom = normalizeHeroSignaturePhantom(src.phantom);
    if (legacyPhantom.enabled) {
        if (group.effect === 'none') group.effect = 'phantom';
        if (src.group?.phantomCopies == null) group.phantomCopies = legacyPhantom.copies;
        if (src.group?.phantomOffsetX == null) group.phantomOffsetX = legacyPhantom.offsetX;
        if (src.group?.phantomOffsetY == null) group.phantomOffsetY = legacyPhantom.offsetY;
        if (src.group?.phantomOpacity == null) group.phantomOpacity = legacyPhantom.opacity;
        if (src.group?.phantomFade == null) group.phantomFade = legacyPhantom.fade;
    }
    /** @type {Record<string, Partial<HeroSignatureStyle>>} */
    const letters = {};
    if (src.letters && typeof src.letters === 'object') {
        for (const [key, value] of Object.entries(src.letters)) {
            if (!/^\d+$/.test(key)) continue;
            const letter = normalizeHeroSignatureLetter(value);
            if (Object.keys(letter).length) letters[key] = letter;
        }
    }
    /** @type {HeroSignatureStamp[]} */
    const stamps = [];
    if (Array.isArray(src.stamps)) {
        for (const item of src.stamps) {
            const stamp = normalizeHeroSignatureStamp(item);
            if (stamp) stamps.push(stamp);
        }
    }
    return { group, letters, stamps };
}

/**
 * @param {HeroSignature} signature
 * @param {number} index
 * @returns {HeroSignatureStyle}
 */
export function resolveHeroSignatureLetterStyle(signature, index) {
    const group = normalizeHeroSignatureStyle(signature?.group);
    const letter = signature?.letters?.[String(index)];
    return normalizeHeroSignatureStyle({ ...group, ...(letter || {}) }, group);
}

/**
 * @param {HeroSignature} signature
 * @returns {HeroSignature}
 */
export function cloneHeroSignature(signature) {
    return normalizeHeroSignature(JSON.parse(JSON.stringify(signature || defaultHeroSignature())));
}

/**
 * @param {HeroSignature} signature
 * @returns {boolean}
 */
export function isDefaultHeroSignature(signature) {
    const next = normalizeHeroSignature(signature);
    const base = defaultHeroSignature();
    return JSON.stringify(next) === JSON.stringify(base);
}
