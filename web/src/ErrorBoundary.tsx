import { Component, type ErrorInfo, type ReactNode } from 'react'
import Centered from './components/Centered'
import i18n from './i18n'
import { reportError } from './observability'
import { ChunkyButton, Sticker } from './ui/primitives'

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
          <Centered>
            <Sticker className="max-w-md px-8 py-10">
              <h1 className="mb-3 text-2xl font-bold">
                {i18n.t('error.unexpectedTitle')}
              </h1>
              <p className="text-ink/80 mb-6">
                {i18n.t('error.unexpectedBody')}
              </p>
              <div className="flex flex-wrap gap-3">
                {/* Soft recovery first: clearing the error re-renders the subtree, keeping the live
                    WebSocket and game state if the failure was transient. Reload stays as the
                    fallback for a render error that recurs (issue 63). */}
                <ChunkyButton
                  variant="green"
                  type="button"
                  onClick={() => {
                    this.setState({ hasError: false })
                  }}
                >
                  {i18n.t('error.tryAgain')}
                </ChunkyButton>
                <ChunkyButton
                  variant="white"
                  type="button"
                  onClick={() => {
                    window.location.reload()
                  }}
                >
                  {i18n.t('error.reload')}
                </ChunkyButton>
              </div>
            </Sticker>
          </Centered>
        </div>
      )
    }
    return this.props.children
  }
}
