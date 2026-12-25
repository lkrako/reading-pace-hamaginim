// Bespoke illustrated SVG artwork for Hamaginim collectible sticker medallions,
// twilight storybook hero scenes, and UI emblems (pure DOM SVG, zero innerHTML).

const SVGNS = 'http://www.w3.org/2000/svg';
let uidSeq = 0;
const nextId = (prefix) => `${prefix}-${++uidSeq}`;

function el(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c != null && c !== false) node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

const TIER_PALETTES = {
  none: {
    rimA: '#E5DCCB', rimB: '#CFC3AC', faceA: '#F7F3EA', faceB: '#EDE5D5',
    ring: '#CBBFA7', ribbon: '#D7CBB3', ribbonText: '#7D7261',
    accent: '#9E927E', glow: 'none', shape: 'circle',
  },
  bronze: {
    rimA: '#F2B880', rimB: '#9E5624', faceA: '#FFF5EA', faceB: '#F6DFC6',
    ring: '#C47335', ribbon: '#A85821', ribbonText: '#FFF8F0',
    accent: '#B45D22', glow: 'rgba(196, 115, 53, 0.35)', shape: 'scallop',
  },
  silver: {
    rimA: '#F8FAFC', rimB: '#7B8FA8', faceA: '#FFFFFF', faceB: '#E7EEF6',
    ring: '#8FA3BC', ribbon: '#475C76', ribbonText: '#FFFFFF',
    accent: '#475C76', glow: 'rgba(123, 143, 168, 0.38)', shape: 'shield',
  },
  gold: {
    rimA: '#FFF0A6', rimB: '#C77D0A', faceA: '#FFFDF2', faceB: '#FDE8A8',
    ring: '#E59A17', ribbon: '#142B44', ribbonText: '#FDE68A',
    accent: '#B56E04', glow: 'rgba(229, 154, 23, 0.48)', shape: 'sunburst',
  },
  diamond: {
    rimA: '#E0F7FF', rimB: '#0E7490', faceA: '#F5FDFF', faceB: '#C2EEFC',
    ring: '#0EA5E9', ribbon: '#0C4A6E', ribbonText: '#E0F7FF',
    accent: '#0369A1', glow: 'rgba(14, 165, 233, 0.45)', shape: 'hex',
  },
  legend: {
    rimA: '#FDE68A', rimB: '#6D28D9', faceA: '#FAF5FF', faceB: '#E9D5FF',
    ring: '#9333EA', ribbon: '#4C1D95', ribbonText: '#FEF08A',
    accent: '#6D28D9', glow: 'rgba(124, 58, 237, 0.5)', shape: 'crown',
  },
};

function outerShape(shape, rimFill, strokeColor, locked) {
  const dash = locked ? '4 4' : null;
  if (shape === 'shield') {
    return el('path', {
      d: 'M60 8 L104 22 V56 C104 83 84 102 60 112 C36 102 16 83 16 56 V22 Z',
      fill: rimFill, stroke: strokeColor, 'stroke-width': '2.5',
    });
  }
  if (shape === 'hex') {
    return el('polygon', {
      points: '60,7 105,32 105,84 60,111 15,84 15,32',
      fill: rimFill, stroke: strokeColor, 'stroke-width': '2.5', 'stroke-linejoin': 'round',
    });
  }
  if (shape === 'sunburst' || shape === 'crown') {
    const pts = [];
    const spikes = 16;
    for (let i = 0; i < spikes * 2; i++) {
      const ang = (Math.PI * i) / spikes - Math.PI / 2;
      const r = i % 2 === 0 ? 52 : 44;
      pts.push(`${(60 + Math.cos(ang) * r).toFixed(1)},${(58 + Math.sin(ang) * r).toFixed(1)}`);
    }
    return el('polygon', {
      points: pts.join(' '),
      fill: rimFill, stroke: strokeColor, 'stroke-width': '2', 'stroke-linejoin': 'round',
    });
  }
  if (shape === 'scallop') {
    const pts = [];
    const lobes = 12;
    for (let i = 0; i < lobes * 2; i++) {
      const ang = (Math.PI * i) / lobes;
      const r = i % 2 === 0 ? 50 : 45.5;
      pts.push(`${(60 + Math.cos(ang) * r).toFixed(1)},${(58 + Math.sin(ang) * r).toFixed(1)}`);
    }
    return el('polygon', {
      points: pts.join(' '),
      fill: rimFill, stroke: strokeColor, 'stroke-width': '2', 'stroke-linejoin': 'round',
    });
  }
  return el('circle', {
    cx: 60, cy: 58, r: 47,
    fill: rimFill, stroke: strokeColor, 'stroke-width': locked ? '2.2' : '2.5',
    'stroke-dasharray': dash,
  });
}

