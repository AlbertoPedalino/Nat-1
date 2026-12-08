import { getContrastRatio } from '@mui/material';
import { UI_COLORS, OPACITY, panelScreentone, paletteOf, uiLighten, uiMix } from './colors.js';
import { themedValue } from './themedValues.js';
import { INK_EDGE, UI_SHADOWS } from './shadows.js';
import { DURATIONS, ICON_MOTION, PRESS_STILL, STILL_WHEN_REDUCED, motionTime, motionShift, motionSquash } from './motion.js';
import { LINE_HEIGHTS } from './fonts.js';

// The drawn, raised button: an ink edge, a solid shadow under it, pushed down
// while pressed. The one recipe for every filled button: the theme's
// contained buttons take the edge (PRESSABLE_EDGE_SX) over their own colour,
// and a button of any colour (a roll on a card) takes pressableSx(fill).
// It hops up a little under the cursor and squashes when pressed.
// How anything pressed moves: a hop under the cursor, a squash while
// pressed, `squash` of its size (none where it is still: PRESS_STILL); `when`
// narrows both (a gem: ':not(:disabled)'). As far as the style hops
// (shapes.js motion.hop): 1px in the comic one.
export function pressMotionSx({ squash = 0.03, when = '' } = {}) {
  return {
    [`&:hover${when}`]: { transform: motionShift(0, -1) },
    [`&:active${when}`]: { transform: `${motionShift(0, 1)} ${motionSquash(squash)}` },
    [PRESS_STILL]: { [`&:hover${when}, &:active${when}`]: { transform: 'none' } },
  };
}

// What a pressed thing moves with, eased. The raised button below takes it
// with its shadows; a pressed panel (a stat tile) takes it alone.
export const PRESS_MOTION_SX = Object.freeze({
  transition: `transform ${motionTime(DURATIONS.fast)} ease, box-shadow ${motionTime(DURATIONS.fast)} ease, background-color ${motionTime(DURATIONS.fast)} ease, border-color ${motionTime(DURATIONS.fast)} ease`,
  ...pressMotionSx(),
});

// A small thing picked from a row (a swatch, a coin) grown a fifth under the
// cursor; still where a press is (PRESS_STILL).
export const HOVER_GROW_SX = Object.freeze({
  transition: `transform ${motionTime(DURATIONS.fast)} ease`,
  '&:hover': { transform: 'scale(1.2)' },
  [PRESS_STILL]: { '&:hover': { transform: 'none' } },
});

// A bar of keys pressed one at a time (a button group as the Rest one, a
// toggle group, the dice pill): the bar is raised as one button, its keys
// lie in it.
export const KEY_BAR_SX = Object.freeze({ boxShadow: UI_SHADOWS.press });

export const PRESSABLE_EDGE_SX = Object.freeze({
  ...PRESS_MOTION_SX,
  border: INK_EDGE,
  boxShadow: UI_SHADOWS.press,
  '&:hover': { ...PRESS_MOTION_SX['&:hover'], boxShadow: UI_SHADOWS.lifted },
  '&:active': { ...PRESS_MOTION_SX['&:active'], boxShadow: UI_SHADOWS.pressed },
});

// The ink that reads best on `fill`: the dark lettering (onFill) on a light fill, the
// primary text on a dark one. A light palette's two are both dark, so there
// the page's surface is a third, for a deep fill (a dark blue, a brown).
// Worked out in each palette's hexes (a contrast reads no CSS variables) and
// given as a themed value, so it follows the chosen palette (themedValues.js).
export function inkOn(fill) {
  return themedValue(`ink-on:${fill}`, (resolve, { paletteId }) => readableInk(resolve, resolve(fill), paletteId));
}

function readableInk(resolve, fill, paletteId) {
  const inks = paletteOf(paletteId).mode === 'light'
    ? [UI_COLORS.onFill, UI_COLORS.textPrimary, UI_COLORS.surface]
    : [UI_COLORS.onFill, UI_COLORS.textPrimary];
  // The first of the best: on a tie the dark lettering, as before.
  return inks.reduce((best, ink) => (
    getContrastRatio(fill, resolve(ink)) > getContrastRatio(fill, resolve(best)) ? ink : best
  ));
}

