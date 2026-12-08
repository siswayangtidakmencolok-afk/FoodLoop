export default function Loading() {
  return (
    <div role="status" aria-live="polite" className="max-w-4xl animate-pulse">
      <div className="h-7 w-48 rounded bg-zinc-200 dark:bg-zinc-800" />
      <div className="mt-3 h-4 w-80 max-w-full rounded bg-zinc-200 dark:bg-zinc-800" />
      <div className="mt-6 h-32 rounded-lg bg-zinc-100 dark:bg-zinc-900" />
      <span className="sr-only">Memuat…</span>
    </div>
  );
}
