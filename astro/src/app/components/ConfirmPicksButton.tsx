import { useEffect, useRef } from 'react';

interface ConfirmPicksButtonProps {
  onConfirmAll: () => void;
  onConfirmNew: () => void;
  disableAll: boolean;
  disableNew: boolean;
  isConfirming: boolean;
}

export function ConfirmPicksButton({ onConfirmAll, onConfirmNew, disableAll, disableNew, isConfirming }: ConfirmPicksButtonProps) {
  const options = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);

  useEffect(() => {
    function dismissOutside(event: PointerEvent) {
      const dropdown = options.current;
      if (dropdown?.open && event.target instanceof Node && !dropdown.contains(event.target)) {
        dropdown.open = false;
      }
    }

    document.addEventListener('pointerdown', dismissOutside);
    return () => document.removeEventListener('pointerdown', dismissOutside);
  }, []);

  function closeOptions() {
    if (options.current) options.current.open = false;
    trigger.current?.focus();
  }

  return (
    <div className="flex w-full text-sm font-medium text-white" role="group" aria-label="Confirm picks" aria-busy={isConfirming}>
      <button
        type="button"
        onClick={() => {
          if (options.current) options.current.open = false;
          onConfirmAll();
        }}
        disabled={disableAll}
        className="min-h-11 flex-1 cursor-pointer rounded-l-[10px] bg-emerald-700 px-4 hover:bg-emerald-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isConfirming ? 'Confirming picks...' : 'Confirm all picks'}
      </button>
      <details
        ref={options}
        className="group relative"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && event.currentTarget.open) {
            event.preventDefault();
            closeOptions();
          }
        }}
      >
        <summary
          ref={trigger}
          aria-label="More confirmation options"
          className="flex h-full min-h-11 w-11 cursor-pointer list-none items-center justify-center rounded-r-[10px] border-l border-white/25 bg-emerald-700 hover:bg-emerald-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] group-open:bg-emerald-800 [&::-webkit-details-marker]:hidden"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="group-open:rotate-180">
            <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </summary>
        <div className="absolute right-0 top-full z-10 mt-1 w-max rounded-lg border border-[var(--border)] bg-[var(--bg)] p-1 text-[var(--text-h)] shadow-lg">
          <button
            type="button"
            disabled={disableNew}
            onClick={() => {
              closeOptions();
              onConfirmNew();
            }}
            className="block min-h-11 w-full cursor-pointer rounded-md px-3 text-left hover:bg-[var(--accent-bg)] focus-visible:outline-2 focus-visible:outline-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            Confirm only new picks
          </button>
        </div>
      </details>
    </div>
  );
}
