export default function AppLoading() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="space-y-2">
        <div className="h-6 w-60 rounded-md bg-muted" />
        <div className="h-3.5 w-96 max-w-full rounded-md bg-muted/70" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-24 rounded-xl border bg-card p-4" />
        ))}
      </div>
      <div className="h-80 rounded-xl border bg-card p-4" />
    </div>
  );
}
