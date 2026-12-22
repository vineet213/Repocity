import { readFile } from 'node:fs/promises';
import { loadPullRequest } from '../src/core/github/load.ts';
import { analyzePullRequest } from '../src/core/pr/analyze.ts';
import { renderReportMarkdown } from '../src/core/pr/markdown.ts';
import { cityPullUrl } from './cityUrl.ts';
import { GitHubRequestError, upsertComment, type CommentTarget } from './comment.ts';
import { parseEvent, readConfig, readToken, type Environment } from './config.ts';
import { loadImpact } from './impact.ts';
import { createRunner, type Runner } from './runner.ts';

interface Host {
  env: Environment;
  fetch: typeof globalThis.fetch;
  write: (line: string) => void;
}

const READ_ONLY_NOTICE =
  'RepoCity could not comment because the token is read-only, which is normal for pull requests from forks. The report is in the job summary.';

/** The report is already in the job summary, so a failed comment is reported but does not fail the job. */
async function publishComment(runner: Runner, target: CommentTarget, markdown: string): Promise<void> {
  try {
    runner.notice(`RepoCity comment ${await upsertComment(target, markdown)}.`);
  } catch (error) {
    if (error instanceof GitHubRequestError && error.isForbidden) {
      runner.warning(READ_ONLY_NOTICE);
      await runner.writeSummary(`> ${READ_ONLY_NOTICE}`);
      return;
    }
    const reason = error instanceof GitHubRequestError ? error.message : 'The comment request failed.';
    runner.warning(`${reason} The report is in the job summary.`);
  }
}

async function report(runner: Runner, { env, fetch }: Host): Promise<number> {
  const config = readConfig(env);
  const event = parseEvent(JSON.parse(await readFile(config.eventPath, 'utf8')));
  const { token, repository } = config;

  const pull = await loadPullRequest(repository, event.number, { token, fetch });
  const { graph, notes } = await loadImpact(config, event, fetch);
  const result = analyzePullRequest(pull, graph);
  // The site cannot open private repositories.
  const linkToCity = config.citySite !== '' && !event.isPrivate;
  const cityUrl = linkToCity ? cityPullUrl(config.citySite, repository, event.number) : null;
  if (linkToCity && cityUrl === null) {
    runner.warning('Input "city-url" must be a plain https address without credentials, query or fragment. The report has no link to the city.');
  }
  const markdown = renderReportMarkdown(pull, result, notes, cityUrl);
  const warnings = result.signals.filter(({ level }) => level === 'warn').length;

  await runner.writeSummary(markdown);
  await runner.setOutput('warnings', String(warnings));
  await runner.setOutput('report', markdown);
  if (config.comment) await publishComment(runner, { token, repository, number: event.number, fetch }, markdown);

  if (config.failOnWarn && warnings > 0) {
    runner.error(`RepoCity found ${warnings} warning${warnings === 1 ? '' : 's'}, and fail-on is set to "warn".`);
    return 1;
  }
  return 0;
}

/** Returns the process exit code. */
export async function run(host: Host): Promise<number> {
  const runner = createRunner(host.env, host.write);
  const token = readToken(host.env);
  if (token !== '') runner.mask(token);
  try {
    return await report(runner, host);
  } catch (error) {
    runner.error(`RepoCity could not create a report. ${error instanceof Error ? error.message : 'Unexpected error.'}`);
    return 1;
  }
}
