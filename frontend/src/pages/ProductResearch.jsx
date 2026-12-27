import React, { useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Database,
  ExternalLink,
  Link2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react'
import { api } from '../api/client'
import { InfoCallout } from '../components/StatusBadge'
import {
  NA,
  filterCatalogProducts,
  formatPrice,
  getCategories,
  getSourceMeta,
  isDemoProduct,
  isSafeHttpUrl,
  matchesProductQuery,
  sortProducts,
} from '../utils/catalog'

const FIELD_LABELS = {
  brand: 'Brand',
  price: 'Price',
  description: 'Description',
  specifications: 'Specifications',
  features: 'Features',
  performance: 'Performance',
  durability: 'Durability',
  battery_life: 'Battery Life',
  reviews: 'Customer Reviews',
  url: 'Source URL',
}

const RESULTS_PER_PAGE = 6
const CATALOG_PER_PAGE = 10

function getMissingFields(product) {
  const list = Array.isArray(product?.missing_fields)
    ? [...product.missing_fields]
    : Object.keys(FIELD_LABELS).filter((key) => {
        if (key === 'url') return false
        const val = product?.[key]
        return (
          val === null ||
          val === undefined ||
          val === '' ||
          val === NA ||
          (Array.isArray(val) && val.length === 0) ||
          (typeof val === 'object' && !Array.isArray(val) && Object.keys(val).length === 0)
        )
      })

  if (!isSafeHttpUrl(product?.url) && !list.includes('url')) {
    list.push('url')
  }
  return [...new Set(list)]
}

function getSpecRows(product) {
  const rows = []
  const seenKeys = new Set()
  const specs = product?.specifications || {}
  Object.entries(specs).forEach(([k, v]) => {
    const val = v !== null && v !== undefined && String(v).trim() !== '' ? String(v).trim() : NA
    rows.push({ label: k, value: val })
    seenKeys.add(k.trim().toLowerCase())
  })
  ;[
    ['Battery Life', product?.battery_life],
    ['Performance', product?.performance],
    ['Durability', product?.durability],
  ].forEach(([label, value]) => {
    if (!seenKeys.has(label.toLowerCase()) && value && String(value).trim() !== '') {
      rows.push({ label, value: String(value).trim() })
    }
  })
  return rows
}

// --- Safe pure-React Markdown renderer (no raw Markdown or HTML tags) ---
function sanitizeText(input) {
  return String(input || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?[^>]+(>|$)/g, '')
}

function renderInline(text, keyPrefix = 'in') {
  const cleaned = sanitizeText(text)
  const nodes = []
  const tokenRegex =
    /(\[[^\]]+\]\((https?:\/\/[^\s)]+)\)|\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*\n]+\*|(?<!\w)_[^_\n]+_(?!\w))/g

  let lastIndex = 0
  let match
  let idx = 0

  while ((match = tokenRegex.exec(cleaned)) !== null) {
    if (match.index > lastIndex) nodes.push(cleaned.slice(lastIndex, match.index))
    const token = match[0]
    const key = `${keyPrefix}-${idx++}`

    if (token.startsWith('[')) {
      const lm = token.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/)
      if (lm) {
        nodes.push(
          <a
            key={key}
            href={lm[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="text-teal-700 underline decoration-teal-300 underline-offset-2 hover:text-teal-900"
          >
            {lm[1]}
          </a>
        )
      } else {
        nodes.push(token)
      }
    } else if (token.startsWith('**') || token.startsWith('__')) {
      nodes.push(
        <strong key={key} className="font-semibold text-[#1f2933]">
          {token.slice(2, -2)}
        </strong>
      )
    } else if (token.startsWith('`')) {
      nodes.push(
        <code
          key={key}
          className="rounded bg-[#f2f1ec] px-1.5 py-0.5 text-[12px] font-mono text-[#1f2933]"
        >
          {token.slice(1, -1)}
        </code>
      )
    } else if (token.startsWith('*') || token.startsWith('_')) {
      nodes.push(
        <em key={key} className="italic text-[#323f4b]">
          {token.slice(1, -1)}
        </em>
      )
    }
    lastIndex = tokenRegex.lastIndex
  }
  if (lastIndex < cleaned.length) nodes.push(cleaned.slice(lastIndex))
  return nodes
}

function isTableSeparator(line) {
  return /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(line.trim())
}

function splitTableRow(line) {
  let trimmed = line.trim()
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1)
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1)
  return trimmed.split('|').map((cell) => cell.trim())
}

