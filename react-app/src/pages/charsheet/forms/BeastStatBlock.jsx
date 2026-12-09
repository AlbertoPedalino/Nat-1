import { Children } from 'react';
import { Box, Button, Link, Stack, Typography } from '@mui/material';
import { ExternalLink } from 'lucide-react';
import { getMod } from '../../../shared/character/sheet/sheetStats.js';
import { parseBeastActions, parseBeastActionsRich } from '../../../shared/character/forms/beasts.js';
import { formatRollTitle } from '../../../shared/character/dice/dice.js';
import { signed } from '../../../shared/ui/numberFormat.js';
import { UI_COLORS, OPACITY } from '../../../shared/ui/colors.js';
import { FONT_SIZES, LETTER_SPACINGS, FONT_WEIGHTS, LINE_HEIGHTS } from '../../../shared/ui/fonts.js';
import { ABILITIES, SKILL_NAMES } from '../../../shared/content/rulesVocabulary.js';
import { get5eToolsBestiaryUrl } from '../../../shared/content/fiveEToolsLinks.js';
import { detailMetaSx, detailTitleSx } from '../layout/DetailPanel.jsx';
import { TEXT_STYLES, ONE_LINE_SX } from '../../../shared/ui/textStyles.js';
import { SURFACES, tintedSurfaceSx } from '../../../shared/ui/surfaces.js';
import { INK_EDGE } from '../../../shared/ui/shadows.js';
import { ICON_SIZES } from '../../../shared/ui/iconSizes.js';
import { CARD_PART_RULE_SX, CARD_SX, LIST_ROW_RULE_SX, BARE_BUTTON_SX } from '../../../shared/ui/interactive.js';
import { actionButtonToneSx } from '../../../shared/ui/actionButton.js';
import { ExpandableCard } from '../../../shared/ui/ExpandableCard.jsx';
import RowExpandButton from '../../../shared/ui/RowExpandButton.jsx';
import ChoiceToggle from '../../../shared/ui/ChoiceToggle.jsx';
import ScrollWell from '../../../shared/ui/ScrollWell.jsx';
import EmptyLine from '../../../shared/ui/EmptyLine.jsx';

// Shared presentational layer for a normalized beast snapshot, used by both the
// Wild Shape and Wild Companion sheet panels. Renders a compact Monster-Manual
// style stat block plus the name-as-link helper and the panel chrome styles, so
// the two features can never disagree on how a beast reads.

const fmtMod = (score) => signed(getMod(Number(score) || 10));

// letters-only beast skill key ("animalhandling") → display name ("Animal Handling").
const SKILL_LABEL = Object.fromEntries(
  SKILL_NAMES.map((name) => [name.toLowerCase().replace(/[^a-z]/g, ''), name]),
);

// Beast name rendered as a link to its 5e.tools bestiary page (opens in a new
// tab). Falls back to plain text if the URL can't be built. stopPropagation keeps
// the click from toggling the surrounding action card.
function BeastNameLink({ name, source, sx }) {
  const url = get5eToolsBestiaryUrl(name, source);
  if (!url) return <Typography noWrap sx={{ color: 'text.primary', ...sx }}>{name}</Typography>;
  return (
    <Link
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      underline="hover"
      title="Open stat block on 5e.tools"
      onClick={(e) => e.stopPropagation()}
      sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, minWidth: 0, color: UI_COLORS.accentText, cursor: 'pointer', ...sx }}
    >
      <Box component="span" sx={ONE_LINE_SX}>{name}</Box>
      <ExternalLink size={ICON_SIZES.xxs} style={{ flexShrink: 0, opacity: OPACITY.heavy }} />
    </Link>
  );
}

// A beast's name as the title of its detail panel: the panel title's gold
// lettering, still the link to its stat block.
export function BeastTitle({ name, source }) {
  return <BeastNameLink name={name} source={source} sx={detailTitleSx} />;
}

