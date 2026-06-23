export type ApiErrorCode = 'HEALTH_CHECK_FAILED'

export class ApiError extends Error {
  readonly code: ApiErrorCode
  readonly params?: Record<string, string | number>

  constructor(code: ApiErrorCode, params?: Record<string, string | number>) {
    super(code)
    this.name = 'ApiError'
    this.code = code
    this.params = params
  }
}

export async function fetchHealth(): Promise<string> {
  const res = await fetch('/api/health')
  if (!res.ok) {
    throw new ApiError('HEALTH_CHECK_FAILED', { status: res.status })
  }
  const data = (await res.json()) as { status: string }
  return data.status
}