// A colour of meaning written as text (a tag's words in its entity's colour,
// a tinted chip's label): itself on a dark palette; on a light one, as deep
// a shade of it as reads on the page's surfaces (contrast AA), as those
// colours (ENTITY_COLORS, a monster's orange) are picked to read on the dark.
const READABLE_TEXT = 4.5;
export function textTone(color) {
  // A theme path ('text.secondary') is MUI's to read, and already reads.
  if (!color || /^[a-z]+\.[a-z]/i.test(color)) return color;
  return themedValue(`text-tone:${color}`, (resolve, { paletteId }) => {
    const own = resolve(color);
    if (paletteOf(paletteId).mode !== 'light') return own;
    const grounds = [resolve(UI_COLORS.surface), resolve(UI_COLORS.surfaceRaised)];
    const reads = (tone) => grounds.every((ground) => getContrastRatio(tone, ground) >= READABLE_TEXT);
    for (let shade = 0; shade <= 1; shade += 0.05) {
      const tone = resolve(uiMix(own, UI_COLORS.textPrimary, shade));
      if (reads(tone)) return tone;
    }
    return resolve(UI_COLORS.textPrimary);
  });
}

// A sticker (a solid chip, a mark on a map piece) filled in `tone`, with the
// ink that reads on it. On a dark palette the tone itself; on a light one a
// pale wash of it over the surface (STICKER_WASH of the way to it), as the
// tones a light palette reads as text (`<role>Text`) are deep, and a deep
// sticker on the paper reads as a hole.
const STICKER_WASH = 0.72;
function stickerFillOf(resolve, tone, paletteId) {
  return resolve(paletteOf(paletteId).mode === 'light' ? uiMix(tone, UI_COLORS.surface, STICKER_WASH) : tone);
}
export function stickerSx(tone) {
  return {
    backgroundColor: themedValue(`sticker-fill:${tone}`, (resolve, { paletteId }) => stickerFillOf(resolve, tone, paletteId)),
    color: themedValue(`sticker-ink:${tone}`, (resolve, { paletteId }) => readableInk(resolve, stickerFillOf(resolve, tone, paletteId), paletteId)),
  };
}

// A button that cannot be pressed now (a core book always in use, an action
// not available yet): it keeps its fill and its ink, so it reads as before,
// lies flat — no shadow, nothing to press — under the comic screentone (the
// panel bars' own, panelScreentone), a little quieter: "switched off", still
// legible. MUI's
// own disabled grey would write its label in a pale grey over the fill
// (white on gold). The one disabled look of every raised button and icon
// button.
export const UNPRESSABLE_SX = Object.freeze({
  boxShadow: 'none',
  backgroundImage: panelScreentone(UI_COLORS.edge),
  opacity: OPACITY.heavy,
});

// A raised button filled with `fill`, its label in the ink that reads on it.
export function pressableSx(fill) {
  const ink = inkOn(fill);
  return {
    ...PRESSABLE_EDGE_SX,
    color: ink,
    // Plain CSS names, so the recipe also works in the theme's overrides
    // (where the sx shorthand `bgcolor` is not read).
    backgroundColor: fill,
    '&:hover': { ...PRESSABLE_EDGE_SX['&:hover'], backgroundColor: uiLighten(fill, 0.12) },
    '&.Mui-disabled': { ...UNPRESSABLE_SX, color: ink },
  };
}

