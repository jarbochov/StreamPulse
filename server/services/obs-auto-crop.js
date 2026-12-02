/**
 * Pure-Node (zero external dependencies) image black-bar detector for OBS source screenshots.
 * Decodes PNG (RGB, RGBA, Grayscale, Grayscale+Alpha, Indexed PLTE; all 5 PNG filters) and
 * uncompressed 24/32-bit BMP buffers from OBS `GetSourceScreenshot`, then detects asymmetric
 * black bars & off-center active video regions (e.g. RetroTINK / retro console overscan).
 */
const zlib = require('zlib');

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function decodeDataUriToBuffer(input) {
    if (Buffer.isBuffer(input)) return input;
    const str = String(input || '').trim();
    if (!str) throw new Error('Empty screenshot image data');
    const commaIdx = str.indexOf(',');
    const b64 = str.startsWith('data:') && commaIdx >= 0 ? str.slice(commaIdx + 1) : str;
    return Buffer.from(b64, 'base64');
}

function paethPredictor(a, b, c) {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    if (pb <= pc) return b;
    return c;
}

function decodePng(buf) {
    if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG)) {
        throw new Error('Invalid PNG signature');
    }
    let width = 0;
    let height = 0;
    let bitDepth = 0;
    let colorType = 0;
    let interlace = 0;
    let palette = null;
    const idatParts = [];
    let offset = 8;

    while (offset + 8 <= buf.length) {
        const length = buf.readUInt32BE(offset);
        const type = buf.toString('ascii', offset + 4, offset + 8);
        const dataStart = offset + 8;
        const dataEnd = dataStart + length;
        if (dataEnd + 4 > buf.length) break;

        if (type === 'IHDR') {
            width = buf.readUInt32BE(dataStart);
            height = buf.readUInt32BE(dataStart + 4);
            bitDepth = buf[dataStart + 8];
            colorType = buf[dataStart + 9];
            interlace = buf[dataStart + 12];
        } else if (type === 'PLTE') {
            palette = buf.subarray(dataStart, dataEnd);
        } else if (type === 'IDAT') {
            idatParts.push(buf.subarray(dataStart, dataEnd));
        } else if (type === 'IEND') {
            break;
        }
        offset = dataEnd + 4;
    }

    if (width < 2 || height < 2 || width > 8192 || height > 8192) {
        throw new Error(`Unsupported PNG dimensions: ${width}x${height}`);
    }
    if (bitDepth !== 8) {
        throw new Error(`Unsupported PNG bit depth: ${bitDepth}`);
    }
    if (interlace !== 0) {
        throw new Error('Interlaced PNG screenshots are not supported');
    }

    const channelsByType = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
    const bpp = channelsByType[colorType];
    if (!bpp) throw new Error(`Unsupported PNG color type: ${colorType}`);
    if (colorType === 3 && !palette) throw new Error('Indexed PNG missing PLTE chunk');

    const raw = zlib.inflateSync(Buffer.concat(idatParts));
    const stride = width * bpp;
    const expectedLen = (stride + 1) * height;
    if (raw.length < expectedLen) {
        throw new Error('Truncated PNG image data');
    }

    const recon = Buffer.allocUnsafe(stride * height);
    for (let y = 0; y < height; y++) {
        const filter = raw[y * (stride + 1)];
        const srcRow = y * (stride + 1) + 1;
        const dstRow = y * stride;
        const prevRow = (y - 1) * stride;

        for (let i = 0; i < stride; i++) {
            const x = raw[srcRow + i];
            const a = i >= bpp ? recon[dstRow + i - bpp] : 0;
            const b = y > 0 ? recon[prevRow + i] : 0;
            const c = (y > 0 && i >= bpp) ? recon[prevRow + i - bpp] : 0;
            let val;
            if (filter === 0) val = x;
            else if (filter === 1) val = (x + a) & 0xff;
            else if (filter === 2) val = (x + b) & 0xff;
            else if (filter === 3) val = (x + ((a + b) >> 1)) & 0xff;
            else if (filter === 4) val = (x + paethPredictor(a, b, c)) & 0xff;
            else throw new Error(`Unsupported PNG filter type: ${filter}`);
            recon[dstRow + i] = val;
        }
    }

    // Convert to flat luminance array (0..255); transparent pixels become 0
    const luma = new Uint8Array(width * height);
    for (let i = 0, p = 0; p < width * height; p++, i += bpp) {
        let r = 0, g = 0, b = 0, a = 255;
        if (colorType === 6) {
            r = recon[i]; g = recon[i + 1]; b = recon[i + 2]; a = recon[i + 3];
        } else if (colorType === 2) {
            r = recon[i]; g = recon[i + 1]; b = recon[i + 2];
        } else if (colorType === 0) {
            r = g = b = recon[i];
        } else if (colorType === 4) {
            r = g = b = recon[i]; a = recon[i + 1];
        } else if (colorType === 3) {
            const idx = recon[i] * 3;
            r = palette[idx] || 0; g = palette[idx + 1] || 0; b = palette[idx + 2] || 0;
        }
        luma[p] = a < 16 ? 0 : Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
    }

    return { width, height, luma };
}

