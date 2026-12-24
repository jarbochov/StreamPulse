'use strict';
/* global window, document */

const fs = require('fs');
const path = require('path');
const { spawn, execFile, execFileSync } = require('child_process');
const { promisify } = require('util');
const AdmZip = require('adm-zip');
const { buildAudioGainExpression } = require('../../shared/credit-suite-audio.cjs');
const execFileAsync = promisify(execFile);

const EXPORT_FORMATS = Object.freeze({
    mp4: { ext: '.mp4', mime: 'video/mp4', label: 'MP4 (H.264)', alpha: false, needsFfmpeg: true },
    'webm-alpha': { ext: '.webm', mime: 'video/webm', label: 'WebM (VP9 + Alpha)', alpha: true, needsFfmpeg: true },
    'prores-alpha': { ext: '.mov', mime: 'video/quicktime', label: 'ProRes 4444 (.mov + Alpha)', alpha: true, needsFfmpeg: true },
    'png-sequence': { ext: '.zip', mime: 'application/zip', label: 'PNG Frame Sequence (.zip)', alpha: true, needsFfmpeg: false },
    'full-png': { ext: '.png', mime: 'image/png', label: 'Full Tall Credits (.png)', alpha: true, needsFfmpeg: false },
    'section-pngs': { ext: '.zip', mime: 'application/zip', label: 'Section PNGs Bundle (.zip)', alpha: true, needsFfmpeg: false }
});

function detectFfmpegCapabilities() {
    const candidates = [process.env.FFMPEG_PATH, 'ffmpeg', '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg'].filter(Boolean);
    for (const bin of candidates) {
        try {
            const verOut = execFileSync(bin, ['-version'], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] });
            const encodersOut = execFileSync(bin, ['-encoders'], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] });
            return {
                available: true,
                path: bin,
                version: (verOut.split('\n')[0] || '').trim(),
                encoders: {
                    libx264: /\blibx264\b/.test(encodersOut),
                    libvpxVp9: /\blibvpx-vp9\b/.test(encodersOut),
                    proresKs: /\bprores_ks\b/.test(encodersOut)
                }
            };
        } catch { /* try next candidate */ }
    }
    return {
        available: false,
        path: '',
        version: '',
        encoders: { libx264: false, libvpxVp9: false, proresKs: false }
    };
}

function slugify(str) {
    return String(str || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 64) || 'credits';
}

