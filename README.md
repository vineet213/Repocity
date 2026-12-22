# RepoCity

See any public GitHub repository as a 3D city. Take a tour, watch it grow, and check what a pull request touches before you review it.

**[Open the live city](https://vineet213.github.io/Repocity/)**

![The Express repository as an island city at golden hour](docs/images/golden-hour.jpg)

Each building is a file and each raised block is a folder. Bigger files make bigger buildings, and the redder a building is, the more often it changed in recent commits. Shape and material show the kind of file: copper roofs are tests, slate roofs are docs and config.

## What you can do

- **Open a repository.** Search GitHub by name, or paste `owner/name` or a URL. Five well-known projects are built in and open without using the GitHub API.
- **Click a building** to see what the file exports, what it imports, what imports it, and how many files depend on it.
- **Take the tour.** A few stops show the entry points, the most imported files and the ones that change most. Every statement points at real files.
- **Watch it grow.** Built-in cities rise in the order their files were first added.
- **Open a pull request URL** to light up the files it changes and the files that depend on them.
- **Drag the time dial** from morning to night. After dark, files that change more have more lit windows.
- **Save a picture** of your city, or copy a link to one building.

![Express growing from 2009 to 2026](docs/images/watch-it-grow.gif)

| Pull request view | Night |
| --- | --- |
| ![A pull request with changed and dependent files highlighted](docs/images/pull-request.jpg) | ![The same city at night](docs/images/night.jpg) |

## Add it to your pull requests

The GitHub Action writes one comment per pull request and keeps it updated: which files depend on the change, whether tests changed, and what deserves a closer look. It describes the change, never the author, and it does not claim to detect AI-written code.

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

It never checks out or runs pull request code. It works on public repositories. Pull requests from forks get the report in the job summary, because GitHub gives them a read-only token.

## Add a badge to your README

[![View as a city](public/badge.svg)](https://vineet213.github.io/Repocity/#/vineet213/Repocity)

```md
[![View as a city](https://vineet213.github.io/Repocity/badge.svg)](https://vineet213.github.io/Repocity/#/OWNER/NAME)
```

## How it works

```mermaid
flowchart LR
  A[GitHub API and raw files] --> B[Read imports and exports]
  C[Local git clone] --> B
  B --> D[Dependency graph]
  D --> E[City layout, tour and explanations]
  D --> F[Pull request signals]
  E --> G[Website]
  F --> G
  F --> H[GitHub Action]
```

The engine in `src/core` is plain TypeScript with no dependencies, shared by the site and the Action. The site is React and Three.js, and it has no backend. More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## How accurate is it?

RepoCity reads imports with its own small parsers. On the five built-in repositories, it found every import statement that the TypeScript compiler and Python's `ast` module found: 5,641 of 5,641, with none extra. That checks reading the statements, not which file each one leads to. The method, timings and limits are in [docs/BENCHMARKS.md](docs/BENCHMARKS.md).

## Privacy and security

- A GitHub token is optional. It stays in memory, goes only to `api.github.com`, and is gone when you reload.
- AI explanations are optional and off by default. If you add your own Anthropic key, one file is sent to Anthropic each time you press the button, and never otherwise.
- Repository content is untrusted, so it is shown as text and never run. The site ships a strict Content Security Policy.
- There is no tracking and no server. Your last three searches, the time of day, recently opened cities and whether you have seen the welcome are kept in your browser only.

## Limits

- Imports are read only for JavaScript, TypeScript and Python. Other files still appear as buildings.
- GitHub allows 60 anonymous requests an hour, enough for about ten live repositories, with less commit history for each as it runs down. Repositories you opened in the last day load again without using it. A token raises that.
- A city shows at most 2,500 files, and a live load reads at most 400 source files. The map key says what was left out.
- Watch it grow shows today's files, not deleted ones, and works only for built-in cities.
- Pull request impact uses the default branch, not the exact base commit.

## Run it yourself

```sh
git clone https://github.com/vineet213/Repocity.git
cd Repocity
npm ci
npm run dev
```

You need Node.js 22 or later. `npm run check` runs the types, lint, unit tests and build. To add your own built-in city:

```sh
npm run snapshot -- <path to a full clone> owner/name
```

Contributions are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits

Showing code as a city is an old idea. [CodeCity](https://wettel.github.io/codecity.html) by Richard Wettel was doing it in the 2000s, with classes as buildings and packages as districts. RepoCity adds the tour, the history replay and the pull request view, and runs in the browser.

[MIT licence](LICENSE)
