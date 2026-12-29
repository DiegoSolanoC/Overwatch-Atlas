/**
 * Paint a hero Intel title as signature letters.
 */

import {
    defaultHeroSignature,
    normalizeHeroSignature,
    resolveHeroSignatureLetterStyle,
    resolveHeroSignatureStampStyle,
} from './heroSignatureModel.js?v=14';

/** @type {WeakMap<HTMLElement, import('./heroSignatureModel.js').HeroSignatureStyle>} */
const letterPaintStyles = new WeakMap();

/** @type {Map<string, HTMLImageElement>} */
const textureImages = new Map();

/** @type {Map<string, HTMLCanvasElement>} */
const textureLayerCanvases = new Map();

/** @type {Map<string, string>} */
const textureLayerUrls = new Map();

/** @type {boolean} */
let textureLayoutRefreshQueued = false;

/** @type {WeakMap<HTMLElement, import('./heroSignatureModel.js').HeroSignature>} */
const hostStampSignatures = new WeakMap();

/** @type {WeakMap<HTMLElement, number>} */
const hostMaskBorderTokens = new WeakMap();

/** @type {WeakMap<HTMLElement, number>} */
const hostCaveTokens = new WeakMap();

/** @type {Map<string, HTMLCanvasElement>} */
const letterInkCanvases = new Map();

/** @type {Promise<string> | null} */
let signatureFontDataUrl = null;

/** @type {WeakMap<HTMLElement, number>} */
const hostPaintFrames = new WeakMap();

/** @type {WeakMap<HTMLElement, number>} */
const hostMaskPaintFrames = new WeakMap();

/** @type {WeakMap<HTMLElement, { key: string, canvas: HTMLCanvasElement }>} */
const hostWordInkCache = new WeakMap();

/** @type {Map<string, string>} */
const stampStrokeUrls = new Map();

/** @type {Map<string, string>} */
const stampMatchMasks = new Map();

/** @type {Map<string, Promise<string>>} */
const stampMatchMaskJobs = new Map();

/** @type {WeakMap<HTMLElement, string>} */
const stampImageSources = new WeakMap();


/**
 * @param {HTMLElement} host
 * @param {string} displayName
 * @param {import('./heroSignatureModel.js').HeroSignature} [signature]
 * @param {{ selectable?: boolean, selectedIndexes?: number[], stampsEditable?: boolean, selectedStampId?: string, holdReveal?: boolean }} [options]
 * @returns {Promise<void>}
 */
export function renderHeroSignatureTitle(host, displayName, signature, options = {}) {
    if (!(host instanceof HTMLElement)) return Promise.resolve();
    const name = String(displayName || '');
    const sig = normalizeHeroSignature(signature || defaultHeroSignature());
    const chars = Array.from(name);
    const selected = new Set(options.selectedIndexes || []);

    host.classList.add('hero-signature');
    host.setAttribute('aria-label', name);
    host.replaceChildren();
    hostStampSignatures.set(host, sig);

    const word = document.createElement('span');
    word.className = 'hero-signature__word';

    chars.forEach((ch, index) => {
        const slot = document.createElement('span');
        slot.className = 'hero-signature__slot';
        const letter = document.createElement('span');
        letter.className = 'hero-signature__letter';
        letter.dataset.index = String(index);
        letter.textContent = ch === ' ' ? '\u00a0' : ch;
        if (options.selectable) {
            letter.classList.add('is-selectable');
            letter.tabIndex = 0;
            letter.setAttribute('role', 'button');
            letter.setAttribute('aria-label', `Letter ${ch === ' ' ? 'space' : ch}`);
        }
        if (selected.has(index)) letter.classList.add('is-selected');
        slot.appendChild(letter);
        applyLetterStyle(letter, resolveHeroSignatureLetterStyle(sig, index));
        word.appendChild(slot);
    });

    const phantomStyle = resolvePhantomStyle(sig, chars.length);
    if (phantomStyle) paintPhantomCopies(host, word, phantomStyle);
    host.appendChild(word);

    const glitchStyle = resolveGlitchStyle(sig, chars.length);
    host.classList.toggle('is-glitch', Boolean(glitchStyle));
    if (glitchStyle) {
        host.style.setProperty('--glitch-offset', `${glitchStyle.glitchOffset * signatureEffectScale(host)}px`);
        host.style.setProperty('--glitch-split', `${glitchStyle.glitchSplit}%`);
        host.style.setProperty('--glitch-opacity', String(glitchStyle.glitchOpacity));
        host.style.setProperty('--glitch-cyan', glitchStyle.glitchCyan);
        host.style.setProperty('--glitch-red', glitchStyle.glitchRed);
        host.appendChild(buildGlitchGhost(word, 'hero-signature__ghost hero-signature__ghost--cyan'));
        host.appendChild(buildGlitchGhost(word, 'hero-signature__ghost hero-signature__ghost--red'));
    } else {
        host.style.removeProperty('--glitch-offset');
        host.style.removeProperty('--glitch-split');
        host.style.removeProperty('--glitch-opacity');
        host.style.removeProperty('--glitch-cyan');
        host.style.removeProperty('--glitch-red');
    }

    paintSignatureStamps(host, sig, options);
    if (options.holdReveal) host.classList.add('is-signature-pending');
    const paint = paintSignatureLayers(host);
    if (document.fonts && document.fonts.status !== 'loaded') {
        void document.fonts.ready.then(() => {
            if (host.isConnected && host.classList.contains('hero-signature')) {
                hostWordInkCache.delete(host);
                scheduleSignaturePaint(host);
            }
        });
    }
    return paint;
}

/**
 * Warm the signature font before the first Intel title paint.
 * @returns {Promise<void>}
 */
export async function preloadHeroSignaturePaint() {
    await loadSignatureFontDataUrl();
    if (document.fonts?.load) {
        try {
            await document.fonts.load("oblique 64px 'BigNoodleToo'");
        } catch {
            /* The live title can still paint with the CSS face. */
        }
    }
}

/**
 * @param {import('./heroSignatureModel.js').HeroSignature} sig
 * @param {number} letterCount
 * @returns {import('./heroSignatureModel.js').HeroSignatureStyle | null}
 */
function resolveGlitchStyle(sig, letterCount) {
    if (sig.group.effect === 'glitch') return sig.group;
    for (let index = 0; index < letterCount; index += 1) {
        const style = resolveHeroSignatureLetterStyle(sig, index);
        if (style.effect === 'glitch') return style;
    }
    return null;
}

/**
 * @param {import('./heroSignatureModel.js').HeroSignature} sig
 * @param {number} letterCount
 * @returns {import('./heroSignatureModel.js').HeroSignatureStyle | null}
 */
function resolvePhantomStyle(sig, letterCount) {
    if (sig.group.effect === 'phantom') return sig.group;
    for (let index = 0; index < letterCount; index += 1) {
        const style = resolveHeroSignatureLetterStyle(sig, index);
        if (style.effect === 'phantom') return style;
    }
    return null;
}

/**
 * Fading copies of the title, stepped by the phantom offsets.
 * @param {HTMLElement} host
 * @param {HTMLElement} word
 * @param {import('./heroSignatureModel.js').HeroSignatureStyle} phantom
 */
function paintPhantomCopies(host, word, phantom) {
    const copies = Math.max(1, Math.min(8, Math.round(phantom.phantomCopies)));
    for (let index = 1; index <= copies; index += 1) {
        const copy = buildGlitchGhost(word, 'hero-signature__phantom');
        const fadeSpan = Math.max(1, copies - 1);
        const opacity = phantom.phantomOpacity * (1 - phantom.phantomFade * ((index - 1) / fadeSpan));
        copy.style.opacity = String(Math.max(0, opacity));
        copy.style.transform = `translate(${phantom.phantomOffsetX * index}em, ${phantom.phantomOffsetY * index}em)`;
        host.appendChild(copy);
    }
}

function buildGlitchGhost(word, className) {
    const ghost = word.cloneNode(true);
    if (!(ghost instanceof HTMLElement)) {
        const fallback = document.createElement('span');
        fallback.className = className;
        fallback.setAttribute('aria-hidden', 'true');
        return fallback;
    }
    ghost.className = className;
    ghost.setAttribute('aria-hidden', 'true');
    const sourceLetters = word.querySelectorAll('.hero-signature__letter');
    ghost.querySelectorAll('.hero-signature__letter').forEach((letter, index) => {
        letter.removeAttribute('tabindex');
        letter.removeAttribute('role');
        letter.removeAttribute('aria-label');
        letter.classList.remove('is-selectable', 'is-selected');
        const source = sourceLetters[index];
        if (source instanceof HTMLElement && letter instanceof HTMLElement) {
            const style = letterPaintStyles.get(source);
            if (style) letterPaintStyles.set(letter, style);
        }
    });
    return ghost;
}

/**
 * @param {HTMLElement} letter
 * @param {import('./heroSignatureModel.js').HeroSignatureStyle} style
 */
function applyLetterStyle(letter, style) {
    letterPaintStyles.set(letter, style);
    const hosts = [letter];
    if (letter.parentElement?.classList.contains('hero-signature__slot')) {
        hosts.push(letter.parentElement);
    }
    for (const host of hosts) {
        host.style.setProperty('--letter-scale', String(style.size));
        host.style.setProperty('--letter-shift', String(style.shift));
        host.style.setProperty('--letter-shift-x', String(style.shiftX));
        host.style.setProperty('--letter-tracking', String(style.tracking));
        host.style.setProperty('--letter-rotate', `${style.rotate}deg`);
        host.style.setProperty('--letter-slant', `${style.slant}deg`);
        host.style.setProperty('--letter-fill', style.fill);
        host.style.setProperty('--letter-fill-to', style.fillTo);
        host.style.setProperty('--letter-angle', `${style.gradientAngle}deg`);
        host.style.setProperty('--letter-stroke', style.strokeColor);
        host.style.setProperty('--letter-stroke-w', `${style.strokeWidth * signatureEffectScale(letter.closest('.hero-signature'))}px`);
    }

    letter.classList.toggle('is-gradient', style.fillType === 'gradient');
    letter.classList.toggle('is-scanlines', style.effect === 'scanlines');
    letter.classList.toggle('is-papyrus', style.effect === 'papyrus');
    letter.classList.toggle('has-stroke', style.strokeWidth > 0);
    letter.classList.toggle('is-caved', style.caving > 0);
    if (style.effect !== 'papyrus' && style.caving <= 0) {
        letter.style.removeProperty('-webkit-mask-image');
        letter.style.removeProperty('mask-image');
        letter.style.removeProperty('-webkit-mask-size');
        letter.style.removeProperty('mask-size');
        letter.style.removeProperty('-webkit-mask-position');
        letter.style.removeProperty('mask-position');
    }

    const layers = [];
    const sizes = [];
    const repeats = [];
    const positions = [];
    if (style.effect === 'scanlines') {
        const effectScale = signatureEffectScale(letter.closest('.hero-signature'));
        const gap = Math.max(style.scanlineGap * effectScale, style.scanlineThickness * effectScale + 1);
        const thickness = Math.min(style.scanlineThickness * effectScale, gap - 0.5);
        const ink = hexToRgba(style.scanlineColor, style.scanlineOpacity);
        layers.push(
            `repeating-linear-gradient(${style.scanlineAngle}deg, rgba(255,255,255,0) 0 ${gap - thickness}px, ${ink} ${gap - thickness}px ${gap}px)`,
        );
        sizes.push('100% 100%');
        repeats.push('repeat');
        positions.push('center');
    }
    const clippedFill = style.fillType === 'gradient' || style.effect === 'scanlines' || Boolean(style.texture);
    letter.classList.toggle('is-clipped-fill', clippedFill);
    if (clippedFill) {
        if (style.texture) {
            layers.push(`url("${resolveTextureLayer(letter, style)}")`);
            sizes.push('100% 100%');
            repeats.push('no-repeat');
            positions.push('center');
        }
        const fillLayer = style.fillType === 'gradient'
            ? gradientFillCss(style)
            : `linear-gradient(${style.fill}, ${style.fill})`;
        layers.push(fillLayer);
        sizes.push('220% 220%');
        repeats.push('no-repeat');
        positions.push(
            style.fillType === 'gradient'
                ? `${style.gradientX}% ${style.gradientY}%`
                : 'center',
        );
        letter.style.backgroundImage = layers.join(', ');
        letter.style.backgroundSize = sizes.join(', ');
        letter.style.backgroundRepeat = repeats.join(', ');
        letter.style.backgroundPosition = positions.join(', ');
        letter.style.backgroundBlendMode = [
            style.effect === 'scanlines' ? 'overlay' : '',
            style.texture ? style.textureBlend : '',
            'normal',
        ].filter(Boolean).join(', ');
        letter.style.color = 'transparent';
        letter.style.webkitTextFillColor = 'transparent';
    } else {
        letter.style.backgroundImage = '';
        letter.style.backgroundSize = '';
        letter.style.backgroundRepeat = '';
        letter.style.backgroundPosition = '';
        letter.style.backgroundBlendMode = '';
        letter.style.color = style.fill;
        letter.style.webkitTextFillColor = style.fill;
    }
}

/**
 * @param {HTMLElement} host
 * @param {string} displayName
 */
export function renderPlainHeroTitle(host, displayName) {
    if (!(host instanceof HTMLElement)) return;
    host.classList.remove('hero-signature', 'is-glitch', 'is-signature-pending');
    host.removeAttribute('aria-label');
    host.style.removeProperty('--glitch-offset');
    host.style.removeProperty('--glitch-split');
    host.style.removeProperty('--glitch-opacity');
    host.style.removeProperty('--glitch-cyan');
    host.style.removeProperty('--glitch-red');
    host.textContent = String(displayName || '');
}

