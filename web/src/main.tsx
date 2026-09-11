import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import App from './App.tsx'
import ErrorBoundary from './ErrorBoundary.tsx'
import './i18n'
import './index.css'
import { initObservability } from './observability'

registerSW({ immediate: true })

const root = document.getElementById('root')
if (!root) {
  throw new Error('Root element not found')
}

initObservability()

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
