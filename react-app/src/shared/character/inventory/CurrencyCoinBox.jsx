import { useState } from 'react';
import { Box, TextField, Tooltip, Typography } from '@mui/material';
import { CUSTOM_CURRENCY_TONE, normalizeCoinAmount } from './currency.js';
import IconColorPicker from '../../ui/IconColorPicker.jsx';
import { UI_COLORS, uiAlpha, OPACITY } from '../../ui/colors.js';
import { currencyVariant } from './currencyVariants.js';
import { FONT_WEIGHTS, LINE_HEIGHTS } from '../../ui/fonts.js';
import { ONE_LINE_SX } from '../../ui/textStyles.js';
import CountStepper from '../../ui/CountStepper.jsx';
import CornerCloseButton from '../../ui/CornerCloseButton.jsx';
import { INK_EDGE, INK_SOLID } from '../../ui/shadows.js';
import { HOVER_GROW_SX } from '../../ui/pressable.js';
import { wholeNumberText } from '../../numbers.js';

export function CurrencyCoinBox({
  coin,
  value,
  onChange,
  mode = 'builder',
  editable = false,
  onLabelChange,
  onShortLabelChange,
  onToneChange,
  onRemove,
}) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState('');
  const [stepDraft, setStepDraft] = useState('');
  const [colorAnchor, setColorAnchor] = useState(null);
  const v = currencyVariant(mode);
  const amount = normalizeCoinAmount(value);
  const displayValue = focused ? draft : String(amount);
  const shortLabel = coin.shortLabel || coin.key.toUpperCase();
  const labelTop = coin.label || shortLabel;
  const labelBottom = `(${shortLabel})`;
  const addStep = normalizeCoinAmount(stepDraft) || 1;

  const labelBaseSx = {
    ...ONE_LINE_SX,
    fontFamily: v.fontFamily,
    fontWeight: FONT_WEIGHTS.bold,
    lineHeight: LINE_HEIGHTS.tight,
    textTransform: 'uppercase',
  };

  const commit = (nextValue) => {
    onChange?.(normalizeCoinAmount(nextValue));
  };

  const handleFocus = () => {
    setFocused(true);
    setDraft(amount > 0 ? String(amount) : '');
  };

  const handleChange = (event) => {
    const nextDraft = wholeNumberText(event.target.value);
    setDraft(nextDraft);
    commit(nextDraft);
  };

  const handleStepChange = (event) => {
    setStepDraft(wholeNumberText(event.target.value));
  };

  const handleBlur = () => {
    setFocused(false);
    setDraft('');
  };

  const step = (delta) => {
    const base = focused && draft !== '' ? normalizeCoinAmount(draft) : amount;
    const next = normalizeCoinAmount(base + delta);
    commit(next);
    if (focused) setDraft(next > 0 ? String(next) : '');
    setStepDraft('');
  };

  return (
    <Box
      sx={{
        position: 'relative',
        border: INK_EDGE,
        borderRadius: 1,
        bgcolor: v.box.bgcolor,
        p: v.box.p,
        textAlign: 'center',
      }}
    >
      {editable ? (
        <Box sx={{ mb: v.labelGap }}>
          <Tooltip title="Currency color">
            <Box
              role="button"
              aria-label="Currency color"
              onClick={(event) => setColorAnchor(event.currentTarget)}
              sx={{
                position: 'absolute',
                top: 4,
                left: 4,
                width: 14,
                height: 14,
                borderRadius: '50%',
                bgcolor: coin.tone,
                border: INK_SOLID,
                borderColor: uiAlpha(UI_COLORS.white, OPACITY.strong),
                cursor: 'pointer',
                zIndex: 1,
                ...HOVER_GROW_SX,
              }}
            />
          </Tooltip>
          <CornerCloseButton onClose={() => onRemove?.()} label="Remove currency" danger iconSize={v.stepper.icon} sx={{ top: 1, right: 1, p: 0.25 }} />
          <TextField
            value={coin.label}
            onChange={(event) => onLabelChange?.(event.target.value)}
            placeholder="Name"
            variant="standard"
            fullWidth
            sx={{
              '& input': {
                ...labelBaseSx,
                ...v.labelTop,
                color: coin.tone,
                textAlign: 'center',
                px: 2,
                py: 0,
              },
            }}
            slotProps={{ htmlInput: { 'aria-label': 'Currency name', maxLength: 24 }, input: { disableUnderline: true } }}
          />
          <TextField
            value={coin.shortLabel}
            onChange={(event) => onShortLabelChange?.(event.target.value)}
            placeholder="ABBR"
            variant="standard"
            fullWidth
            sx={{
              '& input': {
                ...labelBaseSx,
                ...v.labelBottom,
                color: 'text.secondary',
                textAlign: 'center',
                px: 0,
                py: 0,
              },
            }}
            slotProps={{ htmlInput: { 'aria-label': 'Currency abbreviation', maxLength: 5 }, input: { disableUnderline: true } }}
          />
          <IconColorPicker
            anchorEl={colorAnchor}
            onClose={() => setColorAnchor(null)}
            currentColor={coin.tone}
            onSelect={(color) => onToneChange?.(color || CUSTOM_CURRENCY_TONE)}
            title="Currency Color"
          />
        </Box>
      ) : (
        <Box sx={{ mb: v.labelGap }}>
          <Typography sx={{ ...labelBaseSx, color: coin.tone, ...v.labelTop }}>
            {labelTop}
          </Typography>
          <Typography sx={{ ...labelBaseSx, color: 'text.secondary', ...v.labelBottom }}>
            {labelBottom}
          </Typography>
        </Box>
      )}
      <TextField
        fullWidth
        size="small"
        variant={v.field.variant}
        value={displayValue}
        onFocus={handleFocus}
        onChange={handleChange}
        onBlur={handleBlur}
        sx={{
          '& input': {
            textAlign: 'center',
            fontFamily: v.fontFamily,
            fontSize: v.field.fontSize,
            fontWeight: FONT_WEIGHTS.bold,
            color: v.field.color,
            py: v.field.py,
          },
        }}
        slotProps={{ htmlInput: {
          inputMode: 'numeric',
          pattern: '[0-9]*',
          'aria-label': `${coin.label} amount`,
        } }}
      />
      {/* The figure between the buttons is how much one press adds or takes
          away (1 unless typed). */}
      <CountStepper
        fullWidth
        size={v.stepper.button}
        label={`${coin.label} by ${addStep}`}
        canDecrease={amount > 0 || (focused && draft !== '')}
        onStep={(delta) => step(delta * addStep)}
        sx={{ mt: v.stepper.mt }}
        value={(
          <TextField
            value={stepDraft}
            onChange={handleStepChange}
            placeholder="1"
            size="small"
            variant="standard"
            fullWidth
            sx={{
              // Sunk, so the step amount reads as a field to type into.
              '& .MuiInputBase-root': { height: v.stepper.button, bgcolor: v.stepper.bgcolor, borderRadius: 1 },
              '& input': {
                textAlign: 'center',
                fontFamily: v.fontFamily,
                fontSize: v.stepper.stepFontSize,
                fontWeight: FONT_WEIGHTS.bold,
                color: v.stepper.stepColor,
                py: 0,
              },
            }}
            slotProps={{ htmlInput: {
              inputMode: 'numeric',
              pattern: '[0-9]*',
              'aria-label': `Custom ${coin.label} add amount`,
            }, input: { disableUnderline: true } }}
          />
        )}
      />
    </Box>
  );
}

