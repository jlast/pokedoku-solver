import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { getRemoteUserDex, getRemoteUserPuzzles, type UserDexPayload, type UserPuzzlePayload } from "@pokedoku-helper/user-api-client";
import { trackEvent } from "../../../../lib/browser/analytics";
import { formatDate } from "../../../../lib/shared/utils";
import { getCategoryOptionSlug, type Pokemon } from "@pokedoku-helper/shared-types";
import { CategoryBadgeLink } from "../components/shared/CategoryBadgeLink";
import { DateChip } from "../components/shared/DateChip";
import { parseCategoryId } from "../components/puzzle-stats/categoryUtils";
import { SectionCard } from "../components/shared/SectionCard";
import { ActionButton } from "../components/shared/ActionButton";
import { DifficultyBadge } from "../components/today-board-suggestions/DifficultyBadge";
import type { ArchiveLoadState, ArchivePuzzle } from "../../lib/puzzleArchive";
import { fetchPuzzleArchiveItems, getPuzzleArchiveHref, INCOMPLETE_ARCHIVE_HASH, isBonusPuzzle, isIncompleteArchiveLocation } from "../../lib/puzzleArchive";
import { getSessionUserProfile, getValidSessionIdToken } from "../../lib/cognitoAuth";
import { getApiBaseUrl, saveCaughtPokemonPayload } from "../lib/pokedexSettings";
import { createBoardUserDexActions } from "../lib/boardUserDex";
import { getUnownedPokemon } from "../lib/pokemonGrid";
import { buildPersonalizedRemainingGroupScoreMap } from "../lib/todayBoard";
import { countIncompletePuzzleFields, countPossiblePokedexEntries, getArchiveItemsForView, getHistoricArchiveResultsState, getRecentArchiveItems, showInIncompleteOverview } from "../lib/historicPuzzles";
import { IncompletePuzzleBoardCard } from "../components/IncompletePuzzleBoardCard";

type PuzzleFilter = "all" | "regular" | "bonus";
type ClientView = { isLoggedIn: boolean; incompleteOnly: boolean };
const EMPTY_ARCHIVE: ArchivePuzzle[] = [];
const INITIAL_VISIBLE_COUNT = 24;
const VISIBLE_COUNT_STEP = 24;

function toBadgeCategory(category: string): string {
  if (category === "type") return "types";
  if (category === "region") return "regions";
  return category;
}

function getCategoryHref(category: string, value: string): string | null {
  const normalizedCategory = toBadgeCategory(category);
  if (!["types", "regions", "evolution", "category", "move", "ability"].includes(normalizedCategory)) {
    return null;
  }

  return `/tools/category/${getCategoryOptionSlug(normalizedCategory, value)}/`;
}

function getPuzzleLabel(puzzle: ArchivePuzzle): string {
  return isBonusPuzzle(puzzle) ? "Bonus puzzle" : "Daily puzzle";
}

function getSearchText(puzzle: ArchivePuzzle): string {
  const constraintLabels = [...puzzle.rowConstraints, ...puzzle.colConstraints].map((constraint) => constraint.value.toLowerCase());
  const featuredPickLabel = puzzle.featuredPick?.name?.toLowerCase() ?? "";
  return [puzzle.date, getPuzzleLabel(puzzle).toLowerCase(), featuredPickLabel, ...constraintLabels].join(" ");
}

function getResultSummary(filteredCount: number, totalCount: number, hasActiveFilters: boolean): string {
  if (!hasActiveFilters) {
    return `${totalCount} ${totalCount === 1 ? "board" : "boards"}`;
  }

  return `Showing ${filteredCount} of ${totalCount} boards`;
}

