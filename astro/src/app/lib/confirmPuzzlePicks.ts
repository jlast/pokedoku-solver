import type { Pokemon } from '@pokedoku-helper/shared-types';
import type { UserPuzzleAnswerPayload, UserPuzzlePayload } from '@pokedoku-helper/user-api-client';
import { getPokemonKeyId } from './pokemonGrid';

type PuzzleProgress = Pick<UserPuzzlePayload, 'answers' | 'completedAt'>;

export function getUnconfirmedPuzzlePicks(
  cells: (Pokemon | null)[][],
  fallbackCells: (Pokemon | null)[][],
  savedAnswerKeyIds: (number | null)[][],
): UserPuzzleAnswerPayload[] {
  const usedKeyIds = new Set(savedAnswerKeyIds.flat());
  const picks: UserPuzzleAnswerPayload[] = [];

  for (const [row, entries] of cells.entries()) {
    for (const [col, entry] of entries.entries()) {
      if (savedAnswerKeyIds[row][col] !== null) continue;

      const pokemon = entry ?? fallbackCells[row][col];
      if (!pokemon) continue;

      const pokemonKeyId = getPokemonKeyId(pokemon);
      if (usedKeyIds.has(pokemonKeyId)) continue;

      usedKeyIds.add(pokemonKeyId);
      picks.push({ row, col, pokemonKeyId });
    }
  }

  return picks;
}

export async function savePuzzleAndDex({
  previousProgress,
  nextProgress,
  savePuzzle,
  saveDex,
}: {
  previousProgress: PuzzleProgress;
  nextProgress: PuzzleProgress;
  savePuzzle: (progress: PuzzleProgress) => Promise<UserPuzzlePayload | null>;
  saveDex?: () => Promise<boolean>;
}): Promise<{ status: 'failed' } | { status: 'saved' | 'puzzle-only'; puzzle: UserPuzzlePayload }> {
  const puzzle = await savePuzzle(nextProgress).catch(() => null);
  if (!puzzle) return { status: 'failed' };

  if (!saveDex || await saveDex().catch(() => false)) return { status: 'saved', puzzle };

  const restored = await savePuzzle(previousProgress).catch(() => null);
  return restored ? { status: 'failed' } : { status: 'puzzle-only', puzzle };
}
