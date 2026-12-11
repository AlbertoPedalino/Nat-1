import { useEffect, useRef, useState } from 'react';
import { Box, Button, ListItemText, MenuItem, Stack, Typography } from '@mui/material';
import { Check, ChevronLeft, ChevronRight, EyeOff } from 'lucide-react';
import { VTT_COLORS, vttAlpha } from '../../../shared/vtt/colors.js';
import { SURFACES, tintedSurfaceSx } from '../../../shared/ui/surfaces.js';
import { FONT_SIZES, FONT_WEIGHTS, LINE_HEIGHTS } from '../../../shared/ui/fonts.js';
import { ICON_STRIP } from '../map/MapCornerPopout.jsx';
import MapMenu from '../map/MapMenu.jsx';
import { UI_SHADOWS, INK_EDGE } from '../../../shared/ui/shadows.js';
import { TEXT_STYLES, ONE_LINE_SX } from '../../../shared/ui/textStyles.js';
import { OPACITY } from '../../../shared/ui/colors.js';
import { ICON_SIZES } from '../../../shared/ui/iconSizes.js';
import { CONTROL_HEIGHTS } from '../../../shared/ui/controlHeights.js';
import { DURATIONS, motionTime } from '../../../shared/ui/motion.js';
import { BARE_BUTTON_SX, CARD_PART_RULE_SX, focusRingSx } from '../../../shared/ui/interactive.js';
import TipIconButton from '../../../shared/ui/TipIconButton.jsx';
import { CloseButton } from '../../../shared/ui/CornerCloseButton.jsx';
import { mapIconButtonSx } from '../map/battleMapSurface.js';
import { GAME_ICONS } from '../../../shared/ui/gameIcons.js';
import { centerInScroller } from '../../../shared/ui/scrollReveal.js';
import { useLongPress } from '../../../shared/ui/useLongPress.js';
import { SIDEWAYS_SCROLLER_SX, useMouseDragScroll } from '../../../shared/ui/sidewaysScroller.js';
import BusyDie from '../../../shared/ui/BusyDie.jsx';
import { tokenInitials } from '../../../shared/ui/textCase.js';
import { pieceFace } from '../../../shared/vtt/tokens/pieceFace.js';
import { useArtworkRetry } from '../tokens/useArtworkRetry.js';

