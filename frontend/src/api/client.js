const API_BASE = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').replace(/\/$/, '')

let unauthorizedHandler = null

export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn
}

async function request(path, options = {}, { skipAuthRedirect = false } = {}) {
  const url = `${API_BASE}${path}`
  const isFormData = options.body instanceof FormData
  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(options.headers || {}),
  }

  let response
  try {
    response = await fetch(url, {
      ...options,
      headers,
      credentials: 'include',
    })
  } catch (err) {
    throw new Error(`Unable to reach backend API at ${API_BASE}. Make sure FastAPI is running.`)
  }

  if (!response.ok) {
    let detail = `Request failed (${response.status})`
    try {
      const data = await response.json()
      if (data?.detail) detail = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail)
    } catch {
      // ignore json parse error
    }
    if (response.status === 401 && !skipAuthRedirect && typeof unauthorizedHandler === 'function') {
      unauthorizedHandler(detail)
    }
    const err = new Error(detail)
    err.status = response.status
    throw err
  }

  const contentType = response.headers.get('content-type') || ''
  if (contentType.includes('application/json')) {
    return response.json()
  }
  return response.text()
}

export const api = {
  baseUrl: API_BASE,
  health: () => request('/health', {}, { skipAuthRedirect: true }),

  // Authentication
  signup: (payload) =>
    request('/auth/signup', { method: 'POST', body: JSON.stringify(payload) }, { skipAuthRedirect: true }),
  login: (payload) =>
    request('/auth/login', { method: 'POST', body: JSON.stringify(payload) }, { skipAuthRedirect: true }),
  logout: () =>
    request('/auth/logout', { method: 'POST' }, { skipAuthRedirect: true }),
  me: () =>
    request('/auth/me', {}, { skipAuthRedirect: true }),

  // Application endpoints (all protected by HttpOnly JWT cookie)
  dashboard: () => request('/dashboard'),
  getProducts: (category) =>
    request(`/products${category && category !== 'All' ? `?category=${encodeURIComponent(category)}` : ''}`),
  createProduct: (payload) =>
    request('/products', { method: 'POST', body: JSON.stringify(payload) }),
  deleteProduct: (id) =>
    request(`/products/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  uploadDataset: (file) => {
    const form = new FormData()
    form.append('file', file)
    return request('/upload', { method: 'POST', body: form })
  },
  research: (payload) =>
    request('/research', { method: 'POST', body: JSON.stringify(payload) }),
  chat: (payload) =>
    request('/chat', { method: 'POST', body: JSON.stringify(payload) }),
  compare: (payload) =>
    request('/compare', { method: 'POST', body: JSON.stringify(payload) }),
  getHistory: () => request('/history'),
  getHistoryItem: (id) => request(`/history/${encodeURIComponent(id)}`),
  deleteHistoryItem: (id) =>
    request(`/history/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  analyzeReviews: (payload) =>
    request('/reviews/analyze', { method: 'POST', body: JSON.stringify(payload) }),
  recommend: (payload) =>
    request('/recommendations', { method: 'POST', body: JSON.stringify(payload) }),
  generateReport: (payload) =>
    request('/reports/generate', { method: 'POST', body: JSON.stringify(payload) }),
  getReports: () => request('/reports'),
  downloadReportUrl: (id, format = 'markdown') =>
    `${API_BASE}/reports/${encodeURIComponent(id)}/download?format=${encodeURIComponent(format)}`,
  downloadReport: async (id, format = 'markdown') => {
    const url = `${API_BASE}/reports/${encodeURIComponent(id)}/download?format=${encodeURIComponent(format)}`
    const response = await fetch(url, { credentials: 'include' })
    if (!response.ok) {
      let detail = `Download failed (${response.status})`
      try {
        const data = await response.json()
        if (data?.detail) detail = data.detail
      } catch {
        // ignore
      }
      if (response.status === 401 && typeof unauthorizedHandler === 'function') {
        unauthorizedHandler(detail)
      }
      throw new Error(detail)
    }
    const blob = await response.blob()
    const ext = format.toLowerCase() === 'json' ? 'json' : 'md'
    const blobUrl = window.URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = blobUrl
    a.download = `report-${id}.${ext}`
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.URL.revokeObjectURL(blobUrl)
  },
}
