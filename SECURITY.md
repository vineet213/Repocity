# Security

## Reporting a vulnerability

Use GitHub's private vulnerability reporting: open the **Security** tab of this repository and choose **Report a vulnerability**. Please do not open a public issue. Include the steps to reproduce and what an attacker would gain.

Maintainers: private reporting must be switched on under **Settings > Advanced Security** for that button to appear.

Fixes are made on the latest version only.

## The site

- Repository content is untrusted. It is rendered as text and never executed.
- A GitHub token is optional. It is kept in memory and sent only to `https://api.github.com`. Raw file requests carry no token.

## The Action

The Action reads a pull request through the GitHub API, builds a dependency map from the default branch of the base repository, and writes a report.

- It never checks out, builds, imports or runs pull request code. Paths and titles are data.
- It needs `contents: read` and `pull-requests: write`, and nothing else.
- Pull request text appears in the report only inside Markdown code, with control and bidirectional characters made visible, so it cannot add links, mentions, HTML or headings.
- It edits a comment only if the comment has the report marker **and** was written by the Action's own account. Posting the marker yourself has no effect.
- Its own account is `github-actions[bot]`, or the owner of a personal token. A custom GitHub App token has another author that the Action cannot look up, so it adds a new comment on each run instead of editing one it is unsure about. Use the default token, or set `comment: false` and publish the `report` output yourself.
- The token is masked in logs and sent only to `https://api.github.com`.

### `pull_request_target`

Pull requests from forks get a read-only token under `pull_request`. The report then goes to the job summary instead of a comment.

`pull_request_target` gives the job a token that can comment, and it also gives access to secrets. **It is safe with RepoCity only because no pull request code is checked out or run.** If you use this event:

- Do not check out the pull request (`ref: ${{ github.event.pull_request.head.sha }}` or similar) in the same job.
- Do not add steps that install dependencies, build or test the change. Put those in a separate `pull_request` workflow.
- Grant only the two permissions above.
- Pin the Action to a full commit SHA.

### Using the `report` output

The report quotes pull request text. It is inert as Markdown, but not as shell. Never write `${{ steps.x.outputs.report }}` inside a `run` script. Pass it through `env` and quote the variable.

### Supported repositories

Public repositories on GitHub.com are supported. For private repositories the Action still checks the change itself, but it cannot say which other files depend on it: source files are downloaded from `raw.githubusercontent.com` without a token, on purpose. Private repositories would need a separate, authenticated download path. GitHub Enterprise Server is refused.
