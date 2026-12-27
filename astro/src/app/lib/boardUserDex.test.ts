import type { Pokemon } from '@pokedoku-helper/shared-types';
import type { UserDexPayload } from '@pokedoku-helper/user-api-client';
import { describe, expect, it } from 'vitest';
import { createBoardUserDexActions } from './boardUserDex';
import { getUnownedPokemon } from './pokemonGrid';
import { buildSuggestedCells } from './todayBoard';

const emptyUserDex: UserDexPayload = {
  caughtPokemonKeyIds: [],
  shinyPokemonKeyIds: [],
  unlockedPrestigeLevelIndex: 0,
  updatedAt: null,
};

function addOwnedPokemon(pokemonKeyId: number) {
  return (current: UserDexPayload): UserDexPayload => ({
    ...current,
    caughtPokemonKeyIds: [...current.caughtPokemonKeyIds, pokemonKeyId],
  });
}

describe('shared board Pokédex', () => {
  it('updates another board from 50 missing picks to 49 after confirming a Pokémon', async () => {
    const pokemon: Pokemon[] = Array.from({ length: 576 }, (_, index) => ({
      id: index + 1,
      name: `Pokémon ${index + 1}`,
      types: ['Water'],
    }));
    const water = [{ category: 'type', value: 'Water' }];
    let sharedDex = {
      ...emptyUserDex,
      caughtPokemonKeyIds: pokemon.slice(0, 526).map((entry) => entry.id),
    };
    const actions = createBoardUserDexActions(async () => true, (userDex) => {
      sharedDex = userDex;
    });
    actions.setUserDex(sharedDex);

    const siblingBoard = () => {
      const possible = getUnownedPokemon(pokemon, new Set(sharedDex.caughtPokemonKeyIds));
      const { cells } = buildSuggestedCells(possible, water, water);
      return { possible: possible.length, suggested: cells[0][0]?.id };
    };

    const { suggested } = siblingBoard();
    expect(siblingBoard().possible).toBe(50);
    expect(suggested).toBe(527);

    await actions.updateUserDex(addOwnedPokemon(527));

    expect(siblingBoard()).toEqual({ possible: 49, suggested: 528 });
  });

  it('saves overlapping picks from two boards without overwriting the first pick', async () => {
    const saves: number[][] = [];
    const snapshots: number[][] = [];
    const actions = createBoardUserDexActions(async (userDex) => {
      saves.push(userDex.caughtPokemonKeyIds);
      return true;
    }, (userDex) => {
      snapshots.push(userDex.caughtPokemonKeyIds);
    });
    actions.setUserDex(emptyUserDex);

    await Promise.all([
      actions.updateUserDex(addOwnedPokemon(6)),
      actions.updateUserDex(addOwnedPokemon(721)),
    ]);

    expect(saves).toEqual([[6], [6, 721]]);
    expect(snapshots).toEqual([[], [6], [6, 721]]);
  });

  it('uses the last saved dex when a pending save fails', async () => {
    const snapshots: number[][] = [];
    const actions = createBoardUserDexActions(async (userDex) => {
      if (userDex.caughtPokemonKeyIds.includes(6)) throw new Error('Save failed');
      return true;
    }, (userDex) => {
      snapshots.push(userDex.caughtPokemonKeyIds);
    });
    actions.setUserDex(emptyUserDex);

    const [failed, saved] = await Promise.all([
      actions.updateUserDex(addOwnedPokemon(6)),
      actions.updateUserDex(addOwnedPokemon(721)),
    ]);

    expect(failed).toBe(null);
    expect(saved?.caughtPokemonKeyIds).toEqual([721]);
    expect(snapshots).toEqual([[], [721]]);
  });
});
