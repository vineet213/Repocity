import type { Insets } from '../state/store.ts';

const CORNER_CARD_HEIGHT = 110;
const WIDE = 900;
/** Must match the max-height query in styles/base.css, less both bars. */
const SHORT_STAGE = 400;
const NAME_PLATE_HEIGHT = 56;
const PLACE_DETAILS_HEIGHT = 48;
const INTRODUCTION_HEIGHT = 76;
/** The cards on the left cover part of the city's corner at most, so only part of their width is kept free. */
const LEFT_CARDS = 180;

export interface Frame { left: number; right: number; top: number; bottom: number }

/** Edges of the stage to keep the main subject away from, in pixels. */
export function frameFor(size: { width: number; height: number }, insets: Insets, isIntroduced: boolean): Frame {
  if (size.width >= WIDE) return { left: LEFT_CARDS, right: insets.right, top: 0, bottom: insets.bottom };
  const hasSheet = insets.bottom > 0;
  // A phone held sideways: the city goes beside the cards instead of below them.
  if (size.height < SHORT_STAGE && !hasSheet) return { left: size.width / 4, right: 56, top: 8, bottom: 8 };
  return {
    left: 0,
    right: 0,
    top: NAME_PLATE_HEIGHT + (hasSheet ? 0 : PLACE_DETAILS_HEIGHT + (isIntroduced ? 0 : INTRODUCTION_HEIGHT)),
    bottom: hasSheet ? insets.bottom : CORNER_CARD_HEIGHT,
  };
}
