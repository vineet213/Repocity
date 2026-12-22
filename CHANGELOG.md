# Changelog

## 0.2.0

- Search GitHub by name or account, with your last three searches kept in your browser
- Welcome for first-time visitors
- Loading screen while a city is built
- Repositories opened in the last day load again without using the GitHub API
- A way back from a file to the tour, the search or the file before it
- Smaller islands for small repositories
- Layout fixes for phones, the cards on the left and the tour buttons
- Without a token, the site and the Action read at most 8 recent commits instead of 15, and fewer as the request limit runs down

## 0.1.0

First release.

- 3D city for any public GitHub repository, with five built in
- File details, search, guided tour and history replay
- Pull request view with changed and dependent files
- Time dial from morning to night
- Picture export and links to a single file
- GitHub Action that reports on pull requests
- "View as a city" badge for any README

### Releasing

1. Update the version in `package.json` and this file.
2. Run `npm run check`, `npm run test:e2e` and `npm run build:action`, then commit.
3. Tag the commit, for example `v0.1.0`, and push the tag.

Action users should pin to a tag or a full commit SHA.
