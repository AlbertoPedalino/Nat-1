import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { Box, Button, Stack, TextField, Typography } from '@mui/material';
import { TriangleAlert } from 'lucide-react';
import SheetDialog, { CancelButton } from './SheetDialog.jsx';
import { ICON_SIZES } from './iconSizes.js';
import { TEXT_STYLES } from './textStyles.js';

// The app's own way to ask the user something: "are you sure?" and "what
// should it be called?". One dialog is mounted here (by AskProvider, at the
// root, like the toast) and every screen awaits an answer from useAsk() —
// never the browser's confirm or prompt, which look foreign, freeze the page
// and are not painted over a fullscreen map.
//
//   const { askConfirm, askText } = useAsk();
//   if (!(await askConfirm({ title: 'Delete note?', confirmLabel: 'Delete', danger: true }))) return;
//   const name = await askText({ title: 'Rename scene', label: 'Name', initial: scene.name });
//
// askConfirm resolves true or false. askText resolves the trimmed text, or
// null when cancelled; with `allowEmpty` an emptied box answers '' (an
// optional title cleared), without it the confirm key waits for some text.
// Asking again while a question is open cancels the first one.
//
// Options, all optional but `title`:
// - message: the question's sentence; note: a quieter line under it.
// - confirmLabel: the main key (default 'OK' / 'Save'); cancelLabel.
// - danger: the main key in the danger colour, with a warning icon;
//   caution: the warning icon alone (something will be lost, by choice).
// - surface: 'map' over the battle map (SheetDialog's surfaces).
// - askText only: label, initial, placeholder, maxLength, allowEmpty, and
//   preview (a node shown above the box: the picture being named).
const AskContext = createContext(null);

const CANCELLED = Object.freeze({ confirm: false, text: null });

export function AskProvider({ children }) {
  // The open question: { kind: 'confirm' | 'text', options, resolve }. Kept
  // after it is answered, so the dialog closes with its words still on it.
  const [question, setQuestion] = useState(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const pendingRef = useRef(null);

  const answer = useCallback((value) => {
    const pending = pendingRef.current;
    if (!pending) return;
    pendingRef.current = null;
    setOpen(false);
    pending.resolve(value);
  }, []);

  const ask = useCallback((kind, options) => new Promise((resolve) => {
    if (pendingRef.current) answer(CANCELLED[pendingRef.current.kind]);
    const next = { kind, options: options || {}, resolve };
    pendingRef.current = next;
    setText(String(next.options.initial ?? ''));
    setQuestion(next);
    setOpen(true);
  }), [answer]);

  const value = useMemo(() => ({
    askConfirm: (options) => ask('confirm', options),
    askText: (options) => ask('text', options),
  }), [ask]);

  const options = question?.options || {};
  const asksText = question?.kind === 'text';
  const typed = text.trim();
  const ready = !asksText || Boolean(typed) || Boolean(options.allowEmpty);
  const cancel = () => answer(CANCELLED[question?.kind || 'confirm']);
  const accept = () => {
    if (ready) answer(asksText ? typed : true);
  };

  return (
    <AskContext.Provider value={value}>
      {children}
      <SheetDialog
        open={open}
        onClose={cancel}
        title={options.title}
        icon={options.danger || options.caution ? <TriangleAlert size={ICON_SIZES.xl} /> : null}
        surface={options.surface}
        actions={(
          <>
            <CancelButton autoFocus={!asksText} onClick={cancel}>{options.cancelLabel || 'Cancel'}</CancelButton>
            <Button
              variant="contained"
              color={options.danger ? 'error' : 'primary'}
              disabled={!ready}
              onClick={accept}
            >
              {options.confirmLabel || (asksText ? 'Save' : 'OK')}
            </Button>
          </>
        )}
      >
        <Stack
          spacing={1.5}
          component={asksText ? 'form' : 'div'}
          onSubmit={asksText ? (event) => { event.preventDefault(); accept(); } : undefined}
        >
          {options.message ? <Typography>{options.message}</Typography> : null}
          {options.note ? <Typography sx={noteSx}>{options.note}</Typography> : null}
          {asksText && options.preview ? <Box sx={previewSx}>{options.preview}</Box> : null}
          {asksText ? (
            <TextField
              autoFocus
              fullWidth
              size="small"
              label={options.label}
              placeholder={options.placeholder}
              value={text}
              onChange={(event) => setText(event.target.value)}
              slotProps={{
                htmlInput: {
                  maxLength: options.maxLength,
                  // The box opens with the current value selected, ready to
                  // be typed over or kept.
                  onFocus: (event) => event.target.select(),
                },
              }}
            />
          ) : null}
        </Stack>
      </SheetDialog>
    </AskContext.Provider>
  );
}

const missingProvider = () => Promise.reject(new Error('useAsk needs <AskProvider> above it.'));
const MISSING = Object.freeze({ askConfirm: missingProvider, askText: missingProvider });

// Rendering without the provider is fine (a component under test that never
// asks); asking without it fails loudly.
export function useAsk() {
  return useContext(AskContext) || MISSING;
}

const noteSx = { ...TEXT_STYLES.note, color: 'text.secondary' };

const previewSx = {
  display: 'flex',
  justifyContent: 'center',
};
