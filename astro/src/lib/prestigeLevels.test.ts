import { describe, expect, it } from "vitest";
import { getUnlockablePrestigeLevel, PRESTIGE_LEVELS } from "./prestigeLevels";

describe("getUnlockablePrestigeLevel", () => {
  it("returns the next level for a completed Pokédex", () => {
    expect(getUnlockablePrestigeLevel(0, 100, 100)).toBe(PRESTIGE_LEVELS[1]);
    expect(getUnlockablePrestigeLevel(2, 100, 100)).toBe(PRESTIGE_LEVELS[3]);
  });

  it("waits for a nonempty, fully completed Pokédex", () => {
    expect(getUnlockablePrestigeLevel(0, 99, 100)).toBeNull();
    expect(getUnlockablePrestigeLevel(0, 0, 0)).toBeNull();
  });

  it("offers no further level after the final prestige", () => {
    expect(getUnlockablePrestigeLevel(PRESTIGE_LEVELS.length - 1, 100, 100)).toBeNull();
  });
});