// Compact 5e stat block from a normalized beast snapshot. Mirrors a Monster
// Manual block: meta line, defenses, ability grid, proficiencies/senses, then
// Traits and Actions prose. `typeLabel` overrides the creature type shown in the
// meta line (Wild Companion familiars are Fey, not Beast). `hpLabel` names the HP
// line, and a positive `tempHP` adds the Wild Shape Temporary-HP grant row.
//
// When `onRoll(bonus, label)` is supplied, the ability scores, saves, and skills
// become clickable d20-check rollers (encounter-builder style); `onRollFormula`
// makes the HP dice formula rollable. Both optional — omit them for a plain,
// read-only stat block. Rolls are the creature's own, so callers should route
// them through pure dice + a toast (not the character's rollD20, whose exhaustion
// penalty must not bleed onto a separate summoned creature). `b.checkBonus` is
// added to every ability check (a Ranger's Primal Bond adds the PB).
export function BeastStatBlock({
  b,
  typeLabel = 'Beast',
  hpLabel = 'HP',
  tempHP = 0,
  showCr = true,
  onRoll,
  onRollFormula,
  bonusActionAccessory,
}) {
  const rollable = typeof onRoll === 'function';
  const speed = Object.entries(b.speed || {})
    .filter(([k]) => k !== 'hover')
    .map(([k, v]) => `${k} ${v} ft.`).join(', ');
  const saveItems = ABILITIES.filter((k) => b.saves?.[k] != null).map((k) => ({
    key: k,
    text: `${k.toUpperCase()} ${signed(b.saves[k])}`,
    bonus: b.saves[k],
    rollLabel: formatRollTitle(b.name, `${k.toUpperCase()} Save`),
  }));
  const skillItems = Object.entries(b.skills || {}).map(([k, v]) => ({
    key: k,
    text: `${SKILL_LABEL[k] || k} ${signed(v)}`,
    bonus: v,
    rollLabel: formatRollTitle(b.name, SKILL_LABEL[k] || k),
  }));
  const senses = [...(b.senses || []), b.passivePerception ? `passive Perception ${b.passivePerception}` : null]
    .filter(Boolean).join(', ');
  // Rollable: prose becomes inline roll pills ({@hit}/{@damage}); else flat text.
  const traits = rollable ? parseBeastActionsRich(b.traits) : parseBeastActions(b.traits);
  const actions = rollable ? parseBeastActionsRich(b.actions) : parseBeastActions(b.actions);
  const bonusActions = rollable ? parseBeastActionsRich(b.bonusActions) : parseBeastActions(b.bonusActions);
  const reactions = rollable ? parseBeastActionsRich(b.reactions) : parseBeastActions(b.reactions);
  const listText = (value) => (Array.isArray(value) ? value.filter(Boolean).join(', ') : String(value || ''));
  const meta = [b.size, typeLabel, showCr && b.cr != null ? `CR ${b.cr}` : null].filter(Boolean).join(' · ');

  return (
    <Box sx={statBlockSx}>
      <Typography sx={{ ...metaSx, mb: 0.5 }}>{meta}</Typography>
      <StatLine label="AC" value={b.ac ?? '—'} />
      {onRollFormula && b.hp?.formula ? (
        <Typography sx={subSx}>
          <Box component="span" sx={{ color: UI_COLORS.accentText, fontWeight: FONT_WEIGHTS.bold }}>{hpLabel}:</Box>{' '}
          {b.hp.average} (
          <RollChip onClick={() => onRollFormula(b.hp.formula, formatRollTitle(b.name, hpLabel))}>{b.hp.formula}</RollChip>)
        </Typography>
      ) : (
        <StatLine label={hpLabel} value={`${b.hp.average}${b.hp.formula ? ` (${b.hp.formula})` : ''}`} />
      )}
      {tempHP > 0 ? <StatLine label="Temp HP" value={signed(tempHP)} accent /> : null}
      {speed ? <StatLine label="Speed" value={speed} /> : null}
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '2px 8px', my: 0.5, py: 0.5, ...CARD_PART_RULE_SX, ...LIST_ROW_RULE_SX }}>
        {ABILITIES.map((k) => {
          const scoreText = `${b.abilities[k]} (${fmtMod(b.abilities[k])})`;
          return (
            <Box key={k} sx={{ display: 'flex', alignItems: 'baseline', gap: 0.5 }}>
              <Typography component="span" sx={{ fontSize: FONT_SIZES.xxs, fontWeight: FONT_WEIGHTS.bold, letterSpacing: LETTER_SPACINGS.md, color: UI_COLORS.accentText, width: 22, flexShrink: 0 }}>{k.toUpperCase()}</Typography>
              {rollable ? (
                <RollChip
                  sx={{ fontSize: FONT_SIZES.xs }}
                  onClick={() => onRoll(getMod(Number(b.abilities[k]) || 10) + (Number(b.checkBonus) || 0), formatRollTitle(b.name, `${k.toUpperCase()} Check`))}
                >
                  {scoreText}
                </RollChip>
              ) : (
                <Typography component="span" sx={{ fontSize: FONT_SIZES.xs, color: 'text.primary' }}>{scoreText}</Typography>
              )}
            </Box>
          );
        })}
      </Box>
      {saveItems.length ? (
        rollable
          ? <RollableStatLine label="Saving Throws" items={saveItems} onRoll={onRoll} />
          : <StatLine label="Saving Throws" value={saveItems.map((s) => s.text).join(', ')} />
      ) : null}
      {skillItems.length ? (
        rollable
          ? <RollableStatLine label="Skills" items={skillItems} onRoll={onRoll} />
          : <StatLine label="Skills" value={skillItems.map((s) => s.text).join(', ')} />
      ) : null}
      {senses ? <StatLine label="Senses" value={senses} /> : null}
      {listText(b.vulnerable) ? <StatLine label="Vulnerabilities" value={listText(b.vulnerable)} /> : null}
      {listText(b.resist) ? <StatLine label="Resistances" value={listText(b.resist)} /> : null}
      {listText(b.immune) ? <StatLine label="Immunities" value={listText(b.immune)} /> : null}
      {listText(b.conditionImmune) ? <StatLine label="Condition Immunities" value={listText(b.conditionImmune)} /> : null}
      {listText(b.languages) ? <StatLine label="Languages" value={listText(b.languages)} /> : null}
      {b.proficiencyNote ? <StatLine label="Proficiency Bonus" value={b.proficiencyNote} /> : null}
      {traits.length ? <StatSection title="Traits" items={traits} onRoll={onRoll} onRollFormula={onRollFormula} beastName={b.name} /> : null}
      {actions.length ? <StatSection title="Actions" items={actions} onRoll={onRoll} onRollFormula={onRollFormula} beastName={b.name} /> : null}
      {bonusActions.length ? <StatSection title="Bonus Actions" items={bonusActions} onRoll={onRoll} onRollFormula={onRollFormula} beastName={b.name} itemAccessory={bonusActionAccessory} /> : null}
      {reactions.length ? <StatSection title="Reactions" items={reactions} onRoll={onRoll} onRollFormula={onRollFormula} beastName={b.name} /> : null}
    </Box>
  );
}