function decodeBmp(buf) {
    if (buf.length < 54 || buf[0] !== 0x42 || buf[1] !== 0x4d) {
        throw new Error('Invalid BMP signature');
    }
    const pixelOffset = buf.readUInt32LE(10);
    const width = buf.readInt32LE(18);
    const rawHeight = buf.readInt32LE(22);
    const bppBits = buf.readUInt16LE(28);
    const compression = buf.readUInt32LE(30);
    const height = Math.abs(rawHeight);
    const topDown = rawHeight < 0;

    if (width < 2 || height < 2 || width > 8192 || height > 8192) {
        throw new Error(`Unsupported BMP dimensions: ${width}x${height}`);
    }
    if (compression !== 0 || (bppBits !== 24 && bppBits !== 32)) {
        throw new Error(`Unsupported BMP format (bpp=${bppBits}, compression=${compression})`);
    }
    const bpp = bppBits / 8;
    const rowStride = Math.ceil((width * bpp) / 4) * 4;
    if (pixelOffset + rowStride * height > buf.length) {
        throw new Error('Truncated BMP image data');
    }

    const luma = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
        const srcY = topDown ? y : (height - 1 - y);
        const rowStart = pixelOffset + srcY * rowStride;
        const dstStart = y * width;
        for (let x = 0; x < width; x++) {
            const i = rowStart + x * bpp;
            const b = buf[i];
            const g = buf[i + 1];
            const r = buf[i + 2];
            const a = bpp === 4 ? buf[i + 3] : 255;
            luma[dstStart + x] = a < 16 ? 0 : Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
        }
    }
    return { width, height, luma };
}

function decodeScreenshotLuma(imageInput) {
    const buf = decodeDataUriToBuffer(imageInput);
    if (buf.length >= 8 && buf.subarray(0, 8).equals(PNG_SIG)) {
        return decodePng(buf);
    }
    if (buf.length >= 54 && buf[0] === 0x42 && buf[1] === 0x4d) {
        return decodeBmp(buf);
    }
    throw new Error('Screenshot must be PNG or BMP format for auto-crop analysis');
}

function roundCrop(px, evenPixels) {
    const v = Math.max(0, Math.round(px));
    if (!evenPixels) return v;
    return v % 2 === 0 ? v : Math.max(0, v - 1);
}

function clampNum(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
}

/**
 * Computes how many pixels inward from the unpadded content edge a StreamPulse Border
 * draws strokes, inner glows, or perimeter icons, plus its scaled corner radius.
 * Mirrors streampulse-borders.lua `video_tick` & shader SDF geometry.
 */
