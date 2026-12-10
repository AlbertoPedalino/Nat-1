import { Box, Typography } from '@mui/material';
import { AlertCircle } from 'lucide-react';
import { UI_COLORS } from '../../../shared/ui/colors.js';
import { statValueSx } from '../../../shared/ui/PanelHeader.jsx';
import { FONT_SIZES, FONT_WEIGHTS, LINE_HEIGHTS } from '../../../shared/ui/fonts.js';
import { ICON_SIZES } from '../../../shared/ui/iconSizes.js';
import { PANEL_TONES } from '../../../shared/ui/entityColors.js';
import ArmorClassShield from '../../../shared/ui/ArmorClassShield.jsx';
import StatTile from './StatTile.jsx';
import BreakdownTip from '../../../shared/ui/BreakdownTip.jsx';

// The Armor Class tile, the shield drawn behind its figure: the character's header uses it, and so
// do creature panels (the Eldritch Cannon), so an AC reads the same everywhere.
// `parts`: what makes the figure (computeBestArmorClass), listed on a click
// on the tile — the armor or formula, the shield, features and items; a tile
// without them is just its figure. `shieldUnproficient` flags an untrained
// Shield (its line in `parts` says it adds nothing). `badgeLabel`, with
// `showBadge`, is a caption under the shield (e.g. an AC formula).
export default function ACDisplay({ value, parts, shieldUnproficient, showBadge, badgeLabel }) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 0.25, minWidth: 0 }}>
      <BreakdownTip title={`Armor Class ${value}`} parts={parts}>
        <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          <StatTile
            tone={shieldUnproficient ? UI_COLORS.penalty : PANEL_TONES.armorClass}
            label="AC"
            clickable={Boolean(parts?.length)}
            value={(
              <ArmorClassShield value={value} unproficient={shieldUnproficient} sx={shieldSx} valueSx={statValueSx}>
                {shieldUnproficient && <AlertCircle size={ICON_SIZES.xs} style={{ position: 'absolute', top: 0, right: -4, color: UI_COLORS.penalty }} />}
              </ArmorClassShield>
            )}
          />
        </Box>
      </BreakdownTip>
      {showBadge && badgeLabel ? (
        <Typography sx={{ fontSize: FONT_SIZES.micro, color: UI_COLORS.secondary, fontWeight: FONT_WEIGHTS.bold, textAlign: 'center', lineHeight: LINE_HEIGHTS.tight, whiteSpace: 'normal', wordBreak: 'break-word' }}>
          {badgeLabel}
        </Typography>
      ) : null}
    </Box>
  );
}

// The shield as large as it was drawn in its old 48 x 52 box, the tile as tall.
const shieldSx = { width: 48, height: 48, my: 0.75 };
