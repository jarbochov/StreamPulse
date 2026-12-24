export function applyCreditTextEffects(node, owner, color, legacyShadow = '0 4px 20px rgba(0,0,0,0.75)') {
    const effects = owner.textEffects;
    if (!effects) {
        if (owner.textShadow) node.style.textShadow = legacyShadow;
        return;
    }
    node.style.webkitTextStrokeWidth = `${effects.outlineEnabled ? effects.outlineWidth : 0}px`;
    node.style.webkitTextStrokeColor = color(effects.outlineColor);
    node.style.paintOrder = 'stroke fill';
    node.style.textShadow = effects.shadowEnabled
        ? `${effects.shadowX}px ${effects.shadowY}px ${effects.shadowBlur}px ${color(effects.shadowColor)}`
        : 'none';
}
