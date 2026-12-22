import { baseName } from '../files.ts';

interface Ecosystem {
  lockfiles: readonly string[];
  isManifest: (name: string) => boolean;
}

const named = (...names: string[]) => (name: string): boolean => names.includes(name);

const ECOSYSTEMS: readonly Ecosystem[] = [
  {
    lockfiles: ['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'bun.lockb'],
    isManifest: named('package.json', 'pnpm-workspace.yaml'),
  },
  { lockfiles: ['Cargo.lock'], isManifest: named('Cargo.toml') },
  { lockfiles: ['go.sum', 'go.work.sum'], isManifest: named('go.mod', 'go.work') },
  { lockfiles: ['poetry.lock', 'uv.lock', 'pdm.lock'], isManifest: named('pyproject.toml') },
  { lockfiles: ['Pipfile.lock'], isManifest: named('Pipfile') },
  { lockfiles: ['Gemfile.lock'], isManifest: (name) => name === 'Gemfile' || name.endsWith('.gemspec') },
  { lockfiles: ['composer.lock'], isManifest: named('composer.json') },
  { lockfiles: ['mix.lock'], isManifest: named('mix.exs') },
  { lockfiles: ['pubspec.lock'], isManifest: named('pubspec.yaml') },
  { lockfiles: ['Podfile.lock'], isManifest: named('Podfile') },
  { lockfiles: ['flake.lock'], isManifest: named('flake.nix') },
  {
    lockfiles: ['packages.lock.json'],
    isManifest: (name) => /\.(cs|fs|vb)proj$/.test(name) || name === 'Directory.Packages.props',
  },
  {
    lockfiles: ['gradle.lockfile'],
    isManifest: named('build.gradle', 'build.gradle.kts', 'libs.versions.toml'),
  },
  { lockfiles: ['.terraform.lock.hcl'], isManifest: (name) => name.endsWith('.tf') },
];

/** Manifests with no lockfile convention of their own. */
const OTHER_MANIFESTS = /^(requirements[\w.-]*\.(txt|in)|pom\.xml|setup\.cfg|environment\.ya?ml|deno\.jsonc?)$/;

function ecosystemOfLockfile(path: string): Ecosystem | undefined {
  const name = baseName(path);
  return ECOSYSTEMS.find((ecosystem) => ecosystem.lockfiles.includes(name));
}

export function isLockfile(path: string): boolean {
  return baseName(path) === 'deno.lock' || ecosystemOfLockfile(path) !== undefined;
}

export function isManifest(path: string): boolean {
  const name = baseName(path);
  // Terraform sources declare providers, but they are infrastructure code first.
  if (name.endsWith('.tf')) return false;
  return OTHER_MANIFESTS.test(name) || ECOSYSTEMS.some((ecosystem) => ecosystem.isManifest(name));
}

/**
 * Lockfiles whose manifest is not part of the change. The manifest may sit in
 * any directory, because workspaces share one root lockfile. deno.lock is left
 * out: Deno dependencies can be declared in any source file.
 */
export function lockfilesWithoutManifest(paths: readonly string[]): string[] {
  const names = paths.map(baseName);
  return paths.filter((path) => {
    const ecosystem = ecosystemOfLockfile(path);
    return ecosystem !== undefined && !names.some((name) => ecosystem.isManifest(name));
  });
}
