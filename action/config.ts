import type { RepoRef } from '../src/core/types.ts';

export type Environment = Readonly<Record<string, string | undefined>>;

export interface Config {
  token: string;
  comment: boolean;
  failOnWarn: boolean;
  /** As typed; empty when not set. */
  citySite: string;
  repository: RepoRef;
  eventPath: string;
}

export interface PullRequestEvent {
  number: number;
  baseBranch: string;
  isPrivate: boolean;
}

const API_URL = 'https://api.github.com';
const SUPPORTED_EVENTS = ['pull_request', 'pull_request_target'];

function input(env: Environment, name: string): string {
  return (env[`INPUT_${name.toUpperCase()}`] ?? '').trim();
}

function oneOf<T extends string>(env: Environment, name: string, allowed: readonly T[], fallback: T): T {
  const value = input(env, name);
  if (value === '') return fallback;
  const match = allowed.find((candidate) => candidate === value.toLowerCase());
  if (match === undefined) throw new Error(`Input "${name}" must be one of: ${allowed.join(', ')}.`);
  return match;
}

export function readToken(env: Environment): string {
  return input(env, 'github-token');
}

export function readConfig(env: Environment): Config {
  const token = readToken(env);
  if (!/^[\w.-]+$/.test(token)) throw new Error('Input "github-token" is empty or malformed.');
  if (!SUPPORTED_EVENTS.includes(env.GITHUB_EVENT_NAME ?? '')) {
    throw new Error(`RepoCity runs on ${SUPPORTED_EVENTS.join(' and ')} events only.`);
  }
  // The token must not be sent anywhere else, so other hosts are refused rather than guessed at.
  if ((env.GITHUB_API_URL ?? API_URL) !== API_URL) throw new Error('RepoCity supports GitHub.com only, not GitHub Enterprise Server.');
  const repository = /^([A-Za-z0-9-]+)\/([\w.-]+)$/.exec(env.GITHUB_REPOSITORY ?? '');
  if (!repository?.[1] || !repository[2]) throw new Error('GITHUB_REPOSITORY is missing or malformed.');
  if (!env.GITHUB_EVENT_PATH) throw new Error('GITHUB_EVENT_PATH is missing.');
  return {
    token,
    comment: oneOf(env, 'comment', ['true', 'false'], 'true') === 'true',
    failOnWarn: oneOf(env, 'fail-on', ['none', 'warn'], 'none') === 'warn',
    citySite: input(env, 'city-url'),
    repository: { owner: repository[1], name: repository[2] },
    eventPath: env.GITHUB_EVENT_PATH,
  };
}

function property(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined;
}

export function parseEvent(payload: unknown): PullRequestEvent {
  const pull = property(payload, 'pull_request');
  const number = property(pull, 'number');
  const baseBranch = property(property(pull, 'base'), 'ref');
  if (typeof number !== 'number' || !Number.isSafeInteger(number) || number < 1 || typeof baseBranch !== 'string') {
    throw new Error('The event payload has no usable pull request.');
  }
  // Anything but an explicit "false" is treated as private.
  return { number, baseBranch, isPrivate: property(property(payload, 'repository'), 'private') !== false };
}
