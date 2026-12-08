import { createElement } from 'react';
import { createTheme } from '@mui/material';
import { FONT_FITS, UI_FONTS, FONT_SIZES, FONT_WEIGHTS, LINE_HEIGHTS, CONTROL_FONT_SIZES } from '../shared/ui/fonts.js';
import { activePortalContainer } from '../shared/ui/portalContainer.js';

import { chipTintStyle } from '../shared/ui/entityColors.js';
import { VTT_COLORS, vttAlpha } from '../shared/vtt/colors.js';
import {
  BASE_PALETTE_ID, UI_COLORS, OPACITY, paletteOf, uiAlpha, uiLighten,
} from '../shared/ui/colors.js';
import { TEXT_STYLES } from '../shared/ui/textStyles.js';
import { CONTROL_HEIGHTS } from '../shared/ui/controlHeights.js';
import { KEY_BAR_SX, PRESSABLE_EDGE_SX, iconButtonLook, pressableSx } from '../shared/ui/pressable.js';
import { FIXED_PAGE_LAYER, SURFACES, pageLightSx, surfaceFinish, washImage } from '../shared/ui/surfaces.js';
import { LINE_SHARE, PAGE_SCENE_KINDS, VEIL, pageScene, sceneSvg } from '../shared/ui/pageScenes.js';
import { dataPicture } from '../shared/ui/svgPicture.js';
import { focusRingSx } from '../shared/ui/interactive.js';
import { INK_EDGE, inkShadow, INK_WIDTH, wellShadow } from '../shared/ui/shadows.js';
import { DIALOG_MOTION, DURATIONS, STILL_WHEN_REDUCED, motionTime } from '../shared/ui/motion.js';
import { BASE_STYLE_ID, SEAL_RADIUS, styleShapes } from '../shared/ui/shapes.js';
import { CheckMark, SealMark } from '../shared/ui/ChoiceMarks.jsx';
import { RARITY_COLORS } from '../shared/character/inventory/itemRarity.js';

// A chosen row, on `base`: the surface it lies on (the paper of a list, the
// raised surface of a menu). The accent is a wash over that base, not in
// place of it (surfaces.js tintedSurfaceSx), and under the cursor the same
// wash a step stronger; on its left edge the gold bookmark (`bookmark`, the
// style's bookmarkMark)
// that marks the open tab and the menu item under the pointer, one sign for
// "this one". `markOnHover` shows the bookmark under the pointer too (a
// menu's items). CSS names: the theme's overrides do not read `bgcolor`.
function selectedRowSx(base, bookmark, { markOnHover = false } = {}) {
  const mark = { width: bookmark.width };
  return {
    position: 'relative',
    '&::before': {
      content: '""',
      position: 'absolute',
      left: 0,
      top: bookmark.inset,
      bottom: bookmark.inset,
      width: 0,
      borderRadius: bookmark.radius,
      backgroundColor: UI_COLORS.accent,
      transition: `width ${motionTime(DURATIONS.fast)} ease`,
    },
    ...(markOnHover ? { '&:hover::before, &.Mui-focusVisible::before': mark } : null),
    '&.Mui-selected': {
      color: UI_COLORS.textPrimary,
      backgroundColor: base,
      backgroundImage: washImage(UI_COLORS.accent, OPACITY.shade),
    },
    '&.Mui-selected::before': mark,
    '&.Mui-selected:hover': {
      backgroundColor: base,
      backgroundImage: washImage(UI_COLORS.accent, OPACITY.line),
    },
  };
}

// The app's one theme, built for the viewer's choice (ThemeChoiceProvider):
// `paletteId` one of PALETTES (colors.js), `styleId` one of the looks'
// styles (shapes.js). MUI works its own shades out of its palette (hover
// tones, contrast text), so its palette gets the chosen palette's hexes;
// everything the app writes itself reads the palette's roles (UI_COLORS, CSS
// variables), which the provider fills.
export function buildTheme({ paletteId = BASE_PALETTE_ID, styleId = BASE_STYLE_ID } = {}) {
  const chosen = paletteOf(paletteId);
  return createTheme(themeOptions(chosen, styleId));
}

