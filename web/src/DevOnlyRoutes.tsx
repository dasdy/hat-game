import { Suspense, lazy } from 'react'
import { matchDevRoute } from './devRoutes'

const ToyboxApp = lazy(() => import('./dev/toybox/ToyboxApp'))
const DrawingDemo = lazy(() => import('./dev/demos/DrawingDemo'))
const ScreenshotGallery = lazy(() => import('./screenshots/ScreenshotGallery'))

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

  if (route === 'screenshots') {
    return (
      <Suspense fallback={null}>
        <ScreenshotGallery />
      </Suspense>
    )
  }

  return null
}
