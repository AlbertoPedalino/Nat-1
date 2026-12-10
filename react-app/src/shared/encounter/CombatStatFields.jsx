import SpinField from '../ui/SpinField.jsx';

const FIELDS = [
  { key: 'hpMax', label: 'HP', width: 86 },
  { key: 'ac', label: 'AC', width: 78 },
  { key: 'initMod', label: 'Init', width: 78 },
];

// The three numbers a fight takes for anything not read off a stat block
// (clampCombatStats): a party member's row in the builder, a creature typed in
// by hand. `value`: { hpMax, ac, initMod }; `onChange` gets the one that
// changed, as a patch. The caller lays them out.
export default function CombatStatFields({ value, onChange }) {
  return FIELDS.map(({ key, label, width }) => (
    <SpinField
      key={key}
      label={label}
      value={value?.[key] ?? ''}
      onChange={(typed) => onChange({ [key]: typed })}
      sx={{ width }}
    />
  ));
}