// The theme for a palette and a style, built once and kept: the page's, and
// every part drawn in another style (StyleScope: a roll bubble on the map in
// its roller's style, a style's sample), which would otherwise build a whole
// MUI theme each time one appears.
const THEMES = new Map();
export function themeFor(paletteId = BASE_PALETTE_ID, styleId = BASE_STYLE_ID) {
  const key = `${paletteId}|${styleId}`;
  if (!THEMES.has(key)) THEMES.set(key, buildTheme({ paletteId, styleId }));
  return THEMES.get(key);
}

// A style's scene laid behind the whole app: fixed to the window, under
// every page (which lets it through, SURFACES.page). An inked scene in the
// palette's own colours: its lines towards the lettering's colour on a dark
// palette, towards the ink on a light one (pageScenes.js LINE_SHARE); a
// painted one under a veil of the page's colour (VEIL). Nothing for a style
// without one.
function sceneLayerSx(chosen, paper) {
  if (!PAGE_SCENE_KINDS.includes(paper)) return null;
  const { colors, mode } = chosen;
  const scene = pageScene(paper, mode);
  const inked = (options) => dataPicture(sceneSvg(paper, colors.page, mode === 'dark' ? colors.textPrimary : colors.edge, LINE_SHARE[mode], options));
  return {
    '&::before': {
      ...FIXED_PAGE_LAYER,
      backgroundImage: scene.inked ? inked() : `${washImage(colors.page, OPACITY[VEIL])}, url("${scene.picture}")`,
      backgroundSize: 'cover',
      backgroundPosition: 'center bottom',
      backgroundRepeat: 'no-repeat',
      imageRendering: scene.pixelated ? 'pixelated' : 'auto',
      // A screen taller than wide (a phone) shows only the scene's middle: an
      // inked scene framed for it.
      ...(scene.inked ? { '@media (max-aspect-ratio: 1/1)': { backgroundImage: inked({ tall: true }) } } : null),
    },
  };
}

