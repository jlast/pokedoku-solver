import { useEffect, useMemo, useRef, useState } from 'react';
import type { Pokemon } from '@pokedoku-helper/shared-types';
import { getRemoteUserPuzzle, putRemoteUserPuzzle, type UserDexPayload, type UserPuzzleAnswerPayload, type UserPuzzlePayload } from '@pokedoku-helper/user-api-client';
import { trackEvent } from '../../../../lib/browser/analytics';
import { matchesConstraint, type Constraint } from '../../../../lib/shared/filters';
import { getPuzzleArchiveSlug } from '../../lib/puzzleArchive';
import { getUnlockablePrestigeLevel, PRESTIGE_UNLOCK_SECTION_ID } from '../../lib/prestigeLevels';
import { Grid } from '../components/Grid';
import { SuggestionsPanel } from '../components/SuggestionsPanel';
import { TodayBoardSuggestions } from '../components/TodayBoardSuggestions';
import { PokedexFilterPanel } from '../components/PokedexFilterPanel';
import { ConfirmPicksButton } from '../components/ConfirmPicksButton';
import { ExpiringPuzzleLinks } from '../components/ExpiringPuzzleLinks';
import { PokedexPromoCard } from '../components/PokedexPromoCard';
import { PokeballIcon } from '../components/shared/PokeballIcon';
import { ActionButton } from '../components/shared/ActionButton';
import { ActionLink } from '../components/shared/ActionLink';
import { getLoginPageHref, getSessionUserProfile, getValidSessionIdToken } from '../../lib/cognitoAuth';
import {
  getApiBaseUrl,
  loadPokedexSettingsState,
  saveCaughtPokemonPayload,
  saveCollapsePokedexAnswerFiltersPreference,
  saveMyPokedexFilterPreference,
  saveSpoilerModePreference,
} from '../lib/pokedexSettings';
import type { SharedBoardUserDex } from '../lib/boardUserDex';
import { getUnconfirmedPuzzlePicks, savePuzzleAndDex } from '../lib/confirmPuzzlePicks';
import { getPokemonKeyId, getUnownedPokemon } from '../lib/pokemonGrid';
import {
  buildPersonalizedRemainingGroupScoreMap,
  buildFallbackOwnedCells,
  buildSuggestedCells,
  buildTextualSuggestionEntries,
  createEmptyKeyGrid,
  createEmptyPokemonGrid,
} from '../lib/todayBoard';

type RevealState = 'hidden' | 'hint' | 'revealed';

function getCellKey(row: number, col: number): string {
  return `${row}-${col}`;
}

function createInitialRevealStates(size: number): Record<string, RevealState> {
  const states: Record<string, RevealState> = {};

  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      states[getCellKey(row, col)] = 'hidden';
    }
  }

  return states;
}

function createEmptySavedAnswerGrid(size: number): (number | null)[][] {
  return Array.from({ length: size }, () => Array.from({ length: size }, () => null));
}

function toSavedAnswers(savedAnswerKeyIds: (number | null)[][]): UserPuzzleAnswerPayload[] {
  return savedAnswerKeyIds.flatMap((row, rowIndex) =>
    row.flatMap((pokemonKeyId, colIndex) => (
      pokemonKeyId ? [{ row: rowIndex, col: colIndex, pokemonKeyId }] : []
    )),
  );
}

function countSavedAnswers(savedAnswerKeyIds: (number | null)[][]): number {
  return savedAnswerKeyIds.reduce((total, row) => total + row.filter((entry) => entry !== null).length, 0);
}

function overlaySavedAnswers(cells: (Pokemon | null)[][], savedAnswerKeyIds: (number | null)[][], pokemon: Pokemon[]): (Pokemon | null)[][] {
  const pokemonByKeyId = new Map(pokemon.map((entry) => [getPokemonKeyId(entry), entry]));

  return cells.map((row, rowIndex) =>
    row.map((cell, colIndex) => {
      const pokemonKeyId = savedAnswerKeyIds[rowIndex]?.[colIndex] ?? null;
      return pokemonKeyId ? pokemonByKeyId.get(pokemonKeyId) ?? cell : cell;
    }),
  );
}

export interface TodayPuzzle {
  date: string;
  type: string;
  bonus?: boolean;
  size?: number;
  rowConstraints: Constraint[];
  colConstraints: Constraint[];
}

interface GridState {
  cells: (Pokemon | null)[][];
  rowConstraints: (Constraint | null)[];
  colConstraints: (Constraint | null)[];
  selectedCell: [number, number] | null;
}

interface UndoPickConfirmation {
  answerKeyIds: (number | null)[][];
  completedAt: string | null;
  userDex: UserDexPayload | null;
  confirmedCount: number;
}

const TODAY_BOARD_RECOMMENDATION_FAQ = [
  {
    question: 'Why are these not always the highest-difficulty picks?',
    answer:
      'For logged-in users with Suggest new Pokémon enabled, these recommendations are optimized for your remaining Pokedex, not just raw rarity. A lower-difficulty Pokemon can be the better pick if it preserves stronger future coverage across the category combinations you still need.',
  },
  {
    question: 'What makes a pick the best one?',
    answer:
      'We check the valid category-combination groups each remaining Pokemon belongs to using only types, regions, evolution, and categories. Then we look at how many unowned Pokemon are left in each of those groups and prefer answers whose weakest remaining group is still relatively strong.',
  },
  {
    question: 'Does dex difficulty still matter?',
    answer:
      'Yes. Dex difficulty is still used as a tie-breaker when two Pokemon are equally good for your remaining Pokedex coverage. It just is not the main ranking rule in this personalized mode.',
  },
  {
    question: 'Do moves and abilities affect these recommendations?',
    answer:
      'No. This scoring only uses types, regions, evolution, and categories. Moves and abilities are intentionally excluded from the personalized coverage score.',
  },
  {
    question: 'Why can recommendations change after I mark Pokemon as owned?',
    answer:
      'Because your remaining Pokedex changed. As your owned list changes, the system recalculates which category-combination groups are still deep and which ones are getting thin, so a different answer can become the most strategic pick.',
  },
] as const;

