import { Box, Tooltip, Typography } from '@mui/material';
import { AlertCircle } from 'lucide-react';
import { UI_COLORS } from '../../../shared/ui/colors.js';
import { statValueSx } from '../../../shared/ui/PanelHeader.jsx';
import { FONT_SIZES, FONT_WEIGHTS, LINE_HEIGHTS } from '../../../shared/ui/fonts.js';
import { ICON_SIZES } from '../../../shared/ui/iconSizes.js';
import { PANEL_TONES } from '../../../shared/ui/entityColors.js';
import ArmorClassShield from '../../../shared/ui/ArmorClassShield.jsx';
import StatTile from './StatTile.jsx';

// The Armor Class tile, the shield drawn behind its figure: the character's header uses it, and so
// do creature panels (the Eldritch Cannon), so an AC reads the same everywhere.
// `shieldUnproficient` flags an untrained Shield; `source` fills the tooltip and,
// with `showBadge`, a caption under the shield (e.g. an AC formula).
export default function ACDisplay({ value, shieldUnproficient, source, showBadge, badgeLabel }) {
  const tooltipText = shieldUnproficient
    ? "Shield not proficient - no AC bonus"
    : source
      ? `AC ${value} — ${source}`
      : '';
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 0.25, minWidth: 0 }}>
      <Tooltip title={tooltipText}>
        <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          <StatTile
            tone={shieldUnproficient ? UI_COLORS.penalty : PANEL_TONES.armorClass}
            label="AC"
            value={(
              <ArmorClassShield value={value} unproficient={shieldUnproficient} sx={shieldSx} valueSx={statValueSx}>
                {shieldUnproficient && <AlertCircle size={ICON_SIZES.xs} style={{ position: 'absolute', top: 0, right: -4, color: UI_COLORS.penalty }} />}
              </ArmorClassShield>
            )}
          />
        </Box>
      </Tooltip>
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
