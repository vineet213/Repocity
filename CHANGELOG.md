# Changelog

## 0.1.0

First release.

- 3D city for any public GitHub repository, with five built in
- File details, search, guided tour and history replay
- Pull request view with changed and dependent files
- Time dial from morning to night
- Picture export and links to a single file
- GitHub Action that reports on pull requests
- Search GitHub by name
- "View as a city" badge for any README

### Releasing

1. Update the version in `package.json` and this file.
2. Run `npm run check`, `npm run test:e2e` and `npm run build:action`, then commit.
3. Tag the commit, for example `v0.1.0`, and push the tag.

Action users should pin to a tag or a full commit SHA.
