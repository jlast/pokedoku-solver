export const actionBaseClassName = 'inline-flex items-center justify-center gap-1.5 text-sm font-medium transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-slate-400 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

export const actionVariantClassNames = {
  destructiveGhost:
    'rounded-lg border-2 border-red-300 bg-[var(--bg)] px-4 py-2 text-red-700 hover:border-red-400 hover:bg-rose-50 hover:text-red-800 disabled:cursor-not-allowed disabled:border-[var(--border)] disabled:bg-[var(--code-bg)] disabled:text-slate-400',
  secondary:
    'rounded-[10px] border-2 border-[var(--border)] bg-[var(--bg)] px-[18px] py-2.5 text-[0.9rem] text-[var(--text)] hover:border-[var(--border)] hover:bg-[var(--code-bg)] disabled:cursor-not-allowed disabled:opacity-50',
  success:
    'rounded-[10px] border-2 border-emerald-700 bg-emerald-700 px-[18px] py-2.5 text-[0.9rem] text-white hover:border-emerald-600 hover:bg-emerald-600 disabled:cursor-not-allowed disabled:border-[var(--border)] disabled:bg-[var(--code-bg)] disabled:text-[var(--text)]',
  quiet:
    'min-h-10 rounded-lg px-2 py-1 text-[var(--text-h)] hover:bg-[var(--accent-bg)]',
  warning:
    'min-h-11 rounded-[10px] border-2 border-[color-mix(in_srgb,var(--warning-border)_75%,var(--warning-text)_25%)] bg-[var(--warning-hover)] px-2.5 py-1.5 text-[var(--warning-text-strong)] shadow-[0_1px_2px_rgba(0,0,0,0.18),0_0_8px_color-mix(in_srgb,var(--warning-border)_24%,transparent)] hover:bg-[color-mix(in_srgb,var(--warning-hover)_88%,var(--warning-text)_12%)] active:shadow-none',
} as const;

export type ActionVariant = keyof typeof actionVariantClassNames;
