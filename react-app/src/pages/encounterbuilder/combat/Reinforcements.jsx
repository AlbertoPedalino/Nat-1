import { useState } from 'react';
import { Box, Stack, Typography } from '@mui/material';
import { Plus, Search } from 'lucide-react';
import { encounterPanel } from '../state/EncounterBuilderContext.jsx';
import MonsterBrowser from '../../../shared/bestiary/MonsterBrowser.jsx';
import { FONT_WEIGHTS } from '../../../shared/ui/fonts.js';
import { ICON_SIZES } from '../../../shared/ui/iconSizes.js';
import Panel from '../../../shared/ui/Panel.jsx';
import { panelBodySx } from '../../../shared/ui/PanelHeader.jsx';
import DisclosureButton from '../../../shared/ui/DisclosureButton.jsx';
import CollapsibleBody from '../../../shared/ui/CollapsibleBody.jsx';

// Adding to a fight under way: a creature from the bestiary or one typed in by
// hand, both from the same browser as the Monsters panel (MonsterBrowser). A
// panel like the round's above it, folded away until it is wanted so the
// roster stays in view.

export default encounterPanel({ state: ['quickFilters'], context: ['dispatch', 'monsterDb'] }, ReinforcementsView);

function ReinforcementsView({ state, dispatch, monsterDb }) {
  const [open, setOpen] = useState(false);

  return (
    <Panel
      icon={Plus}
      title="Reinforcements"
      action={<DisclosureButton open={open} onToggle={() => setOpen((prev) => !prev)} label="Add combatants" />}
      bodySx={collapsedBodySx}
    >
      <CollapsibleBody open={open}>
        <Box sx={panelBodySx}>
          <Stack spacing={1.25}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <Search size={ICON_SIZES.md} />
              <Typography sx={{ fontWeight: FONT_WEIGHTS.bold }}>Search global database</Typography>
            </Stack>
            <MonsterBrowser
              monsterDb={monsterDb}
              filters={state.quickFilters}
              onFilterChange={(key, value) => dispatch({ type: 'setQuickFilter', key, value })}
              onSelect={(monster) => dispatch({ type: 'selectStatblock', payload: { monster } })}
              onPick={(monster) => dispatch({ type: 'addMonsterCombatant', monster })}
              pickLabel="Add to combat"
              listSx={{ maxHeight: 280 }}
            />
          </Stack>
        </Box>
      </CollapsibleBody>
    </Panel>
  );
}

// The body pads itself inside the fold, so a closed panel is only its bar.
const collapsedBodySx = { p: 0 };
