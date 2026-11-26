import { describe, expect, it } from 'vitest';
import type { Pokemon } from '@pokedoku-helper/shared-types';
import type { UserPuzzlePayload } from '@pokedoku-helper/user-api-client';
import type { ArchivePuzzle } from '../../lib/puzzleArchive';
import { countIncompletePuzzleFields, getRecentArchiveItems } from './historicPuzzles';

const puzzle: ArchivePuzzle = {
  date: '2026-11-26', type: 'DAILY', slug: '2026-11-26',
  rowConstraints: [{ category: 'type', value: 'Fire' }],
  colConstraints: [{ category: 'type', value: 'Flying' }, { category: 'type', value: 'Water' }],
};
const savedPuzzle: UserPuzzlePayload = {
  puzzleKey: puzzle.slug,
  answers: [{ row: 0, col: 0, pokemonKeyId: 6 }],
  completedAt: null,
  updatedAt: '2026-11-26T12:00:00Z',
};
const pokemon: Pokemon[] = [
  { id: 6, name: 'Charizard', types: ['Fire', 'Flying'] },
  { id: 721, formId: 1000721, name: 'Volcanion', types: ['Fire', 'Water'] },
];

describe('getRecentArchiveItems', () => {
  it('includes 30 Eastern calendar days and excludes future dates', () => {
    const dates = ['2026-10-27', '2026-10-28', '2026-11-26', '2026-11-27'];
    const items = dates.map((date) => ({ ...puzzle, date, slug: date }));
    expect(getRecentArchiveItems(items, new Date('2026-11-27T04:59:00Z')).map((item) => item.date))
      .toEqual(['2026-10-28', '2026-11-26']);
    expect(getRecentArchiveItems(items, new Date('2026-11-27T05:00:00Z')).map((item) => item.date))
      .toEqual(['2026-11-26', '2026-11-27']);
  });
});

describe('countIncompletePuzzleFields', () => {
  it('counts unconfirmed fields with unowned matching Pokémon for started puzzles', () => {
    expect(countIncompletePuzzleFields(puzzle, savedPuzzle, pokemon, new Set())).toBe(1);
  });

  it('excludes owned forms, confirmed fields, and fields without matching candidates', () => {
    expect(countIncompletePuzzleFields(puzzle, savedPuzzle, pokemon, new Set([1000721]))).toBe(0);
    expect(countIncompletePuzzleFields(puzzle, savedPuzzle, [pokemon[0]], new Set())).toBe(0);
    expect(countIncompletePuzzleFields(puzzle, {
      ...savedPuzzle, answers: [...savedPuzzle.answers, { row: 0, col: 1, pokemonKeyId: 1000721 }],
    }, pokemon, new Set())).toBe(0);
  });

  it('does not flag unstarted puzzles or puzzles whose picks were cleared', () => {
    expect(countIncompletePuzzleFields(puzzle, undefined, pokemon, new Set())).toBe(0);
    expect(countIncompletePuzzleFields(puzzle, { ...savedPuzzle, answers: [] }, pokemon, new Set())).toBe(0);
  });
});
