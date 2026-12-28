import { useId, type ReactNode } from 'react';
import { ActionButton } from './shared/ActionButton';
import { INCOMPLETE_ARCHIVE_HASH } from '../../lib/puzzleArchive';
import { ActionLink } from './shared/ActionLink';
import { trackEvent } from '../../../../lib/browser/analytics';

interface PokedexFilterPanelProps {
  showMissingOnly: boolean;
  onToggleMyPokedexFilter: () => void;
  isSavingFilterPreference: boolean;
  showSpoilerToggle?: boolean;
  spoilerModeEnabled?: boolean;
  onToggleSpoilerMode?: () => void;
  isSavingSpoilerPreference?: boolean;
  showSaveActions?: boolean;
  onMarkOwned?: () => void;
  onUndoMarkOwned?: () => void;
  disableMarkOwned?: boolean;
  addedPickCount?: number;
  confirmPicksAction?: ReactNode;
  confirmedPickCount?: number;
  confirmationError?: string | null;
  isMarkingOwned?: boolean;
  isUndoingMarkOwned?: boolean;
  isCollapsed?: boolean;
  onToggleCollapsed?: () => void;
  isSavingCollapsedPreference?: boolean;
  expiringPuzzleLinks?: ReactNode;
}

function ToggleRow({
  label,
  checked,
  onClick,
  disabled,
}: {
  label: string;
  checked: boolean;
  onClick: () => void;
  disabled: boolean;
}) {
  return (
    <div className="grid grid-cols-[190px_auto] items-center justify-center gap-3">
      <div className="text-left">
        <p className="m-0 text-sm font-medium text-[var(--text-h)]">{label}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={onClick}
        disabled={disabled}
        className={`relative inline-flex h-7 w-12 items-center rounded-full border transition-colors ${
          checked ? 'border-emerald-500 bg-emerald-500' : 'border-[var(--border)] bg-slate-300'
        } ${disabled ? 'opacity-70' : ''}`}
      >
        <span
          className={`inline-block h-5 w-5 transform rounded-full bg-[var(--bg)] shadow transition-transform ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
}

export function PokedexFilterPanel({
  showMissingOnly,
  onToggleMyPokedexFilter,
  isSavingFilterPreference,
  showSpoilerToggle = false,
  spoilerModeEnabled = false,
  onToggleSpoilerMode,
  isSavingSpoilerPreference = false,
  showSaveActions = false,
  onMarkOwned,
  onUndoMarkOwned,
  disableMarkOwned = false,
  addedPickCount = 0,
  confirmPicksAction,
  confirmedPickCount = 0,
  confirmationError,
  isMarkingOwned = false,
  isUndoingMarkOwned = false,
  isCollapsed = false,
  onToggleCollapsed,
  isSavingCollapsedPreference = false,
  expiringPuzzleLinks,
}: PokedexFilterPanelProps) {
  const panelContentId = useId();
  const shouldShowSaveActions = showSaveActions && (showMissingOnly || Boolean(confirmPicksAction));
  const canUndo = addedPickCount > 0 || confirmedPickCount > 0;
  const saveStatus = confirmationError ?? (confirmedPickCount > 0
    ? `${confirmedPickCount} ${confirmedPickCount === 1 ? 'pick' : 'picks'} confirmed`
    : addedPickCount > 0 ? `${addedPickCount} Pokémon added` : '');

  return (
    <section className="mb-3 w-full max-w-[500px] rounded-xl border border-[var(--border)] bg-[var(--code-bg)] p-3 text-left">
      <button
        type="button"
        onClick={onToggleCollapsed}
        aria-expanded={!isCollapsed}
        aria-controls={panelContentId}
        disabled={!onToggleCollapsed || isSavingCollapsedPreference}
        className={`flex w-full items-center justify-between gap-3 rounded-lg border-0 bg-transparent p-0 text-left ${
          onToggleCollapsed ? 'cursor-pointer' : 'cursor-default'
        } ${isSavingCollapsedPreference ? 'opacity-70' : ''}`}
      >
        <div>
          <p className="m-0 text-sm font-semibold text-[var(--text-h)]">My Pokedex &amp; Answer Filters</p>
          <p className="m-0 text-xs text-[var(--text)]">Control which answers you see and when you see them.</p>
        </div>
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg)] text-[var(--text-h)]">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className={`transition-transform ${isCollapsed ? '' : 'rotate-180'}`}
          >
            <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </button>

      {!isCollapsed ? (
        <div id={panelContentId} className="mt-3">
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="flex flex-col items-center gap-2">
              <ToggleRow
                label="Suggest new Pokémon"
                checked={showMissingOnly}
                onClick={onToggleMyPokedexFilter}
                disabled={isSavingFilterPreference}
              />
              {showSpoilerToggle && onToggleSpoilerMode ? (
                <ToggleRow
                  label="Avoid spoilers"
                  checked={spoilerModeEnabled}
                  onClick={onToggleSpoilerMode}
                  disabled={isSavingSpoilerPreference}
                />
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {shouldShowSaveActions ? (
        <div className={isCollapsed ? 'mt-3' : 'mt-4'}>
          {confirmPicksAction ?? <ActionButton type="button" onClick={onMarkOwned} variant="success" className="w-full" disabled={disableMarkOwned}>
            {isMarkingOwned ? (
              <>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="animate-spin">
                  <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" opacity="0.25" />
                  <path d="M12 3a9 9 0 0 1 9 9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
                Adding to Pokédex...
              </>
            ) : 'Add picks to Pokédex'}
          </ActionButton>}
          <div className={saveStatus ? 'mt-1 flex items-center justify-between gap-2' : 'sr-only'}>
            <p className="m-0 text-sm text-[var(--text)]" role="status">
              {saveStatus}
            </p>
            {canUndo && onUndoMarkOwned ? (
              <ActionButton type="button" onClick={onUndoMarkOwned} variant="quiet" disabled={isMarkingOwned || isUndoingMarkOwned}>
                {isUndoingMarkOwned ? 'Undoing...' : 'Undo'}
              </ActionButton>
            ) : null}
          </div>
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-[var(--border)] pt-2">
        <ActionLink
          href={`${import.meta.env.BASE_URL}tools/historic-answers/${INCOMPLETE_ARCHIVE_HASH}`}
          variant="quiet"
          className="no-underline"
          onClick={() => trackEvent('ui_click', { location: 'pokedex_filters', source: 'link', target: 'all_incomplete_puzzles' })}
        >
          Incomplete puzzles
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="m9 6 6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </ActionLink>
        {expiringPuzzleLinks}
      </div>
    </section>
  );
}