/** Rich multi-color illustration for each of the 12 achievement categories (centered at 60, 56). */
function categoryIllustration(key, locked) {
  const g = el('g', locked ? { opacity: '0.42' } : {});
  const c = (a, b) => (locked ? b : a);

  switch (key) {
    case 'streak': // Radiant golden-coral reading flame over open book pages
      g.append(
        el('path', { d: 'M36 74 Q48 67 60 73 Q72 67 84 74 L82 81 Q71 75 60 80 Q49 75 38 81 Z', fill: c('#142B44', '#948977') }),
        el('path', { d: 'M60 25 C72 38 77 48 74 60 C71 69 65 73 60 73 C51 73 45 66 46 55 C47 47 52 43 52 38 C55 41 56 44 56 44 C56 36 58 30 60 25 Z', fill: c('#E05A47', '#A89E8E') }),
        el('path', { d: 'M60 40 C66 48 68 55 66 63 C64 68 61 70 58 70 C54 70 52 66 53 60 C54 55 58 51 60 40 Z', fill: c('#FBBF24', '#C4B9A7') }),
        el('circle', { cx: 60, cy: 63, r: 4.5, fill: c('#FFFDF2', '#E5DEC9') }),
      );
      break;

    case 'minutes': // Ornate golden hourglass / pocket stopwatch
      g.append(
        el('rect', { x: 42, y: 27, width: 36, height: 6, rx: 3, fill: c('#142B44', '#8F8473') }),
        el('rect', { x: 42, y: 79, width: 36, height: 6, rx: 3, fill: c('#142B44', '#8F8473') }),
        el('path', { d: 'M46 33 H74 C74 47 64 53 60 56 C64 59 74 65 74 79 H46 C46 65 56 59 60 56 C56 53 46 47 46 33 Z', fill: c('#EBF5FF', '#EFEAE0'), stroke: c('#142B44', '#8F8473'), 'stroke-width': '2.4' }),
        el('path', { d: 'M50 38 H70 C69 45 63 50 60 52 C57 50 51 45 50 38 Z', fill: c('#F59E0B', '#B8AD9A') }),
        el('path', { d: 'M51 77 C53 69 57 65 60 64 C63 65 67 69 69 77 Z', fill: c('#E59A17', '#B8AD9A') }),
        el('line', { x1: 60, y1: 56, x2: 60, y2: 66, stroke: c('#E59A17', '#B8AD9A'), 'stroke-width': '2', 'stroke-dasharray': '2 2' }),
      );
      break;

    case 'sessions': // Stack of 3 illustrated storybook volumes + golden ribbon
      g.append(
        el('rect', { x: 35, y: 65, width: 50, height: 13, rx: 4, fill: c('#1F7A5A', '#9A8F7D') }),
        el('rect', { x: 39, y: 69, width: 38, height: 5, rx: 2, fill: c('#E6F5EE', '#DDD4C3') }),
        el('rect', { x: 38, y: 50, width: 46, height: 13, rx: 4, fill: c('#E05A47', '#A89D8B') }),
        el('rect', { x: 42, y: 54, width: 34, height: 5, rx: 2, fill: c('#FDECE9', '#E5DDD0') }),
        el('rect', { x: 34, y: 35, width: 48, height: 13, rx: 4, fill: c('#142B44', '#8B8070') }),
        el('rect', { x: 38, y: 39, width: 36, height: 5, rx: 2, fill: c('#FEF4D8', '#DDD4C3') }),
        el('path', { d: 'M68 35 V55 L73 51 L78 55 V35 Z', fill: c('#F5B942', '#BDB29F') }),
      );
      break;

    case 'goal_weeks': // Bullseye target with golden arrow
      g.append(
        el('circle', { cx: 58, cy: 58, r: 24, fill: c('#E05A47', '#A89D8B') }),
        el('circle', { cx: 58, cy: 58, r: 17, fill: '#FFFFFF' }),
        el('circle', { cx: 58, cy: 58, r: 10, fill: c('#1F7A5A', '#938876') }),
        el('circle', { cx: 58, cy: 58, r: 4.5, fill: c('#F5B942', '#C2B7A5') }),
        el('line', { x1: 60, y1: 56, x2: 83, y2: 33, stroke: c('#142B44', '#7F7565'), 'stroke-width': '3', 'stroke-linecap': 'round' }),
        el('polygon', { points: '83,33 74,33 78,38 83,42', fill: c('#F5B942', '#B8AD9A') }),
      );
      break;

    case 'full_weeks': // Golden calendar plaque with 5 glowing stars
      g.append(
        el('rect', { x: 35, y: 33, width: 50, height: 46, rx: 9, fill: '#FFFFFF', stroke: c('#142B44', '#8F8473'), 'stroke-width': '2.5' }),
        el('path', { d: 'M35 42 C35 37 39 33 44 33 H76 C81 33 85 37 85 42 V47 H35 Z', fill: c('#1F7A5A', '#9A8F7D') }),
        el('line', { x1: 47, y1: 28, x2: 47, y2: 38, stroke: c('#142B44', '#8F8473'), 'stroke-width': '3.2', 'stroke-linecap': 'round' }),
        el('line', { x1: 73, y1: 28, x2: 73, y2: 38, stroke: c('#142B44', '#8F8473'), 'stroke-width': '3.2', 'stroke-linecap': 'round' }),
        el('polygon', { points: '60,51 63,58 71,59 65,64 67,72 60,68 53,72 55,64 49,59 57,58', fill: c('#E59A17', '#B8AD9A') }),
      );
      break;

    case 'pace_up': // Storybook rocket ascending with flame trail
      g.append(
        el('path', { d: 'M60 25 C70 34 73 48 70 63 H50 C47 48 50 34 60 25 Z', fill: c('#142B44', '#8F8473') }),
        el('path', { d: 'M50 53 L41 64 L50 64 Z', fill: c('#E05A47', '#A89D8B') }),
        el('path', { d: 'M70 53 L79 64 L70 64 Z', fill: c('#E05A47', '#A89D8B') }),
        el('circle', { cx: 60, cy: 45, r: 6.5, fill: c('#E0F2FE', '#E5DDD0'), stroke: c('#F5B942', '#B8AD9A'), 'stroke-width': '2.2' }),
        el('path', { d: 'M54 66 Q60 82 66 66 Z', fill: c('#F59E0B', '#B8AD9A') }),
        el('path', { d: 'M57 66 Q60 75 63 66 Z', fill: c('#FEF08A', '#DDD4C3') }),
      );
      break;

    case 'pace_goal': // Golden victory trophy cup with star
      g.append(
        el('path', { d: 'M43 33 H77 V49 C77 60 69 67 60 67 C51 67 43 60 43 49 Z', fill: c('#F5B942', '#B8AD9A'), stroke: c('#B37209', '#8F8473'), 'stroke-width': '2' }),
        el('path', { d: 'M43 38 H36 C36 48 39 54 45 54', fill: 'none', stroke: c('#C77D0A', '#8F8473'), 'stroke-width': '3', 'stroke-linecap': 'round' }),
        el('path', { d: 'M77 38 H84 C84 48 81 54 75 54', fill: 'none', stroke: c('#C77D0A', '#8F8473'), 'stroke-width': '3', 'stroke-linecap': 'round' }),
        el('rect', { x: 56, y: 66, width: 8, height: 10, fill: c('#C77D0A', '#8F8473') }),
        el('rect', { x: 46, y: 75, width: 28, height: 6, rx: 3, fill: c('#142B44', '#8F8473') }),
        el('polygon', { points: '60,40 62.5,45.5 68.5,46 64,50 65.3,56 60,52.8 54.7,56 56,50 51.5,46 57.5,45.5', fill: '#FFFFFF' }),
      );
      break;

    case 'books': // Glowing open storybook with rising sparkles
      g.append(
        el('path', { d: 'M32 45 C42 40 53 41 60 47 C67 41 78 40 88 45 V75 C78 70 67 71 60 77 C53 71 42 70 32 75 Z', fill: '#FFFFFF', stroke: c('#142B44', '#8F8473'), 'stroke-width': '2.4', 'stroke-linejoin': 'round' }),
        el('line', { x1: 60, y1: 47, x2: 60, y2: 77, stroke: c('#142B44', '#8F8473'), 'stroke-width': '2.2' }),
        el('path', { d: 'M39 53 H53 M39 60 H53 M67 53 H81 M67 60 H81', stroke: c('#1F7A5A', '#B8AD9A'), 'stroke-width': '2.2', 'stroke-linecap': 'round' }),
        el('polygon', { points: '60,25 62,31 68,33 62,35 60,41 58,35 52,33 58,31', fill: c('#E59A17', '#B8AD9A') }),
        el('circle', { cx: 44, cy: 33, r: 2.5, fill: c('#E05A47', '#C2B7A5') }),
        el('circle', { cx: 76, cy: 32, r: 2.5, fill: c('#1F7A5A', '#C2B7A5') }),
      );
      break;

    case 'marathon': // Winged golden lightning emblem
      g.append(
        el('path', { d: 'M33 48 C41 42 48 44 53 49 L47 59 C40 59 35 55 33 48 Z', fill: c('#1F7A5A', '#A89D8B') }),
        el('path', { d: 'M87 48 C79 42 72 44 67 49 L73 59 C80 59 85 55 87 48 Z', fill: c('#1F7A5A', '#A89D8B') }),
        el('polygon', { points: '63,27 47,57 59,57 55,82 74,50 61,50', fill: c('#F5B942', '#B8AD9A'), stroke: c('#142B44', '#8F8473'), 'stroke-width': '2.2', 'stroke-linejoin': 'round' }),
      );
      break;

    case 'audience': // Warm family reading circle with glowing heart
      g.append(
        el('circle', { cx: 43, cy: 47, r: 7, fill: c('#1F7A5A', '#9A8F7D') }),
        el('path', { d: 'M33 70 C33 60 53 60 53 70 Z', fill: c('#1F7A5A', '#9A8F7D') }),
        el('circle', { cx: 77, cy: 47, r: 7, fill: c('#245B9E', '#A89D8B') }),
        el('path', { d: 'M67 70 C67 60 87 60 87 70 Z', fill: c('#245B9E', '#A89D8B') }),
        el('circle', { cx: 60, cy: 52, r: 8, fill: c('#142B44', '#8B8070') }),
        el('path', { d: 'M48 77 C48 64 72 64 72 77 Z', fill: c('#142B44', '#8B8070') }),
        el('path', { d: 'M60 40 C60 40 51 34 51 29 C51 26 53.5 24 56 24 C58 24 59.3 25.2 60 26.5 C60.7 25.2 62 24 64 24 C66.5 24 69 26 69 29 C69 34 60 40 60 40 Z', fill: c('#E05A47', '#B8AD9A') }),
      );
      break;

    case 'joy': // Radiant smiling jewel heart with sunbeams
      g.append(
        el('path', { d: 'M60 25 V31 M60 81 V86 M32 54 H38 M82 54 H88 M40 35 L44 39 M76 39 L80 35', stroke: c('#E59A17', '#B8AD9A'), 'stroke-width': '2.6', 'stroke-linecap': 'round' }),
        el('path', { d: 'M60 76 C60 76 38 63 38 47 C38 39 44 34 50.5 34 C55 34 58.5 36.5 60 40 C61.5 36.5 65 34 69.5 34 C76 34 82 39 82 47 C82 63 60 76 60 76 Z', fill: c('#E05A47', '#A89D8B'), stroke: c('#142B44', '#8F8473'), 'stroke-width': '2' }),
        el('polygon', { points: '60,44 62.5,50 69,50.5 64,54.8 65.5,61 60,57.5 54.5,61 56,54.8 51,50.5 57.5,50', fill: c('#FEF08A', '#E5DDD0') }),
      );
      break;

    case 'weekend': // Golden sunrise over peaceful olive hills
    default:
      g.append(
        el('path', { d: 'M60 26 V34 M42 34 L47 39 M78 34 L73 39 M34 50 H41 M79 50 H86', stroke: c('#E59A17', '#B8AD9A'), 'stroke-width': '2.6', 'stroke-linecap': 'round' }),
        el('circle', { cx: 60, cy: 55, r: 14, fill: c('#F5B942', '#B8AD9A') }),
        el('path', { d: 'M32 69 Q47 55 64 66 Q76 58 88 69 V76 H32 Z', fill: c('#1F7A5A', '#9A8F7D') }),
        el('path', { d: 'M32 73 Q55 64 88 73 V78 H32 Z', fill: c('#142B44', '#8B8070') }),
      );
      break;
  }
  return g;
}