// The list a creature is picked from (Wild Shape's forms, Wild Companion's
// familiars): its rows (BeastPickerRow) in a well that scrolls once it is
// taller than PICKER_HEIGHT, or `emptyText` in their place.
const PICKER_HEIGHT = 260;
export function BeastPickerList({ emptyText, children }) {
  const rows = Children.toArray(children);
  return (
    <ScrollWell maxHeight={PICKER_HEIGHT} sx={{ p: 0.5 }}>
      {rows.length
        ? <Stack spacing={0.5}>{rows}</Stack>
        : <EmptyLine inList>{emptyText}</EmptyLine>}
    </ScrollWell>
  );
}

// A beast picker row shared by the Wild Shape and Wild Companion panels: a compact
// summary line with an action button, that expands on click to preview the full
// stat block (the same BeastStatBlock shown once the form is active) — letting the
// player read a form before committing to it. The action button stops propagation
// so choosing never gets swallowed by the expand toggle. Rows with no resolved
// `beast` (missing data) aren't expandable.
export function BeastPickerRow({
  beast, name, source, summary, summaryColor,
  actionLabel, onAction, actionDisabled,
  typeLabel = 'Beast', hpLabel = 'HP',
}) {
  return (
    <ExpandableCard
      containerSx={BEAST_ROW_SX}
      disabled={!beast}
      summary={({ open, toggle, disabled }) => {
        return (
          <Box
            onClick={disabled ? undefined : toggle}
            sx={{
              display: 'flex', alignItems: 'center', gap: 1, px: 1, py: 0.75,
              cursor: disabled ? 'default' : 'pointer',
            }}
          >
            <RowExpandButton open={open} onToggle={toggle} label={name} disabled={disabled} />
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <BeastNameLink name={name} source={source} sx={{ fontSize: FONT_SIZES.xl }} />
              <Typography noWrap sx={summaryColor ? { ...subSx, color: summaryColor } : subSx}>{summary}</Typography>
            </Box>
            <Button
              size="small"
              variant="outlined"
              disabled={actionDisabled}
              onClick={(e) => { e.stopPropagation(); onAction(); }}
              sx={{ ...creatureActionButtonSx, flexShrink: 0 }}
            >
              {actionLabel}
            </Button>
          </Box>
        );
      }}
      details={beast ? <BeastStatBlock b={beast} typeLabel={typeLabel} hpLabel={hpLabel} /> : null}
      detailsSx={BEAST_DETAILS_SX}
    />
  );
}

