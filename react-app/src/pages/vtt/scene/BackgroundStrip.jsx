import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, ButtonBase, Stack, Typography } from '@mui/material';
import {
  ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ImagePlus, Images, Pencil, Trash2,
} from 'lucide-react';
import { backgroundsMatching, moveBackground } from '../../../shared/vtt/scene/scene.js';
import { useDragReorder } from '../../../shared/ui/drag/useDragReorder.js';
import { DRAG_TRANSFORM, DRAG_TRANSITION } from '../../../shared/ui/drag/dragMotion.js';
import SearchField from '../../../shared/ui/SearchField.jsx';
import { VTT_COLORS, vttAlpha } from '../../../shared/vtt/colors.js';
import { useStoredFlag } from '../../../shared/ui/useStoredFlag.js';
import { FONT_SIZES, LINE_HEIGHTS } from '../../../shared/ui/fonts.js';
import { ONE_LINE_SX, TEXT_STYLES } from '../../../shared/ui/textStyles.js';
import { OPACITY } from '../../../shared/ui/colors.js';
import { SURFACES, tintedSurfaceSx } from '../../../shared/ui/surfaces.js';
import { ICON_SIZES } from '../../../shared/ui/iconSizes.js';
import { CONTROL_HEIGHTS } from '../../../shared/ui/controlHeights.js';
import { DURATIONS, motionTime } from '../../../shared/ui/motion.js';
import { mapIconButtonSx } from '../map/battleMapSurface.js';
import { CARD_PART_RULE_SX, DRAG_SOURCE_SX, focusRingSx } from '../../../shared/ui/interactive.js';
import TipIconButton from '../../../shared/ui/TipIconButton.jsx';
import { centerInScroller } from '../../../shared/ui/scrollReveal.js';
import BusyDie from '../../../shared/ui/BusyDie.jsx';
import BackgroundPicture from './BackgroundPicture.jsx';
import HiddenFileInput from '../../../shared/ui/HiddenFileInput.jsx';
import { inkEdge } from '../../../shared/ui/shadows.js';

// Folded or open is this GM's own preference, kept across scenes and reloads.
const COLLAPSED_KEY = 'gb:vtt:background-strip-collapsed';
const NO_TITLES = Object.freeze({});

