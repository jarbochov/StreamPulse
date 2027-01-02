import '../overlay-fit.js';

// Runs a text fit once the display has a size, and again when its size or the loaded fonts change.
// cleanupNode() releases both hooks with the display.
export function fitWhenSized(node, getTargets) {
    const { StreamPulseFit, ResizeObserver } = globalThis;
    if (!StreamPulseFit || typeof ResizeObserver !== 'function') return;
    const run = () => StreamPulseFit.fit(getTargets());
    node._fitObserver = new ResizeObserver(run);
    node._fitObserver.observe(node);
    const stop = StreamPulseFit.watch(() => {
        if (node.isConnected) run();
        else stop();
    });
    node._cleanup = stop;
}
