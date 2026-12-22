import { baseName } from '../files.ts';
import { isManifest } from './dependencies.ts';
import { withoutInvisible } from './invisible.ts';
import { kindOf } from './paths.ts';

const AUTH_WORDS = new Set([
  'auth', 'authn', 'authz', 'authentication', 'authorization', 'oauth', 'oauth2', 'oidc', 'saml', 'sso', 'login', 'signin',
  'password', 'passwords', 'permission', 'permissions', 'rbac', 'acl', 'jwt', 'csrf', 'credential', 'credentials',
  'secret', 'secrets',
]);
const CRYPTO_WORDS = new Set([
  'crypto', 'cryptography', 'cipher', 'encrypt', 'encryption', 'decrypt', 'decryption', 'hmac', 'tls', 'ssl', 'keystore',
]);
const EXECUTABLE_BINARY = /\.(exe|dll|so|dylib|jar|node|wasm|bin|msi|deb|rpm|apk)$/i;
const INSTALL_SCRIPT = /^((pre|post)?install(er)?\.(sh|bash|ps1|bat|cmd|[cm]?[jt]s|py)|setup\.(py|sh)|build\.rs)$/i;
const SECRET_FILE = /^(\.env(\..+)?|\.npmrc|\.pypirc|\.netrc|.*\.(pem|key|p12|pfx|keystore|jks))$/i;

/** Whole words only, so "author" and "tokenizer" do not count as "auth" and "token". */
function words(path: string): string[] {
  return path
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/);
}

function isCode(path: string): boolean {
  const kind = kindOf(path);
  return (kind === 'source' || kind === 'support' || kind === 'other') && !/\.(css|scss|less|svg|png|jpe?g|gif|webp)$/i.test(path);
}

const CATEGORIES: readonly { label: string; matches: (path: string) => boolean }[] = [
  {
    label: 'CI workflows or actions',
    matches: (path) =>
      /^\.github\/(workflows|actions)\//.test(path) || /^action\.ya?ml$/.test(baseName(path)) ||
      /^(\.gitlab-ci\.yml|\.circleci\/.+|Jenkinsfile|azure-pipelines\.yml)$/.test(path),
  },
  { label: 'code ownership rules', matches: (path) => /^((\.github|docs)\/)?CODEOWNERS$/.test(path) },
  {
    label: 'install or build hooks',
    matches: (path) => INSTALL_SCRIPT.test(baseName(path)) || /^\.husky\//.test(path),
  },
  {
    label: 'container setup',
    matches: (path) => /^((.+\.)?(Dockerfile|Containerfile)(\..+)?|(docker-)?compose(\..+)?\.ya?ml)$/i.test(baseName(path)),
  },
  { label: 'credential files', matches: (path) => SECRET_FILE.test(baseName(path)) },
  { label: 'executable binaries', matches: (path) => EXECUTABLE_BINARY.test(path) },
  { label: 'authentication or permissions', matches: (path) => isCode(path) && words(path).some((word) => AUTH_WORDS.has(word)) },
  { label: 'cryptography', matches: (path) => isCode(path) && words(path).some((word) => CRYPTO_WORDS.has(word)) },
  { label: 'dependency manifests', matches: isManifest },
];

interface SensitiveMatch { label: string; paths: string[] }

/** Each path is reported once, under the first category it matches. */
export function findSensitive(paths: readonly string[]): SensitiveMatch[] {
  const byLabel = new Map<string, string[]>();
  for (const path of paths) {
    // A hidden character must not keep a path from being recognised.
    const visible = withoutInvisible(path);
    const category = CATEGORIES.find((candidate) => candidate.matches(visible));
    if (!category) continue;
    byLabel.set(category.label, [...(byLabel.get(category.label) ?? []), path]);
  }
  return CATEGORIES.flatMap(({ label }) => {
    const matched = byLabel.get(label);
    return matched ? [{ label, paths: matched }] : [];
  });
}
