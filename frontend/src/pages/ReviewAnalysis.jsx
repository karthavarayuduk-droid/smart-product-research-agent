import React, { useMemo, useState } from 'react'
import {
  MessageSquareHeart,
  MinusCircle,
  Search,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react'
import { api } from '../api/client'
import { InfoCallout, ReviewProvenanceBadge, SentimentBadge } from '../components/StatusBadge'
import {
  NA,
  filterCatalogProducts,
  formatPrice,
  matchesProductQuery,
} from '../utils/catalog'

const MAX_LIST_RESULTS = 8

export default function ReviewAnalysis({ products = [], presentationMode = false }) {
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedProductId, setSelectedProductId] = useState('')
  const [customReviews, setCustomReviews] = useState('')
  const [showCustom, setShowCustom] = useState(false)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const eligibleProducts = useMemo(
    () => filterCatalogProducts(products, presentationMode),
    [products, presentationMode]
  )

  const matchingProducts = useMemo(
    () => eligibleProducts.filter((p) => matchesProductQuery(p, searchQuery)),
    [eligibleProducts, searchQuery]
  )
  const visibleMatches = matchingProducts.slice(0, MAX_LIST_RESULTS)

  const selectedProduct = useMemo(
    () => eligibleProducts.find((p) => p.id === selectedProductId) || null,
    [eligibleProducts, selectedProductId]
  )

  const analyzeOne = async (productId) => {
    setSelectedProductId(productId)
    setError('')
    setLoading(true)
    try {
      const res = await api.analyzeReviews({ product_ids: [productId] })
      setData(res)
    } catch (err) {
      setError(err.message)
      setData(null)
    } finally {
      setLoading(false)
    }
  }

  const handleAnalyzeCustom = async (e) => {
    e.preventDefault()
    const lines = customReviews
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
    if (!lines.length) {
      setError('Paste at least one customer review line to analyze.')
      return
    }
    setError('')
    setSelectedProductId('')
    setLoading(true)
    try {
      const res = await api.analyzeReviews({
        custom_reviews: lines,
        product_name: 'Custom Review Input',
      })
      setData(res)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const analysis = data?.analyses?.[0] || null
  const total = analysis?.total_reviews || 0
  const posPct = total ? Math.round((analysis.positive_count / total) * 100) : 0
  const neuPct = total ? Math.round((analysis.neutral_count / total) * 100) : 0
  const negPct = total ? Math.round((analysis.negative_count / total) * 100) : 0

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Searchable Single-Product Selector */}
        <div className="card p-5 space-y-4">
          <div className="flex items-center gap-2">
            <MessageSquareHeart className="h-5 w-5 text-teal-700" />
            <h3 className="text-base font-semibold text-[#1f2933]">Select a Product</h3>
          </div>

          {eligibleProducts.length === 0 ? (
            <InfoCallout tone="neutral">
              No eligible products available. Import or research a product first to inspect reviews.
              {presentationMode && ' Sample records are hidden in Presentation Mode.'}
            </InfoCallout>
          ) : (
            <>
              <div className="relative">
                <Search className="h-4 w-4 text-[#7b8794] absolute left-3 top-3" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search product reviews…"
                  aria-label="Search products for review analysis"
                  className="input-field pl-9 py-2 text-sm"
                />
              </div>

              <div className="rounded-xl border border-[#e5e3dc] divide-y divide-[#eceae4] max-h-60 overflow-y-auto bg-white">
                {visibleMatches.length > 0 ? (
                  visibleMatches.map((p) => {
                    const active = selectedProductId === p.id
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => analyzeOne(p.id)}
                        className={`w-full text-left px-3.5 py-2.5 transition ${
                          active ? 'bg-teal-50' : 'hover:bg-[#f7f6f2]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-sm font-medium truncate ${active ? 'text-teal-800 font-semibold' : 'text-[#1f2933]'}`}>
                            {p.name}
                          </span>
                          <span className="text-[11px] text-[#7b8794] shrink-0">
                            {p.reviews?.length || 0} rev.
                          </span>
                        </div>
                        <p className="text-[11px] text-[#7b8794] truncate">
                          {p.category || 'General'} · {formatPrice(p.price, p.currency)}
                        </p>
                      </button>
                    )
                  })
                ) : (
                  <p className="px-3.5 py-4 text-xs text-[#7b8794] italic text-center">
                    No matching products found.
                  </p>
                )}
              </div>

              {matchingProducts.length > MAX_LIST_RESULTS && (
                <p className="text-[11px] text-[#7b8794]">
                  Showing {MAX_LIST_RESULTS} of {matchingProducts.length} products. Type to narrow down.
                </p>
              )}
            </>
          )}

          {/* Optional Custom Review Input (collapsed by default) */}
          <div className="pt-3 border-t border-[#eceae4]">
            <button
              type="button"
              onClick={() => setShowCustom((v) => !v)}
              className="text-xs font-medium text-teal-700 hover:underline"
            >
              {showCustom ? 'Hide custom review analyzer' : 'Or analyze pasted review text'}
            </button>
            {showCustom && (
              <form onSubmit={handleAnalyzeCustom} className="mt-3 space-y-2.5">
                <label htmlFor="custom-reviews" className="sr-only">
                  Paste custom reviews
                </label>
                <textarea
                  id="custom-reviews"
                  rows={3}
                  value={customReviews}
                  onChange={(e) => setCustomReviews(e.target.value)}
                  placeholder={'Great battery life and sharp screen!\nFans get loud under load.'}
                  className="input-field resize-none text-xs"
                />
                <button type="submit" disabled={loading} className="btn-secondary w-full text-xs">
                  {loading ? 'Analyzing…' : 'Analyze Custom Text'}
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Selected Product Sentiment Panel */}
        <div className="card p-6 lg:col-span-2 flex flex-col justify-center">
          {error && (
            <div className="mb-4">
              <InfoCallout tone="rose">{error}</InfoCallout>
            </div>
          )}

          {loading ? (
            <p className="text-sm text-[#52606d] text-center py-12">Analyzing customer feedback…</p>
          ) : !analysis ? (
            <div className="rounded-xl bg-[#f7f6f2] border border-dashed border-[#d9d6cd] p-10 text-center space-y-2">
              <MessageSquareHeart className="h-7 w-7 text-teal-700 mx-auto" />
              <h3 className="text-base font-semibold text-[#1f2933]">
                Select a product to analyze reviews
              </h3>
              <p className="text-xs text-[#52606d] max-w-md mx-auto">
                Reviews are analyzed one product at a time so the screen stays clear and focused during presentations.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-lg font-bold text-[#1f2933]">{analysis.product_name}</h3>
                    <ReviewProvenanceBadge type={analysis.review_source_type} />
                  </div>
                  <p className="text-xs text-[#52606d] mt-0.5">
                    {total} review(s) analyzed
                    {analysis.rating != null ? ` · Listed rating: ${analysis.rating}/5` : ''}
                  </p>
                </div>
                <SentimentBadge sentiment={analysis.overall_sentiment} />
              </div>

              {analysis.review_source_type === 'illustrative_demo' && total > 0 && (
                <InfoCallout tone="amber" title="Illustrative Example Data — Not Genuine Customer Reviews">
                  These examples are synthetic illustrative reviews derived from the product&apos;s listed specifications and known trade-offs for demonstration purposes. They do not represent real customer submissions or verified ratings.
                </InfoCallout>
              )}

              {analysis.review_source_type === 'sourced' && analysis.review_sources?.length > 0 && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-2.5 text-xs text-emerald-950 space-y-1">
                  <p className="font-semibold">Verified Review Sources</p>
                  <div className="flex flex-wrap gap-3">
                    {analysis.review_sources.map((src, i) => (
                      <a
                        key={i}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline decoration-emerald-400 hover:text-emerald-700"
                      >
                        {src.label || src.url}{src.date ? ` (${src.date})` : ''}
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {total === 0 ? (
                <InfoCallout tone="neutral">
                  {NA} — no customer reviews are stored for this product.
                </InfoCallout>
              ) : (
                <>
                  {/* KPI Summary */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="rounded-xl bg-teal-50 border border-teal-100 p-3.5 text-center">
                      <p className="text-2xl font-bold text-teal-800">
                        {analysis.sentiment_score != null ? `${analysis.sentiment_score}%` : 'N/A'}
                      </p>
                      <p className="text-xs text-[#52606d] mt-0.5">Sentiment Score</p>
                    </div>
                    <div className="rounded-xl bg-emerald-50 border border-emerald-100 p-3.5 text-center">
                      <p className="text-2xl font-bold text-emerald-700">{analysis.positive_count}</p>
                      <p className="text-xs text-[#52606d] mt-0.5">Positive ({posPct}%)</p>
                    </div>
                    <div className="rounded-xl bg-amber-50 border border-amber-100 p-3.5 text-center">
                      <p className="text-2xl font-bold text-amber-700">{analysis.neutral_count}</p>
                      <p className="text-xs text-[#52606d] mt-0.5">Neutral ({neuPct}%)</p>
                    </div>
                    <div className="rounded-xl bg-rose-50 border border-rose-100 p-3.5 text-center">
                      <p className="text-2xl font-bold text-rose-700">{analysis.negative_count}</p>
                      <p className="text-xs text-[#52606d] mt-0.5">Negative ({negPct}%)</p>
                    </div>
                  </div>

                  {/* Distribution Bar */}
                  <div>
                    <div className="h-3 w-full rounded-full bg-[#eceae4] overflow-hidden flex">
                      <div className="bg-emerald-600 h-full transition-all" style={{ width: `${posPct}%` }} />
                      <div className="bg-amber-400 h-full transition-all" style={{ width: `${neuPct}%` }} />
                      <div className="bg-rose-500 h-full transition-all" style={{ width: `${negPct}%` }} />
                    </div>
                    <div className="flex justify-between text-[11px] text-[#7b8794] mt-1.5">
                      <span>Positive</span>
                      <span>Neutral / Mixed</span>
                      <span>Negative</span>
                    </div>
                  </div>

                  {/* Common Themes */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="rounded-xl bg-[#faf9f6] border border-[#e5e3dc] p-3.5 space-y-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-[#323f4b]">
                        Common Positive Themes
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {(analysis.frequent_advantages?.length ? analysis.frequent_advantages : [NA]).map((t) => (
                          <span
                            key={t}
                            className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs text-emerald-800"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#faf9f6] border border-[#e5e3dc] p-3.5 space-y-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-[#323f4b]">
                        Common Limitations
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {(analysis.frequent_limitations?.length ? analysis.frequent_limitations : [NA]).map((t) => (
                          <span
                            key={t}
                            className="rounded-full bg-rose-50 border border-rose-200 px-2.5 py-0.5 text-xs text-rose-800"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Expandable Feedback Lists */}
                  <div className="space-y-2.5">
                    <details open className="rounded-xl border border-emerald-100 bg-emerald-50/40 p-3.5">
                      <summary className="text-xs font-semibold text-emerald-800 cursor-pointer flex items-center gap-1.5">
                        <ThumbsUp className="h-3.5 w-3.5" /> Positive Feedback ({analysis.positive_count})
                      </summary>
                      <ul className="mt-2 space-y-1.5 text-xs text-emerald-950">
                        {analysis.positive.length ? (
                          analysis.positive.map((r, i) => <li key={i}>“{r}”</li>)
                        ) : (
                          <li className="text-[#7b8794] italic">None detected</li>
                        )}
                      </ul>
                    </details>

                    <details className="rounded-xl border border-amber-100 bg-amber-50/40 p-3.5">
                      <summary className="text-xs font-semibold text-amber-800 cursor-pointer flex items-center gap-1.5">
                        <MinusCircle className="h-3.5 w-3.5" /> Neutral Feedback ({analysis.neutral_count})
                      </summary>
                      <ul className="mt-2 space-y-1.5 text-xs text-amber-950">
                        {analysis.neutral.length ? (
                          analysis.neutral.map((r, i) => <li key={i}>“{r}”</li>)
                        ) : (
                          <li className="text-[#7b8794] italic">None detected</li>
                        )}
                      </ul>
                    </details>

                    <details className="rounded-xl border border-rose-100 bg-rose-50/40 p-3.5">
                      <summary className="text-xs font-semibold text-rose-800 cursor-pointer flex items-center gap-1.5">
                        <ThumbsDown className="h-3.5 w-3.5" /> Negative Feedback ({analysis.negative_count})
                      </summary>
                      <ul className="mt-2 space-y-1.5 text-xs text-rose-950">
                        {analysis.negative.length ? (
                          analysis.negative.map((r, i) => <li key={i}>“{r}”</li>)
                        ) : (
                          <li className="text-[#7b8794] italic">None detected</li>
                        )}
                      </ul>
                    </details>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
