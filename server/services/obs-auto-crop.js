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

function detectBlackBars(imageInput, {
    sourceWidth = 0,
    sourceHeight = 0,
    threshold = 16,
    minActiveFraction = 0.02,
    margin = 0,
    evenPixels = true
} = {}) {
    const { width: imgW, height: imgH, luma } = decodeScreenshotLuma(imageInput);
    const thresh = Math.max(1, Math.min(120, Math.round(Number(threshold) || 16)));
    const minFrac = Math.max(0.001, Math.min(0.25, Number(minActiveFraction) || 0.02));
    const extraMargin = Math.max(0, Math.min(100, Math.round(Number(margin) || 0)));

    const minRowPixels = Math.max(2, Math.ceil(imgW * minFrac));
    const minColPixels = Math.max(2, Math.ceil(imgH * minFrac));

    let top = -1;
    for (let y = 0; y < imgH; y++) {
        let count = 0;
        const rowOff = y * imgW;
        for (let x = 0; x < imgW; x++) {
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

    let bottom = imgH - 1;
    for (let y = imgH - 1; y >= top; y--) {
        let count = 0;
        const rowOff = y * imgW;
        for (let x = 0; x < imgW; x++) {
            if (luma[rowOff + x] > thresh) {
                count++;
                if (count >= minRowPixels) { bottom = y; break; }
            }
        }
        if (bottom === y && count >= minRowPixels) break;
    }

    const activeRowSpan = Math.max(1, bottom - top + 1);
    const colThresholdPixels = Math.max(2, Math.min(minColPixels, Math.ceil(activeRowSpan * minFrac)));

    let left = -1;
    for (let x = 0; x < imgW; x++) {
        let count = 0;
        for (let y = top; y <= bottom; y++) {
            if (luma[y * imgW + x] > thresh) {
                count++;
                if (count >= colThresholdPixels) { left = x; break; }
            }
        }
        if (left >= 0) break;
    }
    if (left < 0) left = 0;

    let right = imgW - 1;
    for (let x = imgW - 1; x >= left; x--) {
        let count = 0;
        for (let y = top; y <= bottom; y++) {
            if (luma[y * imgW + x] > thresh) {
                count++;
                if (count >= colThresholdPixels) { right = x; break; }
            }
        }
        if (right === x && count >= colThresholdPixels) break;
    }

    const natW = Math.max(2, Math.round(Number(sourceWidth) || imgW));
    const natH = Math.max(2, Math.round(Number(sourceHeight) || imgH));
    const scaleX = natW / imgW;
    const scaleY = natH / imgH;

    let cropLeft = roundCrop(left * scaleX + extraMargin, evenPixels);
    let cropRight = roundCrop(((imgW - 1 - right) * scaleX) + extraMargin, evenPixels);
    let cropTop = roundCrop(top * scaleY + extraMargin, evenPixels);
    let cropBottom = roundCrop(((imgH - 1 - bottom) * scaleY) + extraMargin, evenPixels);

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
    detectBlackBars
};
