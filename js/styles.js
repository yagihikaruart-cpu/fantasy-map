// Style presets. Geography is stored as data; a style only decides how that data is drawn.
// Existing keys `ink` and `pastel` stay so old projects keep their look.

const baseInk = {
  hatch: true, ink: '#2b1d12', dark: '#2b1d12', paperLight: '#f4e8cc', mFill: '#f2e5c5', mShade: '#d6c39a',
  hFill: '#f0e2c0', hShade: '#d6c39a', tFill: '#eadcb5', tShade: '#cdb88c', roof: '#5a3320', wall: '#f5eacf',
  water: '#2b1d12', waterFill: '#e1dcc2', leaf: '#ecdfbb', ribbon: '#f4e8ca', accent: '#7c2a1a', gold: '#b8924a', snow: '#fbf5e6',
  lw: 1
};
const basePastel = {
  hatch: false, ink: '#5c4b3d', dark: '#5c4b3d', paperLight: '#fbf6e9', mFill: '#ebe0c6', mShade: '#bfd0bb',
  hFill: '#d9e5c7', hShade: '#b6cba6', tFill: '#abcb9f', tShade: '#7fa687', roof: '#dc9c8c', wall: '#f7f0e1',
  water: '#6fa6ad', waterFill: '#c4e3e0', leaf: '#afcfa5', ribbon: '#f5eddb', accent: '#c97d6e', gold: '#cfae6c', snow: '#ffffff',
  lw: 0.85
};

