import { useEffect, useState } from 'react';
import type { Pokemon } from '@pokedoku-helper/shared-types';
import { getRemoteUserPuzzles, type UserPuzzlePayload } from '@pokedoku-helper/user-api-client';
import { trackEvent } from '../../../../lib/browser/analytics';
import { getValidSessionIdToken } from '../../lib/cognitoAuth';
import { fetchPuzzleArchiveItems, getPuzzleArchiveHref, isBonusPuzzle, type ArchivePuzzle } from '../../lib/puzzleArchive';
import { getExpiringArchiveItems, getExpiringPuzzlesWithAvailablePicks } from '../lib/historicPuzzles';
import { getApiBaseUrl } from '../lib/pokedexSettings';
import { ActionLink } from './shared/ActionLink';

interface ExpiringPuzzleLinksProps {
  pokemon: Pokemon[];
  shinyPokemonKeyIds: readonly number[];
}

interface ExpiringPuzzleProgress {
  puzzles: ArchivePuzzle[];
  savedPuzzles: Map<string, UserPuzzlePayload>;
}

const expiryDateFormatter = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

export function ExpiringPuzzleLinks({ pokemon, shinyPokemonKeyIds }: ExpiringPuzzleLinksProps) {
  const [progress, setProgress] = useState<ExpiringPuzzleProgress | null>(null);

  useEffect(() => {
    let activeRequest: AbortController | undefined;

    async function load(signal: AbortSignal) {
      const apiBaseUrl = getApiBaseUrl();
      const token = await getValidSessionIdToken();
      if (!token || !apiBaseUrl || signal.aborted) return;

      const archive = await fetchPuzzleArchiveItems(import.meta.env.BASE_URL, signal);
      const puzzles = getExpiringArchiveItems(archive);
      if (puzzles.length === 0 || signal.aborted) return;

      const savedPuzzles = await getRemoteUserPuzzles({ token, apiBaseUrl });
      if (savedPuzzles && !signal.aborted) {
        setProgress({ puzzles, savedPuzzles: new Map(savedPuzzles.map((puzzle) => [puzzle.puzzleKey, puzzle])) });
      }
    }

    function refresh() {
      activeRequest?.abort();
      activeRequest = new AbortController();
      void load(activeRequest.signal).catch(() => {});
    }

    function refreshAfterRestore(event: PageTransitionEvent) {
      if (!event.persisted) return;
      setProgress(null);
      refresh();
    }

    refresh();
    window.addEventListener('pageshow', refreshAfterRestore);
    return () => {
      activeRequest?.abort();
      window.removeEventListener('pageshow', refreshAfterRestore);
    };
  }, []);

  if (!progress) return null;

  return getExpiringPuzzlesWithAvailablePicks(progress.puzzles, progress.savedPuzzles, pokemon, shinyPokemonKeyIds)
    .map((puzzle) => {
      const label = isBonusPuzzle(puzzle) ? 'Expiring bonus puzzle' : 'Expiring puzzle';
      const dateLabel = expiryDateFormatter.format(new Date(puzzle.date));
      return (
        <ActionLink
          key={puzzle.slug}
          href={getPuzzleArchiveHref(puzzle)}
          aria-label={`${label}, ${dateLabel}`}
          variant="warning"
          onClick={() => trackEvent('content_open', {
            page_name: 'today',
            location: 'pokedex_filters',
            source: 'link',
            target: 'expiring_puzzle',
            value: puzzle.slug,
          })}
        >
          <span className="flex flex-col items-start gap-0.5 text-left leading-tight">
            <span className="font-semibold">{label}</span>
            <time dateTime={puzzle.date} className="text-xs font-normal lowercase text-[var(--warning-text)]">
              {dateLabel}
            </time>
          </span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false" className="shrink-0">
            <path d="M5 12h14m-6-6 6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </ActionLink>
      );
    });
}
