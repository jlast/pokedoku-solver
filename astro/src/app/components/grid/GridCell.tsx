import type { CSSProperties } from 'react';
import type { Pokemon } from '@pokedoku-helper/shared-types';
import type { Constraint } from '../../../../../lib/shared/filters';
import { trackEvent } from '../../../../../lib/browser/analytics';
import { getConstraintColor, getPokemonKey } from '../../lib/pokemonGrid';
import { EmptyGridCellContent } from './EmptyGridCellContent';
import { FilledPokemonCellContent } from './FilledPokemonCellContent';
import { HiddenPokemonCellContent } from './HiddenPokemonCellContent';

interface GridCellProps {
  rowIndex: number;
  colIndex: number;
  cell: Pokemon | null;
  possible: Pokemon[];
  rowConstraint: Constraint | null;
  colConstraint: Constraint | null;
  fallbackOwned: Pokemon | null;
  isOwnedCell: boolean;
  isShinyCell: boolean;
  isLockedEntry: boolean;
  isSelected: boolean;
  showSuggestedMeta: boolean;
  showOwnedState: boolean;
  highlightSwapCount: boolean;
  highlightSingleNewPick: boolean;
  suggestedPokemonKey?: string | null;
  swapOptionCount: number;
  ownedSwapOptionCount: number;
  singularHintCountLabel?: string;
  pluralHintCountLabel?: string;
  spoilerModeEnabled?: boolean;
  revealState?: 'hidden' | 'hint' | 'revealed';
  onCellClick: (row: number, col: number, anchorElement?: HTMLDivElement | null) => void;
  onSwapClick?: (row: number, col: number, anchorElement?: HTMLDivElement | null) => void;
  onAdvanceReveal?: (row: number, col: number) => void;
}

function getCellStateClasses({
  isSelected,
  isFilled,
  isOwnedCell,
  isLockedEntry,
  fallbackOwned,
  isSpoilerHidden,
  showOwnedState,
}: {
  isSelected: boolean;
  isFilled: boolean;
  isOwnedCell: boolean;
  isLockedEntry: boolean;
  fallbackOwned: Pokemon | null;
  isSpoilerHidden: boolean;
  showOwnedState: boolean;
}): string {
  if (isSpoilerHidden) {
    return isSelected
      ? 'bg-[var(--code-bg)] text-[var(--text-h)] shadow-[0_0_0_2px_var(--accent),inset_0_0_0_1px_var(--border)]'
      : 'bg-[var(--code-bg)] hover:bg-[var(--accent-bg)]';
  }
  if (isSelected) {
    return isFilled
      ? 'bg-[var(--accent-bg)] text-[var(--text-h)] shadow-[0_0_0_2px_var(--accent),inset_0_0_0_1px_var(--border)]'
      : 'bg-[var(--code-bg)] text-[var(--text-h)] shadow-[0_0_0_2px_var(--accent),inset_0_0_0_1px_var(--border)]';
  }
  if (isLockedEntry) return "bg-emerald-50 hover:bg-emerald-100 [html[data-theme='dark']_&]:bg-emerald-950/30 [html[data-theme='dark']_&]:hover:bg-emerald-900/40";
  if (showOwnedState && isOwnedCell) return 'bg-[var(--code-bg)] hover:bg-[var(--accent-bg)]';
  if (showOwnedState && fallbackOwned) return "bg-[var(--code-bg)] [html[data-theme='dark']_&]:bg-[var(--code-bg-dark)]";
  if (isFilled) return 'bg-[var(--bg)] hover:bg-[var(--accent-bg)]';
  return 'bg-[var(--code-bg)] hover:bg-[var(--accent-bg)]';
}