function MarkdownView({ content }) {
  const cleaned = sanitizeText(content).replace(/\r\n/g, '\n')
  const lines = cleaned.split('\n')
  const blocks = []
  let i = 0

  while (i < lines.length) {
    const trimmed = lines[i].trim()
    if (!trimmed) {
      i += 1
      continue
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className="my-3 border-[#e5e3dc]" />)
      i += 1
      continue
    }
    const hm = trimmed.match(/^(#{1,4})\s+(.+)$/)
    if (hm) {
      const level = hm[1].length
      blocks.push(
        <h5
          key={`h-${i}`}
          className={
            level <= 2
              ? 'text-sm font-bold text-[#1f2933] mt-3 first:mt-0'
              : 'text-xs font-bold uppercase tracking-wide text-teal-800 mt-3 first:mt-0'
          }
        >
          {renderInline(hm[2], `h-${i}`)}
        </h5>
      )
      i += 1
      continue
    }
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(trimmed)
      const rows = []
      i += 2
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        rows.push(splitTableRow(lines[i]))
        i += 1
      }
      blocks.push(
        <div key={`tbl-${i}`} className="overflow-x-auto my-2 rounded-lg border border-[#e5e3dc]">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-[#f2f1ec] text-[#323f4b]">
              <tr>
                {headers.map((h, hi) => (
                  <th key={hi} className="px-3 py-2 font-semibold border-b border-[#e5e3dc]">
                    {renderInline(h, `th-${i}-${hi}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eceae4] bg-white">
              {rows.map((r, ri) => (
                <tr key={ri}>
                  {headers.map((_, ci) => (
                    <td key={ci} className="px-3 py-2 text-[#3e4c59] align-top">
                      {renderInline(r[ci] ?? NA, `td-${i}-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
      continue
    }
    if (trimmed.startsWith('>')) {
      const ql = []
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        ql.push(lines[i].trim().replace(/^>\s?/, ''))
        i += 1
      }
      blocks.push(
        <blockquote
          key={`bq-${i}`}
          className="rounded-lg border-l-4 border-teal-600 bg-teal-50/60 px-3 py-2 text-xs text-teal-950"
        >
          {renderInline(ql.join(' '), `bq-${i}`)}
        </blockquote>
      )
      continue
    }
    if (/^[-*•]\s+/.test(trimmed)) {
      const items = []
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''))
        i += 1
      }
      blocks.push(
        <ul key={`ul-${i}`} className="list-disc pl-5 space-y-1 text-sm text-[#3e4c59]">
          {items.map((item, li) => (
            <li key={li}>{renderInline(item, `ul-${i}-${li}`)}</li>
          ))}
        </ul>
      )
      continue
    }
    if (/^\d+\.\s+/.test(trimmed)) {
      const items = []
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''))
        i += 1
      }
      blocks.push(
        <ol key={`ol-${i}`} className="list-decimal pl-5 space-y-1 text-sm text-[#3e4c59]">
          {items.map((item, li) => (
            <li key={li}>{renderInline(item, `ol-${i}-${li}`)}</li>
          ))}
        </ol>
      )
      continue
    }
    const paraLines = []
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,4}\s+|[-*•]\s+|\d+\.\s+|>\s?|(-{3,}|\*{3,}|_{3,})$)/.test(lines[i].trim()) &&
      !(lines[i].trim().includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      paraLines.push(lines[i].trim())
      i += 1
    }
    blocks.push(
      <p key={`p-${i}`} className="text-sm text-[#3e4c59] leading-relaxed">
        {renderInline(paraLines.join(' '), `p-${i}`)}
      </p>
    )
  }

  return <div className="space-y-2">{blocks}</div>
}

function splitAssessmentPreview(text) {
  const cleaned = sanitizeText(text).trim()
  if (!cleaned) return { preview: '', isTruncated: false }
  const blocks = cleaned.split(/\n{2,}/)
  if (blocks.length <= 2 && cleaned.length <= 500) {
    return { preview: cleaned, isTruncated: false }
  }
  const kept = []
  let chars = 0
  for (const b of blocks) {
    if (kept.length >= 2 || (kept.length >= 1 && chars + b.length > 480)) break
    kept.push(b)
    chars += b.length
  }
  return { preview: kept.join('\n\n'), isTruncated: kept.length < blocks.length }
}

function PaginationControls({ page, totalPages, totalItems, pageSize, onPageChange }) {
  if (totalPages <= 1) return null
  const start = (page - 1) * pageSize + 1
  const end = Math.min(page * pageSize, totalItems)
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#eceae4] text-xs text-[#52606d]">
      <span>
        Showing {start}–{end} of {totalItems}
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, page - 1))}
          disabled={page === 1}
          className="btn-secondary px-2.5 py-1.5 text-xs"
          aria-label="Previous page"
        >
          <ChevronLeft className="h-3.5 w-3.5" /> Prev
        </button>
        <span className="px-2 font-medium text-[#1f2933]">
          {page} / {totalPages}
        </span>
        <button
          type="button"
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          disabled={page === totalPages}
          className="btn-secondary px-2.5 py-1.5 text-xs"
          aria-label="Next page"
        >
          Next <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  )
}

