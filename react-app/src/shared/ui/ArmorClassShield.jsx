import { Box, Typography } from '@mui/material';
import { GAME_ICONS } from './gameIcons.js';
import { UI_COLORS } from './colors.js';
import { LINE_HEIGHTS } from './fonts.js';
import { inkOutlineFilter } from './shadows.js';
import { asArray } from '../lists.js';

// The Armor Class: its figure on the inked shield. The sheet's AC tile
// (ACDisplay) and a character's piece in a fight (TokenSprite) wear the same
// one, so an AC reads the same everywhere. An untrained Shield turns it to the
// penalty colour.
//
// The box is square because the shield icon is: in a box of another shape the
// icon sits off the centre the figure is placed on. Callers give the box its
// size and place (`sx`) and the figure its type (`valueSx`); `children` go on
// top (the sheet's untrained-Shield mark).
export default function ArmorClassShield({ value, unproficient = false, sx, valueSx, children, ...rest }) {
  return (
    <Box sx={[boxSx, ...asArray(sx)]} {...rest}>
      <GAME_ICONS.armorClass aria-hidden style={shieldStyle(unproficient)} />
      <Typography component="span" sx={[figureSx, ...asArray(valueSx)]}>{value}</Typography>
      {children}
    </Box>
  );
}

function shieldStyle(unproficient) {
  return {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    color: unproficient ? UI_COLORS.dangerSurface : UI_COLORS.surfaceRaised,
    filter: inkOutlineFilter(UI_COLORS.edge, unproficient ? UI_COLORS.penalty : UI_COLORS.edge),
  };
}

const boxSx = {
  position: 'relative',
  aspectRatio: '1',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  boxSizing: 'border-box',
};

const figureSx = {
  position: 'relative',
  lineHeight: LINE_HEIGHTS.none,
  fontVariantNumeric: 'tabular-nums',
  // The shield narrows to its point: the figure sits up in its broad top.
  transform: 'translateY(-8%)',
};
