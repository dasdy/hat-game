import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { GameView } from '../gameView'
import GameInfoPanel from './GameInfoPanel'

/**
 * GameInfoDrawer surfaces the frozen Game settings and the roster on demand during Play (issue 72),
 * plus the Entries guessed this Turn (issue 73). On lg+ viewports the same content is shown inline
 * (PlayView sidebar or DrawingPlayLayout timer column); this drawer is the narrow-viewport fallback.
 *
 * `initialOpen` is a dev-only affordance for screenshot gallery captures below the lg breakpoint.
 *
 * `trigger` picks the button: `pill` is the small labelled ⓘ pill the changeover header uses, `icon`
 * is the square ⓘ button that sits at the end of the play dock beside Got it and Discard.
 *
 * `allWidths` is for screens that drop the lg+ inline sidebar (the drawing easel and the Turn
 * changeover): the trigger and the drawer stay available on lg+ too. Without it both hide on lg+,
 * where PlayView shows the same content as a sidebar.
 */
export default function GameInfoDrawer({
  view,
  initialOpen = false,
  trigger = 'icon',
  allWidths = false,
}: {
  view: GameView
  initialOpen?: boolean
  trigger?: 'pill' | 'icon'
  allWidths?: boolean
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(initialOpen)
  const [shown, setShown] = useState(initialOpen)
  const closeRef = useRef<HTMLButtonElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  const close = useCallback(() => {
    setShown(false)
    setOpen(false)
    triggerRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!open) {
      return
    }
    const raf = requestAnimationFrame(() => {
      setShown(true)
    })
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        close()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', onKey)
    }
  }, [open, close])

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          setOpen(true)
        }}
        aria-expanded={open}
        aria-label={trigger === 'icon' ? t('flow.play.info.open') : undefined}
        className={
          trigger === 'pill'
            ? `border-ink text-ink flex shrink-0 items-center gap-1.5 rounded-full border-[3px] bg-white px-3 py-1 text-sm font-bold shadow-[3px_3px_0_#1a1a2e] ${allWidths ? '' : 'lg:hidden'}`
            : `border-ink text-ink flex min-h-14 w-14 shrink-0 items-center justify-center self-stretch rounded-2xl border-4 bg-white text-2xl leading-none font-bold shadow-[4px_4px_0_#1a1a2e] transition-[transform,box-shadow] duration-150 active:translate-x-0.5 active:translate-y-0.5 active:shadow-[2px_2px_0_#1a1a2e] motion-reduce:transition-none ${allWidths ? '' : 'lg:hidden'}`
        }
      >
        <span aria-hidden className="leading-none">
          ⓘ
        </span>
        {trigger === 'pill' && t('flow.play.info.open')}
      </button>

      {open && (
        <div className={`fixed inset-0 z-40 ${allWidths ? '' : 'lg:hidden'}`}>
          <button
            type="button"
            tabIndex={-1}
            aria-label={t('flow.play.info.close')}
            onClick={close}
            className={`absolute inset-0 bg-[#1a1a2e]/50 transition-opacity duration-300 motion-reduce:transition-none ${shown ? 'opacity-100' : 'opacity-0'}`}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={t('flow.play.info.title')}
            className={`border-ink absolute top-0 right-0 flex h-full w-[min(88%,380px)] flex-col border-l-[5px] bg-white transition-transform duration-300 motion-reduce:transition-none ${shown ? 'translate-x-0' : 'translate-x-full'}`}
          >
            <header className="border-ink flex items-center gap-3 border-b-4 px-5 py-4">
              <span className="text-2xl">🎩</span>
              <h2 className="text-xl font-bold">{t('flow.play.info.title')}</h2>
              <button
                ref={closeRef}
                type="button"
                onClick={close}
                aria-label={t('flow.play.info.close')}
                className="border-ink ml-auto flex h-9 w-9 items-center justify-center rounded-full border-[3px] bg-white text-lg font-bold"
              >
                ✕
              </button>
            </header>

            <div className="overflow-y-auto">
              <GameInfoPanel view={view} />
            </div>
          </aside>
        </div>
      )}
    </>
  )
}