// The turn order over the battle map. What it lists is decided by the caller:
// the pieces the viewer can see (players, projector) or the whole shown fight
// (the GM). Only the GM gets the controls — next/previous turn and the choice
// of which fight the scene shows. `onEntryClick(entry)` makes the entries
// buttons; `onEntryContextMenu(entry, { x, y })` answers a right click or a
// finger's long press, like the piece's own menu; `onEntryPointerDown(entry, event)` lets an entry marked
// `placeable` be dragged onto the board.
export default function InitiativeStrip({
  entries = [],
  round = null,
  controls = false,
  busy = false,
  choices = [],
  selectedKey = null,
  onStep,
  onChoose,
  onEntryClick = null,
  onEntryContextMenu = null,
  onEntryPointerDown = null,
}) {
  const [menuAnchor, setMenuAnchor] = useState(null);
  const listRef = useRef(null);
  const activeRef = useRef(null);
  const activeKey = entries.find((entry) => entry.active)?.key || null;

  // The one acting stays in view on a long order, gliding there as the turn
  // passes. Only the strip scrolls (centerInScroller): the map around it stays.
  useEffect(() => {
    centerInScroller(listRef.current, activeRef.current, { axis: 'x', smooth: true });
  }, [activeKey]);
  // A mouse drags a long order along, as a finger swipes it; a piece still to
  // be placed is dragged onto the map instead.
  const dragScroll = useMouseDragScroll(listRef, { skip: '[data-board-drag]' });
  // A finger has no right button: held on a turn, it opens the turn's menu,
  // as a right click does (the app's long press). A turn still to be placed is
  // held to drag it onto the map instead, so it is never armed here.
  const {
    armLongPress, cancelLongPressIfMoved, endLongPress, claimLongPress, swallowLongPressAftermath,
  } = useLongPress();
  const armEntryMenu = (entry, event) => armLongPress(event, onEntryContextMenu
    ? (at) => onEntryContextMenu(entry, at)
    : null);

  if (!entries.length) return null;

  return (
    <Box data-viewport-control sx={stripRootSx}>
      <Stack sx={stripSx}>
        {controls || round ? (
          <Box sx={headerSx}>
            <Stack direction="row" spacing={0.25} sx={headerMiddleSx}>
              {controls ? (
                <TipIconButton title="Previous turn" size="small" disabled={busy} onClick={() => onStep?.(-1)} sx={mapIconButtonSx}>
                  <ChevronLeft size={ICON_SIZES.md} />
                </TipIconButton>
              ) : null}
              {round ? <Typography sx={roundSx}>Round {round}</Typography> : null}
              {controls ? (
                <TipIconButton title="Next turn" size="small" disabled={busy} onClick={() => onStep?.(1)} sx={mapIconButtonSx}>
                  {busy ? <BusyDie size={14} /> : <ChevronRight size={ICON_SIZES.md} />}
                </TipIconButton>
              ) : null}
            </Stack>
            {controls ? (
              <Stack direction="row" spacing={0.25} sx={headerEndSx}>
                <TipIconButton title="Which fight this scene shows" size="small" ariaLabel="Choose the fight shown" onClick={(event) => setMenuAnchor(event.currentTarget)} sx={mapIconButtonSx}>
                  <GAME_ICONS.encounter size={ICON_SIZES.sm} />
                </TipIconButton>
                <CloseButton label="Hide initiative" iconSize={ICON_SIZES.sm} onClose={() => onChoose?.(null)} sx={mapIconButtonSx} />
              </Stack>
            ) : null}
          </Box>
        ) : null}
        <Box
          component="ol"
          ref={listRef}
          aria-label="Initiative order"
          onPointerDown={dragScroll.onPointerDown}
          sx={[listSx, (controls || round) && underHeaderSx, dragScroll.dragging && draggingListSx]}
        >
          {entries.map((entry) => (
            <Box
              component="li"
              key={entry.key}
              ref={entry.active ? activeRef : null}
              aria-current={entry.active ? 'step' : undefined}
              title={entryTitle(entry, controls)}
              sx={[entrySx, entry.active && activeEntrySx, entry.dead && deadEntrySx]}
            >
              <Box
                component={onEntryClick ? 'button' : 'span'}
                type={onEntryClick ? 'button' : undefined}
                aria-label={onEntryClick ? entry.name : undefined}
                onClick={onEntryClick
                  ? (event) => { if (!swallowLongPressAftermath(event)) onEntryClick(entry); }
                  : undefined}
                onContextMenu={onEntryContextMenu
                  ? (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    // The phone's own menu as a long press ends: the hold
                    // has already opened ours (or, first, opens it instead).
                    if (swallowLongPressAftermath(event)) return;
                    claimLongPress();
                    onEntryContextMenu(entry, { x: event.clientX, y: event.clientY });
                  }
                  : undefined}
                onPointerDown={onEntryPointerDown && entry.placeable
                  ? (event) => onEntryPointerDown(entry, event)
                  : (event) => armEntryMenu(entry, event)}
                onPointerMove={cancelLongPressIfMoved}
                onPointerUp={endLongPress}
                onPointerCancel={endLongPress}
                data-board-drag={onEntryPointerDown && entry.placeable ? '' : undefined}
                sx={[entryBodySx, onEntryClick && entryButtonSx, entry.placeable && onEntryPointerDown && placeableSx]}
              >
              <EntryAvatar entry={entry} />
              <Typography component="span" sx={[nameSx, entry.active ? fullNameSx : compactNameSx]}>{entry.name}</Typography>
              {controls && entry.hiddenFromPlayers ? (
                <Box component="span" aria-label="Hidden from players" sx={hiddenBadgeSx}><EyeOff size={ICON_SIZES.xxs} /></Box>
              ) : null}
              </Box>
            </Box>
          ))}
        </Box>
      </Stack>
      {controls ? (
        <FightMenu
          anchor={menuAnchor}
          choices={choices}
          selectedKey={selectedKey}
          onChoose={onChoose}
          onClose={() => setMenuAnchor(null)}
        />
      ) : null}
    </Box>
  );
}

