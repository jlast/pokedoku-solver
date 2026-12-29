import { describe, expect, it } from 'vitest';
import type { Pokemon } from '@pokedoku-helper/shared-types';
import type { UserPuzzlePayload } from '@pokedoku-helper/user-api-client';
import { INCOMPLETE_ARCHIVE_HASH, isIncompleteArchiveLocation, type ArchivePuzzle } from '../../lib/puzzleArchive';
import {
  countIncompletePuzzleFields,
  getArchiveItemsForView,
  getExpiringArchiveItems,
  getExpiringPuzzlesWithAvailablePicks,
  getHistoricArchiveResultsState,
  getIncompletePuzzleFieldCounts,
  getRecentArchiveItems,
  showInIncompleteOverview,
} from './historicPuzzles';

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

describe('isIncompleteArchiveLocation', () => {
  const archive = 'https://example.com/tools/historic-answers/';

  it('uses the same archive path for the daily shortcut and historic menu', () => {
    const menu = new URL(archive);
    const shortcut = new URL(`${archive}${INCOMPLETE_ARCHIVE_HASH}`);
    expect(shortcut.pathname).toBe(menu.pathname);
    expect(shortcut.search).toBe(menu.search);
    expect(isIncompleteArchiveLocation(shortcut)).toBe(true);
    expect(isIncompleteArchiveLocation(menu)).toBe(false);
  });

  it('still opens incomplete mode from older query links', () => {
    expect(isIncompleteArchiveLocation(new URL(`${archive}?incomplete=1`))).toBe(true);
  });
});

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

describe('getExpiringArchiveItems', () => {
  it('selects only the last eligible date and advances at the Eastern puzzle reset', () => {
    const november27 = { ...puzzle, date: '2026-11-27', slug: '2026-11-27' };
    const november28 = { ...puzzle, date: '2026-11-28', slug: '2026-11-28' };
    const bonus = { ...november28, type: 'BONUS', slug: '2026-11-28-bonus' };
    const boards = [november28, bonus, november27, puzzle];

    expect(getExpiringArchiveItems(boards, new Date('2026-12-28T04:59:00Z'))).toEqual([november27]);
    expect(getExpiringArchiveItems(boards, new Date('2026-12-28T05:00:00Z'))).toEqual([november28, bonus]);
  });
});

