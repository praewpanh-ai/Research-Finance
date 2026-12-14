/**
 * "Blocks" Flat Color System, Curated Chapter Palettes, Category Colors,
 * and WCAG 2.1 Contrast Verification Utilities.
 *
 * Strictly flat saturated color fields — zero gradients, zero glow, zero grain.
 */

import type { Category } from '../../contracts/data.js';
import type { PaletteTheme } from '../../contracts/story.js';

export type RGBTuple = [number, number, number];

export const CORE_COLORS = {
  ink: '#111111',
  bone: '#FDF0F4',
  paper: '#F7E1EA',
  ghostOnInk: '#1F1419',
  ghostOnBone: '#EAD5DE',
  emptyCell: '#241B20',
  dimCell: '#1C1419',
  quietCell: '#2F2229',
  ruleDark: '#3F2A34',
  ruleLight: '#D9BAC7',
  mutedTextOnInk: '#D9BAC7',
  mutedTextOnBone: '#4A3941',
  solar: '#FF85C8',
  rose: '#FFC2E6',
  olive: '#E676A8',
  ember: '#FF5C9D',
  ochre: '#FF9EBB',
  coral: '#FF75A0',
  lavender: '#DDA6FF',
  mint: '#FFD4E8',
  cobalt: '#C4A3FF',
  lime: '#FFB3D9',
  cyan: '#FFCCE5',
  peach: '#FFB0C8',
} as const;

/**
 * Parse a 6-digit or 3-digit hex color string into an [R, G, B] tuple (0..255).
 */
export function hexToRgb(hex: string): RGBTuple {
  const clean = hex.replace(/^#/, '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0]! + clean[0]!, 16);
    const g = parseInt(clean[1]! + clean[1]!, 16);
    const b = parseInt(clean[2]! + clean[2]!, 16);
    return [r, g, b];
  }
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
}

/**
 * Convert an [R, G, B] tuple (0..255) to a #RRGGBB hex string.
 */
export function rgbToHex(rgb: Readonly<RGBTuple>): string {
  const clampByte = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    clampByte(rgb[0]).toString(16).padStart(2, '0').toUpperCase() +
    clampByte(rgb[1]).toString(16).padStart(2, '0').toUpperCase() +
    clampByte(rgb[2]).toString(16).padStart(2, '0').toUpperCase()
  );
}

/**
 * Linearly interpolate between two RGB tuples.
 */
export function mixRgb(a: Readonly<RGBTuple>, b: Readonly<RGBTuple>, t: number): RGBTuple {
  const clamped = Math.max(0, Math.min(1, t));
  return [
    a[0] + (b[0] - a[0]) * clamped,
    a[1] + (b[1] - a[1]) * clamped,
    a[2] + (b[2] - a[2]) * clamped,
  ];
}

/**
 * Compute WCAG 2.1 relative luminance (0.0 for pure black, 1.0 for pure white).
 */