function themeOptions(chosen, styleId) {
  const hex = chosen.colors;
  const pageLight = pageLightSx(styleShapes(styleId).light.page);
  // MUI writes a coloured outlined or text button's label in its palette's
  // main: on a dark palette the role's own colour reads as lettering, on a
  // light one its readable tone (`<role>Text`) is given instead, so a Rest key
  // or a Delete reads on the paper. Fills of these colours are the app's own.
  const tone = (role) => (chosen.mode === 'light' ? hex[`${role}Text`] : hex[role]);
  const shapes = styleShapes(styleId);
  const { bookmarkTab, switch: toggle, sliderThumb } = shapes;
  return {
    // The viewer's choice, for what resolves the palette itself (usePaletteId).
    gmboard: { paletteId: chosen.id, styleId },
    palette: {
      mode: chosen.mode,
      background: {
        default: hex.page,
        paper: hex.surface,
      },
      primary: {
        main: hex.accent,
        contrastText: hex.onAccent,
      },
      secondary: {
        main: tone('secondary'),
      },
      error: {
        main: tone('danger'),
      },
      warning: {
        main: tone('warning'),
      },
      success: {
        main: tone('success'),
      },
      info: {
        main: tone('info'),
      },
      text: {
        primary: hex.textPrimary,
        secondary: hex.textSecondary,
      },
      divider: uiAlpha(hex.textSecondary, OPACITY.shade),
      // Default token color for player-character combatants without a custom color.
      pcToken: hex.pcToken,
      // GM Board semantic tokens, read in sx as 'gmboard.<group>.<key>'. Status
      // groups (difficulty, results, weather, badges, overlays) are interface
      // roles from UI_COLORS; treasure tiers and item rarity keep their own
      // conventional colours, which are game data rather than interface
      // style: colours of meaning (colors.js MEANING_COLORS).
      gmboard: {
        tier: Object.fromEntries([1, 2, 3, 4].map((tier) => [tier, {
          border: UI_COLORS[`tier${tier}Edge`], color: UI_COLORS[`tier${tier}`], dim: UI_COLORS[`tier${tier}Dim`],
        }])),
        difficulty: {
          High: UI_COLORS.danger,
          Moderate: UI_COLORS.warning,
          Low: UI_COLORS.success,
        },
        // Item rarity's tiers (shared/character/inventory/itemRarity.js).
        rarity: RARITY_COLORS,
        // Origin badges in the instance picker (cloud vs local-only sheets).
        badge: {
          cloud: UI_COLORS.infoText,
        },
        panelOverlay: uiAlpha(UI_COLORS.black, OPACITY.shade),
        headerOverlay: uiAlpha(UI_COLORS.black, OPACITY.line),
        rowDivider: uiAlpha(UI_COLORS.accentMuted, OPACITY.tint),
        weather: {
          Clear: UI_COLORS.accent,
          Rain: UI_COLORS.info,
          Snow: UI_COLORS.secondaryText,
        },
        result: {
          encounter: UI_COLORS.danger,
          loot: UI_COLORS.accent,
          camp: UI_COLORS.success,
          environment: UI_COLORS.warning,
          trap: UI_COLORS.dangerDeep,
          none: UI_COLORS.textFaint,
          trigger: UI_COLORS.accent,
          safe: UI_COLORS.success,
        },
        // Battle-map chrome. Canvas drawing colours stay next to the rendering
        // code because they are pixels, while reusable surfaces and status
        // colours belong here so every VTT control changes as one theme.
        vtt: {
          accent: VTT_COLORS.accent,
          accentHighlight: VTT_COLORS.accentHighlight,
          accentBorder: vttAlpha(VTT_COLORS.accent, OPACITY.shade),
          accentBorderStrong: vttAlpha(VTT_COLORS.accent, OPACITY.edge),
          accentTint: vttAlpha(VTT_COLORS.accent, OPACITY.fill),
          accentWash: vttAlpha(VTT_COLORS.accent, OPACITY.soft),
          surface: VTT_COLORS.surface,
          surfaceSolid: VTT_COLORS.surface,
          backdrop: vttAlpha(VTT_COLORS.black, OPACITY.strong),
          inset: vttAlpha(VTT_COLORS.black, OPACITY.line),
          success: VTT_COLORS.success,
          danger: VTT_COLORS.danger,
        },
      },
    },
    // The style's corner radius (shapes.js): every sx `borderRadius: n` is n times it.
    shape: {
      borderRadius: shapes.radius,
    },
    typography: {
      fontFamily: UI_FONTS.body,
      // Headings are lettered like a panel's title: TEXT_STYLES.heading.
      h1: {
        ...TEXT_STYLES.heading,
        fontSize: FONT_SIZES.hero,
      },
      h2: {
        ...TEXT_STYLES.heading,
        fontSize: FONT_SIZES.title,
      },
      // Everything clicked (buttons, toggle keys, tabs, clickable chips) is
      // lettered one way: the display face's spaced capitals (TEXT_STYLES.label).
      // A line of description inside a button takes BUTTON_DESCRIPTION_SX
      // (shared/ui/actionButton.js); its name stays in these capitals.
      button: {
        ...TEXT_STYLES.label,
      },
    },
    components: {
      // The page's halftone behind every route (SURFACES.page).
      MuiCssBaseline: {
        styleOverrides: {
          body: {
            // The rulebook face's figures stand on the line (it draws old-style
            // ones by default), and line up in columns.
            fontVariantNumeric: 'lining-nums tabular-nums',
            // Alegreya, the face of the interface's text, draws its lower case
            // short (x-height 0.46 of the size): everything inherits it raised
            // to 0.52, a little larger than the sans it replaced. The roles in
            // other faces set their own (TEXT_STYLES), so only Alegreya grows.
            fontSizeAdjust: FONT_FITS.body,
            // No grey flash where a phone is tapped (inherited: a tile, a row,
            // a gem too, not only the buttons, which turn it off themselves).
            // Laid over what is tapped and faded out on a layer of its own,
            // it had the browser lift what was painted around it onto layers
            // and back, a fraction of a pixel off: banners and figures shook.
            WebkitTapHighlightColor: 'transparent',
            backgroundColor: UI_COLORS.page,
            // As the root (html, below): a gripping drawing cut at the side.
            overflowX: 'var(--gb-page-overflow-x)',
            backgroundImage: SURFACES.page.backgroundImage,
            backgroundSize: SURFACES.page.backgroundSize,
            // The style's scene (pageScenes.js), still behind every screen,
            // and over it the light it throws on its page (surfaces.js
            // PAGE_LIGHTS), where it has either.
            ...sceneLayerSx(chosen, shapes.surface.paper),
            ...(pageLight ? { '&::after': pageLight } : null),
          },
          // Every scrollbar of the app drawn in its own ink: a gold thumb edged
          // in ink on a sunken track, not the system's grey. The colours are
          // inherited from the root (the standard properties, Chrome and
          // Firefox); the thin width is set on every scroller; WebKit (Safari)
          // takes its own pseudo-elements.
          // Selected text in gold with the ink on it, and the caret of every
          // field in gold, instead of the system's blue.
          // A drawing gripping a panel (surfaces.js) may reach past the
          // window's side on a phone: cut there, never a sideways scroll.
          html: { scrollbarColor: `${UI_COLORS.accent} ${UI_COLORS.surfaceSunken}`, caretColor: UI_COLORS.accent, overflowX: 'var(--gb-page-overflow-x)' },
          '::selection': { backgroundColor: UI_COLORS.accent, color: UI_COLORS.onFill },
          '*': { scrollbarWidth: 'thin' },
          '*::-webkit-scrollbar': { width: 12, height: 12 },
          '*::-webkit-scrollbar-track, *::-webkit-scrollbar-corner': { backgroundColor: UI_COLORS.surfaceSunken },
          '*::-webkit-scrollbar-thumb': { backgroundColor: UI_COLORS.accent, border: INK_EDGE, borderRadius: 8 },
        },
      },
      MuiModal: {
        defaultProps: { container: activePortalContainer },
      },
      // Everything that floats for a moment — a menu (the roll-with menu of a
      // held roller among them), a select's list, a popover, an autocomplete
      // list, a tooltip — is the one floating surface (SURFACES.floating).
      MuiPopover: {
        defaultProps: { container: activePortalContainer },
        styleOverrides: { paper: SURFACES.floating },
      },
      MuiAutocomplete: {
        styleOverrides: { paper: SURFACES.floating },
      },
      MuiPopper: {
        defaultProps: { container: activePortalContainer },
      },
      // Controls. Their look is set here, once: a page's sx only places and
      // sizes them. `size="small"` is the dense default of the sheet and tools.
      MuiButton: {
        defaultProps: {
          disableElevation: true,
        },
        styleOverrides: {
          // A control's label has two sizes: CONTROL_FONT_SIZES.normal on every
          // button, tab and key, .small on a row of filters or tags.
          sizeSmall: { fontSize: CONTROL_FONT_SIZES.normal },
          sizeMedium: { fontSize: CONTROL_FONT_SIZES.normal },
          sizeLarge: { fontSize: FONT_SIZES.body },
          // An outlined button is the raised button too, on the raised surface:
          // the ink edge and the press, its text in its colour.
          outlined: {
            ...PRESSABLE_EDGE_SX,
            backgroundColor: UI_COLORS.surfaceRaised,
            '&:hover': { ...PRESSABLE_EDGE_SX['&:hover'], borderColor: UI_COLORS.edge, backgroundColor: uiLighten(UI_COLORS.surfaceRaised, 0.06) },
          },
          // A filled button is drawn and raised (shared/ui/pressable.js).
          contained: PRESSABLE_EDGE_SX,
        },
        // A gold button that is not filled writes its label as lettering on the
        // surface: in the accent's ink (MUI would write it in the accent
        // itself, unreadable on a light palette).
        variants: [
          { props: { variant: 'outlined', color: 'primary' }, style: { color: UI_COLORS.accentPlain } },
          { props: { variant: 'text', color: 'primary' }, style: { color: UI_COLORS.accentPlain } },
        ],
      },
      // A group of buttons is one raised button: the group carries the shadow
      // and the press, its halves stay flat inside it. The app's own bars of
      // keys (the rests, the dice) are KeyBar (shared/ui/KeyBar.jsx), built on
      // the same KEY_BAR_SX.
      MuiButtonGroup: {
        styleOverrides: {
          root: ({ ownerState }) => (ownerState.variant === 'text' ? {} : KEY_BAR_SX),
          grouped: {
            boxShadow: 'none',
            '&:hover': { boxShadow: 'none', transform: 'none' },
            '&:active': { transform: 'none', boxShadow: 'none' },
          },
        },
      },
      // A chosen option (toggle buttons, segmented choices): an accent wash
      // with accent text and edge.
      // A group of toggle buttons is one raised bar of keys (as the Rest
      // group): the bar casts the solid shadow, each key is on the raised
      // surface, the chosen one filled in its colour (as toggleSx).
      MuiToggleButtonGroup: {
        styleOverrides: {
          root: KEY_BAR_SX,
        },
      },
      MuiToggleButton: {
        styleOverrides: {
          root: {
            color: UI_COLORS.textSecondary,
            border: INK_EDGE,
            backgroundColor: UI_COLORS.surfaceRaised,
            '&:hover': { backgroundColor: uiLighten(UI_COLORS.surfaceRaised, 0.08) },
            '&.Mui-selected': { backgroundColor: UI_COLORS.accent, color: UI_COLORS.onAccent },
            '&.Mui-selected:hover': { backgroundColor: uiLighten(UI_COLORS.accent, 0.12) },
          },
        },
        variants: [
          { props: { color: 'error' }, style: { '&.Mui-selected, &.Mui-selected:hover': { backgroundColor: UI_COLORS.danger, color: UI_COLORS.onFill } } },
          { props: { color: 'success' }, style: { '&.Mui-selected, &.Mui-selected:hover': { backgroundColor: UI_COLORS.success, color: UI_COLORS.onFill } } },
          { props: { color: 'warning' }, style: { '&.Mui-selected, &.Mui-selected:hover': { backgroundColor: UI_COLORS.warning, color: UI_COLORS.onFill } } },
        ],
      },
      // Every button, link and control MUI draws takes the app's keyboard focus
      // (focusRingSx: the gold ring).
      MuiButtonBase: {
        styleOverrides: { root: focusRingSx() },
      },
      // Every icon button stands raised (iconButtonLook): pressed, like every
      // button. A remove keeps its red, a primary one its accent; one that is
      // part of something else lies flat by its own sx (pressable.js).
      MuiIconButton: {
        styleOverrides: {
          root: ({ theme }) => ({ ...iconButtonLook(theme.shape.borderRadius), padding: theme.spacing(0.5) }),
        },
        variants: [
          { props: { color: 'error' }, style: { color: UI_COLORS.danger, '&:hover': { color: UI_COLORS.danger } } },
          { props: { color: 'primary' }, style: { color: UI_COLORS.accentText, '&:hover': { color: UI_COLORS.accentPlain } } },
        ],
      },
      // A chosen row (lists, menus): an accent wash with a bar on its left edge.
      MuiListItemButton: {
        styleOverrides: {
          root: selectedRowSx(UI_COLORS.surface, shapes.bookmarkMark),
        },
      },
      // A menu item lies on the floating surface of its menu (SURFACES.floating);
      // the one under the pointer shows the bookmark too.
      MuiMenuItem: {
        styleOverrides: {
          root: selectedRowSx(UI_COLORS.surfaceRaised, shapes.bookmarkMark, { markOnHover: true }),
        },
      },
      // Every checkbox and radio drawn in ink (ChoiceMarks): a box, or a seal,
      // gold once chosen.
      MuiCheckbox: {
        defaultProps: {
          icon: createElement(CheckMark),
          checkedIcon: createElement(CheckMark, { checked: true }),
          disableRipple: true,
        },
      },
      MuiRadio: {
        defaultProps: {
          icon: createElement(SealMark),
          checkedIcon: createElement(SealMark, { checked: true }),
          disableRipple: true,
        },
      },
      // A link in the text: an underline drawn in gold, thick and set off from
      // the letters, thicker under the pointer.
      MuiLink: {
        styleOverrides: {
          root: {
            color: UI_COLORS.accentText,
            textDecorationColor: UI_COLORS.accent,
            textDecorationThickness: 2,
            textUnderlineOffset: 3,
            '&:hover': { color: UI_COLORS.accentPlain, textDecorationThickness: 3 },
          },
        },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          notchedOutline: { borderColor: UI_COLORS.edge, borderWidth: INK_WIDTH },
          root: {
            backgroundColor: UI_COLORS.surfaceHeader,
            // A field is sunken: shaded inside as the style sinks its wells.
            boxShadow: wellShadow(),
            transition: `box-shadow ${motionTime(DURATIONS.fast)} ease`,
            '&:hover:not(.Mui-focused):not(.Mui-disabled):not(.Mui-error) .MuiOutlinedInput-notchedOutline': {
              borderColor: UI_COLORS.textSecondary,
            },
            // The field being written in: edged in gold with its solid shadow,
            // so where the caret is reads at a glance.
            '&.Mui-focused:not(.Mui-error)': { boxShadow: inkShadow(UI_COLORS.edge, 3) },
            '&.Mui-focused:not(.Mui-error) .MuiOutlinedInput-notchedOutline': { borderColor: UI_COLORS.accent, borderWidth: INK_WIDTH },
            // An example of what to write is quieter than what is written.
            '& input::placeholder, & textarea::placeholder': { fontStyle: TEXT_STYLES.note.fontStyle },
          },
        },
      },
      MuiTooltip: {
        styleOverrides: {
          tooltip: {
            ...SURFACES.floating,
            color: UI_COLORS.textPrimary,
            fontSize: FONT_SIZES.sm,
          },
          arrow: { color: UI_COLORS.surfaceRaised },
        },
      },
      // Every tab bar is a notebook's bookmarks (the style's bookmarkTab): each
      // tab a raised tab edged in ink, standing on the bar's ruled line; the
      // open one taller, in gold, instead of an underline.
      MuiTabs: {
        styleOverrides: {
          root: {
            minHeight: 0,
            borderBottom: INK_EDGE,
          },
          flexContainer: {
            gap: bookmarkTab.gap,
            alignItems: 'flex-end',
            paddingLeft: 4,
            paddingRight: 4,
          },
          indicator: { display: 'none' },
          scrollButtons: {
            width: 28,
            minHeight: 0,
          },
        },
      },
      MuiTab: {
        styleOverrides: {
          root: {
            minHeight: 0,
            minWidth: 0,
            padding: '6px 12px 7px',
            marginTop: bookmarkTab.rise,
            ...TEXT_STYLES.label,
            fontSize: CONTROL_FONT_SIZES.normal,
            lineHeight: LINE_HEIGHTS.tight,
            color: UI_COLORS.textSecondary,
            backgroundColor: UI_COLORS.surfaceRaised,
            border: INK_EDGE,
            borderBottom: 0,
            borderRadius: bookmarkTab.radius,
            transition: ['color', 'background-color', 'padding', 'margin'].map((name) => `${name} ${motionTime(DURATIONS.fast)} ease`).join(', '),
            '&:hover': { color: UI_COLORS.textPrimary },
            '&.Mui-selected': {
              color: UI_COLORS.onAccent,
              backgroundColor: UI_COLORS.accent,
              marginTop: 0,
              paddingTop: 6 + bookmarkTab.rise,
            },
          },
        },
      },
      // Every on/off switch (ToggleRow) drawn in ink (the style's switch): a
      // sunken track that turns gold when on, a thumb edged in ink with its
      // solid shadow, sliding over with a little spring. Both sizes alike.
      MuiSwitch: {
        styleOverrides: {
          root: {
            width: toggle.width,
            height: toggle.height,
            padding: 0,
            overflow: 'visible',
            '&.MuiSwitch-sizeSmall': { width: toggle.width, height: toggle.height, padding: 0 },
          },
          switchBase: {
            padding: toggle.inset,
            color: UI_COLORS.textSecondary,
            transition: `transform ${motionTime(DURATIONS.slow)} cubic-bezier(.3, 1.6, .5, 1)`,
            '.MuiSwitch-sizeSmall &': { padding: toggle.inset },
            '&.Mui-checked': {
              transform: `translateX(${toggle.width - toggle.thumb - toggle.inset * 2}px)`,
              color: UI_COLORS.accentHighlight,
              '& + .MuiSwitch-track': { backgroundColor: UI_COLORS.accent, opacity: 1 },
            },
            '&.Mui-disabled + .MuiSwitch-track': { opacity: OPACITY.edge },
          },
          thumb: {
            width: toggle.thumb,
            height: toggle.thumb,
            boxSizing: 'border-box',
            border: INK_EDGE,
            boxShadow: inkShadow(UI_COLORS.edge, 2),
            '.MuiSwitch-sizeSmall &': { width: toggle.thumb, height: toggle.thumb },
          },
          track: {
            boxSizing: 'border-box',
            borderRadius: toggle.height / 2,
            border: INK_EDGE,
            backgroundColor: UI_COLORS.surfaceSunken,
            opacity: 1,
          },
        },
      },
      // Every slider (LabeledSlider): an ink track filled in gold, its thumb a
      // wax seal (the style's sliderThumb, SEAL_RADIUS) with its solid shadow.
      MuiSlider: {
        styleOverrides: {
          root: { color: UI_COLORS.accent },
          rail: { backgroundColor: UI_COLORS.surfaceSunken, opacity: 1, border: INK_EDGE, boxSizing: 'content-box' },
          track: { border: INK_EDGE, boxSizing: 'content-box' },
          thumb: {
            width: sliderThumb.size,
            height: sliderThumb.size,
            borderRadius: SEAL_RADIUS,
            backgroundColor: UI_COLORS.accent,
            border: INK_EDGE,
            boxShadow: inkShadow(UI_COLORS.edge, 2),
            '&:hover, &.Mui-focusVisible, &.Mui-active': {
              boxShadow: `${inkShadow(UI_COLORS.edge, 2)}, 0 0 0 6px ${uiAlpha(UI_COLORS.accent, OPACITY.fill)}`,
            },
            '&::before': { boxShadow: 'none' },
          },
        },
      },
      // A dialog pops open, a little past its size and back, as a toast lands.
      MuiDialog: {
        styleOverrides: {
          paper: {
            animation: `gbDialogPop ${motionTime(DIALOG_MOTION.pop)} cubic-bezier(.3, 1.6, .5, 1)`,
            '@keyframes gbDialogPop': {
              '0%': { transform: 'scale(0.86)' },
              '100%': { transform: 'scale(1)' },
            },
            ...STILL_WHEN_REDUCED,
          },
        },
      },
      MuiCard: {
        styleOverrides: {
          root: {
            backgroundImage: surfaceFinish('box', 'none'),
            border: INK_EDGE,
          },
        },
      },
      MuiChip: {
        // A chip that can be clicked (a level, a filter, a toggle) is the
        // raised, drawn button: at rest on the raised surface, picked filled in
        // its colour (shared/ui/pressable.js). A chip that is only a tag stays
        // the flat tint below. As variants these weigh what the chip's base
        // style does, so a chip's own sx (a toggled condition's colour) wins.
        variants: [
          { props: ({ ownerState }) => ownerState.clickable, style: { ...pressableSx(UI_COLORS.surfaceRaised), ...TEXT_STYLES.label } },
          { props: ({ ownerState }) => ownerState.clickable && ownerState.color === 'primary', style: pressableSx(UI_COLORS.accent) },
          { props: ({ ownerState }) => ownerState.clickable && ownerState.color === 'secondary', style: pressableSx(UI_COLORS.secondary) },
        ],
        styleOverrides: {
          sizeSmall: { height: CONTROL_HEIGHTS.sm },
          root: {
            maxWidth: '100%',
            minWidth: 0,
            flexShrink: 1,
            fontWeight: FONT_WEIGHTS.bold,
            border: '1px solid transparent',
          },
          label: {
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            minWidth: 0,
          },
          colorDefault: chipTintStyle(UI_COLORS.textPrimary, { bgAlpha: OPACITY.soft, borderAlpha: OPACITY.line }),
          colorPrimary: chipTintStyle(UI_COLORS.accent, { text: UI_COLORS.accentText }),
          colorSecondary: chipTintStyle(UI_COLORS.secondary, { text: UI_COLORS.secondaryText }),
          colorError: chipTintStyle(UI_COLORS.danger, { text: UI_COLORS.dangerText }),
          colorWarning: chipTintStyle(UI_COLORS.warning, { text: UI_COLORS.warningText }),
          colorSuccess: chipTintStyle(UI_COLORS.success, { text: UI_COLORS.successText }),
        },
      },
      MuiStack: {
        styleOverrides: {
          root: {
            minWidth: 0,
          },
        },
      },
      MuiPaper: {
        styleOverrides: {
          root: {
            minWidth: 0,
          },
          // An outlined surface is drawn with the ink edge, as SURFACES.panel.
          outlined: {
            border: INK_EDGE,
          },
        },
      },
      MuiCardContent: {
        styleOverrides: {
          root: {
            minWidth: 0,
          },
        },
      },
    },
  };
}

// The theme in the base palette and style: what a test renders with.
export const theme = buildTheme();
