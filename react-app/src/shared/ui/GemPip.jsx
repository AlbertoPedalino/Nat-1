import { Children, cloneElement, useEffect, useRef, useState } from 'react';
import { Box } from '@mui/material';
import { UI_COLORS, uiAlpha, uiDarken, uiLighten, OPACITY } from './colors.js';
import { GEM_TONES, TRAINING_TONES } from './entityColors.js';
import { focusRingSx } from './interactive.js';
import { DURATIONS, GEM_MOTION, GONE_WHEN_REDUCED, PRESS_STILL, STILL_WHEN_REDUCED, motionTime, motionShift } from './motion.js';
import { pressMotionSx } from './pressable.js';
import { PARTICLE_GLYPHS } from './momentParticles.js';
import { useStyleId } from './themeIds.js';
import { styleShapes } from './shapes.js';
import { counterGroup, counterMark, counterStrike, trainingMark, trainingScale } from './counterDrawing.js';
import HandDrawnSvg from './HandDrawnSvg.jsx';
import MeasuredDrawing from './MeasuredDrawing.jsx';

// Every counter of the sheet that is spent and recovered one at a time — a
// spell slot, a pact slot, a feature's uses, a free cast, a hit die — is a
// row of gems: a lit, faceted gem while it is there to spend, its empty
// setting once it is spent. Drawn in the app's comic hand: an inked outline,
// flat cel-shaded facets lit from the top left, a white glint and the solid
// shadow under it every pressable thing has. A gem relit pops with a few
// sparkles; one spent sinks with a wobble (none for reduced motion).
//
// The colours live in entityColors.js (GEM_TONES), the sizes here (GEM_SIZES), the cuts
// in the style's shapes (shapes.js gemCuts): a new look for every gem is a
// change to those two files. A skill's or a save's training mark is a gem of its own cut, still
// (TrainingGem).
//
// - `available`: lit (there to spend) or an empty setting (spent).
// - `kind`: what it counts, which sets its colour (GEM_TONES).
// - `size`: 'md' in a panel of its own, 'sm' inside a card's row.
// - `selected`: ringed in the accent, lifted (a hit die chosen to spend).
// - `onClick` makes it a button; without one it only shows.
// - `place`, `struck`: its place in a row and whether it is the one struck
//   across its group, where the style draws its counters by hand (GemRow
//   gives them).
// Other props (aria-label, title, disabled…) go to the element.

// The cuts are the style's (shapes.js gemCuts): a slot's or a hit die's
// counter, a feature's uses, a training mark. The comic style's hexagons (the
// counter and the uses told apart by colour) and four-sided diamond; the
// gothic one's drops of blood, skulls and crosses; the war one's cartridges,
// grenades and chevrons; the noir one's bullets, shots of whiskey and
// detective's shields; the sci-fi one's power cells; and every other
// style's own (stars and moons, doubloons, gears, rune stones, flowers, eyes,
// pixel coins). A cut may colour a
// kind its own way (`tones`, over GEM_TONES). Drawn here from them. Or the
// style draws its counters or its training marks with the hand-drawing kit
// instead (a cut's `drawing`, counterDrawing.js: the war's rounds and its
// tally in chalk), each a mark in the role its `tones` give its kind.

// Sizes easy to hit with a finger: 'md' in a panel of its own, 'sm' inside a
// card's row.
export const GEM_SIZES = Object.freeze({ md: 26, sm: 22 });

// A regular cut of `sides`, its first point at the top.
function polygon(sides, cx, cy, rx, ry) {
  return Array.from({ length: sides }, (_, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / sides;
    return [cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)];
  });
}

const points = (list) => list.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
const pathOf = (list) => `M${points(list)}Z`;

