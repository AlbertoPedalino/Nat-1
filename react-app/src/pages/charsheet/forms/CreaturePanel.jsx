import { Box, Button, Typography } from '@mui/material';
import DetailPanel, { DetailNote } from '../layout/DetailPanel.jsx';
import { BeastTitle, creatureActionButtonSx, dismissButtonSx, subSx } from './BeastStatBlock.jsx';
import CreatureHpBox from './CreatureHpBox.jsx';
import { UI_COLORS } from '../../../shared/ui/colors.js';
import { FONT_WEIGHTS } from '../../../shared/ui/fonts.js';
import { GAME_ICONS } from '../../../shared/ui/gameIcons.js';

// The panel of a creature a feature brings to the field (a familiar, a steed,
// a companion, a summon), of the beast a druid becomes (Wild Shape), or of an
// object that stands in one's place (an Eldritch Cannon). One shape, its parts always in this order, a part left
// out when it has nothing to show:
//
// 1. Header: the creature's name as a link to its stat block (`creature`:
//    { name, source }) or a `title`; `meta`, what it scales with ("Ranger 5",
//    "Level 2 slot"); Dismiss when `onDismiss` is given (`dismissLabel` names
//    it otherwise: Wild Shape's revert).
// 2. Choices: `choices` (forms, types, the slot, how it is paid), closed by
//    `action` ({ label, onClick, disabled, note, warn }: Summon, Activate)
//    and the note under it (what it spends). Where every choice carries its
//    own button (a list of beasts), the action is the note alone.
// 3. On the field: `hp`, the CreatureHpBox's props; `hp.children` is what
//    brings it back at 0 HP (a Revive).
// 4. The stat block: `children` (BeastStatBlock, or a cannon's boards).
// 5. Rules: `rules` (RuleLines, or a feature's own summary), then `note`:
//    the numbers it uses (attack, save DC), never a rule.
//
// While it loads, `status` (detailStatus) stands in for all of it.
export default function CreaturePanel({
  status = null,
  loadingLabel,
  unavailableText,
  icon = GAME_ICONS.beast,
  creature = null,
  title,
  meta,
  onDismiss,
  dismissLabel = 'Dismiss',
  choices = null,
  action = null,
  hp = null,
  children = null,
  rules = null,
  note = null,
}) {
  if (status) {
    return <DetailPanel status={status} loadingLabel={loadingLabel} unavailableText={unavailableText} />;
  }
  const { children: hpAfter, ...hpBar } = hp || {};
  return (
    <DetailPanel
      icon={icon}
      title={creature ? undefined : title}
      titleNode={creature ? <BeastTitle name={creature.name} source={creature.source} /> : null}
      meta={meta}
      aside={onDismiss ? (
        <Button size="small" variant="outlined" onClick={onDismiss} sx={dismissButtonSx}>{dismissLabel}</Button>
      ) : null}
    >
      {choices}
      {action ? <PanelAction {...action} sx={ACTION_SX} /> : null}
      {hp ? <CreatureHpBox {...hpBar}>{hpAfter}</CreatureHpBox> : null}
      {children}
      {rules}
      {note ? <DetailNote>{note}</DetailNote> : null}
    </DetailPanel>
  );
}

// The button that brings it to the field or back (Summon, Activate, Revive)
// across the panel, and the note under it: what it spends, or why it cannot.
export function PanelAction({ label, onClick, disabled = false, note, warn = false, sx }) {
  return (
    <Box sx={sx}>
      {label ? (
        <Button fullWidth size="small" variant="outlined" disabled={disabled} onClick={onClick} sx={creatureActionButtonSx}>
          {label}
        </Button>
      ) : null}
      {note ? <DetailNote warn={warn}>{note}</DetailNote> : null}
    </Box>
  );
}

// The rules under a creature's stat block, one line each: its title in the
// accent, then the rule ("Life Bond. When you regain…").
export function RuleLines({ rules }) {
  if (!rules?.length) return null;
  return (
    <Box sx={{ mt: 0.5 }}>
      {rules.map((rule) => (
        <Typography key={rule.title} sx={{ ...subSx, mt: 0.25 }}>
          <Box component="span" sx={RULE_TITLE_SX}>{rule.title}.</Box> {rule.text}
        </Typography>
      ))}
    </Box>
  );
}

const ACTION_SX = { mb: 0.75 };
const RULE_TITLE_SX = { fontWeight: FONT_WEIGHTS.bold, color: UI_COLORS.accentText };