// Every icon button (rename, delete, close, a stepper's −/+): the raised,
// drawn button on the raised surface, its icon quiet until the cursor lights
// it in the accent. Raised because it is pressed, like every button. The
// theme gives it to every IconButton (`radius` in px there; a multiple of the
// theme radius in sx), so a screen never draws its own; a remove (`danger`,
// TipIconButton's) keeps its red. In plain CSS names, so it works in both.
//
// A surface of its own (the battle map's glass: mapIconButtonSx) is passed as
// `surface`, its icon colour as `tone` (kept under the cursor too), and
// `solidHover` keeps that surface under the cursor rather than lightening it,
// where a lighter wash would show the board through.
export function iconButtonLook(radius = 1, { surface = UI_COLORS.surfaceRaised, tone = null, solidHover = false } = {}) {
  return {
    ...PRESSABLE_EDGE_SX,
    borderRadius: radius,
    backgroundColor: surface,
    color: tone || UI_COLORS.textSecondary,
    '&:hover': {
      ...PRESSABLE_EDGE_SX['&:hover'],
      backgroundColor: solidHover ? surface : uiLighten(surface, 0.08),
      color: tone || UI_COLORS.accent,
    },
    // Its icon answers the pointer with a little twitch, as a thing touched.
    '&:hover svg, &.Mui-focusVisible svg': ICON_TWITCH_SX,
    '&.Mui-disabled': { ...UNPRESSABLE_SX, color: tone || UI_COLORS.textSecondary },
  };
}

const ICON_TWITCH_SX = Object.freeze({
  animation: `gbIconTwitch ${motionTime(ICON_MOTION.twitch)} ease`,
  '@keyframes gbIconTwitch': {
    '25%': { rotate: '-14deg' },
    '60%': { rotate: '10deg' },
    '100%': { rotate: '0deg' },
  },
  ...STILL_WHEN_REDUCED,
});

// An icon button that is part of something else, not a button of its own:
// the clear X inside a search field, the 5etools link beside a name, a key
// inside a raised bar (the dice pill), a drag or resize grip. Flat: what it
// sits in is the thing pressed. The only icon buttons without the raised look.
export const PART_ICON_BUTTON_SX = Object.freeze({
  border: 'none',
  boxShadow: 'none',
  backgroundColor: 'transparent',
  '&:hover': { boxShadow: 'none', transform: 'none', backgroundColor: 'transparent' },
  '&:active': { boxShadow: 'none', transform: 'none' },
});

// The small square button of a −/+ stepper (hit points, XP, a quantity): the
// icon button sized to `size`, its icon in `tone`, red under the cursor when
// `danger`. Every stepper in the app takes it.
export function stepButtonSx(size = 20, { tone = null, danger = false } = {}) {
  const look = iconButtonLook(1);
  return {
    ...look,
    width: size,
    height: size,
    minWidth: 0,
    p: 0,
    flex: '0 0 auto',
    color: tone || 'text.secondary',
    '&:hover': {
      ...look['&:hover'],
      color: danger ? UI_COLORS.danger : (tone || UI_COLORS.accent),
    },
  };
}

// A row you roll by clicking it (a saving throw, a skill): a button, raised
// like every button — the ink edge on the raised surface, the solid shadow
// under it — that hops under the cursor and squashes when pressed.
export const ROLL_ROW_SX = Object.freeze({
  ...pressableSx(UI_COLORS.surfaceRaised),
  color: 'inherit',
  borderRadius: 1,
  cursor: 'pointer',
});

// The modifier on such a row: plain figures in a fixed-width cell, so a column
// of them lines up; a mark on its corner (advantage) is laid over it.
export const ROLL_FIGURE_SX = Object.freeze({
  position: 'relative',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 30,
  flexShrink: 0,
  lineHeight: LINE_HEIGHTS.normal,
});

export const ROLL_FIGURE_MARK_STYLE = Object.freeze({ position: 'absolute', top: -5, right: -6 });

// A toggle (an item's Equip, Stash, Attune or hand, a notes page): the
// raised, drawn button, filled in its tone while on, on the raised surface
// while off — as a clickable chip is in the theme.
export function toggleSx(active, tone = UI_COLORS.accent) {
  return pressableSx(active ? tone : UI_COLORS.surfaceRaised);
}