export const STYLES = {
  ink: {
    ru: 'Гравюра (чернила)', en: 'Engraved ink',
    paper: 'parchment',
    palette: baseInk,
    land: { color: '#f4e7c6', alpha: 0.55, coastColor: '#2b1d12', coastWidth: 3, rings: 4, ringGap: 11, ringWidth: 1.3, ringColor: '#2b1d12', ringAlpha: 0.7, ringFade: 0.8, glow: false, glowColor: '#cfdccf', glowSize: 30, shade: false, shadeColor: '#c9b27f', shadeSize: 18 },
    seaHatch: false,
    paths: {
      river: { color: '#3d6d78', width: 7, fill: true },
      stream: { color: '#3d6d78', width: 2.2, fill: false },
      road: { color: '#4a2f1b', width: 3.2, dash: [11, 7] },
      trail: { color: '#6a4a32', width: 2, dash: [3.2, 4.2] },
      searoute: { color: '#3d5c6e', width: 2.2, dash: [10, 8] },
      border: { color: '#6b3030', width: 2.4, dash: [14, 5, 2.2, 5] },
      wall: { color: '#2b1d12', width: 5.5, wall: true }
    },
    region: { fill: 'rgba(122, 74, 42, 0.16)', stroke: '#6a3b28', hatch: true },
    label: { color: '#2b1d12', halo: '#f1e2bf', font: 'EB Garamond' },
    tools: { pen: '#2b1d12', water: '#9fb4ad', river: '#2b1d12', road: '#4a2f1b', text: '#2b1d12', halo: '#f1e2bf' }
  },
  pastel: {
    ru: 'Пастельная акварель', en: 'Pastel watercolour',
    paper: 'cream',
    palette: basePastel,
    land: { color: '#e3ebd0', alpha: 0.95, coastColor: '#5c4b3d', coastWidth: 2.4, rings: 4, ringGap: 12, ringWidth: 1.6, ringColor: '#6fa6ad', ringAlpha: 0.75, ringFade: 0.75, glow: true, glowColor: '#bfe1dd', glowSize: 46, shade: true, shadeColor: '#b9cc98', shadeSize: 22 },
    seaHatch: false,
    paths: {
      river: { color: '#6fa6ad', width: 8, fill: true },
      stream: { color: '#7eb4b8', width: 2.4, fill: false },
      road: { color: '#9a7a62', width: 3.4, dash: [12, 7] },
      trail: { color: '#b08970', width: 2.1, dash: [3, 4] },
      searoute: { color: '#6a93a0', width: 2.3, dash: [11, 8] },
      border: { color: '#c47b72', width: 2.6, dash: [12, 6, 2, 6] },
      wall: { color: '#6d5848', width: 5.5, wall: true }
    },
    region: { fill: 'rgba(168, 120, 96, 0.18)', stroke: '#a56d62', hatch: false },
    label: { color: '#5c4b3d', halo: '#f7f0df', font: 'EB Garamond' },
    tools: { pen: '#5c4b3d', water: '#a9d6d3', river: '#6fa6ad', road: '#9a7a62', text: '#5c4b3d', halo: '#f7f0df' }
  },
  pen: {
    ru: 'Тушь и перо', en: 'Ink and pen',
    paper: 'white',
    palette: { hatch: true, ink: '#1a1a1a', dark: '#111', paperLight: '#f7f7f4', mFill: '#f4f4f1', mShade: '#d0d0cc', hFill: '#f2f2ee', hShade: '#d4d4d0', tFill: '#efefeb', tShade: '#cfcfca', roof: '#222', wall: '#f7f7f4', water: '#1a1a1a', waterFill: '#f3f3f0', leaf: '#ecece8', ribbon: '#f6f6f3', accent: '#222', gold: '#444', snow: '#ffffff', lw: 0.9 },
    land: { color: '#f7f6f2', alpha: 0.35, coastColor: '#1c1c1c', coastWidth: 1.6, rings: 2, ringGap: 8, ringWidth: 0.8, ringColor: '#1c1c1c', ringAlpha: 0.45, ringFade: 0.7, glow: false, glowColor: '#ddd', glowSize: 20, shade: false, shadeColor: '#ccc', shadeSize: 12 },
    seaHatch: false,
    paths: {
      river: { color: '#1c1c1c', width: 5.5, fill: true },
      stream: { color: '#1c1c1c', width: 1.6, fill: false },
      road: { color: '#1c1c1c', width: 2.2, dash: null },
      trail: { color: '#333', width: 1.4, dash: [2.4, 3.4] },
      searoute: { color: '#333', width: 1.5, dash: [8, 6] },
      border: { color: '#1c1c1c', width: 1.6, dash: [10, 4, 1.5, 4] },
      wall: { color: '#111', width: 4.2, wall: true }
    },
    region: { fill: 'rgba(0,0,0,0.04)', stroke: '#222', hatch: true },
    label: { color: '#1a1a1a', halo: '#f7f7f4', font: 'EB Garamond' },
    tools: { pen: '#1a1a1a', water: '#c8c8c4', river: '#1a1a1a', road: '#1a1a1a', text: '#1a1a1a', halo: '#f7f7f4' }
  },
  engraving: {
    ru: 'Старая гравюра', en: 'Old engraving',
    paper: 'vellum',
    palette: { hatch: true, ink: '#3a332c', dark: '#2c261f', paperLight: '#efe6d4', mFill: '#e7dcc8', mShade: '#cbbfa8', hFill: '#e4d8c2', hShade: '#c8bba4', tFill: '#ddd2bc', tShade: '#b7aa92', roof: '#3a332c', wall: '#efe6d4', water: '#3a332c', waterFill: '#e4dccb', leaf: '#e2d6c0', ribbon: '#efe6d4', accent: '#3a332c', gold: '#6a5a40', snow: '#f7f1e4', lw: 1 },
    land: { color: '#e9dfcc', alpha: 0.42, coastColor: '#3a332c', coastWidth: 2.2, rings: 0, ringGap: 10, ringWidth: 1, ringColor: '#3a332c', ringAlpha: 0.5, ringFade: 0.7, glow: false, glowColor: '#ddd', glowSize: 16, shade: false, shadeColor: '#cbb', shadeSize: 12 },
    seaHatch: true,
    paths: {
      river: { color: '#3a332c', width: 6, fill: true },
      stream: { color: '#3a332c', width: 1.8, fill: false },
      road: { color: '#3a332c', width: 2.6, dash: [9, 6] },
      trail: { color: '#4a433c', width: 1.6, dash: [2.6, 3.6] },
      searoute: { color: '#3a332c', width: 1.7, dash: [8, 7] },
      border: { color: '#3a332c', width: 2, dash: [12, 4, 2, 4] },
      wall: { color: '#2c261f', width: 5, wall: true }
    },
    region: { fill: 'rgba(58,51,44,0.08)', stroke: '#3a332c', hatch: true },
    label: { color: '#2c261f', halo: '#efe6d4', font: 'IM Fell English SC' },
    tools: { pen: '#3a332c', water: '#cfc6b4', river: '#3a332c', road: '#3a332c', text: '#2c261f', halo: '#efe6d4' }
  },
  parchment: {
    ru: 'Раскрашенный пергамент', en: 'Painted parchment',
    paper: 'aged',
    palette: { hatch: false, ink: '#3e3424', dark: '#3e3424', paperLight: '#f3e6c4', mFill: '#d9c89a', mShade: '#b7a57a', hFill: '#c9d0a0', hShade: '#9aaa78', tFill: '#8eaa72', tShade: '#5e7d52', roof: '#8a4e32', wall: '#f0e2c0', water: '#3f6d62', waterFill: '#c5d5c4', leaf: '#9bb57a', ribbon: '#f0e2bc', accent: '#8a4030', gold: '#b08940', snow: '#f7f3e6', lw: 0.95 },
    land: { color: '#e4d3a4', alpha: 0.92, coastColor: '#4a3a24', coastWidth: 2.6, rings: 3, ringGap: 10, ringWidth: 1.2, ringColor: '#5c6a52', ringAlpha: 0.55, ringFade: 0.75, glow: true, glowColor: '#c5d0b4', glowSize: 28, shade: true, shadeColor: '#cbb888', shadeSize: 18 },
    seaHatch: false,
    paths: {
      river: { color: '#3f6d62', width: 7.5, fill: true },
      stream: { color: '#4d7a6c', width: 2.2, fill: false },
      road: { color: '#6a4528', width: 3.2, dash: [10, 6] },
      trail: { color: '#7a5a38', width: 2, dash: [3, 4] },
      searoute: { color: '#3d5e58', width: 2.1, dash: [10, 8] },
      border: { color: '#7a4030', width: 2.4, dash: [13, 5, 2, 5] },
      wall: { color: '#3e3424', width: 5.4, wall: true }
    },
    region: { fill: 'rgba(90, 120, 70, 0.2)', stroke: '#5c6a40', hatch: false },
    label: { color: '#3e3424', halo: '#f0e2bc', font: 'Cormorant Garamond' },
    tools: { pen: '#3e3424', water: '#b7cfc4', river: '#3f6d62', road: '#6a4528', text: '#3e3424', halo: '#f0e2bc' }
  },
  atlas: {
    ru: 'Светлый атлас', en: 'Light atlas',
    paper: 'white',
    palette: { hatch: false, ink: '#3d4c55', dark: '#3d4c55', paperLight: '#f7fbfd', mFill: '#e7eef0', mShade: '#c5d4d8', hFill: '#e4eedc', hShade: '#c5d6b8', tFill: '#c5ddb8', tShade: '#8fb48a', roof: '#c98474', wall: '#f7f4ee', water: '#7eafc0', waterFill: '#d5ebf2', leaf: '#b7d4ae', ribbon: '#f4f7f8', accent: '#c46b62', gold: '#c4a46a', snow: '#ffffff', lw: 0.8 },
    land: { color: '#f4f1e6', alpha: 1, coastColor: '#8aa0a8', coastWidth: 1.4, rings: 0, ringGap: 8, ringWidth: 1, ringColor: '#b7d0d8', ringAlpha: 0.4, ringFade: 0.6, glow: true, glowColor: '#d5ebf2', glowSize: 22, shade: false, shadeColor: '#e4eedc', shadeSize: 12 },
    seaWash: '#d7ebf3',
    seaHatch: false,
    paths: {
      river: { color: '#7eafc0', width: 6.5, fill: true },
      stream: { color: '#8ebccc', width: 2, fill: false },
      road: { color: '#c4a06a', width: 3, dash: null },
      trail: { color: '#d0b48a', width: 1.8, dash: [3, 3.5] },
      searoute: { color: '#7aa0b0', width: 2, dash: [9, 7] },
      border: { color: '#d07a72', width: 2.8, dash: null },
      wall: { color: '#6d7c84', width: 4.6, wall: true }
    },
    region: { fill: 'rgba(208, 122, 114, 0.16)', stroke: '#d07a72', hatch: false },
    label: { color: '#3d4c55', halo: '#f7fbfd', font: 'Philosopher' },
    tools: { pen: '#3d4c55', water: '#d5ebf2', river: '#7eafc0', road: '#c4a06a', text: '#3d4c55', halo: '#f7fbfd' }
  },
  elven: {
    ru: 'Эльфийская рукопись', en: 'Elven manuscript',
    paper: 'mint',
    palette: { hatch: true, ink: '#1e3d3a', dark: '#16332f', paperLight: '#e7f0e4', mFill: '#d5e4d4', mShade: '#b7cbb4', hFill: '#d0e0cc', hShade: '#b0c6ae', tFill: '#c5d8bc', tShade: '#8eae90', roof: '#1e3d3a', wall: '#e7f0e4', water: '#1e4a48', waterFill: '#d5e6e0', leaf: '#d4e4c8', ribbon: '#e7f0e4', accent: '#8a6a28', gold: '#c4a24a', snow: '#f4faf6', lw: 0.95 },
    land: { color: '#e4efe0', alpha: 0.7, coastColor: '#1e3d3a', coastWidth: 2, rings: 3, ringGap: 9, ringWidth: 1, ringColor: '#c4a24a', ringAlpha: 0.55, ringFade: 0.7, glow: false, glowColor: '#d5e6e0', glowSize: 18, shade: false, shadeColor: '#c5d8bc', shadeSize: 12 },
    seaHatch: false,
    paths: {
      river: { color: '#1e4a48', width: 6.2, fill: true },
      stream: { color: '#2a5c56', width: 1.8, fill: false },
      road: { color: '#8a6a28', width: 2.6, dash: [8, 6] },
      trail: { color: '#3d5c48', width: 1.6, dash: [2.4, 3.6] },
      searoute: { color: '#1e4a48', width: 1.8, dash: [9, 7] },
      border: { color: '#c4a24a', width: 2.2, dash: [11, 5, 2, 5] },
      wall: { color: '#1e3d3a', width: 4.8, wall: true }
    },
    region: { fill: 'rgba(196, 162, 74, 0.14)', stroke: '#c4a24a', hatch: true },
    label: { color: '#1e3d3a', halo: '#e7f0e4', font: 'Cinzel' },
    tools: { pen: '#1e3d3a', water: '#c5ddd6', river: '#1e4a48', road: '#8a6a28', text: '#1e3d3a', halo: '#e7f0e4' }
  },
  night: {
    ru: 'Ночная карта', en: 'Night chart',
    paper: 'night',
    palette: { hatch: true, ink: '#e6d7a8', dark: '#f0e6c4', paperLight: '#1c2740', mFill: '#24324c', mShade: '#1a2438', hFill: '#24344a', hShade: '#1c283c', tFill: '#2a3c48', tShade: '#1c2c38', roof: '#e6d7a8', wall: '#2a3850', water: '#d7c48a', waterFill: '#1a2740', leaf: '#cfc08a', ribbon: '#24324c', accent: '#e6d7a8', gold: '#e0c878', snow: '#f4efe0', lw: 1 },
    land: { color: '#24344c', alpha: 0.95, coastColor: '#e6d7a8', coastWidth: 1.8, rings: 2, ringGap: 9, ringWidth: 0.9, ringColor: '#cbb87a', ringAlpha: 0.45, ringFade: 0.7, glow: false, glowColor: '#1a2740', glowSize: 16, shade: false, shadeColor: '#1a2438', shadeSize: 12 },
    seaHatch: false,
    stars: true,
    paths: {
      river: { color: '#d7c48a', width: 5.5, fill: true },
      stream: { color: '#e6d7a8', width: 1.7, fill: false },
      road: { color: '#e0c878', width: 2.4, dash: [9, 6] },
      trail: { color: '#cfc08a', width: 1.5, dash: [2.4, 3.4] },
      searoute: { color: '#d7c48a', width: 1.7, dash: [8, 7] },
      border: { color: '#e6d7a8', width: 1.8, dash: [10, 4, 1.6, 4] },
      wall: { color: '#f0e6c4', width: 4.4, wall: true }
    },
    region: { fill: 'rgba(224, 200, 120, 0.12)', stroke: '#e0c878', hatch: true },
    label: { color: '#f0e6c4', halo: '#1c2740', font: 'Cinzel Decorative' },
    tools: { pen: '#e6d7a8', water: '#2a4060', river: '#d7c48a', road: '#e0c878', text: '#f0e6c4', halo: '#1c2740' }
  },
  journal: {
    ru: 'Путевой дневник', en: 'Travel journal',
    paper: 'journal',
    palette: { hatch: false, ink: '#4a3b2c', dark: '#4a3b2c', paperLight: '#f6efe2', mFill: '#efe4d0', mShade: '#d9cbb4', hFill: '#e7dcc8', hShade: '#d2c4ac', tFill: '#ddd2b8', tShade: '#c4b496', roof: '#6a4a34', wall: '#f6efe2', water: '#5c5348', waterFill: '#efe6d6', leaf: '#e4d8c0', ribbon: '#f3ead8', accent: '#6a4030', gold: '#8a7048', snow: '#fbf7f0', lw: 1.05 },
    land: { color: '#f3ead8', alpha: 0.8, coastColor: '#4a3b2c', coastWidth: 1.8, rings: 1, ringGap: 8, ringWidth: 0.8, ringColor: '#6a5a48', ringAlpha: 0.4, ringFade: 0.6, glow: false, glowColor: '#efe6d6', glowSize: 14, shade: false, shadeColor: '#e4d8c0', shadeSize: 10 },
    seaHatch: false,
    sketch: true,
    paths: {
      river: { color: '#5c5348', width: 5.8, fill: true },
      stream: { color: '#5c5348', width: 1.8, fill: false },
      road: { color: '#5a4634', width: 2.6, dash: [7, 5] },
      trail: { color: '#6a5644', width: 1.7, dash: [2.2, 3.2] },
      searoute: { color: '#5c5348', width: 1.7, dash: [7, 6] },
      border: { color: '#6a4030', width: 1.8, dash: [8, 4, 1.5, 4] },
      wall: { color: '#4a3b2c', width: 4.6, wall: true }
    },
    region: { fill: 'rgba(90, 70, 48, 0.1)', stroke: '#5a4634', hatch: true },
    label: { color: '#4a3b2c', halo: '#f6efe2', font: 'Marck Script' },
    tools: { pen: '#4a3b2c', water: '#e4d8c4', river: '#5c5348', road: '#5a4634', text: '#4a3b2c', halo: '#f6efe2' }
  }
};

export const STYLE_KEYS = Object.keys(STYLES);

export function styleOf(key) { return STYLES[key] || STYLES.ink; }

export function styleName(key, lang) {
  const s = styleOf(key);
  return lang === 'en' ? s.en : s.ru;
}

export function paletteOf(style, inkOverride) {
  const P = { ...styleOf(style).palette };
  if (inkOverride) { P.ink = inkOverride; P.dark = inkOverride; }
  return P;
}

export function landOf(style) { return { ...styleOf(style).land }; }

export function pathLook(style, kind) {
  const paths = styleOf(style).paths;
  return paths[kind] || paths.road;
}