// The GM's slider through the scene's backgrounds, along the bottom of the map
// while a background is up. Only the GM ever gets it: players see whichever
// one is picked, never the choice. The GM names them (`titles`, keyed by
// path), finds them by title in the search, and puts them in order by
// dragging a thumbnail (or Alt+arrow on it); the order is the scene's own.
export default function BackgroundStrip({
  backgrounds,
  titles = NO_TITLES,
  selected,
  busy = false,
  onSelect,
  onAdd,
  onRemove,
  onRename,
  onReorder,
}) {
  const fileRef = useRef(null);
  const selectedRef = useRef(null);
  const trackRef = useRef(null);
  // Removing deletes the uploaded file, so it takes a second click on the
  // same thumbnail's bin.
  const [armed, setArmed] = useState(null);
  const [collapsed, setCollapsed] = useStoredFlag(COLLAPSED_KEY);
  // A view of the strip, never saved: folding or reloading shows them all.
  const [query, setQuery] = useState('');
  const toggleCollapsed = () => {
    setArmed(null);
    setCollapsed((current) => !current);
  };

  // The order a drag is making, before it is dropped and written.
  const [dragOrder, setDragOrder] = useState(null);
  const dragOrderRef = useRef(null);
  dragOrderRef.current = dragOrder;
  const searching = Boolean(query.trim());
  const shown = useMemo(
    () => (searching ? backgroundsMatching(backgrounds, titles, query) : dragOrder ?? backgrounds),
    [backgrounds, dragOrder, query, searching, titles],
  );
  // Positions on screen are positions in the list only while nothing is
  // hidden: the order is changed then and never through a search.
  const reorderable = !searching && !busy && backgrounds.length > 1 && Boolean(onReorder);

  const items = useMemo(() => shown.map((path) => ({ id: path })), [shown]);
  const handleDragMove = useCallback((path, to) => {
    setDragOrder((current) => moveBackground(current ?? backgrounds, path, to));
  }, [backgrounds]);
  // The click the drop makes is the drag's (useDragReorder): the thumbnail let
  // go over is not put on show.
  const handleDrop = useCallback(() => {
    const order = dragOrderRef.current;
    setDragOrder(null);
    if (order) onReorder?.(order);
  }, [onReorder]);
  const { draggingId, registerCard, getHandleProps } = useDragReorder({
    items, onReorder: handleDragMove, onDrop: handleDrop, touchHold: true,
  });

  // Alt+arrow on a thumbnail moves it one place, for the keyboard.
  const moveByKey = (event, path) => {
    if (!reorderable || !event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault();
    event.stopPropagation();
    const to = backgrounds.indexOf(path) + (event.key === 'ArrowLeft' ? -1 : 1);
    const next = moveBackground(backgrounds, path, to);
    if (next !== backgrounds) onReorder(next);
  };

  // The arrows go through what the search left, in order.
  const index = shown.indexOf(selected);
  const step = (delta) => {
    if (!shown.length) return;
    // The one on show is not among them: start from the near end.
    if (index < 0) { onSelect(shown[delta > 0 ? 0 : shown.length - 1]); return; }
    if (shown.length < 2) return;
    onSelect(shown[(index + delta + shown.length) % shown.length]);
  };

  // The background on show stays in the middle of the strip, gliding there as
  // the GM steps through them. Only the strip scrolls (centerInScroller), never
  // the map behind it.
  useEffect(() => {
    centerInScroller(trackRef.current, selectedRef.current, { axis: 'x', smooth: true });
  }, [selected]);

  useEffect(() => {
    if (armed && !backgrounds.includes(armed)) setArmed(null);
  }, [armed, backgrounds]);

  const handleKeyDown = (event) => {
    // The search field keeps its arrows for the caret.
    if (event.target.tagName === 'INPUT') return;
    if (event.key === 'ArrowLeft') { event.preventDefault(); step(-1); }
    if (event.key === 'ArrowRight') { event.preventDefault(); step(1); }
  };

  if (collapsed) {
    return (
      <Button
        size="small"
        aria-label="Show the backgrounds"
        startIcon={<Images size={ICON_SIZES.sm} />}
        endIcon={<ChevronUp size={ICON_SIZES.sm} />}
        onClick={toggleCollapsed}
        sx={collapsedSx}
      >
        {backgrounds.length ? `${Math.max(0, backgrounds.indexOf(selected)) + 1} / ${backgrounds.length}` : 'Backgrounds'}
      </Button>
    );
  }

  return (
    <Stack
      spacing={0.5}
      role="group"
      aria-label="Backgrounds"
      onKeyDown={handleKeyDown}
      sx={rootSx}
    >
      {/* The search and the buttons on a line of their own above the
          thumbnails, so neither crowds the pictures. */}
      <Stack direction="row" spacing={0.5} sx={headerSx}>
        {backgrounds.length > 1 ? (
          <SearchField
            density="compact"
            value={query}
            onChange={(next) => { setArmed(null); setQuery(next); }}
            placeholder="Title…"
            ariaLabel="Search backgrounds by title"
            sx={searchSx}
          />
        ) : <Box sx={{ flex: 1 }} />}
        {shown.length > 1 ? (
          <>
            <TipIconButton title="Previous background" size="small" disabled={busy} onClick={() => step(-1)} sx={mapIconButtonSx}>
              <ChevronLeft size={ICON_SIZES.md} />
            </TipIconButton>
            <TipIconButton title="Next background" size="small" disabled={busy} onClick={() => step(1)} sx={mapIconButtonSx}>
              <ChevronRight size={ICON_SIZES.md} />
            </TipIconButton>
          </>
        ) : null}
        <TipIconButton title="Fold the slider" ariaLabel="Hide the backgrounds" size="small" onClick={toggleCollapsed} sx={mapIconButtonSx}>
          <ChevronDown size={ICON_SIZES.md} />
        </TipIconButton>
      </Stack>

      <Stack ref={trackRef} direction="row" spacing={0.75} sx={trackSx}>
        {searching && !shown.length ? (
          <Typography sx={emptySx}>No background has that title.</Typography>
        ) : null}
        {shown.map((path) => {
          const isSelected = path === selected;
          // Numbered by place in the whole list, so a search does not renumber.
          const number = (dragOrder ?? backgrounds).indexOf(path) + 1;
          const title = titles[path] || '';
          const name = title ? `background ${number}, ${title}` : `background ${number}`;
          return (
            <Box
              key={path}
              ref={(element) => {
                registerCard(path, element);
                if (isSelected) selectedRef.current = element;
              }}
              sx={thumbWrapSx(draggingId === path)}
            >
              <ButtonBase
                aria-label={`Show ${name}`}
                aria-pressed={isSelected}
                aria-keyshortcuts={reorderable ? 'Alt+ArrowLeft Alt+ArrowRight' : undefined}
                title={reorderable ? 'Click to show · drag to reorder (hold first on a touch screen)' : undefined}
                disabled={busy}
                onClick={() => {
                  setArmed(null);
                  if (!isSelected) onSelect(path);
                }}
                onKeyDown={(event) => moveByKey(event, path)}
                onContextMenu={(event) => event.preventDefault()}
                {...(reorderable ? getHandleProps(path) : null)}
                sx={thumbSx(isSelected, reorderable)}
              >
                <BackgroundPicture path={path} width={THUMB_W} height={THUMB_H} />
                <Box component="span" sx={captionSx}>
                  <Box component="span" sx={numberSx}>{number}</Box>
                  {title ? <Box component="span" sx={titleSx}>{title}</Box> : null}
                </Box>
              </ButtonBase>
              {onRename ? (
                <TipIconButton
                  size="small"
                  className="bg-action"
                  ariaLabel={`Rename ${name}`}
                  title={title ? 'Rename this background' : 'Give this background a title'}
                  disabled={busy}
                  onClick={() => { setArmed(null); onRename(path); }}
                  sx={renameSx}
                >
                  <Pencil size={ICON_SIZES.xs} />
                </TipIconButton>
              ) : null}
              <TipIconButton
                size="small"
                className="bg-action"
                ariaLabel={armed === path ? `Confirm removing ${name}` : `Remove ${name}`}
                title={armed === path ? 'Click again to delete this background' : 'Remove this background'}
                disabled={busy}
                onClick={() => {
                  if (armed === path) {
                    setArmed(null);
                    onRemove(path);
                  } else {
                    setArmed(path);
                  }
                }}
                sx={removeSx(armed === path)}
              >
                <Trash2 size={ICON_SIZES.xs} />
              </TipIconButton>
            </Box>
          );
        })}

        <ButtonBase
          aria-label="Add a background"
          title="Add a background"
          disabled={busy}
          onClick={() => fileRef.current?.click()}
          sx={addSx}
        >
          {busy ? <BusyDie size={16} /> : <ImagePlus size={ICON_SIZES.lg} />}
        </ButtonBase>
      </Stack>

      <HiddenFileInput inputRef={fileRef} onPick={onAdd} />
    </Stack>
  );
}

const THUMB_W = 92;
const THUMB_H = 52;

const rootSx = {
  ...SURFACES.mapControl,
  p: 0.75,
  borderRadius: 1,
  boxShadow: 6,
  maxWidth: '100%',
  minWidth: 0,
};

const headerSx = {
  alignItems: 'center',
  minWidth: 0,
};

// Ruled off from the header above it.
const trackSx = {
  ...CARD_PART_RULE_SX,
  minWidth: 0,
  overflowX: 'auto',
  overflowY: 'hidden',
  // Room for the selected outline, which a scrolling box would clip.
  p: 0.5,
  scrollbarWidth: 'thin',
};

// The wrapper owns the transform; the drag only feeds its custom properties.
const thumbWrapSx = (dragging) => ({
  position: 'relative',
  flexShrink: 0,
  transform: DRAG_TRANSFORM,
  transition: DRAG_TRANSITION,
  // Lifted over its neighbours while it rides under the pointer.
  zIndex: dragging ? 1 : 'auto',
  // The long press that picks a thumbnail up on a phone is the app's, not the
  // browser's: no text selection, no "save image" callout. The picture takes
  // no touches of its own, so the press lands on the button under it. Set
  // here, before the press: Safari reads the callout rule as the touch starts
  // and never sends the context menu event a script could refuse.
  ...DRAG_SOURCE_SX,
  // The row scrolls sideways, so a sideways swipe is still the row's.
  touchAction: 'pan-x',
  '& img': { pointerEvents: 'none' },
  '&:hover .bg-action, &:focus-within .bg-action': { opacity: dragging ? 0 : 1 },
});

const thumbSx = (selected, reorderable) => ({
  position: 'relative',
  width: THUMB_W,
  height: THUMB_H,
  borderRadius: 1,
  overflow: 'hidden',
  outline: selected ? inkEdge(2, VTT_COLORS.accent) : `1px solid ${vttAlpha(VTT_COLORS.accent, OPACITY.shade)}`,
  outlineOffset: selected ? 1 : 0,
  opacity: selected ? 1 : OPACITY.heavy,
  transition: `opacity ${motionTime(DURATIONS.fast)}`,
  cursor: reorderable ? 'grab' : 'pointer',
  '&:active': reorderable ? { cursor: 'grabbing' } : undefined,
  '&:hover': { opacity: 1 },
  // Brighter than the selected thumb's outline, so focus reads apart from it.
  ...focusRingSx({ tone: VTT_COLORS.accentHighlight }),
});

// The number, then the title cut short to the thumbnail's width.
const captionSx = {
  position: 'absolute',
  left: 4,
  right: 4,
  bottom: 3,
  display: 'flex',
  alignItems: 'center',
  gap: 0.5,
  minWidth: 0,
  pointerEvents: 'none',
};

// What lies over the picture (the number, the title, the corner buttons)
// stands on the same veil of the strip's surface.
const VEIL = vttAlpha(VTT_COLORS.surface, OPACITY.veil);

const captionChipSx = {
  px: 0.5,
  borderRadius: 0.5,
  bgcolor: VEIL,
  fontSize: FONT_SIZES.xs,
  lineHeight: LINE_HEIGHTS.normal,
};

const numberSx = {
  ...TEXT_STYLES.figure,
  ...captionChipSx,
  flexShrink: 0,
  color: VTT_COLORS.accent,
};

const titleSx = {
  ...captionChipSx,
  ...ONE_LINE_SX,
  color: VTT_COLORS.text,
};

// A small button in a corner of the thumbnail, shown on hover or focus (always
// on a touch screen).
const cornerButtonSx = (side) => ({
  ...mapIconButtonSx,
  position: 'absolute',
  top: 2,
  [side]: 2,
  width: 22,
  height: 22,
  opacity: 0,
  bgcolor: VEIL,
  '&:hover': { bgcolor: VTT_COLORS.surface },
  '@media (hover: none)': { opacity: 1 },
});

const renameSx = {
  ...cornerButtonSx('left'),
  color: VTT_COLORS.accent,
};

// Always shown once armed, so the second click lands.
const removeSx = (armed) => ({
  ...cornerButtonSx('right'),
  color: VTT_COLORS.danger,
  ...(armed ? {
    opacity: 1,
    color: VTT_COLORS.text,
    bgcolor: VTT_COLORS.hpCritical,
    '&:hover': { bgcolor: VTT_COLORS.dangerDeep },
  } : null),
});

// The search takes what the buttons leave of the line.
const searchSx = {
  flex: 1,
  minWidth: 0,
};

const emptySx = {
  ...TEXT_STYLES.note,
  alignSelf: 'center',
  px: 1,
  color: VTT_COLORS.textMuted,
  fontSize: FONT_SIZES.sm,
  whiteSpace: 'nowrap',
};

const addSx = {
  flexShrink: 0,
  width: THUMB_H,
  height: THUMB_H,
  borderRadius: 1,
  color: VTT_COLORS.accent,
  border: `1px dashed ${vttAlpha(VTT_COLORS.accent, OPACITY.strong)}`,
  // Washed over the strip's own surface, so the tile stays solid.
  '&:hover': tintedSurfaceSx(VTT_COLORS.accent, { amount: OPACITY.soft, base: VTT_COLORS.surface }),
};

// The folded strip is one of the map's round buttons, with its count.
const collapsedSx = {
  ...mapIconButtonSx,
  height: CONTROL_HEIGHTS.xl,
  px: 1.25,
  fontSize: FONT_SIZES.sm,
};
