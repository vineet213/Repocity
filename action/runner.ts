import { randomUUID } from 'node:crypto';
import { appendFile } from 'node:fs/promises';
import type { Environment } from './config.ts';

/** The workflow command and file protocols of the GitHub Actions runner. */
export interface Runner {
  mask(secret: string): void;
  notice(message: string): void;
  warning(message: string): void;
  error(message: string): void;
  setOutput(name: string, value: string): Promise<void>;
  writeSummary(markdown: string): Promise<void>;
}

/** A raw newline would let the message start a workflow command of its own. */
function escapeCommand(message: string): string {
  return message.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
}

export function createRunner(env: Environment, write: (line: string) => void): Runner {
  const command = (name: string, message: string): void => write(`::${name}::${escapeCommand(message)}\n`);
  const append = async (path: string | undefined, text: string): Promise<void> => {
    if (path) await appendFile(path, text, 'utf8');
  };
  return {
    mask: (secret) => command('add-mask', secret),
    notice: (message) => command('notice', message),
    warning: (message) => command('warning', message),
    error: (message) => command('error', message),
    setOutput: (name, value) => {
      // Random, so text from a pull request cannot end the value early and define another output.
      const delimiter = `repocity_${randomUUID()}`;
      return append(env.GITHUB_OUTPUT, `${name}<<${delimiter}\n${value}\n${delimiter}\n`);
    },
    writeSummary: (markdown) => append(env.GITHUB_STEP_SUMMARY, `${markdown}\n`),
  };
}