export function HistoricAnswersPageClient() {
  const [clientView, setClientView] = useState<ClientView | null>(null);
  const isLoggedIn = clientView?.isLoggedIn ?? false;
  const incompleteOnly = clientView?.incompleteOnly ?? false;
  const [archive, setArchive] = useState<ArchiveLoadState>({ status: "loading" });
  const [archiveAttempt, setArchiveAttempt] = useState(0);
  const [progressStatus, setProgressStatus] = useState<ArchiveLoadState["status"]>("loading");
  const items = archive.status === "ready" ? archive.items : EMPTY_ARCHIVE;
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<PuzzleFilter>("all");
  const [savedPuzzles, setSavedPuzzles] = useState<Map<string, UserPuzzlePayload>>(() => new Map());
  const [pokemon, setPokemon] = useState<Pokemon[]>([]);
  const [userDex, setUserDexState] = useState<UserDexPayload | null>();
  const [{ setUserDex, updateUserDex }] = useState(() => createBoardUserDexActions(async (nextUserDex) => {
    const token = await getValidSessionIdToken();
    const apiBaseUrl = getApiBaseUrl();
    return token && apiBaseUrl ? saveCaughtPokemonPayload(token, apiBaseUrl, nextUserDex) : false;
  }, setUserDexState));
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_COUNT);
  const deferredQuery = useDeferredValue(query);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  function updateQuery(nextQuery: string): void {
    setQuery(nextQuery);
    setVisibleCount(INITIAL_VISIBLE_COUNT);
  }

  function updateFilter(nextFilter: PuzzleFilter): void {
    setFilter(nextFilter);
    setVisibleCount(INITIAL_VISIBLE_COUNT);
  }

  function toggleIncomplete(): void {
    if (!clientView) return;

    const nextValue = !incompleteOnly;
    const url = new URL(window.location.href);
    url.searchParams.delete("incomplete");
    if (nextValue) url.hash = INCOMPLETE_ARCHIVE_HASH;
    else if (url.hash === INCOMPLETE_ARCHIVE_HASH) url.hash = "";
    window.history.replaceState(window.history.state, "", url);
    setClientView({ ...clientView, incompleteOnly: nextValue });
    setVisibleCount(INITIAL_VISIBLE_COUNT);
    trackEvent('filter_update', { page_name: 'historic_answers', location: 'historic_answers', target: 'incomplete', enabled: nextValue });
  }

  function retryArchive(): void {
    setArchive({ status: "loading" });
    setProgressStatus("loading");
    setArchiveAttempt((current) => current + 1);
  }

  useEffect(() => {
    function syncClientView() {
      let hasSession = false;
      try {
        hasSession = Boolean(getSessionUserProfile());
      } catch {
        // The archive remains accessible when browser storage is unavailable.
      }
      setClientView({
        isLoggedIn: hasSession,
        incompleteOnly: isIncompleteArchiveLocation(window.location),
      });
    }

    syncClientView();
    window.addEventListener("hashchange", syncClientView);
    window.addEventListener("popstate", syncClientView);
    window.addEventListener("pageshow", syncClientView);
    trackEvent('page_view', { page_name: 'historic_answers' });

    return () => {
      window.removeEventListener("hashchange", syncClientView);
      window.removeEventListener("popstate", syncClientView);
      window.removeEventListener("pageshow", syncClientView);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    void fetchPuzzleArchiveItems(import.meta.env.BASE_URL, controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) setArchive({ status: "ready", items });
      })
      .catch(() => {
        if (!controller.signal.aborted) setArchive({ status: "error" });
      });

    return () => controller.abort();
  }, [archiveAttempt]);

  useEffect(() => {
    if (!isLoggedIn) return;

    let active = true;
    void (async () => {
      const token = await getValidSessionIdToken();
      const apiBaseUrl = getApiBaseUrl();
      if (!token || !apiBaseUrl) throw new Error("Could not load puzzle progress");

      const [savedPuzzlesResult, userDexResult, pokemonResult] = await Promise.allSettled([
        getRemoteUserPuzzles({ token, apiBaseUrl }),
        getRemoteUserDex({ token, apiBaseUrl }),
        fetch(`${import.meta.env.BASE_URL}data/pokemon.json`)
          .then((response) => response.ok ? response.json() as Promise<Pokemon[]> : []),
      ]);
      if (!active) return;

      const loadedPokemon = pokemonResult.status === "fulfilled" && Array.isArray(pokemonResult.value)
        ? pokemonResult.value
        : [];
      const loadedDex = userDexResult.status === "fulfilled" ? userDexResult.value : null;
      const loadedPuzzles = savedPuzzlesResult.status === "fulfilled" ? savedPuzzlesResult.value : null;

      setPokemon(loadedPokemon);
      if (loadedDex) setUserDex(loadedDex);
      if (loadedPuzzles) setSavedPuzzles(new Map(loadedPuzzles.map((puzzle) => [puzzle.puzzleKey, puzzle])));
      setProgressStatus(loadedDex && loadedPuzzles && loadedPokemon.length > 0 ? "ready" : "error");
    })().catch(() => {
      if (active) setProgressStatus("error");
    }).finally(() => {
      if (active) setUserDexState((current) => current ?? null);
    });

    return () => {
      active = false;
    };
  }, [archiveAttempt, isLoggedIn, setUserDex]);

  const ownedPokemonKeyIds = useMemo(() => new Set(userDex?.caughtPokemonKeyIds ?? []), [userDex]);
  const remainingPokemon = useMemo(() => getUnownedPokemon(pokemon, ownedPokemonKeyIds), [ownedPokemonKeyIds, pokemon]);
  const remainingGroupScoreByKeyId = useMemo(() => {
    if (!incompleteOnly || progressStatus !== "ready" || remainingPokemon.length === 0) return undefined;
    return buildPersonalizedRemainingGroupScoreMap({ pokemon, remainingPokemon });
  }, [incompleteOnly, pokemon, progressStatus, remainingPokemon]);
  const sharedUserDex = { userDex, updateUserDex, remainingGroupScoreByKeyId };

  const incompleteFieldCounts = useMemo(() => {
    if (progressStatus !== "ready") return new Map<string, number>();
    const now = new Date();
    return new Map(getRecentArchiveItems(items, now).map((puzzle) => [
      puzzle.slug,
      countIncompletePuzzleFields(puzzle, savedPuzzles.get(puzzle.slug), pokemon, ownedPokemonKeyIds, now),
    ]));
  }, [items, ownedPokemonKeyIds, pokemon, progressStatus, savedPuzzles]);

  const filteredItems = useMemo(() => {
    if (items.length === 0) return items;

    const normalizedQuery = deferredQuery.trim().toLowerCase();
    const now = new Date();

    return getArchiveItemsForView(items, incompleteOnly, now).filter((puzzle) => {
      if (incompleteOnly && !showInIncompleteOverview(
        puzzle, incompleteFieldCounts.get(puzzle.slug) ?? 0, isLoggedIn, now,
      )) return false;
      if (filter === "regular" && isBonusPuzzle(puzzle)) return false;
      if (filter === "bonus" && !isBonusPuzzle(puzzle)) return false;
      if (!normalizedQuery) return true;
      return getSearchText(puzzle).includes(normalizedQuery);
    });
  }, [deferredQuery, filter, incompleteFieldCounts, incompleteOnly, isLoggedIn, items]);

  const summary = useMemo(() => {
    const bonusCount = items.filter((item) => isBonusPuzzle(item)).length;
    return {
      total: items.length,
      bonus: bonusCount,
      regular: items.length - bonusCount,
    };
  }, [items]);

  const needsProgress = incompleteOnly && isLoggedIn;
  const isLoadingProgress = !clientView || (needsProgress && progressStatus === "loading");
  const progressError = archive.status === "ready" && needsProgress && progressStatus === "error";
  const resultsState = getHistoricArchiveResultsState(
    progressError ? "error" : archive.status, isLoadingProgress, filteredItems.length,
  );
  const resultsReady = resultsState === "results" || resultsState === "empty";
  const possiblePokedexEntries = useMemo(() => {
    if (!incompleteOnly || !isLoggedIn || !resultsReady) return null;
    return countPossiblePokedexEntries(filteredItems, savedPuzzles, remainingPokemon);
  }, [filteredItems, incompleteOnly, isLoggedIn, remainingPokemon, resultsReady, savedPuzzles]);
  const hasActiveFilters = incompleteOnly || filter !== "all" || query.trim().length > 0;
  const visibleItems = incompleteOnly ? filteredItems : filteredItems.slice(0, visibleCount);
  const hasMoreItems = resultsReady && visibleItems.length < filteredItems.length;
  const countPlaceholder = <span className="inline-block h-5 w-8 rounded bg-[var(--border)]" aria-hidden="true" />;

  useEffect(() => {
    const node = loadMoreRef.current;
    if (!node || !hasMoreItems) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return;
        setVisibleCount((current) => Math.min(current + VISIBLE_COUNT_STEP, filteredItems.length));
      },
      { rootMargin: "400px 0px" },
    );

    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, [filteredItems.length, hasMoreItems]);

  return (
    <>
      {archive.status !== "error" ? (
        <section className="mb-4 grid gap-2 sm:grid-cols-3" aria-hidden={archive.status === "loading"}>
          <article className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-left shadow-[0_10px_22px_rgba(15,23,42,0.05)]">
            <p className="m-0 text-xs uppercase tracking-wide text-[var(--text)]">Historic boards</p>
            <p className="m-0 text-2xl font-bold text-[var(--text-h)]">{archive.status === "ready" ? summary.total : countPlaceholder}</p>
          </article>
          <article className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-left shadow-[0_10px_22px_rgba(15,23,42,0.05)]">
            <p className="m-0 text-xs uppercase tracking-wide text-[var(--text)]">Daily puzzles</p>
            <p className="m-0 text-2xl font-bold text-[var(--text-h)]">{archive.status === "ready" ? summary.regular : countPlaceholder}</p>
          </article>
          <article className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-left shadow-[0_10px_22px_rgba(15,23,42,0.05)]">
            <p className="m-0 text-xs uppercase tracking-wide text-[var(--text)]">Bonus puzzles</p>
            <p className="m-0 text-2xl font-bold text-[var(--text-h)]">{archive.status === "ready" ? summary.bonus : countPlaceholder}</p>
          </article>
        </section>
      ) : null}

      <SectionCard title="Browse the archive" subtitle={incompleteOnly ? "Recent boards with new Pokémon available in open squares." : "Browse all daily and bonus boards. Search by date, category, or featured Pokemon."} className="rounded-2xl p-3.5">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <label className="block flex-1">
            <span className="sr-only">Search historic answers</span>
            <input
              type="search"
              value={query}
              onChange={(event) => updateQuery(event.target.value)}
              placeholder="Search by date, type, region, category, or Pokemon..."
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-sm text-[var(--text-h)] placeholder:text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
            />
          </label>

          <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap lg:justify-end">
            {isLoggedIn ? (
              <button
                type="button"
                aria-pressed={incompleteOnly}
                onClick={toggleIncomplete}
                className={`rounded-xl border border-[var(--border)] px-3 py-2 text-sm ${incompleteOnly ? "bg-slate-700 text-white" : "bg-[var(--bg)] text-[var(--text)]"}`}
              >
                Incomplete
              </button>
            ) : null}
            <div className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--bg)] p-1">
              {([
                ["all", "All"],
                ["regular", "Daily"],
                ["bonus", "Bonus"],
              ] as const).map(([value, label]) => {
                const active = filter === value;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => updateFilter(value)}
                    className={`rounded-lg px-3 py-1 text-sm transition-colors ${active ? "bg-slate-700 text-white" : "text-[var(--text)]"}`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {resultsReady ? (
              <div className="text-sm text-[var(--text)] lg:text-right" aria-live="polite">
                <strong className="text-[var(--text-h)]">
                  {getResultSummary(filteredItems.length, items.length, hasActiveFilters)}
                </strong>
                {possiblePokedexEntries !== null ? (
                  <span className="block">
                    {possiblePokedexEntries} possible Pokédex {possiblePokedexEntries === 1 ? "entry" : "entries"}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </SectionCard>

      {resultsState === "results" && incompleteOnly ? (
        <p className="mb-0 mt-4 text-sm text-[var(--text)]">Select a field to review and confirm a pick.</p>
      ) : null}

      <section className={`mt-4 grid items-start gap-2.5 ${incompleteOnly ? '2xl:grid-cols-2' : 'lg:grid-cols-2 2xl:grid-cols-3'}`}>
        {resultsState === "loading" ? (
          <div className="col-span-full rounded-3xl border border-[var(--border)] bg-[var(--bg)] p-3.5" role="status">
            <p className="m-0 text-sm text-[var(--text)]">
              {archive.status === "loading" ? "Loading historic boards..." : "Loading your puzzle progress..."}
            </p>
          </div>
        ) : null}

        {resultsState === "error" ? (
          <div className="col-span-full rounded-3xl border border-[var(--border)] bg-[var(--bg)] p-3.5">
            <p className="m-0 text-sm text-[var(--text)]" role="alert">
              {progressError ? "Could not load your puzzle progress." : "Could not load historic boards."}
            </p>
            <ActionButton type="button" className="mt-3" onClick={retryArchive}>Try again</ActionButton>
          </div>
        ) : null}

        {resultsState === "results" ? visibleItems.map((puzzle) => {
          const hasSavedPuzzle = Boolean(savedPuzzles.get(puzzle.slug)?.answers.length);
          const incompleteFields = incompleteFieldCounts.get(puzzle.slug) ?? 0;

          if (incompleteOnly) {
            return (
              <IncompletePuzzleBoardCard
                key={puzzle.slug}
                puzzle={puzzle}
                incompleteFields={incompleteFields}
                sharedUserDex={sharedUserDex}
                onPuzzleSaved={(savedPuzzle) => {
                  setSavedPuzzles((current) => new Map(current).set(savedPuzzle.puzzleKey, savedPuzzle));
                }}
              />
            );
          }

          return (
          <article key={puzzle.slug} className={`rounded-[22px] border p-3.5 shadow-[0_10px_22px_rgba(15,23,42,0.05)] ${hasSavedPuzzle ? "border-emerald-300 bg-emerald-50 [html[data-theme='dark']_&]:border-emerald-500/70 [html[data-theme='dark']_&]:bg-emerald-950/20" : "border-[var(--border)] bg-[var(--bg)]"}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <DateChip date={formatDate(puzzle.date)} className="px-2.5 py-1 text-xs" />
                <p className="m-0 mt-1.5 text-sm text-[var(--text)]">{getPuzzleLabel(puzzle)}</p>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 self-start">
                {incompleteFields > 0 ? (
                  <span className="rounded-full border border-[var(--accent-border)] bg-[var(--accent-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-h)]" title={`${incompleteFields} unconfirmed fields have new Pokémon available`}>
                    Incomplete · {incompleteFields} {incompleteFields === 1 ? 'field' : 'fields'}
                  </span>
                ) : null}
                {hasSavedPuzzle ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-200 px-2 py-0.5 text-[11px] font-bold uppercase leading-4 text-emerald-950 [html[data-theme='dark']_&]:border-emerald-500 [html[data-theme='dark']_&]:bg-emerald-900/40 [html[data-theme='dark']_&]:text-emerald-100">
                    <span aria-hidden="true">✓</span>
                    <span>Picks saved</span>
                  </span>
                ) : null}
                {isBonusPuzzle(puzzle) ? (
                  <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold bg-violet-100 text-violet-700 [html[data-theme='dark']_&]:bg-violet-950/40 [html[data-theme='dark']_&]:text-violet-200">
                    Bonus
                  </span>
                ) : null}
                <a
                  href={getPuzzleArchiveHref(puzzle)}
                  aria-label={`View board from ${formatDate(puzzle.date)}`}
                  onClick={() =>
                    trackEvent('content_open', {
                      page_name: 'historic_answers',
                      location: 'historic_answers',
                      source: 'link',
                      target: 'historic_answer',
                      value: puzzle.slug,
                    })
                  }
                  className="inline-flex items-center rounded-lg border border-red-700 bg-red-600 px-2.5 py-1 text-xs font-semibold text-white no-underline transition-colors hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-red-500/50"
                >
                  <svg className="mr-1 h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M5 12h14M13 5l7 7-7 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  View
                </a>
              </div>
            </div>

            <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
              <div className="rounded-xl bg-[var(--code-bg)] px-2.5 py-2">
                <p className="m-0 text-[11px] font-semibold uppercase tracking-wide text-[var(--text)]">Rows</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {puzzle.rowConstraints.map((constraint) => (
                    <CategoryBadgeLink
                      key={`${puzzle.slug}-row-${constraint.category}-${constraint.value}`}
                      parsed={parseCategoryId(`${toBadgeCategory(constraint.category)}:${constraint.value}`)}
                      href={getCategoryHref(constraint.category, constraint.value)}
                      compact
                    />
                  ))}
                </div>
              </div>

              <div className="rounded-xl bg-[var(--code-bg)] px-2.5 py-2">
                <p className="m-0 text-[11px] font-semibold uppercase tracking-wide text-[var(--text)]">Columns</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {puzzle.colConstraints.map((constraint) => (
                    <CategoryBadgeLink
                      key={`${puzzle.slug}-col-${constraint.category}-${constraint.value}`}
                      parsed={parseCategoryId(`${toBadgeCategory(constraint.category)}:${constraint.value}`)}
                      href={getCategoryHref(constraint.category, constraint.value)}
                      compact
                    />
                  ))}
                </div>
              </div>
            </div>

            {puzzle.featuredPick ? (
              <div className="mt-2.5 flex items-center gap-2.5 rounded-xl bg-[var(--code-bg)] px-2.5 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  {puzzle.featuredPick.sprite ? (
                    <img src={puzzle.featuredPick.sprite} alt="" className="h-9 w-9 object-contain" loading="lazy" decoding="async" />
                  ) : (
                    <div className="h-9 w-9 rounded-full bg-[var(--bg)]" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <p className="m-0 truncate text-sm font-semibold text-[var(--text-h)]">{puzzle.featuredPick.name}</p>
                    <p className="m-0 text-[11px] text-[var(--text)]">
                      {puzzle.featuredPick.globalCategoryCombinationCount} combo groups
                    </p>
                  </div>
                </div>
                <div className="ml-auto shrink-0">
                  <DifficultyBadge difficulty={puzzle.featuredPick.dexDifficulty} />
                </div>
              </div>
            ) : null}
          </article>
          );
        }) : null}
      </section>

      {hasMoreItems ? <div ref={loadMoreRef} className="h-8" aria-hidden="true" /> : null}

      {resultsState === "empty" ? (
        <section className="mt-5 rounded-3xl border border-[var(--border)] bg-[var(--bg)] p-8 text-center shadow-[0_12px_28px_rgba(15,23,42,0.06)]" role="status">
          <h2 className="m-0 text-2xl font-bold text-[var(--text-h)]">
            {hasActiveFilters ? "No boards matched" : "No historic boards available"}
          </h2>
          {hasActiveFilters ? (
            <p className="mt-2 mb-0 text-[var(--text)]">Try a different date, category, or filter.</p>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
