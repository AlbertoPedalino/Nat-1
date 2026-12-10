import { useState } from 'react';
import { Box, ClickAwayListener, Tooltip, Typography } from '@mui/material';
import { TEXT_STYLES } from './textStyles.js';
import { FONT_SIZES } from './fonts.js';
import { UI_COLORS } from './colors.js';
import { INK_EDGE } from './shadows.js';
import { signed } from './numberFormat.js';
import { breakdownTotal } from '../numbers.js';

// What makes a figure, opened by a click (or a tap, or Enter) on the figure
// itself and closed by another or by a click elsewhere: one line per source
// ({ source, amount }, as breakdownTotal reads them) and their total. The
// first line is the figure's base (an armor's 16) and stands unsigned; every
// other line is what it adds (+2). Without lines the figure is shown as it is.
export default function BreakdownTip({ title, parts, children }) {
  const [open, setOpen] = useState(false);
  if (!parts?.length) return children;
  const toggle = () => setOpen((current) => !current);
  return (
    <ClickAwayListener onClickAway={() => setOpen(false)}>
      <Box sx={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <Tooltip
          open={open}
          onClose={() => setOpen(false)}
          disableHoverListener
          disableFocusListener
          disableTouchListener
          title={<BreakdownLines title={title} parts={parts} />}
        >
          <Box
            role="button"
            tabIndex={0}
            aria-expanded={open}
            aria-label={title}
            onClick={toggle}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                toggle();
              } else if (event.key === 'Escape') setOpen(false);
            }}
            sx={triggerSx}
          >
            {children}
          </Box>
        </Tooltip>
      </Box>
    </ClickAwayListener>
  );
}

function BreakdownLines({ title, parts }) {
  return (
    <Box sx={{ minWidth: 160 }}>
      {title ? <Typography sx={titleSx}>{title}</Typography> : null}
      <Box sx={linesSx}>
        {parts.map((part, index) => (
          <Box key={`${part.source}-${index}`} sx={{ display: 'contents' }}>
            <Typography sx={sourceSx}>{part.source}</Typography>
            <Typography sx={amountSx}>{index ? signed(part.amount) : part.amount}</Typography>
          </Box>
        ))}
        <Typography sx={{ ...sourceSx, ...totalSx }}>Total</Typography>
        <Typography sx={{ ...amountSx, ...totalSx }}>{breakdownTotal(parts)}</Typography>
      </Box>
    </Box>
  );
}

const triggerSx = { flex: 1, display: 'flex', flexDirection: 'column', cursor: 'pointer', borderRadius: 1 };
const titleSx = { ...TEXT_STYLES.label, fontSize: FONT_SIZES.xs, color: UI_COLORS.accentPlain, mb: 0.5 };
const linesSx = { display: 'grid', gridTemplateColumns: '1fr auto', columnGap: 1.5, rowGap: 0.25 };
const sourceSx = { fontSize: FONT_SIZES.sm };
const amountSx = { ...TEXT_STYLES.figure, fontSize: FONT_SIZES.sm, textAlign: 'right' };
const totalSx = { borderTop: INK_EDGE, pt: 0.25, mt: 0.25 };
