import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { fetchHealth } from './api'
import LanguageSwitcher from './components/LanguageSwitcher'
import { translateApiError } from './i18n/translateApiError'
import './index.css'

export default function App() {
  const { t } = useTranslation()
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetchHealth()
      .then(setStatus)
      .catch((err: unknown) => {
        setError(translateApiError(err))
      })
  }, [])

  return (
    <main className="relative mx-auto max-w-lg p-8">
      <div className="absolute top-8 right-8">
        <LanguageSwitcher />
      </div>
      <h1 className="text-3xl font-bold">{t('appTitle')}</h1>
      <p className="mt-2 text-neutral-600">{t('tagline')}</p>
      {status && <p data-testid="health">{t('healthServer', { status })}</p>}
      {error && <p data-testid="health-error">{error}</p>}
    </main>
  )
}
