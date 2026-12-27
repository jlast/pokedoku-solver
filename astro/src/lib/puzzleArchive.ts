import type { Constraint } from "../../../lib/shared/filters";

export const INCOMPLETE_ARCHIVE_HASH = "#incomplete";

export function isIncompleteArchiveLocation(location: Pick<URL, "hash" | "search">): boolean {
  return location.hash === INCOMPLETE_ARCHIVE_HASH || new URLSearchParams(location.search).get("incomplete") === "1";
}

export interface ArchiveFeaturedPick {
  id: number;
  formId?: number;
  name: string;
  sprite?: string;
  dexDifficulty: string;
  dexDifficultyPercentile: number;
  globalCategoryCombinationCount: number;
}

export interface ArchivePuzzle {
  date: string;
  type: string;
  bonus?: boolean;
  size?: number;
  rowConstraints: Constraint[];
  colConstraints: Constraint[];
  featuredPick?: ArchiveFeaturedPick;
  slug: string;
}

export type ArchiveLoadState =
  | { status: "loading" }
  | { status: "ready"; items: ArchivePuzzle[] }
  | { status: "error" };

export interface PuzzleArchiveIndexFile {
  generatedAt: string;
  dateRange: {
    from: string;
    to: string;
  };
  items: ArchivePuzzle[];
}

function isConstraint(value: unknown): value is Constraint {
  return (
    typeof value === "object" &&
    value !== null &&
    "category" in value &&
    "value" in value &&
    typeof (value as Constraint).category === "string" &&
    typeof (value as Constraint).value === "string"
  );
}

export function isArchivePuzzle(value: unknown): value is ArchivePuzzle {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as ArchivePuzzle).date === "string" &&
    typeof (value as ArchivePuzzle).type === "string" &&
    Array.isArray((value as ArchivePuzzle).rowConstraints) &&
    Array.isArray((value as ArchivePuzzle).colConstraints) &&
    (value as ArchivePuzzle).rowConstraints.every(isConstraint) &&
    (value as ArchivePuzzle).colConstraints.every(isConstraint) &&
    typeof (value as ArchivePuzzle).slug === "string"
  );
}

export async function fetchPuzzleArchiveItems(baseUrl: string, signal: AbortSignal): Promise<ArchivePuzzle[]> {
  const response = await fetch(`${baseUrl}data/runtime/puzzle-archive-index.json?t=${Date.now()}`, { signal });
  if (!response.ok) throw new Error("Could not load historic boards");

  const data: unknown = await response.json();
  if (!data || typeof data !== "object" || !("items" in data) || !Array.isArray(data.items)) {
    throw new Error("Invalid puzzle archive");
  }

  const items = data.items.filter(isArchivePuzzle);
  if (data.items.length > 0 && items.length === 0) throw new Error("Invalid puzzle archive");

  return items;
}

export function isBonusPuzzle(puzzle: Pick<ArchivePuzzle, "type" | "bonus">): boolean {
  return puzzle.type === "BONUS" || puzzle.bonus === true;
}

export function getPuzzleArchiveSlug(puzzle: Pick<ArchivePuzzle, "date" | "type" | "bonus">): string {
  return isBonusPuzzle(puzzle) ? `${puzzle.date}-bonus` : puzzle.date;
}

export function getPuzzleArchiveHref(puzzle: Pick<ArchivePuzzle, "date" | "type" | "bonus">): string {
  const params = new URLSearchParams({ date: puzzle.date });
  if (isBonusPuzzle(puzzle)) {
    params.set("bonus", "1");
  }

  return `/tools/historic-answers/board/#${params.toString()}`;
}

export function getRequestedArchiveBoard(location: Pick<URL, "hash" | "search">): { date: string | null; bonus: boolean } {
  const fragment = new URLSearchParams(location.hash.slice(1));
  const params = fragment.has("date") ? fragment : new URLSearchParams(location.search);
  return { date: params.get("date"), bonus: params.get("bonus") === "1" };
}

export function sortArchiveItems(items: ArchivePuzzle[]): ArchivePuzzle[] {
  const dedupedItems = Array.from(
    [...items].reduce((map, item) => {
      if (!map.has(item.slug)) {
        map.set(item.slug, item);
      }
      return map;
    }, new Map<string, ArchivePuzzle>()).values(),
  );

  return dedupedItems.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    if (isBonusPuzzle(a) === isBonusPuzzle(b)) return a.slug.localeCompare(b.slug);
    return isBonusPuzzle(a) ? 1 : -1;
  });
}
