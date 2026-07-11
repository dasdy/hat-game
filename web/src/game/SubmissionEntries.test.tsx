import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import type { MyEntry } from './gameView'
import SubmissionEntries from './SubmissionEntries'

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

function renderEntries(props: {
  entries?: MyEntry[]
  limit?: number
  connectionOffline?: boolean
  onSubmit?: (text: string) => void
  onEdit?: (id: string, text: string) => void
  onRemove?: (id: string) => void
}) {
  return render(
    <SubmissionEntries
      entries={props.entries ?? []}
      limit={props.limit ?? 5}
      connectionOffline={props.connectionOffline ?? false}
      onSubmit={props.onSubmit ?? vi.fn()}
      onEdit={props.onEdit ?? vi.fn()}
      onRemove={props.onRemove ?? vi.fn()}
    />,
  )
}

describe('SubmissionEntries', () => {
  it('submits a trimmed entry via the Save button and clears the draft', () => {
    const onSubmit = vi.fn()
    renderEntries({ onSubmit })

    const input = screen.getByPlaceholderText(/Entry 1/)
    fireEvent.change(input, { target: { value: '  cat  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(onSubmit).toHaveBeenCalledWith('cat')
    expect(input).toHaveValue('')
  })

  it('submits an entry on Enter', () => {
    const onSubmit = vi.fn()
    renderEntries({ onSubmit })

    const input = screen.getByPlaceholderText(/Entry 1/)
    fireEvent.change(input, { target: { value: 'dog' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(onSubmit).toHaveBeenCalledWith('dog')
  })

  it('ignores a blank draft and disables Save', () => {
    const onSubmit = vi.fn()
    renderEntries({ onSubmit })

    const input = screen.getByPlaceholderText(/Entry 1/)
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('hides the input and shows the done note once the limit is reached', () => {
    renderEntries({
      limit: 2,
      entries: [
        { id: 'e1', text: 'cat' },
        { id: 'e2', text: 'dog' },
      ],
    })

    expect(screen.queryByPlaceholderText(/Entry/)).not.toBeInTheDocument()
    expect(screen.getByText(/All your entries are in/)).toBeInTheDocument()
  })

  it('edits an existing entry via the pencil control', () => {
    const onEdit = vi.fn()
    renderEntries({
      limit: 2,
      entries: [{ id: 'e1', text: 'Marie Curei' }],
      onEdit,
    })

    fireEvent.click(screen.getByRole('button', { name: 'Edit entry' }))
    const input = screen.getByDisplayValue('Marie Curei')
    fireEvent.change(input, { target: { value: 'Marie Curie' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(onEdit).toHaveBeenCalledWith('e1', 'Marie Curie')
  })

  it('does not emit an edit when the text is unchanged', () => {
    const onEdit = vi.fn()
    renderEntries({
      limit: 2,
      entries: [{ id: 'e1', text: 'cat' }],
      onEdit,
    })

    fireEvent.click(screen.getByRole('button', { name: 'Edit entry' }))
    const input = screen.getByDisplayValue('cat')
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(onEdit).not.toHaveBeenCalled()
  })

  it('removes an entry via the delete control', () => {
    const onRemove = vi.fn()
    renderEntries({
      limit: 2,
      entries: [{ id: 'e1', text: 'cat' }],
      onRemove,
    })

    fireEvent.click(screen.getByRole('button', { name: 'Remove entry' }))
    expect(onRemove).toHaveBeenCalledWith('e1')
  })

  it('disables edit and delete controls when the connection is offline', () => {
    renderEntries({
      limit: 2,
      entries: [{ id: 'e1', text: 'cat' }],
      connectionOffline: true,
    })

    expect(screen.getByRole('button', { name: 'Edit entry' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Remove entry' })).toBeDisabled()
  })
})
