export const gradients = [
  ['蜜桃汽水', '#ffd6b5', '#f4a3b9'], ['薄荷森林', '#c6edd5', '#74b9a0'],
  ['晴空来信', '#c4e4ff', '#8aabef'], ['暮色薰衣草', '#dac9f7', '#a7b8ef'],
  ['落日橘子', '#ffd37d', '#f68d80'], ['莓果派对', '#f1bbdc', '#b497ed'],
  ['深海微光', '#275b70', '#142b46'], ['燕麦拿铁', '#ede4d3', '#c5b8a6'],
];
export const defaultBeauty = { type: 'gradient', start: '#ffd6b5', end: '#f4a3b9', padding: 48, radius: 16, shadow: 32, frame: false };
export const MAX_PIXELS = 40_000_000;

export function canvas(width, height) {
  width = Math.max(1, Math.round(width)); height = Math.max(1, Math.round(height));
  if (width * height > MAX_PIXELS || width > 32760 || height > 32760) throw new Error('图片超过 4000 万像素或单边超过 32760 像素，请缩小截图范围');
  const result = document.createElement('canvas');
  result.width = width; result.height = height;
  return result;
}

export function normalizedRect(start, end) {
  return { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), w: Math.abs(end.x - start.x), h: Math.abs(end.y - start.y) };
}

