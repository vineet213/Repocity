import { BoxGeometry, BufferGeometry, ExtrudeGeometry, Shape } from 'three';
import type { PartShape } from './buildingForm.ts';

/** Unit shapes: one wide and deep around the origin, one high from y = 0. Scale them to size. */
export function createPartGeometry(shape: PartShape): BufferGeometry {
  if (shape === 'box') return new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const outline = new Shape();
  outline.moveTo(-0.5, 0);
  if (shape === 'gable') outline.lineTo(0, 1);
  else outline.ellipse(0.5, 0, 0.5, 1, Math.PI, 0, true, 0);
  outline.lineTo(0.5, 0);
  outline.closePath();
  // Extruded along z, then turned so the ridge runs along x.
  return new ExtrudeGeometry(outline, { depth: 1, bevelEnabled: false, curveSegments: 7 })
    .translate(0, 0, -0.5)
    .rotateY(Math.PI / 2);
}
