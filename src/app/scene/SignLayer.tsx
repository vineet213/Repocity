import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { Matrix4, Vector3 } from 'three';
import { useApp } from '../state/store.ts';
import type { Sign } from './signPlan.ts';

type SignElements = RefObject<Map<string, HTMLElement>>;

/** Signs are HTML so they stay sharp. Search is the accessible route to files, so these are hidden from screen readers. */
export function SignLayer({ signs, elements }: { signs: readonly Sign[]; elements: SignElements }) {
  return (
    <div className="signs" aria-hidden="true">
      {signs.map((sign) => (
        <div
          key={sign.id}
          className={`sign sign-${sign.kind}`}
          ref={(element) => {
            if (element) elements.current.set(sign.id, element);
            return () => { elements.current.delete(sign.id); };
          }}
        >
          <span className="sign-text">{sign.text}</span>
          {sign.note && <span className="sign-note">{sign.note}</span>}
        </div>
      ))}
    </div>
  );
}

interface Rect { left: number; top: number; right: number; bottom: number }

const GAP = 6;
/** Length of the post under a sign. Must match .sign in styles/base.css. */
const POST = 16;
/** Interface that sits on the city. Signs behind it would only show in part. */
const COVERS = '[data-covers-signs]';
const overlaps = (a: Rect, b: Rect): boolean =>
  a.left < b.right + GAP && a.right + GAP > b.left && a.top < b.bottom + GAP && a.bottom + GAP > b.top;

/** Keeps signs above their buildings and hides any that would collide with an earlier one. */
export function SignProjector({ signs, elements }: { signs: readonly Sign[]; elements: SignElements }) {
  const invalidate = useThree((state) => state.invalidate);
  const insets = useApp((state) => state.insets);
  const isStale = useRef(true);
  const lastView = useRef(new Matrix4());
  useLayoutEffect(() => {
    isStale.current = true;
    invalidate();
  }, [signs, insets, invalidate]);
  // Text widths change once the web font arrives.
  useEffect(() => {
    void document.fonts.ready.then(() => {
      isStale.current = true;
      invalidate();
    });
  }, [invalidate]);

  useFrame(({ camera, size, gl }) => {
    // Moving water redraws the scene constantly, but signs only move with the camera.
    const view = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (!isStale.current && view.equals(lastView.current)) return;
    isStale.current = false;
    lastView.current.copy(view);
    const stage = gl.domElement.getBoundingClientRect();
    const placed = [...document.querySelectorAll(COVERS)].map((element): Rect => {
      const { left, right, top, bottom } = element.getBoundingClientRect();
      return { left: left - stage.left, right: right - stage.left, top: top - stage.top, bottom: bottom - stage.top };
    });
    const point = new Vector3();
    const measured = signs.map((sign) => {
      const element = elements.current.get(sign.id);
      return { sign, element, width: element?.offsetWidth ?? 0, height: element?.offsetHeight ?? 0 };
    });
    for (const { sign, element, width, height } of measured) {
      if (!element) continue;
      point.copy(sign.anchor).project(camera);
      const x = Math.round(((point.x + 1) / 2) * size.width);
      const y = Math.round(((1 - point.y) / 2) * size.height);
      const rect = { left: x - width / 2, right: x + width / 2, top: y - height - POST, bottom: y };
      const isVisible = point.z < 1 && rect.left > 0 && rect.right < size.width && rect.top > 0 && y < size.height
        && !placed.some((other) => overlaps(rect, other));
      if (isVisible) placed.push(rect);
      element.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
      element.dataset.shown = String(isVisible);
    }
  });
  return null;
}
