function Block({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-xl bg-slate-200 ${className}`} />;
}

export default function DashboardLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Cargando tablero">
      <div className="space-y-2">
        <Block className="h-8 w-64" />
        <Block className="h-4 w-96 max-w-full" />
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <Block className="h-36" />
        <Block className="h-36" />
        <Block className="h-36" />
      </div>
      <Block className="h-40" />
      <Block className="h-72" />
      <span className="sr-only">Cargando tu tablero…</span>
    </div>
  );
}
