import type { Pokemon } from '@pokedoku-helper/shared-types';
import type { UserPuzzlePayload } from '@pokedoku-helper/user-api-client';
import { matchesConstraint } from '../../../../lib/shared/filters';
import { isBonusPuzzle, type ArchivePuzzle } from '../../lib/puzzleArchive';
import { getUnownedPokemon } from './pokemonGrid';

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
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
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

export function showInIncompleteOverview(
  puzzle: ArchivePuzzle,
  savedPuzzle: UserPuzzlePayload | undefined,
  fieldsWithNewPokemon: number,
  now = new Date(),
): boolean {
  if (fieldsWithNewPokemon > 0 || isTodaysArchivePuzzle(puzzle, now)) return true;

  const confirmedFields = getConfirmedCells(puzzle, savedPuzzle).size;
  return confirmedFields > 0 && confirmedFields < puzzle.rowConstraints.length * puzzle.colConstraints.length;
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
): number {
  const confirmedCells = getConfirmedCells(puzzle, savedPuzzle);
  if (confirmedCells.size === 0 && !isBonusPuzzle(puzzle)) return 0;

  const availablePokemon = getUnownedPokemon(pokemon, ownedPokemonKeyIds);
  return puzzle.rowConstraints.reduce((total, rowConstraint, row) => (
    total + puzzle.colConstraints.filter((colConstraint, col) => (
      !confirmedCells.has(`${row}-${col}`)
      && availablePokemon.some((entry) => matchesConstraint(entry, rowConstraint) && matchesConstraint(entry, colConstraint))
    )).length
  ), 0);
}
