import type { UserPuzzlePayload } from '@pokedoku-helper/user-api-client';
import { formatDate } from '../../../../lib/shared/utils';
import { getPuzzleArchiveHref, isBonusPuzzle, type ArchivePuzzle } from '../../lib/puzzleArchive';
import { TodayBoard } from '../pages/TodayBoard';
import { DateChip } from './shared/DateChip';
import type { SharedBoardUserDex } from '../lib/boardUserDex';
import { isTodaysArchivePuzzle } from '../lib/historicPuzzles';

interface IncompletePuzzleBoardCardProps {
  puzzle: ArchivePuzzle;
  incompleteFields: number;
  sharedUserDex: SharedBoardUserDex;
  onPuzzleSaved: (puzzle: UserPuzzlePayload) => void;
}

export function IncompletePuzzleBoardCard({ puzzle, incompleteFields, sharedUserDex, onPuzzleSaved }: IncompletePuzzleBoardCardProps) {
  return (
    <article className="min-w-0 rounded-[22px] border border-[var(--border)] bg-[var(--bg)] p-3.5 shadow-[0_10px_22px_rgba(15,23,42,0.05)]">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <DateChip date={formatDate(puzzle.date)} className="px-2.5 py-1 text-xs" />
          <h2 className="mb-0 mt-1.5 text-sm font-semibold text-[var(--text-h)]">
            {isTodaysArchivePuzzle(puzzle) ? 'Today · ' : ''}
            {isBonusPuzzle(puzzle) ? 'Bonus puzzle' : 'Daily puzzle'}
          </h2>
          <p className="mb-0 mt-1 text-xs text-[var(--text)]">
            {incompleteFields > 0
              ? `${incompleteFields} unconfirmed ${incompleteFields === 1 ? 'field has' : 'fields have'} new Pokémon available`
              : 'Select a field to review your picks.'}
          </p>
        </div>
        <a href={getPuzzleArchiveHref(puzzle)} className="rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-semibold text-[var(--text-h)] no-underline hover:bg-[var(--accent-bg)]">
          Open board
        </a>
      </div>
      <div className="overflow-x-auto">
        <TodayBoard puzzle={puzzle} compact sharedUserDex={sharedUserDex} onPuzzleSaved={onPuzzleSaved} />
      </div>
    </article>
  );
}
