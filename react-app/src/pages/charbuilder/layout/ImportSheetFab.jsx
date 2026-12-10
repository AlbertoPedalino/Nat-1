import { Button, Stack } from '@mui/material';
import { Upload } from 'lucide-react';
import { useRef } from 'react';
import { ICON_SIZES } from '../../../shared/ui/iconSizes.js';
import HiddenFileInput from '../../../shared/ui/HiddenFileInput.jsx';

// The builder header's import of a sheet saved as JSON: a button over a
// hidden file input that takes only JSON.
export default function ImportSheetFab({ onNotify, onFile }) {
  const inputRef = useRef(null);

  return (
    <Stack
      direction="row"
      spacing={1}
      sx={{ alignItems: 'center' }}
    >
      <HiddenFileInput
        inputRef={inputRef}
        accept="application/json,.json"
        onPick={(file) => {
          const isJson = file.type === 'application/json' || file.name.toLowerCase().endsWith('.json');
          if (!isJson) {
            onNotify?.('error', 'Upload a Nat 1 character sheet JSON file.');
            return;
          }
          onFile?.(file);
        }}
      />
      <Button variant="outlined" size="small" startIcon={<Upload size={ICON_SIZES.md} />} onClick={() => inputRef.current?.click()}>
        Load Sheet JSON
      </Button>
    </Stack>
  );
}
