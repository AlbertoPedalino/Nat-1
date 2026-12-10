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
import { BARE_BUTTON_SX, focusRingSx } from '../../../shared/ui/interactive.js';
import TipIconButton from '../../../shared/ui/TipIconButton.jsx';
import { mapIconButtonSx } from '../map/battleMapSurface.js';
import { GAME_ICONS } from '../../../shared/ui/gameIcons.js';
import { centerInScroller } from '../../../shared/ui/scrollReveal.js';
import BusyDie from '../../../shared/ui/BusyDie.jsx';
import { tokenInitials } from '../../../shared/ui/textCase.js';
import { pieceFace } from '../../../shared/vtt/tokens/pieceFace.js';
import { useArtworkRetry } from '../tokens/useArtworkRetry.js';

// The turn order over the battle map. What it lists is decided by the caller:
// the pieces the viewer can see (players, projector) or the whole shown fight
// (the GM). Only the GM gets the controls — next/previous turn and the choice
// of which fight the scene shows. `onEntryClick(entry)` makes the entries
// buttons; `onEntryContextMenu(entry, { x, y })` answers a right click, like
// the piece's own menu; `onEntryPointerDown(entry, event)` lets an entry marked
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

  if (!entries.length) return null;

  return (
    <Box data-viewport-control sx={stripRootSx}>
      <Stack direction="row" spacing={0.5} sx={[{ alignItems: 'center' }, stripSx]}>
        {controls ? (
          <TipIconButton title="Previous turn" size="small" disabled={busy} onClick={() => onStep?.(-1)} sx={turnArrowSx}>
            <ChevronLeft size={ICON_SIZES.md} />
          </TipIconButton>
        ) : null}
        {round ? <Typography sx={roundSx}>Round {round}</Typography> : null}
        <Box component="ol" ref={listRef} aria-label="Initiative order" sx={listSx}>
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
                onClick={onEntryClick ? () => onEntryClick(entry) : undefined}
                onContextMenu={onEntryContextMenu
                  ? (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    onEntryContextMenu(entry, { x: event.clientX, y: event.clientY });
                  }
                  : undefined}
                onPointerDown={onEntryPointerDown && entry.placeable
                  ? (event) => onEntryPointerDown(entry, event)
                  : undefined}
                sx={[entryBodySx, onEntryClick && entryButtonSx, entry.placeable && onEntryPointerDown && placeableSx]}
              >
              <EntryAvatar entry={entry} />
              <Typography component="span" sx={[nameSx, !entry.active && compactNameSx]}>{entry.name}</Typography>
              {controls && entry.hiddenFromPlayers ? (
                <Box component="span" aria-label="Hidden from players" sx={hiddenBadgeSx}><EyeOff size={ICON_SIZES.xxs} /></Box>
              ) : null}
              </Box>
            </Box>
          ))}
        </Box>
        {controls ? (
          <>
            <TipIconButton title="Next turn" size="small" disabled={busy} onClick={() => onStep?.(1)} sx={turnArrowSx}>
              {busy ? <BusyDie size={14} /> : <ChevronRight size={ICON_SIZES.md} />}
            </TipIconButton>
            <TipIconButton title="Which fight this scene shows" size="small" ariaLabel="Choose the fight shown" onClick={(event) => setMenuAnchor(event.currentTarget)} sx={turnArrowSx}>
              <GAME_ICONS.encounter size={ICON_SIZES.sm} />
            </TipIconButton>
          </>
        ) : null}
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
      {selectedKey ? (
        <MenuItem onClick={() => { onClose(); onChoose?.(null); }}>
          <ListItemText primary="Hide initiative" />
        </MenuItem>
      ) : null}
    </MapMenu>
  );
}

// A turn's face: the face of its piece (pieceFace) — the one on the board, or
// the one it will be once placed — at the strip's size. Art that will not load
// hands it back to its colour, as on the board.
function EntryAvatar({ entry }) {
  const { showArtwork, markArtworkFailed } = useArtworkRetry(entry.imageUrl);
  const { ClassIcon } = pieceFace(entry, { artwork: showArtwork });
  return (
    <Box
      aria-hidden
      sx={[
        avatarSx,
        { bgcolor: showArtwork ? 'transparent' : (entry.color || 'secondary.main') },
        !entry.onBoard && offBoardAvatarSx,
      ]}
    >
      {showArtwork ? (
        <Box component="img" src={entry.imageUrl} alt="" onError={markArtworkFailed} sx={avatarImageSx} />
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
};

// Its own line box, centred on the faces beside it: a serif's default line
// height left the words riding above the middle of the strip.
const roundSx = {
  flexShrink: 0,
  alignSelf: 'center',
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

const listSx = {
  display: 'flex',
  gap: 0.5,
  m: 0,
  p: 0,
  listStyle: 'none',
  minWidth: 0,
  overflowX: 'auto',
  scrollbarWidth: 'none',
  '&::-webkit-scrollbar': { display: 'none' },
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

const avatarImageSx = {
  width: '100%',
  height: '100%',
  objectFit: 'cover',
};

const nameSx = {
  ...ONE_LINE_SX,
  minWidth: 0,
  fontSize: FONT_SIZES.md,
  lineHeight: LINE_HEIGHTS.tight,
};

// On a phone only the one acting keeps a name; the rest are faces.
const compactNameSx = {
  display: { xs: 'none', sm: 'block' },
};

const hiddenBadgeSx = {
  display: 'inline-flex',
  color: 'gmboard.vtt.accent',
  flexShrink: 0,
};

// The strip's turn arrows.
const turnArrowSx = {
  ...mapIconButtonSx,
  flexShrink: 0,
};
