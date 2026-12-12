/**
 * Design tokens carried over from the Flutter app: lavender-grey and white surfaces, a soft violet primary,
 * coral and emerald accents, dark violet-graphite text. Manrope for Russian, Montserrat for Kazakh
 * (Manrope has no Ә, Ғ, Қ, Ң, Ұ).
 */
import { createContext, useContext } from 'react';
import { Platform, type TextStyle } from 'react-native';

/**
 * Android adds the font's own top and bottom padding to every line by default. With Manrope and Montserrat that
 * pushes text a few pixels down inside pills and buttons, so the same layout looked off-centre next to iOS.
 */
export const ANDROID_TEXT: TextStyle = Platform.OS === 'android' ? { includeFontPadding: false, textAlignVertical: 'center' } : {};

/**
 * How far the phone's own text size may enlarge the app's text. Larger still would push words out of cards,
 * pills and the tab bar; 1.3 keeps the "large text" setting readable without breaking the layout.
 */
export const MAX_FONT_SCALE = 1.3;

export type Palette = {
  bg: string;
  surface: string;
  surfaceAlt: string;
  line: string;
  graphite: string;
  slate: string;
  mist: string;
  /** Dark in both themes: text on white pills. */
  ink: string;
  /** Dark fill in both themes: toasts. */
  night: string;
  bar: string;
  shadow: string;
  primary: string;
  primaryInk: string;
  primaryTint: string;
  primaryDeep: string;
  coral: string;
  coralInk: string;
  coralTint: string;
  emerald: string;
  emeraldInk: string;
  emeraldTint: string;
  amberInk: string;
  amberTint: string;
  red: string;
};

export const light: Palette = {
  bg: '#F4F4F9',
  surface: '#FFFFFF',
  surfaceAlt: '#EEEEF5',
  line: '#E4E3EE',
  graphite: '#1E1C2D',
  slate: '#5F5C75',
  mist: '#9895AD',
  ink: '#1E1C2D',
  night: '#1E1C2D',
  bar: '#FFFFFF',
  shadow: 'rgba(43,38,96,0.12)',
  primary: '#6B5FD3',
  primaryInk: '#5144C0',
  primaryTint: '#EEECFC',
  primaryDeep: '#4E42B8',
  coral: '#FF8A73',
  coralInk: '#C24E39',
  coralTint: '#FFECE7',
  emerald: '#13A06B',
  emeraldInk: '#0D7A51',
  emeraldTint: '#E3F5EC',
  amberInk: '#94650A',
  amberTint: '#FFF3D9',
  red: '#D64545',
};

export const dark: Palette = {
  bg: '#110F1A',
  surface: '#1A1826',
  surfaceAlt: '#242233',
  line: '#2F2C42',
  graphite: '#ECEAF6',
  slate: '#A5A2BD',
  mist: '#76738E',
  ink: '#1E1C2D',
  night: '#2C2A40',
  bar: '#242233',
  shadow: 'rgba(0,0,0,0.4)',
  primary: '#6B5FD3',
  primaryInk: '#AEA6FF',
  primaryTint: '#29244A',
  primaryDeep: '#4E42B8',
  coral: '#FF8A73',
  coralInk: '#FF9C88',
  coralTint: '#3B2420',
  emerald: '#13A06B',
  emeraldInk: '#52D19C',
  emeraldTint: '#11301F',
  amberInk: '#F0C35C',
  amberTint: '#35290F',
  red: '#D64545',
};

export type Weight = 400 | 500 | 600 | 700 | 800;

/** Font files loaded at start (see the root layout). Montserrat has no 800: Kazakh text uses 700 there. */
export const FONTS = {
  'Manrope-400': require('../../assets/fonts/Manrope-400.ttf'),
  'Manrope-500': require('../../assets/fonts/Manrope-500.ttf'),
  'Manrope-600': require('../../assets/fonts/Manrope-600.ttf'),
  'Manrope-700': require('../../assets/fonts/Manrope-700.ttf'),
  'Manrope-800': require('../../assets/fonts/Manrope-800.ttf'),
  'Montserrat-400': require('../../assets/fonts/Montserrat-400.ttf'),
  'Montserrat-500': require('../../assets/fonts/Montserrat-500.ttf'),
  'Montserrat-600': require('../../assets/fonts/Montserrat-600.ttf'),
  'Montserrat-700': require('../../assets/fonts/Montserrat-700.ttf'),
};

export function fontFor(lang: 'ru' | 'kk', w: Weight): string {
  if (lang === 'kk') return `Montserrat-${w === 800 ? 700 : w}`;
  return `Manrope-${w}`;
}

export type Variant = 'display' | 'title' | 'heading' | 'body' | 'bodyStrong' | 'caption' | 'small' | 'label';

export const VARIANTS: Record<Variant, { size: number; weight: Weight; line?: number; spacing?: number; muted?: boolean }> = {
  display: { size: 30, weight: 600, line: 36, spacing: -0.6 },
  title: { size: 24, weight: 600, line: 30, spacing: -0.3 },
  heading: { size: 18, weight: 600, line: 24 },
  body: { size: 15, weight: 500, line: 21 },
  bodyStrong: { size: 15.5, weight: 600, line: 21 },
  caption: { size: 13, weight: 500, line: 18, muted: true },
  small: { size: 12, weight: 500, line: 16, muted: true },
  label: { size: 14, weight: 600, line: 18 },
};

export type Theme = {
  c: Palette;
  dark: boolean;
  lang: 'ru' | 'kk';
  font: (w: Weight) => string;
  text: (v: Variant, extra?: TextStyle) => TextStyle;
};

/** `scale` is the text size the user chose in Settings, on top of the phone's own font size. */
export function makeTheme(isDark: boolean, lang: 'ru' | 'kk', scale = 1): Theme {
  const c = isDark ? dark : light;
  const font = (w: Weight) => fontFor(lang, w);
  return {
    c,
    dark: isDark,
    lang,
    font,
    text: (v, extra) => {
      const s = VARIANTS[v];
      return {
        fontFamily: font(s.weight),
        fontSize: Math.round(s.size * scale * 2) / 2,
        lineHeight: s.line === undefined ? undefined : Math.round(s.line * scale),
        letterSpacing: s.spacing,
        color: s.muted ? c.slate : c.graphite,
        ...ANDROID_TEXT,
        ...extra,
      };
    },
  };
}

export const ThemeContext = createContext<Theme>(makeTheme(false, 'ru'));

export const useTheme = () => useContext(ThemeContext);

/** Violet, coral, emerald, amber: picked by position so neighbouring tiles differ. */
export function tintAt(c: Palette, i: number): [tint: string, ink: string] {
  switch (i % 4) {
    case 0:
      return [c.primaryTint, c.primaryInk];
    case 1:
      return [c.coralTint, c.coralInk];
    case 2:
      return [c.emeraldTint, c.emeraldInk];
    default:
      return [c.amberTint, c.amberInk];
  }
}
