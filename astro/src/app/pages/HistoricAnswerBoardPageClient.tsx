import { useEffect, useMemo, useState } from "react";
import { formatDate } from "../../../../lib/shared/utils";
import { trackEvent } from "../../../../lib/browser/analytics";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { ActionButton } from "../components/shared/ActionButton";
import { ActionLink } from "../components/shared/ActionLink";
import { PuzzleDateSwitcher } from "../components/shared/PuzzleDateSwitcher";
import { TodayBoard } from "./TodayBoard";
import type { ArchiveLoadState, ArchivePuzzle } from "../../lib/puzzleArchive";
import { fetchPuzzleArchiveItems, getPuzzleArchiveHref, getRequestedArchiveBoard, isBonusPuzzle } from "../../lib/puzzleArchive";

const ARCHIVE_HREF = "/tools/historic-answers/";
const EMPTY_ARCHIVE: ArchivePuzzle[] = [];

export function HistoricAnswerBoardPageClient() {
  const [requestedBoard, setRequestedBoard] = useState<ReturnType<typeof getRequestedArchiveBoard> | null>(null);
  const [archive, setArchive] = useState<ArchiveLoadState>({ status: "loading" });
  const [archiveAttempt, setArchiveAttempt] = useState(0);

  useEffect(() => {
    const syncFromLocation = () => {
      setRequestedBoard(getRequestedArchiveBoard(window.location));
    };

    syncFromLocation();
    window.addEventListener("hashchange", syncFromLocation);
    window.addEventListener("popstate", syncFromLocation);
    return () => {
      window.removeEventListener("hashchange", syncFromLocation);
      window.removeEventListener("popstate", syncFromLocation);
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

  const items = archive.status === "ready" ? archive.items : EMPTY_ARCHIVE;
  const currentIndex = useMemo(() => {
    if (!requestedBoard?.date) return -1;
    return items.findIndex((item) => item.date === requestedBoard.date && isBonusPuzzle(item) === requestedBoard.bonus);
  }, [items, requestedBoard]);

  const puzzle = currentIndex >= 0 ? items[currentIndex] : null;
  const newerPuzzle = currentIndex > 0 ? items[currentIndex - 1] : null;
  const olderPuzzle = currentIndex >= 0 && currentIndex < items.length - 1 ? items[currentIndex + 1] : null;
  const formattedDate = puzzle ? formatDate(puzzle.date) : null;
  const view = requestedBoard === null ? "loading" : requestedBoard.date ? archive.status : "choose";

  function retryArchive() {
    setArchive({ status: "loading" });
    setArchiveAttempt((attempt) => attempt + 1);
  }

  useEffect(() => {
    if (!puzzle) return;
    trackEvent('content_open', {
      page_name: 'historic_answers',
      location: 'historic_answers',
      target: 'historic_answer',
      value: puzzle.slug,
    });
  }, [puzzle]);

  return (
    <div className="min-h-screen p-5">
      <Header
        title={puzzle ? (isBonusPuzzle(puzzle) ? "Historic Bonus Answers" : "Historic Pokedoku Answers") : "Historic Pokedoku Answers"}
        subtitle={puzzle && formattedDate ? `Revisit the ${isBonusPuzzle(puzzle) ? "bonus" : "daily"} board from ${formattedDate} and inspect every square.` : "Open any archived board by date."}
        alwaysShowSubheader={true}
        currentPage="tools"
      />

      <main className="mx-auto w-full max-w-6xl px-4 pb-10">
        {puzzle && formattedDate ? (
          <>
            <PuzzleDateSwitcher
              date={formattedDate}
              previousHref={olderPuzzle ? getPuzzleArchiveHref(olderPuzzle) : null}
              previousLabel={olderPuzzle ? `View older board from ${formatDate(olderPuzzle.date)}` : undefined}
              nextHref={newerPuzzle ? getPuzzleArchiveHref(newerPuzzle) : null}
              nextLabel={newerPuzzle ? `View newer board from ${formatDate(newerPuzzle.date)}` : undefined}
              actions={[{ href: ARCHIVE_HREF, label: "Back to archive" }]}
            />

            <TodayBoard key={puzzle.slug} puzzle={puzzle} showRecommendations={false} />
          </>
        ) : (
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-5 shadow-[0_12px_28px_rgba(15,23,42,0.06)]">
            {view === "loading" && (
              <p className="m-0 text-sm text-[var(--text)]" role="status">Loading historic board...</p>
            )}
            {view === "choose" && (
              <>
                <h2 className="m-0 text-xl font-semibold text-[var(--text-h)]">Choose a historic board</h2>
                <p className="mt-2 mb-0 text-sm text-[var(--text)]">Open a board from the archive page to load it here.</p>
              </>
            )}
            {view === "error" && (
              <p className="m-0 text-sm text-[var(--text)]" role="alert">Could not load the historic board.</p>
            )}
            {view === "ready" && (
              <>
                <h2 className="m-0 text-xl font-semibold text-[var(--text-h)]">Board not found</h2>
                <p className="mt-2 mb-0 text-sm text-[var(--text)]">No historic board matched that date.</p>
              </>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {view === "error" && <ActionButton type="button" onClick={retryArchive}>Try again</ActionButton>}
              <ActionLink href={ARCHIVE_HREF}>Back to archive</ActionLink>
            </div>
          </section>
        )}
      </main>

      <Footer />
    </div>
  );
}