/**
 * Renders a collectible multi-layered SVG enamel medallion for an achievement sticker.
 * @param {string} categoryKey
 * @param {number} level 0 = locked, 1..5 = bronze..legend
 * @param {{ size?: number, tierName?: string }} opts
 */
export function stickerMedallion(categoryKey, level = 0, { size = 104, tierName = '' } = {}) {
  const tierKeys = ['none', 'bronze', 'silver', 'gold', 'diamond', 'legend'];
  const tierKey = tierKeys[Math.max(0, Math.min(5, level))] || 'none';
  const pal = TIER_PALETTES[tierKey];
  const locked = level === 0;

  const rimId = nextId('rim');
  const faceId = nextId('face');
  const shineId = nextId('shine');

  const defs = el('defs', {},
    el('linearGradient', { id: rimId, x1: '0%', y1: '0%', x2: '100%', y2: '100%' },
      el('stop', { offset: '0%', 'stop-color': pal.rimA }),
      el('stop', { offset: '100%', 'stop-color': pal.rimB })),
    el('radialGradient', { id: faceId, cx: '35%', cy: '28%', r: '72%' },
      el('stop', { offset: '0%', 'stop-color': pal.faceA }),
      el('stop', { offset: '100%', 'stop-color': pal.faceB })),
    el('linearGradient', { id: shineId, x1: '0%', y1: '0%', x2: '100%', y2: '100%' },
      el('stop', { offset: '0%', 'stop-color': '#FFFFFF', 'stop-opacity': '0.52' }),
      el('stop', { offset: '55%', 'stop-color': '#FFFFFF', 'stop-opacity': '0' })));

  // Delicate laurel sprigs on gold & legend medallions (nod to Hamaginim emblem)
  const laurels = (tierKey === 'gold' || tierKey === 'legend')
    ? el('g', { fill: tierKey === 'gold' ? '#1F7A5A' : '#FDE68A', opacity: '0.88' },
      el('ellipse', { cx: 15, cy: 52, rx: 4, ry: 2, transform: 'rotate(-35 15 52)' }),
      el('ellipse', { cx: 14, cy: 62, rx: 4, ry: 2, transform: 'rotate(-15 14 62)' }),
      el('ellipse', { cx: 18, cy: 72, rx: 4, ry: 2, transform: 'rotate(15 18 72)' }),
      el('ellipse', { cx: 105, cy: 52, rx: 4, ry: 2, transform: 'rotate(35 105 52)' }),
      el('ellipse', { cx: 106, cy: 62, rx: 4, ry: 2, transform: 'rotate(15 106 62)' }),
      el('ellipse', { cx: 102, cy: 72, rx: 4, ry: 2, transform: 'rotate(-15 102 72)' }))
    : null;

  // Crown ornament on Legend tier
  const crown = tierKey === 'legend'
    ? el('path', {
      d: 'M46 15 L50 5 L60 11 L70 5 L74 15 Z',
      fill: '#F5B942', stroke: '#9E5E04', 'stroke-width': '1.6', 'stroke-linejoin': 'round',
    })
    : null;

  // Floating diamond/star sparkles for Gold, Diamond, Legend
  const sparkles = level >= 3
    ? el('g', { fill: tierKey === 'diamond' ? '#38BDF8' : '#FDE047' },
      el('polygon', { points: '101,19 103,24 108,26 103,28 101,33 99,28 94,26 99,24' }),
      el('circle', { cx: 20, cy: 26, r: 2.6 }),
      level >= 4 ? el('circle', { cx: 102, cy: 89, r: 2.3 }) : null)
    : null;

  // Bottom engraved ribbon banner showing tier name
  const ribbon = !locked && tierName
    ? el('g', {},
      el('path', { d: 'M24 91 L34 91 L30 107 L20 102 Z', fill: pal.rimB }),
      el('path', { d: 'M96 91 L86 91 L90 107 L100 102 Z', fill: pal.rimB }),
      el('rect', { x: 28, y: 88, width: 64, height: 21, rx: 10.5, fill: pal.ribbon, stroke: pal.rimA, 'stroke-width': '1.5' }),
      el('text', {
        x: 60, y: 102.5, 'text-anchor': 'middle',
        fill: pal.ribbonText, 'font-size': '11.5', 'font-weight': '800',
        'font-family': 'Fredoka, Heebo, sans-serif',
      }, tierName))
    : null;

  return el('svg', {
    class: `sticker-svg tier-svg-${tierKey}`,
    viewBox: '0 0 120 118',
    width: size,
    height: Math.round(size * (118 / 120)),
    role: 'img',
    'aria-hidden': 'true',
  },
  defs,
  laurels,
  outerShape(pal.shape, `url(#${rimId})`, pal.ring, locked),
  el('circle', {
    cx: 60, cy: 57, r: 38,
    fill: `url(#${faceId})`,
    stroke: pal.ring,
    'stroke-width': locked ? '1.4' : '1.8',
    'stroke-dasharray': locked ? '3 3' : null,
  }),
  !locked ? el('path', { d: 'M29 42 A35 35 0 0 1 84 31 L34 74 A35 35 0 0 1 29 42 Z', fill: `url(#${shineId})` }) : null,
  categoryIllustration(categoryKey, locked),
  crown,
  sparkles,
  ribbon);
}

