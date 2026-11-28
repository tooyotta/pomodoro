// 1080×1920 story images drawn on a canvas, matching the iOS ShareCard.
import { LOWER, PALETTES, sandPaths } from './sand.js';
import { dayKey, level, weeks } from './logic.js';

const W = 1080, H = 1920;
export const GRASS = ['rgba(255,255,255,0.08)', 'rgba(238,233,224,0.24)', 'rgba(238,233,224,0.45)', 'rgba(238,233,224,0.7)', '#eee9e0'];

let glassImage;
function loadGlass() {
  glassImage ||= new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = 'assets/glass-alpha.png';
  });
  return glassImage;
}

const minutesLabel = m => m >= 60 ? `${Math.floor(m / 60)}時間${m % 60}分` : `${m}分`;

export async function renderShare({ count, minutes, streak, days, sticker, now = Date.now() }) {
  await document.fonts.ready;
  const glass = await loadGlass();
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const font = (weight, size) => `${weight} ${size}px "Geist","Noto Sans JP",system-ui,sans-serif`;
  ctx.textAlign = 'center';

  if (!sticker) {
    ctx.fillStyle = '#0b0b0d';
    ctx.fillRect(0, 0, W, H);
    const glow = ctx.createRadialGradient(W / 2, H * 0.3, 30, W / 2, H * 0.3, 1080);
    glow.addColorStop(0, 'rgba(238,233,224,0.16)');
    glow.addColorStop(1, 'rgba(238,233,224,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
  } else {
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 18;
  }

  const date = new Date(now);
  ctx.fillStyle = 'rgba(255,255,255,0.78)';
  ctx.font = font(500, 44);
  ctx.fillText(date.toLocaleDateString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' }), W / 2, 196);

  // Hourglass: sand pile drawn in glass space, then the see-through glass over it.
  const gh = 588, gw = gh * 2 / 3, gx = (W - gw) / 2, gy = 244;
  ctx.save();
  ctx.translate(gx, gy);
  ctx.scale(gw / 1024, gh / 1536);
  ctx.shadowColor = 'transparent';
  if (count > 0) {
    const pile = new Path2D(sandPaths(0).bottom);
    ctx.clip(new Path2D(LOWER));
    const fill = ctx.createLinearGradient(410, 1180, 620, 1450);
    PALETTES.pearl.slope.forEach((c, i, all) => fill.addColorStop(i / (all.length - 1), c));
    ctx.fillStyle = fill;
    ctx.fill(pile);
  }
  ctx.restore();
  ctx.drawImage(glass, gx, gy, gw, gh);

  ctx.fillStyle = '#fff';
  ctx.font = font(700, 252);
  ctx.fillText(String(count), W / 2, 1066);
  ctx.fillStyle = '#eee9e0';
  ctx.font = font(600, 52);
  ctx.fillText('ポモドーロ', W / 2, 1140);

  const stat = (x, value, caption, icon) => {
    ctx.fillStyle = '#fff';
    ctx.font = font(600, 58);
    ctx.fillText(`${icon} ${value}`, x, 1262);
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.font = font(400, 34);
    ctx.fillText(caption, x, 1314);
  };
  stat(W * 0.29, minutesLabel(minutes), '集中時間', '⏳');
  stat(W * 0.71, `${streak}日`, '連続記録', '🔥');
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.fillRect(W / 2 - 1.5, 1210, 3, 104);

  const columns = weeks(now, 20), cell = 33, gap = 9;
  const gridWidth = columns.length * (cell + gap) - gap;
  const startX = (W - gridWidth) / 2, startY = 1396;
  const today = dayKey(now);
  ctx.shadowColor = 'transparent';
  columns.forEach((week, c) => week.forEach((key, r) => {
    if (key > today) return;
    ctx.fillStyle = GRASS[level(days.get(key)?.count || 0)];
    roundRect(ctx, startX + c * (cell + gap), startY + r * (cell + gap), cell, cell, 7);
  }));

  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.font = font(600, 40);
  ctx.fillText('⌛ ポモドーロ砂時計', W / 2, 1830);

  return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}
