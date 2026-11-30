import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api'
import i18n from '../i18n'
import {
  LOCAL_GAME_KEY,
  readLocalGame,
  writeLocalGame,
} from '../local/localGameStorage'
import { createLocalGame, toPersisted } from '../local/localEngine'
import { writeNickname } from '../storage'
import GameApp from './GameApp'

const { createGame, resolveCode } = vi.hoisted(() => ({
  createGame: vi.fn(),
  resolveCode: vi.fn(),
}))

vi.mock('../api', async () => {
  const actual = await vi.importActual<typeof import('../api')>('../api')
  return { ...actual, createGame, resolveCode }
})

vi.mock('./GameRouter', () => ({
  default: ({ gameId, nickname }: { gameId: string; nickname: string }) => (
    <div data-testid="lobby">
      lobby {gameId} {nickname}
    </div>
  ),
}))

function fakeLocalStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() {
      return store.size
    },
    clear: () => {
      store.clear()
    },
    getItem: (key) => store.get(key) ?? null,
    key: (index) => [...store.keys()][index] ?? null,
    removeItem: (key) => {
      store.delete(key)
    },
    setItem: (key, value) => {
      store.set(key, value)
    },
  }
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  window.history.pushState({}, '', '/')
})

beforeEach(async () => {
  vi.stubGlobal('localStorage', fakeLocalStorage())
  await i18n.changeLanguage('en')
})