/**
 * Custom illustrated storybook twilight backdrop for the Hero bookplate
 * (glowing open book, crescent moon, golden stars, Hamaginim olive leaf sprig).
 */
export function heroStorybookArt() {
  const glowId = nextId('hero-glow');
  return el('svg', {
    class: 'hero-art-svg',
    viewBox: '0 0 260 200',
    'aria-hidden': 'true',
    preserveAspectRatio: 'xMinYMid meet',
  },
  el('defs', {},
    el('radialGradient', { id: glowId, cx: '50%', cy: '55%', r: '50%' },
      el('stop', { offset: '0%', 'stop-color': '#F5B942', 'stop-opacity': '0.36' }),
      el('stop', { offset: '100%', 'stop-color': '#F5B942', 'stop-opacity': '0' }))),
  // Warm golden aura behind the open book
  el('circle', { cx: 112, cy: 112, r: 82, fill: `url(#${glowId})` }),
  // Crescent moon & constellation stars
  el('path', { d: 'M72 32 A18 18 0 1 0 92 54 A14 14 0 1 1 72 32 Z', fill: '#FDE68A', opacity: '0.88' }),
  el('polygon', { points: '154,34 156.5,41 164,43 156.5,45 154,52 151.5,45 144,43 151.5,41', fill: '#FDE68A', opacity: '0.85' }),
  el('polygon', { points: '44,82 45.8,87 51,88.5 45.8,90 44,95 42.2,90 37,88.5 42.2,87', fill: '#FDE68A', opacity: '0.72' }),
  el('circle', { cx: 122, cy: 28, r: 2.2, fill: '#FEF3C7', opacity: '0.7' }),
  el('circle', { cx: 185, cy: 66, r: 2.6, fill: '#FEF3C7', opacity: '0.55' }),
  el('circle', { cx: 34, cy: 52, r: 2, fill: '#FEF3C7', opacity: '0.55' }),
  // Delicate golden olive sprig (Hamaginim nod)
  el('path', { d: 'M172 154 C188 134 198 110 202 86', fill: 'none', stroke: '#4EC99B', 'stroke-width': '2', opacity: '0.45', 'stroke-linecap': 'round' }),
  el('ellipse', { cx: 193, cy: 108, rx: 7, ry: 3.2, fill: '#4EC99B', opacity: '0.4', transform: 'rotate(-36 193 108)' }),
  el('ellipse', { cx: 184, cy: 126, rx: 7.5, ry: 3.4, fill: '#4EC99B', opacity: '0.38', transform: 'rotate(-24 184 126)' }),
  el('ellipse', { cx: 199, cy: 94, rx: 6, ry: 2.8, fill: '#4EC99B', opacity: '0.42', transform: 'rotate(-50 199 94)' }),
  // Open illuminated storybook floating gently
  el('path', {
    d: 'M48 122 C68 110 92 112 112 124 C132 112 156 110 176 122 V166 C156 156 132 158 112 170 C92 158 68 156 48 166 Z',
    fill: 'rgba(255, 253, 248, 0.14)',
    stroke: 'rgba(253, 230, 138, 0.45)',
    'stroke-width': '2',
    'stroke-linejoin': 'round',
  }),
  el('line', { x1: 112, y1: 124, x2: 112, y2: 170, stroke: 'rgba(253, 230, 138, 0.45)', 'stroke-width': '2' }),
  el('path', {
    d: 'M62 134 Q82 128 99 135 M62 145 Q82 139 99 146 M125 135 Q142 128 162 134 M125 146 Q142 139 162 145',
    fill: 'none', stroke: 'rgba(253, 230, 138, 0.35)', 'stroke-width': '2', 'stroke-linecap': 'round',
  }),
  // Rising magical sparkles from the book pages
  el('circle', { cx: 112, cy: 98, r: 3.2, fill: '#F5B942', opacity: '0.85' }),
  el('circle', { cx: 96, cy: 86, r: 2.2, fill: '#4EC99B', opacity: '0.78' }),
  el('circle', { cx: 128, cy: 82, r: 2.4, fill: '#FDE68A', opacity: '0.8' }));
}

