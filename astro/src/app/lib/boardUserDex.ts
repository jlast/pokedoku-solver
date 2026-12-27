import type { UserDexPayload } from '@pokedoku-helper/user-api-client';

export interface SharedBoardUserDex {
  userDex: UserDexPayload | null | undefined;
  remainingGroupScoreByKeyId?: Map<number, number>;
  updateUserDex: (update: (current: UserDexPayload) => UserDexPayload) => Promise<UserDexPayload | null>;
}

export function createBoardUserDexActions(
  saveUserDex: (userDex: UserDexPayload) => Promise<boolean>,
  onUserDexChange: (userDex: UserDexPayload) => void,
) {
  let currentUserDex: UserDexPayload | null = null;
  let pendingUpdate: Promise<UserDexPayload | null> = Promise.resolve(null);

  function setUserDex(userDex: UserDexPayload) {
    currentUserDex = userDex;
    onUserDexChange(userDex);
  }

  const updateUserDex: SharedBoardUserDex['updateUserDex'] = (update) => {
    pendingUpdate = pendingUpdate.then(async () => {
      if (!currentUserDex) return null;

      const nextUserDex = update(currentUserDex);
      if (!await saveUserDex(nextUserDex)) return null;

      setUserDex(nextUserDex);
      return nextUserDex;
    }).catch(() => null);
    return pendingUpdate;
  };

  return { setUserDex, updateUserDex };
}
