import type { Pokemon } from '@pokedoku-helper/shared-types';
import type { UserPuzzlePayload } from '@pokedoku-helper/user-api-client';
import { matchesConstraint } from '../../../../lib/shared/filters';
import { isBonusPuzzle, type ArchivePuzzle } from '../../lib/puzzleArchive';
import { getPokemonKeyId } from './pokemonGrid';

function getPokedokuDate(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

export function isTodaysArchivePuzzle(puzzle: Pick<ArchivePuzzle, 'date'>, now = new Date()): boolean {
  return puzzle.date === getPokedokuDate(now);
}

export function showInIncompleteOverview(puzzle: ArchivePuzzle, incompleteFields: number, now = new Date()): boolean {
  return incompleteFields > 0 || isTodaysArchivePuzzle(puzzle, now);
}

export function getRecentArchiveItems(items: ArchivePuzzle[], now = new Date()): ArchivePuzzle[] {
  const today = getPokedokuDate(now);
  const cutoff = new Date(`${today}T00:00:00Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() - 29);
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
  if (!savedPuzzle?.answers.length && !isBonusPuzzle(puzzle)) return 0;

  const confirmedCells = new Set((savedPuzzle?.answers ?? []).map(({ row, col }) => `${row}-${col}`));
  const availablePokemon = pokemon.filter((entry) => !ownedPokemonKeyIds.has(getPokemonKeyId(entry)));
  return puzzle.rowConstraints.reduce((total, rowConstraint, row) => (
    total + puzzle.colConstraints.filter((colConstraint, col) => (
      !confirmedCells.has(`${row}-${col}`)
      && availablePokemon.some((entry) => matchesConstraint(entry, rowConstraint) && matchesConstraint(entry, colConstraint))
    )).length
  ), 0);
}
