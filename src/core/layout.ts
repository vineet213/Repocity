import { baseName, hasReadableImports, isCode, isIncidental } from './files.ts';
import { compareText } from './text.ts';
import type { Building, CityLayout, District, FileNode } from './types.ts';

export const MAX_CITY_FILES = 2500;

/**
 * Above this, chains of folders that hold nothing but one folder are drawn as their last folder.
 * What remains is fewer than two folders per file.
 */
const MAX_DISTRICTS = 2 * MAX_CITY_FILES;

const MAX_CITY_SIZE = 100;
const MIN_CITY_SIZE = 40;
const STREET = 1.1;
const MAX_FOOTPRINT = 12;
const MAX_ASPECT = 1.8;
const MIN_HEIGHT = 0.5;
const MAX_HEIGHT = 22;
/** Images, data and lock files can be huge. They should not tower over the code. */
const MAX_NON_CODE_HEIGHT = 6;

interface Rect { x: number; z: number; width: number; depth: number }
interface Folder { path: string; folders: Map<string, Folder>; files: FileNode[]; weight: number; fileCount: number }
interface Lot { name: string; weight: number; content: Folder | FileNode }

/** Picks the files that make the city: code first, then other files, then generated ones; largest first. */
export function selectCityFiles<T extends { path: string; size: number }>(files: readonly T[], limit = MAX_CITY_FILES): T[] {
  const byPath = (a: T, b: T): number => compareText(a.path, b.path);
  if (files.length <= limit) return [...files].sort(byPath);
  const rank = (path: string): number => {
    if (isIncidental(path)) return 3;
    if (hasReadableImports(path)) return 0;
    return isCode(path) ? 1 : 2;
  };
  return files
    .map((file) => ({ file, rank: rank(file.path) }))
    .sort((a, b) => a.rank - b.rank || b.file.size - a.file.size || byPath(a.file, b.file))
    .slice(0, limit)
    .map(({ file }) => file)
    .sort(byPath);
}

/** A handful of files gets a small island instead of a wide empty one. */
function citySize(fileCount: number): number {
  return Math.min(MAX_CITY_SIZE, Math.max(MIN_CITY_SIZE, 8 + 13 * Math.sqrt(fileCount)));
}

function lotWeight(size: number): number {
  return Math.sqrt(Math.min(Math.max(size, 150), 150_000));
}

function buildingHeight(file: FileNode, scale: number): number {
  const cap = isCode(file.path) && !isIncidental(file.path) ? MAX_HEIGHT : MAX_NON_CODE_HEIGHT;
  return Math.min(cap, Math.max(MIN_HEIGHT, 0.16 * file.size ** 0.42 * scale));
}

function createFolder(path: string): Folder {
  return { path, folders: new Map(), files: [], weight: 0, fileCount: 0 };
}

function buildTree(files: readonly FileNode[]): Folder {
  const root = createFolder('');
  for (const file of files) {
    const weight = lotWeight(file.size);
    let folder = root;
    folder.weight += weight;
    folder.fileCount += 1;
    for (const part of file.path.split('/').slice(0, -1)) {
      let child = folder.folders.get(part);
      if (!child) {
        child = createFolder(folder.path ? `${folder.path}/${part}` : part);
        folder.folders.set(part, child);
      }
      child.weight += weight;
      child.fileCount += 1;
      folder = child;
    }
    folder.files.push(file);
  }
  return root;
}

function countFolders(folder: Folder): number {
  return [...folder.folders.values()].reduce((sum, child) => sum + countFolders(child), 1);
}

function collapseChains(folder: Folder): void {
  for (const [name, child] of folder.folders) {
    let last = child;
    while (last.files.length === 0 && last.folders.size === 1) last = [...last.folders.values()][0] ?? last;
    folder.folders.set(name, last);
    collapseChains(last);
  }
}

function lotsOf(folder: Folder): Lot[] {
  const lots: Lot[] = [
    ...[...folder.folders].map(([name, content]) => ({ name, weight: content.weight, content })),
    ...folder.files.map((content) => ({ name: baseName(content.path), weight: lotWeight(content.size), content })),
  ];
  return lots.sort((a, b) => b.weight - a.weight || compareText(a.name, b.name));
}

