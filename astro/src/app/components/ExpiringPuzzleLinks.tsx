import { useEffect, useState } from 'react';
import type { Pokemon } from '@pokedoku-helper/shared-types';
import { getRemoteUserPuzzles, type UserPuzzlePayload } from '@pokedoku-helper/user-api-client';
import { trackEvent } from '../../../../lib/browser/analytics';
import { formatDate } from '../../../../lib/shared/utils';
import { getValidSessionIdToken } from '../../lib/cognitoAuth';
import { fetchPuzzleArchiveItems, getPuzzleArchiveHref, isBonusPuzzle, type ArchivePuzzle } from '../../lib/puzzleArchive';
import { countIncompletePuzzleFields, getExpiringArchiveItems } from '../lib/historicPuzzles';
import { getApiBaseUrl } from '../lib/pokedexSettings';
import { ActionLink } from './shared/ActionLink';

interface ExpiringPuzzleLinksProps {
  pokemon: Pokemon[];
  ownedPokemonKeyIds: Set<number>;
}

interface ExpiringPuzzleProgress {
  puzzles: ArchivePuzzle[];
  savedPuzzles: Map<string, UserPuzzlePayload>;
}

export function ExpiringPuzzleLinks({ pokemon, ownedPokemonKeyIds }: ExpiringPuzzleLinksProps) {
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

  const now = new Date();
  return getExpiringArchiveItems(progress.puzzles, now)
    .filter((puzzle) =>
      countIncompletePuzzleFields(puzzle, progress.savedPuzzles.get(puzzle.slug), pokemon, ownedPokemonKeyIds, now) > 0,
    )
    .map((puzzle) => {
      const label = isBonusPuzzle(puzzle) ? 'Expiring bonus puzzle' : 'Expiring puzzle';
      return (
        <ActionLink
          key={puzzle.slug}
          href={getPuzzleArchiveHref(puzzle)}
          aria-label={`${label}, ${formatDate(puzzle.date)}`}
          variant="warning"
          onClick={() => trackEvent('content_open', {
            page_name: 'today',
            location: 'pokedex_filters',
            source: 'link',
            target: 'expiring_puzzle',
            value: puzzle.slug,
          })}
        >
          {label}
        </ActionLink>
      );
    });
}