function ProductDetailsPanel({ product }) {
  const specRows = getSpecRows(product)
  const advantages = Array.isArray(product?.advantages) ? product.advantages.filter(Boolean) : []
  const disadvantages = Array.isArray(product?.disadvantages)
    ? product.disadvantages.filter(Boolean)
    : []
  const reviews = Array.isArray(product?.reviews) ? product.reviews.filter(Boolean) : []
  const missingFields = getMissingFields(product)
  const sourceMeta = getSourceMeta(product)
  const hasRealUrl = isSafeHttpUrl(product?.url)

  return (
    <div className="pt-4 mt-3 border-t border-[#eceae4] space-y-4">
      {/* Specifications */}
      <details open className="rounded-xl border border-[#e5e3dc] bg-[#faf9f6] p-3.5">
        <summary className="text-xs font-semibold uppercase tracking-wide text-[#323f4b] cursor-pointer select-none">
          Key Specifications ({specRows.length})
        </summary>
        {specRows.length > 0 ? (
          <div className="overflow-x-auto mt-2.5 rounded-lg border border-[#e5e3dc] bg-white">
            <table className="w-full text-xs text-left border-collapse">
              <tbody className="divide-y divide-[#eceae4]">
                {specRows.map(({ label, value }) => (
                  <tr key={label}>
                    <th
                      scope="row"
                      className="w-36 px-3 py-1.5 font-semibold text-[#52606d] bg-[#f7f6f2] border-r border-[#eceae4]"
                    >
                      {label}
                    </th>
                    <td className="px-3 py-1.5 text-[#1f2933]">{value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-2 text-xs text-[#7b8794] italic">{NA}</p>
        )}
      </details>

      {/* Advantages & Disadvantages */}
      <details className="rounded-xl border border-[#e5e3dc] bg-[#faf9f6] p-3.5">
        <summary className="text-xs font-semibold uppercase tracking-wide text-[#323f4b] cursor-pointer select-none">
          Advantages &amp; Disadvantages
        </summary>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2.5">
          <div className="rounded-lg bg-emerald-50/70 border border-emerald-100 p-3 space-y-1">
            <p className="text-[11px] font-semibold uppercase text-emerald-800 flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Advantages
            </p>
            {advantages.length ? (
              <ul className="list-disc pl-4 space-y-1 text-xs text-emerald-950">
                {advantages.slice(0, 6).map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[#7b8794] italic">{NA}</p>
            )}
          </div>
          <div className="rounded-lg bg-rose-50/70 border border-rose-100 p-3 space-y-1">
            <p className="text-[11px] font-semibold uppercase text-rose-800 flex items-center gap-1">
              <AlertTriangle className="h-3.5 w-3.5 text-rose-500" /> Disadvantages
            </p>
            {disadvantages.length ? (
              <ul className="list-disc pl-4 space-y-1 text-xs text-rose-950">
                {disadvantages.slice(0, 6).map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[#7b8794] italic">{NA}</p>
            )}
          </div>
        </div>
      </details>

      {/* Customer Reviews (collapsed by default) */}
      <details className="rounded-xl border border-[#e5e3dc] bg-[#faf9f6] p-3.5">
        <summary className="text-xs font-semibold uppercase tracking-wide text-[#323f4b] cursor-pointer select-none">
          Customer Reviews ({reviews.length})
          {reviews.length > 0 && product?.review_source_type === 'illustrative_demo' && (
            <span className="ml-2 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-semibold normal-case text-amber-800">
              Illustrative Demo
            </span>
          )}
        </summary>
        {reviews.length ? (
          <div className="mt-2.5 space-y-2">
            {product?.review_source_type === 'illustrative_demo' && (
              <p className="text-[11px] text-amber-800">
                Illustrative synthetic examples based on listed specifications — not genuine customer reviews.
              </p>
            )}
            <ul className="space-y-1.5 text-xs text-[#3e4c59]">
              {reviews.slice(0, 5).map((r, i) => (
                <li key={i} className="rounded-lg bg-white border border-[#eceae4] px-3 py-2">
                  “{r}”
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="mt-2 text-xs text-[#7b8794] italic">{NA}</p>
        )}
      </details>

      {/* Source & Missing Info */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#52606d] pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <span>
            <strong className="text-[#323f4b]">Source:</strong> {sourceMeta.detail}
          </span>
          {hasRealUrl ? (
            <a
              href={product.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-teal-700 hover:underline"
            >
              View source <ExternalLink className="h-3 w-3" />
            </a>
          ) : (
            <span className="text-[#9aa5b1]">URL: {NA}</span>
          )}
        </div>
        {missingFields.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[11px] font-medium text-amber-800">Missing:</span>
            {missingFields.slice(0, 4).map((f) => (
              <span
                key={f}
                className="rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-medium text-amber-800"
              >
                {FIELD_LABELS[f] || f.replace(/_/g, ' ')}
              </span>
            ))}
            {missingFields.length > 4 && (
              <span className="text-[10px] text-amber-800">+{missingFields.length - 4}</span>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function CompactProductCard({ product, onSelectForCompare }) {
  const [expanded, setExpanded] = useState(false)
  const hasRealUrl = isSafeHttpUrl(product?.url)

  return (
    <article className="rounded-2xl border border-[#e5e3dc] bg-white p-4 shadow-card hover:border-teal-300/80 transition">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <h4 className="text-sm font-bold text-[#1f2933] truncate">{product.name}</h4>
          <p className="text-xs text-[#7b8794]">
            {product.brand || NA} · {product.category || 'General'}
            {product.relevance_score != null
              ? ` · Match ${Math.max(0, Math.min(100, Math.round(product.relevance_score * 100)))}%`
              : ''}
          </p>
        </div>
        <div className="text-right shrink-0">
          <p className="text-sm font-bold text-teal-800">
            {formatPrice(product.price, product.currency)}
          </p>
          {product.rating != null && (
            <p className="text-[11px] text-[#7b8794]">Rating {product.rating}/5</p>
          )}
        </div>
      </div>

      <p className="text-xs text-[#52606d] leading-relaxed line-clamp-2 mt-2.5">
        {product.description || NA}
      </p>

      <div className="flex flex-wrap items-center justify-between gap-2 mt-3.5 pt-3 border-t border-[#eceae4]">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1 text-xs font-medium text-[#323f4b] hover:text-teal-700 transition"
        >
          {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          {expanded ? 'Hide details' : 'View details'}
        </button>

        <div className="flex items-center gap-3">
          {hasRealUrl && (
            <a
              href={product.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs text-[#52606d] hover:text-teal-700"
            >
              Source <ExternalLink className="h-3 w-3" />
            </a>
          )}
          {product.id && (
            <button
              type="button"
              onClick={() => onSelectForCompare(product.id)}
              className="text-xs font-semibold text-teal-700 hover:underline"
            >
              Add to compare →
            </button>
          )}
        </div>
      </div>

      {expanded && <ProductDetailsPanel product={product} />}
    </article>
  )
}

export default function ProductResearch({
  products = [],
  onRefresh,
  onSelectForCompare,
  presentationMode = false,
}) {
  const [activeTab, setActiveTab] = useState('research') // 'research' | 'catalog'

  // Research form state
  const [productName, setProductName] = useState('')
  const [productUrl, setProductUrl] = useState('')
  const [requirements, setRequirements] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [researchResult, setResearchResult] = useState(null)
  const [showFullAssessment, setShowFullAssessment] = useState(false)

  // Research results filters & pagination
  const [resFilter, setResFilter] = useState('')
  const [resCategory, setResCategory] = useState('All')
  const [resSort, setResSort] = useState('relevance')
  const [resPage, setResPage] = useState(1)

  // Catalog tab filters & pagination
  const [catSearch, setCatSearch] = useState('')
  const [catCategory, setCatCategory] = useState('All')
  const [catSort, setCatSort] = useState('name_asc')
  const [catPage, setCatPage] = useState(1)
  const [expandedCatalogId, setExpandedCatalogId] = useState(null)

  // File upload state
  const [uploading, setUploading] = useState(false)
  const [uploadMsg, setUploadMsg] = useState(null)

  // Manual entry state
  const [showManual, setShowManual] = useState(false)
  const [manual, setManual] = useState({
    name: '',
    brand: '',
    category: 'Laptop',
    price: '',
    battery_life: '',
    performance: '',
    durability: '',
    features: '',
    reviews: '',
  })

  const visibleCatalog = useMemo(
    () => filterCatalogProducts(products, presentationMode),
    [products, presentationMode]
  )

  const handleResearch = async (e) => {
    e.preventDefault()
    setError('')
    setResearchResult(null)
    setShowFullAssessment(false)
    setResFilter('')
    setResCategory('All')
    setResSort('relevance')
    setResPage(1)

    if (!productName.trim() && !productUrl.trim() && !requirements.trim()) {
      setError('Enter a product name, product URL, or natural-language requirements.')
      return
    }
    setLoading(true)
    try {
      const res = await api.research({
        product_name: productName.trim() || undefined,
        product_url: productUrl.trim() || undefined,
        requirements: requirements.trim() || undefined,
      })
      setResearchResult(res)
      onRefresh()
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    setUploadMsg(null)
    setError('')
    try {
      const res = await api.uploadDataset(file)
      setUploadMsg({
        tone: 'emerald',
        text: `${res.message} Indexed total: ${res.indexed_total}.`,
      })
      onRefresh()
    } catch (err) {
      setUploadMsg({ tone: 'rose', text: err.message })
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  const handleManualSubmit = async (e) => {
    e.preventDefault()
    setError('')
    if (!manual.name.trim()) {
      setError('Product name is required.')
      return
    }
    try {
      await api.createProduct({
        name: manual.name.trim(),
        brand: manual.brand.trim() || null,
        category: manual.category.trim() || 'General',
        price: manual.price !== '' ? Number(manual.price) : null,
        battery_life: manual.battery_life.trim() || null,
        performance: manual.performance.trim() || null,
        durability: manual.durability.trim() || null,
        features: manual.features.split(',').map((s) => s.trim()).filter(Boolean),
        reviews: manual.reviews.split('\n').map((s) => s.trim()).filter(Boolean),
        source: 'Manual Entry',
      })
      setManual({
        name: '',
        brand: '',
        category: 'Laptop',
        price: '',
        battery_life: '',
        performance: '',
        durability: '',
        features: '',
        reviews: '',
      })
      setShowManual(false)
      onRefresh()
    } catch (err) {
      setError(err.message)
    }
  }

  const handleDelete = async (id) => {
    try {
      await api.deleteProduct(id)
      onRefresh()
    } catch (err) {
      setError(err.message)
    }
  }

  // Relevant research results filtered by presentation mode + search/category/sort
  const rawResultProducts = researchResult?.products || []
  const eligibleResults = useMemo(
    () => filterCatalogProducts(rawResultProducts, presentationMode),
    [rawResultProducts, presentationMode]
  )
  const resCategories = useMemo(() => getCategories(eligibleResults), [eligibleResults])

  const filteredResults = useMemo(() => {
    const matched = eligibleResults.filter((p) => {
      const catOk = resCategory === 'All' || String(p.category || 'General') === resCategory
      return catOk && matchesProductQuery(p, resFilter)
    })
    return sortProducts(matched, resSort)
  }, [eligibleResults, resCategory, resFilter, resSort])

  const resTotalPages = Math.max(1, Math.ceil(filteredResults.length / RESULTS_PER_PAGE))
  const safeResPage = Math.min(resPage, resTotalPages)
  const pagedResults = filteredResults.slice(
    (safeResPage - 1) * RESULTS_PER_PAGE,
    safeResPage * RESULTS_PER_PAGE
  )

  // Separate Catalog tab filtering + pagination
  const catCategories = useMemo(() => getCategories(visibleCatalog), [visibleCatalog])
  const filteredCatalog = useMemo(() => {
    const matched = visibleCatalog.filter((p) => {
      const catOk = catCategory === 'All' || String(p.category || 'General') === catCategory
      return catOk && matchesProductQuery(p, catSearch)
    })
    return sortProducts(matched, catSort)
  }, [visibleCatalog, catCategory, catSearch, catSort])

  const catTotalPages = Math.max(1, Math.ceil(filteredCatalog.length / CATALOG_PER_PAGE))
  const safeCatPage = Math.min(catPage, catTotalPages)
  const pagedCatalog = filteredCatalog.slice(
    (safeCatPage - 1) * CATALOG_PER_PAGE,
    safeCatPage * CATALOG_PER_PAGE
  )

  const assessmentParts = splitAssessmentPreview(researchResult?.summary || '')
  const onlySampleReturned =
    researchResult && rawResultProducts.length > 0 && eligibleResults.length === 0

  return (
    <div className="space-y-6">
      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-[#e5e3dc] bg-white p-1 shadow-card">
          <button
            type="button"
            onClick={() => setActiveTab('research')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs sm:text-sm font-medium transition ${
              activeTab === 'research'
                ? 'bg-teal-700 text-white shadow-sm'
                : 'text-[#52606d] hover:text-[#1f2933] hover:bg-[#f7f6f2]'
            }`}
          >
            <Search className="h-3.5 w-3.5" />
            Research Products
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('catalog')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs sm:text-sm font-medium transition ${
              activeTab === 'catalog'
                ? 'bg-teal-700 text-white shadow-sm'
                : 'text-[#52606d] hover:text-[#1f2933] hover:bg-[#f7f6f2]'
            }`}
          >
            <Database className="h-3.5 w-3.5" />
            Product Catalog ({visibleCatalog.length})
          </button>
        </div>
      </div>

      {/* TAB 1: RESEARCH PRODUCTS */}
      {activeTab === 'research' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Main Research Form */}
            <form onSubmit={handleResearch} className="card p-6 lg:col-span-2 space-y-4">
              <div>
                <h3 className="text-base font-semibold text-[#1f2933]">Research a Product</h3>
                <p className="text-xs text-[#52606d] mt-0.5">
                  Search by product name, public URL, or natural-language requirements. Only relevant results are shown below.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="product-name" className="block text-xs font-medium text-[#323f4b] mb-1">
                    Product Name
                  </label>
                  <input
                    id="product-name"
                    type="text"
                    value={productName}
                    onChange={(e) => setProductName(e.target.value)}
                    placeholder="e.g., ThinkPad X1 Carbon"
                    className="input-field"
                  />
                </div>
                <div>
                  <label htmlFor="product-url" className="block text-xs font-medium text-[#323f4b] mb-1">
                    Product URL (public pages)
                  </label>
                  <div className="relative">
                    <Link2 className="h-4 w-4 text-[#7b8794] absolute left-3 top-3" />
                    <input
                      id="product-url"
                      type="url"
                      value={productUrl}
                      onChange={(e) => setProductUrl(e.target.value)}
                      placeholder="https://example.com/product"
                      className="input-field pl-9"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="product-requirements" className="block text-xs font-medium text-[#323f4b] mb-1">
                  Natural-Language Requirements
                </label>
                <textarea
                  id="product-requirements"
                  rows={2}
                  value={requirements}
                  onChange={(e) => setRequirements(e.target.value)}
                  placeholder="e.g., Lightweight laptop under $1,400 for coding with all-day battery life"
                  className="input-field resize-none"
                />
              </div>

              {error && <InfoCallout tone="rose">{error}</InfoCallout>}

              <div className="flex flex-wrap items-center gap-3">
                <button type="submit" disabled={loading} className="btn-primary">
                  <Search className="h-4 w-4" />
                  {loading ? 'Researching…' : 'Start Research'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowManual((v) => !v)}
                  className="btn-secondary"
                >
                  <Plus className="h-4 w-4" />
                  {showManual ? 'Hide Manual Entry' : 'Add Product Manually'}
                </button>
              </div>
            </form>

            {/* Dataset Upload Card */}
            <div className="card p-6 flex flex-col justify-between space-y-4">
              <div>
                <div className="h-10 w-10 rounded-xl bg-teal-50 text-teal-700 border border-teal-100 flex items-center justify-center mb-3">
                  <Upload className="h-5 w-5" />
                </div>
                <h3 className="text-base font-semibold text-[#1f2933]">Import Dataset</h3>
                <p className="text-xs text-[#52606d] mt-1 leading-relaxed">
                  Upload a UTF-8 CSV or JSON product catalog. Records are indexed for semantic search and available across research, comparison, and reviews.
                </p>
              </div>

              <div className="space-y-3">
                <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#cfcbbd] bg-[#f7f6f2] p-4 cursor-pointer hover:border-teal-500 hover:bg-teal-50/40 transition">
                  <Upload className="h-5 w-5 text-teal-700 mb-1" />
                  <span className="text-xs font-semibold text-teal-800">
                    {uploading ? 'Processing dataset…' : 'Choose CSV or JSON file'}
                  </span>
                  <span className="text-[11px] text-[#7b8794] mt-0.5">Supports large catalogs</span>
                  <input
                    type="file"
                    accept=".csv,.json"
                    onChange={handleFileUpload}
                    className="sr-only"
                    disabled={uploading}
                  />
                </label>
                {uploadMsg && <InfoCallout tone={uploadMsg.tone}>{uploadMsg.text}</InfoCallout>}
              </div>
            </div>
          </div>

          {/* Manual Product Entry */}
          {showManual && (
            <form onSubmit={handleManualSubmit} className="card p-6 space-y-4 border-teal-200">
              <h3 className="text-base font-semibold text-[#1f2933]">Manual Product Entry</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <input
                  type="text"
                  placeholder="Product Name *"
                  value={manual.name}
                  onChange={(e) => setManual({ ...manual, name: e.target.value })}
                  className="input-field"
                  required
                />
                <input
                  type="text"
                  placeholder="Brand"
                  value={manual.brand}
                  onChange={(e) => setManual({ ...manual, brand: e.target.value })}
                  className="input-field"
                />
                <input
                  type="text"
                  placeholder="Category (e.g., Laptop)"
                  value={manual.category}
                  onChange={(e) => setManual({ ...manual, category: e.target.value })}
                  className="input-field"
                />
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Price (USD)"
                  value={manual.price}
                  onChange={(e) => setManual({ ...manual, price: e.target.value })}
                  className="input-field"
                />
                <input
                  type="text"
                  placeholder="Battery Life"
                  value={manual.battery_life}
                  onChange={(e) => setManual({ ...manual, battery_life: e.target.value })}
                  className="input-field"
                />
                <input
                  type="text"
                  placeholder="Performance Summary"
                  value={manual.performance}
                  onChange={(e) => setManual({ ...manual, performance: e.target.value })}
                  className="input-field"
                />
                <input
                  type="text"
                  placeholder="Durability Notes"
                  value={manual.durability}
                  onChange={(e) => setManual({ ...manual, durability: e.target.value })}
                  className="input-field"
                />
                <input
                  type="text"
                  placeholder="Features (comma-separated)"
                  value={manual.features}
                  onChange={(e) => setManual({ ...manual, features: e.target.value })}
                  className="input-field"
                />
              </div>
              <textarea
                rows={2}
                placeholder="Customer reviews (one per line)"
                value={manual.reviews}
                onChange={(e) => setManual({ ...manual, reviews: e.target.value })}
                className="input-field"
              />
              <div className="flex gap-2">
                <button type="submit" className="btn-primary text-xs">Save Product</button>
                <button type="button" onClick={() => setShowManual(false)} className="btn-secondary text-xs">Cancel</button>
              </div>
            </form>
          )}

          {/* Research Results */}
          {researchResult ? (
            <div className="card p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-[#1f2933]">Relevant Research Results</h3>
                  {researchResult.query && (
                    <p className="text-xs text-[#7b8794] mt-0.5">
                      Query: “{researchResult.query}” · {filteredResults.length} matching product(s)
                    </p>
                  )}
                </div>
              </div>

              {researchResult.url_status && !researchResult.url_status.success && (
                <InfoCallout tone="amber" title="URL Retrieval Notice">
                  {researchResult.url_status.reason}
                </InfoCallout>
              )}

              {/* Concise AI Assessment */}
              <section
                aria-label="AI assessment"
                className="rounded-2xl border border-teal-200 bg-teal-50/40 p-4 sm:p-5 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-teal-800 flex items-center gap-1.5">
                    <Sparkles className="h-4 w-4 text-teal-700" />
                    AI Assessment
                  </h4>
                  <span className="rounded-full bg-white border border-teal-200 px-2.5 py-0.5 text-[11px] font-medium text-teal-800">
                    {researchResult.ai_mode === 'live' ? 'Live AI' : 'Fallback Summary'} ·{' '}
                    {researchResult.ai_provider}
                  </span>
                </div>

                {onlySampleReturned ? (
                  <p className="text-sm text-[#52606d]">
                    No imported or externally sourced products matched this query yet.
                  </p>
                ) : researchResult.summary ? (
                  <MarkdownView
                    content={showFullAssessment ? researchResult.summary : assessmentParts.preview}
                  />
                ) : (
                  <p className="text-sm text-[#7b8794] italic">{NA}</p>
                )}

                {!onlySampleReturned && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-teal-200/60 text-[11px] text-[#52606d]">
                    <span>
                      Grounded strictly in retrieved product records. No specs, prices, reviews, or URLs are fabricated.
                    </span>
                    {assessmentParts.isTruncated && (
                      <button
                        type="button"
                        onClick={() => setShowFullAssessment((v) => !v)}
                        className="font-semibold text-teal-800 hover:underline"
                      >
                        {showFullAssessment ? 'Show concise assessment' : 'Expand full assessment'}
                      </button>
                    )}
                  </div>
                )}
              </section>

              {/* Filter / Sort Controls for Results */}
              {eligibleResults.length > 0 && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="relative">
                      <Search className="h-4 w-4 text-[#7b8794] absolute left-3 top-3" />
                      <input
                        type="text"
                        value={resFilter}
                        onChange={(e) => {
                          setResFilter(e.target.value)
                          setResPage(1)
                        }}
                        placeholder="Filter results…"
                        aria-label="Filter research results"
                        className="input-field pl-9 py-2 text-xs"
                      />
                    </div>
                    <select
                      value={resCategory}
                      onChange={(e) => {
                        setResCategory(e.target.value)
                        setResPage(1)
                      }}
                      aria-label="Filter results by category"
                      className="input-field py-2 text-xs"
                    >
                      {resCategories.map((c) => (
                        <option key={c} value={c}>
                          {c === 'All' ? 'All Categories' : c}
                        </option>
                      ))}
                    </select>
                    <select
                      value={resSort}
                      onChange={(e) => {
                        setResSort(e.target.value)
                        setResPage(1)
                      }}
                      aria-label="Sort research results"
                      className="input-field py-2 text-xs"
                    >
                      <option value="relevance">Sort: Relevance</option>
                      <option value="price_asc">Price: Low to High</option>
                      <option value="price_desc">Price: High to Low</option>
                      <option value="name_asc">Name: A to Z</option>
                    </select>
                  </div>

                  {pagedResults.length > 0 ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {pagedResults.map((p) => (
                        <CompactProductCard
                          key={p.id || p.name}
                          product={p}
                          onSelectForCompare={onSelectForCompare}
                        />
                      ))}
                    </div>
                  ) : (
                    <InfoCallout tone="neutral">
                      No results match the current filter criteria.
                    </InfoCallout>
                  )}

                  <PaginationControls
                    page={safeResPage}
                    totalPages={resTotalPages}
                    totalItems={filteredResults.length}
                    pageSize={RESULTS_PER_PAGE}
                    onPageChange={setResPage}
                  />
                </>
              )}

              {eligibleResults.length === 0 && (
                <div className="rounded-xl bg-[#f7f6f2] border border-dashed border-[#d9d6cd] p-6 text-center space-y-2">
                  <p className="text-sm font-medium text-[#1f2933]">No eligible products found</p>
                  <p className="text-xs text-[#52606d] max-w-md mx-auto">
                    Import a CSV/JSON dataset, add a product manually, or submit a public product URL to populate verified product data.
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-[#d9d6cd] bg-white/70 p-8 text-center space-y-2">
              <Search className="h-6 w-6 text-teal-700 mx-auto" />
              <p className="text-sm font-semibold text-[#1f2933]">
                Submit a research query to view relevant matches
              </p>
              <p className="text-xs text-[#52606d] max-w-md mx-auto">
                The full catalog stays neatly tucked inside the <strong>Product Catalog</strong> tab so this view stays focused during presentations.
              </p>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: SEPARATE PRODUCT CATALOG MANAGEMENT */}
      {activeTab === 'catalog' && (
        <div className="card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-[#1f2933]">
                Product Catalog ({filteredCatalog.length})
              </h3>
              <p className="text-xs text-[#52606d]">
                Search, filter, sort, and paginate across stored products without loading every specification at once.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="relative">
              <Search className="h-4 w-4 text-[#7b8794] absolute left-3 top-3" />
              <input
                type="text"
                value={catSearch}
                onChange={(e) => {
                  setCatSearch(e.target.value)
                  setCatPage(1)
                }}
                placeholder="Search by name, brand, or feature…"
                aria-label="Search catalog"
                className="input-field pl-9 py-2 text-xs"
              />
            </div>
            <select
              value={catCategory}
              onChange={(e) => {
                setCatCategory(e.target.value)
                setCatPage(1)
              }}
              aria-label="Filter catalog by category"
              className="input-field py-2 text-xs"
            >
              {catCategories.map((c) => (
                <option key={c} value={c}>
                  {c === 'All' ? 'All Categories' : c}
                </option>
              ))}
            </select>
            <select
              value={catSort}
              onChange={(e) => {
                setCatSort(e.target.value)
                setCatPage(1)
              }}
              aria-label="Sort catalog"
              className="input-field py-2 text-xs"
            >
              <option value="name_asc">Sort: Name (A–Z)</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
            </select>
          </div>

          {visibleCatalog.length === 0 ? (
            <div className="rounded-xl bg-[#f7f6f2] border border-dashed border-[#d9d6cd] p-8 text-center space-y-2">
              <Database className="h-6 w-6 text-[#7b8794] mx-auto" />
              <p className="text-sm font-semibold text-[#1f2933]">
                No user-imported or researched products yet
              </p>
              <p className="text-xs text-[#52606d] max-w-md mx-auto">
                Import a CSV/JSON dataset, add a product manually, or research a public product URL to populate your catalog.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('research')}
                className="btn-primary text-xs py-2 mt-2"
              >
                Go to Research Products
              </button>
            </div>
          ) : pagedCatalog.length === 0 ? (
            <InfoCallout tone="neutral">No catalog records match your current search or filter.</InfoCallout>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#e5e3dc] text-xs uppercase text-[#7b8794]">
                    <th className="py-2.5 pr-4">Product</th>
                    <th className="py-2.5 pr-4">Brand</th>
                    <th className="py-2.5 pr-4">Category</th>
                    <th className="py-2.5 pr-4">Price</th>
                    <th className="py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eceae4]">
                  {pagedCatalog.map((p) => {
                    const isOpen = expandedCatalogId === p.id
                    return (
                      <React.Fragment key={p.id}>
                        <tr className="hover:bg-[#f7f6f2]/80 align-middle">
                          <td className="py-3 pr-4 font-semibold text-[#1f2933]">{p.name}</td>
                          <td className="py-3 pr-4 text-[#52606d]">{p.brand || NA}</td>
                          <td className="py-3 pr-4 text-[#52606d]">{p.category || 'General'}</td>
                          <td className="py-3 pr-4 font-semibold text-teal-800 whitespace-nowrap">
                            {formatPrice(p.price, p.currency)}
                          </td>
                          <td className="py-3 text-right whitespace-nowrap space-x-3">
                            <button
                              type="button"
                              onClick={() => setExpandedCatalogId(isOpen ? null : p.id)}
                              className="text-xs font-medium text-[#52606d] hover:text-teal-700"
                            >
                              {isOpen ? 'Hide' : 'Details'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onSelectForCompare(p.id)}
                              className="text-xs font-semibold text-teal-700 hover:underline"
                            >
                              Compare
                            </button>
                            {!isDemoProduct(p) && (
                              <button
                                type="button"
                                onClick={() => handleDelete(p.id)}
                                className="text-[#9aa5b1] hover:text-rose-600 transition align-middle"
                                aria-label={`Delete ${p.name}`}
                              >
                                <Trash2 className="h-4 w-4 inline" />
                              </button>
                            )}
                          </td>
                        </tr>
                        {isOpen && (
                          <tr>
                            <td colSpan={5} className="bg-[#faf9f6] px-4 pb-4">
                              <ProductDetailsPanel product={p} />
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          <PaginationControls
            page={safeCatPage}
            totalPages={catTotalPages}
            totalItems={filteredCatalog.length}
            pageSize={CATALOG_PER_PAGE}
            onPageChange={setCatPage}
          />
        </div>
      )}
    </div>
  )
}
