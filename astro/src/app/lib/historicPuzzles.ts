import type { Pokemon } from '@pokedoku-helper/shared-types';
import type { UserPuzzlePayload } from '@pokedoku-helper/user-api-client';
import { matchesConstraint } from '../../../../lib/shared/filters';
import { isBonusPuzzle, type ArchivePuzzle } from '../../lib/puzzleArchive';
import { getUnownedPokemon, getPokemonKeyId } from './pokemonGrid';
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

function getArchiveWindowStart(today: string): string {
  const cutoff = new Date(`${today}T00:00:00Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() - 30);
  return cutoff.toISOString().slice(0, 10);
}

export function isTodaysArchivePuzzle(puzzle: Pick<ArchivePuzzle, 'date'>, now = new Date()): boolean {
  return puzzle.date === getPokedokuDate(now);
}

function getConfirmedCells(puzzle: ArchivePuzzle, savedPuzzle: UserPuzzlePayload | undefined): Map<string, number> {
  return new Map((savedPuzzle?.answers ?? [])
    .filter(({ row, col }) => (
      row >= 0 && row < puzzle.rowConstraints.length
      && col >= 0 && col < puzzle.colConstraints.length
    ))
    .map(({ row, col, pokemonKeyId }) => [`${row}-${col}`, pokemonKeyId] as const));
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
  const firstDate = getArchiveWindowStart(today);
  return items.filter((puzzle) => puzzle.date >= firstDate && puzzle.date <= today);
}

export function getExpiringArchiveItems(items: ArchivePuzzle[], now = new Date()): ArchivePuzzle[] {
  const expiringDate = getArchiveWindowStart(getPokedokuDate(now));
  return items.filter((puzzle) => puzzle.date === expiringDate);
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
  isBonusDay = false,
): number {
  const confirmedCells = getConfirmedCells(puzzle, savedPuzzle);
  if (confirmedCells.size === 0 && !isBonusDay && !isBonusPuzzle(puzzle) && !isTodaysArchivePuzzle(puzzle, now)) return 0;

  const confirmedPokemonKeyIds = new Set(confirmedCells.values());
  const availablePokemon = getUnownedPokemon(pokemon, ownedPokemonKeyIds)
    .filter((entry) => !confirmedPokemonKeyIds.has(getPokemonKeyId(entry)));
  return puzzle.rowConstraints.reduce((total, rowConstraint, row) => (
    total + puzzle.colConstraints.filter((colConstraint, col) => (
      !confirmedCells.has(`${row}-${col}`)
      && availablePokemon.some((entry) => matchesConstraint(entry, rowConstraint) && matchesConstraint(entry, colConstraint))
    )).length
  ), 0);
}

export function getIncompletePuzzleFieldCounts(
  items: ArchivePuzzle[],
  savedPuzzles: ReadonlyMap<string, UserPuzzlePayload>,
  pokemon: Pokemon[],
  ownedPokemonKeyIds: Set<number>,
  now: Date,
): Map<string, number> {
  const bonusDates = new Set(items.filter(isBonusPuzzle).map(({ date }) => date));
  return new Map(items.map((puzzle) => [
    puzzle.slug,
    countIncompletePuzzleFields(puzzle, savedPuzzles.get(puzzle.slug), pokemon, ownedPokemonKeyIds, now, bonusDates.has(puzzle.date)),
  ]));
}

export function getExpiringPuzzlesWithAvailablePicks(
  items: ArchivePuzzle[],
  savedPuzzles: ReadonlyMap<string, UserPuzzlePayload>,
  pokemon: Pokemon[],
  shinyPokemonKeyIds: readonly number[],
  now = new Date(),
): ArchivePuzzle[] {
  // Recording a shiny also records the regular entry for that form.
  const collectedForms = new Set(shinyPokemonKeyIds);
  const expiringItems = getExpiringArchiveItems(items, now);
  const fieldCounts = getIncompletePuzzleFieldCounts(expiringItems, savedPuzzles, pokemon, collectedForms, now);
  return expiringItems.filter(({ slug }) => (fieldCounts.get(slug) ?? 0) > 0);
}
