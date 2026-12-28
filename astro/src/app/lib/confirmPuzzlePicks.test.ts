import type { Pokemon } from '@pokedoku-helper/shared-types';
import type { UserPuzzlePayload } from '@pokedoku-helper/user-api-client';
import { describe, expect, it, vi } from 'vitest';
import { getUnconfirmedPuzzlePicks, savePuzzleAndDex } from './confirmPuzzlePicks';

function pokemon(id: number, formId = id): Pokemon {
  return { id, formId, name: String(id), types: ['Fire'], dexDifficulty: 'Normal', dexDifficultyPercentile: 50 };
}

describe('getUnconfirmedPuzzlePicks', () => {
  it('uses the displayed suggestions and owned fallbacks in open fields', () => {
    const cells = [[pokemon(1), pokemon(2, 1002)], [null, null]];
    const fallbacks = [[null, null], [pokemon(3), null]];
    const savedAnswerKeyIds = [[1, null], [null, null]];

    expect(getUnconfirmedPuzzlePicks(cells, fallbacks, savedAnswerKeyIds)).toEqual([
      { row: 0, col: 1, pokemonKeyId: 1002 },
      { row: 1, col: 0, pokemonKeyId: 3 },
    ]);
  });

  it('skips the same form when it is already confirmed or chosen elsewhere', () => {
    const cells = [[pokemon(1), pokemon(1)], [pokemon(2), pokemon(2)]];
    const fallbacks = [[null, null], [null, null]];
    const savedAnswerKeyIds = [[1, null], [null, null]];

    expect(getUnconfirmedPuzzlePicks(cells, fallbacks, savedAnswerKeyIds)).toEqual([
      { row: 1, col: 0, pokemonKeyId: 2 },
    ]);
  });
});

describe('savePuzzleAndDex', () => {
  const previousProgress = { answers: [{ row: 0, col: 0, pokemonKeyId: 1 }], completedAt: null };
  const nextProgress = { answers: [...previousProgress.answers, { row: 0, col: 1, pokemonKeyId: 2 }], completedAt: null };
  const savedPuzzle: UserPuzzlePayload = { ...nextProgress, puzzleKey: '2026-12-28', updatedAt: null };
  const restoredPuzzle: UserPuzzlePayload = { ...savedPuzzle, ...previousProgress };

  it('confirms owned picks without requiring a Pokédex write', async () => {
    const savePuzzle = vi.fn().mockResolvedValue(savedPuzzle);
    await expect(savePuzzleAndDex({ previousProgress, nextProgress, savePuzzle })).resolves.toEqual({
      status: 'saved', puzzle: savedPuzzle,
    });
    expect(savePuzzle).toHaveBeenCalledOnce();
    expect(savePuzzle).toHaveBeenCalledWith(nextProgress);
  });

  it('keeps the Pokédex untouched when the puzzle save fails', async () => {
    const savePuzzle = vi.fn().mockResolvedValue(null);
    const saveDex = vi.fn();
    await expect(savePuzzleAndDex({ previousProgress, nextProgress, savePuzzle, saveDex })).resolves.toEqual({ status: 'failed' });
    expect(saveDex).not.toHaveBeenCalled();
  });

  it('restores the previous answers when the Pokédex save fails', async () => {
    const savePuzzle = vi.fn().mockResolvedValueOnce(savedPuzzle).mockResolvedValueOnce(restoredPuzzle);
    const saveDex = vi.fn().mockRejectedValue(new Error('Network error'));
    await expect(savePuzzleAndDex({ previousProgress, nextProgress, savePuzzle, saveDex })).resolves.toEqual({ status: 'failed' });
    expect(savePuzzle).toHaveBeenNthCalledWith(1, nextProgress);
    expect(savePuzzle).toHaveBeenNthCalledWith(2, previousProgress);
  });

  it('reports the saved answers when the Pokédex save and the rollback both fail', async () => {
    const savePuzzle = vi.fn().mockResolvedValueOnce(savedPuzzle).mockResolvedValueOnce(null);
    const saveDex = vi.fn().mockResolvedValue(false);
    await expect(savePuzzleAndDex({ previousProgress, nextProgress, savePuzzle, saveDex })).resolves.toEqual({
      status: 'puzzle-only', puzzle: savedPuzzle,
    });
  });
});