export function GridCell({
  rowIndex,
  colIndex,
  cell,
  possible,
  rowConstraint,
  colConstraint,
  fallbackOwned,
  isOwnedCell,
  isShinyCell,
  isLockedEntry,
  isSelected,
  showSuggestedMeta,
  showOwnedState,
  highlightSwapCount,
  highlightSingleNewPick,
  suggestedPokemonKey,
  swapOptionCount,
  ownedSwapOptionCount,
  singularHintCountLabel = 'valid answer',
  pluralHintCountLabel = 'valid answers',
  spoilerModeEnabled = false,
  revealState = 'revealed',
  onCellClick,
  onSwapClick,
  onAdvanceReveal,
}: GridCellProps) {
  const hasConstraint = Boolean(rowConstraint || colConstraint);
  const isSuggested = Boolean(showSuggestedMeta && cell && suggestedPokemonKey === getPokemonKey(cell));
  const suggestedLabel = cell
    ? cell.dexDifficulty === 'Nightmare'
      ? 'Nightmare'
      : cell.id !== cell.formId
        ? 'Alt Form'
        : ''
    : '';
  const isFilled = Boolean(cell);
  const displayPokemon = cell ?? fallbackOwned;
  const isSpoilerHidden = spoilerModeEnabled && revealState !== 'revealed' && Boolean(displayPokemon);
  const showPickBorder = highlightSingleNewPick && isFilled && !isSpoilerHidden;
  const cellStateClasses = getCellStateClasses({ isSelected, isFilled, isOwnedCell, isLockedEntry, fallbackOwned, isSpoilerHidden, showOwnedState });

  return (
    <div
      className={`relative flex h-[154px] w-[140px] cursor-pointer flex-col items-center justify-end overflow-hidden rounded border-2 border-transparent transition-all max-[768px]:h-[110px] max-[768px]:w-[90px] ${cellStateClasses}`}
      onClick={(event) => {
        trackEvent('ui_click', {
          location: 'grid',
          source: 'button',
          target: 'grid_cell',
          value: `${rowIndex}_${colIndex}`,
          has_constraint: hasConstraint,
          has_pokemon: Boolean(cell),
        });
        onCellClick(rowIndex, colIndex, event.currentTarget);
      }}
      style={{
        borderColor: hasConstraint && !showPickBorder ? getConstraintColor(rowConstraint || colConstraint) : undefined,
      } as CSSProperties}
    >
      {showPickBorder ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[3] rounded-[inherit] drop-shadow-[0_0_3px_rgba(167,139,250,0.5)]"
        >
          <span className="absolute inset-0 overflow-hidden rounded-[inherit] p-0.5 opacity-80 [mask-image:linear-gradient(#fff,#fff),linear-gradient(#fff,#fff)] [mask-clip:content-box,border-box] [mask-composite:exclude]">
            <span className="absolute -inset-1/2 bg-[conic-gradient(#ff9a94,#f2cf79,#95deb1,#80cced,#a39cf2,#ed9bca,#ff9a94)] motion-safe:animate-[pick-border-spin_2.2s_linear_infinite]" />
          </span>
        </span>
      ) : null}
      {isSpoilerHidden ? (
        <HiddenPokemonCellContent
          revealState={revealState === 'revealed' ? 'hint' : revealState}
          displayPokemon={displayPokemon}
          validAnswerCount={swapOptionCount}
          singularCountLabel={singularHintCountLabel}
          pluralCountLabel={pluralHintCountLabel}
          rowConstraint={rowConstraint}
          colConstraint={colConstraint}
          onAdvanceReveal={() => onAdvanceReveal?.(rowIndex, colIndex)}
        />
      ) : cell ? (
        <FilledPokemonCellContent
          cell={cell}
          isOwnedCell={isOwnedCell}
          isShinyCell={isShinyCell}
          isLockedEntry={isLockedEntry}
          showOwnedState={showOwnedState}
          isSuggested={isSuggested}
          suggestedLabel={suggestedLabel}
          showSuggestedMeta={showSuggestedMeta}
          swapOptionCount={swapOptionCount}
          ownedSwapOptionCount={ownedSwapOptionCount}
          highlightSwapCount={highlightSwapCount}
          rowIndex={rowIndex}
          colIndex={colIndex}
          onCellClick={onCellClick}
          onSwapClick={onSwapClick}
        />
      ) : (
        <EmptyGridCellContent
          possibleCount={possible.length}
          fallbackOwned={fallbackOwned}
          isSelected={isSelected}
          showOwnedState={showOwnedState}
          swapOptionCount={ownedSwapOptionCount}
          rowIndex={rowIndex}
          colIndex={colIndex}
          onCellClick={onCellClick}
          onSwapClick={onSwapClick}
        />
      )}
    </div>
  );
}
