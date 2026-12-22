import { describe, expect, it } from 'vitest';
import { layoutCity, MAX_CITY_FILES, selectCityFiles } from '../../src/core/layout.ts';
import type { FileNode } from '../../src/core/types.ts';
import { fileNode, seededRandom } from './helpers.ts';

const EPSILON = 1e-6;
interface Box { path: string; x: number; z: number; width: number; depth: number }

function randomTree(seed: number, count: number): FileNode[] {
  const random = seededRandom(seed);
  const directories = [''];
  return Array.from({ length: count }, (_, index) => {
    if (random() < 0.15) {
      const parent = directories[Math.floor(random() * directories.length)] ?? '';
      directories.push(`${parent}d${directories.length}/`);
    }
    const directory = directories[Math.floor(random() * directories.length)] ?? '';
    const extension = random() < 0.7 ? 'ts' : 'json';
    return fileNode(`${directory}f${index}.${extension}`, { size: Math.floor(Math.exp(random() * 15)) - 1 });
  });
}

function overlap(a: Box, b: Box): boolean {
  return (
    Math.abs(a.x - b.x) < (a.width + b.width) / 2 - EPSILON &&
    Math.abs(a.z - b.z) < (a.depth + b.depth) / 2 - EPSILON
  );
}

function contains(outer: Box, inner: Box): boolean {
  return (
    Math.abs(outer.x - inner.x) <= (outer.width - inner.width) / 2 + EPSILON &&
    Math.abs(outer.z - inner.z) <= (outer.depth - inner.depth) / 2 + EPSILON
  );
}

const parentOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));

function firstOverlap(boxes: readonly Box[]): [string, string] | null {
  for (const [index, a] of boxes.entries()) {
    for (const b of boxes.slice(index + 1)) if (overlap(a, b)) return [a.path, b.path];
  }
  return null;
}

describe('layoutCity', () => {
  const cases = [[1, 1], [2, 2], [3, 7], [4, 40], [5, 200], [6, 200], [7, 900], [8, 3000]] as const;

  it.each(cases)('seed %i with %i files: nothing overlaps and everything stays inside its parent', (seed, count) => {
    const files = randomTree(seed, count);
    const layout = layoutCity(files);
    const districts = new Map(layout.districts.map((district) => [district.path, district]));
    const boxes: Box[] = [...layout.buildings, ...layout.districts.filter(({ path }) => path !== '')];

    expect(layout.buildings.map(({ path }) => path).sort()).toEqual(files.map(({ path }) => path).sort());
    // Siblings are disjoint and children stay inside, so nothing overlaps anywhere in the city.
    for (const { path: directory } of layout.districts) {
      expect(firstOverlap(boxes.filter(({ path }) => parentOf(path) === directory))).toBeNull();
    }
    for (const box of boxes) {
      const parent = districts.get(parentOf(box.path));
      expect(parent !== undefined && contains(parent, box), box.path).toBe(true);
      expect(Math.min(box.width, box.depth), box.path).toBeGreaterThan(0);
    }
    for (const { path, height } of layout.buildings) {
      expect(height, path).toBeGreaterThan(0);
      expect(height, path).toBeLessThanOrEqual(25);
    }
  });

  it('gives the same city for the same files, in any order', () => {
    const files = randomTree(11, 300);
    expect(layoutCity(files)).toEqual(layoutCity(files));

    const byPath = (order: readonly FileNode[]): Map<string, Box> => {
      const { buildings, districts } = layoutCity(order);
      return new Map([...buildings, ...districts].map((box) => [box.path, box]));
    };
    const reversed = byPath([...files].reverse());
    for (const [path, box] of byPath(files)) {
      expect(reversed.get(path)?.x).toBeCloseTo(box.x, 6);
      expect(reversed.get(path)?.z).toBeCloseTo(box.z, 6);
    }
  });

  it('makes larger code files taller, but far less than proportionally', () => {
    const { buildings } = layoutCity([fileNode('small.ts', { size: 1_000 }), fileNode('large.ts', { size: 20_000 })]);
    const heightOf = (path: string): number => buildings.find((building) => building.path === path)?.height ?? 0;
    expect(heightOf('large.ts')).toBeGreaterThan(heightOf('small.ts'));
    expect(heightOf('large.ts')).toBeLessThan(heightOf('small.ts') * 10);
  });

  it('does not let a lock file tower over the code', () => {
    const { buildings } = layoutCity([fileNode('main.ts', { size: 60_000 }), fileNode('package-lock.json', { size: 900_000 })]);
    expect(buildings.toSorted((a, b) => b.height - a.height)[0]?.path).toBe('main.ts');
  });

  it('gives a small repository a smaller island, without shrinking larger ones', () => {
    const sideFor = (count: number): number => layoutCity(randomTree(3, count)).width;
    expect(sideFor(5)).toBeLessThan(sideFor(20));
    expect(sideFor(20)).toBeLessThan(sideFor(200));
    expect(sideFor(200)).toBe(sideFor(2000));
  });

  it('records nesting level and file count for each district', () => {
    const { districts } = layoutCity([fileNode('a/b/x.ts'), fileNode('a/y.ts'), fileNode('z.ts')]);
    expect(districts.map(({ path, level, fileCount }) => [path, level, fileCount])).toEqual([['', 0, 3], ['a', 1, 2], ['a/b', 2, 1]]);
  });

  it('copes with no files and with a very deep path', () => {
    expect(layoutCity([]).buildings).toEqual([]);
    const { buildings, districts } = layoutCity([fileNode(`${'d/'.repeat(63)}x.ts`), fileNode('y.ts')]);
    expect(districts).toHaveLength(64);
    expect(buildings.every(({ width, depth }) => width > 0 && depth > 0)).toBe(true);
  });
});

describe('district count', () => {
  it('joins chains of single folders when there would be too many', () => {
    const files = Array.from({ length: MAX_CITY_FILES }, (_, index) => fileNode(`r${index}/${'a/'.repeat(62)}x.ts`));
    const { buildings, districts } = layoutCity(files);
    expect(buildings).toHaveLength(files.length);
    expect(districts.length).toBeLessThanOrEqual(2 * MAX_CITY_FILES);
    const paths = new Set(districts.map(({ path }) => path));
    expect(buildings.every(({ path }) => paths.has(parentOf(path)))).toBe(true);
  });
});

describe('selectCityFiles', () => {
  it('drops generated and non-code files before source files, and small ones before large ones', () => {
    const files = [
      fileNode('node_modules/x/huge.js', { size: 1e6 }), fileNode('photo.png', { size: 1e6 }),
      fileNode('small.ts', { size: 10 }), fileNode('large.ts', { size: 100 }),
    ];
    expect(selectCityFiles(files, 1).map(({ path }) => path)).toEqual(['large.ts']);
    expect(selectCityFiles(files, 2).map(({ path }) => path)).toEqual(['large.ts', 'small.ts']);
    expect(selectCityFiles(files, 3).map(({ path }) => path)).toEqual(['large.ts', 'photo.png', 'small.ts']);
  });

  it('caps the city size', () => {
    expect(selectCityFiles(randomTree(3, 3000))).toHaveLength(MAX_CITY_FILES);
  });
});
