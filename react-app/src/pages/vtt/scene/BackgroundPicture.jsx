import { useEffect, useState } from 'react';
import { Box } from '@mui/material';
import { signMapImage } from '../../../shared/cloud/api/vttMapImages.js';
import { VTT_COLORS } from '../../../shared/vtt/colors.js';
import { useObjectUrl } from '../../../shared/ui/useObjectUrl.js';

// A background's picture, small: an uploaded one by its storage `path`, or a
// `file` still on its way up. A blank of the same size until it is ready. The
// strip's thumbnails and the title panel's preview are this one picture.
export default function BackgroundPicture({ path = null, file = null, width, height }) {
  const url = usePictureUrl(path, file);
  const sx = { ...pictureSx, width, height };
  return url
    ? <Box component="img" src={url} alt="" draggable={false} sx={sx} />
    : <Box sx={sx} />;
}

// Signed through the same cache as the map itself, so a thumbnail is the very
// download the switch will show, not a second one. A local file is read in
// place and let go when the picture goes.
function usePictureUrl(path, file) {
  const localUrl = useObjectUrl(file);
  const [signedUrl, setSignedUrl] = useState(null);
  useEffect(() => {
    setSignedUrl(null);
    if (file || !path) return undefined;
    let cancelled = false;
    signMapImage(path)
      .then((signed) => { if (!cancelled) setSignedUrl(signed || null); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [file, path]);
  return file ? localUrl : signedUrl;
}

const pictureSx = {
  display: 'block',
  objectFit: 'cover',
  borderRadius: 1,
  bgcolor: VTT_COLORS.surfaceRaised,
};