/**
 * @param {HTMLElement} host
 */
function scheduleCavedPaint(host) {
    scheduleSignaturePaint(host);
}

/**
 * Paint letter textures, caves, stamp strokes, and mask cuts once per frame.
 * @param {HTMLElement} host
 */
function scheduleSignaturePaint(host) {
    if (!(host instanceof HTMLElement) || hostPaintFrames.has(host)) return;
    const frame = requestAnimationFrame(() => {
        hostPaintFrames.delete(host);
        if (host.isConnected && host.classList.contains('hero-signature')) {
            paintSignatureLayers(host);
        }
    });
    hostPaintFrames.set(host, frame);
}

/**
 * @param {HTMLElement} host
 */
function paintSignatureLayers(host) {
    const token = (hostCaveTokens.get(host) || 0) + 1;
    hostCaveTokens.set(host, token);
    refreshSignatureTextures(host);
    return paintSignatureLayersNow(host, token)
        .catch((err) => {
            console.warn('[gallery] Signature paint failed:', err);
        })
        .then(() => {
            if (host.isConnected && hostCaveTokens.get(host) === token) {
                host.classList.remove('is-signature-pending');
            }
            return token;
        });
}

/**
 * @param {HTMLElement} host
 * @param {number} token
 */
async function paintSignatureLayersNow(host, token) {
    await ensureSignaturePaintReady(host);
    if (token !== hostCaveTokens.get(host) || !host.isConnected) return;
    refreshSignatureTextures(host);
    await paintCavedLetters(host, token);
    if (token !== hostCaveTokens.get(host) || !host.isConnected) return;
    await paintPapyrusMasks(host, token);
    if (token !== hostCaveTokens.get(host) || !host.isConnected) return;
    paintMatchedStampStrokes(host);
    paintStampMasks(host);
    await paintMaskBorders(host);
}

/**
 * Repaint only the stamp knockout and cut border after a drag.
 * @param {HTMLElement} host
 */
function scheduleMaskPaint(host) {
    if (!(host instanceof HTMLElement) || hostPaintFrames.has(host) || hostMaskPaintFrames.has(host)) return;
    const frame = requestAnimationFrame(() => {
        hostMaskPaintFrames.delete(host);
        if (host.isConnected && host.classList.contains('hero-signature')) {
            paintStampMasks(host);
            paintMaskBorders(host);
        }
    });
    hostMaskPaintFrames.set(host, frame);
}

/**
 * Tear only the outer edges of each letter, like old paper.
 * @param {HTMLElement} host
 * @param {number} token
 */
async function paintPapyrusMasks(host, token) {
    const sizeScale = papyrusSizeScale(host);
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const letters = [...host.querySelectorAll('.hero-signature__letter')];
    const letterJobs = letters.map(async (letter, index) => {
        if (!(letter instanceof HTMLElement)) return null;
        const style = letterPaintStyles.get(letter);
        if (!style || style.effect !== 'papyrus') return null;
        if (letter.offsetWidth < 1 || letter.offsetHeight < 1) return null;
        const ink = await rasterizeLetterInk(letter, dpr, style.caving <= 0, sizeScale);
        if (!ink || token !== hostCaveTokens.get(host) || !letter.isConnected) return null;
        const shaped = style.caving > 0
            ? erodeAlphaMask(ink, Math.max(0.5, style.caving) * dpr)
            : ink;
        const torn = tearPapyrusEdges(shaped, style, papyrusSeed(`letter-${index}-${letter.textContent || ''}`), 1, dpr);
        return { letter, index, style, torn };
    });
    const letterMasks = await Promise.all(letterJobs);
    if (token !== hostCaveTokens.get(host) || !host.isConnected) return;
    for (const item of letterMasks) {
        if (!item) continue;
        const { letter, index, style, torn } = item;
        const mask = torn.toDataURL('image/png');
        letter.style.setProperty('-webkit-mask-image', `url("${mask}")`);
        letter.style.setProperty('mask-image', `url("${mask}")`);
        letter.style.setProperty('-webkit-mask-size', `${letter.offsetWidth}px ${letter.offsetHeight}px`);
        letter.style.setProperty('mask-size', `${letter.offsetWidth}px ${letter.offsetHeight}px`);
        letter.style.setProperty('-webkit-mask-position', '0 0');
        letter.style.setProperty('mask-position', '0 0');
        letter.style.setProperty('-webkit-mask-repeat', 'no-repeat');
        letter.style.setProperty('mask-repeat', 'no-repeat');
        if (style.caving > 0 && style.strokeWidth > 0) {
            const stroke = letter.parentElement?.querySelector('.hero-signature__cave-stroke');
            if (stroke instanceof HTMLElement) {
                const strokeInk = buildCavedStrokeLayer(torn, style.strokeWidth, '#ffffff', dpr);
                if (strokeInk) {
                    const tornStroke = tearPapyrusEdges(
                        strokeInk,
                        style,
                        papyrusSeed(`letter-stroke-${index}-${letter.textContent || ''}`),
                        1,
                        dpr,
                    );
                    const strokeMask = `url("${tornStroke.toDataURL('image/png')}")`;
                    stroke.style.setProperty('-webkit-mask-image', strokeMask);
                    stroke.style.setProperty('mask-image', strokeMask);
                    stroke.style.setProperty('-webkit-mask-size', '100% 100%');
                    stroke.style.setProperty('mask-size', '100% 100%');
                    stroke.style.setProperty('-webkit-mask-repeat', 'no-repeat');
                    stroke.style.setProperty('mask-repeat', 'no-repeat');
                }
            }
        }
    }
    const stamps = [...host.querySelectorAll('.hero-signature__stamp.is-matched')];
    for (const stamp of stamps) {
        if (!(stamp instanceof HTMLElement)) continue;
        const style = letterPaintStyles.get(stamp);
        const sig = hostStampSignatures.get(host);
        const stampData = sig?.stamps?.find((item) => item.id === stamp.dataset.stampId);
        if (!style || style.effect !== 'papyrus' || !stampData?.image) continue;
        if (stamp.offsetWidth < 1 || stamp.offsetHeight < 1) continue;
        const image = textureImages.get(stampData.image) || await loadTextureImage(stampData.image);
        if (!image?.naturalWidth || token !== hostCaveTokens.get(host) || !stamp.isConnected) continue;
        const ink = rasterizeStampInk(stamp, image, dpr, sizeScale);
        if (!ink) continue;
        const torn = tearPapyrusEdges(ink, style, papyrusSeed(`stamp-${stamp.dataset.stampId || ''}`), 1, dpr);
        const mask = `url("${torn.toDataURL('image/png')}")`;
        stamp.style.setProperty('-webkit-mask-image', mask);
        stamp.style.setProperty('mask-image', mask);
        stamp.style.setProperty('-webkit-mask-size', '100% 100%');
        stamp.style.setProperty('mask-size', '100% 100%');
        stamp.style.setProperty('-webkit-mask-position', '0 0');
        stamp.style.setProperty('mask-position', '0 0');
        stamp.style.setProperty('-webkit-mask-repeat', 'no-repeat');
        stamp.style.setProperty('mask-repeat', 'no-repeat');
        stamp.style.setProperty('-webkit-mask-composite', 'source-over');
        stamp.style.setProperty('mask-composite', 'add');
    }
}

/**
 * Draw a matched stamp into its box so the torn edge follows the stamp shape.
 * @param {HTMLElement} stamp
 * @param {HTMLImageElement} image
 * @param {number} dpr
 * @returns {HTMLCanvasElement | null}
 */
