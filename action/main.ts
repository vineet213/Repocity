import { run } from './run.ts';

process.exitCode = await run({
  env: process.env,
  fetch: globalThis.fetch,
  write: (line) => { process.stdout.write(line); },
});