function createCreditSuiteExporter(options = {}) {
    const exportsDir = options.exportsDir || path.resolve(__dirname, '../../data/credit-suite/exports');
    const assetsDir = options.assetsDir || path.resolve(__dirname, '../../data/custom-overlay-assets');
    const getBaseUrl = typeof options.getBaseUrl === 'function' ? options.getBaseUrl : () => 'http://127.0.0.1:3000';
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};

    let cachedCaps = null;
    let audioFilterOptionPromise = null;
    const jobs = new Map();

    function getCapabilities(forceRefresh = false) {
        if (!cachedCaps || forceRefresh) {
            cachedCaps = detectFfmpegCapabilities();
            audioFilterOptionPromise = null;
        }
        return {
            ffmpeg: cachedCaps,
            formats: EXPORT_FORMATS
        };
    }

    function serializeJob(job) {
        if (!job) return null;
        return {
            id: job.id,
            projectId: job.projectId,
            projectName: job.projectName,
            format: job.format,
            status: job.status,
            phase: job.phase,
            percent: job.percent,
            frame: job.frame,
            totalFrames: job.totalFrames,
            etaSec: job.etaSec,
            fileName: job.fileName,
            fileSize: job.fileSize,
            error: job.error,
            createdAt: job.createdAt,
            finishedAt: job.finishedAt,
            downloadUrl: job.status === 'done' ? `/api/credit-suite/export/${encodeURIComponent(job.id)}/download` : ''
        };
    }

    function emitProgress(job) {
        onProgress(serializeJob(job));
    }

    function getJob(id) {
        return serializeJob(jobs.get(id));
    }

    function getJobFile(id) {
        const job = jobs.get(id);
        if (!job || job.status !== 'done' || !job.filePath || !fs.existsSync(job.filePath)) return null;
        const spec = EXPORT_FORMATS[job.format] || EXPORT_FORMATS.mp4;
        return { filePath: job.filePath, fileName: job.fileName, mime: spec.mime };
    }

    function cancelJob(id) {
        const job = jobs.get(id);
        if (!job) return false;
        if (job.status === 'running' || job.status === 'queued') {
            job.cancelled = true;
            job.status = 'cancelled';
            job.phase = 'Cancelled';
            try { job.ffmpegProc?.kill('SIGKILL'); } catch {}
            emitProgress(job);
            return true;
        }
        return false;
    }

    function pruneOldExports() {
        try {
            fs.mkdirSync(exportsDir, { recursive: true });
            const activeFiles = new Set();
            for (const j of jobs.values()) {
                if (j.status === 'running' || j.status === 'queued') activeFiles.add(j.filePath);
            }
            const entries = fs.readdirSync(exportsDir)
                .filter(name => !name.startsWith('.tmp-'))
                .map(name => ({ name, full: path.join(exportsDir, name), mtime: fs.statSync(path.join(exportsDir, name)).mtimeMs }))
                .sort((a, b) => b.mtime - a.mtime);
            for (const stale of entries.slice(20)) {
                if (activeFiles.has(stale.full)) continue;
                try { fs.unlinkSync(stale.full); } catch {}
            }
            // Evict old finished job metadata so the jobs Map stays bounded
            if (jobs.size > 30) {
                const completed = [...jobs.values()]
                    .filter(j => j.status !== 'running' && j.status !== 'queued')
                    .sort((a, b) => Date.parse(a.createdAt || 0) - Date.parse(b.createdAt || 0));
                while (jobs.size > 30 && completed.length) {
                    jobs.delete(completed.shift().id);
                }
            }
        } catch { /* ignore */ }
    }

    function resolveLocalAudioPath(mediaUrl) {
        const s = String(mediaUrl || '').trim();
        if (!s.startsWith('/custom-overlay-assets/')) return '';
        let decoded = '';
        try {
            decoded = decodeURIComponent(s.slice('/custom-overlay-assets/'.length).split('?')[0]);
        } catch {
            decoded = s.slice('/custom-overlay-assets/'.length).split('?')[0];
        }
        const safeName = path.basename(decoded);
        if (!safeName || safeName === '.' || safeName === '..') return '';
        const rootDir = path.resolve(assetsDir);
        const full = path.resolve(rootDir, safeName);
        if (!full.startsWith(rootDir + path.sep)) return '';
        return fs.existsSync(full) ? full : '';
    }

    function buildAtempoChain(rate) {
        let r = Math.max(0.25, Math.min(4, Number(rate) || 1));
        if (Math.abs(r - 1) <= 0.01) return [];
        const stages = [];
        while (r > 2.0) {
            stages.push('atempo=2.0');
            r /= 2.0;
        }
        while (r < 0.5) {
            stages.push('atempo=0.5');
            r /= 0.5;
        }
        if (Math.abs(r - 1) > 1e-6) {
            stages.push(`atempo=${r.toFixed(6)}`);
        }
        return stages;
    }

    function buildFfmpegArgs(format, fps, outPath, { audioClips = [], durationSec = 10 } = {}) {
        const base = ['-y', '-f', 'image2pipe', '-vcodec', 'png', '-r', String(fps), '-i', '-'];

        const resolvedAudio = [];
        for (const ac of (Array.isArray(audioClips) ? audioClips : [])) {
            if (ac?.audioMuted) continue;
            const filePath = resolveLocalAudioPath(ac?.mediaUrl);
            if (!filePath) continue;
            const clipDur = Number(ac.durationSec) || 0;
            if (clipDur < 0.01) continue;
            resolvedAudio.push({ ...ac, filePath, durationSec: clipDur });
        }

        const audioInputArgs = [];
        const audioFilterArgs = [];
        const audioCodecArgs = [];

        if (resolvedAudio.length > 0) {
            const filterChains = [];
            const labels = [];
            const totalDur = Math.max(0.5, Number(durationSec) || 10);

            resolvedAudio.forEach((ac, idx) => {
                const inputIndex = idx + 1;
                if (ac.audioLoop) audioInputArgs.push('-stream_loop', '-1');
                audioInputArgs.push('-i', ac.filePath);

                const rate = Math.max(0.25, Math.min(4, Number(ac.audioRate) || 1));
                const startOff = Math.max(0, Number(ac.audioStartSec) || 0);
                const clipDur = Math.max(0.01, Number(ac.durationSec) || 1);
                const sourceDur = clipDur * rate;
                const fadeIn = Math.max(0, Math.min(Number(ac.audioFadeInSec) || 0, clipDur * 0.5));
                const fadeOut = Math.max(0, Math.min(Number(ac.audioFadeOutSec) || 0, clipDur * 0.5));
                const vol = Math.max(0, Math.min(1, (ac.audioVolume ?? 80) / 100));
                const delayMs = Math.max(0, Math.round((Number(ac.startSec) || 0) * 1000));

                const steps = [
                    'aformat=sample_rates=48000:channel_layouts=stereo',
                    `atrim=start=${startOff.toFixed(6)}:duration=${sourceDur.toFixed(6)}`,
                    'asetpts=PTS-STARTPTS',
                    ...buildAtempoChain(rate),
                    `apad=whole_dur=${clipDur.toFixed(6)}`,
                    `atrim=duration=${clipDur.toFixed(6)}`
                ];
                if (ac.audioGainPoints?.length || ac.audioFadeOffsetSec || ac.audioFadeDurationSec) {
                    steps.push(`aeval=exprs='val(ch)*(${buildAudioGainExpression(ac, clipDur)})':c=same`);
                } else {
                    if (fadeIn > 0.001) steps.push(`afade=t=in:st=0:d=${fadeIn.toFixed(6)}`);
                    if (fadeOut > 0.001) steps.push(`afade=t=out:st=${Math.max(0, clipDur - fadeOut).toFixed(6)}:d=${fadeOut.toFixed(6)}`);
                    steps.push(`volume=${vol.toFixed(6)}`);
                }
                if (delayMs > 0) steps.push(`adelay=${delayMs}|${delayMs}`);

                const lbl = `a${idx}`;
                labels.push(`[${lbl}]`);
                filterChains.push(`[${inputIndex}:a]${steps.join(',')}[${lbl}]`);
            });

            if (labels.length === 1) {
                filterChains.push(`${labels[0]}apad=whole_dur=${totalDur.toFixed(3)},atrim=0:${totalDur.toFixed(3)}[aout]`);
            } else {
                filterChains.push(`${labels.join('')}amix=inputs=${labels.length}:duration=longest:normalize=0,apad=whole_dur=${totalDur.toFixed(3)},atrim=0:${totalDur.toFixed(3)}[aout]`);
            }

            audioFilterArgs.push('-filter_complex', filterChains.join(';'), '-map', '0:v:0', '-map', '[aout]');
            if (format === 'mp4') {
                audioCodecArgs.push('-c:a', 'aac', '-b:a', '192k');
            } else if (format === 'webm-alpha') {
                audioCodecArgs.push('-c:a', 'libopus', '-b:a', '160k');
            } else if (format === 'prores-alpha') {
                audioCodecArgs.push('-c:a', 'pcm_s16le');
            }
        }

        if (format === 'mp4') {
            return [
                ...base,
                ...audioInputArgs,
                ...audioFilterArgs,
                '-c:v', 'libx264',
                '-preset', 'medium',
                '-crf', '18',
                '-pix_fmt', 'yuv420p',
                ...audioCodecArgs,
                '-movflags', '+faststart',
                outPath
            ];
        }
        if (format === 'webm-alpha') {
            return [
                ...base,
                ...audioInputArgs,
                ...audioFilterArgs,
                '-c:v', 'libvpx-vp9',
                '-pix_fmt', 'yuva420p',
                '-auto-alt-ref', '0',
                '-b:v', '0',
                '-crf', '24',
                '-deadline', 'good',
                '-cpu-used', '3',
                ...audioCodecArgs,
                outPath
            ];
        }
        if (format === 'prores-alpha') {
            return [
                ...base,
                ...audioInputArgs,
                ...audioFilterArgs,
                '-c:v', 'prores_ks',
                '-profile:v', '4444',
                '-vendor', 'apl0',
                '-bits_per_mb', '8000',
                '-pix_fmt', 'yuva444p10le',
                ...audioCodecArgs,
                outPath
            ];
        }
        throw new Error(`Unsupported FFmpeg format "${format}"`);
    }

    async function runExportJob(job, project, opts) {
        fs.mkdirSync(exportsDir, { recursive: true });
        pruneOldExports();

        const format = job.format;
        const spec = EXPORT_FORMATS[format];
        const caps = getCapabilities().ffmpeg;
        if (spec.needsFfmpeg && !caps.available) {
            throw new Error('FFmpeg was not found on this system. Install FFmpeg (e.g. brew install ffmpeg) to export video files.');
        }
        if (format === 'mp4' && !caps.encoders?.libx264) {
            throw new Error('FFmpeg libx264 encoder is unavailable on this system.');
        }
        if (format === 'webm-alpha' && !caps.encoders?.libvpxVp9) {
            throw new Error('FFmpeg libvpx-vp9 encoder is unavailable on this system.');
        }
        if (format === 'prores-alpha' && !caps.encoders?.proresKs) {
            throw new Error('FFmpeg prores_ks encoder is unavailable on this system.');
        }

        let width = Math.max(320, Math.min(3840, Math.round(Number(opts.width) || project.canvas?.width || 1920)));
        let height = Math.max(240, Math.min(2160, Math.round(Number(opts.height) || project.canvas?.height || 1080)));
        // yuv420p / yuva420p require even dimensions
        if (format === 'mp4' || format === 'webm-alpha') {
            width = width & ~1;
            height = height & ~1;
        }
        const fps = [24, 30, 60].includes(Number(opts.fps)) ? Number(opts.fps) : (project.canvas?.fps || 30);
        const bgOverride = opts.bgOverride || (spec.alpha && opts.transparent ? 'transparent' : '');
        const omitBackground = Boolean(bgOverride === 'transparent' || (spec.alpha && (project.background?.type === 'transparent' || opts.transparent)));

        const puppeteer = require('puppeteer');
        let browser = null;
        let page = null;
        let ffmpegProc = null;
        let ffmpegDonePromise = null;
        let seqTmpDir = null;
        let audioFilterFile = null;

        try {
            job.status = 'running';
            job.phase = 'Launching headless Chromium renderer';
            emitProgress(job);

            browser = await puppeteer.launch({
                headless: true,
                args: ['--no-sandbox', '--disable-setuid-sandbox', '--autoplay-policy=no-user-gesture-required']
            });
            page = await browser.newPage();
            await page.setViewport({ width, height, deviceScaleFactor: 1 });
            await page.evaluateOnNewDocument(snapshot => { window.__creditSuiteProjectSnapshot = snapshot; }, project);

            const params = new URLSearchParams({
                project: project.id,
                export: '1',
                w: String(width),
                h: String(height)
            });
            if (bgOverride) params.set('bg', bgOverride);
            if (opts.chromaColor) params.set('chroma', opts.chromaColor);
            if (format === 'full-png' || format === 'section-pngs') params.set('static', '1');

            const url = `${getBaseUrl()}/overlays/credit-suite.html?${params.toString()}`;
            job.phase = 'Loading credits sequence & fonts';
            emitProgress(job);

            await page.goto(url, { waitUntil: 'networkidle0', timeout: 45000 });
            await page.waitForFunction(() => Boolean(window.__creditSuiteReady), { timeout: 20000 });
            const renderError = await page.evaluate(() => window.__creditSuiteError || '');
            if (renderError) throw new Error(`Credit Suite renderer: ${renderError}`);
            await page.evaluate(async () => {
                if (document.fonts && document.fonts.ready) {
                    try { await document.fonts.ready; } catch {}
                }
            });

            if (job.cancelled) return;

            // Static Full Tall PNG Export
            if (format === 'full-png') {
                job.phase = 'Rendering full credits PNG';
                job.percent = 50;
                emitProgress(job);
                const info = await page.evaluate(() => window.__creditSuitePrepareStaticSheet?.() || { width: 1920, height: 1080 });
                const sheetH = Math.max(height, Math.min(16000, Math.ceil(info.height || height)));
                await page.setViewport({ width, height: sheetH, deviceScaleFactor: 1 });
                await page.evaluate(() => window.__creditSuiteRefit?.());
                await page.screenshot({ path: job.filePath, type: 'png', omitBackground, fullPage: true });
                job.fileSize = fs.statSync(job.filePath).size;
                job.percent = 100;
                job.status = 'done';
                job.phase = 'Complete';
                job.finishedAt = new Date().toISOString();
                emitProgress(job);
                return;
            }

            // Static Section PNGs ZIP Export
            if (format === 'section-pngs') {
                const blockList = await page.evaluate(() => window.__creditSuiteListStaticBlocks?.() || []);
                if (!blockList.length) throw new Error('No exportable sections found in this project');
                const zip = new AdmZip();
                job.totalFrames = blockList.length;
                for (let i = 0; i < blockList.length; i++) {
                    if (job.cancelled) return;
                    const blk = blockList[i];
                    job.frame = i + 1;
                    job.percent = Math.round(((i + 1) / blockList.length) * 95);
                    job.phase = `Rendering section ${i + 1} / ${blockList.length}: ${blk.title || blk.type}`;
                    emitProgress(job);

                    const dim = await page.evaluate(id => window.__creditSuitePrepareStaticBlock?.(id) || { width: 1920, height: 1080 }, blk.id);
                    const bh = Math.max(height, Math.min(8000, Math.ceil(dim.height || height)));
                    await page.setViewport({ width, height: bh, deviceScaleFactor: 1 });
                    await page.evaluate(() => window.__creditSuiteRefit?.());
                    const buf = await page.screenshot({ type: 'png', omitBackground });
                    const prefix = String(i + 1).padStart(2, '0');
                    zip.addFile(`${prefix}-${slugify(blk.title || blk.type)}.png`, buf);
                }
                job.phase = 'Packaging ZIP archive';
                emitProgress(job);
                zip.writeZip(job.filePath);
                job.fileSize = fs.statSync(job.filePath).size;
                job.percent = 100;
                job.status = 'done';
                job.phase = 'Complete';
                job.finishedAt = new Date().toISOString();
                emitProgress(job);
                return;
            }

            // Frame-accurate animated export (MP4, WebM Alpha, ProRes 4444 Alpha, PNG Sequence ZIP)
            const meta = await page.evaluate(() => window.__creditSuiteGetMeta?.() || { durationSec: 10, audioClips: [] });
            const durationSec = Math.max(0.5, Number(opts.durationSec) || Number(meta.durationSec) || 10);
            const includeAudio = opts.includeAudio !== false;
            const audioClips = includeAudio && Array.isArray(meta.audioClips) ? meta.audioClips : [];
            const totalFrames = Math.max(1, Math.ceil(durationSec * fps));
            job.totalFrames = totalFrames;

            let ffmpegStderr = '';
            let ffmpegClosed = false;
            let ffmpegStdinErr = null;

            if (format === 'png-sequence') {
                seqTmpDir = path.join(exportsDir, `.tmp-${job.id}`);
                fs.mkdirSync(seqTmpDir, { recursive: true });
            } else {
                const args = buildFfmpegArgs(format, fps, job.filePath, { audioClips, durationSec });
                const filterIndex = args.indexOf('-filter_complex');
                if (filterIndex >= 0 && args[filterIndex + 1].length > 50000) {
                    audioFilterFile = path.join(exportsDir, `.audio-${job.id}.txt`);
                    fs.writeFileSync(audioFilterFile, args[filterIndex + 1]);
                    // New FFmpeg builds load option values from files instead of filter_complex_script.
                    audioFilterOptionPromise ||= execFileAsync(caps.path, ['-hide_banner', '-h', 'long'], {
                        encoding: 'utf8', timeout: 3000, maxBuffer: 1024 * 1024
                    }).then(({ stdout }) => /^\s*-filter_complex_script\b/m.test(stdout) ? '-filter_complex_script' : '-/filter_complex').catch(error => {
                        audioFilterOptionPromise = null;
                        throw error;
                    });
                    args.splice(filterIndex, 2, await audioFilterOptionPromise, audioFilterFile);
                }
                if (job.cancelled) return;
                ffmpegProc = spawn(caps.path, args, { stdio: ['pipe', 'ignore', 'pipe'] });
                job.ffmpegProc = ffmpegProc;
                ffmpegProc.stdin.on('error', err => {
                    ffmpegStdinErr = err;
                });
                ffmpegProc.stderr.on('data', chunk => {
                    ffmpegStderr = (ffmpegStderr + chunk.toString('utf8')).slice(-2500);
                });
                ffmpegDonePromise = new Promise((resolve, reject) => {
                    ffmpegProc.on('error', err => {
                        ffmpegClosed = true;
                        reject(err);
                    });
                    ffmpegProc.on('close', code => {
                        ffmpegClosed = true;
                        if (job.cancelled) return resolve();
                        if (code === 0) resolve();
                        else reject(new Error(`FFmpeg exited with code ${code}: ${ffmpegStderr.slice(-400)}`));
                    });
                });
                // Prevent unhandled rejection if we abort before explicitly awaiting ffmpegDonePromise
                ffmpegDonePromise.catch(() => {});
            }

            const startedAt = Date.now();
            job.phase = `Rendering ${totalFrames} frames at ${fps} fps`;
            emitProgress(job);

            const waitForDrain = () => new Promise(resolve => {
                if (ffmpegClosed || job.cancelled || !ffmpegProc?.stdin?.writable) return resolve();
                const done = () => {
                    ffmpegProc?.stdin?.off('drain', done);
                    ffmpegProc?.stdin?.off('error', done);
                    ffmpegProc?.off('close', done);
                    ffmpegProc?.off('error', done);
                    resolve();
                };
                ffmpegProc.stdin.once('drain', done);
                ffmpegProc.stdin.once('error', done);
                ffmpegProc.once('close', done);
                ffmpegProc.once('error', done);
            });

            for (let f = 0; f < totalFrames; f++) {
                if (job.cancelled) break;
                if (ffmpegProc && (ffmpegClosed || ffmpegStdinErr)) {
                    throw ffmpegStdinErr || new Error(`FFmpeg stopped unexpectedly: ${ffmpegStderr.slice(-400)}`);
                }
                const tSec = f / fps;
                await page.evaluate(t => window.__creditSuiteSeek?.(t), tSec);
                const pngBuf = await page.screenshot({ type: 'png', omitBackground });

                if (seqTmpDir) {
                    const framePath = path.join(seqTmpDir, `frame_${String(f + 1).padStart(5, '0')}.png`);
                    fs.writeFileSync(framePath, pngBuf);
                } else if (ffmpegProc && ffmpegProc.stdin.writable && !ffmpegClosed) {
                    const ok = ffmpegProc.stdin.write(pngBuf);
                    if (!ok) await waitForDrain();
                }

                job.frame = f + 1;
                if (f === 0 || (f + 1) % Math.max(1, Math.round(fps / 4)) === 0 || f === totalFrames - 1) {
                    const elapsedSec = (Date.now() - startedAt) / 1000;
                    const fpsActual = (f + 1) / Math.max(0.05, elapsedSec);
                    job.etaSec = Math.max(0, Math.round((totalFrames - (f + 1)) / Math.max(0.1, fpsActual)));
                    job.percent = Math.min(98, Math.round(((f + 1) / totalFrames) * 96));
                    job.phase = `Frame ${f + 1} / ${totalFrames} (${fpsActual.toFixed(1)} fps)`;
                    emitProgress(job);
                }
            }

            if (job.cancelled) {
                try { ffmpegProc?.stdin?.end(); } catch {}
                try { if (fs.existsSync(job.filePath)) fs.unlinkSync(job.filePath); } catch {}
                return;
            }

            if (seqTmpDir) {
                // Close Chromium before ZIP packaging to minimize peak memory footprint
                if (page) { await page.close().catch(() => {}); page = null; }
                if (browser) { await browser.close().catch(() => {}); browser = null; }
                job.phase = 'Packaging PNG sequence ZIP';
                job.percent = 98;
                emitProgress(job);
                const seqZip = new AdmZip();
                seqZip.addLocalFolder(seqTmpDir);
                seqZip.writeZip(job.filePath);
            } else if (ffmpegProc) {
                job.phase = 'Finalizing video container';
                job.percent = 98;
                emitProgress(job);
                ffmpegProc.stdin.end();
                await ffmpegDonePromise;
            }

            job.fileSize = fs.existsSync(job.filePath) ? fs.statSync(job.filePath).size : 0;
            job.percent = 100;
            job.etaSec = 0;
            job.status = 'done';
            job.phase = 'Complete';
            job.finishedAt = new Date().toISOString();
            emitProgress(job);
        } catch (err) {
            if (!job.cancelled) {
                job.status = 'error';
                job.error = err?.message || String(err);
                job.phase = 'Export failed';
                job.finishedAt = new Date().toISOString();
                emitProgress(job);
            }
            try { if (fs.existsSync(job.filePath)) fs.unlinkSync(job.filePath); } catch {}
        } finally {
            if (ffmpegProc && ffmpegProc.exitCode === null) {
                try { ffmpegProc.stdin?.destroy(); } catch {}
                try { ffmpegProc.kill('SIGKILL'); } catch {}
            }
            job.ffmpegProc = null;
            if (audioFilterFile) {
                try { fs.unlinkSync(audioFilterFile); } catch {}
            }
            if (seqTmpDir) {
                try { fs.rmSync(seqTmpDir, { recursive: true, force: true }); } catch {}
            }
            if (page) await page.close().catch(() => {});
            if (browser) await browser.close().catch(() => {});
        }
    }

    function startExport(project, opts = {}) {
        if (project.mode === 'presentation') {
            if (opts.format === 'full-png') throw Object.assign(new Error('Presentations export individual slides. Choose Section PNGs instead of a tall scrolling sheet.'), { statusCode: 400 });
            if (opts.format !== 'section-pngs') require('../../shared/credit-suite-engine.cjs').exportPresentationFrames(project);
        }
        const activeJob = [...jobs.values()].find(j => j.status === 'running' || j.status === 'queued');
        if (activeJob) {
            const err = new Error(`An export job ("${activeJob.fileName}") is already in progress. Wait for it to finish or cancel it first.`);
            err.statusCode = 409;
            throw err;
        }
        const format = EXPORT_FORMATS[opts.format] ? opts.format : 'mp4';
        const spec = EXPORT_FORMATS[format];
        const id = `exp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
        const safeBase = slugify(project.name || project.id);
        const fileName = `${safeBase}-${format}${spec.ext}`;
        const filePath = path.join(exportsDir, `${id}-${fileName}`);

        const job = {
            id,
            projectId: project.id,
            projectName: project.name,
            format,
            status: 'queued',
            phase: 'Queued',
            percent: 0,
            frame: 0,
            totalFrames: 0,
            etaSec: null,
            fileName,
            filePath,
            fileSize: 0,
            error: '',
            cancelled: false,
            ffmpegProc: null,
            createdAt: new Date().toISOString(),
            finishedAt: ''
        };
        jobs.set(id, job);
        emitProgress(job);

        // Fire asynchronously without blocking HTTP response
        setImmediate(() => {
            runExportJob(job, project, opts).catch(() => {});
        });

        return serializeJob(job);
    }

    function cancelAll() {
        let count = 0;
        for (const id of jobs.keys()) {
            if (cancelJob(id)) count++;
        }
        return count;
    }

    return {
        EXPORT_FORMATS,
        getCapabilities,
        startExport,
        getJob,
        getJobFile,
        cancelJob,
        cancelAll,
        buildFfmpegArgs
    };
}

module.exports = { createCreditSuiteExporter, EXPORT_FORMATS };