// Off the map: with pieces from a fight on the board and none shown, the GM
// starts the initiative from the scene's own actions.
export function InitiativeButton({ choices = [], onChoose }) {
  const [anchor, setAnchor] = useState(null);
  if (!choices.length) return null;
  return (
    <>
      <Button
        size="small"
        variant="outlined"
        startIcon={<GAME_ICONS.encounter size={ICON_SIZES.sm} />}
        onClick={(event) => setAnchor(event.currentTarget)}
      >
        Initiative
      </Button>
      <FightMenu anchor={anchor} choices={choices} onChoose={onChoose} onClose={() => setAnchor(null)} />
    </>
  );
}

function FightMenu({ anchor, choices, selectedKey = null, onChoose, onClose }) {
  return (
    <MapMenu anchorEl={anchor} onClose={onClose}>
      {choices.map((choice) => (
        <MenuItem
          key={choice.key}
          selected={choice.key === selectedKey}
          onClick={() => { onClose(); onChoose?.(choice); }}
        >
          <ListItemText primary={choice.name} />
          {choice.key === selectedKey ? <Check size={ICON_SIZES.sm} /> : null}
        </MenuItem>
      ))}
    </MapMenu>
  );
}

// A turn's face: the face of its piece (pieceFace) — the one on the board, or
// the one it will be once placed — at the strip's size. Art that will not load
// hands it back to its colour, as on the board.
function EntryAvatar({ entry }) {
  const { showArtwork, markArtworkFailed } = useArtworkRetry(entry.imageUrl);
  const { ClassIcon, fill } = pieceFace(entry, { artwork: showArtwork });
  return (
    <Box
      aria-hidden
      sx={[
        avatarSx,
        { bgcolor: fill },
        !entry.onBoard && offBoardAvatarSx,
      ]}
    >
      {showArtwork ? (
        <Box component="img" src={entry.imageUrl} alt="" draggable={false} onError={markArtworkFailed} sx={avatarImageSx} />
      ) : ClassIcon ? (
        <ClassIcon size="50%" />
      ) : tokenInitials(entry.name, 1)}
    </Box>
  );
}

function entryTitle(entry, gmView) {
  const notes = [];
  if (entry.dead) notes.push('dead');
  if (gmView && !entry.onBoard) notes.push(entry.placeable ? 'not on the board: drag it onto the map' : 'not on the board');
  else if (gmView && entry.hiddenFromPlayers) notes.push('hidden from players');
  return notes.length ? `${entry.name} (${notes.join(', ')})` : entry.name;
}

// Centred on a row of its own under the corner buttons (the picture switch top
// left, the dice, tools and sheet top right), on every screen: sharing their
// row it ran into them on a phone. The sides stay clear for the tool rail.
const stripRootSx = {
  position: 'absolute',
  top: 8 + ICON_STRIP,
  left: '50%',
  transform: 'translateX(-50%)',
  zIndex: 6,
  maxWidth: { xs: 'calc(100% - 104px)', md: 'min(760px, calc(100% - 104px))' },
  display: 'flex',
  justifyContent: 'center',
  cursor: 'default',
};

const stripSx = {
  ...SURFACES.map,
  borderRadius: 1,
  px: 0.5,
  py: 0.5,
  minWidth: 0,
  maxWidth: '100%',
  boxShadow: UI_SHADOWS.float,
  gap: 0.5,
};

// The round and the GM's buttons on a line of their own above the faces, so
// neither crowds the order: the turn arrows flank the round in the middle,
// the fight picker and the hide button keep to the right. Three columns keep
// the middle centred over the faces whether or not they are there.
const headerSx = {
  display: 'grid',
  gridTemplateColumns: '1fr auto 1fr',
  alignItems: 'center',
};

const headerMiddleSx = {
  gridColumn: 2,
  alignItems: 'center',
  justifyContent: 'center',
};

// The fight picker and the button that takes the initiative off the map.
const headerEndSx = {
  gridColumn: 3,
  justifySelf: 'end',
  alignItems: 'center',
};

