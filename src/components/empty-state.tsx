type EmptyStateProps = { title: string; message: string };
export function EmptyState({ title, message }: EmptyStateProps) {
  return <section className="surface-card border-dashed py-12 text-center">
    <span className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-[var(--accent-soft)] text-2xl" aria-hidden="true">🍃</span>
    <h2 className="font-bold tracking-tight">{title}</h2>
    <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[var(--muted)]">{message}</p>
  </section>;
}