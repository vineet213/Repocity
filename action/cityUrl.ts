import type { RepoRef } from '../src/core/types.ts';

const MAX_SITE_LENGTH = 200;
/** Host, optional port and path only, so credentials, queries, fragments and Markdown syntax cannot appear. */
const SITE = /^https:\/\/[a-z0-9.-]+(:\d{1,5})?(\/[\w.~%/-]*)?$/i;

/** The address of a pull request on a RepoCity site, or null when `site` is not a plain https address. */
export function cityPullUrl(site: string, { owner, name }: RepoRef, number: number): string | null {
  if (site.length > MAX_SITE_LENGTH || !SITE.test(site) || !URL.canParse(site)) return null;
  return `${new URL(site).href}#/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/pull/${number}`;
}