function rasterizeStampInk(stamp, image, dpr, sizeScale = 1) {
    const scale = Number.isFinite(sizeScale) && sizeScale > 0 ? sizeScale : 1;
    const cssW = Math.max(1, stamp.offsetWidth * scale);
    const cssH = Math.max(1, stamp.offsetHeight * scale);
    const fitted = fitStampImage(cssW, cssH, image);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(cssW * dpr));
    canvas.height = Math.max(1, Math.ceil(cssH * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.drawImage(
        image,
        (cssW - fitted.width) / 2,
        (cssH - fitted.height) / 2,
        fitted.width,
        fitted.height,
    );
    return canvas;
}

/**
 * Keep the letter fill solid and tear only the outer edge band.
 * @param {HTMLCanvasElement} ink
 * @param {import('./heroSignatureModel.js').HeroSignatureStyle} style
 * @param {number} seed
 * @param {number} effectScale
 * @param {number} dpr
 * @returns {HTMLCanvasElement}
 */
function tearPapyrusEdges(ink, style, seed, effectScale, dpr) {
    const depth = Math.max(1.5, (1.1 + style.papyrusRoughness * 0.85) * style.papyrusScale * effectScale) * dpr;
    const edge = document.createElement('canvas');
    edge.width = ink.width;
    edge.height = ink.height;
    const edgeCtx = edge.getContext('2d');
    const inkCtx = ink.getContext('2d');
    if (!edgeCtx || !inkCtx) return ink;
    const eroded = erodeAlphaMask(ink, depth);
    edgeCtx.drawImage(ink, 0, 0);
    edgeCtx.globalCompositeOperation = 'destination-out';
    edgeCtx.drawImage(eroded, 0, 0);

    const source = inkCtx.getImageData(0, 0, ink.width, ink.height);
    const band = edgeCtx.getImageData(0, 0, ink.width, ink.height);
    const torn = inkCtx.createImageData(ink.width, ink.height);
    const tearScale = Math.max(3, 7 * style.papyrusScale * effectScale) * dpr;
    const frayScale = Math.max(1.4, 2.4 * style.papyrusScale * effectScale) * dpr;
    const wear = 0.28 + style.papyrusWear * 0.5;
    const fray = style.papyrusFiber;
    for (let y = 0; y < ink.height; y += 1) {
        for (let x = 0; x < ink.width; x += 1) {
            const i = (y * ink.width + x) * 4;
            const alpha = source.data[i + 3];
            torn.data[i] = 255;
            torn.data[i + 1] = 255;
            torn.data[i + 2] = 255;
            if (alpha < 16) {
                torn.data[i + 3] = 0;
                continue;
            }
            if (band.data[i + 3] < 16) {
                torn.data[i + 3] = alpha;
                continue;
            }
            const tear = papyrusNoise(x, y, seed, tearScale);
            const fiber = papyrusNoise(x, y, seed + 19, frayScale);
            const edgeBias = band.data[i + 3] / 255;
            const cut = tear > 1 - wear * (0.45 + edgeBias * 0.55)
                || (fray > 0 && fiber > 1 - fray * 0.42 && edgeBias > 0.55);
            torn.data[i + 3] = cut ? 0 : alpha;
        }
    }
    const canvas = document.createElement('canvas');
    canvas.width = ink.width;
    canvas.height = ink.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return ink;
    ctx.putImageData(torn, 0, 0);
    return canvas;
}

/**
 * @param {number} x
 * @param {number} y
 * @param {number} seed
 * @param {number} scale
 * @returns {number}
 */
function papyrusNoise(x, y, seed, scale) {
    const sx = x / Math.max(1, scale);
    const sy = y / Math.max(1, scale);
    const x0 = Math.floor(sx);
    const y0 = Math.floor(sy);
    const fx = sx - x0;
    const fy = sy - y0;
    const n00 = papyrusHash(x0, y0, seed);
    const n10 = papyrusHash(x0 + 1, y0, seed);
    const n01 = papyrusHash(x0, y0 + 1, seed);
    const n11 = papyrusHash(x0 + 1, y0 + 1, seed);
    const nx0 = n00 + (n10 - n00) * fx;
    const nx1 = n01 + (n11 - n01) * fx;
    return nx0 + (nx1 - nx0) * fy;
}

/**
 * @param {number} x
 * @param {number} y
 * @param {number} seed
 * @returns {number}
 */
function papyrusHash(x, y, seed) {
    let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + seed;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/**
 * @param {string} text
 * @returns {number}
 */
function papyrusSeed(text) {
    let hash = 2166136261;
    for (let i = 0; i < text.length; i += 1) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

/**
 * Thin each letter with a transparent stroke, using the browser's own glyph.
 * @param {HTMLElement} host
 * @param {number} token
 */
async function paintCavedLetters(host, token) {
    host.querySelectorAll('.hero-signature__cave-stroke').forEach((stroke) => stroke.remove());
    const jobs = [];
    host.querySelectorAll('.hero-signature__letter').forEach((letter) => {
        if (!(letter instanceof HTMLElement)) return;
        const style = letterPaintStyles.get(letter);
        if (!style || style.caving <= 0) {
            clearCavedMask(letter);
            return;
        }
        jobs.push(applyCavedMask(letter, style, host, token));
    });
    await Promise.all(jobs);
}

/**
 * @param {HTMLElement} letter
 */
function clearCavedMask(letter) {
    letter.style.removeProperty('-webkit-mask-image');
    letter.style.removeProperty('mask-image');
    letter.style.removeProperty('-webkit-mask-size');
    letter.style.removeProperty('mask-size');
    letter.style.removeProperty('-webkit-mask-position');
    letter.style.removeProperty('mask-position');
    letter.style.removeProperty('-webkit-mask-repeat');
    letter.style.removeProperty('mask-repeat');
    letter.style.removeProperty('-webkit-mask-clip');
    letter.style.removeProperty('mask-clip');
}

/**
 * Punch a transparent stroke out of the live letter, the same way a stamp cuts it.
 * @param {HTMLElement} letter
 * @param {import('./heroSignatureModel.js').HeroSignatureStyle} style
 * @param {HTMLElement} host
 * @param {number} token
 */
async function applyCavedMask(letter, style, host, token) {
    if (letter.offsetWidth < 1 || letter.offsetHeight < 1) return;
    const effectScale = signatureEffectScale(host);
    const caving = style.caving * effectScale;
    const strokeWidth = style.strokeWidth * effectScale;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const ink = await rasterizeLetterInk(letter, dpr);
    if (!ink || token !== hostCaveTokens.get(host) || !letter.isConnected) return;
    const caved = erodeAlphaMask(ink, Math.max(0.5, caving) * dpr);
    const url = caved.toDataURL('image/png');
    letter.style.setProperty('-webkit-mask-image', `url("${url}")`);
    letter.style.setProperty('mask-image', `url("${url}")`);
    letter.style.setProperty('-webkit-mask-size', `${letter.offsetWidth}px ${letter.offsetHeight}px`);
    letter.style.setProperty('mask-size', `${letter.offsetWidth}px ${letter.offsetHeight}px`);
    letter.style.setProperty('-webkit-mask-position', '0 0');
    letter.style.setProperty('mask-position', '0 0');
    letter.style.setProperty('-webkit-mask-repeat', 'no-repeat');
    letter.style.setProperty('mask-repeat', 'no-repeat');
    letter.style.setProperty('-webkit-mask-clip', 'border-box');
    letter.style.setProperty('mask-clip', 'border-box');
    if (strokeWidth <= 0) return;
    const slot = letter.parentElement;
    if (!(slot instanceof HTMLElement)) return;
    const stroke = buildCavedStrokeLayer(caved, strokeWidth, style.strokeColor, dpr);
    if (!stroke) return;
    const layer = document.createElement('span');
    layer.className = 'hero-signature__cave-stroke';
    layer.style.width = `${letter.offsetWidth}px`;
    layer.style.height = `${letter.offsetHeight}px`;
    layer.style.left = `${letter.offsetLeft}px`;
    layer.style.top = `${letter.offsetTop}px`;
    layer.style.backgroundImage = `url("${stroke.toDataURL('image/png')}")`;
    layer.style.backgroundSize = '100% 100%';
    layer.style.backgroundRepeat = 'no-repeat';
    slot.insertBefore(layer, letter);
}

/**
 * Rasterize one letter with the same font and box the page is already painting.
 * @param {HTMLElement} letter
 * @param {number} dpr
 * @returns {Promise<HTMLCanvasElement | null>}
 */
async function rasterizeLetterInk(letter, dpr, includeStroke = false, sizeScale = 1) {
    const scale = Number.isFinite(sizeScale) && sizeScale > 0 ? sizeScale : 1;
    const cssW = Math.max(1, letter.offsetWidth * scale);
    const cssH = Math.max(1, letter.offsetHeight * scale);
    const cs = getComputedStyle(letter);
    const strokeWidth = includeStroke ? scaleCssPx(cs.getPropertyValue('-webkit-text-stroke-width'), scale) : '0px';
    const key = [
        letter.textContent,
        cssW,
        cssH,
        cs.fontSize,
        cs.fontFamily,
        cs.fontStyle,
        cs.fontWeight,
        cs.lineHeight,
        cs.paddingTop,
        cs.paddingRight,
        cs.paddingBottom,
        cs.paddingLeft,
        cs.textTransform,
        strokeWidth,
        dpr,
        scale,
    ].join('|');
    const cached = letterInkCanvases.get(key);
    if (cached) return cached;
    const clone = letter.cloneNode(true);
    if (!(clone instanceof HTMLElement)) return null;
    for (const prop of WORD_INK_STYLE_PROPS) {
        clone.style.setProperty(prop, cs.getPropertyValue(prop));
    }
    if (scale !== 1) {
        clone.style.fontSize = scaleCssPx(cs.fontSize, scale);
        clone.style.lineHeight = scaleCssPx(cs.lineHeight, scale);
        clone.style.letterSpacing = scaleCssPx(cs.letterSpacing, scale);
        clone.style.paddingTop = scaleCssPx(cs.paddingTop, scale);
        clone.style.paddingRight = scaleCssPx(cs.paddingRight, scale);
        clone.style.paddingBottom = scaleCssPx(cs.paddingBottom, scale);
        clone.style.paddingLeft = scaleCssPx(cs.paddingLeft, scale);
    }
    clone.style.position = 'absolute';
    clone.style.left = '0';
    clone.style.top = '0';
    clone.style.margin = '0';
    clone.style.width = `${cssW}px`;
    clone.style.height = `${cssH}px`;
    clone.style.background = 'none';
    clone.style.color = '#fff';
    clone.style.setProperty('-webkit-text-fill-color', '#fff');
    if (includeStroke && parseFloat(strokeWidth) > 0) {
        clone.style.setProperty('-webkit-text-stroke', `${strokeWidth} #fff`);
    } else {
        clone.style.setProperty('-webkit-text-stroke', '0 transparent');
    }
    clone.style.setProperty('-webkit-background-clip', 'border-box');
    clone.style.setProperty('background-clip', 'border-box');
    clone.style.setProperty('-webkit-mask-image', 'none');
    clone.style.setProperty('mask-image', 'none');
    const font = await loadSignatureFontDataUrl();
    const wrapper = `<div xmlns="http://www.w3.org/1999/xhtml" style="position:relative;width:${cssW}px;height:${cssH}px;overflow:visible;">${clone.outerHTML}</div>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${cssW}" height="${cssH}"><foreignObject width="${cssW}" height="${cssH}"><div xmlns="http://www.w3.org/1999/xhtml"><style>@font-face{font-family:'BigNoodleToo';src:url('${font}') format('truetype');font-style:oblique;}</style>${wrapper}</div></foreignObject></svg>`;
    const image = await loadSvgImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    if (!image?.naturalWidth) return null;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(cssW * dpr));
    canvas.height = Math.max(1, Math.ceil(cssH * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.drawImage(image, 0, 0, cssW, cssH);
    if (!canvasHasInk(canvas)) return null;
    if (letterInkCanvases.size > 48) letterInkCanvases.clear();
    letterInkCanvases.set(key, canvas);
    return canvas;
}

/**
 * Keep the inside of a letter and remove a stroke-width band from its edge.
 * @param {HTMLCanvasElement} source
 * @param {number} radius
 * @returns {HTMLCanvasElement}
 */
function erodeAlphaMask(source, radius) {
    const canvas = document.createElement('canvas');
    canvas.width = source.width;
    canvas.height = source.height;
    const ctx = canvas.getContext('2d');
    if (!ctx || radius <= 0) {
        ctx?.drawImage(source, 0, 0);
        return canvas;
    }
    ctx.drawImage(source, 0, 0);
    const steps = Math.max(24, Math.ceil(radius * 10));
    ctx.globalCompositeOperation = 'destination-in';
    for (let i = 0; i < steps; i += 1) {
        const angle = (i / steps) * Math.PI * 2;
        ctx.drawImage(source, Math.cos(angle) * radius, Math.sin(angle) * radius);
    }
    ctx.globalCompositeOperation = 'source-over';
    return canvas;
}

/**
 * @param {HTMLElement} letter
 * @param {CSSStyleDeclaration} cs
 * @returns {{ text: string, textNode: Text | null }}
 */
function paintedLetterText(letter, cs) {
    const textNode = Array.from(letter.childNodes).find((node) => node.nodeType === Node.TEXT_NODE);
    let text = textNode instanceof Text ? String(textNode.nodeValue || '') : '';
    if (cs.textTransform === 'uppercase') text = text.toUpperCase();
    else if (cs.textTransform === 'lowercase') text = text.toLowerCase();
    else if (cs.textTransform === 'capitalize') {
        text = text.replace(/\b\w/g, (ch) => ch.toUpperCase());
    }
    return { text, textNode: textNode instanceof Text ? textNode : null };
}

/**
 * @param {CSSStyleDeclaration} cs
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} pad
 * @param {number} fontSize
 * @returns {{ x: number, y: number }}
 */
function letterTextOrigin(cs, ctx, text, pad, fontSize) {
    const padLeft = parseFloat(cs.paddingLeft) || 0;
    const padTop = parseFloat(cs.paddingTop) || 0;
    const lineHeight = cs.lineHeight === 'normal' ? fontSize * 1.2 : parseFloat(cs.lineHeight);
    const usedLineHeight = Number.isFinite(lineHeight) ? lineHeight : fontSize * 1.2;
    const metrics = ctx.measureText(text);
    const ascent = metrics.fontBoundingBoxAscent || fontSize * 0.8;
    return {
        x: pad + padLeft,
        y: pad + padTop + Math.max(0, (usedLineHeight - fontSize) / 2) + ascent,
    };
}

/**
 * @returns {number}
 */
function viewScale() {
    const raw = Number.parseFloat(
        getComputedStyle(document.body).getPropertyValue('--desktop-scale'),
    );
    if (Number.isFinite(raw) && raw > 0) return raw;
    const rect = document.body.getBoundingClientRect();
    return rect.width / Math.max(document.body.offsetWidth, 1) || 1;
}

/**
 * Shift the mask glyph so it sits on the CSS letter without a pixel scan.
 * @param {HTMLElement} letter
 * @param {Text | null} textNode
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} x
 * @param {number} y
 * @param {number} pad
 * @returns {{ x: number, y: number }}
 */
function alignMaskToCssInk(letter, textNode, ctx, text, x, y, pad) {
    if (!textNode) return { x, y };
    const slot = letter.closest('.hero-signature__slot');
    const savedTransform = slot instanceof HTMLElement ? slot.style.transform : '';
    if (slot instanceof HTMLElement) slot.style.transform = 'none';
    const range = document.createRange();
    range.selectNodeContents(textNode);
    const ink = range.getBoundingClientRect();
    const box = letter.getBoundingClientRect();
    if (slot instanceof HTMLElement) slot.style.transform = savedTransform;
    if (ink.width < 1 || ink.height < 1) return { x, y };
    const scale = viewScale();
    const metrics = ctx.measureText(text);
    const maskLeft = x - (metrics.actualBoundingBoxLeft || 0);
    const maskTop = y - (metrics.actualBoundingBoxAscent || 0);
    return {
        x: x + (((ink.left - box.left) / scale) + pad - maskLeft),
        y: y + (((ink.top - box.top) / scale) + pad - maskTop),
    };
}

/**
 * @param {HTMLElement} letter
 * @param {import('./heroSignatureModel.js').HeroSignatureStyle} style
 * @returns {string}
 */
function resolveTextureLayer(letter, style) {
    const image = textureImages.get(style.texture);
    const wordPaint = resolveWordTexturePaint(letter, style);
    if (image?.complete && image.naturalWidth) {
        if (wordPaint.width > 0 && wordPaint.height > 0 && letter.offsetWidth > 0 && letter.offsetHeight > 0) {
            return buildLetterTextureSliceUrl(image, style, letter, wordPaint);
        }
        queueTextureLayoutRefresh(letter);
        return style.texture;
    }
    void loadTextureImage(style.texture).then((loaded) => {
        if (!loaded.naturalWidth) return;
        const host = letter.closest('.hero-signature');
        if (host instanceof HTMLElement) scheduleSignaturePaint(host);
    });
    return style.texture;
}

/**
 * @param {HTMLElement} letter
 * @param {import('./heroSignatureModel.js').HeroSignatureStyle} style
 * @returns {{ width: number, height: number, offsetX: number, offsetY: number, unitScale: number }}
 */
function resolveWordTexturePaint(letter, style) {
    const word = letter.closest('.hero-signature__word, .hero-signature__ghost, .hero-signature__phantom')
        || letter.closest('.hero-signature');
    const host = letter.closest('.hero-signature');
    let width = word instanceof HTMLElement ? word.offsetWidth : letter.offsetWidth;
    let height = word instanceof HTMLElement ? word.offsetHeight : letter.offsetHeight;
    const offset = word instanceof HTMLElement
        ? layoutOffsetWithin(letter, word)
        : { x: 0, y: 0 };
    if (word instanceof HTMLElement) {
        word.querySelectorAll('.hero-signature__letter, .hero-signature__stamp').forEach((node) => {
            if (!(node instanceof HTMLElement)) return;
            const letterOffset = layoutOffsetWithin(node, word);
            width = Math.max(width, letterOffset.x + node.offsetWidth);
            height = Math.max(height, letterOffset.y + node.offsetHeight);
        });
    }
    return {
        width,
        height,
        offsetX: offset.x,
        offsetY: offset.y,
        unitScale: textureUnitScale(host instanceof HTMLElement ? host : letter),
    };
}

/**
 * Layout offset of a letter inside its word, ignoring CSS transforms.
 * @param {HTMLElement} letter
 * @param {HTMLElement} word
 * @returns {{ x: number, y: number }}
 */
function layoutOffsetWithin(letter, word) {
    if (letter.offsetParent === word || letter.parentElement === word) {
        return { x: letter.offsetLeft, y: letter.offsetTop };
    }
    let x = 0;
    let y = 0;
    let node = letter;
    while (node && node !== word) {
        x += node.offsetLeft;
        y += node.offsetTop;
        node = node.parentElement;
    }
    return { x, y };
}

/**
 * @param {HTMLElement} host
 */
function refreshSignatureTextures(host) {
    host.querySelectorAll('.hero-signature__letter').forEach((letter) => {
        if (!(letter instanceof HTMLElement)) return;
        const style = letterPaintStyles.get(letter);
        if (style) applyLetterStyle(letter, style);
    });
    host.querySelectorAll('.hero-signature__stamp.is-matched').forEach((stamp) => {
        if (!(stamp instanceof HTMLElement)) return;
        const style = letterPaintStyles.get(stamp);
        const imageSrc = stampImageSources.get(stamp) || '';
        if (style && imageSrc) applyMatchedStampStyle(stamp, style, imageSrc);
    });
}

/**
 * Reapply stamp knockout masks after a stamp is dragged.
 * @param {HTMLElement} host
 */
export function refreshHeroSignatureStampMasks(host) {
    if (!(host instanceof HTMLElement)) return;
    scheduleMaskPaint(host);
}

/**
 * @param {HTMLElement} host
 * @param {import('./heroSignatureModel.js').HeroSignature} sig
 * @param {{ stampsEditable?: boolean, selectedStampId?: string }} [options]
 */
function paintSignatureStamps(host, sig, options = {}) {
    host.querySelectorAll('.hero-signature__stamp, .hero-signature__stamp-stroke, .hero-signature__stamp-mask, .hero-signature__mask-border, .hero-signature__stamp-layer').forEach((stamp) => stamp.remove());
    const word = host.querySelector('.hero-signature__word');
    const behindLayer = document.createElement('span');
    behindLayer.className = 'hero-signature__stamp-layer is-behind';
    const frontLayer = document.createElement('span');
    frontLayer.className = 'hero-signature__stamp-layer';
    if (word) host.insertBefore(behindLayer, word);
    else host.appendChild(behindLayer);
    host.appendChild(frontLayer);
    for (const stamp of sig.stamps || []) {
        const el = document.createElement('span');
        el.className = 'hero-signature__stamp';
        if (stamp.behindText) el.classList.add('is-behind');
        el.dataset.stampId = stamp.id;
        el.style.left = `${stamp.x}%`;
        el.style.top = `${stamp.y}%`;
        el.style.setProperty('--stamp-size', String(stamp.size));
        el.style.transform = `translate(-50%, -50%) rotate(${stamp.rotate}deg)`;
        el.style.zIndex = stamp.behindText ? '0' : '5';
        el.setAttribute('aria-label', stamp.name);
        if (options.stampsEditable) {
            el.classList.add('is-editable');
            el.tabIndex = 0;
        }
        if (options.selectedStampId === stamp.id) el.classList.add('is-selected');
        stampImageSources.set(el, stamp.image);
        el.style.setProperty('--stamp-image', `url("${stamp.image}")`);
        if (stamp.matchToText) {
            el.classList.add('is-matched');
            applyMatchedStampStyle(el, resolveHeroSignatureStampStyle(sig, stamp.id), stamp.image);
        } else {
            el.style.backgroundImage = `url("${stamp.image}")`;
        }
        (stamp.behindText ? behindLayer : frontLayer).appendChild(el);
        sizeStampFromImage(el, stamp.image);
        if (options.stampsEditable && stamp.maskBorder && !stamp.maskApplied) {
            host.appendChild(createStampMaskClone(stamp, options.selectedStampId === stamp.id));
        }
    }
}

/**
 * @param {import('./heroSignatureModel.js').HeroSignatureStamp} stamp
 * @param {boolean} selected
 * @returns {HTMLElement}
 */
function createStampMaskClone(stamp, selected) {
    const el = document.createElement('span');
    el.className = 'hero-signature__stamp-mask is-editable';
    if (selected) el.classList.add('is-selected');
    el.dataset.stampMaskId = stamp.id;
    el.style.left = `${stamp.x + stamp.maskOffsetX}%`;
    el.style.top = `${stamp.y + stamp.maskOffsetY}%`;
    el.style.setProperty('--stamp-size', String(stamp.maskSize));
    el.style.setProperty('--mask-scale-x', String(stamp.maskScaleX));
    el.style.setProperty('--mask-scale-y', String(stamp.maskScaleY));
    el.style.transform = `translate(-50%, -50%) rotate(${stamp.maskRotate}deg)`;
    el.style.setProperty('--stamp-image', `url("${stamp.image}")`);
    el.setAttribute('aria-label', `${stamp.name} mask`);
    sizeStampFromImage(el, stamp.image);
    return el;
}

/**
 * @param {HTMLElement} stamp
 * @param {string} image
 */
function sizeStampFromImage(stamp, image) {
    const applySize = (width, height) => {
        if (width > 0 && height > 0) {
            stamp.style.aspectRatio = `${width} / ${height}`;
            stamp.style.setProperty('--stamp-aspect', String(width / height));
        }
    };
    const known = stampImageSize(image);
    if (known) applySize(known.width, known.height);
    const cached = textureImages.get(image);
    if (cached?.complete && cached.naturalWidth) {
        applySize(cached.naturalWidth, cached.naturalHeight);
        return;
    }
    void loadTextureImage(image).then((loaded) => {
        if (!loaded.naturalWidth || !stamp.isConnected) return;
        applySize(loaded.naturalWidth, loaded.naturalHeight);
        const host = stamp.closest('.hero-signature');
        if (host instanceof HTMLElement) scheduleSignaturePaint(host);
    });
}

/**
 * Read stamp pixel size before the image finishes decoding, so the first
 * paint already uses the image proportions.
 * @param {string} src
 * @returns {{ width: number, height: number } | null}
 */
function stampImageSize(src) {
    const cached = textureImages.get(src);
    if (cached?.naturalWidth && cached.naturalHeight) {
        return { width: cached.naturalWidth, height: cached.naturalHeight };
    }
    const comma = src.indexOf(',');
    if (!src.startsWith('data:image/') || comma < 0) return null;
    try {
        const binary = atob(src.slice(comma + 1, comma + 1 + 128));
        const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
        if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes.length >= 24) {
            const width = (bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19];
            const height = (bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23];
            if (width > 0 && height > 0) return { width, height };
        }
        if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes.length >= 10) {
            const width = bytes[6] | (bytes[7] << 8);
            const height = bytes[8] | (bytes[9] << 8);
            if (width > 0 && height > 0) return { width, height };
        }
    } catch {
        return null;
    }
    return null;
}

/**
 * Build a compact alpha mask from the stamp art.
 * Transparent pixels stay empty, and near-black pixels such as this
 * stamp's black hole are treated as empty so the fill follows the glow.
 * @param {string} src
 * @returns {Promise<string>}
 */
async function buildStampMatchMask(src) {
    const cached = stampMatchMasks.get(src);
    if (cached) return cached;
    const pending = stampMatchMaskJobs.get(src);
    if (pending) return pending;
    const job = buildStampMatchMaskNow(src);
    stampMatchMaskJobs.set(src, job);
    try {
        return await job;
    } finally {
        stampMatchMaskJobs.delete(src);
    }
}

/**
 * @param {string} src
 * @returns {Promise<string>}
 */
async function buildStampMatchMaskNow(src) {
    const image = await loadTextureImage(src);
    if (!image?.naturalWidth || !image.naturalHeight) return '';
    const maxSide = 640;
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return '';
    ctx.drawImage(image, 0, 0, width, height);
    const pixels = ctx.getImageData(0, 0, width, height);
    const data = pixels.data;
    for (let i = 0; i < data.length; i += 4) {
        const alpha = data[i + 3];
        const ink = Math.max(data[i], data[i + 1], data[i + 2]);
        const nextAlpha = alpha < 8 || ink < 18 ? 0 : Math.round(alpha * (ink / 255));
        data[i] = 255;
        data[i + 1] = 255;
        data[i + 2] = 255;
        data[i + 3] = nextAlpha;
    }
    ctx.putImageData(pixels, 0, 0);
    const url = canvas.toDataURL('image/png');
    if (stampMatchMasks.size > 32) stampMatchMasks.clear();
    stampMatchMasks.set(src, url);
    return url;
}

/**
 * @param {HTMLElement} stamp
 * @param {string} maskUrl
 */
function applyStampMatchMask(stamp, maskUrl) {
    const mask = maskUrl ? `url("${maskUrl}")` : 'none';
    stamp.style.setProperty('-webkit-mask-image', mask);
    stamp.style.setProperty('mask-image', mask);
    stamp.style.setProperty('-webkit-mask-size', 'contain');
    stamp.style.setProperty('mask-size', 'contain');
    stamp.style.setProperty('-webkit-mask-repeat', 'no-repeat');
    stamp.style.setProperty('mask-repeat', 'no-repeat');
    stamp.style.setProperty('-webkit-mask-position', 'center');
    stamp.style.setProperty('mask-position', 'center');
    stamp.style.setProperty('mask-mode', 'alpha');
    stamp.style.setProperty('-webkit-mask-composite', 'source-over');
    stamp.style.setProperty('mask-composite', 'add');
}

/**
 * @param {HTMLElement} stamp
 * @param {import('./heroSignatureModel.js').HeroSignatureStyle} style
 * @param {string} imageSrc
 */
function applyMatchedStampStyle(stamp, style, imageSrc) {
    letterPaintStyles.set(stamp, style);
    stampImageSources.set(stamp, imageSrc);
    const cachedMask = stampMatchMasks.get(imageSrc) || '';
    applyStampMatchMask(stamp, cachedMask);
    if (!cachedMask) {
        stamp.style.backgroundImage = 'none';
        void buildStampMatchMask(imageSrc).then((maskUrl) => {
            if (!maskUrl || !stamp.isConnected || stampImageSources.get(stamp) !== imageSrc) return;
            const nextStyle = letterPaintStyles.get(stamp);
            if (nextStyle) applyMatchedStampStyle(stamp, nextStyle, imageSrc);
            const host = stamp.closest('.hero-signature');
            if (host instanceof HTMLElement) scheduleSignaturePaint(host);
        });
        return;
    }
    const layers = [];
    const sizes = [];
    const repeats = [];
    const positions = [];
    if (style.effect === 'scanlines') {
        const effectScale = signatureEffectScale(stamp.closest('.hero-signature'));
        const gap = Math.max(style.scanlineGap * effectScale, style.scanlineThickness * effectScale + 1);
        const thickness = Math.min(style.scanlineThickness * effectScale, gap - 0.5);
        const ink = hexToRgba(style.scanlineColor, style.scanlineOpacity);
        layers.push(
            `repeating-linear-gradient(${style.scanlineAngle}deg, rgba(255,255,255,0) 0 ${gap - thickness}px, ${ink} ${gap - thickness}px ${gap}px)`,
        );
        sizes.push('100% 100%');
        repeats.push('repeat');
        positions.push('center');
    }
    if (style.texture) {
        layers.push(`url("${resolveTextureLayer(stamp, style)}")`);
        sizes.push('100% 100%');
        repeats.push('no-repeat');
        positions.push('center');
    }
    const fillLayer = style.fillType === 'gradient'
        ? gradientFillCss(style)
        : `linear-gradient(${style.fill}, ${style.fill})`;
    layers.push(fillLayer);
    sizes.push(style.fillType === 'gradient' ? '220% 220%' : '100% 100%');
    repeats.push('no-repeat');
    positions.push(
        style.fillType === 'gradient'
            ? `${style.gradientX}% ${style.gradientY}%`
            : 'center',
    );
    stamp.style.backgroundImage = layers.join(', ');
    stamp.style.backgroundSize = sizes.join(', ');
    stamp.style.backgroundRepeat = repeats.join(', ');
    stamp.style.backgroundPosition = positions.join(', ');
    stamp.style.backgroundBlendMode = [
        style.effect === 'scanlines' ? 'overlay' : '',
        style.texture ? style.textureBlend : '',
        'normal',
    ].filter(Boolean).join(', ');
    stamp.style.filter = '';
}

/**
 * Draw letter-style strokes behind matched stamps, following the stamp silhouette.
 * @param {HTMLElement} host
 */
function paintMatchedStampStrokes(host) {
    host.querySelectorAll('.hero-signature__stamp-stroke').forEach((stroke) => stroke.remove());
    const sig = hostStampSignatures.get(host);
    if (!sig) return;
    for (const stamp of sig.stamps || []) {
        if (!stamp.matchToText) continue;
        const style = resolveHeroSignatureStampStyle(sig, stamp.id);
        const strokeWidth = style.strokeWidth * signatureEffectScale(host);
        if (strokeWidth <= 0) continue;
        const stampEl = host.querySelector(`[data-stamp-id="${stamp.id}"]`);
        const image = textureImages.get(stamp.image);
        if (!(stampEl instanceof HTMLElement) || !image?.naturalWidth) {
            if (stamp.image) {
                void loadTextureImage(stamp.image).then((loaded) => {
                    if (!loaded.naturalWidth || !host.isConnected) return;
                    scheduleSignaturePaint(host);
                });
            }
            continue;
        }
        if (stampEl.offsetWidth < 1 || stampEl.offsetHeight < 1) continue;
        const fitted = fitStampImage(stampEl.offsetWidth, stampEl.offsetHeight, image);
        const radius = Math.max(0.5, strokeWidth / 2);
        const cacheKey = [
            stamp.image.length,
            stamp.image.slice(-48),
            fitted.width,
            fitted.height,
            stamp.rotate,
            radius,
        ].join('|');
        let cached = stampStrokeUrls.get(cacheKey) || '';
        if (!cached) {
            const ring = buildStampStrokeRing(
                image,
                fitted.width,
                fitted.height,
                stamp.rotate,
                radius,
            );
            if (!ring) continue;
            cached = `${ring.width}x${ring.height}|${ring.toDataURL('image/png')}`;
            if (stampStrokeUrls.size > 48) stampStrokeUrls.clear();
            stampStrokeUrls.set(cacheKey, cached);
        }
        const split = cached.indexOf('|');
        if (split < 0) continue;
        const size = cached.slice(0, split).split('x');
        const ringW = Number(size[0]) || 0;
        const ringH = Number(size[1]) || 0;
        const maskUrl = cached.slice(split + 1);
        if (ringW < 1 || ringH < 1 || !maskUrl) continue;
        const stroke = document.createElement('span');
        stroke.className = 'hero-signature__stamp-stroke';
        if (stamp.behindText) {
            stroke.classList.add('is-behind');
            stroke.style.zIndex = '0';
        }
        stroke.dataset.stampStrokeId = stamp.id;
        stroke.style.left = stampEl.style.left || `${stamp.x}%`;
        stroke.style.top = stampEl.style.top || `${stamp.y}%`;
        stroke.style.width = `${ringW}px`;
        stroke.style.height = `${ringH}px`;
        stroke.style.background = style.strokeColor;
        const mask = `url("${maskUrl}")`;
        stroke.style.setProperty('-webkit-mask-image', mask);
        stroke.style.setProperty('mask-image', mask);
        stroke.style.setProperty('-webkit-mask-size', '100% 100%');
        stroke.style.setProperty('mask-size', '100% 100%');
        (stampEl.parentElement || host).insertBefore(stroke, stampEl);
    }
}

/**
 * Border the applied mask so the cut edge keeps the matching stroke.
 * @param {HTMLElement} host
 */
function paintMaskBorders(host) {
    host.querySelectorAll('.hero-signature__mask-border').forEach((border) => border.remove());
    const token = (hostMaskBorderTokens.get(host) || 0) + 1;
    hostMaskBorderTokens.set(host, token);
    return paintMaskBordersNow(host, token);
}

/**
 * Stroke the remaining letter along the cut, and leave the punched stroke open.
 * @param {HTMLElement} host
 * @param {number} token
 */
async function paintMaskBordersNow(host, token) {
    const sig = hostStampSignatures.get(host);
    if (!sig) return;
    const word = host.querySelector('.hero-signature__word');
    if (!(word instanceof HTMLElement) || word.offsetWidth < 1 || word.offsetHeight < 1) return;
    const masking = (sig.stamps || []).filter((stamp) => stamp.maskBorder && stamp.maskApplied);
    if (!masking.length) return;
    const pending = masking.some((stamp) => !textureImages.get(stamp.image)?.naturalWidth);
    if (pending) {
        masking.forEach((stamp) => {
            if (!stamp.image) return;
            void loadTextureImage(stamp.image).then((loaded) => {
                if (!loaded.naturalWidth || !host.isConnected) return;
                scheduleSignaturePaint(host);
            });
        });
        return;
    }
    const fontSize = parseFloat(getComputedStyle(host).fontSize) || 64;
    const pad = Math.ceil(Math.max(
        ...masking.map((stamp) => stamp.maskSize * Math.max(stamp.maskScaleX, stamp.maskScaleY) * fontSize),
        fontSize,
    ) + 32);
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const inkKey = wordInkCacheKey(host, word, pad, dpr);
    const cachedInk = hostWordInkCache.get(host);
    const letterInk = cachedInk?.key === inkKey
        ? cachedInk.canvas
        : await rasterizeWordInk(word, pad, dpr);
    if (letterInk && cachedInk?.key !== inkKey) hostWordInkCache.set(host, { key: inkKey, canvas: letterInk });
    if (!letterInk || token !== hostMaskBorderTokens.get(host) || !host.isConnected) return;
    for (const stamp of masking) {
        const style = stamp.matchToText
            ? resolveHeroSignatureStampStyle(sig, stamp.id)
            : resolveHeroSignatureLetterStyle(sig, 0);
        const strokeWidth = style.strokeWidth * signatureEffectScale(host);
        if (strokeWidth <= 0) continue;
        const silhouette = buildMaskSilhouette(host, word, stamp, pad, dpr);
        if (!silhouette) continue;
        const remaining = document.createElement('canvas');
        remaining.width = letterInk.width;
        remaining.height = letterInk.height;
        const remainingCtx = remaining.getContext('2d');
        if (!remainingCtx) continue;
        remainingCtx.drawImage(letterInk, 0, 0);
        remainingCtx.globalCompositeOperation = 'destination-out';
        remainingCtx.drawImage(silhouette, 0, 0);
        const nearCut = dilateAlphaMask(silhouette, Math.max(1, strokeWidth) * dpr);
        const outline = document.createElement('canvas');
        outline.width = letterInk.width;
        outline.height = letterInk.height;
        const outlineCtx = outline.getContext('2d');
        if (!outlineCtx) continue;
        outlineCtx.drawImage(remaining, 0, 0);
        outlineCtx.globalCompositeOperation = 'destination-in';
        outlineCtx.drawImage(nearCut, 0, 0);
        outlineCtx.globalCompositeOperation = 'destination-out';
        outlineCtx.drawImage(silhouette, 0, 0);
        outlineCtx.globalCompositeOperation = 'source-over';
        const cssW = word.offsetWidth + pad * 2;
        const cssH = word.offsetHeight + pad * 2;
        const scale = viewScale();
        const hostBox = host.getBoundingClientRect();
        const wordBox = word.getBoundingClientRect();
        const border = document.createElement('span');
        border.className = 'hero-signature__mask-border';
        border.dataset.maskBorderId = stamp.id;
        border.style.left = `${(wordBox.left - hostBox.left) / scale - pad}px`;
        border.style.top = `${(wordBox.top - hostBox.top) / scale - pad}px`;
        border.style.width = `${cssW}px`;
        border.style.height = `${cssH}px`;
        border.style.transform = 'none';
        border.style.backgroundColor = style.strokeColor;
        border.style.backgroundImage = 'none';
        const mask = `url("${outline.toDataURL('image/png')}")`;
        border.style.setProperty('-webkit-mask-image', mask);
        border.style.setProperty('mask-image', mask);
        border.style.setProperty('-webkit-mask-position', '0 0');
        border.style.setProperty('mask-position', '0 0');
        border.style.setProperty('-webkit-mask-size', '100% 100%');
        border.style.setProperty('mask-size', '100% 100%');
        host.appendChild(border);
    }
}

/**
 * Cache key for the uncut letter raster used by mask borders.
 * @param {HTMLElement} host
 * @param {HTMLElement} word
 * @param {number} pad
 * @param {number} dpr
 * @returns {string}
 */
function wordInkCacheKey(host, word, pad, dpr) {
    const letters = [...word.querySelectorAll('.hero-signature__letter')].map((letter) => {
        if (!(letter instanceof HTMLElement)) return '';
        const slot = letter.parentElement;
        const cs = getComputedStyle(letter);
        return [
            letter.textContent,
            letter.offsetWidth,
            letter.offsetHeight,
            cs.fontSize,
            cs.webkitTextStrokeWidth,
            slot instanceof HTMLElement ? slot.style.transform : '',
        ].join(':');
    });
    return [
        word.offsetWidth,
        word.offsetHeight,
        word.style.padding,
        pad,
        dpr,
        getComputedStyle(host).fontSize,
        letters.join('|'),
    ].join('/');
}

const WORD_INK_STYLE_PROPS = [
    'display', 'position', 'box-sizing', 'overflow',
    'font-family', 'font-size', 'font-style', 'font-weight',
    'line-height', 'letter-spacing', 'text-transform',
    'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'transform', 'transform-origin',
    'width', 'height', 'color', 'paint-order', 'white-space',
    '-webkit-text-stroke-width', '-webkit-text-stroke-color',
];

/**
 * Rasterize the uncut letters with the browser's own text rendering.
 * @param {HTMLElement} word
 * @param {number} pad
 * @param {number} dpr
 * @returns {Promise<HTMLCanvasElement | null>}
 */
async function rasterizeWordInk(word, pad, dpr) {
    const cssW = Math.max(1, word.offsetWidth + pad * 2);
    const cssH = Math.max(1, word.offsetHeight + pad * 2);
    const clone = word.cloneNode(true);
    if (!(clone instanceof HTMLElement)) return null;
    const sourceNodes = [word, ...word.querySelectorAll('*')];
    const cloneNodes = [clone, ...clone.querySelectorAll('*')];
    sourceNodes.forEach((node, index) => {
        const target = cloneNodes[index];
        if (!(node instanceof HTMLElement) || !(target instanceof HTMLElement)) return;
        const cs = getComputedStyle(node);
        for (const prop of WORD_INK_STYLE_PROPS) {
            target.style.setProperty(prop, cs.getPropertyValue(prop));
        }
        target.style.setProperty('-webkit-mask-image', 'none');
        target.style.setProperty('mask-image', 'none');
        if (node.classList.contains('hero-signature__letter')) {
            const strokeWidth = cs.getPropertyValue('-webkit-text-stroke-width');
            target.style.background = 'none';
            target.style.color = '#fff';
            target.style.setProperty('-webkit-text-fill-color', '#fff');
            target.style.setProperty('-webkit-background-clip', 'border-box');
            target.style.setProperty('background-clip', 'border-box');
            if (parseFloat(strokeWidth) > 0) {
                target.style.setProperty('-webkit-text-stroke', `${strokeWidth} #fff`);
            }
        }
    });
    clone.style.margin = '0';
    clone.style.position = 'absolute';
    clone.style.left = `${pad}px`;
    clone.style.top = `${pad}px`;
    const font = await loadSignatureFontDataUrl();
    const wrapper = `<div xmlns="http://www.w3.org/1999/xhtml" style="position:relative;width:${cssW}px;height:${cssH}px;overflow:visible;">${clone.outerHTML}</div>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${cssW}" height="${cssH}"><foreignObject width="${cssW}" height="${cssH}"><div xmlns="http://www.w3.org/1999/xhtml"><style>@font-face{font-family:'BigNoodleToo';src:url('${font}') format('truetype');font-style:oblique;}</style>${wrapper}</div></foreignObject></svg>`;
    const image = await loadSvgImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    if (!image?.naturalWidth) return null;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(cssW * dpr));
    canvas.height = Math.max(1, Math.ceil(cssH * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.drawImage(image, 0, 0, cssW, cssH);
    return canvasHasInk(canvas) ? canvas : null;
}

/**
 * @returns {Promise<string>}
 */
/**
 * @param {string} src
 * @returns {Promise<HTMLImageElement | null>}
 */
function loadSvgImage(src) {
    return new Promise((resolve) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => resolve(null);
        image.src = src;
    });
}

/**
 * Load the signature font, textures, and stamp images before the first paint.
 * @param {HTMLElement} host
 * @returns {Promise<void>}
 */
async function ensureSignaturePaintReady(host) {
    try {
        await loadSignatureFontDataUrl();
    } catch (err) {
        signatureFontDataUrl = null;
        console.warn('[gallery] Signature font failed to load:', err);
    }
    if (document.fonts?.load) {
        try {
            await document.fonts.load("oblique 64px 'BigNoodleToo'");
        } catch {
            /* Keep painting with the CSS face if the FontFaceSet rejects. */
        }
    }
    const sources = new Set();
    host.querySelectorAll('.hero-signature__letter, .hero-signature__stamp').forEach((node) => {
        if (!(node instanceof HTMLElement)) return;
        const style = letterPaintStyles.get(node);
        if (style?.texture) sources.add(style.texture);
        const sig = hostStampSignatures.get(host);
        const stamp = sig?.stamps?.find((item) => item.id === node.dataset.stampId);
        if (stamp?.image) sources.add(stamp.image);
    });
    await Promise.all([...sources].map((src) => loadTextureImage(src)));
    const sample = host.querySelector('.hero-signature__letter');
    if (sample instanceof HTMLElement && (sample.offsetWidth < 1 || sample.offsetHeight < 1)) {
        await new Promise((resolve) => requestAnimationFrame(() => resolve()));
    }
}

function loadSignatureFontDataUrl() {
    if (!signatureFontDataUrl) {
        const url = new URL('../../../assets/fonts/bignoodletoooblique.ttf', import.meta.url);
        signatureFontDataUrl = fetch(url).then(async (res) => {
            const buffer = await res.arrayBuffer();
            const bytes = new Uint8Array(buffer);
            let binary = '';
            for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
            return `data:font/ttf;base64,${btoa(binary)}`;
        });
    }
    return signatureFontDataUrl;
}

/**
 * Draw the applied mask with the same placement used to punch the letters.
 * @param {HTMLElement} host
 * @param {HTMLElement} word
 * @param {import('./heroSignatureModel.js').HeroSignatureStamp} stamp
 * @param {number} pad
 * @param {number} dpr
 * @returns {HTMLCanvasElement | null}
 */
function buildMaskSilhouette(host, word, stamp, pad, dpr) {
    const drawn = stampMaskClonePlacement(host, word, stamp, pad);
    if (!drawn) return null;
    const cssW = Math.max(1, word.offsetWidth + pad * 2);
    const cssH = Math.max(1, word.offsetHeight + pad * 2);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(cssW * dpr));
    canvas.height = Math.max(1, Math.ceil(cssH * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.translate(drawn.cx, drawn.cy);
    ctx.rotate((stamp.maskRotate * Math.PI) / 180);
    ctx.drawImage(drawn.image, -drawn.width / 2, -drawn.height / 2, drawn.width, drawn.height);
    return canvas;
}

/**
 * Rasterize the letter fills so a mask border can be clipped to the text.
 * @param {HTMLElement} host
 * @param {HTMLElement} target
 * @param {number} pad
 * @returns {HTMLCanvasElement | null}
 */
function paintLetterInkMask(host, target, pad) {
    const cssW = Math.max(1, target.offsetWidth + pad * 2);
    const cssH = Math.max(1, target.offsetHeight + pad * 2);
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(cssW * dpr));
    canvas.height = Math.max(1, Math.ceil(cssH * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#fff';
    ctx.lineJoin = 'round';
    host.querySelectorAll('.hero-signature__word .hero-signature__letter').forEach((letter) => {
        if (!(letter instanceof HTMLElement) || letter.offsetWidth < 1 || letter.offsetHeight < 1) return;
        const cs = getComputedStyle(letter);
        const painted = paintedLetterText(letter, cs);
        if (!painted.text || painted.text === ' ' || painted.text === '\u00a0') return;
        const fontSize = parseFloat(cs.fontSize) || 64;
        const strokeWidth = parseFloat(cs.webkitTextStrokeWidth) || 0;
        ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.lineWidth = Math.max(0, strokeWidth);
        const origin = letterTextOrigin(cs, ctx, painted.text, 0, fontSize);
        const aligned = alignMaskToCssInk(letter, painted.textNode, ctx, painted.text, origin.x, origin.y, 0);
        const slot = letter.closest('.hero-signature__slot');
        const savedTransform = slot instanceof HTMLElement ? slot.style.transform : '';
        if (slot instanceof HTMLElement) slot.style.transform = 'none';
        const scale = viewScale();
        const targetBox = target.getBoundingClientRect();
        const letterBox = letter.getBoundingClientRect();
        const slotBox = slot instanceof HTMLElement ? slot.getBoundingClientRect() : letterBox;
        if (slot instanceof HTMLElement) slot.style.transform = savedTransform;
        ctx.save();
        if (slot instanceof HTMLElement) {
            const cx = (slotBox.left - targetBox.left) / scale + pad + slotBox.width / scale / 2;
            const cy = (slotBox.top - targetBox.top) / scale + pad + slotBox.height / scale / 2;
            const transform = getComputedStyle(slot).transform;
            ctx.translate(cx, cy);
            if (transform && transform !== 'none') {
                const matrix = new DOMMatrix(transform);
                ctx.transform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f);
            }
            ctx.translate(-cx, -cy);
        }
        const x = (letterBox.left - targetBox.left) / scale + pad + aligned.x;
        const y = (letterBox.top - targetBox.top) / scale + pad + aligned.y;
        ctx.fillText(painted.text, x, y);
        if (strokeWidth > 0) ctx.strokeText(painted.text, x, y);
        ctx.restore();
    });
    return canvas;
}

/**
 * Expand a letter mask so the cut-edge stroke stays visible.
 * @param {HTMLCanvasElement} source
 * @param {number} radius
 * @returns {HTMLCanvasElement}
 */
function dilateAlphaMask(source, radius) {
    const canvas = document.createElement('canvas');
    canvas.width = source.width;
    canvas.height = source.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return source;
    const steps = Math.max(12, Math.ceil(radius * 8));
    for (let i = 0; i < steps; i += 1) {
        const angle = (i / steps) * Math.PI * 2;
        ctx.drawImage(source, Math.cos(angle) * radius, Math.sin(angle) * radius);
    }
    ctx.drawImage(source, 0, 0);
    return canvas;
}

/**
 * @param {HTMLElement} host
 */
function scheduleStampMaskPaint(host) {
    scheduleSignaturePaint(host);
}

/**
 * Punch stamp silhouettes, plus a thick outline, out of the letters behind them.
 * @param {HTMLElement} host
 */
function paintStampMasks(host) {
    const sig = hostStampSignatures.get(host);
    const targets = [
        host.querySelector('.hero-signature__word'),
        ...host.querySelectorAll('.hero-signature__ghost, .hero-signature__phantom'),
    ].filter((node) => node instanceof HTMLElement);
    const masking = (sig?.stamps || []).filter((stamp) => stamp.maskBorder && stamp.maskApplied);
    if (!masking.length) {
        targets.forEach((target) => clearStampMask(target));
        host.querySelector('.hero-signature__mask-outline')?.remove();
        return;
    }
    targets.forEach((target) => expandWordForStampMask(target));
    const pending = masking.some((stamp) => {
        const image = textureImages.get(stamp.image);
        return !(image?.complete && image.naturalWidth);
    });
    if (pending) {
        masking.forEach((stamp) => {
            void loadTextureImage(stamp.image).then((loaded) => {
                if (!loaded.naturalWidth || !host.isConnected) return;
                scheduleSignaturePaint(host);
            });
        });
        return;
    }
    targets.forEach((target) => applyStampMask(host, target, masking));
}

/**
 * @param {HTMLElement} target
 */
function clearStampMask(target) {
    target.classList.remove('has-stamp-mask');
    target.style.removeProperty('padding');
    target.style.removeProperty('margin');
    target.style.removeProperty('-webkit-mask-image');
    target.style.removeProperty('mask-image');
    target.style.removeProperty('-webkit-mask-size');
    target.style.removeProperty('mask-size');
    target.style.removeProperty('-webkit-mask-position');
    target.style.removeProperty('mask-position');
    target.style.removeProperty('-webkit-mask-repeat');
    target.style.removeProperty('mask-repeat');
    target.style.removeProperty('-webkit-mask-clip');
    target.style.removeProperty('mask-clip');
    target.style.removeProperty('mask-mode');
}

/**
 * @param {HTMLElement} host
 * @param {HTMLElement} target
 * @param {import('./heroSignatureModel.js').HeroSignatureStamp[]} stamps
 */
function expandWordForStampMask(target) {
    target.style.removeProperty('padding');
    target.style.removeProperty('margin');
    const fontSize = parseFloat(getComputedStyle(target).fontSize) || 64;
    const scale = viewScale();
    const box = target.getBoundingClientRect();
    let left = 0;
    let top = 0;
    let right = 0;
    let bottom = 0;
    target.querySelectorAll('.hero-signature__letter').forEach((letter) => {
        if (!(letter instanceof HTMLElement)) return;
        const letterBox = letter.getBoundingClientRect();
        left = Math.max(left, (box.left - letterBox.left) / scale);
        top = Math.max(top, (box.top - letterBox.top) / scale);
        right = Math.max(right, (letterBox.right - box.right) / scale);
        bottom = Math.max(bottom, (letterBox.bottom - box.bottom) / scale);
    });
    const inkPad = Math.ceil(fontSize * 0.62);
    const padTop = Math.ceil(Math.max(0, top) + inkPad);
    const padRight = Math.ceil(Math.max(0, right) + inkPad);
    const padBottom = Math.ceil(Math.max(0, bottom) + inkPad);
    const padLeft = Math.ceil(Math.max(0, left) + inkPad);
    target.classList.add('has-stamp-mask');
    target.style.padding = `${padTop}px ${padRight}px ${padBottom}px ${padLeft}px`;
    target.style.margin = `${-padTop}px ${-padRight}px ${-padBottom}px ${-padLeft}px`;
}

/**
 * @param {HTMLElement} host
 * @param {HTMLElement} target
 * @param {import('./heroSignatureModel.js').HeroSignatureStamp[]} stamps
 */
function applyStampMask(host, target, stamps) {
    if (target.offsetWidth < 1 || target.offsetHeight < 1) return;
    const fontSize = parseFloat(getComputedStyle(host).fontSize) || 64;
    const pad = Math.ceil(Math.max(...stamps.map((stamp) => stamp.maskSize * Math.max(stamp.maskScaleX, stamp.maskScaleY) * fontSize), fontSize) + 24);
    const cssW = Math.max(1, target.offsetWidth + pad * 2);
    const cssH = Math.max(1, target.offsetHeight + pad * 2);
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const mask = document.createElement('canvas');
    mask.width = Math.ceil(cssW * dpr);
    mask.height = Math.ceil(cssH * dpr);
    const ctx = mask.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, cssW, cssH);
    ctx.globalCompositeOperation = 'destination-out';
    for (const stamp of stamps) {
        const drawn = stampMaskClonePlacement(host, target, stamp, pad);
        if (!drawn) continue;
        ctx.save();
        ctx.translate(drawn.cx, drawn.cy);
        ctx.rotate((stamp.maskRotate * Math.PI) / 180);
        ctx.drawImage(drawn.image, -drawn.width / 2, -drawn.height / 2, drawn.width, drawn.height);
        ctx.restore();
    }
    const url = mask.toDataURL('image/png');
    const size = `${cssW}px ${cssH}px`;
    const position = `${-pad}px ${-pad}px`;
    target.style.setProperty('-webkit-mask-image', `url("${url}")`);
    target.style.setProperty('mask-image', `url("${url}")`);
    target.style.setProperty('-webkit-mask-size', size);
    target.style.setProperty('mask-size', size);
    target.style.setProperty('-webkit-mask-position', position);
    target.style.setProperty('mask-position', position);
    target.style.setProperty('-webkit-mask-repeat', 'no-repeat');
    target.style.setProperty('mask-repeat', 'no-repeat');
    target.style.setProperty('-webkit-mask-clip', 'no-clip');
    target.style.setProperty('mask-clip', 'no-clip');
    target.style.setProperty('mask-mode', 'alpha');
}

/**
 * Place a stamp in the target's layout pixels, using the visual center so
 * translate/rotate transforms stay aligned with the carved hole.
 * @param {HTMLElement} host
 * @param {HTMLElement} target
 * @param {import('./heroSignatureModel.js').HeroSignatureStamp} stamp
 * @param {number} pad
 * @returns {{ image: HTMLImageElement, cx: number, cy: number, width: number, height: number } | null}
 */
function stampMaskPlacement(host, target, stamp, pad) {
    const el = host.querySelector(`[data-stamp-id="${stamp.id}"]`);
    const image = textureImages.get(stamp.image);
    if (!(el instanceof HTMLElement) || !image?.naturalWidth) return null;
    if (el.offsetWidth < 1 || el.offsetHeight < 1) return null;
    const scale = viewScale();
    const targetBox = target.getBoundingClientRect();
    const stampBox = el.getBoundingClientRect();
    const fitted = fitStampImage(el.offsetWidth, el.offsetHeight, image);
    return {
        image,
        cx: ((stampBox.left + stampBox.right) / 2 - targetBox.left) / scale + pad,
        cy: ((stampBox.top + stampBox.bottom) / 2 - targetBox.top) / scale + pad,
        width: fitted.width,
        height: fitted.height,
    };
}

/**
 * Place the mask clone in the target's layout pixels.
 * @param {HTMLElement} host
 * @param {HTMLElement} target
 * @param {import('./heroSignatureModel.js').HeroSignatureStamp} stamp
 * @param {number} pad
 * @returns {{ image: HTMLImageElement, cx: number, cy: number, width: number, height: number } | null}
 */
function stampMaskClonePlacement(host, target, stamp, pad) {
    const image = textureImages.get(stamp.image);
    if (!image?.naturalWidth) return null;
    const clone = host.querySelector(`[data-stamp-mask-id="${stamp.id}"]`);
    if (clone instanceof HTMLElement && clone.offsetWidth > 0 && clone.offsetHeight > 0) {
        const scale = viewScale();
        const targetBox = target.getBoundingClientRect();
        const cloneBox = clone.getBoundingClientRect();
        return {
            image,
            cx: ((cloneBox.left + cloneBox.right) / 2 - targetBox.left) / scale + pad,
            cy: ((cloneBox.top + cloneBox.bottom) / 2 - targetBox.top) / scale + pad,
            width: clone.offsetWidth,
            height: clone.offsetHeight,
        };
    }
    const fontSize = parseFloat(getComputedStyle(host).fontSize) || 64;
    const boxH = stamp.maskSize * stamp.maskScaleY * fontSize;
    const boxW = stamp.maskSize * stamp.maskScaleX * fontSize * (image.naturalWidth / Math.max(image.naturalHeight, 1));
    const fitted = { width: boxW, height: boxH };
    const scale = viewScale();
    const hostBox = host.getBoundingClientRect();
    const targetBox = target.getBoundingClientRect();
    const cx = ((stamp.x + stamp.maskOffsetX) / 100) * (hostBox.width / scale);
    const cy = ((stamp.y + stamp.maskOffsetY) / 100) * (hostBox.height / scale);
    return {
        image,
        cx: cx + (hostBox.left - targetBox.left) / scale + pad,
        cy: cy + (hostBox.top - targetBox.top) / scale + pad,
        width: fitted.width,
        height: fitted.height,
    };
}

/**
 * Stroke the applied mask with the same silhouette that punches the letters.
 * @param {HTMLElement} host
 * @param {HTMLElement} word
 * @param {import('./heroSignatureModel.js').HeroSignatureStamp} stamp
 * @param {number} pad
 * @param {number} radius
 * @returns {HTMLCanvasElement | null}
 */
function buildAppliedMaskBorder(host, word, stamp, pad, radius) {
    const drawn = stampMaskClonePlacement(host, word, stamp, pad);
    if (!drawn) return null;
    const cssW = Math.max(1, word.offsetWidth + pad * 2);
    const cssH = Math.max(1, word.offsetHeight + pad * 2);
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const hole = document.createElement('canvas');
    hole.width = Math.max(1, Math.ceil(cssW * dpr));
    hole.height = Math.max(1, Math.ceil(cssH * dpr));
    const holeCtx = hole.getContext('2d');
    if (!holeCtx) return null;
    holeCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    holeCtx.translate(drawn.cx, drawn.cy);
    holeCtx.rotate((stamp.maskRotate * Math.PI) / 180);
    holeCtx.drawImage(drawn.image, -drawn.width / 2, -drawn.height / 2, drawn.width, drawn.height);
    const ring = document.createElement('canvas');
    ring.width = hole.width;
    ring.height = hole.height;
    const ringCtx = ring.getContext('2d');
    if (!ringCtx) return null;
    const steps = Math.max(32, Math.ceil(radius * dpr * 24));
    const reach = radius * dpr;
    for (let i = 0; i < steps; i += 1) {
        const angle = (i / steps) * Math.PI * 2;
        ringCtx.drawImage(hole, Math.cos(angle) * reach, Math.sin(angle) * reach);
    }
    ringCtx.globalCompositeOperation = 'destination-out';
    ringCtx.drawImage(hole, 0, 0);
    ringCtx.globalCompositeOperation = 'source-over';
    return canvasHasInk(ring) ? ring : null;
}

/**
 * @param {number} boxW
 * @param {number} boxH
 * @param {HTMLImageElement} image
 * @returns {{ width: number, height: number }}
 */
function fitStampImage(boxW, boxH, image) {
    const imageRatio = image.naturalWidth / Math.max(image.naturalHeight, 1);
    const boxRatio = boxW / Math.max(boxH, 1);
    if (imageRatio > boxRatio) {
        return { width: boxW, height: boxW / imageRatio };
    }
    return { width: boxH * imageRatio, height: boxH };
}

/**
 * Stroke ring around a stamp, using the same outer thickness as the letter stroke.
 * @param {HTMLImageElement} image
 * @param {number} width
 * @param {number} height
 * @param {number} rotate
 * @param {number} radius
 * @returns {HTMLCanvasElement | null}
 */
function buildStampStrokeRing(image, width, height, rotate, radius) {
    return buildOffsetStampStroke(image, width, height, rotate, radius);
}

/**
 * @param {HTMLCanvasElement} canvas
 * @returns {boolean}
 */
function canvasHasInk(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 3; i < data.length; i += 4) {
        if (data[i] > 16) return true;
    }
    return false;
}

/**
 * Rounded fallback stroke when the stamp contour cannot be traced.
 * @param {HTMLImageElement} image
 * @param {number} width
 * @param {number} height
 * @param {number} rotate
 * @param {number} radius
 * @returns {HTMLCanvasElement | null}
 */
function buildOffsetStampStroke(image, width, height, rotate, radius) {
    const pad = Math.ceil(Math.max(radius, 0) + 2);
    const cssW = Math.max(1, Math.ceil(width + pad * 2));
    const cssH = Math.max(1, Math.ceil(height + pad * 2));
    const canvas = document.createElement('canvas');
    canvas.width = cssW;
    canvas.height = cssH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.translate(cssW / 2, cssH / 2);
    ctx.rotate((rotate * Math.PI) / 180);
    const steps = Math.max(32, Math.ceil(radius * 24));
    for (let i = 0; i < steps; i += 1) {
        const angle = (i / steps) * Math.PI * 2;
        ctx.drawImage(image, Math.cos(angle) * radius - width / 2, Math.sin(angle) * radius - height / 2, width, height);
    }
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(image, -width / 2, -height / 2, width, height);
    ctx.globalCompositeOperation = 'source-over';
    return canvasHasInk(canvas) ? canvas : null;
}

/**
 * Build a filled silhouette of the stamp, expanded by the mask thickness.
 * @param {HTMLImageElement} image
 * @param {number} width
 * @param {number} height
 * @param {number} rotate
 * @param {number} radius
 * @returns {HTMLCanvasElement | null}
 */
function buildDilatedStampSilhouette(image, width, height, rotate, radius) {
    const miterLimit = 16;
    const pad = Math.ceil(Math.max(radius, 0) * miterLimit + 4);
    const cssW = Math.max(1, Math.ceil(width + pad * 2));
    const cssH = Math.max(1, Math.ceil(height + pad * 2));
    const canvas = document.createElement('canvas');
    canvas.width = cssW;
    canvas.height = cssH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.translate(cssW / 2, cssH / 2);
    ctx.rotate((rotate * Math.PI) / 180);
    ctx.drawImage(image, -width / 2, -height / 2, width, height);
    if (radius <= 0) return canvas;
    const source = ctx.getImageData(0, 0, cssW, cssH);
    const traced = traceStampContours(source.data, cssW, cssH);
    if (!traced.length) return canvas;
    const epsilon = Math.max(0.75, Math.min(width, height) * 0.018);
    const alphaAt = (x, y) => {
        const ix = Math.round(x);
        const iy = Math.round(y);
        if (ix < 0 || iy < 0 || ix >= cssW || iy >= cssH) return 0;
        return source.data[(iy * cssW + ix) * 4 + 3];
    };
    /** @type {{ x: number, y: number }[][]} */
    const outer = [];
    /** @type {{ x: number, y: number }[][]} */
    const holes = [];
    for (const loop of traced) {
        const simplified = simplifyClosedStampLoop(loop, epsilon);
        if (simplified.length < 3) continue;
        if (stampLoopIsHole(simplified, alphaAt)) holes.push(simplified);
        else outer.push(simplified);
    }
    if (!outer.length) return canvas;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#fff';
    ctx.lineJoin = 'miter';
    ctx.lineCap = 'butt';
    ctx.miterLimit = miterLimit;
    ctx.lineWidth = radius * 2;
    for (const loop of outer) {
        strokeStampLoop(ctx, loop);
        fillStampLoop(ctx, loop);
    }
    if (holes.length) {
        ctx.globalCompositeOperation = 'destination-out';
        for (const loop of holes) fillStampLoop(ctx, loop);
        ctx.globalCompositeOperation = 'source-over';
        for (const loop of holes) strokeStampLoop(ctx, loop);
    }
    return canvas;
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ x: number, y: number }[]} loop
 */
