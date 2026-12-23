export function reuseCreditMedia(current, next) {
    const replacements = new Map();
    const candidates = [...current.querySelectorAll('video, img')];
    for (const media of next.querySelectorAll('video, img')) {
        const index = candidates.findIndex(old => old.tagName === media.tagName &&
            old.getAttribute('src') === media.getAttribute('src') && old.className === media.className);
        if (index < 0) continue;
        const old = candidates.splice(index, 1)[0];
        old.style.cssText = media.style.cssText;
        if (old.tagName === 'VIDEO') {
            old.muted = media.muted;
            old.volume = media.volume;
            old.loop = media.loop;
            old.playbackRate = media.playbackRate;
            media.pause();
            media.removeAttribute('src');
            media.load();
        }
        media.replaceWith(old);
        replacements.set(media, old);
    }
    return replacements;
}

export function replaceCreditLiveNode(current, next) {
    const replacements = reuseCreditMedia(current, next);
    current.replaceWith(next);
    for (const video of current.querySelectorAll('video')) {
        video.pause();
        video.removeAttribute('src');
        video.load();
    }
    return replacements;
}
