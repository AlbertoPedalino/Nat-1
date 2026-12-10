import { useState } from 'react';
import { Button, DialogContentText, Stack, TextField } from '@mui/material';
import SheetDialog, { CancelButton } from '../../../shared/ui/SheetDialog.jsx';
import QuestField from '../../../shared/encounter/QuestField.jsx';
import { normalizeEncounterQuest } from '../../encounterbuilder/state/storage.js';

// A creature placed on a map with no fight starts one (useSceneEncounter):
// asked here, once, for the encounter it starts — its name in the Encounter
// Builder's library (the map's, unless the GM gives another) and the quest it
// is filed under. Cancelling places nothing. Mounted only while asking, so
// every new encounter starts from the map's name again.
export default function NewEncounterDialog({ defaultName, questOptions, onCancel, onConfirm }) {
  const [name, setName] = useState(defaultName || '');
  const [quest, setQuest] = useState('');
  const confirm = () => onConfirm({ name: name.trim() || defaultName, quest: normalizeEncounterQuest(quest) });
  return (
    <SheetDialog
      surface="map"
      open
      onClose={onCancel}
      maxWidth="xs"
      title="New encounter"
      aria-describedby="new-encounter-description"
      actions={(
        <>
          <CancelButton onClick={onCancel} />
          <Button variant="contained" onClick={confirm}>Create</Button>
        </>
      )}
    >
      <Stack spacing={2} sx={{ pt: 0.5 }}>
        <DialogContentText id="new-encounter-description">
          This map has no encounter yet: the creatures placed now start one in the Encounter Builder.
        </DialogContentText>
        <TextField
          autoFocus
          size="small"
          label="Encounter name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') confirm(); }}
        />
        <QuestField label="Quest" options={questOptions} value={quest} onChange={setQuest} />
      </Stack>
    </SheetDialog>
  );
}
