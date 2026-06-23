import { useEffect, useState } from 'react'
import { fetchHealth } from './api'
import './index.css'

export default function App() {
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetchHealth()
      .then(setStatus)
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'unknown error')
      })
  }, [])

  return (
    <main className="mx-auto max-w-lg p-8">
      <h1 className="text-3xl font-bold">Hat</h1>
      <p className="mt-2 text-neutral-600">
        A transient multiplayer party game.
      </p>
      {status && <p data-testid="health">Server: {status}</p>}
      {error && <p data-testid="health-error">{error}</p>}
    </main>
  )
}
