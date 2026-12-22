# Benchmarks

Written by `scripts/benchmark.ts` on 2026-12-22, with Node v22.24.0 on Intel(R) Xeon(R) Processor @ 2.10GHz, 2 cores.

| Repository | Commit | Files | Source files read | Import edges | Open a snapshot | Analyse the sources |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| expressjs/express | `43fca52` | 216 | 142 of 142 | 154 | 2.4 ms (4.3) | 18.5 ms (34.6) |
| honojs/hono | `602ee77` | 561 | 429 of 429 | 1,095 | 11.4 ms (22.1) | 105.2 ms (124.0) |
| pallets/flask | `49943b5` | 236 | 83 of 83 | 191 | 5.2 ms (6.9) | 28.7 ms (39.9) |
| vuejs/core | `1324592` | 705 | 529 of 529 | 1,837 | 7.9 ms (12.3) | 148.3 ms (154.3) |
| Textualize/rich | `7d14833` | 553 | 212 of 212 | 730 | 2.8 ms (5.3) | 73.3 ms (85.1) |

Times are the median of 5 runs, with the slowest in brackets.

- **Source files** are JavaScript, TypeScript and Python files, the languages whose imports RepoCity reads.
- **Import edges** are pairs of files in the repository where one imports the other. Imports of outside packages are not counted.
- **Open a snapshot** parses and validates the JSON, builds the import graph and lays out the city. It leaves out the download and the drawing.
- **Analyse the sources** reads imports and exports from text already in memory and resolves them to files. It leaves out git and the network.

## Imports compared with other parsers

| Repository | Files compared | Imports found by the other parser | Also found by RepoCity | Found only by RepoCity |
| --- | ---: | ---: | ---: | ---: |
| expressjs/express | 142 | 398 | 398 | 0 |
| honojs/hono | 429 | 1,276 | 1,276 | 0 |
| pallets/flask | 80 | 664 | 664 | 0 |
| vuejs/core | 529 | 2,077 | 2,077 | 0 |
| Textualize/rich | 210 | 1,226 | 1,226 | 0 |

The other parser is TypeScript 6.0.3 for JavaScript and TypeScript, and the `ast` module of Python 3.13.18 for Python.
In JavaScript and TypeScript an import is a distinct module name in a file, whichever syntax loads it. In Python it is a distinct statement, with its names.
Empty files are not compared.

## Limits

- The comparison covers reading import statements. It does not check which file each import was resolved to.
- Imports whose module name is computed at run time are not read by either side.
- The runs share one process, so later ones are faster than a first visit. The slowest run is closer to that.
- These are 5 well-kept repositories, not a random sample. The site reads at most 400 source files of a repository it loads live, so large ones are covered only in part.

## Run it again

Clone each repository with its full history into one folder, named like its file in `public/snapshots`, then:

```sh
npx tsx scripts/benchmark.ts <folder of clones>
```
