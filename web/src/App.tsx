import { Suspense, lazy } from 'react'
import GameApp from './game/GameApp'
import { matchDevRoute } from './devRoutes'
import './index.css'

const DevOnlyRoutes = import.meta.env.DEV
  ? lazy(() => import('./DevOnlyRoutes'))
  : null

export default function App() {
  if (
    import.meta.env.DEV &&
    DevOnlyRoutes &&
    matchDevRoute(window.location.pathname)
  ) {
    return (
      <Suspense fallback={null}>
        <DevOnlyRoutes />
      </Suspense>
    )
  }
  return <GameApp />
}