export function getRelativeLuminance(hexOrRgb: string | Readonly<RGBTuple>): number {
  const [r, g, b] = typeof hexOrRgb === 'string' ? hexToRgb(hexOrRgb) : hexOrRgb;
  const toLinear = (channel: number): number => {
    const sRGB = channel / 255;
    return sRGB <= 0.04045 ? sRGB / 12.92 : Math.pow((sRGB + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/**
 * Compute WCAG 2.1 contrast ratio between two colors (range 1.0 .. 21.0).
 */
export function getContrastRatio(
  fg: string | Readonly<RGBTuple>,
  bg: string | Readonly<RGBTuple>
): number {
  const l1 = getRelativeLuminance(fg);
  const l2 = getRelativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Verify whether a foreground/background pair meets WCAG AA contrast (default >= 4.5).
 */
export function meetsContrastAA(
  fg: string | Readonly<RGBTuple>,
  bg: string | Readonly<RGBTuple>,
  minRatio = 4.5
): boolean {
  return getContrastRatio(fg, bg) >= minRatio;
}

/**
 * Category metadata and high-contrast flat colors for all 17 canonical categories.
 * Every category color is chosen so that `getContrastRatio(color, '#111111') >= 4.5`.
 */
export interface CategoryMeta {
  id: Category;
  label: string;
  shortLabel: string;
  color: string;
  rgb: RGBTuple;
  textColor: string;
}

export const CATEGORY_COLORS: Record<Category, string> = {
  groceries: '#B9B744', // Olive
  'eating out': '#FF6B57', // Vermilion Coral
  takeaway: '#FF884D', // Tangerine
  coffee: '#E3A83C', // Warm Ochre
  transport: '#A9A2E0', // Lavender
  travel: '#6E8BFF', // Electric Cobalt
  shopping: '#FFC2E6', // Soft Rose Pink
  fun: '#FF85C8', // Vivid Sakura Pink
  subscriptions: '#6BE8F2', // Cyan Ice
  bills: '#B9F0C6', // Mint
  rent: '#D7F246', // Acid Lime
  health: '#98E690', // Sage Green
  gifts: '#FFB58A', // Warm Peach
  fees: '#D4CFC2', // Stone Bone
  savings: '#8FD6FF', // Sky Blue
  transfers: '#A8A49B', // Neutral Warm Grey
  income: '#FF5C9D', // Hot Pink
};

export const CATEGORY_LABELS: Record<Category, string> = {
  groceries: 'ของชำและซุปเปอร์ฯ',
  'eating out': 'ทานอาหารนอกบ้าน',
  takeaway: 'สั่งกลับบ้าน',
  coffee: 'กาแฟและคาเฟ่',
  transport: 'เดินทางในเมือง',
  travel: 'ท่องเที่ยวและเดินทาง',
  shopping: 'ช้อปปิ้งและอุปกรณ์',
  fun: 'บันเทิงและกิจกรรม',
  subscriptions: 'สมาชิกและซอฟต์แวร์',
  bills: 'บิลและสาธารณูปโภค',
  rent: 'ค่าเช่าที่พัก/สถานที่',
  health: 'สุขภาพและแพทย์',
  gifts: 'ของขวัญและบริจาค',
  fees: 'ค่าธรรมเนียมและภาษี',
  savings: 'เงินออมและลงทุน',
  transfers: 'โอนเงินระหว่างบัญชี',
  income: 'รายรับ',
};

export const CATEGORY_META: Record<Category, CategoryMeta> = Object.fromEntries(
  (Object.keys(CATEGORY_COLORS) as Category[]).map((cat) => {
    const color = CATEGORY_COLORS[cat];
    return [
      cat,
      {
        id: cat,
        label: CATEGORY_LABELS[cat],
        shortLabel: CATEGORY_LABELS[cat].toUpperCase(),
        color,
        rgb: hexToRgb(color),
        textColor: CORE_COLORS.ink,
      },
    ];
  })
) as Record<Category, CategoryMeta>;

/**
 * 5-step intensity ramp for the 53×7 contribution grid (quiet -> loud),
 * matching the Blocks v2 visual direction.
 */
export const GRID_INTENSITY_STEPS_RGB: readonly RGBTuple[] = [
  hexToRgb('#2F2229'), // Step 0: Quiet / near-zero
  mixRgb(hexToRgb('#241B20'), hexToRgb(CORE_COLORS.solar), 0.3), // Step 1: Low
  mixRgb(hexToRgb('#241B20'), hexToRgb(CORE_COLORS.solar), 0.62), // Step 2: Medium
  hexToRgb(CORE_COLORS.solar), // Step 3: High (Sakura Pink)
  hexToRgb(CORE_COLORS.bone), // Step 4: Loudest (Blush Bone)
];

export const GRID_INTENSITY_STEPS_HEX: readonly string[] = GRID_INTENSITY_STEPS_RGB.map(rgbToHex);

/**
 * Compute the 0..4 intensity bucket for a day's spend relative to the p97 threshold.
 */
export function getIntensityBucket(spendMinor: number, p97Minor: number): 0 | 1 | 2 | 3 | 4 {
  if (spendMinor <= 0 || p97Minor <= 0) return 0;
  const v = Math.min(1, Math.sqrt(spendMinor / p97Minor));
  if (v < 0.14) return 0;
  if (v < 0.36) return 1;
  if (v < 0.6) return 2;
  if (v < 0.82) return 3;
  return 4;
}

/**
 * 9 Curated Flat "Blocks" Palettes for Chapters.
 * Every foreground/background pair is verified to have WCAG contrast >= 4.5.
 */
export const PALETTES: Record<string, PaletteTheme> = {
  ink_solar: {
    id: 'ink_solar',
    name: 'Ink & Sakura Pink',
    bg: '#111111',
    fg: '#FDF0F4',
    accent: '#FF85C8',
    secondary: '#FF5C9D',
    muted: '#D9BAC7',
    blocks: {
      primary: { bg: '#FF85C8', fg: '#111111' },
      secondary: { bg: '#FFC2E6', fg: '#111111' },
      tertiary: { bg: '#FF5C9D', fg: '#111111' },
      quaternary: { bg: '#DDA6FF', fg: '#111111' },
    },
  },
  solar_ember: {
    id: 'solar_ember',
    name: 'Sakura & Hot Pink Poster',
    bg: '#111111',
    fg: '#FDF0F4',
    accent: '#FF85C8',
    secondary: '#FF5C9D',
    muted: '#D9BAC7',
    blocks: {
      primary: { bg: '#FF85C8', fg: '#111111' },
      secondary: { bg: '#FF5C9D', fg: '#111111' },
      tertiary: { bg: '#FFC2E6', fg: '#111111' },
      quaternary: { bg: '#DDA6FF', fg: '#111111' },
    },
  },
  ink_rose: {
    id: 'ink_rose',
    name: 'Ink & Rose Matrix',
    bg: '#111111',
    fg: '#FDF0F4',
    accent: '#FFC2E6',
    secondary: '#FF85C8',
    muted: '#D9BAC7',
    blocks: {
      primary: { bg: '#FFC2E6', fg: '#111111' },
      secondary: { bg: '#FF85C8', fg: '#111111' },
      tertiary: { bg: '#FFD4E8', fg: '#111111' },
      quaternary: { bg: '#C4A3FF', fg: '#111111' },
    },
  },
  paper_studio: {
    id: 'paper_studio',
    name: 'Blush Bone & Studio Ink',
    bg: '#111111',
    fg: '#FDF0F4',
    accent: '#FF5C9D',
    secondary: '#E676A8',
    muted: '#D9BAC7',
    blocks: {
      primary: { bg: '#FDF0F4', fg: '#111111' },
      secondary: { bg: '#FF5C9D', fg: '#111111' },
      tertiary: { bg: '#E676A8', fg: '#111111' },
      quaternary: { bg: '#FF85C8', fg: '#111111' },
    },
  },
  olive_lime: {
    id: 'olive_lime',
    name: 'Berry & Flamingo Pink',
    bg: '#111111',
    fg: '#FDF0F4',
    accent: '#FFB3D9',
    secondary: '#E676A8',
    muted: '#D9BAC7',
    blocks: {
      primary: { bg: '#FFB3D9', fg: '#111111' },
      secondary: { bg: '#E676A8', fg: '#111111' },
      tertiary: { bg: '#FF9EBB', fg: '#111111' },
      quaternary: { bg: '#FFD4E8', fg: '#111111' },
    },
  },
  lavender_night: {
    id: 'lavender_night',
    name: 'Orchid & Coral Pink Night',
    bg: '#111111',
    fg: '#FDF0F4',
    accent: '#DDA6FF',
    secondary: '#FFC2E6',
    muted: '#D9BAC7',
    blocks: {
      primary: { bg: '#DDA6FF', fg: '#111111' },
      secondary: { bg: '#FFC2E6', fg: '#111111' },
      tertiary: { bg: '#FF85C8', fg: '#111111' },
      quaternary: { bg: '#FF75A0', fg: '#111111' },
    },
  },
  cobalt_bone: {
    id: 'cobalt_bone',
    name: 'Mauve Violet & Blush Bone',
    bg: '#111111',
    fg: '#FDF0F4',
    accent: '#C4A3FF',
    secondary: '#FF85C8',
    muted: '#D9BAC7',
    blocks: {
      primary: { bg: '#C4A3FF', fg: '#111111' },
      secondary: { bg: '#FDF0F4', fg: '#111111' },
      tertiary: { bg: '#FF85C8', fg: '#111111' },
      quaternary: { bg: '#FFD4E8', fg: '#111111' },
    },
  },
  crimson_ink: {
    id: 'crimson_ink',
    name: 'Coral Rose & Peony',
    bg: '#111111',
    fg: '#FDF0F4',
    accent: '#FF75A0',
    secondary: '#FF9EBB',
    muted: '#D9BAC7',
    blocks: {
      primary: { bg: '#FF75A0', fg: '#111111' },
      secondary: { bg: '#FF9EBB', fg: '#111111' },
      tertiary: { bg: '#FF85C8', fg: '#111111' },
      quaternary: { bg: '#FDF0F4', fg: '#111111' },
    },
  },
  mint_obsidian: {
    id: 'mint_obsidian',
    name: 'Blush Pink & Obsidian',
    bg: '#111111',
    fg: '#FDF0F4',
    accent: '#FFD4E8',
    secondary: '#FF85C8',
    muted: '#D9BAC7',
    blocks: {
      primary: { bg: '#FFD4E8', fg: '#111111' },
      secondary: { bg: '#FF85C8', fg: '#111111' },
      tertiary: { bg: '#DDA6FF', fg: '#111111' },
      quaternary: { bg: '#FF5C9D', fg: '#111111' },
    },
  },
};

export const PALETTE_LIST: readonly PaletteTheme[] = Object.values(PALETTES);

/**
 * Retrieve a PaletteTheme by ID, falling back to `ink_solar` if unknown.
 */
export function getPaletteById(paletteId?: string): PaletteTheme {
  if (paletteId && PALETTES[paletteId]) {
    return PALETTES[paletteId]!;
  }
  return PALETTES.ink_solar!;
}
