import type { Pokemon } from '@pokedoku-helper/shared-types';
import type { UserPuzzlePayload } from '@pokedoku-helper/user-api-client';
import { matchesConstraint } from '../../../../lib/shared/filters';
import { isBonusPuzzle, type ArchivePuzzle } from '../../lib/puzzleArchive';
import { getPokemonKeyId, getUnownedPokemon } from './pokemonGrid';
import { getLatestPokedokuRolloverTimestamp } from './userDexSync';

export function getHistoricArchiveResultsState(
  archiveStatus: 'loading' | 'ready' | 'error',
  isLoadingProgress: boolean,
  matchingBoardCount: number,
): 'loading' | 'error' | 'empty' | 'results' {
  if (archiveStatus === 'error') return 'error';
  if (archiveStatus === 'loading' || isLoadingProgress) return 'loading';
  return matchingBoardCount === 0 ? 'empty' : 'results';
}

function getPokedokuDate(now: Date): string {
  return new Date(getLatestPokedokuRolloverTimestamp(now.getTime())).toISOString().slice(0, 10);
}

export function isTodaysArchivePuzzle(puzzle: Pick<ArchivePuzzle, 'date'>, now = new Date()): boolean {
  return puzzle.date === getPokedokuDate(now);
}

function getConfirmedCells(puzzle: ArchivePuzzle, savedPuzzle: UserPuzzlePayload | undefined): Set<string> {
  return new Set((savedPuzzle?.answers ?? [])
    .filter(({ row, col }) => (
      row >= 0 && row < puzzle.rowConstraints.length
      && col >= 0 && col < puzzle.colConstraints.length
    ))
    .map(({ row, col }) => `${row}-${col}`));
}

function getUnconfirmedFields(puzzle: ArchivePuzzle, confirmedCells: ReadonlySet<string>) {
  return puzzle.rowConstraints.flatMap((rowConstraint, row) =>
    puzzle.colConstraints.flatMap((colConstraint, col) =>
      confirmedCells.has(`${row}-${col}`) ? [] : [{ rowConstraint, colConstraint }],
    ),
  );
}

export function showInIncompleteOverview(
  puzzle: ArchivePuzzle,
  fieldsWithNewPokemon: number,
  hasSession: boolean,
  now = new Date(),
): boolean {
  return hasSession ? fieldsWithNewPokemon > 0 : isTodaysArchivePuzzle(puzzle, now);
}

export function getRecentArchiveItems(items: ArchivePuzzle[], now = new Date()): ArchivePuzzle[] {
  const today = getPokedokuDate(now);
  const cutoff = new Date(`${today}T00:00:00Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() - 30);
  const firstDate = cutoff.toISOString().slice(0, 10);
  return items.filter((puzzle) => puzzle.date >= firstDate && puzzle.date <= today);
}

export function getArchiveItemsForView(items: ArchivePuzzle[], incompleteOnly: boolean, now = new Date()): ArchivePuzzle[] {
  return incompleteOnly ? getRecentArchiveItems(items, now) : items;
}

export function countIncompletePuzzleFields(
  puzzle: ArchivePuzzle,
  savedPuzzle: UserPuzzlePayload | undefined,
  pokemon: Pokemon[],
  ownedPokemonKeyIds: Set<number>,
  now = new Date(),
): number {
  const confirmedCells = getConfirmedCells(puzzle, savedPuzzle);
  if (confirmedCells.size === 0 && !isBonusPuzzle(puzzle) && !isTodaysArchivePuzzle(puzzle, now)) return 0;

  const availablePokemon = getUnownedPokemon(pokemon, ownedPokemonKeyIds);
  return getUnconfirmedFields(puzzle, confirmedCells).filter(({ rowConstraint, colConstraint }) =>
    availablePokemon.some((entry) => matchesConstraint(entry, rowConstraint) && matchesConstraint(entry, colConstraint)),
  ).length;
}

export function countPossiblePokedexEntries(
  puzzles: readonly ArchivePuzzle[],
  savedPuzzles: ReadonlyMap<string, UserPuzzlePayload>,
  remainingPokemon: readonly Pokemon[],
): number {
  const openFields = puzzles.flatMap((puzzle) =>
    getUnconfirmedFields(puzzle, getConfirmedCells(puzzle, savedPuzzles.get(puzzle.slug))),
  );
  const possiblePokemon = remainingPokemon.filter((entry) =>
    openFields.some(({ rowConstraint, colConstraint }) =>
      matchesConstraint(entry, rowConstraint) && matchesConstraint(entry, colConstraint),
    ),
  );
  return new Set(possiblePokemon.map(getPokemonKeyId)).size;
}
