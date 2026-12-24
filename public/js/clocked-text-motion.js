export function createClockedTextMotion(node, config) {
    if (!node || !config || config.type === 'none' || node._numAnimWrap || node._numAnimState) return null;
    const shared = window.OverlayShared;
    if (!shared?.applyTextAnimation) return null;
    shared.applyTextAnimation(node, { textAnimation: { ...config, clockDriven: true } }, 'text');
    const animations = node.getAnimations({ subtree: true });
    animations.forEach(animation => animation.pause());
    const once = config.mode === 'once';
    const finishSec = Math.max((config.delay || 0) + (config.speed || 3), ...animations
        .filter(animation => animation.effect?.target?.className !== 'sp-ta-caret')
        .map(animation => Number.isFinite(animation.effect?.getComputedTiming().endTime) ? animation.effect.getComputedTiming().endTime / 1000 : 0));
    let last = -1;
    return {
        finishSec,
        seek(timeSec) {
            const time = Math.max(0, timeSec);
            if (time === last) return;
            last = time;
            node._textAnimHandle?.seek?.(time);
            animations.forEach(animation => { animation.currentTime = time * 1000; });
        },
        active: timeSec => timeSec >= (config.delay || 0) && (!once || timeSec < finishSec),
        destroy() {
            animations.forEach(animation => animation.cancel());
            shared.applyTextAnimation(node, { textAnimation: { type: 'none' } }, 'text');
        }
    };
}