// Small clickable pill that fires a roll. stopPropagation keeps the click from
// toggling the surrounding action card.
function RollChip({ onClick, children, sx }) {
  return (
    <Box
      component="button"
      type="button"
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      sx={{ ...rollChipSx, ...sx }}
    >
      {children}
    </Box>
  );
}

// A StatLine whose comma-separated values are each an individual roll pill.
function RollableStatLine({ label, items, onRoll }) {
  return (
    <Typography sx={subSx}>
      <Box component="span" sx={{ color: UI_COLORS.accentText, fontWeight: FONT_WEIGHTS.bold }}>{label}:</Box>{' '}
      {items.map((it, i) => (
        <Box component="span" key={it.key}>
          {i ? ', ' : null}
          <RollChip onClick={() => onRoll(it.bonus, it.rollLabel)}>{it.text}</RollChip>
        </Box>
      ))}
    </Typography>
  );
}

function StatLine({ label, value, accent }) {
  return (
    <Typography sx={subSx}>
      <Box component="span" sx={{ color: UI_COLORS.accentText, fontWeight: FONT_WEIGHTS.bold }}>{label}:</Box>{' '}
      <Box component="span" sx={accent ? { color: UI_COLORS.accentText, fontWeight: FONT_WEIGHTS.bold } : undefined}>{value}</Box>
    </Typography>
  );
}

function StatSection({ title, items, onRoll, onRollFormula, beastName, itemAccessory }) {
  return (
    <Box sx={{ mt: 0.5 }}>
      <Typography sx={{ ...detailTitleSx, fontSize: FONT_SIZES.xxs, mb: 0.25 }}>{title}</Typography>
      {items.map((it, i) => (
        <Typography key={`${it.name}-${i}`} sx={{ ...subSx, mb: 0.25 }}>
          <Box component="span" sx={{ fontStyle: 'italic', fontWeight: FONT_WEIGHTS.bold, color: 'text.primary' }}>{it.name}.</Box>
          {typeof itemAccessory === 'function' ? itemAccessory(it) : null}{' '}
          {it.tokens
            ? it.tokens.map((tok, ti) => renderEntryToken(tok, ti, onRoll, onRollFormula, beastName))
            : it.text}
        </Typography>
      ))}
    </Box>
  );
}