/** Small crisp SVG emblem for Fun Facts & Staff KPI tiles. */
export function factEmblem(kind) {
  const wrap = (bg, fg, ...paths) => el('svg', {
    class: 'fact-emblem-svg', viewBox: '0 0 40 40', width: 42, height: 42, 'aria-hidden': 'true',
  },
  el('rect', { x: 2, y: 2, width: 36, height: 36, rx: 12, fill: bg }),
  el('g', { fill: 'none', stroke: fg, 'stroke-width': '2.2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, paths));

  if (kind === 'streak') {
    return wrap('#FDECE9', '#D95340',
      el('path', { d: 'M20 10 C25 15 27 19 25.5 24 C24 28 21.5 29.5 20 29.5 C16.5 29.5 14 26.5 14.5 22 C15 18.5 17 17 17 14.5 C18.5 16 19 17.5 19 17.5 C19 14.5 19.5 12 20 10 Z', fill: '#E05A47', stroke: '#B83928' }));
  }
  if (kind === 'sessions') {
    return wrap('#FEF4D8', '#A56705',
      el('path', { d: 'M11 14 C14.5 12.5 18 13 20 15 C22 13 25.5 12.5 29 14 V26.5 C25.5 25 22 25.5 20 27.5 C18 25.5 14.5 25 11 26.5 Z' }),
      el('line', { x1: 20, y1: 15, x2: 20, y2: 27.5 }));
  }
  if (kind === 'minutes') {
    return wrap('#E6F5EE', '#14573F',
      el('circle', { cx: 20, cy: 21, r: 8.5 }),
      el('path', { d: 'M20 16.5 V21 L23 23 M17 10 H23' }));
  }
  return wrap('#EBF3FC', '#245B9E',
    el('polygon', { points: '20,10.5 22.8,16.4 29.2,17.2 24.5,21.6 25.7,28 20,24.8 14.3,28 15.5,21.6 10.8,17.2 17.2,16.4', fill: '#F5B942', stroke: '#A56705' }));
}