// A cut's drawing worked out once (a gemCuts entry): its colours by kind
// (`tones`, palette roles resolved), its outline, its parts
// in their shades (`parts`: facets, or a drawn token's shading), its table,
// whether the comic glint shines on it, its solid shadow and the rim of its
// empty setting, all as SVG paths. A cut gem (`sides`, outline and table as
// centre and radii): light from the top left, a facet facing it lit, one
// facing away in shade, the others in the gem's own colour. A drawn token
// (`outline`, `shading`) brings its parts drawn, each in a shade of the gem's
// colour or in a palette role of its own (a bullet's copper on its case); it
// may bring what is left of it once `spent` (an empty case, an empty glass)
// in place of the bare setting, and what marks an `expert` on a training
// mark (a star struck in a shield).
function gemCut(cut) {
  const tones = Object.fromEntries(Object.entries(cut.tones || {}).map(([kind, role]) => [kind, UI_COLORS[role]]));
  // A counter the kit draws keeps its kinds' roles: its pieces are coloured by role.
  if (cut.drawing) return Object.freeze({ tones, drawing: cut.drawing, roles: cut.tones });
  return Object.freeze({ tones, ...(cut.outline ? drawnCut(cut) : cutGem(cut)) });
}

function cutGem(cut) {
  const { sides, outer: outerAt, inner: innerAt, shadowDrop } = cut;
  const outer = polygon(sides, ...outerAt);
  const inner = polygon(sides, ...innerAt);
  const parts = outer.map((from, i) => {
    const to = outer[(i + 1) % sides];
    const shape = pathOf([from, to, inner[(i + 1) % sides], inner[i]]);
    const mx = (from[0] + to[0]) / 2 - 50;
    const my = (from[1] + to[1]) / 2 - 46;
    const facing = (mx * -0.6 + my * -0.8) / Math.hypot(mx, my);
    return { shape, shade: facing > 0.35 ? 'light' : facing < -0.35 ? 'dark' : 'base' };
  });
  return {
    parts,
    table: pathOf(inner),
    glint: true,
    outer: pathOf(outer),
    shadow: pathOf(outer.map(([x, y]) => [x, y + shadowDrop])),
    settingRim: pathOf(outer.map(([x, y]) => [50 + (x - 50) * 0.78, 46 + (y - 46) * 0.78 + 3])),
  };
}

function drawnCut({ outline, shading, spent, expert, glint, centre: [cx, cy], shadowDrop }) {
  // The shadow dropped and the setting's rim shrunk towards the centre.
  const shadowShift = `translate(0 ${shadowDrop})`;
  const settingRimShift = `translate(${cx} ${cy + 3}) scale(0.78) translate(${-cx} ${-cy})`;
  const parts = (list) => list?.map(([shade, shape]) => ({ shape, shade })) ?? null;
  return {
    parts: parts(shading),
    spent: parts(spent),
    expert: parts(expert),
    table: null,
    glint,
    outer: outline,
    shadow: outline,
    shadowShift,
    settingRim: outline,
    settingRimShift,
  };
}

// A style's cuts, worked out once per style.
const CUTS = new Map();
function useGemCuts() {
  const styleId = useStyleId();
  if (!CUTS.has(styleId)) {
    const { gemCuts } = styleShapes(styleId);
    CUTS.set(styleId, Object.fromEntries(Object.entries(gemCuts).map(([name, cut]) => [name, gemCut(cut)])));
  }
  return CUTS.get(styleId);
}

// A tone's flat shades, worked out once.
const shadesCache = new Map();
function shadesOf(tone) {
  if (!shadesCache.has(tone)) {
    shadesCache.set(tone, {
      light: uiLighten(tone, 0.38),
      base: tone,
      dark: uiDarken(tone, 0.42),
      table: uiLighten(tone, 0.18),
      rim: uiAlpha(tone, OPACITY.line),
    });
  }
  return shadesCache.get(tone);
}

// Where the sparkles of a relit gem fly to, as fractions of its size.
const SPARKS = [[-0.9, -0.7], [0.95, -0.55], [0.85, 0.75], [-0.8, 0.8]];

// The role a counter the kit draws is drawn in: its kind's, or the accent
// while it is chosen.
const markRole = (cut, { kind = 'slot', selected = false }) => (selected ? 'accent' : cut.roles[kind] || cut.roles.slot);

