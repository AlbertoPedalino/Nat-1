import { TextField } from '@mui/material';

// A number stepped through rather than written out — a count, a score, hit
// points, a grid offset, feet per cell: the browser's number input, with its
// arrows and the number keypad, small as every field of a panel. Limits and
// the step go in `slotProps.htmlInput` ({ min, max, step }). `onChange` gets
// the field's text, as NumberField's does, so an emptied field stays empty
// until its caller reads it. A figure written with a comma or a unit (a
// weight, a price) is a NumberField instead. Other TextField props pass
// through. SPIN_FIELD_SX is the width a short figure takes in a row of fields
// (a grid offset, a mount's speed, a die's roll); a field that fills its row,
// or a wider or narrower one, says so itself.
export const SPIN_FIELD_SX = { width: 92, flexShrink: 0 };

// Fields that share a narrow panel's width in `columns` equal columns instead
// of each taking SPIN_FIELD_SX: three of those in a row ran past a phone-sized
// panel and were cut off.
export const spinFieldGridSx = (columns) => ({
  display: 'grid',
  gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
  gap: 0.75,
  '& > *': { minWidth: 0 },
});

export default function SpinField({ value, onChange, ...props }) {
  return (
    <TextField
      size="small"
      value={value ?? ''}
      onChange={(event) => onChange(event.target.value)}
      {...props}
      type="number"
    />
  );
}
