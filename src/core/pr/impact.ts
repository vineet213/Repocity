import { hasReadableImports, isCode } from '../files.ts';
import type { PullFile } from '../types.ts';

/** Changed code whose dependents cannot be known, because imports in its language are not read. */
export function filesWithoutImpact(changed: readonly PullFile[]): PullFile[] {
  return changed.filter(({ path }) => isCode(path) && !hasReadableImports(path));
}
