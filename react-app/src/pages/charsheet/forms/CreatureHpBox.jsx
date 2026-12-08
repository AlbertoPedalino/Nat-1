import { useState } from 'react';
import { Box } from '@mui/material';
import HpPoolBar from '../../../shared/character/combat/HpPoolBar.jsx';
import { SURFACES } from '../../../shared/ui/surfaces.js';

// The HP of a creature the character brings to the field (a familiar, a
// companion, a steed, an Eldritch Cannon): the readout and the heal/damage
// stepper (HpPoolBar) in a row panel set off from the stat block below it,
// with the step it heals and damages by kept while the panel is open.
// `onDelta(signed)` clamps and saves (creatureHp.js); `children` follow the
// bar (what brings a fallen creature back). `sx` adds to the box.
export default function CreatureHpBox({ current, max, onDelta, plusLabel, minusLabel, stateLabel, sx, children }) {
  const [amount, setAmount] = useState('1');
  return (
    <Box sx={[CREATURE_HP_BOX_SX, sx]}>
      <HpPoolBar
        current={current}
        max={max}
        onDelta={onDelta}
        amount={amount}
        onAmount={setAmount}
        plusLabel={plusLabel}
        minusLabel={minusLabel}
        stateLabel={stateLabel}
      />
      {children}
    </Box>
  );
}

const CREATURE_HP_BOX_SX = {
  ...SURFACES.panel,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'stretch',
  gap: 0.5,
  p: 0.75,
  mb: 0.75,
};