// One prose token: plain text, or a roll pill for {@hit}/{@damage}. Falls back to
// plain text if the matching roll handler wasn't provided.
function renderEntryToken(tok, key, onRoll, onRollFormula, beastName) {
  if (tok.type !== 'roll') return <Box component="span" key={key}>{tok.text}</Box>;
  const label = formatRollTitle(beastName, tok.rollType);
  if (tok.kind === 'formula') {
    if (typeof onRollFormula !== 'function') return <Box component="span" key={key}>{tok.text}</Box>;
    return <RollChip key={key} onClick={() => onRollFormula(tok.formula, label)}>{tok.text}</RollChip>;
  }
  if (typeof onRoll !== 'function') return <Box component="span" key={key}>{tok.text}</Box>;
  return <RollChip key={key} onClick={() => onRoll(tok.bonus, label)}>{tok.text}</RollChip>;
}

const statBlockSx = {
  ...SURFACES.panel,
  p: 0.75,
};

const metaSx = { ...TEXT_STYLES.note, fontSize: FONT_SIZES.xs, letterSpacing: LETTER_SPACINGS.sm };

const rollChipSx = {
  ...BARE_BUTTON_SX,
  display: 'inline-flex',
  alignItems: 'baseline',
  border: INK_EDGE,
  // Washed over the stat block's paper, so the chip stays solid.
  ...tintedSurfaceSx(UI_COLORS.accent),
  color: UI_COLORS.accentText,
  borderRadius: 0.5,
  px: '0.28em',
  py: 0,
  lineHeight: LINE_HEIGHTS.normal,
  '&:hover': tintedSurfaceSx(UI_COLORS.accent, { amount: OPACITY.shade }),
};

// A stat block's lines are a detail panel's quiet text.
export const subSx = detailMetaSx;

// A labelled row of choices above a creature's stat block (form, creature
// type, beast, damage type): its keys, one lit (`value`), `options` as
// ChoiceToggle takes them.
export function CreatureOptionRow({ label, value, onChange, options }) {
  return (
    <Box sx={{ mb: 0.75 }}>
      <Typography sx={{ ...subSx, mb: 0.25, fontWeight: FONT_WEIGHTS.bold }}>{label}</Typography>
      <ChoiceToggle size="xs" wrap stopPropagation value={value} onChange={onChange} options={options} />
    </Box>
  );
}

// The "dismiss / revert" action of a summon-style panel (Wild Companion, Wild
// Shape, Eldritch Cannon): the theme's outlined button (variant="outlined"),
// small and in the muted danger tone, so it never competes with the roll and
// HP controls above it.
export const dismissButtonSx = {
  minWidth: 0,
  flexShrink: 0,
  px: 0.75,
  py: 0.25,
  fontSize: FONT_SIZES.xxs,
  ...actionButtonToneSx(UI_COLORS.dangerMuted),
};

// The button that brings a creature to the field or back (Create Cannon,
// Summon, Revive): the panel's call to act, in the accent's ink.
export const creatureActionButtonSx = {
  fontSize: FONT_SIZES.sm,
  ...actionButtonToneSx(UI_COLORS.accentText),
};

export const rowSx = {
  ...CARD_SX,
  display: 'flex',
  alignItems: 'center',
  gap: 1,
  px: 1,
  py: 0.75,
};

// A picker row is the card around its header line and the stat block it opens.
const BEAST_ROW_SX = { ...rowSx, display: 'block', p: 0, overflow: 'hidden', flexShrink: 0 };
const BEAST_DETAILS_SX = { px: 1, pb: 1, pt: 0.25 };
