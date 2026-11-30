import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import LanguageSwitcher from '../../components/LanguageSwitcher'
import {
  RoundScoreScreen,
  DescriberScreen,
  EntryScreen,
  FinalScreen,
  GuesserScreen,
  HandoffScreen,
  LobbyScreen,
  ReconnectScreen,
  RecapScreen,
  ScribbleScreen,
  SplashScreen,
} from './screens'

/**
 * ToyboxApp is the visual rail for the whole game flow (design export, Toybox theme). A
 * left nav switches between the 11 screens; each screen is a presentational skeleton with
 * mock data. No server state is wired yet — this is the embed/architecture slice of
 * ADR 0001 (single binary serves the built assets).
 */

type ScreenId =
  | 'splash'
  | 'lobby'
  | 'entry'
  | 'handoff'
  | 'describe'
  | 'guess'
  | 'recap'
  | 'scribble'
  | 'round'
  | 'final'
  | 'reconnect'

const SCREENS: {
  id: ScreenId
  num: string
  isNew?: boolean
  render: () => JSX.Element
}[] = [
  { id: 'splash', num: '01', render: () => <SplashScreen /> },
  { id: 'lobby', num: '02', render: () => <LobbyScreen /> },
  { id: 'entry', num: '03', render: () => <EntryScreen /> },
  { id: 'handoff', num: '04', isNew: true, render: () => <HandoffScreen /> },
  { id: 'describe', num: '05', render: () => <DescriberScreen /> },
  { id: 'guess', num: '06', render: () => <GuesserScreen /> },
  { id: 'recap', num: '07', isNew: true, render: () => <RecapScreen /> },
  { id: 'scribble', num: '08', render: () => <ScribbleScreen /> },
  { id: 'round', num: '09', render: () => <RoundScoreScreen /> },
  { id: 'final', num: '10', render: () => <FinalScreen /> },
  { id: 'reconnect', num: '11', render: () => <ReconnectScreen /> },
]

export default function ToyboxApp() {
  const { t } = useTranslation()
  const [screen, setScreen] = useState<ScreenId>(
    // PROTOTYPE (issue 85): `?screen=lobby` deep-links straight to a screen.
    () =>
      SCREENS.find(
        (s) =>
          s.id === new URLSearchParams(window.location.search).get('screen'),
      )?.id ?? 'splash',
  )
  const active = SCREENS.find((s) => s.id === screen) ?? SCREENS[0]

  return (
    <div className="bg-cream text-ink flex h-screen w-full overflow-hidden">
      <aside className="bg-ink text-cream flex w-[220px] flex-none flex-col gap-1 px-4 py-[22px]">
        <div className="mb-0.5 flex items-center gap-2">
          <div className="border-cream bg-toy-red flex h-[30px] w-[30px] items-center justify-center rounded-lg border-[3px] text-base">
            🎩
          </div>
          <div className="text-[22px] font-bold tracking-wide">
            {t('toybox.brand')}
          </div>
        </div>
        <div className="text-ink-muted mb-3.5 text-[13px] font-medium tracking-wide">
          {t('toybox.flowLabel')}
        </div>
        <nav className="flex flex-col gap-1">
          {SCREENS.map((s) => {
            const isActive = s.id === screen
            return (
              <button
                key={s.id}
                onClick={() => {
                  setScreen(s.id)
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-[15px] font-semibold ${isActive ? 'bg-toy-yellow text-ink' : 'text-cream'}`}
              >
                <span className="text-ink-muted w-[18px] text-[13px] font-semibold">
                  {s.num}
                </span>
                <span className="flex-1 text-left">
                  {t(`toybox.nav.${s.id}`)}
                </span>
                {s.isNew && (
                  <span className="bg-toy-green rounded-md px-1.5 py-0.5 text-[13px] font-bold tracking-wide text-white">
                    {t('toybox.tagNew')}
                  </span>
                )}
              </button>
            )
          })}
        </nav>
      </aside>
      <main className="relative flex-1 overflow-auto">
        {/* Top-right, matching the real app — clear of the Game-info drawer trigger (bottom-left). */}
        <div className="bg-cream/80 absolute top-4 right-4 z-10 rounded-lg px-2.5 py-1">
          <LanguageSwitcher />
        </div>
        {active.render()}
      </main>
    </div>
  )
}