function strokeStampLoop(ctx, loop) {
    ctx.beginPath();
    ctx.moveTo(loop[0].x, loop[0].y);
    for (let i = 1; i < loop.length; i += 1) ctx.lineTo(loop[i].x, loop[i].y);
    ctx.closePath();
    ctx.stroke();
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ x: number, y: number }[]} loop
 */
function fillStampLoop(ctx, loop) {
    ctx.beginPath();
    ctx.moveTo(loop[0].x, loop[0].y);
    for (let i = 1; i < loop.length; i += 1) ctx.lineTo(loop[i].x, loop[i].y);
    ctx.closePath();
    ctx.fill();
}

/**
 * @param {{ x: number, y: number }[]} loop
 * @param {(x: number, y: number) => number} alphaAt
 * @returns {boolean}
 */
function stampLoopIsHole(loop, alphaAt) {
    let x = 0;
    let y = 0;
    for (const point of loop) {
        x += point.x;
        y += point.y;
    }
    return alphaAt(x / loop.length, y / loop.length) < 16;
}

/**
 * @param {{ x: number, y: number }[]} loop
 * @param {number} epsilon
 * @returns {{ x: number, y: number }[]}
 */
function simplifyClosedStampLoop(loop, epsilon) {
    const pts = loop.length > 1
        && Math.hypot(loop[0].x - loop[loop.length - 1].x, loop[0].y - loop[loop.length - 1].y) < 0.01
        ? loop.slice(0, -1)
        : loop.slice();
    if (pts.length < 4) return pts;
    let far = 1;
    let farDist = 0;
    for (let i = 1; i < pts.length; i += 1) {
        const dist = Math.hypot(pts[i].x - pts[0].x, pts[i].y - pts[0].y);
        if (dist > farDist) {
            farDist = dist;
            far = i;
        }
    }
    const first = simplifyStampChain(pts.slice(0, far + 1), epsilon);
    const second = simplifyStampChain(pts.slice(far).concat([pts[0]]), epsilon);
    return first.slice(0, -1).concat(second.slice(0, -1));
}