function computeBorderAutoCropInset(profile, baseWidth = 1920, baseHeight = 1080, txScale = 1) {
    if (!profile || typeof profile !== 'object') {
        return { innerInset: 0, cornerRadius: 0, sizeScale: 1 };
    }
    const rawP = String(profile.placement || 'outside').toLowerCase();
    const placement = (rawP === 'center' || rawP === 'middle')
        ? 'center'
        : ((rawP === 'inside' || rawP === 'inset') ? 'inside' : 'outside');

    const bw = Math.max(1, Number(baseWidth) || 1920);
    const bh = Math.max(1, Number(baseHeight) || 1080);
    let sizeScale = 1.0;
    if (profile.autoScale !== false) {
        const refMin = Math.max(1, Math.min(Number(profile.baseWidth) || 1920, Number(profile.baseHeight) || 1080));
        const curMin = Math.max(1, Math.min(bw, bh));
        sizeScale = Math.max(0.25, Math.min(4.0, curMin / refMin));
    } else if (txScale < 0.999 || txScale > 1.001) {
        sizeScale = Math.max(0.25, Math.min(8.0, 1.0 / Math.max(0.05, txScale)));
    }

    const innerOn = Boolean(profile.inner?.enabled);
    const outerOn = Boolean(profile.outer?.enabled);
    const inT = innerOn ? clampNum(profile.inner?.thickness, 0, 200, 12) : 0;
    const inGap = innerOn ? clampNum(profile.inner?.gap, 0, 100, 0) : 0;
    const outT = outerOn ? clampNum(profile.outer?.thickness, 0, 200, 2) : 0;
    const outGap = outerOn ? clampNum(profile.outer?.gap, 0, 100, 0) : 0;
    const seamOverlap = clampNum(profile.seamOverlap, 0, 20, placement === 'outside' ? 1 : 0);

    const shift = placement === 'outside'
        ? -seamOverlap
        : placement === 'center'
            ? -0.5 * (inT + outT)
            : -(inT + outT + inGap + outGap);
    const inStart = shift + inGap;
    const outStart = inStart + inT + outGap;
    const insetEdge = (innerOn && inT > 0)
        ? Math.min(0, inStart)
        : ((outerOn && outT > 0) ? Math.min(0, outStart) : 0);

    const strokeInward = Math.max(0, -insetEdge) + 2;

    let glowInward = 0;
    if (profile.glow?.enabled && profile.glow?.inner) {
        const blur = clampNum(profile.glow?.blur, 0, 200, 18);
        glowInward = Math.max(0, -inStart) + blur * 1.9;
    }

    let iconInward = 0;
    if (profile.icons?.enabled) {
        const iconSize = clampNum(profile.icons?.size, 8, 120, 28);
        const iconOff = clampNum(profile.icons?.offset, -40, 80, 0);
        const iconCenterD = (innerOn && inT > 0)
            ? (inStart + inT * 0.5)
            : (placement === 'outside' ? iconSize * 0.5 : (placement === 'center' ? 0 : -iconSize * 0.5));
        iconInward = Math.max(0, -(iconCenterD + iconOff - iconSize * 0.5));
    }

    const rawInset = Math.max(strokeInward, glowInward, iconInward);
    const innerInset = Math.ceil(rawInset * sizeScale) + 2;

    const r = profile.radii;
    const radiiList = Array.isArray(r)
        ? r.map(v => Number(v) || 0)
        : (r && typeof r === 'object' ? [Number(r.tl) || 0, Number(r.tr) || 0, Number(r.bl) || 0, Number(r.br) || 0] : []);
    const maxRadius = Math.max(
        Number(profile.cornerRadius) || 0,
        Number(profile.radius) || 0,
        ...radiiList
    );
    const cornerRadius = Math.ceil(Math.max(0, maxRadius) * sizeScale);

    return { innerInset, cornerRadius, sizeScale };
}

