import { describe, expect, it } from "vitest";
import { getPuzzleArchiveHref, getRequestedArchiveBoard } from "./puzzleArchive";

describe("historic board links", () => {
  const origin = "https://example.com";
  const path = "/tools/historic-answers/board/";

  it("uses the same document for different dates and for bonus boards", () => {
    const daily = new URL(getPuzzleArchiveHref({ date: "2026-11-27", type: "DAILY" }), origin);
    const bonus = new URL(getPuzzleArchiveHref({ date: "2026-11-29", type: "BONUS" }), origin);

    expect(daily.pathname).toBe(path);
    expect(bonus.pathname).toBe(path);
    expect(daily.search).toBe("");
    expect(bonus.search).toBe("");
    expect(getRequestedArchiveBoard(daily)).toEqual({ date: "2026-11-27", bonus: false });
    expect(getRequestedArchiveBoard(bonus)).toEqual({ date: "2026-11-29", bonus: true });
  });

  it("still opens legacy daily and bonus bookmarks", () => {
    expect(getRequestedArchiveBoard(new URL(`${path}?date=2026-11-27`, origin))).toEqual({
      date: "2026-11-27", bonus: false,
    });
    expect(getRequestedArchiveBoard(new URL(`${path}?date=2026-11-29&bonus=1`, origin))).toEqual({
      date: "2026-11-29", bonus: true,
    });
  });

  it("takes the date and bonus flag from the same part of the link", () => {
    const url = new URL(`${path}?date=2026-11-29&bonus=1#date=2026-11-27`, origin);
    expect(getRequestedArchiveBoard(url)).toEqual({ date: "2026-11-27", bonus: false });
  });

  it("ignores unrelated fragments in legacy links", () => {
    const url = new URL(`${path}?date=2026-11-27#grid`, origin);
    expect(getRequestedArchiveBoard(url)).toEqual({ date: "2026-11-27", bonus: false });
  });
});