/**
 * @param {{ x: number, y: number }[]} points
 * @param {number} epsilon
 * @returns {{ x: number, y: number }[]}
 */
function simplifyStampChain(points, epsilon) {
    if (points.length < 3) return points;
    let maxDist = 0;
    let index = 0;
    const first = points[0];
    const last = points[points.length - 1];
    for (let i = 1; i < points.length - 1; i += 1) {
        const dist = stampPointLineDistance(points[i], first, last);
        if (dist > maxDist) {
            maxDist = dist;
            index = i;
        }
    }
    if (maxDist <= epsilon) return [first, last];
    const left = simplifyStampChain(points.slice(0, index + 1), epsilon);
    const right = simplifyStampChain(points.slice(index), epsilon);
    return left.slice(0, -1).concat(right);
}

/**
 * @param {{ x: number, y: number }} point
 * @param {{ x: number, y: number }} start
 * @param {{ x: number, y: number }} end
 * @returns {number}
 */
function stampPointLineDistance(point, start, end) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const len = Math.hypot(dx, dy) || 1;
    return Math.abs((point.x - start.x) * dy - (point.y - start.y) * dx) / len;
}

/**
 * @param {Uint8ClampedArray} data
 * @param {number} width
 * @param {number} height
 * @returns {{ x: number, y: number }[][]}
 */
