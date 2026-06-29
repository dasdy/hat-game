import { Suspense, lazy } from 'react'
import { matchDevRoute } from './devRoutes'

const DevIndex = lazy(() => import('./dev/DevIndex'))
const ToyboxApp = lazy(() => import('./dev/toybox/ToyboxApp'))
const DrawingDemo = lazy(() => import('./dev/demos/DrawingDemo'))
const DrawingLayoutDemo = lazy(() => import('./dev/demos/DrawingLayoutDemo'))
const ScreenshotGallery = lazy(() => import('./screenshots/ScreenshotGallery'))

export default function DevOnlyRoutes() {
  const route = matchDevRoute(window.location.pathname)

  if (route === 'index') {
    return (
      <Suspense fallback={null}>
        <DevIndex />
      </Suspense>
    )
  }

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

  if (route === 'drawing-layout-demo') {
    return (
      <Suspense fallback={null}>
        <DrawingLayoutDemo />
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
