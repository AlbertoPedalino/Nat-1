import { Autocomplete, TextField } from '@mui/material';

// The quest an encounter is filed under (library.js: listQuestNames,
// groupLibraryByQuest): one of the quests already used, picked, or a new one
// typed. Every place that names an encounter's quest asks with this field —
// the builder's composer and library cards, and the battle map when a
// creature starts a new encounter. `value` is the text as typed; `onCommit`,
// when given, hears a pick and the field being left.
export default function QuestField({
  options, value, onChange, onCommit, label = 'Quest category',
  placeholder = 'Type a new quest or select an existing one', helperText, sx,
}) {
  return (
    <Autocomplete
      freeSolo
      size="small"
      options={options || []}
      value={value || null}
      inputValue={value || ''}
      onChange={(_, next) => { onChange(next || ''); onCommit?.(); }}
      onInputChange={(_, next) => onChange(next)}
      onBlur={() => onCommit?.()}
      sx={sx}
      renderInput={(params) => (
        <TextField {...params} label={label} placeholder={placeholder} helperText={helperText} />
      )}
    />
  );
}