function traceStampContours(data, width, height) {
    const on = (x, y) => (
        x >= 0 && y >= 0 && x < width && y < height && data[(y * width + x) * 4 + 3] > 16
    );
    /** @type {[{ x: number, y: number }, { x: number, y: number }][]} */
    const segs = [];
    const add = (a, b) => segs.push([a, b]);
    for (let y = -1; y < height; y += 1) {
        for (let x = -1; x < width; x += 1) {
            const tl = on(x, y);
            const tr = on(x + 1, y);
            const br = on(x + 1, y + 1);
            const bl = on(x, y + 1);
            const idx = (tl ? 8 : 0) + (tr ? 4 : 0) + (br ? 2 : 0) + (bl ? 1 : 0);
            const top = { x: x + 1, y: y + 0.5 };
            const right = { x: x + 1.5, y: y + 1 };
            const bottom = { x: x + 1, y: y + 1.5 };
            const left = { x: x + 0.5, y: y + 1 };
            if (idx === 1) add(left, bottom);
            else if (idx === 2) add(bottom, right);
            else if (idx === 3) add(left, right);
            else if (idx === 4) add(top, right);
            else if (idx === 5) {
                add(left, top);
                add(bottom, right);
            } else if (idx === 6) add(top, bottom);
            else if (idx === 7) add(left, top);
            else if (idx === 8) add(top, left);
            else if (idx === 9) add(top, bottom);
            else if (idx === 10) {
                add(top, right);
                add(left, bottom);
            } else if (idx === 11) add(top, right);
            else if (idx === 12) add(left, right);
            else if (idx === 13) add(bottom, right);
            else if (idx === 14) add(left, bottom);
        }
    }
    return chainStampContours(segs);
}

