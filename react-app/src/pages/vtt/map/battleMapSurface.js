import { VTT_COLORS } from '../../../shared/vtt/colors.js';
import { FONT_SIZES } from '../../../shared/ui/fonts.js';
import { TEXT_STYLES } from '../../../shared/ui/textStyles.js';
import { SURFACES } from '../../../shared/ui/surfaces.js';
import { CONTROL_HEIGHTS } from '../../../shared/ui/controlHeights.js';
import { iconButtonLook } from '../../../shared/ui/pressable.js';
import { UI_COLORS } from '../../../shared/ui/colors.js';

// The battle map's own recipes: what sits on the board itself. A dialog over
// the map is SheetDialog with `surface="map"`, a menu is MapMenu, a floating
// panel MapFloatingPanel; their paper is shared/ui/mapPaper.js.

// The round icon buttons on the map (Rolls, the tools toggle, fullscreen, the
// corner toggles, the folded background strip): one raised control.
// Round, the board's own controls' shape (every other icon button is the
// theme's rounded square): a circle on a square button, a pill on a wider one
// (the dice pill, the folded backgrounds strip) — never an ellipse, so it
// never shrinks in a crowded row either.
export const mapIconButtonSx = {
  ...iconButtonLook(999, { surface: VTT_COLORS.surface, tone: VTT_COLORS.accent, solidHover: true }),
  flexShrink: 0,
};

// A floating panel's width (the scene corner's, the tool rail's): the width
// its rows of fields are laid out for, or what a phone leaves once `reserved`
// pixels beside it are taken (the map's margins, the rail). A fixed width ran
// off a narrow phone, a narrower one cut its rows off.
export const mapPanelWidth = (reserved) => `min(320px, calc(100vw - ${reserved}px))`;

// A panel floating over the board (the scene and hexcrawl corners, the tool
// rail's panel): the map's glass, padded, scrolling inside its own height
// rather than running off the bottom of a fullscreen map. Its caller only
// places and sizes it (mapPanelWidth).
export const mapPanelSx = {
  ...SURFACES.map,
  borderRadius: 1,
  p: 1.25,
  minHeight: 0,
  overflowY: 'auto',
  cursor: 'default',
};

// The title of such a panel and of a map menu ("Scene", "Hexcrawl", "Circle ·
// Fire").
export const mapPanelTitleSx = {
  ...TEXT_STYLES.title,
  fontSize: FONT_SIZES.md,
  color: UI_COLORS.accentPlain,
};

// The small icon buttons in a panel's title row (settings, close): the map's
// round control, a size down.
export const mapPanelButtonSx = {
  ...mapIconButtonSx,
  p: 0.5,
};

// A map panel's remove (a picture, a token's image): the panel button in the
// map's danger red.
export const mapDangerButtonSx = {
  ...mapPanelButtonSx,
  color: VTT_COLORS.danger,
};

// The compact text field of the map's menus.
export const battleMapCompactFieldSx = {
  '& .MuiInputBase-root': { height: CONTROL_HEIGHTS.xl, fontSize: FONT_SIZES.md },
  '& .MuiInputLabel-root': { fontSize: FONT_SIZES.sm },
  '& .MuiInputLabel-shrink': { transform: 'translate(14px, -7px) scale(0.75)' },
};
