# RepoCity

RepoCity turns a public GitHub repository into a 3D city you can explore in your browser.

**[Open RepoCity](https://vineet213.github.io/Repocity/)** (no install or sign-in)

![The Express repository as an island city at golden hour](docs/images/golden-hour.jpg)

## Reading the city

| In the city | In the code |
| --- | --- |
| Building | A file |
| Raised block | A folder |
| Bigger building | A bigger file |
| Redder building | Changed more often in recent commits |
| Copper roof | A test |
| Slate roof | Docs or config |

## Try it

1. Open the site and pick a built-in city: [Express](https://vineet213.github.io/Repocity/#/expressjs/express), [Hono](https://vineet213.github.io/Repocity/#/honojs/hono), [Flask](https://vineet213.github.io/Repocity/#/pallets/flask), [Rich](https://vineet213.github.io/Repocity/#/textualize/rich) or [Vue](https://vineet213.github.io/Repocity/#/vuejs/core).
2. Click a building to see what the file imports and which files depend on it.
3. Take the tour to find the entry points and the most used files.
4. Open your own repository: search by name, or paste `owner/name` or its URL.

You can also paste a pull request URL to see the files it changes and the files that depend on them. Built-in cities can replay their growth:

![Express growing from 2009 to 2026](docs/images/watch-it-grow.gif)

| Pull request view | Night |
| --- | --- |
| ![A pull request with changed and dependent files highlighted](docs/images/pull-request.jpg) | ![The same city at night](docs/images/night.jpg) |

## Get a report on every pull request

The GitHub Action comments on each pull request with the files that depend on the change, whether tests changed, and what to look at more closely.

Save this as `.github/workflows/repocity.yml` in your repository:

```yaml
name: RepoCity
on:
  pull_request:
    types: [opened, synchronize, reopened, edited, ready_for_review]

permissions:
  contents: read
  pull-requests: write

jobs:
  report:
    runs-on: ubuntu-latest
    steps:
      - uses: vineet213/Repocity@v0.2.0
        with:
          city-url: https://vineet213.github.io/Repocity/
```

It works on public repositories and never runs code from the pull request. For pull requests from forks, the report goes to the job summary instead of a comment. All the options are in [action.yml](action.yml).

## Add a badge

[![View as a city](public/badge.svg)](https://vineet213.github.io/Repocity/#/vineet213/Repocity)

Replace `OWNER/NAME` with your repository:

```md
[![View as a city](https://vineet213.github.io/Repocity/badge.svg)](https://vineet213.github.io/Repocity/#/OWNER/NAME)
```

## Good to know

- **Languages:** imports are read for JavaScript, TypeScript and Python. Other files appear as buildings without connections.
- **Large repositories:** a city shows up to 2,500 files, and reads imports from up to 400 of them when loaded live.
- **GitHub's limit:** without a token you can load about ten repositories an hour. Adding a GitHub token raises that.
- **Pull requests:** dependent files are worked out from the default branch, so they can be slightly off for other base branches.
- **Privacy:** there is no server and no tracking. Your GitHub token goes only to GitHub and is forgotten when you reload. Recent searches, opened cities and a few settings stay in your browser.
- **AI explanations:** off by default. If you add an Anthropic key, the file you ask about is sent to Anthropic when you press the button.

## Run it locally

You need Node.js 22 or later.

```sh
git clone https://github.com/vineet213/Repocity.git
cd Repocity
npm ci
npm run dev
```

Run `npm run check` before opening a pull request. [CONTRIBUTING.md](CONTRIBUTING.md) has the rest.

More detail: [how it works](docs/ARCHITECTURE.md), [accuracy and speed](docs/BENCHMARKS.md), [security](SECURITY.md).

## Credits

Inspired by [CodeCity](https://wettel.github.io/codecity.html), Richard Wettel's project from the 2000s.

[MIT licence](LICENSE)
