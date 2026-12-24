import { escapeMotionHtml as esc } from '../motion-controls.js';

export function cueThumbnail(block, project) {
    const config = block.composite;
    const width = config?.canvasWidth || project.canvas.width, height = config?.canvasHeight || project.canvas.height;
    const text = (value, x, y, size, color, weight = 400) => `<text x="${x}" y="${y}" fill="${esc(color || '#FFFFFF')}" font-size="${size}" font-weight="${weight}" text-anchor="middle" dominant-baseline="central">${esc(value)}</text>`;
    const elements = config ? config.elements.filter(element => element.enabled).map(element => {
        const x = element.x / 100 * width, y = element.y / 100 * height;
        const w = element.width / 100 * width, h = element.height / 100 * height;
        const surface = element.bgMode !== 'transparent' ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${esc(element.bgColor)}" rx="${element.radius}"/>` : '';
        const content = element.type === 'image' ? `<image href="${esc(element.mediaUrl)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet"/>`
            : element.type === 'icon' ? '' : text(element.text, x + w / 2, y + h / 2, element.fontSize, element.color, element.fontWeight);
        return `<g opacity="${element.opacity}">${surface}${content}</g>`;
    }).join('') : text(block.title || block.content || block.type, width / 2, height / 2, Math.min(60, width / Math.max(12, (block.title || block.type).length)), project.theme.headingColor);
    return `<svg class="cs-cue-thumbnail" viewBox="0 0 ${width} ${height}" aria-hidden="true" focusable="false"><rect width="${width}" height="${height}" fill="${esc(project.background.color1 || '#142033')}"/>${elements}</svg>`;
}
