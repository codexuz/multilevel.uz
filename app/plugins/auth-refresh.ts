import { refreshSession } from '~/services/http'

// Silent token refresh: when any API call 401s, hit /api/auth/refresh once and let
// ofetch retry the original request with the new access cookie. (Uploads renew the same way,
// through the same shared refresh: services/http.ts.)
export default defineNuxtPlugin(() => {
  if (import.meta.server) return

  globalThis.$fetch = $fetch.create({
    retry: 1,
    retryStatusCodes: [401],
    async onResponseError({ request, response }) {
      const url = typeof request === 'string' ? request : request.url
      if (response.status !== 401 || url.includes('/api/auth/')) return
      await refreshSession()
    }
  })
})
