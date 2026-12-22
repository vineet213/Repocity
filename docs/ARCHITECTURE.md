# Architecture

- `src/core`: pure logic, shared by the site, the snapshot script and the Action. No DOM, no React.
- `src/app`: the site. React for the interface, react-three-fiber for the city.
- `action`: the GitHub Action. A thin shell around `src/core`.
- `scripts/snapshot.ts`: turns a local git clone into a `CitySnapshot` JSON file in `public/snapshots`.

## Security rules

1. Repository and pull request content is untrusted. Render it as text, never as HTML. Never execute it.
2. A GitHub token goes only to `https://api.github.com`, in the Authorization header. It is held in memory: never in storage, URLs, logs or errors. Raw file requests carry no token.
3. Every network response is validated before use. Counts, sizes and string lengths are capped.
4. The site ships a strict Content Security Policy with an explicit `connect-src` list.
5. The Action never checks out or runs pull request code, and needs only `contents: read` and `pull-requests: write`.
6. URLs are built from validated parts using `encodeURIComponent` per segment.

## Honesty rules

1. The interface shows coverage: what was sampled, skipped or truncated.
2. Pull request signals describe the change, not the author. RepoCity does not claim to detect AI-written code.
3. Every fact in the tour and explanations points at files.
