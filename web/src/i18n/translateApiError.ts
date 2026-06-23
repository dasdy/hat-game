import { ApiError, type ApiErrorCode } from '../api'
import i18n from './index'

const apiErrorKeys: Record<ApiErrorCode, string> = {
  HEALTH_CHECK_FAILED: 'errors:healthCheckFailed',
}

export function translateApiError(err: unknown): string {
  if (err instanceof ApiError) {
    const key = apiErrorKeys[err.code]
    return i18n.t(key, err.params)
  }
  if (err instanceof Error) {
    return err.message
  }
  return i18n.t('errors:unknown')
}
