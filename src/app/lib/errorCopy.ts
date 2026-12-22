import { GitHubServerError } from '../../core/github/client.ts';
import { RepoCityError } from '../../core/types.ts';
import { formatClock } from './format.ts';
import { BundledCityError } from './snapshots.ts';

interface ErrorCopy {
  title: string;
  detail: string;
  /** Whether adding a GitHub token is a likely fix. */
  tokenHelps: boolean;
  canRetry: boolean;
  /** Whether to point at the bundled cities, which need no GitHub requests. */
  bundledHelps?: boolean;
}

export function describeError(error: unknown, hadToken: boolean): ErrorCopy {
  if (!(error instanceof RepoCityError)) {
    return { title: 'Something broke while building the city', detail: 'This is a fault in RepoCity, not in the repository. Trying again may work.', tokenHelps: false, canRetry: true };
  }
  if (error instanceof BundledCityError) {
    return { title: 'A built-in city could not be opened', detail: 'A file that belongs to this site is missing or damaged. GitHub is not involved, so you can still open any repository by its address.', tokenHelps: false, canRetry: true };
  }
  if (error instanceof GitHubServerError) {
    return { title: 'GitHub is having trouble', detail: 'It answered with an error of its own. That usually passes within a few minutes.', tokenHelps: false, canRetry: true, bundledHelps: true };
  }
  switch (error.code) {
    case 'invalid-input':
      return { title: 'That is not a GitHub address', detail: 'Use owner/name, a repository URL, or a pull request URL.', tokenHelps: false, canRetry: false };
    case 'not-found':
      return { title: 'GitHub has no public repository or pull request there', detail: 'Check the spelling. Private repositories also look missing, and RepoCity only reads public ones.', tokenHelps: false, canRetry: false };
    case 'rate-limited': {
      const reset = error.retryAt ? `The limit resets at ${formatClock(error.retryAt)}.` : 'The limit resets within the hour.';
      return hadToken
        ? { title: 'GitHub is limiting requests for this token', detail: reset, tokenHelps: false, canRetry: true, bundledHelps: true }
        : { title: 'GitHub is limiting requests from your network', detail: `${reset} Adding a token raises the limit from 60 to 5,000 requests an hour.`, tokenHelps: true, canRetry: true, bundledHelps: true };
    }
    case 'unauthorized':
      return { title: 'GitHub refused the request', detail: hadToken ? 'The token may be wrong or expired. Replace or remove it, then try again.' : 'This repository may need a token to read.', tokenHelps: true, canRetry: true };
    case 'empty-repository':
      return { title: 'This repository has no files yet', detail: 'There is nothing to build a city from.', tokenHelps: false, canRetry: false };
    case 'network':
      if (!navigator.onLine) return { title: 'You are offline', detail: 'This city will load by itself when the connection returns.', tokenHelps: false, canRetry: true };
      return { title: 'Could not reach GitHub', detail: 'Check your connection. A browser extension or firewall can also block api.github.com.', tokenHelps: false, canRetry: true, bundledHelps: true };
    case 'bad-response':
      return { title: 'GitHub sent something unexpected', detail: 'The response did not have the expected shape, so nothing from it was used.', tokenHelps: false, canRetry: true };
    case 'aborted':
      return { title: 'Loading was cancelled', detail: 'The previous city is still here.', tokenHelps: false, canRetry: true };
  }
}
