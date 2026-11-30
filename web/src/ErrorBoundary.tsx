import { Component, type ErrorInfo, type ReactNode } from 'react'
import SystemScreen from './components/SystemScreen'
import i18n from './i18n'
import { reportError } from './observability'
import { ChunkyButton } from './ui/primitives'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
}

/** Catches render errors and reports them; shows a friendly i18n fallback. */
export default class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    reportError(error, { componentStack: info.componentStack ?? undefined })
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="bg-cream text-ink relative h-screen w-full overflow-auto">
          <SystemScreen
            title={i18n.t('error.unexpectedTitle')}
            body={i18n.t('error.unexpectedBody')}
          >
            {/* Soft recovery first: clearing the error re-renders the subtree, keeping the live
                WebSocket and game state if the failure was transient. Reload stays as the
                fallback for a render error that recurs (issue 63). */}
            <ChunkyButton
              variant="green"
              type="button"
              className="py-3"
              onClick={() => {
                this.setState({ hasError: false })
              }}
            >
              {i18n.t('error.tryAgain')}
            </ChunkyButton>
            <ChunkyButton
              variant="white"
              type="button"
              className="py-3"
              onClick={() => {
                window.location.reload()
              }}
            >
              {i18n.t('error.reload')}
            </ChunkyButton>
          </SystemScreen>
        </div>
      )
    }
    return this.props.children
  }
}
