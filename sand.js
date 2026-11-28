// Sand inside the glass: SVG reservoirs plus canvas grains, adapted from the
// 命の砂時計 web timer. Geometry is in the 1024×1536 space of the glass photo.

export const PALETTES = {
  copper: {
    sand: ['#c38c72', '#9e6852', '#774938', '#b67a5e'],
    surface: ['#624033', '#80513f', '#a96e56', '#cd977a'],
    slope: ['#d2a084', '#ae755d', '#81503e', '#a16c53'],
    core: ['#b87e6378', '#a5745528'], grains: ['#d9a383', '#aa7058'], splash: '#c28b70', glint: '#ffe3c2',
  },
  pearl: {
    sand: ['#f6f3ec', '#e2ddd3', '#bfb8ac', '#eee9e0'],
    surface: ['#a39c91', '#bcb5a9', '#dcd6cb', '#f8f5ef'],
    slope: ['#faf7f1', '#e4dfd5', '#c3bcb0', '#d9d3c8'],
    core: ['#efe9e078', '#d9d2c628'], grains: ['#fdfbf7', '#d8d1c5'], splash: '#e8e2d8', glint: '#ffffff',
  },
  celadon: {
    sand: ['#a8d1c8', '#80b1a7', '#567f77', '#95c3b9'],
    surface: ['#3f5f5a', '#557a74', '#7fa9a0', '#b8dbd3'],
    slope: ['#c2e2da', '#90bdb3', '#5e8a81', '#7fa79e'],
    core: ['#8dbdb278', '#6b9a9028'], grains: ['#c9eae2', '#86b5ab'], splash: '#9cc7bd', glint: '#f2fffc',
  },
};

export const paletteFor = phase => phase === 'focus' ? 'pearl' : phase === 'life' ? 'copper' : 'celadon';

export const UPPER = 'M330 135C206 143 140 225 144 335C150 473 238 562 382 642C462 685 497 722 512 757C527 722 562 685 642 642C786 562 874 473 880 335C884 225 818 143 694 135Z';
export const LOWER = 'M512 778C480 833 401 865 312 935C205 1019 142 1126 146 1238C149 1324 189 1393 278 1410Q512 1440 746 1410C835 1393 875 1324 878 1238C882 1126 819 1019 712 935C623 865 544 833 512 778Z';

/** Reservoir outlines for a remaining fraction `ratio` (1 = full top). */
export function sandPaths(ratio) {
  const level = 757 - Math.sqrt(ratio) * 410;
  const radius = 350 * Math.pow(Math.max(0, (757 - level) / 410), 0.83);
  const depth = radius * 0.16;
  const left = 512 - radius, right = 512 + radius;
  const front = `C${left} ${level + depth} ${right} ${level + depth} ${right} ${level}`;
  const top = ratio > 0 ? `M${left} ${level}${front}L900 760H124Z` : '';
  const surface = ratio > 0 ? `M${left} ${level}${front}C${right} ${level - depth} ${left} ${level - depth} ${left} ${level}Z` : '';
  const elapsed = 1 - ratio;
  const size = Math.cbrt(elapsed);
  const peak = 1424 - size * 237, spread = 355 * size, foot = 1424 - size * 27, base = 1424 + size * 51;
  const bottom = elapsed > 0
    ? `M${512 - spread} ${foot}C${512 - spread * .58} ${foot - 42 * size} ${512 - spread * .24} ${peak} 512 ${peak}C${512 + spread * .25} ${peak} ${512 + spread * .64} ${foot - 43 * size} ${512 + spread} ${foot}Q512 ${base} ${512 - spread} ${foot}Z`
    : '';
  return { top, surface, bottom, landing: Math.min(1420, peak + 4) };
}

const random = n => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };

// Small clumps leave the neck at different rates; evaluate the rate at
// release time so dense sections travel down the stream with their grains.
function flowAt(seconds) {
  const interval = seconds / 0.9, section = Math.floor(interval), position = interval - section;
  const center = 0.24 + random(section + 6100) * 0.52;
  const halfWidth = 0.06 + random(section + 6200) * 0.16;
  const distance = Math.abs(position - center) / halfWidth;
  const burst = Math.max(0, 1 - distance * distance) ** 2;
  return 0.02 + burst * (0.58 + random(section + 6300) * 0.4);
}

const fallingGrains = Array.from({ length: 240 }, (_, i) => ({
  offset: random(i), speed: 0.97 + random(i + 8) * 0.1, scatter: random(i + 99) - 0.5,
  size: 0.65 + random(i + 3) * 1.2, density: random(i + 701), facet: random(i + 800) * Math.PI * 2, light: i % 3 === 0,
}));