// Its own line box, centred on the arrows beside it: a serif's default line
// height left the words riding above their middle.
const roundSx = {
  flexShrink: 0,
  display: 'flex',
  alignItems: 'center',
  height: CONTROL_HEIGHTS.md,
  lineHeight: LINE_HEIGHTS.none,
  px: 0.75,
  color: 'gmboard.vtt.accent',
  ...TEXT_STYLES.title,
  fontSize: FONT_SIZES.xs,
  whiteSpace: 'nowrap',
};

// While a mouse drags the order along: the hand closes, and no face lights up
// under it as it passes.
const draggingListSx = {
  cursor: 'grabbing',
  '& *': { cursor: 'grabbing', pointerEvents: 'none' },
};

// The faces under the header, ruled off from it.
const underHeaderSx = { ...CARD_PART_RULE_SX, pt: 0.5 };

const listSx = {
  display: 'flex',
  gap: 0.5,
  m: 0,
  p: 0,
  listStyle: 'none',
  ...SIDEWAYS_SCROLLER_SX,
  // Centred under a wider header, yet a long order still scrolls from its
  // first face (justify-content: center would cut the start off).
  '& > li:first-of-type': { ml: 'auto' },
  '& > li:last-of-type': { mr: 'auto' },
};

const entrySx = {
  position: 'relative',
  flexShrink: 0,
  display: 'flex',
  alignItems: 'center',
  gap: 0.5,
  maxWidth: 132,
  py: 0.25,
  pl: 0.25,
  pr: 0.75,
  borderRadius: 999,
  border: '1px solid transparent',
  color: VTT_COLORS.text,
  transition: `background-color ${motionTime(DURATIONS.normal)} ease, border-color ${motionTime(DURATIONS.normal)} ease`,
};

const entryBodySx = {
  display: 'flex',
  alignItems: 'center',
  gap: 0.5,
  minWidth: 0,
};

const entryButtonSx = {
  ...BARE_BUTTON_SX,
  bgcolor: 'transparent',
  borderRadius: 999,
  ...focusRingSx({ tone: VTT_COLORS.accent }),
};

// Dragged onto the board like a piece from the Pieces panel; on touch, after
// a short hold, so the strip still scrolls under a finger.
const placeableSx = {
  cursor: 'grab',
  touchAction: 'pan-x',
};

// The same colour as the halo on the acting piece, so the two read as one:
// washed over the strip's own surface, so the entry stays solid.
const activeEntrySx = {
  // The one acting is named in full; the others are cut to fit.
  maxWidth: 'none',
  ...tintedSurfaceSx(VTT_COLORS.turnActive, { amount: OPACITY.fill, base: VTT_COLORS.surface }),
  borderColor: VTT_COLORS.turnActive,
  color: VTT_COLORS.text,
  boxShadow: `0 0 10px ${vttAlpha(VTT_COLORS.turnActive, OPACITY.strong)}`,
};

const deadEntrySx = {
  opacity: OPACITY.edge,
  filter: 'grayscale(0.8)',
};

const avatarSx = {
  width: 24,
  height: 24,
  flexShrink: 0,
  borderRadius: '50%',
  overflow: 'hidden',
  display: 'grid',
  placeItems: 'center',
  border: INK_EDGE,
  color: VTT_COLORS.text,
  fontSize: FONT_SIZES.md,
  fontWeight: FONT_WEIGHTS.bold,
};

const offBoardAvatarSx = {
  border: `1px dashed ${vttAlpha(VTT_COLORS.accent, OPACITY.veil)}`,
};

// The picture takes no touches: a long press lands on the turn, never on an
// image the phone would offer to save.
const avatarImageSx = {
  width: '100%',
  height: '100%',
  objectFit: 'cover',
  pointerEvents: 'none',
};

const nameSx = {
  ...ONE_LINE_SX,
  minWidth: 0,
  fontSize: FONT_SIZES.md,
  lineHeight: LINE_HEIGHTS.tight,
};

// On a phone only the one acting keeps a name; the rest are faces.
// The one acting: the whole name, never cut short (PIECE_LABEL_MAX keeps it
// sane); the order scrolls if it is wider than the strip.
const fullNameSx = {
  overflow: 'visible',
  textOverflow: 'clip',
};

const compactNameSx = {
  display: { xs: 'none', sm: 'block' },
};

const hiddenBadgeSx = {
  display: 'inline-flex',
  color: 'gmboard.vtt.accent',
  flexShrink: 0,
};
