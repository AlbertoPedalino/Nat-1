import { useEffect, useState } from 'react';

// A local file (or blob) shown before it is uploaded: its object URL while
// the component holds it, let go when the file changes or the component goes.
// null for no file.
export function useObjectUrl(file) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!file) {
      setUrl(null);
      return undefined;
    }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}