describe('GameApp routing', () => {
  it('starts on the splash screen', () => {
    render(<GameApp />)
    expect(screen.getByRole('heading', { name: 'The Hat' })).toBeInTheDocument()
  })

  it('routes Splash → Nickname → Lobby after creating a game', async () => {
    createGame.mockResolvedValue({
      id: 'g1',
      joinCode: 'HATX7',
      link: 'http://h/?code=HATX7',
    })
    render(<GameApp />)

    fireEvent.click(screen.getByRole('button', { name: '+ Create game' }))

    expect(
      await screen.findByRole('heading', { name: "What's your name?" }),
    ).toBeInTheDocument()
    expect(screen.getByText('Your game HATX7')).toBeInTheDocument()
    expect(window.location.search).toBe('?code=HATX7')

    fireEvent.change(screen.getByLabelText('Your nickname'), {
      target: { value: 'Mara' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Enter lobby ▶' }))

    expect(screen.getByTestId('lobby')).toHaveTextContent('lobby g1 Mara')
  })

  it('writes ?code= on join resolve and strips it when leaving the nickname screen', async () => {
    resolveCode.mockResolvedValue({ id: 'g2', link: 'http://h/?code=ABCDE' })
    render(<GameApp />)

    fireEvent.change(screen.getByLabelText('Join with a code'), {
      target: { value: 'abcde' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Join game' }))

    expect(await screen.findByText('Joining game ABCDE')).toBeInTheDocument()
    expect(window.location.search).toBe('?code=ABCDE')

    fireEvent.click(screen.getByRole('button', { name: '← Back' }))
    expect(window.location.search).toBe('')
  })

  it('resolves a join code on the way to the Nickname screen', async () => {
    resolveCode.mockResolvedValue({ id: 'g2', link: 'http://h/?code=ABCDE' })
    render(<GameApp />)

    fireEvent.change(screen.getByLabelText('Join with a code'), {
      target: { value: 'abcde' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Join game' }))

    expect(await screen.findByText('Joining game ABCDE')).toBeInTheDocument()
    expect(resolveCode).toHaveBeenCalledWith('ABCDE')
  })

  it('auto-joins into the lobby from a ?code= link when a nickname is saved', async () => {
    writeNickname('Mara')
    resolveCode.mockResolvedValue({ id: 'g2', link: 'http://h/?code=ABCDE' })
    window.history.pushState({}, '', '/?code=ABCDE')
    render(<GameApp />)

    expect(await screen.findByTestId('lobby')).toHaveTextContent(
      'lobby g2 Mara',
    )
    expect(resolveCode).toHaveBeenCalledWith('ABCDE')
  })

  it('auto-resolves a ?code= link to the nickname screen when no nickname is saved', async () => {
    resolveCode.mockResolvedValue({ id: 'g2', link: 'http://h/?code=ABCDE' })
    window.history.pushState({}, '', '/?code=ABCDE')
    render(<GameApp />)

    expect(await screen.findByText('Joining game ABCDE')).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: "What's your name?" }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Join game' })).toBeNull()
  })

  it('falls back to the splash with the code prefilled when auto-resolve fails', async () => {
    resolveCode.mockRejectedValue(
      new ApiError('GAME_NOT_FOUND', { status: 404 }),
    )
    window.history.pushState({}, '', '/?code=ABCDE')
    render(<GameApp />)

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'The Hat' })).toBeInTheDocument()
    expect(screen.getByLabelText('Join with a code')).toHaveValue('ABCDE')
  })

  it('shows a translated error and stays on splash when create fails', async () => {
    createGame.mockRejectedValue(new ApiError('CREATE_FAILED', { status: 500 }))
    render(<GameApp />)

    fireEvent.click(screen.getByRole('button', { name: '+ Create game' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "couldn't create a game — please try again",
    )
    expect(screen.getByRole('heading', { name: 'The Hat' })).toBeInTheDocument()
  })

  it('re-translates a splash error after a language switch', async () => {
    createGame.mockRejectedValue(new ApiError('CREATE_FAILED', { status: 500 }))
    render(<GameApp />)
    fireEvent.click(screen.getByRole('button', { name: '+ Create game' }))
    const alert = await screen.findByRole('alert')
    const english = alert.textContent

    await act(async () => {
      await i18n.changeLanguage('uk')
    })

    // Raw textContent: Ukrainian binds em dashes with a no-break space, which
    // toHaveTextContent would normalize away on one side only.
    expect(screen.getByRole('alert').textContent).toContain(
      i18n.t('errors:createFailed'),
    )
    expect(screen.getByRole('alert').textContent).not.toBe(english)
  })

  it('returns to the splash and clears the error from the nickname screen', async () => {
    createGame.mockResolvedValue({
      id: 'g1',
      joinCode: 'HATX7',
      link: 'http://h/?code=HATX7',
    })
    render(<GameApp />)

    fireEvent.click(screen.getByRole('button', { name: '+ Create game' }))
    await screen.findByRole('heading', { name: "What's your name?" })

    fireEvent.click(screen.getByRole('button', { name: '← Back' }))
    expect(screen.getByRole('heading', { name: 'The Hat' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('opens the local lobby from Play on this device', async () => {
    render(<GameApp />)
    fireEvent.click(screen.getByRole('button', { name: 'Play on this device' }))
    expect(
      await screen.findByRole('heading', { name: 'Lobby' }),
    ).toBeInTheDocument()
    expect(localStorage.getItem(LOCAL_GAME_KEY)).toBeTruthy()
  })

  it('keeps the local game when the language changes', async () => {
    render(<GameApp />)
    fireEvent.click(screen.getByRole('button', { name: 'Play on this device' }))
    await screen.findByRole('heading', { name: 'Lobby' })
    const before = readLocalGame()
    expect(before).not.toBeNull()

    await act(async () => {
      await i18n.changeLanguage('uk')
    })

    expect(readLocalGame()?.id).toBe(before?.id)
  })

  it('offers Resume when a persisted local game exists', () => {
    writeLocalGame(toPersisted(createLocalGame('Mara', Date.now())))
    render(<GameApp />)
    expect(
      screen.getByRole('button', { name: 'Resume game' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Start over' }),
    ).toBeInTheDocument()
  })

  it('returns to full splash after abandoning a resumable local game', async () => {
    writeLocalGame(toPersisted(createLocalGame('Old', Date.now())))
    render(<GameApp />)

    fireEvent.click(screen.getByRole('button', { name: 'Start over' }))
    fireEvent.click(screen.getByRole('button', { name: 'Abandon and return' }))

    expect(
      await screen.findByRole('button', { name: '+ Create game' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Play on this device' }),
    ).toBeInTheDocument()
    expect(localStorage.getItem(LOCAL_GAME_KEY)).toBeNull()
  })
})
