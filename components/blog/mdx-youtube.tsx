// MDX içinde YouTube videosu: <YouTube id="CQywdSdi5iA" title="…" />
// Çerezsiz alan adından gömülür; referrer olmadan YouTube oynatmıyor.
export function YouTube({ id, title }: { id: string; title: string }) {
  return (
    <div className="not-prose my-8 aspect-video w-full overflow-hidden rounded-lg bg-muted outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10">
      <iframe
        src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?rel=0`}
        title={title}
        loading="lazy"
        allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        className="size-full border-0"
      />
    </div>
  )
}
