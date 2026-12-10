import { Button, Divider, Stack } from '@mui/material';
import { useAsk } from '../../../shared/ui/AskProvider.jsx';
import { ICON_SIZES } from '../../../shared/ui/iconSizes.js';
import { GAME_ICONS } from '../../../shared/ui/gameIcons.js';
import ClearButton from '../../../shared/ui/ClearButton.jsx';

// The end of a generator's panel (Dungeon, Quest): a rule, then Generate and
// Clear. Clear asks first (`clearMessage`) and is off while there is nothing
// to clear.
export default function GenerateActions({
  canGenerate, onGenerate, hasResult, clearMessage, onClear,
}) {
  const { askConfirm } = useAsk();
  const clear = async () => {
    if (await askConfirm({ title: clearMessage, confirmLabel: 'Clear', danger: true })) onClear();
  };
  return (
    <>
      <Divider />
      <Stack direction="row" spacing={1}>
        <Button variant="contained" startIcon={<GAME_ICONS.roll size={ICON_SIZES.sm} />} disabled={!canGenerate} onClick={onGenerate}>
          Generate
        </Button>
        <ClearButton disabled={!hasResult} onClick={clear} />
      </Stack>
    </>
  );
}
