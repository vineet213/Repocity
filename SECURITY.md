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

### `city-url`

This optional input adds one link to the report. Only a plain https address is accepted; anything else leaves the link out with a workflow warning. The rest of the link comes from the repository name and pull request number, never from pull request text. The Action does not contact the address. Set it in the workflow file or a repository variable, not from pull request data.

### `pull_request_target`

Pull requests from forks get a read-only token under `pull_request`. The report then goes to the job summary instead of a comment.

GitHub [blocks `pull_request_target` by default](https://github.blog/changelog/2026-11-02-pull_request_target-blocked-by-default-december-2/) in public repositories, and we recommend `pull_request` unless you need comments on pull requests from forks.

`pull_request_target` gives the job a token that can comment, and it also gives access to secrets. **It is safe with RepoCity only because no pull request code is checked out or run.** If you allow this event in your repository's Actions policy:

- Do not check out the pull request (`ref: ${{ github.event.pull_request.head.sha }}` or similar) in the same job.
- Do not add steps that install dependencies, build or test the change. Put those in a separate `pull_request` workflow.
- Grant only the two permissions above.
- Pin the Action to a full commit SHA.

### What `fail-on: warn` does and does not enforce

It fails the job when a report has a warning. It reads names and counts, not code, so treat it as a reminder and keep human review for anything that matters.

- **Drafts** are not judged on description, tests, scope or size. A workflow must include `ready_for_review` in its event types, or a pull request opened as a draft is never checked again when it is marked ready:

  ```yaml
  on:
    pull_request:
      types: [opened, synchronize, reopened, edited, ready_for_review]
  ```

- **Very large pull requests** may have more files than can be listed. Only the listed files are checked, the report says so, and the incomplete list is itself a warning, also for drafts. Filler files therefore cannot turn a failing check into a passing one.
- **Reverts** are only excused from a missing description. Tests, scope, size and sensitive paths are checked as usual.
- **Hidden characters** in a file name are always a warning, unless the file is being deleted.
- An author can still satisfy a check on paper, for example by adding a test file that tests nothing, or by editing an unrelated source file next to changed build output.

### Using the `report` output

The report quotes pull request text. It is inert as Markdown, but not as shell. Never write `${{ steps.x.outputs.report }}` inside a `run` script. Pass it through `env` and quote the variable.

### Supported repositories

Public repositories on GitHub.com are supported. For private repositories the Action still checks the change itself, but it cannot say which other files depend on it: source files are downloaded from `raw.githubusercontent.com` without a token, on purpose. Private repositories would need a separate, authenticated download path. GitHub Enterprise Server is refused.