export default function GemPip({
  available, kind = 'slot', size = 'md', selected = false, place = 0, struck = false, onClick, sx, ...props
}) {
  const px = GEM_SIZES[size] || GEM_SIZES.md;
  const cuts = useGemCuts();
  // A feature's uses take the uses' cut, every other counter the counter's.
  const cut = kind === 'uses' ? cuts.uses : cuts.counter;
  const interactive = typeof onClick === 'function';
  const motion = useStateChangeMotion(available);
  if (cut.drawing) {
    // A mark of the kit's, taller and narrower than a gem; the one struck
    // across its group keeps a place to be pressed at, the strike itself the
    // row's.
    const { tall, narrow } = counterGroup(cut.drawing);
    const high = Math.round(px * tall);
    const wide = Math.round(high * narrow);
    return (
      <Box
        component={interactive ? 'button' : 'span'}
        type={interactive ? 'button' : undefined}
        onClick={onClick}
        sx={[gemBoxSx(px, interactive, selected), { width: wide, height: high }, sx]}
        {...props}
      >
        {struck ? null : (
          <Box component="span" aria-hidden sx={[MARK_SX, motion.state ? MOTION_SX[motion.state] : null]} onAnimationEnd={motion.done}>
            <HandDrawnSvg {...counterMark(cut.drawing, wide, high, markRole(cut, { kind, selected }), available, place)} />
          </Box>
        )}
      </Box>
    );
  }
  const shades = shadesOf(cut.tones[kind] || GEM_TONES[kind] || GEM_TONES.slot);
  const outline = px >= GEM_SIZES.md ? 2.2 : 1.9;

  return (
    <Box
      component={interactive ? 'button' : 'span'}
      type={interactive ? 'button' : undefined}
      onClick={onClick}
      sx={[gemBoxSx(px, interactive, selected), sx]}
      {...props}
    >
      <Box
        component="svg"
        viewBox="0 0 100 100"
        aria-hidden
        sx={[svgSx, motion.state ? MOTION_SX[motion.state] : null]}
        onAnimationEnd={motion.done}
      >
        {available ? <LitGem cut={cut} shades={shades} /> : <GemSetting cut={cut} shades={shades} />}
        <GemOutline cut={cut} selected={selected} width={outline} />
      </Box>
      {motion.state === 'relit' ? SPARKS.map(([dx, dy], index) => (
        <Box
          key={index}
          component="svg"
          viewBox="0 0 24 24"
          aria-hidden
          sx={sparkSx(px, dx, dy, index)}
        >
          <path d={PARTICLE_GLYPHS.sparkle.d} fill={UI_COLORS.accentHighlight} stroke={UI_COLORS.edge} strokeWidth={2.2} strokeLinejoin="round" />
        </Box>
      )) : null}
    </Box>
  );
}

// A row of counters (a level's slots, a pool's hit dice): gems side by side,
// wrapping. Where the style draws its counters by hand in groups
// (counterDrawing.js: a tally in chalk), the row is laid in those groups, each
// kept whole on its line, every counter told its place, and the last of a
// full group struck across the others: the strike drawn over the group, to
// its size. `gap` is the room between gems, in the theme's steps.
export function GemRow({ gap = 0.5, sx, children }) {
  const { counter } = useGemCuts();
  const gems = Children.toArray(children);
  const every = counter.drawing ? counterGroup(counter.drawing).every : 0;
  if (!every) return <Box sx={[ROW_SX, { gap }, sx]}>{gems}</Box>;
  const groups = Array.from({ length: Math.ceil(gems.length / every) }, (_, group) => gems.slice(group * every, (group + 1) * every));
  return (
    <Box sx={[ROW_SX, GROUPED_ROW_SX, sx]}>
      {groups.map((group, index) => {
        const last = group.length === every ? group[every - 1] : null;
        return (
          <Box key={index} sx={GROUP_SX}>
            {group.map((gem, at) => cloneElement(gem, { place: index * every + at, struck: gem === last }))}
            {last ? <MeasuredDrawing front draw={(w, h) => counterStrike(counter.drawing, w, h, markRole(counter, last.props), last.props.available)} /> : null}
          </Box>
        );
      })}
    </Box>
  );
}

const ROW_SX = { display: 'flex', flexWrap: 'wrap' };
// Groups stand further apart than the marks in them.
const GROUPED_ROW_SX = { gap: 1.25 };
const GROUP_SX = { position: 'relative', display: 'inline-flex', flexWrap: 'nowrap', gap: 0.25 };
// A mark the kit draws, to its counter's box.
const MARK_SX = { position: 'absolute', inset: 0, display: 'block' };

