/** Read the Join code from the current URL (`?code=`), uppercased. */
export function codeFromUrl(): string {
  return (
    new URLSearchParams(window.location.search).get('code')?.toUpperCase() ?? ''
  )
}

/** Persist the Join code in the URL so hard refresh can silently resume (ADR 0019). */
export function writeCodeToUrl(code: string): void {
  const url = new URL(window.location.href)
  url.searchParams.set('code', code)
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
}

/** Strip `?code=` when Leave abandons Online resume on this browser (ADR 0019). */
export function stripCodeFromUrl(): void {
  const url = new URL(window.location.href)
  if (!url.searchParams.has('code')) {
    return
  }
  url.searchParams.delete('code')
  const search = url.searchParams.toString()
  window.history.replaceState(
    {},
    '',
    `${url.pathname}${search ? `?${search}` : ''}${url.hash}`,
  )
}