/**
 * @param {[{ x: number, y: number }, { x: number, y: number }][]} segs
 * @returns {{ x: number, y: number }[][]}
 */
function chainStampContours(segs) {
    const keyOf = (point) => `${point.x.toFixed(2)},${point.y.toFixed(2)}`;
    /** @type {Map<string, { x: number, y: number }[]>} */
    const links = new Map();
    for (const [a, b] of segs) {
        for (const [from, to] of [[a, b], [b, a]]) {
            const key = keyOf(from);
            if (!links.has(key)) links.set(key, []);
            links.get(key).push(to);
        }
    }
    const used = new Set();
    /** @type {{ x: number, y: number }[][]} */
    const loops = [];
    for (const [a, b] of segs) {
        const startId = `${keyOf(a)}>${keyOf(b)}`;
        if (used.has(startId)) continue;
        const loop = [a, b];
        used.add(startId);
        used.add(`${keyOf(b)}>${keyOf(a)}`);
        let prev = a;
        let curr = b;
        for (let guard = 0; guard < segs.length + 2; guard += 1) {
            const nexts = (links.get(keyOf(curr)) || []).filter((point) => keyOf(point) !== keyOf(prev));
            if (!nexts.length) break;
            const next = nexts[0];
            const nextId = `${keyOf(curr)}>${keyOf(next)}`;
            if (used.has(nextId)) break;
            used.add(nextId);
            used.add(`${keyOf(next)}>${keyOf(curr)}`);
            loop.push(next);
            prev = curr;
            curr = next;
            if (keyOf(curr) === keyOf(loop[0])) break;
        }
        if (loop.length > 3) loops.push(loop);
    }
    return loops;
}

/**
 * @param {HTMLElement} host
 * @param {import('./heroSignatureModel.js').HeroSignatureStamp[]} stamps
 */
function paintStampMaskOutline(host, stamps) {
    const existing = host.querySelector('.hero-signature__mask-outline');
    if (!host.classList.contains('is-mask-outline-preview')) {
        existing?.remove();
        return;
    }
    const effectScale = signatureEffectScale(host);
    const cssW = Math.max(1, host.offsetWidth);
    const cssH = Math.max(1, host.offsetHeight);
    const canvas = document.createElement('canvas');
    canvas.width = cssW;
    canvas.height = cssH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    for (const stamp of stamps) {
        const drawn = stampMaskPlacement(host, host, stamp, 0);
        if (!drawn) continue;
        const silhouette = buildDilatedStampSilhouette(
            drawn.image,
            drawn.width,
            drawn.height,
            stamp.rotate,
            stamp.maskThickness * effectScale,
        );
        if (!silhouette) continue;
        const outline = buildStampOutlineCanvas(silhouette);
        ctx.drawImage(outline, drawn.cx - outline.width / 2, drawn.cy - outline.height / 2);
    }
    const overlay = existing instanceof HTMLElement ? existing : document.createElement('span');
    overlay.className = 'hero-signature__mask-outline';
    overlay.style.backgroundImage = `url("${canvas.toDataURL('image/png')}")`;
    if (!existing) host.appendChild(overlay);
}

/**
 * @param {HTMLCanvasElement} silhouette
 * @returns {HTMLCanvasElement}
 */
function buildStampOutlineCanvas(silhouette) {
    const cssW = silhouette.width;
    const cssH = silhouette.height;
    const canvas = document.createElement('canvas');
    canvas.width = cssW;
    canvas.height = cssH;
    const srcCtx = silhouette.getContext('2d');
    const ctx = canvas.getContext('2d');
    if (!srcCtx || !ctx) return canvas;
    const source = srcCtx.getImageData(0, 0, cssW, cssH);
    const outline = ctx.createImageData(cssW, cssH);
    for (let y = 0; y < cssH; y += 1) {
        for (let x = 0; x < cssW; x += 1) {
            const i = (y * cssW + x) * 4;
            if (source.data[i + 3] < 16) continue;
            const edge = x === 0 || y === 0 || x === cssW - 1 || y === cssH - 1
                || source.data[((y - 1) * cssW + x) * 4 + 3] < 16
                || source.data[((y + 1) * cssW + x) * 4 + 3] < 16
                || source.data[(y * cssW + (x - 1)) * 4 + 3] < 16
                || source.data[(y * cssW + (x + 1)) * 4 + 3] < 16;
            if (!edge) continue;
            outline.data[i] = 255;
            outline.data[i + 1] = 48;
            outline.data[i + 2] = 48;
            outline.data[i + 3] = 255;
        }
    }
    ctx.putImageData(outline, 0, 0);
    return canvas;
}