export function TodayBoard({
  puzzle,
  showRecommendations = true,
  compact = false,
  highlightSingleNewPick = compact,
  returnToTodayAfterLogin = false,
  showExpiringPuzzleLinks = false,
  showPrestigeLink = false,
  sharedUserDex,
  onPuzzleSaved,
}: {
  puzzle: TodayPuzzle;
  showRecommendations?: boolean;
  compact?: boolean;
  highlightSingleNewPick?: boolean;
  returnToTodayAfterLogin?: boolean;
  showExpiringPuzzleLinks?: boolean;
  showPrestigeLink?: boolean;
  sharedUserDex?: SharedBoardUserDex;
  onPuzzleSaved?: (puzzle: UserPuzzlePayload) => void;
}) {
  const loginHref = getLoginPageHref(returnToTodayAfterLogin);
  const isLoggedIn = typeof window !== 'undefined' && Boolean(getSessionUserProfile());
  const gridSize = puzzle.rowConstraints.length;
  const [pokemon, setPokemon] = useState<Pokemon[]>([]);
  const [loading, setLoading] = useState(true);
  const [grid, setGrid] = useState<GridState>(() => ({
    cells: createEmptyPokemonGrid(gridSize),
    rowConstraints: [...puzzle.rowConstraints],
    colConstraints: [...puzzle.colConstraints],
    selectedCell: null,
  }));
  const [suggestedPokemonKeys, setSuggestedPokemonKeys] = useState<(string | null)[][]>(() => createEmptyKeyGrid(gridSize));
  const [showMissingOnlyPreference, setShowMissingOnly] = useState<boolean>(() => isLoggedIn);
  const [isSavingFilterPreference, setIsSavingFilterPreference] = useState(false);
  const [isSavingSpoilerPreference, setIsSavingSpoilerPreference] = useState(false);
  const [isConfirmingPicks, setIsConfirmingPicks] = useState(false);
  const [isUndoingConfirmation, setIsUndoingConfirmation] = useState(false);
  const [pendingDexWrites, setPendingDexWrites] = useState(0);
  const [localUserDex, setLocalUserDex] = useState<UserDexPayload | null>(null);
  const hasSharedUserDex = Boolean(sharedUserDex);
  const remoteUserDex = sharedUserDex ? sharedUserDex.userDex ?? null : localUserDex;
  const showMissingOnly = hasSharedUserDex ? isLoggedIn : showMissingOnlyPreference;
  const remainingGroupScoreByKeyId = sharedUserDex?.remainingGroupScoreByKeyId;
  const caughtSet = useMemo(() => new Set(remoteUserDex?.caughtPokemonKeyIds ?? []), [remoteUserDex]);
  const [undoConfirmation, setUndoConfirmation] = useState<UndoPickConfirmation | null>(null);
  const [confirmationError, setConfirmationError] = useState<string | null>(null);
  const [isFilterPanelCollapsed, setIsFilterPanelCollapsed] = useState(false);
  const [isSavingFilterPanelCollapsedPreference, setIsSavingFilterPanelCollapsedPreference] = useState(false);
  const [selectedCellAnchorElement, setSelectedCellAnchorElement] = useState<HTMLDivElement | null>(null);
  const [spoilerModeEnabled, setSpoilerModeEnabled] = useState(false);
  const [revealStates, setRevealStates] = useState<Record<string, RevealState>>(() => createInitialRevealStates(gridSize));
  const [savedAnswerKeyIds, setSavedAnswerKeyIds] = useState<(number | null)[][]>(() => createEmptySavedAnswerGrid(gridSize));
  const [savedPuzzleCompletedAt, setSavedPuzzleCompletedAt] = useState<string | null>(null);
  const [loadedPuzzleKey, setLoadedPuzzleKey] = useState<string | null>(null);
  const [puzzleSaveStatus, setPuzzleSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [hasClearedCells, setHasClearedCells] = useState(false);
  const pendingPuzzleSave = useRef<Promise<UserPuzzlePayload | null> | null>(null);
  const bulkPickSaveInProgress = useRef(false);
  const puzzleKey = getPuzzleArchiveSlug(puzzle);
  const savedPicks = useMemo(() => toSavedAnswers(savedAnswerKeyIds), [savedAnswerKeyIds]);
  const savedPokemonKeyIds = useMemo(() => new Set(savedPicks.map(({ pokemonKeyId }) => pokemonKeyId)), [savedPicks]);
  const revealStatesWithSavedPicks = useMemo(() => ({
    ...revealStates,
    ...Object.fromEntries(savedPicks.map(({ row, col }) => [getCellKey(row, col), 'revealed'] as const)),
  }), [revealStates, savedPicks]);

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/pokemon.json`)
      .then((res) => res.json())
      .then((data) => {
        setPokemon(data);
        setLoading(false);
      })
      .catch((err) => {
        console.error('Failed to load Pokemon:', err);
        setLoading(false);
      });
  }, [puzzle.colConstraints, puzzle.rowConstraints]);

  useEffect(() => {
    if (!isLoggedIn) return;

    let isCancelled = false;
    let loadAttempt = 0;
    async function loadPuzzleProgress() {
      const currentAttempt = ++loadAttempt;
      try {
        const token = await getValidSessionIdToken();
        const apiBaseUrl = getApiBaseUrl();
        if (!token || !apiBaseUrl) return;

        const [pokedexSettingsResult, savedPuzzleResult] = await Promise.allSettled([
          loadPokedexSettingsState(token, apiBaseUrl, !hasSharedUserDex),
          getRemoteUserPuzzle({ token, apiBaseUrl, puzzleKey }),
        ]);
        if (isCancelled || currentAttempt !== loadAttempt) return;

        if (pokedexSettingsResult.status === 'fulfilled') {
          const { userDex, myPokedexFilter, spoilerModeEnabled, collapsePokedexAnswerFilters } = pokedexSettingsResult.value;
          if (userDex) {
            setLocalUserDex(userDex);
            setUndoConfirmation(null);
          }
          if (myPokedexFilter !== null) {
            setShowMissingOnly(myPokedexFilter);
          }
          if (spoilerModeEnabled !== null) {
            setSpoilerModeEnabled(spoilerModeEnabled);
          }
          if (collapsePokedexAnswerFilters !== null) {
            setIsFilterPanelCollapsed(collapsePokedexAnswerFilters);
          }
        }

        if (savedPuzzleResult.status === 'fulfilled') {
          const savedPuzzle = savedPuzzleResult.value;
          const nextSavedAnswerKeyIds = createEmptySavedAnswerGrid(gridSize);
          for (const answer of savedPuzzle?.answers ?? []) {
            if (answer.row < gridSize && answer.col < gridSize) {
              nextSavedAnswerKeyIds[answer.row][answer.col] = answer.pokemonKeyId;
            }
          }
          setSavedAnswerKeyIds(nextSavedAnswerKeyIds);
          setSavedPuzzleCompletedAt(savedPuzzle?.completedAt ?? null);
          setPuzzleSaveStatus(savedPuzzle ? 'saved' : 'idle');
          setLoadedPuzzleKey(puzzleKey);
        } else {
          setConfirmationError('Could not load puzzle progress.');
        }
      } catch {
        if (!isCancelled && currentAttempt === loadAttempt) setConfirmationError('Could not load puzzle progress.');
      }
    }

    function recheckPrestigeOnRestore(event: PageTransitionEvent) {
      if (!event.persisted) return;
      setLocalUserDex(null);
      setUndoConfirmation(null);
      void loadPuzzleProgress();
    }

    void loadPuzzleProgress();
    if (showPrestigeLink) window.addEventListener('pageshow', recheckPrestigeOnRestore);

    return () => {
      isCancelled = true;
      if (showPrestigeLink) window.removeEventListener('pageshow', recheckPrestigeOnRestore);
    };
  }, [gridSize, hasSharedUserDex, isLoggedIn, puzzleKey, showPrestigeLink]);

  const pokemonPool = useMemo(() => {
    if (!showMissingOnly) return pokemon;
    if (hasSharedUserDex && !remoteUserDex) return [];
    return getUnownedPokemon(pokemon, caughtSet);
  }, [caughtSet, hasSharedUserDex, pokemon, remoteUserDex, showMissingOnly]);
  const availablePokemonPool = useMemo(
    () => getUnownedPokemon(pokemonPool, savedPokemonKeyIds),
    [pokemonPool, savedPokemonKeyIds],
  );

  const personalizedRemainingGroupScoreByKeyId = useMemo(() => {
    if (!isLoggedIn || !showMissingOnly || pokemon.length === 0 || pokemonPool.length === 0) {
      return undefined;
    }

    return remainingGroupScoreByKeyId ?? buildPersonalizedRemainingGroupScoreMap({
      pokemon,
      remainingPokemon: pokemonPool,
    });
  }, [isLoggedIn, pokemon, pokemonPool, remainingGroupScoreByKeyId, showMissingOnly]);

  useEffect(() => {
    if (pokemon.length === 0) return;

    const { cells, suggestedKeys } = pokemonPool.length > 0
      ? buildSuggestedCells(
        pokemonPool,
        puzzle.rowConstraints,
        puzzle.colConstraints,
        personalizedRemainingGroupScoreByKeyId,
        savedAnswerKeyIds,
      )
      : { cells: createEmptyPokemonGrid(gridSize), suggestedKeys: createEmptyKeyGrid(gridSize) };
    const baseCells = hasClearedCells ? createEmptyPokemonGrid(gridSize) : cells;
    const displayCells = overlaySavedAnswers(baseCells, savedAnswerKeyIds, pokemon);
    const timer = window.setTimeout(() => {
      setSuggestedPokemonKeys(suggestedKeys);
      setGrid((prev) => ({ ...prev, cells: displayCells }));
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [gridSize, hasClearedCells, personalizedRemainingGroupScoreByKeyId, pokemon, pokemonPool, puzzle.colConstraints, puzzle.rowConstraints, savedAnswerKeyIds]);

  function recordSavedPuzzle(savedPuzzle: UserPuzzlePayload) {
    setSavedPuzzleCompletedAt(savedPuzzle.completedAt);
    setPuzzleSaveStatus('saved');
    onPuzzleSaved?.(savedPuzzle);
  }

  async function savePuzzleAnswers(nextSavedAnswerKeyIds: (number | null)[][]) {
    if (!isLoggedIn) return;
    const answers = toSavedAnswers(nextSavedAnswerKeyIds);
    const completedAt = countSavedAnswers(nextSavedAnswerKeyIds) === gridSize * gridSize
      ? savedPuzzleCompletedAt ?? new Date().toISOString()
      : null;
    setPuzzleSaveStatus('saving');

    async function save() {
      const token = await getValidSessionIdToken();
      const apiBaseUrl = getApiBaseUrl();
      if (!token || !apiBaseUrl) return null;
      return putRemoteUserPuzzle({ token, apiBaseUrl, puzzleKey, payload: { answers, completedAt } });
    }

    const previousSave = pendingPuzzleSave.current;
    const request = (previousSave ? previousSave.then(save) : save()).catch(() => null);
    pendingPuzzleSave.current = request;
    const savedPuzzle = await request;
    if (pendingPuzzleSave.current !== request) return;

    pendingPuzzleSave.current = null;
    if (!savedPuzzle) {
      setPuzzleSaveStatus('error');
      return;
    }

    recordSavedPuzzle(savedPuzzle);
  }

  const possiblePokemon = useMemo(() => {
    const result: Pokemon[][][] = Array.from({ length: gridSize }, () =>
      Array.from({ length: gridSize }, () => [] as Pokemon[]),
    );

    for (let row = 0; row < gridSize; row++) {
      for (let col = 0; col < gridSize; col++) {
        if (grid.cells[row][col] !== null) {
          result[row][col] = [grid.cells[row][col]!];
          continue;
        }

        result[row][col] = availablePokemonPool.filter((entry) => {
          if (!matchesConstraint(entry, grid.rowConstraints[row])) return false;
          if (!matchesConstraint(entry, grid.colConstraints[col])) return false;
          return true;
        });
      }
    }

    return result;
  }, [availablePokemonPool, grid, gridSize]);

  const fallbackOwnedCells = useMemo(() => {
    if (!isLoggedIn || !showMissingOnly || caughtSet.size === 0) return createEmptyPokemonGrid(gridSize);

    return buildFallbackOwnedCells({
      pokemon,
      gridCells: grid.cells,
      rowConstraints: grid.rowConstraints,
      colConstraints: grid.colConstraints,
      caughtSet,
      shinyPokemonKeyIds: new Set(remoteUserDex?.shinyPokemonKeyIds ?? []),
    });
  }, [caughtSet, grid.cells, grid.colConstraints, grid.rowConstraints, gridSize, isLoggedIn, pokemon, remoteUserDex, showMissingOnly]);

  const swapOptionCounts = useMemo(() => {
    const result: number[][] = Array.from({ length: gridSize }, () => Array.from({ length: gridSize }, () => 0));

    for (let row = 0; row < gridSize; row++) {
      for (let col = 0; col < gridSize; col++) {
        result[row][col] = availablePokemonPool.filter(
          (entry) => matchesConstraint(entry, grid.rowConstraints[row]) && matchesConstraint(entry, grid.colConstraints[col]),
        ).length;
      }
    }

    return result;
  }, [availablePokemonPool, grid.colConstraints, grid.rowConstraints, gridSize]);

  const totalSwapOptionCounts = useMemo(() => {
    if (hasSharedUserDex) return undefined;

    const result: number[][] = Array.from({ length: gridSize }, () => Array.from({ length: gridSize }, () => 0));
    const availablePokemon = getUnownedPokemon(pokemon, savedPokemonKeyIds);

    for (let row = 0; row < gridSize; row++) {
      for (let col = 0; col < gridSize; col++) {
        result[row][col] = availablePokemon.filter(
          (entry) => matchesConstraint(entry, grid.rowConstraints[row]) && matchesConstraint(entry, grid.colConstraints[col]),
        ).length;
      }
    }

    return result;
  }, [grid.colConstraints, grid.rowConstraints, gridSize, hasSharedUserDex, pokemon, savedPokemonKeyIds]);

  function handleCellClick(row: number, col: number, anchorElement?: HTMLDivElement | null) {
    const cellKey = getCellKey(row, col);
    const revealState = revealStatesWithSavedPicks[cellKey] ?? 'revealed';
    const hasHiddenAnswer = spoilerModeEnabled && revealState !== 'revealed' && Boolean(grid.cells[row][col] ?? fallbackOwnedCells[row][col]);

    setGrid((prev) => ({ ...prev, selectedCell: [row, col] }));
    setSelectedCellAnchorElement(anchorElement ?? null);

    if (hasHiddenAnswer) {
      setRevealStates((prev) => ({
        ...prev,
        [cellKey]: prev[cellKey] === 'hidden' ? 'hint' : 'revealed',
      }));
    }
  }

  function advanceReveal(row: number, col: number) {
    const cellKey = getCellKey(row, col);
    setRevealStates((prev) => ({
      ...prev,
      [cellKey]: prev[cellKey] === 'hidden' ? 'hint' : 'revealed',
    }));
  }

  function handlePokemonSelect(selectedPokemon: Pokemon) {
    if (!grid.selectedCell || bulkPickSaveInProgress.current) return;

    setUndoConfirmation(null);
    setConfirmationError(null);
    const [row, col] = grid.selectedCell;
    const pokemonKeyId = getPokemonKeyId(selectedPokemon);
    const nextSavedAnswerKeyIds = savedAnswerKeyIds.map((currentRow, currentRowIndex) =>
      currentRowIndex === row
        ? currentRow.map((currentValue, currentColIndex) => (currentColIndex === col ? pokemonKeyId : currentValue))
        : currentRow,
    );
    setSavedAnswerKeyIds(nextSavedAnswerKeyIds);
    setGrid((prev) => ({
      ...prev,
      cells: prev.cells.map((currentRow, currentRowIndex) =>
        currentRowIndex === row
          ? currentRow.map((cellValue, currentColIndex) => (currentColIndex === col ? selectedPokemon : cellValue))
          : currentRow,
      ),
      selectedCell: null,
    }));
    void savePuzzleAnswers(nextSavedAnswerKeyIds);
  }

  function clearCells() {
    if (bulkPickSaveInProgress.current) return;
    setUndoConfirmation(null);
    setConfirmationError(null);
    trackEvent('bulk_action', {
      page_name: 'today',
      location: 'grid',
      target: 'clear_all',
    });
    setGrid((prev) => ({
      ...prev,
      cells: createEmptyPokemonGrid(gridSize),
      selectedCell: null,
    }));
    const nextSavedAnswerKeyIds = createEmptySavedAnswerGrid(gridSize);
    setSavedAnswerKeyIds(nextSavedAnswerKeyIds);
    setHasClearedCells(true);
    void savePuzzleAnswers(nextSavedAnswerKeyIds);
  }

  async function saveBulkProgress(
    answerKeyIds: (number | null)[][],
    completedAt: string | null,
    userDex: UserDexPayload | null,
  ) {
    try {
      const token = await getValidSessionIdToken();
      const apiBaseUrl = getApiBaseUrl();
      if (!token || !apiBaseUrl) return 'failed';

      const result = await savePuzzleAndDex({
        previousProgress: { answers: toSavedAnswers(savedAnswerKeyIds), completedAt: savedPuzzleCompletedAt },
        nextProgress: { answers: toSavedAnswers(answerKeyIds), completedAt },
        savePuzzle: (payload) => putRemoteUserPuzzle({ token, apiBaseUrl, puzzleKey, payload }),
        saveDex: userDex ? () => saveCaughtPokemonPayload(token, apiBaseUrl, userDex) : undefined,
      });
      if (result.status !== 'failed') {
        setSavedAnswerKeyIds(answerKeyIds);
        recordSavedPuzzle(result.puzzle);
      }
      if (result.status === 'saved' && userDex) setLocalUserDex(userDex);
      return result.status;
    } catch {
      return 'failed';
    }
  }

  async function confirmPicks(onlyNew: boolean) {
    if (!canSaveBulkPicks || !remoteUserDex || bulkPickSaveInProgress.current || pendingPuzzleSave.current) return;
    const picks = onlyNew ? newPicks : unconfirmedPicks;
    if (picks.length === 0) return;

    const nextAnswers = savedAnswerKeyIds.map((row) => [...row]);
    for (const { row, col, pokemonKeyId } of picks) nextAnswers[row][col] = pokemonKeyId;
    const completedAt = countSavedAnswers(nextAnswers) === gridSize * gridSize
      ? savedPuzzleCompletedAt ?? new Date().toISOString()
      : null;
    const nextCaughtSet = new Set([...caughtSet, ...picks.map(({ pokemonKeyId }) => pokemonKeyId)]);
    const nextDex = nextCaughtSet.size > caughtSet.size
      ? {
        ...remoteUserDex,
        caughtPokemonKeyIds: [...nextCaughtSet].sort((a, b) => a - b),
        updatedAt: new Date().toISOString(),
      }
      : null;

    bulkPickSaveInProgress.current = true;
    setIsConfirmingPicks(true);
    setConfirmationError(null);
    try {
      const outcome = await saveBulkProgress(nextAnswers, completedAt, nextDex);
      if (outcome === 'failed') {
        setConfirmationError('Could not confirm picks. Try again.');
        return;
      }

      setUndoConfirmation({
        answerKeyIds: savedAnswerKeyIds,
        completedAt: savedPuzzleCompletedAt,
        userDex: outcome === 'saved' && nextDex ? remoteUserDex : null,
        confirmedCount: picks.length,
      });
      if (outcome === 'puzzle-only') setConfirmationError('Picks confirmed. Could not update your Pokédex.');
      trackEvent('bulk_action', {
        page_name: 'today',
        location: 'suggestions',
        target: 'confirm_picks',
        value: onlyNew ? 'new' : 'all',
        count: picks.length,
      });
    } finally {
      bulkPickSaveInProgress.current = false;
      setIsConfirmingPicks(false);
    }
  }

  async function undoConfirmedPicks() {
    if (!undoConfirmation || !canSaveBulkPicks || bulkPickSaveInProgress.current || pendingPuzzleSave.current) return;

    bulkPickSaveInProgress.current = true;
    setIsUndoingConfirmation(true);
    setConfirmationError(null);
    try {
      const outcome = await saveBulkProgress(undoConfirmation.answerKeyIds, undoConfirmation.completedAt, undoConfirmation.userDex);
      if (outcome !== 'saved') {
        setConfirmationError(outcome === 'puzzle-only'
          ? 'Picks reopened. Could not undo the Pokédex update.'
          : 'Could not undo the confirmation. Try again.');
        return;
      }

      setUndoConfirmation(null);
      trackEvent('bulk_action', {
        page_name: 'today',
        location: 'suggestions',
        target: 'confirm_picks',
        value: 'undo',
        count: undoConfirmation.confirmedCount,
      });
    } finally {
      bulkPickSaveInProgress.current = false;
      setIsUndoingConfirmation(false);
    }
  }

  async function saveSelectedPokemonDexState(pokemon: Pokemon, options: { owned?: boolean; shiny?: boolean }) {
    if (!remoteUserDex || bulkPickSaveInProgress.current) return;

    const pokemonKeyId = getPokemonKeyId(pokemon);
    function updatedDex(current: UserDexPayload): UserDexPayload {
      const nextCaughtSet = new Set(current.caughtPokemonKeyIds);
      const nextShinySet = new Set(current.shinyPokemonKeyIds);

      if (options.owned === true) {
        nextCaughtSet.add(pokemonKeyId);
      }

      if (options.owned === false) {
        nextCaughtSet.delete(pokemonKeyId);
        nextShinySet.delete(pokemonKeyId);
      }

      if (options.shiny) {
        nextCaughtSet.add(pokemonKeyId);
        nextShinySet.add(pokemonKeyId);
      }

      return {
        ...current,
        caughtPokemonKeyIds: Array.from(nextCaughtSet).sort((a, b) => a - b),
        shinyPokemonKeyIds: Array.from(nextShinySet).sort((a, b) => a - b),
        updatedAt: new Date().toISOString(),
      };
    }

    setUndoConfirmation(null);
    setConfirmationError(null);
    const savedUserDex = sharedUserDex
      ? await sharedUserDex.updateUserDex(updatedDex)
      : await saveLocalUserDex(remoteUserDex, updatedDex(remoteUserDex));

    if (!savedUserDex) return;

    trackEvent('dex_state_update', {
      page_name: 'today',
      location: 'suggestions',
      target: 'pokemon',
      value: pokemon.name,
      pokemon_key_id: pokemonKeyId,
      caught: savedUserDex.caughtPokemonKeyIds.includes(pokemonKeyId),
      shiny: savedUserDex.shinyPokemonKeyIds.includes(pokemonKeyId),
    });
  }

  async function saveLocalUserDex(previous: UserDexPayload, next: UserDexPayload): Promise<UserDexPayload | null> {
    setPendingDexWrites((count) => count + 1);
    setLocalUserDex(next);
    try {
      const token = await getValidSessionIdToken();
      const apiBaseUrl = getApiBaseUrl();
      if (token && apiBaseUrl && await saveCaughtPokemonPayload(token, apiBaseUrl, next)) {
        return next;
      }
    } catch {
      // Restore the last saved Pokédex below.
    } finally {
      setPendingDexWrites((count) => count - 1);
    }

    setLocalUserDex((current) => current === next ? previous : current);
    return null;
  }

  async function markSelectedPokemonOwned(pokemon: Pokemon) {
    await saveSelectedPokemonDexState(pokemon, { owned: !caughtSet.has(getPokemonKeyId(pokemon)) });
  }

  function confirmPokemonPick(pokemon: Pokemon) {
    if (bulkPickSaveInProgress.current) return;
    handlePokemonSelect(pokemon);
    if (isLoggedIn && !caughtSet.has(getPokemonKeyId(pokemon))) {
      void saveSelectedPokemonDexState(pokemon, { owned: true });
    }
  }

  async function markSelectedPokemonShiny(pokemon: Pokemon) {
    await saveSelectedPokemonDexState(pokemon, { shiny: true });
  }

  function redirectToLogin() {
    trackEvent('ui_click', {
      page_name: 'today',
      location: 'suggestions',
      source: 'button',
      target: 'navigate',
      value: 'login/',
    });
    window.location.assign(loginHref);
  }

  const hasGridData = grid.cells.some((row) => row.some((cell) => cell !== null));
  const unconfirmedPicks = getUnconfirmedPuzzlePicks(grid.cells, fallbackOwnedCells, savedAnswerKeyIds);
  const newPicks = unconfirmedPicks.filter(({ pokemonKeyId }) => !caughtSet.has(pokemonKeyId));
  const canSaveBulkPicks = loadedPuzzleKey === puzzleKey && remoteUserDex !== null && pendingDexWrites === 0
    && puzzleSaveStatus !== 'saving' && !isConfirmingPicks && !isUndoingConfirmation;

  async function toggleMyPokedexFilter() {
    const nextValue = !showMissingOnly;
    setShowMissingOnly(nextValue);

    const token = await getValidSessionIdToken();
    const apiBaseUrl = getApiBaseUrl();
    if (!token || !apiBaseUrl) return;

    setIsSavingFilterPreference(true);
    const didSave = await saveMyPokedexFilterPreference(token, apiBaseUrl, nextValue);
    setIsSavingFilterPreference(false);

    if (!didSave) {
      setShowMissingOnly(!nextValue);
    }
  }

  async function toggleSpoilerMode() {
    const nextValue = !spoilerModeEnabled;
    setSpoilerModeEnabled(nextValue);
    trackEvent('toggle_setting', {
      page_name: 'today',
      location: 'suggestions',
      target: 'spoiler_mode',
      enabled: nextValue,
    });

    if (!isLoggedIn) return;

    const token = await getValidSessionIdToken();
    const apiBaseUrl = getApiBaseUrl();
    if (!token || !apiBaseUrl) return;

    setIsSavingSpoilerPreference(true);
    try {
      const didSave = await saveSpoilerModePreference(token, apiBaseUrl, nextValue);
      if (!didSave) {
        setSpoilerModeEnabled(!nextValue);
      }
    } finally {
      setIsSavingSpoilerPreference(false);
    }
  }

  async function toggleFilterPanelCollapsed() {
    const nextValue = !isFilterPanelCollapsed;
    setIsFilterPanelCollapsed(nextValue);

    const token = await getValidSessionIdToken();
    const apiBaseUrl = getApiBaseUrl();
    if (!token || !apiBaseUrl) return;

    setIsSavingFilterPanelCollapsedPreference(true);
    try {
      const didSave = await saveCollapsePokedexAnswerFiltersPreference(token, apiBaseUrl, nextValue);
      if (!didSave) {
        setIsFilterPanelCollapsed(!nextValue);
      }
    } finally {
      setIsSavingFilterPanelCollapsedPreference(false);
    }
  }

  const selectedCellPossible = useMemo(() => {
    if (!grid.selectedCell) return [];
    const [row, col] = grid.selectedCell;
    const currentSavedKeyId = savedAnswerKeyIds[row][col];
    return pokemon.filter((entry) => {
      const keyId = getPokemonKeyId(entry);
      if (keyId !== currentSavedKeyId && savedPokemonKeyIds.has(keyId)) return false;
      return matchesConstraint(entry, grid.rowConstraints[row]) && matchesConstraint(entry, grid.colConstraints[col]);
    });
  }, [grid.colConstraints, grid.rowConstraints, grid.selectedCell, pokemon, savedAnswerKeyIds, savedPokemonKeyIds]);

  const selectedCellDisplayPokemon = useMemo(() => {
    if (!grid.selectedCell) return null;
    const [row, col] = grid.selectedCell;
    return grid.cells[row][col] ?? fallbackOwnedCells[row][col] ?? null;
  }, [fallbackOwnedCells, grid.cells, grid.selectedCell]);

  const selectedCellHasPlacedPokemon = useMemo(() => {
    if (!grid.selectedCell) return false;
    const [row, col] = grid.selectedCell;
    return grid.cells[row][col] !== null;
  }, [grid.cells, grid.selectedCell]);

  const textualSuggestions = useMemo(() => {
    return buildTextualSuggestionEntries({
      gridCells: grid.cells,
      rowConstraints: grid.rowConstraints,
      colConstraints: grid.colConstraints,
      fallbackOwnedCells,
    });
  }, [fallbackOwnedCells, grid.cells, grid.colConstraints, grid.rowConstraints]);

  const canShowSuggestionsPanel = useMemo(() => {
    if (!grid.selectedCell) return false;
    if (!spoilerModeEnabled) return true;
    const [row, col] = grid.selectedCell;
    return (revealStatesWithSavedPicks[getCellKey(row, col)] ?? 'revealed') === 'revealed';
  }, [grid.selectedCell, revealStatesWithSavedPicks, spoilerModeEnabled]);

  const hasSavedAnswers = savedPicks.length > 0;
  const availablePrestige = showPrestigeLink && isLoggedIn && remoteUserDex && pendingDexWrites === 0
    ? getUnlockablePrestigeLevel(remoteUserDex.unlockedPrestigeLevelIndex, caughtSet.size, pokemon.length)
    : null;

  if (loading) {
    return <div className={`${compact ? 'min-h-48' : 'min-h-screen'} p-5 text-center`}><p>Loading Pokemon data...</p></div>;
  }

  if (sharedUserDex && isLoggedIn && !remoteUserDex) {
    return (
      <p className="p-3 text-center text-sm text-[var(--text)]">
        {sharedUserDex.userDex === undefined ? 'Loading your Pokédex…' : 'Could not load your Pokédex.'}
      </p>
    );
  }

  return (
      <div className="flex flex-col items-center">
       {availablePrestige ? (
         <ActionLink
           href={`${import.meta.env.BASE_URL}user/pokedex/#${PRESTIGE_UNLOCK_SECTION_ID}`}
           className="mb-3 min-h-11 no-underline"
           onClick={() => trackEvent('ui_click', { page_name: 'today', location: 'pokedex_filters', source: 'link', target: 'prestige_unlock', value: availablePrestige.id })}
         >
           <PokeballIcon tone={availablePrestige.tone} className="h-5 w-5 shrink-0" />
           Prestige available · {availablePrestige.label}
         </ActionLink>
       ) : null}
       {compact ? null : isLoggedIn ? (
         <PokedexFilterPanel
           showMissingOnly={showMissingOnly}
           onToggleMyPokedexFilter={() => {
             void toggleMyPokedexFilter();
           }}
           isSavingFilterPreference={isSavingFilterPreference}
           showSpoilerToggle
           spoilerModeEnabled={spoilerModeEnabled}
           onToggleSpoilerMode={() => {
             void toggleSpoilerMode();
           }}
           isSavingSpoilerPreference={isSavingSpoilerPreference}
           showSaveActions
           confirmPicksAction={
             <ConfirmPicksButton
               onConfirmAll={() => void confirmPicks(false)}
               onConfirmNew={() => void confirmPicks(true)}
               disableAll={!canSaveBulkPicks || unconfirmedPicks.length === 0}
               disableNew={!canSaveBulkPicks || newPicks.length === 0}
               isConfirming={isConfirmingPicks}
             />
           }
           onUndoMarkOwned={() => {
             void undoConfirmedPicks();
           }}
           confirmedPickCount={undoConfirmation?.confirmedCount}
           confirmationError={confirmationError}
           isMarkingOwned={isConfirmingPicks}
           isUndoingMarkOwned={isUndoingConfirmation}
           isCollapsed={isFilterPanelCollapsed}
           onToggleCollapsed={() => {
             void toggleFilterPanelCollapsed();
           }}
           isSavingCollapsedPreference={isSavingFilterPanelCollapsedPreference}
           expiringPuzzleLinks={showExpiringPuzzleLinks && remoteUserDex && pokemon.length > 0 ? (
             <ExpiringPuzzleLinks pokemon={pokemon} shinyPokemonKeyIds={remoteUserDex.shinyPokemonKeyIds} />
           ) : null}
          />
        ) : (
         <>
           <PokedexPromoCard trackingFrom="today_suggestions" loginHref={loginHref} />

           <section className="mb-2.5 w-full max-w-[600px] rounded-xl border border-[var(--border)] bg-[var(--code-bg)] p-3 text-left">
            <div className="flex flex-col items-center gap-3 text-center">
              <div>
                <p className="m-0 text-sm font-semibold text-[var(--text-h)]">Answer Visibility</p>
                <p className="m-0 text-xs text-[var(--text)]">Choose whether answers stay hidden until you reveal them.</p>
              </div>
              <div className="grid grid-cols-[170px_auto] items-center justify-center gap-3">
                <div className="text-left">
                  <p className="m-0 text-sm font-medium text-[var(--text-h)]">Avoid spoilers</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={spoilerModeEnabled}
                  onClick={() => {
                    void toggleSpoilerMode();
                  }}
                  disabled={isSavingSpoilerPreference}
                  className={`relative inline-flex h-7 w-12 items-center rounded-full border transition-colors ${
                    spoilerModeEnabled ? 'border-emerald-500 bg-emerald-500' : 'border-[var(--border)] bg-slate-300'
                  } ${isSavingSpoilerPreference ? 'opacity-70' : ''}`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-[var(--bg)] shadow transition-transform ${
                      spoilerModeEnabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>
          </section>
        </>
      )}

      {isLoggedIn && (hasSavedAnswers || puzzleSaveStatus !== 'idle') ? (
        <p className={`mb-2 mt-0 text-xs ${puzzleSaveStatus === 'error' ? 'text-red-600 [html[data-theme=\'dark\']_&]:text-red-300' : 'text-[var(--text)]'}`}>
          {puzzleSaveStatus === 'saving' ? 'Saving puzzle picks...' : null}
          {puzzleSaveStatus === 'saved' ? `Puzzle picks saved${savedPuzzleCompletedAt ? ' and completion recorded' : ''}.` : null}
          {puzzleSaveStatus === 'error' ? 'Could not save puzzle picks. Your board still works locally.' : null}
        </p>
      ) : null}

      <div className={compact ? 'relative min-w-0 w-full' : 'relative'}>
        <Grid
          cells={grid.cells}
          rowConstraints={grid.rowConstraints}
          colConstraints={grid.colConstraints}
          possiblePokemon={possiblePokemon}
          fallbackOwnedCells={fallbackOwnedCells}
          ownedPokemonKeyIds={caughtSet}
          shinyPokemonKeyIds={new Set(remoteUserDex?.shinyPokemonKeyIds ?? [])}
          lockedAnswerKeyIds={savedAnswerKeyIds}
          suggestedPokemonKeys={suggestedPokemonKeys}
          swapOptionCounts={swapOptionCounts}
          totalSwapOptionCounts={totalSwapOptionCounts}
          selectedCell={grid.selectedCell}
          editable={false}
          showSuggestedMeta
          showOwnedState={showMissingOnly}
          highlightSwapCount={showMissingOnly}
          highlightSingleNewPick={highlightSingleNewPick && showMissingOnly && remoteUserDex !== null}
          singularHintCountLabel={showMissingOnly ? 'new entry' : 'valid answer'}
          pluralHintCountLabel={showMissingOnly ? 'new entries' : 'valid answers'}
          spoilerModeEnabled={spoilerModeEnabled}
          revealStates={revealStatesWithSavedPicks}
          onCellClick={handleCellClick}
          onSwapClick={handleCellClick}
          onAdvanceReveal={advanceReveal}
          onConstraintChange={() => {}}
        />
        {canShowSuggestionsPanel ? (
          <button
            type="button"
            aria-label="Close suggestions"
            className="fixed inset-0 z-20 cursor-default border-0 bg-black/10 p-0 backdrop-blur-[2px]"
            onClick={() => {
              setGrid((prev) => ({ ...prev, selectedCell: null }));
              setSelectedCellAnchorElement(null);
            }}
          />
        ) : null}
        <SuggestionsPanel
          key={grid.selectedCell ? `${grid.selectedCell[0]}-${grid.selectedCell[1]}-${selectedCellDisplayPokemon ? 'pokemon' : 'open'}-${selectedCellHasPlacedPokemon ? 'placed' : 'fallback'}` : 'closed'}
          selectedCell={canShowSuggestionsPanel ? grid.selectedCell : null}
          possiblePokemon={selectedCellPossible}
          currentPokemon={selectedCellDisplayPokemon}
          rowConstraint={grid.selectedCell ? grid.rowConstraints[grid.selectedCell[0]] : null}
          colConstraint={grid.selectedCell ? grid.colConstraints[grid.selectedCell[1]] : null}
          ownedPokemonKeyIds={caughtSet}
          shinyPokemonKeyIds={new Set(remoteUserDex?.shinyPokemonKeyIds ?? [])}
          showOwnershipState={showMissingOnly}
          anchorElement={selectedCellAnchorElement}
          onClose={() => {
            setGrid((prev) => ({ ...prev, selectedCell: null }));
            setSelectedCellAnchorElement(null);
          }}
          onSelect={handlePokemonSelect}
          onConfirmPick={confirmPokemonPick}
          onMarkOwned={isLoggedIn && remoteUserDex ? markSelectedPokemonOwned : redirectToLogin}
          onMarkShiny={isLoggedIn && remoteUserDex ? markSelectedPokemonShiny : redirectToLogin}
        />
      </div>
      {!compact ? <div className="mt-2 mb-4 flex flex-wrap justify-center gap-2.5">
        <ActionButton onClick={clearCells} variant="destructiveGhost" disabled={!hasGridData || isConfirmingPicks || isUndoingConfirmation}>
          Clear selected Pokemon
        </ActionButton>
        <ActionLink
          href={`${import.meta.env.BASE_URL}custom/`}
          variant="secondary"
          onClick={() =>
            trackEvent('ui_click', {
              page_name: 'today',
              location: 'suggestions',
              source: 'link',
              target: 'navigate',
              value: 'custom/',
            })
          }
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Try another board
        </ActionLink>
      </div> : null}

      { isLoggedIn && !compact ? (<section className="mt-4 w-full max-w-[760px]" aria-labelledby="today-board-faq-heading">
        <h2 id="today-board-faq-heading" className="mb-2 text-lg font-semibold tracking-tight text-[var(--text-h)]">
          Why these picks?
        </h2>
        <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)]">
          {TODAY_BOARD_RECOMMENDATION_FAQ.map((item, index) => (
            <details
              key={item.question}
              className={index === 0 ? 'group' : 'group border-t border-[var(--border)]'}
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 font-semibold text-[var(--text-h)] transition-colors hover:bg-[var(--accent-bg)] [&::-webkit-details-marker]:hidden">
                <span>{item.question}</span>
                <svg
                  className="h-4 w-4 shrink-0 text-[var(--text)] transition-transform duration-200 group-open:rotate-180"
                  viewBox="0 0 20 20"
                  fill="none"
                  aria-hidden="true"
                >
                  <path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </summary>
              <div className="px-4 pb-4 text-sm leading-6 text-[var(--text)]">
                <p className="m-0 opacity-90">{item.answer}</p>
              </div>
            </details>
          ))}
        </div>
      </section>): null}

      {showRecommendations && !compact ? (
        <TodayBoardSuggestions
          textualSuggestions={textualSuggestions}
          spoilerModeEnabled={spoilerModeEnabled}
          revealStates={revealStates}
          onAdvanceReveal={advanceReveal}
        />
      ) : null}
    </div>
  );
}
