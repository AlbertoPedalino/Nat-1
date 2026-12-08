// How long the interface's transitions take, in ms of the comic style:
// `fast` for hover and focus, `normal` for things that open, fade or slide,
// `slow` for larger moves. Animations with their own rhythm (dice, map
// effects) keep theirs.
//
// The chosen style sets the pace (shapes.js `motion`, as `--gb-motion-pace`):
// a time is always written through motionTime (an opacity fading in
// motionTime(DURATIONS.fast), never DURATIONS.fast followed by "ms"), so a
// brisker or calmer style (or one with no motion: a pace of 0) reaches every
// transition and animation.
export function motionTime(ms) {
  return `calc(${ms}ms * var(--gb-motion-pace))`;
}

// How far a thing moves as it is touched (a hop under the cursor, a lift, a
// press), in px of the comic style, as far as the style hops
// (`--gb-motion-hop`; 0: it stays put); and how much it squashes when pressed.
export function motionShift(x, y) {
  return `translate(calc(${x}px * var(--gb-motion-hop)), calc(${y}px * var(--gb-motion-hop)))`;
}

export function motionSquash(amount) {
  return `scale(calc(1 - ${amount} * var(--gb-motion-hop)))`;
}

// Where a touched thing does not hop or squash: for whoever asked their
// system for less motion, and on a touch screen. There a press is a tap, the
// hover a finger left on it, and a thing moving under it made the phone lift
// everything painted after it onto a layer of its own and back, a fraction of
// a pixel off: the text and buttons around it shook.
export const PRESS_STILL = '@media (prefers-reduced-motion: reduce), (hover: none)';

// An animation left out for whoever asked their system for less motion: what
// it animates stands as it rests. Spread last in the sx that animates.
export const STILL_WHEN_REDUCED = Object.freeze({ '@media (prefers-reduced-motion: reduce)': { animation: 'none' } });
// What is there only to move (a spark, a burst's particles), left out whole.
export const GONE_WHEN_REDUCED = Object.freeze({ '@media (prefers-reduced-motion: reduce)': { display: 'none' } });

export const DURATIONS = Object.freeze({
  fast: 120,
  normal: 160,
  slow: 220,
});

// The "working" die (BusyDie): one turn.
export const BUSY_MOTION = Object.freeze({ turn: 900 });

// An icon button's icon twitching under the pointer (iconButtonLook).
export const ICON_MOTION = Object.freeze({ twitch: 400 });

// A drawn roll toast's moments (DrawnToast.jsx): at a natural 20 what grows up it
// (`grow`) and each flower opening on it (`bloom`); at a natural 1 the toast
// leaning (`lean`) and what claws up before it (`claw`); `…After`, the beat
// each waits first. What is marked on one (a hole, a pen's ring: `mark`)
// comes a `beat` after the last; a `flash` goes off before it, a `bulb`
// goes off beside it; what is hung on one swings to rest (`swing`). One that
// arrives spinning takes `spin`, one slapped down takes `slap`; one that is
// hit takes `jolt` to stop shaking, starting `joltAfter` its arrival began.
export const TOAST_MOTION = Object.freeze({
  beat: 250,
  mark: 400,
  flash: 700,
  bulb: 1100,
  swing: 1300,
  spin: 850,
  slap: 460,
  jolt: 1300,
  joltAfter: 975,
  grow: 1100,
  bloom: 500,
  bloomAfter: 150,
  lean: 700,
  leanAfter: 150,
  claw: 1500,
  clawAfter: 250,
});

// A dialog popping open (the theme's MuiDialog), a little past its size and
// back, as a toast lands.
export const DIALOG_MOTION = Object.freeze({ pop: 260 });

// A hit point bar's lost stretch (SegmentedMeter): held pale for a beat,
// then drained.
export const METER_MOTION = Object.freeze({
  hold: 450,
  drain: 500,
});

// A gem of a counter (GemPip) relit or spent, and the sparkles a relit one
// throws (each one a little after the last).
export const GEM_MOTION = Object.freeze({
  relit: 340,
  spent: 280,
  spark: 520,
  sparkStagger: 40,
});
