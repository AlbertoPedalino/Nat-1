import { useState } from 'react';
import { Avatar } from '@mui/material';
import { monsterTokenUrl } from './monsterUtils.js';
import { isCustomCreature } from './customCreature.js';
import { tokenInitials } from '../ui/textCase.js';
import { UI_COLORS, uiAlpha, OPACITY } from '../ui/colors.js';
import { SURFACES, tintedSurfaceSx } from '../ui/surfaces.js';
import { FONT_SIZES } from '../ui/fonts.js';
import { TEXT_STYLES } from '../ui/textStyles.js';

// A creature's token: its bestiary art (monsterTokenUrl). Without art — none,
// it fails to load, or a creature typed in by hand — its initials, as its piece
// on the battle map: on its own colour when it has one, else on a sheet of
// paper (SURFACES.paper) as every missing picture of the app.
export default function MonsterToken({ monster, size = 32 }) {
  const url = monsterTokenUrl(monster);
  const [failedUrl, setFailedUrl] = useState(null);
  const color = isCustomCreature(monster) ? monster.custom.color : null;
  const showArt = Boolean(url) && failedUrl !== url;
  return (
    <Avatar
      data-piece-preview
      src={showArt ? url : undefined}
      slotProps={{ img: { onError: () => setFailedUrl(url) } }}
      sx={[sizeSx(size), showArt ? ART_SX : color ? { ...CUSTOM_SX, bgcolor: color } : MISSING_SX]}
    >
      {tokenInitials(monster?.name)}
    </Avatar>
  );
}

const sizeSx = (size) => ({
  width: size,
  height: size,
  fontSize: size > 40 ? FONT_SIZES.body : FONT_SIZES.lg,
});

// Lettered as a piece's initials on the battle map.
const CUSTOM_SX = {
  ...TEXT_STYLES.figure,
  color: UI_COLORS.accentHighlight,
  border: `1px solid ${uiAlpha(UI_COLORS.black, OPACITY.line)}`,
};

// Behind the art: the accent wash, as the art loads.
const ART_SX = {
  ...tintedSurfaceSx(UI_COLORS.accent),
  border: `1px solid ${uiAlpha(UI_COLORS.accent, OPACITY.line)}`,
  color: UI_COLORS.accentPlain,
};

const MISSING_SX = {
  ...SURFACES.paper,
  ...TEXT_STYLES.title,
  borderRadius: '50%',
  boxShadow: 'none',
};
