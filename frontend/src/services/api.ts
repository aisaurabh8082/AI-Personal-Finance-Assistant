const apiBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim().replace(/\/+$/, '') ?? ''

export function apiRequest(endpoint: string, options: RequestInit) {
  if (!apiBaseUrl) throw new Error('VITE_API_BASE_URL is not configured.')
  return fetch(apiBaseUrl + endpoint, options)
}