// A training mark (a skill's or a save's proficiency): a gem of the four-sided
// cut, small and still, as it is read and never spent: an empty setting
// untrained, half lit for half proficiency, lit in its tone when proficient
// or expert (TRAINING_TONES), or in the cut's own colour at every level (its
// `tones.training`) where the cut marks an expert itself; or, where the style
// draws it by hand (counterDrawing.js: the war's chalk), that mark, in the
// role its `tones.training` gives it. `training`: 'none', 'half', 'prof' or
// 'exp'.
export function TrainingGem({ training = 'none', size = TRAINING_GEM_SIZE, sx }) {
  const { training: cut } = useGemCuts();
  if (cut.drawing) {
    // Drawn larger than a gem, as chalk is, over the gem's own room: the row
    // it stands in keeps a gem's height.
    const drawn = Math.round(size * trainingScale(cut.drawing));
    return (
      <Box component="span" aria-hidden sx={[trainingGemSx(size), { position: 'relative' }, sx]}>
        <Box component="span" sx={{ position: 'absolute', width: drawn, height: drawn, left: (size - drawn) / 2, top: (size - drawn) / 2 }}>
          <HandDrawnSvg {...trainingMark(cut.drawing, drawn, drawn, cut.roles.training, training)} />
        </Box>
      </Box>
    );
  }
  const shades = shadesOf(cut.tones.training || TRAINING_TONES[training] || TRAINING_TONES.prof);
  return (
    <Box component="svg" viewBox="0 0 100 100" aria-hidden sx={[trainingGemSx(size), sx]}>
      {training === 'prof' || training === 'exp'
        ? <LitGem cut={cut} shades={shades} />
        : <GemSetting cut={cut} shades={shades} />}
      {training === 'half' ? <Box component="g" sx={HALF_LIT_SX}><LitGem cut={cut} shades={shades} /></Box> : null}
      {training === 'exp' && cut.expert ? <GemParts parts={cut.expert} shades={shades} /> : null}
      <GemOutline cut={cut} width={1.6} />
    </Box>
  );
}

export const TRAINING_GEM_SIZE = 14;

// A gem's drawing, for either cut: lit (its parts in their shades over its
// own colour, table, glint and its solid shadow), its empty setting (or what
// the cut leaves of it once spent), its outline. A part is painted in a shade
// of the gem's colour, or in the palette role it names.
function GemParts({ parts, shades }) {
  return parts.map((part) => (
    <path key={`${part.shade}:${part.shape}`} d={part.shape} fill={shades[part.shade] ?? UI_COLORS[part.shade]} {...FACET_LINE} />
  ));
}

function LitGem({ cut, shades }) {
  return (
    <>
      <path d={cut.shadow} transform={cut.shadowShift} fill={UI_COLORS.edge} />
      {cut.table ? null : <path d={cut.outer} fill={shades.base} />}
      <GemParts parts={cut.parts} shades={shades} />
      {cut.table ? <path d={cut.table} fill={shades.table} {...FACET_LINE} /> : null}
      {cut.glint ? (
        <>
          <path d="M34 30 l12 -7 l3 5 l-12 7 z" fill={UI_COLORS.white} />
          <circle cx="62" cy="25" r="3.4" fill={UI_COLORS.white} opacity={0.85} />
        </>
      ) : null}
    </>
  );
}

function GemSetting({ cut, shades }) {
  return (
    <>
      <path d={cut.outer} fill={UI_COLORS.surfaceSunken} />
      {cut.spent
        ? <GemParts parts={cut.spent} shades={shades} />
        : <path d={cut.settingRim} transform={cut.settingRimShift} fill="none" stroke={shades.rim} strokeWidth={1.3} vectorEffect="non-scaling-stroke" />}
    </>
  );
}

function GemOutline({ cut, selected = false, width }) {
  return (
    <path
      d={cut.outer}
      fill="none"
      stroke={selected ? UI_COLORS.accent : UI_COLORS.edge}
      strokeWidth={selected ? width + 0.6 : width}
      strokeLinejoin="round"
      vectorEffect="non-scaling-stroke"
    />
  );
}