/** Worst aspect ratio in a row of lots with the given total, laid along a side of length `side`. */
function worstAspect(largest: number, smallest: number, total: number, side: number): number {
  const thickness = total / side;
  return Math.max(largest / thickness ** 2, thickness ** 2 / smallest);
}

/** Squarified treemap (Bruls, Huizing, van Wijk). Lots must be sorted by descending weight. */
function subdivide(lots: readonly Lot[], area: Rect, visit: (lot: Lot, rect: Rect) => void): void {
  const totalWeight = lots.reduce((sum, lot) => sum + lot.weight, 0);
  const unit = (area.width * area.depth) / totalWeight;
  let { x, z, width, depth } = area;
  let start = 0;
  while (start < lots.length) {
    const side = Math.min(width, depth);
    const largest = (lots[start]?.weight ?? 0) * unit;
    let total = 0;
    let worst = Infinity;
    let end = start;
    for (; end < lots.length; end += 1) {
      const lotArea = (lots[end]?.weight ?? 0) * unit;
      const aspect = worstAspect(largest, lotArea, total + lotArea, side);
      if (aspect > worst) break;
      worst = aspect;
      total += lotArea;
    }

    const alongZ = width >= depth;
    // The last row takes whatever is left, so rounding never leaves a sliver or spills over.
    const thickness = end === lots.length ? (alongZ ? width : depth) : total / side;
    let offset = 0;
    for (const lot of lots.slice(start, end)) {
      const length = ((lot.weight * unit) / total) * side;
      visit(lot, alongZ
        ? { x, z: z + offset, width: thickness, depth: length }
        : { x: x + offset, z, width: length, depth: thickness });
      offset += length;
    }
    if (alongZ) { x += thickness; width -= thickness; }
    else { z += thickness; depth -= thickness; }
    start = end;
  }
}

/** Shrinks a rectangle on all sides, by less when it is already small. */
function inset(rect: Rect, margin: number, maxShare: number): Rect {
  const by = Math.min(margin, Math.min(rect.width, rect.depth) * maxShare);
  return { x: rect.x + by, z: rect.z + by, width: rect.width - 2 * by, depth: rect.depth - 2 * by };
}

function centred(rect: Rect): Rect {
  return { ...rect, x: rect.x + rect.width / 2, z: rect.z + rect.depth / 2 };
}

/** Deterministic squarified treemap: same files in, same city out. */
export function layoutCity(files: readonly FileNode[]): CityLayout {
  const buildings: Building[] = [];
  const districts: District[] = [];
  // Small repositories get wide lots, so they need taller buildings to read as a skyline, and vice versa.
  const heightScale = Math.min(1.5, Math.max(0.65, (150 / Math.max(1, files.length)) ** 0.2));

  const placeBuilding = (file: FileNode, lot: Rect): void => {
    const plot = centred(inset(lot, 0.35, 0.12));
    const shortSide = Math.min(plot.width, plot.depth, MAX_FOOTPRINT);
    buildings.push({
      path: file.path,
      x: plot.x,
      z: plot.z,
      width: Math.min(plot.width, shortSide * MAX_ASPECT),
      depth: Math.min(plot.depth, shortSide * MAX_ASPECT),
      height: buildingHeight(file, heightScale),
    });
  };

  const placeFolder = (folder: Folder, rect: Rect, level: number): void => {
    districts.push({ path: folder.path, ...centred(rect), level, fileCount: folder.fileCount });
    if (folder.fileCount === 0) return;
    const ground = inset(rect, STREET / (1 + level * 0.5), 0.05);
    subdivide(lotsOf(folder), ground, (lot, lotRect) => {
      if ('folders' in lot.content) placeFolder(lot.content, inset(lotRect, STREET / (2 + level), 0.05), level + 1);
      else placeBuilding(lot.content, lotRect);
    });
  };

  const size = citySize(files.length);
  const half = size / 2;
  const root = buildTree(files);
  if (countFolders(root) > MAX_DISTRICTS) collapseChains(root);
  placeFolder(root, { x: -half, z: -half, width: size, depth: size }, 0);
  return { buildings, districts, width: size, depth: size };
}
