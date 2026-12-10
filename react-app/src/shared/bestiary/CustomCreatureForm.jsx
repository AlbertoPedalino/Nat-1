import { useMemo, useState } from 'react';
import { Box, Stack, TextField, Typography } from '@mui/material';
import { Plus } from 'lucide-react';
import { customCreature } from './customCreature.js';
import MonsterToken from './MonsterToken.jsx';
import ColorField from '../ui/ColorField.jsx';
import CombatStatFields from '../encounter/CombatStatFields.jsx';
import { PIECE_LABEL_MAX } from '../vtt/scene/scene.js';
import { colorForName } from '../ui/swatches.js';
import DisclosureButton from '../ui/DisclosureButton.jsx';
import CollapsibleBody from '../ui/CollapsibleBody.jsx';
import AddButton from '../ui/AddButton.jsx';
import { FONT_WEIGHTS } from '../ui/fonts.js';
import { ICON_SIZES } from '../ui/iconSizes.js';
import { DRAG_SOURCE_SX } from '../ui/interactive.js';

const BLANK = { name: '', hpMax: 10, ac: 10, initMod: 0, color: null };

// A creature typed in by hand, offered wherever creatures are picked
// (MonsterBrowser): a name, its hit points, AC and initiative modifier, and
// the colour of its token — no art, as a piece made with the token composer.
// What it hands `onPick` is a customCreature, which goes where a bestiary
// creature goes. The fields stay as they were after a pick, as the list's rows
// do: adding three of the same is three presses. `onPointerDragStart`: the
// token preview can be dragged like a row of the list.
export default function CustomCreatureForm({ onPick, onPointerDragStart, pickLabel = 'Add' }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(BLANK);
  const creature = useMemo(() => customCreature(draft), [draft]);
  const color = creature?.custom.color || draft.color || colorForName(draft.name);
  const patch = (change) => setDraft((current) => ({ ...current, ...change }));

  return (
    <Stack spacing={1}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Plus size={ICON_SIZES.md} />
        <Typography sx={{ fontWeight: FONT_WEIGHTS.bold, flex: 1 }}>Custom creature</Typography>
        <DisclosureButton open={open} onToggle={() => setOpen((current) => !current)} label="Type in a creature" />
      </Stack>
      <CollapsibleBody open={open}>
        <Stack spacing={1.25} sx={{ pt: 0.5 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Box
              onPointerDown={creature && onPointerDragStart ? (event) => onPointerDragStart(event, creature) : undefined}
              sx={creature && onPointerDragStart ? DRAG_SOURCE_SX : null}
            >
              <MonsterToken monster={creature || customCreature({ name: '?', color })} size={40} />
            </Box>
            <TextField
              size="small"
              label="Name"
              value={draft.name}
              slotProps={{ htmlInput: { maxLength: PIECE_LABEL_MAX } }}
              onChange={(event) => patch({ name: event.target.value })}
              sx={{ flex: 1 }}
            />
            <ColorField
              value={color}
              onChange={(next) => patch({ color: next })}
              label="Token color"
              tone="app"
            />
          </Stack>
          <Stack direction="row" spacing={1}>
            <CombatStatFields value={draft} onChange={patch} />
          </Stack>
          <AddButton main size="medium" disabled={!creature} onClick={() => creature && onPick(creature)}>
            {pickLabel}
          </AddButton>
        </Stack>
      </CollapsibleBody>
    </Stack>
  );
}
