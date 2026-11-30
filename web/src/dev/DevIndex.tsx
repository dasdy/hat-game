import { DEV_ROUTE_LINKS } from '../devRoutes'

/**
 * DevIndex is the landing page for dev-only routes. It lists every entry in
 * DEV_ROUTE_LINKS so demos and design rails are discoverable in one place instead of
 * relying on hand-typed URLs. Only mounted in dev builds (see App.tsx / DevOnlyRoutes).
 */
export default function DevIndex() {
  return (
    <div className="bg-cream text-ink min-h-screen w-full overflow-auto px-6 py-10">
      <div className="mx-auto max-w-2xl">
        <header className="mb-8">
          <p className="text-ink-muted text-sm font-bold tracking-wide uppercase">
            Dev only
          </p>
          <h1 className="text-3xl font-black">Toybox &amp; demos</h1>
          <p className="text-ink-muted mt-2 text-sm">
            These routes ship only in dev builds. Use them to preview screens
            and interactions without a live game.
          </p>
        </header>

        <ul className="flex flex-col gap-3">
          {DEV_ROUTE_LINKS.map((route) => (
            <li key={route.path}>
              <a
                href={route.path}
                className="border-ink hover:bg-ink/5 block rounded-xl border-2 bg-white px-4 py-3 transition-colors"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-lg font-bold">{route.label}</span>
                  <code className="text-ink-muted text-[13px]">
                    {route.path}
                  </code>
                </div>
                <p className="text-ink-muted mt-1 text-sm">
                  {route.description}
                </p>
              </a>
            </li>
          ))}
        </ul>

        <footer className="mt-10">
          <a href="/" className="text-ink-muted text-sm font-bold underline">
            ← Back to the game
          </a>
        </footer>
      </div>
    </div>
  )
}
