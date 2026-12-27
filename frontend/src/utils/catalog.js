export const NA = 'Information not available'

export function isDemoProduct(product) {
  if (!product) return false
  if (product.is_sample === true) return true
  const id = String(product.id || '').toLowerCase()
  if (id.startsWith('sample-')) return true
  const source = String(product.source || '').toLowerCase()
  return (
    source.includes('sample dataset') ||
    source.includes('demo catalog') ||
    source.includes('(demo)')
  )
}

export function filterCatalogProducts(products, presentationMode = false) {
  const list = Array.isArray(products) ? products : []
  if (!presentationMode) return list
  return list.filter((p) => !isDemoProduct(p))
}

export function getCategories(products) {
  const set = new Set()
  ;(products || []).forEach((p) => {
    if (p?.category && String(p.category).trim()) {
      set.add(String(p.category).trim())
    }
  })
  return ['All', ...Array.from(set).sort((a, b) => a.localeCompare(b))]
}

export function isSafeHttpUrl(url) {
  if (!url || typeof url !== 'string') return false
  return /^https?:\/\/\S+$/i.test(url.trim())
}

export function formatPrice(price, currency = 'USD') {
  if (price === null || price === undefined || price === '') return NA
  const num = Number(price)
  if (Number.isNaN(num)) return NA
  return `$${num.toLocaleString()} ${currency || 'USD'}`
}

export function getSourceMeta(product) {
  const raw = String(product?.source || '').trim()
  const lower = raw.toLowerCase()

  if (isDemoProduct(product)) {
    return {
      key: 'sample',
      label: 'Reference Sample',
      detail: 'Built-in sample record (not externally verified)',
      className: 'bg-amber-50 text-amber-800 border-amber-200',
    }
  }
  if (lower.startsWith('public url metadata') || (isSafeHttpUrl(product?.url) && lower.includes('url'))) {
    const match = raw.match(/\(([^)]+)\)/)
    return {
      key: 'external',
      label: 'External Source',
      detail: match ? match[1] : raw || 'Public product URL',
      className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    }
  }
  if (lower.startsWith('uploaded file')) {
    const match = raw.match(/\(([^)]+)\)/)
    return {
      key: 'uploaded',
      label: 'Imported Dataset',
      detail: match ? match[1] : 'Uploaded CSV/JSON file',
      className: 'bg-teal-50 text-teal-800 border-teal-200',
    }
  }
  if (lower.includes('manual')) {
    return {
      key: 'manual',
      label: 'Manual Entry',
      detail: 'User-entered record',
      className: 'bg-stone-100 text-stone-700 border-stone-200',
    }
  }
  return {
    key: 'other',
    label: raw ? 'Stored Source' : 'Unknown Source',
    detail: raw || NA,
    className: 'bg-stone-100 text-stone-700 border-stone-200',
  }
}

export function matchesProductQuery(product, query) {
  const q = String(query || '').trim().toLowerCase()
  if (!q) return true
  const haystack = [
    product?.name,
    product?.brand,
    product?.category,
    product?.description,
    ...(Array.isArray(product?.features) ? product.features : []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  return haystack.includes(q)
}

export function sortProducts(list, sortBy) {
  const copy = [...list]
  switch (sortBy) {
    case 'price_asc':
      return copy.sort((a, b) => (a.price ?? Number.POSITIVE_INFINITY) - (b.price ?? Number.POSITIVE_INFINITY))
    case 'price_desc':
      return copy.sort((a, b) => (b.price ?? -1) - (a.price ?? -1))
    case 'name_asc':
      return copy.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
    case 'relevance':
    default:
      return copy.sort((a, b) => (b.relevance_score ?? 0) - (a.relevance_score ?? 0))
  }
}

export function isComparisonVisible(comparison, visibleIdsSet, presentationMode) {
  if (!presentationMode) return true
  const ids = comparison?.product_ids || (comparison?.rankings || []).map((r) => r?.product?.id).filter(Boolean)
  if (ids.length === 0) return false
  return ids.every((id) => visibleIdsSet.has(id))
}