function detectBlackBars(imageInput, {
    sourceWidth = 0,
    sourceHeight = 0,
    borderPad = 0,
    innerInset = 0,
    cornerRadius = 0,
    threshold = 16,
    minActiveFraction = 0.02,
    margin = 0,
    evenPixels = true
} = {}) {
    const { width: imgW, height: imgH, luma } = decodeScreenshotLuma(imageInput);
    const thresh = Math.max(1, Math.min(120, Math.round(Number(threshold) || 16)));
    const minFrac = Math.max(0.001, Math.min(0.25, Number(minActiveFraction) || 0.02));
    const extraMargin = Math.max(0, Math.min(100, Math.round(Number(margin) || 0)));

    const padPx = Math.max(0, Math.round(Number(borderPad) || 0));
    const insetPx = Math.max(0, Math.round(Number(innerInset) || 0));
    const cornerRadPx = Math.max(0, Math.round(Number(cornerRadius) || 0));

    // Unpadded native content dimensions (if caller passed baseW/baseH, full padded screenshot maps to baseW+2*pad)
    const natW = Math.max(2, Math.round(Number(sourceWidth) || Math.max(2, imgW - padPx * 2)));
    const natH = Math.max(2, Math.round(Number(sourceHeight) || Math.max(2, imgH - padPx * 2)));
    const fullW = natW + padPx * 2;
    const fullH = natH + padPx * 2;

    // Map native source coordinates <-> screenshot image coordinates
    const imgPerSrcX = imgW / fullW;
    const imgPerSrcY = imgH / fullH;
    const srcPerImgX = fullW / imgW;
    const srcPerImgY = fullH / imgH;

    // Region in screenshot coordinates that corresponds strictly to the interior of the source (inside any border/pad/glow)
    const padImgX = padPx * imgPerSrcX;
    const padImgY = padPx * imgPerSrcY;
    // Account for 1-2px resampling bleed when OBS downscales a bordered source screenshot
    const resampleBleedX = (padPx > 0 && imgW < fullW) ? 2 : 0;
    const resampleBleedY = (padPx > 0 && imgH < fullH) ? 2 : 0;
    const skipImgX = Math.ceil((padPx + insetPx) * imgPerSrcX) + resampleBleedX;
    const skipImgY = Math.ceil((padPx + insetPx) * imgPerSrcY) + resampleBleedY;

    const scanMinX = Math.max(0, Math.min(Math.floor(imgW * 0.4), skipImgX));
    const scanMaxX = Math.min(imgW - 1, Math.max(Math.ceil(imgW * 0.6), imgW - 1 - skipImgX));
    const scanMinY = Math.max(0, Math.min(Math.floor(imgH * 0.4), skipImgY));
    const scanMaxY = Math.min(imgH - 1, Math.max(Math.ceil(imgH * 0.6), imgH - 1 - skipImgY));

    const scanW = Math.max(2, scanMaxX - scanMinX + 1);
    const scanH = Math.max(2, scanMaxY - scanMinY + 1);

    // When a border is present, ignore outer 12% corners (or cornerRadius) during edge scans so rounded corners & corner icons never false-trigger
    const hasBorder = padPx > 0 || insetPx > 0 || cornerRadPx > 0;
    const cornerSkipX = hasBorder
        ? Math.min(Math.floor(scanW * 0.35), Math.max(Math.floor(scanW * 0.12), Math.ceil(cornerRadPx * imgPerSrcX)))
        : 0;
    const cornerSkipY = hasBorder
        ? Math.min(Math.floor(scanH * 0.35), Math.max(Math.floor(scanH * 0.12), Math.ceil(cornerRadPx * imgPerSrcY)))
        : 0;
    const rowScanStartX = scanMinX + cornerSkipX;
    const rowScanEndX = scanMaxX - cornerSkipX;
    const rowScanSpan = Math.max(2, rowScanEndX - rowScanStartX + 1);

    const minRowPixels = Math.max(2, Math.ceil(rowScanSpan * minFrac));

    let top = -1;
    for (let y = scanMinY; y <= scanMaxY; y++) {
        let count = 0;
        const rowOff = y * imgW;
        for (let x = rowScanStartX; x <= rowScanEndX; x++) {
            if (luma[rowOff + x] > thresh) {
                count++;
                if (count >= minRowPixels) { top = y; break; }
            }
        }
        if (top >= 0) break;
    }

    if (top < 0) {
        throw new Error('No active video content detected (frame appears completely black). Make sure the console or source is visible and outputting video.');
    }

    let bottom = scanMaxY;
    for (let y = scanMaxY; y >= top; y--) {
        let count = 0;
        const rowOff = y * imgW;
        for (let x = rowScanStartX; x <= rowScanEndX; x++) {
            if (luma[rowOff + x] > thresh) {
                count++;
                if (count >= minRowPixels) { bottom = y; break; }
            }
        }
        if (bottom === y && count >= minRowPixels) break;
    }

    let colScanStartY = Math.max(top, scanMinY + cornerSkipY);
    let colScanEndY = Math.min(bottom, scanMaxY - cornerSkipY);
    if (colScanEndY - colScanStartY < 4) {
        colScanStartY = top;
        colScanEndY = bottom;
    }
    const activeRowSpan = Math.max(2, colScanEndY - colScanStartY + 1);
    const colThresholdPixels = Math.max(2, Math.ceil(activeRowSpan * minFrac));

    let left = -1;
    for (let x = scanMinX; x <= scanMaxX; x++) {
        let count = 0;
        for (let y = colScanStartY; y <= colScanEndY; y++) {
            if (luma[y * imgW + x] > thresh) {
                count++;
                if (count >= colThresholdPixels) { left = x; break; }
            }
        }
        if (left >= 0) break;
    }
    if (left < 0) left = scanMinX;

    let right = scanMaxX;
    for (let x = scanMaxX; x >= left; x--) {
        let count = 0;
        for (let y = colScanStartY; y <= colScanEndY; y++) {
            if (luma[y * imgW + x] > thresh) {
                count++;
                if (count >= colThresholdPixels) { right = x; break; }
            }
        }
        if (right === x && count >= colThresholdPixels) break;
    }

    // If active pixels hit the very start of the interior scan boundary, treat that edge as having no black bar (crop = 0)
    const rawLeftSrc = left <= scanMinX ? 0 : Math.max(0, (left - padImgX) * srcPerImgX);
    const rawRightSrc = right >= scanMaxX ? 0 : Math.max(0, ((imgW - 1 - right) - padImgX) * srcPerImgX);
    const rawTopSrc = top <= scanMinY ? 0 : Math.max(0, (top - padImgY) * srcPerImgY);
    const rawBottomSrc = bottom >= scanMaxY ? 0 : Math.max(0, ((imgH - 1 - bottom) - padImgY) * srcPerImgY);

    let cropLeft = rawLeftSrc > 0 ? roundCrop(rawLeftSrc + extraMargin, evenPixels) : 0;
    let cropRight = rawRightSrc > 0 ? roundCrop(rawRightSrc + extraMargin, evenPixels) : 0;
    let cropTop = rawTopSrc > 0 ? roundCrop(rawTopSrc + extraMargin, evenPixels) : 0;
    let cropBottom = rawBottomSrc > 0 ? roundCrop(rawBottomSrc + extraMargin, evenPixels) : 0;

    // Safety guard: never allow cropping away >= 92% of width or height
    const maxCropW = Math.max(0, natW - Math.max(16, Math.round(natW * 0.08)));
    const maxCropH = Math.max(0, natH - Math.max(16, Math.round(natH * 0.08)));
    if (cropLeft + cropRight > maxCropW || cropTop + cropBottom > maxCropH) {
        throw new Error('Detected active region is too small to crop safely. Lower the threshold or check the video signal.');
    }

    const activeWidth = Math.max(2, natW - cropLeft - cropRight);
    const activeHeight = Math.max(2, natH - cropTop - cropBottom);
    const detectedBars = (cropLeft + cropRight + cropTop + cropBottom) > 0;

    return {
        cropLeft,
        cropRight,
        cropTop,
        cropBottom,
        activeWidth,
        activeHeight,
        sourceWidth: natW,
        sourceHeight: natH,
        imageWidth: imgW,
        imageHeight: imgH,
        threshold: thresh,
        detectedBars
    };
}

module.exports = {
    decodePng,
    decodeBmp,
    decodeScreenshotLuma,
    computeBorderAutoCropInset,
    detectBlackBars
};
