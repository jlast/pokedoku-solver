import { describe, expect, it } from 'vitest';
import type { Pokemon } from '@pokedoku-helper/shared-types';
import type { UserPuzzlePayload } from '@pokedoku-helper/user-api-client';
import type { ArchivePuzzle } from '../../lib/puzzleArchive';
import { countIncompletePuzzleFields, getArchiveItemsForView, getHistoricArchiveResultsState, getRecentArchiveItems, showInIncompleteOverview } from './historicPuzzles';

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

describe('getHistoricArchiveResultsState', () => {
  it('reports loading before the archive or incomplete progress has arrived', () => {
    expect(getHistoricArchiveResultsState('loading', false, 0)).toBe('loading');
    expect(getHistoricArchiveResultsState('ready', true, 0)).toBe('loading');
    expect(getHistoricArchiveResultsState('ready', true, 1)).toBe('loading');
  });

  it('reports a failed archive request even if puzzle progress is still loading', () => {
    expect(getHistoricArchiveResultsState('error', true, 0)).toBe('error');
  });

  it('shows an empty state or matches only after the data is ready', () => {
    expect(getHistoricArchiveResultsState('ready', false, 0)).toBe('empty');
    expect(getHistoricArchiveResultsState('ready', false, 1167)).toBe('results');
  });
});

describe('getRecentArchiveItems', () => {
  it('includes today and the previous 30 Eastern calendar days', () => {
    const dates = ['2026-10-26', '2026-10-27', '2026-10-28', '2026-11-26', '2026-11-27'];
    const items = dates.map((date) => ({ ...puzzle, date, slug: date }));
    expect(getRecentArchiveItems(items, new Date('2026-11-27T04:59:00Z')).map((item) => item.date))
      .toEqual(['2026-10-27', '2026-10-28', '2026-11-26']);
    expect(getRecentArchiveItems(items, new Date('2026-11-27T05:00:00Z')).map((item) => item.date))
      .toEqual(['2026-10-28', '2026-11-26', '2026-11-27']);
  });
});

describe('getArchiveItemsForView', () => {
  const oldDaily = { ...puzzle, date: '2026-09-12', slug: '2026-09-12' };
  const oldBonus = { ...oldDaily, type: 'BONUS', bonus: true, slug: '2026-09-12-bonus' };
  const recentBonus = { ...puzzle, type: 'BONUS', bonus: true, slug: `${puzzle.date}-bonus` };
  const items = [puzzle, recentBonus, oldDaily, oldBonus];
  const now = new Date('2026-11-26T12:00:00Z');

  it('keeps older daily and bonus boards in the full archive', () => {
    expect(getArchiveItemsForView(items, false, now)).toEqual(items);
  });

  it('applies the date window only in incomplete mode and retains both boards on the same date', () => {
    expect(getArchiveItemsForView(items, true, now)).toEqual([puzzle, recentBonus]);
  });

  it('keeps the November 27 board visible on December 27 when its open field has only owned picks', () => {
    const now = new Date('2026-12-27T06:00:00Z');
    const currentBoard = { ...puzzle, date: '2026-12-27', slug: '2026-12-27' };
    const novemberBoard = { ...puzzle, date: '2026-11-27', slug: '2026-11-27' };
    const savedByKey = new Map([[novemberBoard.slug, { ...savedPuzzle, puzzleKey: novemberBoard.slug }]]);
    const owned = new Set([6, 1000721]);
    expect(countIncompletePuzzleFields(novemberBoard, savedByKey.get(novemberBoard.slug), pokemon, owned)).toBe(0);

    const visible = getArchiveItemsForView([currentBoard, novemberBoard], true, now)
      .filter((entry) => {
        const saved = savedByKey.get(entry.slug);
        const fieldsWithNewPokemon = countIncompletePuzzleFields(entry, saved, pokemon, owned);
        return showInIncompleteOverview(entry, saved, fieldsWithNewPokemon, now);
      });

    expect(visible).toEqual([currentBoard, novemberBoard]);
  });

  it('does not cap the full archive at 30 boards', () => {
    const archive = Array.from({ length: 60 }, (_, index) => ({ ...oldDaily, slug: `board-${index}` }));
    expect(getArchiveItemsForView(archive, false, now)).toHaveLength(60);
  });

  it('detects an incomplete bonus board using its own saved picks', () => {
    const savedByKey = new Map([[recentBonus.slug, { ...savedPuzzle, puzzleKey: recentBonus.slug }]]);
    expect(countIncompletePuzzleFields(recentBonus, savedByKey.get(recentBonus.slug), pokemon, new Set())).toBe(1);
    expect(countIncompletePuzzleFields(puzzle, savedByKey.get(puzzle.slug), pokemon, new Set())).toBe(0);
  });
});

describe('showInIncompleteOverview', () => {
  it('includes today even without incomplete fields, including bonus boards', () => {
    const now = new Date('2026-11-26T12:00:00Z');
    expect(showInIncompleteOverview(puzzle, undefined, 0, now)).toBe(true);
    expect(showInIncompleteOverview({ ...puzzle, type: 'BONUS', bonus: true }, undefined, 0, now)).toBe(true);
  });

  it('uses Eastern midnight for boards without started progress', () => {
    expect(showInIncompleteOverview(puzzle, undefined, 0, new Date('2026-11-27T04:59:00Z'))).toBe(true);
    expect(showInIncompleteOverview(puzzle, undefined, 0, new Date('2026-11-27T05:00:00Z'))).toBe(false);
    expect(showInIncompleteOverview(puzzle, savedPuzzle, 1, new Date('2026-11-27T05:00:00Z'))).toBe(true);
  });

  it('keeps fully confirmed and cleared daily boards out of the incomplete overview', () => {
    const now = new Date('2026-11-27T12:00:00Z');
    const completed = {
      ...savedPuzzle,
      answers: [...savedPuzzle.answers, { row: 0, col: 1, pokemonKeyId: 1000721 }],
    };
    expect(showInIncompleteOverview(puzzle, completed, 0, now)).toBe(false);
    expect(showInIncompleteOverview(puzzle, { ...savedPuzzle, answers: [] }, 0, now)).toBe(false);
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

  it('includes an unstarted recent bonus board with new Pokémon in the incomplete overview', () => {
    const bonusPuzzle = { ...puzzle, type: 'BONUS', bonus: true, slug: `${puzzle.date}-bonus` };
    const now = new Date('2026-11-27T12:00:00Z');
    const fields = countIncompletePuzzleFields(bonusPuzzle, undefined, pokemon, new Set());
    expect(fields).toBe(2);
    expect(getArchiveItemsForView([puzzle, bonusPuzzle], true, now)
      .filter((entry) => showInIncompleteOverview(entry, undefined,
        countIncompletePuzzleFields(entry, undefined, pokemon, new Set()), now)))
      .toEqual([bonusPuzzle]);
  });

  it('excludes bonus boards when all matching Pokémon are owned or every field is confirmed', () => {
    const bonusPuzzle = { ...puzzle, type: 'BONUS', bonus: true, slug: `${puzzle.date}-bonus` };
    expect(countIncompletePuzzleFields(bonusPuzzle, undefined, pokemon, new Set([6, 1000721]))).toBe(0);
    expect(countIncompletePuzzleFields(bonusPuzzle, {
      ...savedPuzzle, puzzleKey: bonusPuzzle.slug,
      answers: [...savedPuzzle.answers, { row: 0, col: 1, pokemonKeyId: 1000721 }],
    }, pokemon, new Set())).toBe(0);
  });
});