describe('getExpiringPuzzlesWithAvailablePicks', () => {
  const now = new Date('2026-12-26T12:00:00Z');
  const savedPuzzles = new Map([[puzzle.slug, savedPuzzle]]);

  it('keeps an expiring board with a shiny available when every regular option is owned', () => {
    expect(countIncompletePuzzleFields(puzzle, savedPuzzle, pokemon, new Set([6, 1000721]), now)).toBe(0);
    expect(getExpiringPuzzlesWithAvailablePicks([puzzle], savedPuzzles, pokemon, [6], now)).toEqual([puzzle]);
  });

  it('includes both expiring boards on a bonus day with available shinies', () => {
    const bonus = { ...puzzle, type: 'BONUS', slug: `${puzzle.date}-bonus` };
    expect(getExpiringPuzzlesWithAvailablePicks([puzzle, bonus], new Map(), pokemon, [6], now)).toEqual([puzzle, bonus]);
  });

  it('skips boards where every option in the open fields is already owned as a shiny', () => {
    expect(getExpiringPuzzlesWithAvailablePicks([puzzle], savedPuzzles, pokemon, [1000721], now)).toEqual([]);
  });

  it('skips boards with every field confirmed', () => {
    const completed = {
      ...savedPuzzle,
      answers: [...savedPuzzle.answers, { row: 0, col: 1, pokemonKeyId: 1000721 }],
    };
    const completedPuzzles = new Map([[puzzle.slug, completed]]);
    expect(getExpiringPuzzlesWithAvailablePicks([puzzle], completedPuzzles, pokemon, [], now)).toEqual([]);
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

  it('keeps boards at the date boundary when they have new picks and hides them once every option is owned', () => {
    const now = new Date('2026-12-27T06:00:00Z');
    const currentBoard = { ...puzzle, date: '2026-12-27', slug: '2026-12-27' };
    const novemberBoard = { ...puzzle, date: '2026-11-27', slug: '2026-11-27' };
    const savedByKey = new Map([[novemberBoard.slug, { ...savedPuzzle, puzzleKey: novemberBoard.slug }]]);
    const recentBoards = getArchiveItemsForView([currentBoard, novemberBoard], true, now);
    const listIncompleteBoards = (owned: Set<number>) => recentBoards.filter((entry) => {
      const fieldsWithNewPokemon = countIncompletePuzzleFields(entry, savedByKey.get(entry.slug), pokemon, owned, now);
      return showInIncompleteOverview(entry, fieldsWithNewPokemon, true, now);
    });

    expect(listIncompleteBoards(new Set([6]))).toEqual([currentBoard, novemberBoard]);
    expect(listIncompleteBoards(new Set([6, 1000721]))).toEqual([]);
  });

  it('does not cap the full archive at 30 boards', () => {
    const archive = Array.from({ length: 60 }, (_, index) => ({ ...oldDaily, slug: `board-${index}` }));
    expect(getArchiveItemsForView(archive, false, now)).toHaveLength(60);
  });

  it('detects an incomplete bonus board using its own saved picks', () => {
    const savedByKey = new Map([[recentBonus.slug, { ...savedPuzzle, puzzleKey: recentBonus.slug }]]);
    const counts = getIncompletePuzzleFieldCounts(
      [puzzle, recentBonus], savedByKey, pokemon, new Set(), new Date('2026-11-27T12:00:00Z'),
    );
    expect(counts.get(puzzle.slug)).toBe(2);
    expect(counts.get(recentBonus.slug)).toBe(1);
  });
});

describe('showInIncompleteOverview', () => {
  it('shows today to a signed-out visitor at the Eastern calendar boundary', () => {
    expect(showInIncompleteOverview(puzzle, 0, false, new Date('2026-11-27T04:59:00Z'))).toBe(true);
    expect(showInIncompleteOverview(puzzle, 0, false, new Date('2026-11-27T05:00:00Z'))).toBe(false);
  });

  it('requires an open field with new picks for signed-in players', () => {
    const now = new Date('2026-11-26T12:00:00Z');
    expect(showInIncompleteOverview(puzzle, 0, true, now)).toBe(false);
    expect(showInIncompleteOverview(puzzle, 1, true, now)).toBe(true);
  });
});

describe('countIncompletePuzzleFields', () => {
  it('keeps already confirmed Pokémon out of the open fields after a prestige', () => {
    const board = { ...puzzle, colConstraints: [puzzle.colConstraints[0], puzzle.colConstraints[0]] };
    const talonflame = { id: 663, name: 'Talonflame', types: ['Fire', 'Flying'] } satisfies Pokemon;

    expect(countIncompletePuzzleFields(board, savedPuzzle, pokemon, new Set())).toBe(0);
    expect(countIncompletePuzzleFields(board, savedPuzzle, [...pokemon, talonflame], new Set())).toBe(1);
  });

  it('counts unconfirmed fields with unowned matching Pokémon for started puzzles', () => {
    expect(countIncompletePuzzleFields(puzzle, savedPuzzle, pokemon, new Set())).toBe(1);
  });

  it('counts each open field once even if they share the same new picks', () => {
    const board = {
      ...puzzle,
      colConstraints: [...puzzle.colConstraints, puzzle.colConstraints[1]],
    };
    const alternateForm = { ...pokemon[1], formId: 2000721 };

    expect(countIncompletePuzzleFields(board, savedPuzzle, pokemon, new Set())).toBe(2);
    expect(countIncompletePuzzleFields(board, savedPuzzle, [...pokemon, alternateForm], new Set())).toBe(2);
  });

  it('excludes owned forms, confirmed fields, and fields without matching candidates', () => {
    expect(countIncompletePuzzleFields(puzzle, savedPuzzle, pokemon, new Set([1000721]))).toBe(0);
    expect(countIncompletePuzzleFields(puzzle, savedPuzzle, [pokemon[0]], new Set())).toBe(0);
    expect(countIncompletePuzzleFields(puzzle, {
      ...savedPuzzle, answers: [...savedPuzzle.answers, { row: 0, col: 1, pokemonKeyId: 1000721 }],
    }, pokemon, new Set())).toBe(0);
  });

  it('does not flag unstarted puzzles or puzzles whose picks were cleared', () => {
    const now = new Date('2026-11-27T12:00:00Z');
    expect(countIncompletePuzzleFields(puzzle, undefined, pokemon, new Set(), now)).toBe(0);
    expect(countIncompletePuzzleFields(puzzle, { ...savedPuzzle, answers: [] }, pokemon, new Set(), now)).toBe(0);
  });

  it('includes both unstarted recent boards on a bonus day when they have new Pokémon', () => {
    const bonusPuzzle = { ...puzzle, type: 'BONUS', bonus: true, slug: `${puzzle.date}-bonus` };
    const now = new Date('2026-11-27T12:00:00Z');
    const boards = getArchiveItemsForView([puzzle, bonusPuzzle], true, now);
    const counts = getIncompletePuzzleFieldCounts(boards, new Map(), pokemon, new Set(), now);
    expect(boards.filter((entry) => showInIncompleteOverview(entry, counts.get(entry.slug) ?? 0, true, now)))
      .toEqual([puzzle, bonusPuzzle]);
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
