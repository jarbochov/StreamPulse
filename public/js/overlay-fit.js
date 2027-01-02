// Shrink-to-fit for broadcast text that wraps inside a fixed space. CSS opts in with font-size: calc(<size> * var(--fit, 1)).
(function (root) {
    'use strict';
    if (root.StreamPulseFit) return;

    const STEPS = 6;

    function wraps(el) {
        const range = document.createRange();
        range.selectNodeContents(el);
        const rects = [...range.getClientRects()].filter(rect => rect.width && rect.height);
        return rects.some(rect => rect.top > rects[0].top + rects[0].height * 0.6);
    }

    function overflow(box) {
        let extra = Math.max(box.scrollHeight - box.clientHeight, box.scrollWidth - box.clientWidth, 0);
        // Centered and end-aligned content also overflows upwards, which scrollHeight does not report.
        const style = getComputedStyle(box);
        const bounds = box.getBoundingClientRect();
        const zoom = bounds.height / box.offsetHeight || 1;
        const top = bounds.top + (box.clientTop + parseFloat(style.paddingTop)) * zoom;
        const bottom = bounds.top + (box.clientTop + box.clientHeight - parseFloat(style.paddingBottom)) * zoom;
        for (const child of box.children) {
            const rect = child.getBoundingClientRect();
            if (!rect.height || ['absolute', 'fixed'].includes(getComputedStyle(child).position)) continue;
            extra = Math.max(extra, (top - rect.top) / zoom, (rect.bottom - bottom) / zoom);
        }
        return extra;
    }

    // targets: [{ box, text: [elements], min }]. Only text that wraps is shrunk, so short text is never touched.
    // Targets are measured in lockstep to keep layout passes constant regardless of how many there are.
    function fit(targets) {
        const write = (job, scale) => job.text.forEach(el => el.style.setProperty('--fit', String(scale)));
        let jobs = targets.filter(target => target.box).map(target => ({ box: target.box, min: target.min || 0.4, text: [...target.text] }));
        for (const job of jobs) job.text.forEach(el => el.style.removeProperty('--fit'));
        jobs = jobs.filter(job => {
            if (!job.box.clientHeight || overflow(job.box) <= 1) return false;
            job.text = job.text.filter(wraps);
            return job.text.length > 0;
        });
        if (!jobs.length) return;

        for (const job of jobs) write(job, job.min);
        for (const job of jobs) {
            job.allowed = Math.max(1, overflow(job.box) + 0.5);
            job.low = job.min;
            job.high = 1;
        }
        for (let step = 0; step < STEPS; step++) {
            for (const job of jobs) write(job, (job.low + job.high) / 2);
            for (const job of jobs) {
                const middle = (job.low + job.high) / 2;
                if (overflow(job.box) <= job.allowed) job.low = middle;
                else job.high = middle;
            }
        }
        for (const job of jobs) write(job, job.low);
    }

    // Re-runs a fit when the viewport or the loaded fonts change. Returns a cleanup function.
    function watch(run) {
        let frame = 0;
        const schedule = () => {
            if (!frame) frame = requestAnimationFrame(() => { frame = 0; run(); });
        };
        root.addEventListener('resize', schedule);
        document.fonts?.addEventListener?.('loadingdone', schedule);
        return () => {
            cancelAnimationFrame(frame);
            root.removeEventListener('resize', schedule);
            document.fonts?.removeEventListener?.('loadingdone', schedule);
        };
    }

    root.StreamPulseFit = { fit, watch };
})(globalThis);