function mark(ctx, item, crop) {
  const { type, color, size, x, y, w, h } = item;
  ctx.save();
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = size;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  if (type === 'rect') ctx.rect(x, y, w, h);
  if (type === 'ellipse') ctx.ellipse(x + w / 2, y + h / 2, Math.max(.5, w / 2), Math.max(.5, h / 2), 0, 0, Math.PI * 2);
  if (type === 'pen') {
    const points = item.points;
    ctx.moveTo(points[0].x, points[0].y);
    if (points.length === 1) ctx.lineTo(points[0].x + .1, points[0].y);
    for (const point of points.slice(1)) ctx.lineTo(point.x, point.y);
  }
  if (type === 'arrow') {
    const angle = Math.atan2(item.end.y - y, item.end.x - x);
    const head = Math.max(12, size * 3.5);
    ctx.moveTo(x, y); ctx.lineTo(item.end.x, item.end.y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(item.end.x, item.end.y);
    ctx.lineTo(item.end.x - head * Math.cos(angle - Math.PI / 6), item.end.y - head * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(item.end.x - head * Math.cos(angle + Math.PI / 6), item.end.y - head * Math.sin(angle + Math.PI / 6));
    ctx.closePath(); ctx.fill();
  }
  if (type === 'number') {
    const radius = Math.max(12, size * 3);
    ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = `600 ${radius * 1.3}px "Segoe UI",sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(item.number), x, y + .5);
  }
  if (type === 'text') {
    const fontSize = Math.max(16, size * 5);
    ctx.font = `600 ${fontSize}px "Segoe UI","Microsoft YaHei UI",sans-serif`;
    ctx.textBaseline = 'top';
    item.text.split('\n').forEach((line, index) => ctx.fillText(line, x, y + index * fontSize * 1.35));
  }
  if (type === 'mosaic' && w >= 1 && h >= 1) {
    const block = Math.max(12, size * 4);
    const left = Math.max(crop.x, x), top = Math.max(crop.y, y);
    const width = Math.min(crop.x + crop.w, x + w) - left;
    const height = Math.min(crop.y + crop.h, y + h) - top;
    if (width > 0 && height > 0) {
      const sample = canvas(Math.max(1, Math.floor(width / block)), Math.max(1, Math.floor(height / block)));
      const small = sample.getContext('2d');
      small.drawImage(ctx.canvas, left - crop.x, top - crop.y, width, height, 0, 0, sample.width, sample.height);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(sample, left, top, width, height);
    }
  }
  if (['rect', 'ellipse', 'pen'].includes(type)) ctx.stroke();
  ctx.restore();
}

export function artwork(source, crop, marks, draft = null) {
  const result = canvas(crop.w, crop.h), ctx = result.getContext('2d');
  ctx.translate(-crop.x, -crop.y);
  ctx.drawImage(source, 0, 0);
  for (const item of draft ? [...marks, draft] : marks) mark(ctx, item, crop);
  return result;
}

export function beautify(input, settings) {
  const { type, start, end, padding, radius, shadow, frame } = settings;
  const titleHeight = frame ? 32 : 0;
  const result = canvas(input.width + padding * 2, input.height + padding * 2 + titleHeight);
  const ctx = result.getContext('2d');
  let background = start;
  if (type !== 'none') {
    if (type === 'gradient') {
      background = ctx.createLinearGradient(0, 0, result.width, result.height);
      background.addColorStop(0, start); background.addColorStop(1, end);
    }
    ctx.fillStyle = background; ctx.fillRect(0, 0, result.width, result.height);
  }
  const r = Math.min(radius, input.width / 2, (input.height + titleHeight) / 2);
  ctx.save();
  ctx.shadowColor = '#18202b55'; ctx.shadowBlur = shadow; ctx.shadowOffsetY = shadow / 3;
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.roundRect(padding, padding, input.width, input.height + titleHeight, r); ctx.fill();
  ctx.restore();
  ctx.save(); ctx.beginPath(); ctx.roundRect(padding, padding, input.width, input.height + titleHeight, r); ctx.clip();
  // Repaint the backdrop inside the shadow caster so transparent inputs stay transparent
  // over the chosen background instead of turning into a white rectangle.
  ctx.clearRect(padding, padding, input.width, input.height + titleHeight);
  if (type !== 'none') {
    ctx.fillStyle = background; ctx.fillRect(padding, padding, input.width, input.height + titleHeight);
  }
  if (frame) {
    ctx.fillStyle = '#f8f8fa'; ctx.fillRect(padding, padding, input.width, titleHeight);
    for (const [index, color] of ['#ff625a', '#ffbd44', '#00c84a'].entries()) {
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(padding + 16 + index * 17, padding + 16, 4.5, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.drawImage(input, padding, padding + titleHeight); ctx.restore();
  return result;
}

export function toBlob(input) {
  return new Promise((resolve, reject) => input.toBlob(blob => blob ? resolve(blob) : reject(new Error('无法编码 PNG 图片')), 'image/png'));
}

export async function loadImage(input) {
  const url = input instanceof Blob ? URL.createObjectURL(input) : input;
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || image.naturalWidth * image.naturalHeight > MAX_PIXELS) throw new Error('图片尺寸无效或超过 4000 万像素');
    const result = canvas(image.naturalWidth, image.naturalHeight);
    result.getContext('2d').drawImage(image, 0, 0);
    return result;
  } finally { if (input instanceof Blob) URL.revokeObjectURL(url); }
}

export function makeDemo() {
  const result = canvas(720, 420), ctx = result.getContext('2d');
  ctx.fillStyle = '#fffdf8'; ctx.fillRect(0, 0, 720, 420);
  ctx.fillStyle = '#f1f1eb'; ctx.fillRect(0, 0, 720, 42);
  ctx.font = '12px "Segoe UI",sans-serif'; ctx.fillStyle = '#7a817c'; ctx.fillText('a little moment, beautifully captured', 26, 27);
  ctx.fillStyle = '#ddebdc'; ctx.beginPath(); ctx.roundRect(42, 82, 200, 292, 18); ctx.fill();
  ctx.fillStyle = '#7a9c83'; ctx.beginPath(); ctx.arc(142, 208, 55, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#fffdf8'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(118, 208); ctx.lineTo(136, 226); ctx.lineTo(170, 190); ctx.stroke();
  ctx.fillStyle = '#346c62'; ctx.font = '600 14px "Microsoft YaHei UI",sans-serif'; ctx.fillText('留住这一刻', 280, 116);
  ctx.fillStyle = '#29332c'; ctx.font = '600 32px "Microsoft YaHei UI",sans-serif'; ctx.fillText('一点灵感，', 280, 173); ctx.fillText('值得好好收藏。', 280, 219);
  ctx.fillStyle = '#727c75'; ctx.font = '15px "Microsoft YaHei UI",sans-serif'; ctx.fillText('截图 · 标注 · 美化 · 分享', 282, 268);
  ctx.fillStyle = '#e9eee4'; ctx.beginPath(); ctx.roundRect(280, 309, 140, 38, 8); ctx.fill();
  ctx.fillStyle = '#346c62'; ctx.font = '13px "Microsoft YaHei UI",sans-serif'; ctx.fillText('每一张，都好看', 302, 333);
  return result;
}