/**
 * Show or hide the red mask-thickness outline in the editor.
 * @param {HTMLElement} host
 * @param {boolean} visible
 */
export function setHeroSignatureMaskOutlinePreview(host, visible) {
    if (!(host instanceof HTMLElement)) return;
    host.classList.toggle('is-mask-outline-preview', visible);
    scheduleSignaturePaint(host);
}

function stampStrokeFilter(color, width) {
    const w = Math.max(0.5, width);
    return [
        `drop-shadow(${w}px 0 0 ${color})`,
        `drop-shadow(${-w}px 0 0 ${color})`,
        `drop-shadow(0 ${w}px 0 ${color})`,
        `drop-shadow(0 ${-w}px 0 ${color})`,
        `drop-shadow(${w}px ${w}px 0 ${color})`,
        `drop-shadow(${-w}px ${w}px 0 ${color})`,
        `drop-shadow(${w}px ${-w}px 0 ${color})`,
        `drop-shadow(${-w}px ${-w}px 0 ${color})`,
    ].join(' ');
}

/**
 * @param {HTMLElement} letter
 */
function queueTextureLayoutRefresh(letter) {
    if (textureLayoutRefreshQueued || !letter.isConnected) return;
    textureLayoutRefreshQueued = true;
    requestAnimationFrame(() => {
        textureLayoutRefreshQueued = false;
        const host = letter.closest('.hero-signature');
        if (!(host instanceof HTMLElement)) return;
        const sample = host.querySelector('.hero-signature__letter');
        if (sample instanceof HTMLElement && sample.offsetWidth > 0) {
            scheduleSignaturePaint(host);
        }
    });
}

/**
 * @param {HTMLImageElement} image
 * @param {import('./heroSignatureModel.js').HeroSignatureStyle} style
 * @param {number} cssW
 * @param {number} cssH
 * @returns {string}
 */
function buildTextureLayerCanvas(image, style, wordPaint) {
    const cssW = wordPaint.width;
    const cssH = wordPaint.height;
    const unitScale = wordPaint.unitScale;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const key = [
        style.texture,
        style.textureLoop,
        style.textureScale,
        style.textureRotate,
        style.textureX,
        style.textureY,
        style.textureOpacity,
        cssW,
        cssH,
        unitScale,
        dpr,
    ].join('|');
    const cached = textureLayerCanvases.get(key);
    if (cached) return cached;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(cssW * dpr));
    canvas.height = Math.max(1, Math.ceil(cssH * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintTextureOnto(ctx, image, style, cssW, cssH, unitScale);
    if (textureLayerCanvases.size > 40) textureLayerCanvases.clear();
    textureLayerCanvases.set(key, canvas);
    return canvas;
}

/**
 * Crop the word wrap onto this letter so background-clip can cover the full glyph.
 * @param {HTMLImageElement} image
 * @param {import('./heroSignatureModel.js').HeroSignatureStyle} style
 * @param {HTMLElement} letter
 * @param {{ width: number, height: number, offsetX: number, offsetY: number, unitScale: number }} wordPaint
 * @returns {string}
 */
function buildLetterTextureSliceUrl(image, style, letter, wordPaint) {
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const key = [
        style.texture,
        style.textureLoop,
        style.textureScale,
        style.textureRotate,
        style.textureX,
        style.textureY,
        style.textureOpacity,
        style.textureFade,
        style.textureFadeTo,
        style.fillType,
        style.gradientAngle,
        style.gradientX,
        style.gradientY,
        style.gradientProximity,
        wordPaint.width,
        wordPaint.height,
        wordPaint.offsetX,
        wordPaint.offsetY,
        wordPaint.unitScale,
        letter.offsetWidth,
        letter.offsetHeight,
        dpr,
    ].join('|');
    const cached = textureLayerUrls.get(key);
    if (cached) return cached;
    const wordCanvas = buildTextureLayerCanvas(image, style, wordPaint);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(letter.offsetWidth * dpr));
    canvas.height = Math.max(1, Math.ceil(letter.offsetHeight * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return style.texture;
    ctx.drawImage(
        wordCanvas,
        -wordPaint.offsetX * dpr,
        -wordPaint.offsetY * dpr,
    );
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    applyTextureFadeMask(ctx, style, 0, 0, letter.offsetWidth, letter.offsetHeight, true);
    const url = canvas.toDataURL('image/png');
    if (textureLayerUrls.size > 80) textureLayerUrls.clear();
    textureLayerUrls.set(key, url);
    return url;
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {HTMLImageElement} image
 * @param {import('./heroSignatureModel.js').HeroSignatureStyle} style
 * @param {number} width
 * @param {number} height
 */
function paintTextureOnto(ctx, image, style, width, height, unitScale) {
    ctx.save();
    ctx.globalAlpha = style.textureOpacity;
    const cx = width * (style.textureX / 100);
    const cy = height * (style.textureY / 100);
    const paintScale = style.textureScale * unitScale;
    if (style.textureLoop) {
        const pattern = ctx.createPattern(image, 'repeat');
        if (pattern) {
            const matrix = new DOMMatrix();
            matrix.translateSelf(cx, cy);
            matrix.rotateSelf(style.textureRotate);
            matrix.scaleSelf(paintScale);
            pattern.setTransform(matrix);
            ctx.fillStyle = pattern;
            ctx.fillRect(0, 0, width, height);
        }
    } else {
        ctx.translate(cx, cy);
        ctx.rotate((style.textureRotate * Math.PI) / 180);
        const dw = image.naturalWidth * paintScale;
        const dh = image.naturalHeight * paintScale;
        ctx.drawImage(image, -dw / 2, -dh / 2, dw, dh);
    }
    ctx.restore();
}

/**
 * Keep texture scale proportional to the letter size so the editor preview
 * matches the finished Intel title.
 * @param {HTMLElement} host
 * @returns {number}
 */
function textureUnitScale(host) {
    const fontSize = parseFloat(getComputedStyle(host).fontSize);
    const size = Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 64;
    return size / 64;
}

/**
 * Pixel effects are tuned on the editor preview. Scale them so the live
 * Intel title keeps the same proportions at its smaller size.
 * @param {Element | null} host
 * @returns {number}
 */
function signatureEffectScale(host) {
    const fontSize = host instanceof HTMLElement
        ? parseFloat(getComputedStyle(host).fontSize)
        : NaN;
    const size = Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 64;
    return size / editorPreviewFontSizePx();
}

/**
 * Build papyrus masks at the editor preview size so the live title can
 * stretch the same tear instead of regenerating a coarser one.
 * @param {Element | null} host
 * @returns {number}
 */
function papyrusSizeScale(host) {
    if (host instanceof HTMLElement && host.closest('.hero-signature-editor')) return 1;
    const scale = signatureEffectScale(host);
    if (!Number.isFinite(scale) || scale <= 0.05) return 1;
    return 1 / scale;
}

/**
 * @param {string} value
 * @param {number} scale
 * @returns {string}
 */
function scaleCssPx(value, scale) {
    const px = parseFloat(value);
    if (!Number.isFinite(px)) return String(value || '');
    return `${px * scale}px`;
}

/**
 * Match the signature editor preview clamp so live titles use the same
 * stroke, caving, and effect proportions.
 * @returns {number}
 */
function editorPreviewFontSizePx() {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const vw = window.innerWidth;
    const compact = window.matchMedia('(max-width: 640px)').matches
        || window.matchMedia('(max-width: 768px) and (orientation: portrait)').matches;
    if (compact) return Math.min(7.2 * rem, Math.max(4.4 * rem, 0.18 * vw));
    return Math.min(13.8 * rem, Math.max(7.2 * rem, 0.16 * vw));
}

/**
 * @param {HTMLCanvasElement} source
 * @param {number} strokeWidth
 * @param {string} color
 * @param {number} dpr
 * @returns {HTMLCanvasElement | null}
 */
function buildCavedStrokeLayer(source, strokeWidth, color, dpr) {
    const layer = document.createElement('canvas');
    layer.width = source.width;
    layer.height = source.height;
    const ctx = layer.getContext('2d');
    if (!ctx) return null;
    const radius = Math.max(0.5, strokeWidth / 2) * dpr;
    const steps = 12;
    for (let i = 0; i < steps; i += 1) {
        const angle = (Math.PI * 2 * i) / steps;
        ctx.drawImage(source, Math.cos(angle) * radius, Math.sin(angle) * radius);
    }
    ctx.drawImage(source, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, layer.width, layer.height);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(source, 0, 0);
    return layer;
}

/**
 * @param {string} src
 * @returns {Promise<HTMLImageElement>}
 */
function loadTextureImage(src) {
    const cached = textureImages.get(src);
    if (cached?.complete) return Promise.resolve(cached);
    if (cached) {
        return new Promise((resolve) => {
            cached.addEventListener('load', () => resolve(cached), { once: true });
            cached.addEventListener('error', () => resolve(cached), { once: true });
        });
    }
    return new Promise((resolve) => {
        const image = new Image();
        image.onload = () => {
            textureImages.set(src, image);
            resolve(image);
        };
        image.onerror = () => resolve(image);
        image.src = src;
        textureImages.set(src, image);
    });
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {import('./heroSignatureModel.js').HeroSignatureStyle} style
 * @param {number} originX
 * @param {number} originY
 * @param {number} width
 * @param {number} height
 * @param {boolean} matchCssFill
 */
function applyTextureFadeMask(ctx, style, originX, originY, width, height, matchCssFill) {
    if (!style.textureFade || style.fillType !== 'gradient' || width < 1 || height < 1) return;
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = makeTextureFadeGradient(ctx, style, originX, originY, width, height, matchCssFill);
    ctx.fillRect(originX, originY, width, height);
    ctx.restore();
}

/**
 * Alpha mask that follows the letter gradient and disappears at the chosen color.
 * @param {CanvasRenderingContext2D} ctx
 * @param {import('./heroSignatureModel.js').HeroSignatureStyle} style
 * @param {number} originX
 * @param {number} originY
 * @param {number} width
 * @param {number} height
 * @param {boolean} matchCssFill
 * @returns {CanvasGradient}
 */
function makeTextureFadeGradient(ctx, style, originX, originY, width, height, matchCssFill) {
    let gradient;
    if (matchCssFill) {
        const bgW = width * 2.2;
        const bgH = height * 2.2;
        const bgX = originX + (width - bgW) * (style.gradientX / 100);
        const bgY = originY + (height - bgH) * (style.gradientY / 100);
        const rad = (style.gradientAngle * Math.PI) / 180;
        const dx = Math.sin(rad);
        const dy = -Math.cos(rad);
        const lineLen = Math.abs(bgW * dx) + Math.abs(bgH * dy);
        const cx = bgX + bgW / 2;
        const cy = bgY + bgH / 2;
        gradient = ctx.createLinearGradient(
            cx - (dx * lineLen) / 2,
            cy - (dy * lineLen) / 2,
            cx + (dx * lineLen) / 2,
            cy + (dy * lineLen) / 2,
        );
    } else {
        const rad = ((style.gradientAngle - 90) * Math.PI) / 180;
        const cx = originX + width * (style.gradientX / 100);
        const cy = originY + height * (style.gradientY / 100);
        const len = Math.hypot(width, height) / 2;
        gradient = ctx.createLinearGradient(
            cx - Math.cos(rad) * len,
            cy - Math.sin(rad) * len,
            cx + Math.cos(rad) * len,
            cy + Math.sin(rad) * len,
        );
    }
    const stops = gradientStopPercents(style);
    const fadeStart = style.textureFadeTo === 'fill';
    const startAlpha = fadeStart ? 0 : 1;
    const endAlpha = fadeStart ? 1 : 0;
    gradient.addColorStop(0, `rgba(0,0,0,${startAlpha})`);
    gradient.addColorStop(stops.start / 100, `rgba(0,0,0,${startAlpha})`);
    gradient.addColorStop(stops.end / 100, `rgba(0,0,0,${endAlpha})`);
    gradient.addColorStop(1, `rgba(0,0,0,${endAlpha})`);
    return gradient;
}

/**
 * @param {import('./heroSignatureModel.js').HeroSignatureStyle} style
 * @returns {string}
 */
function gradientFillCss(style) {
    const stops = gradientStopPercents(style);
    return `linear-gradient(${style.gradientAngle}deg, ${style.fill} 0%, ${style.fill} ${stops.start}%, ${style.fillTo} ${stops.end}%, ${style.fillTo} 100%)`;
}

/**
 * @param {import('./heroSignatureModel.js').HeroSignatureStyle} style
 * @returns {{ start: number, end: number }}
 */
function gradientStopPercents(style) {
    const proximity = Math.min(100, Math.max(0, Number(style.gradientProximity) || 0));
    const blend = 100 - proximity;
    return {
        start: 50 - blend / 2,
        end: 50 + blend / 2,
    };
}

/**
 * @param {string} hex
 * @param {number} opacity
 * @returns {string}
 */
function hexToRgba(hex, opacity) {
    const raw = String(hex || '#000000').replace('#', '');
    const full = raw.length === 3 ? raw.split('').map((ch) => ch + ch).join('') : raw;
    const n = Number.parseInt(full, 16);
    if (!Number.isFinite(n)) return `rgba(0,0,0,${opacity})`;
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return `rgba(${r},${g},${b},${opacity})`;
}