// Half proficiency: the gem's left half lit, over its setting.
const HALF_LIT_SX = { clipPath: 'inset(0 50% 0 0)' };

function trainingGemSx(size) {
  return { width: size, height: size, display: 'block', flexShrink: 0, overflow: 'visible' };
}

// 'relit' or 'spent' for the one animation after `available` changes (never
// on the first draw: a sheet opens still), then nothing again.
function useStateChangeMotion(available) {
  const previous = useRef(available);
  const [state, setState] = useState(null);
  useEffect(() => {
    if (previous.current === available) return;
    previous.current = available;
    setState(available ? 'relit' : 'spent');
  }, [available]);
  return { state, done: () => setState(null) };
}

const FACET_LINE = Object.freeze({
  stroke: UI_COLORS.edge, strokeOpacity: 0.55, strokeWidth: 0.9, vectorEffect: 'non-scaling-stroke',
});

function gemBoxSx(px, interactive, selected) {
  return {
    all: 'unset',
    boxSizing: 'border-box',
    position: 'relative',
    flexShrink: 0,
    display: 'inline-grid',
    placeItems: 'center',
    width: px,
    height: px,
    borderRadius: 1,
    cursor: interactive ? 'pointer' : 'default',
    transition: `transform ${motionTime(DURATIONS.fast)} ease`,
    ...(selected ? { transform: motionShift(0, -2) } : null),
    ...(interactive ? {
      ...pressMotionSx({ squash: 0.06, when: ':not(:disabled)' }),
      '&:disabled': { cursor: 'default' },
      ...focusRingSx({ tone: UI_COLORS.accentText }),
    } : null),
    // Where presses are still, the chosen gem's lift is not eased either.
    [PRESS_STILL]: { transition: 'none', '&:hover, &:active': { transform: 'none' } },
    // What moves in it (relit, spent, its sparks) is painted inside it, with
    // room for the sparks: a gem growing and flying sparks with nothing to
    // hold them made the browser lift all that was painted after them (the
    // card below) onto a layer of its own and back, and it shook.
    '@supports (overflow-clip-margin: 1px)': { overflow: 'clip', overflowClipMargin: `${Math.round(px * SPARK_REACH)}px` },
  };
}

// How far past its box a relit gem's sparks fly, as a fraction of its size
// (SPARKS, at most 0.95 from the centre, plus half a spark).
const SPARK_REACH = 0.75;

const svgSx = { width: '100%', height: '100%', display: 'block', overflow: 'visible' };

const MOTION_SX = Object.freeze({
  relit: {
    animation: `gbGemRelit ${motionTime(GEM_MOTION.relit)} cubic-bezier(.2, 1.6, .4, 1)`,
    '@keyframes gbGemRelit': {
      '0%': { transform: 'scale(0.55)' },
      '60%': { transform: 'scale(1.22)' },
      '100%': { transform: 'scale(1)' },
    },
    ...STILL_WHEN_REDUCED,
  },
  spent: {
    animation: `gbGemSpent ${motionTime(GEM_MOTION.spent)} ease-out`,
    '@keyframes gbGemSpent': {
      '0%': { transform: 'scale(1)' },
      '35%': { transform: 'scale(0.82) rotate(-6deg)' },
      '70%': { transform: 'scale(1.04) rotate(3deg)' },
      '100%': { transform: 'scale(1)' },
    },
    ...STILL_WHEN_REDUCED,
  },
});

function sparkSx(px, dx, dy, index) {
  const spark = Math.round(px * 0.45);
  return {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: spark,
    height: spark,
    ml: `${-spark / 2}px`,
    mt: `${-spark / 2}px`,
    pointerEvents: 'none',
    overflow: 'visible',
    '--gem-dx': `${dx * px}px`,
    '--gem-dy': `${dy * px}px`,
    animation: `gbGemSpark ${motionTime(GEM_MOTION.spark)} ease-out ${motionTime(index * GEM_MOTION.sparkStagger)} both`,
    '@keyframes gbGemSpark': {
      '0%': { transform: 'translate(0, 0) scale(0.3)', opacity: 1 },
      '100%': { transform: 'translate(var(--gem-dx), var(--gem-dy)) scale(1)', opacity: 0 },
    },
    ...GONE_WHEN_REDUCED,
  };
}
