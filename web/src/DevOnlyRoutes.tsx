import { Suspense, lazy } from 'react'
import { matchDevRoute } from './devRoutes'

const ToyboxApp = lazy(() => import('./toybox/ToyboxApp'))
const DrawingDemo = lazy(() => import('./demos/DrawingDemo'))

export default function DevOnlyRoutes() {
  const route = matchDevRoute(window.location.pathname)

  if (route === 'toybox') {
    return (
      <Suspense fallback={null}>
        <ToyboxApp />
      </Suspense>
    )
  }

  if (route === 'drawing-demo') {
    return (
      <Suspense fallback={null}>
        <DrawingDemo />
      </Suspense>
    )
  }

  return null
}
