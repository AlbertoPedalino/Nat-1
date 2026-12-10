import { Box } from '@mui/material';

// The one hidden file input behind every "upload…" button: a button (or a
// label around it) opens it, and `onPick` gets what was chosen — the File,
// or with `multiple` the list of them. The input is cleared before `onPick`
// runs, so picking the same file twice in a row still counts.
export default function HiddenFileInput({ inputRef, accept = 'image/*', multiple = false, onPick }) {
  return (
    <Box
      component="input"
      ref={inputRef}
      type="file"
      accept={accept}
      multiple={multiple}
      hidden
      onChange={(event) => {
        const files = [...(event.target.files || [])];
        event.target.value = '';
        if (multiple) {
          if (files.length) onPick(files);
        } else if (files[0]) {
          onPick(files[0]);
        }
      }}
    />
  );
}
