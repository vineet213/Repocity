import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';

interface Props { onLost: () => void; onRestored: () => void }

/** Stops listening before the canvas goes, because fiber deliberately loses the context of every canvas it discards. */
export function ContextWatcher({ onLost, onRestored }: Props) {
  const canvas = useThree((state) => state.gl.domElement);
  useEffect(() => {
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    return () => {
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
    };
  }, [canvas, onLost, onRestored]);
  return null;
}