const surfaceFacets = Array.from({ length: 220 }, (_, i) => ({
  x: 160 + random(i + 2100) * 704,
  y: i < 110 ? 295 + random(i + 3100) * 465 : 1160 + random(i + 3100) * 264,
  normal: random(i + 4200) * Math.PI * 2, size: 1 + random(i + 5200) * 1.6,
}));

export function createSand(root) {
  const svg = root.querySelector('svg');
  const canvas = root.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const upper = new Path2D(UPPER), lower = new Path2D(LOWER);
  const paths = { top: svg.querySelector('#topSand'), surface: svg.querySelector('#surface'), bottom: svg.querySelector('#bottomSand') };
  let palette = null, landing = 1420, running = false;
  let phase = 0, last = 0, frame = 0;

  function setPalette(name) {
    palette = PALETTES[name];
    for (const [id, colors] of [['sand', palette.sand], ['sandSurface', palette.surface], ['sandSlope', palette.slope]]) {
      svg.querySelectorAll(`#${id} stop`).forEach((stop, i) => stop.setAttribute('stop-color', colors[i]));
    }
  }

  function glints(outline, chamber) {
    if (!outline) return;
    ctx.save();
    ctx.clip(chamber);
    ctx.clip(new Path2D(outline));
    ctx.fillStyle = palette.glint;
    for (const grain of surfaceFacets) {
      const alignment = Math.cos(grain.normal + phase * 2.3 + grain.x * 0.008);
      if (alignment < 0.989) continue;
      ctx.globalAlpha = Math.pow((alignment - 0.989) / 0.011, 2) * 0.9;
      ctx.fillRect(grain.x, grain.y, grain.size, grain.size * 0.72);
    }
    ctx.restore();
  }

  function draw(now) {
    frame = 0;
    const active = running && !document.hidden;
    if (active && last) phase += Math.min((now - last) / 1000, 0.05);
    last = active ? now : 0;
    ctx.clearRect(0, 0, 1024, 1536);
    if (!active) return;
    const fall = landing - 773;
    ctx.save();
    ctx.clip(lower);
    const core = ctx.createLinearGradient(512, 773, 512, landing);
    core.addColorStop(0, palette.core[0]);
    core.addColorStop(1, palette.core[1]);
    ctx.fillStyle = core;
    const sections = 32;
    for (let i = 0; i < sections; i++) {
      const s = i / sections, e = (i + 1) / sections, flow = flowAt(phase - (s + e) / 2);
      ctx.globalAlpha = flow * 0.85;
      const width = 1 + flow * 4;
      ctx.fillRect(512 - width / 2, 773 + s * s * fall, width, (e * e - s * s) * fall);
    }
    for (const grain of fallingGrains) {
      const age = (phase * grain.speed + grain.offset) % 1;
      const packet = flowAt(phase - age / grain.speed);
      if (grain.density > packet) continue;
      const y = 773 + age * age * fall;
      const x = 512 + grain.scatter * (2 + age * (5 + packet * 4));
      const glint = Math.cos(grain.facet + age * 15 + phase * 3) > 0.992;
      ctx.globalAlpha = glint ? 0.96 : 0.4 + packet * 0.4;
      ctx.fillStyle = glint ? palette.glint : palette.grains[grain.light ? 0 : 1];
      const size = grain.size * (glint ? 1.45 : 1);
      ctx.fillRect(x, y, size, size * (1 + age * 0.9));
    }
    for (let i = 0; i < 34; i++) {
      const age = (phase * 1.7 + random(i + 400)) % 1;
      if (random(i + 900) > flowAt(phase - age / 1.7 - 0.7)) continue;
      const reach = 8 + random(i + 300) * 35;
      ctx.globalAlpha = (1 - age) * 0.65;
      ctx.fillStyle = palette.splash;
      ctx.fillRect(512 + (i % 2 ? 1 : -1) * reach * age, landing - 18 * Math.sin(age * Math.PI) + age * reach * 0.42, 1.1, 1.1);
    }
    ctx.restore();
    glints(paths.surface.getAttribute('d'), upper);
    glints(paths.bottom.getAttribute('d'), lower);
    if (!reduced.matches) frame = requestAnimationFrame(draw);
  }

  function sync() { if (frame) cancelAnimationFrame(frame); frame = 0; draw(performance.now()); }
  document.addEventListener('visibilitychange', sync);
  reduced.addEventListener('change', sync);

  return {
    update(ratio, isRunning, paletteName) {
      if (PALETTES[paletteName] !== palette) setPalette(paletteName);
      const p = sandPaths(ratio);
      paths.top.setAttribute('d', p.top);
      paths.surface.setAttribute('d', p.surface);
      paths.bottom.setAttribute('d', p.bottom);
      landing = p.landing;
      if (isRunning !== running) { running = isRunning; sync(); }
    },
  };
}
