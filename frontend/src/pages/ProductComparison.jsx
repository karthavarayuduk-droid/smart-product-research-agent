import React, { useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Plus,
  RefreshCw,
  Scale,
  Search,
  Trophy,
  X,
} from 'lucide-react'
import { api } from '../api/client'
import WeightSliders, { PRESET_WEIGHTS } from '../components/WeightSliders'
import { InfoCallout, SentimentBadge } from '../components/StatusBadge'
import {
  NA,
  filterCatalogProducts,
  formatPrice,
  getCategories,
  matchesProductQuery,
} from '../utils/catalog'

const MAX_SUGGESTIONS = 8

export default function ProductComparison({
  products = [],
  selectedIds = [],
  onSelectedIdsChange,
  comparisonResult,
  onComparisonComplete,
  onGenerateReport,
  presentationMode = false,
}) {
  const [weights, setWeights] = useState(PRESET_WEIGHTS.general)
  const [budget, setBudget] = useState('')
  const [useCase, setUseCase] = useState('general')
  const [requiredFeatures, setRequiredFeatures] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  // Searchable selector state
  const [searchQuery, setSearchQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('All')
  const [replacingId, setReplacingId] = useState(null)

  const eligibleProducts = useMemo(
    () => filterCatalogProducts(products, presentationMode),
    [products, presentationMode]
  )
  const categories = useMemo(() => getCategories(eligibleProducts), [eligibleProducts])

  const selectedProducts = useMemo(() => {
    const byId = new Map(eligibleProducts.map((p) => [p.id, p]))
    return selectedIds.map((id) => byId.get(id)).filter(Boolean)
  }, [eligibleProducts, selectedIds])

  const suggestions = useMemo(() => {
    return eligibleProducts.filter((p) => {
      if (selectedIds.includes(p.id)) return false
      const catOk = categoryFilter === 'All' || String(p.category || 'General') === categoryFilter
      return catOk && matchesProductQuery(p, searchQuery)
    })
  }, [eligibleProducts, selectedIds, categoryFilter, searchQuery])

  const visibleSuggestions = suggestions.slice(0, MAX_SUGGESTIONS)

  const handleAddOrReplace = (id) => {
    if (replacingId) {
      const next = selectedIds.map((existing) => (existing === replacingId ? id : existing))
      onSelectedIdsChange([...new Set(next)])
      setReplacingId(null)
    } else if (!selectedIds.includes(id)) {
      onSelectedIdsChange([...selectedIds, id])
    }
    setSearchQuery('')
  }

  const handleRemove = (id) => {
    if (replacingId === id) setReplacingId(null)
    onSelectedIdsChange(selectedIds.filter((x) => x !== id))
  }

  const runComparison = async () => {
    setError('')
    const activeIds = selectedProducts.map((p) => p.id)
    if (activeIds.length < 2) {
      setError('Please select at least two products to compare.')
      return
    }
    setLoading(true)
    try {
      const res = await api.compare({
        product_ids: activeIds,
        weights,
        budget: budget !== '' ? Number(budget) : null,
        use_case: useCase,
        required_features: requiredFeatures
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        save_history: true,
      })
      onComparisonComplete(res)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const rankings = comparisonResult?.rankings || []
  const winnerId = comparisonResult?.recommendation?.recommended_product_id
  const columnDiffs = comparisonResult?.column_differences || {}

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Searchable Selector & Controls */}
        <div className="card p-5 lg:col-span-2 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-[#1f2933]">
                Comparison Setup ({selectedProducts.length} selected)
              </h3>
              <p className="text-xs text-[#52606d]">
                Search and add products individually. Minimum two products required.
              </p>
            </div>
            {selectedProducts.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setReplacingId(null)
                  onSelectedIdsChange([])
                }}
                className="text-xs font-medium text-[#7b8794] hover:text-rose-700"
              >
                Clear selected
              </button>
            )}
          </div>

          {eligibleProducts.length === 0 ? (
            <InfoCallout tone="neutral" title="No Eligible Products Available">
              Import a CSV/JSON dataset, add products manually, or research a public product URL first.
              {presentationMode && ' Built-in sample records are hidden while Presentation Mode is active.'}
            </InfoCallout>
          ) : (
            <>
              {/* Selected Products Tray */}
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#7b8794]">
                  Selected Products
                </p>
                {selectedProducts.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#d9d6cd] bg-[#f7f6f2] px-4 py-4 text-xs text-[#52606d]">
                    No products selected yet. Search below to add at least two products.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {selectedProducts.map((p) => {
                      const isReplacing = replacingId === p.id
                      return (
                        <div
                          key={p.id}
                          className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-2 transition ${
                            isReplacing
                              ? 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-500/30'
                              : 'border-[#e5e3dc] bg-[#faf9f6]'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#1f2933] truncate">{p.name}</p>
                            <p className="text-[11px] text-[#52606d] truncate">
                              {p.category || 'General'} · {formatPrice(p.price, p.currency)}
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => setReplacingId(isReplacing ? null : p.id)}
                              className="rounded-lg p-1.5 text-[#52606d] hover:bg-teal-100 hover:text-teal-800 transition"
                              title={isReplacing ? 'Cancel replace' : `Replace ${p.name}`}
                              aria-label={`Replace ${p.name}`}
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemove(p.id)}
                              className="rounded-lg p-1.5 text-[#7b8794] hover:bg-rose-50 hover:text-rose-600 transition"
                              title={`Remove ${p.name}`}
                              aria-label={`Remove ${p.name}`}
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* Searchable Product Adder */}
              <div className="space-y-2.5 pt-2 border-t border-[#eceae4]">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="compare-search" className="text-xs font-semibold uppercase tracking-wide text-[#7b8794]">
                    {replacingId ? 'Choose Replacement Product' : 'Add Product to Compare'}
                  </label>
                  {replacingId && (
                    <button
                      type="button"
                      onClick={() => setReplacingId(null)}
                      className="text-xs font-medium text-teal-700 hover:underline"
                    >
                      Cancel replace
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="relative sm:col-span-2">
                    <Search className="h-4 w-4 text-[#7b8794] absolute left-3 top-3" />
                    <input
                      id="compare-search"
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search by product name, brand, or feature…"
                      className="input-field pl-9 py-2 text-sm"
                    />
                  </div>
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    aria-label="Filter comparison products by category"
                    className="input-field py-2 text-sm"
                  >
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {c === 'All' ? 'All Categories' : c}
                      </option>
                    ))}
                  </select>
                </div>

                {visibleSuggestions.length > 0 ? (
                  <div className="rounded-xl border border-[#e5e3dc] divide-y divide-[#eceae4] bg-white max-h-56 overflow-y-auto">
                    {visibleSuggestions.map((p) => (
                      <div
                        key={p.id}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-[#f7f6f2] transition"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-medium text-[#1f2933] truncate">{p.name}</p>
                          </div>
                          <p className="text-xs text-[#7b8794]">
                            {p.brand || NA} · {p.category || 'General'} · {formatPrice(p.price, p.currency)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleAddOrReplace(p.id)}
                          className="btn-secondary px-2.5 py-1 text-xs shrink-0 hover:border-teal-400 hover:text-teal-800"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          {replacingId ? 'Select' : 'Add'}
                        </button>
                      </div>
                    ))}
                    {suggestions.length > MAX_SUGGESTIONS && (
                      <p className="px-3.5 py-2 text-[11px] text-[#7b8794] bg-[#faf9f6] text-center">
                        Showing {MAX_SUGGESTIONS} of {suggestions.length} matching products. Refine your search to narrow results.
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-[#7b8794] italic px-1">
                    {suggestions.length === 0 && selectedProducts.length === eligibleProducts.length
                      ? 'All eligible products are already selected.'
                      : 'No matching products found. Try another search or category.'}
                  </p>
                )}
              </div>
            </>
          )}

          {/* Comparison Parameters */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-[#eceae4]">
            <div>
              <label htmlFor="compare-budget" className="block text-xs font-medium text-[#323f4b] mb-1">
                Budget (USD, optional)
              </label>
              <input
                id="compare-budget"
                type="number"
                min="0"
                placeholder="e.g., 1400"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label htmlFor="compare-usecase" className="block text-xs font-medium text-[#323f4b] mb-1">
                Intended Usage
              </label>
              <select
                id="compare-usecase"
                value={useCase}
                onChange={(e) => setUseCase(e.target.value)}
                className="input-field"
              >
                <option value="general">General</option>
                <option value="student">Student</option>
                <option value="professional">Professional</option>
                <option value="gamer">Gamer</option>
              </select>
            </div>
            <div>
              <label htmlFor="compare-features" className="block text-xs font-medium text-[#323f4b] mb-1">
                Required Features
              </label>
              <input
                id="compare-features"
                type="text"
                placeholder="e.g., OLED, Fast Charging"
                value={requiredFeatures}
                onChange={(e) => setRequiredFeatures(e.target.value)}
                className="input-field"
              />
            </div>
          </div>

          {error && <InfoCallout tone="rose">{error}</InfoCallout>}

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={runComparison}
              disabled={loading || selectedProducts.length < 2}
              className="btn-primary"
            >
              <Scale className="h-4 w-4" />
              {loading ? 'Comparing…' : 'Compare Selected Products'}
            </button>
            {comparisonResult?.id && (
              <button
                type="button"
                onClick={() => onGenerateReport(comparisonResult.id)}
                className="btn-secondary"
              >
                <FileText className="h-4 w-4" />
                Generate Report
              </button>
            )}
          </div>
        </div>

        {/* Weight Sliders */}
        <WeightSliders weights={weights} onChange={setWeights} />
      </div>

      {/* Comparison Results */}
      {comparisonResult && rankings.length > 0 && (
        <div className="space-y-6">
          {/* Winner Banner */}
          <div className="card p-5 border-l-4 border-l-teal-700 bg-white">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 uppercase tracking-wide">
                  <Trophy className="h-4 w-4" />
                  Recommended Choice
                </div>
                <h3 className="text-xl font-bold text-[#1f2933]">
                  {comparisonResult.recommendation?.recommended_product_name}
                </h3>
                <p className="text-sm text-[#52606d] max-w-3xl">
                  {comparisonResult.recommendation?.summary}
                </p>
              </div>
              <div className="rounded-2xl bg-teal-700 text-white px-5 py-3 text-center">
                <p className="text-2xl font-bold">{comparisonResult.recommendation?.score}</p>
                <p className="text-[11px] text-teal-100">Weighted / 10</p>
              </div>
            </div>
          </div>

          {comparisonResult.conflicts?.length > 0 && (
            <InfoCallout tone="amber" title="Missing or Conflicting Information Detected">
              <ul className="list-disc pl-5 space-y-1 mt-1">
                {comparisonResult.conflicts.map((c, idx) => (
                  <li key={idx}>{c}</li>
                ))}
              </ul>
            </InfoCallout>
          )}

          {/* Side-by-Side Table */}
          <div className="card overflow-hidden">
            <div className="p-5 border-b border-[#eceae4] flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-[#1f2933]">Side-by-Side Comparison Table</h3>
              <span className="text-xs text-[#7b8794]">
                Highlighted rows indicate differences between products
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-[#f7f6f2] border-b border-[#e5e3dc]">
                    <th className="p-3.5 text-left text-xs font-semibold uppercase text-[#52606d] w-44">
                      Attribute
                    </th>
                    {rankings.map((item) => {
                      const isWinner = item.product.id === winnerId
                      return (
                        <th
                          key={item.product.id}
                          className={`p-3.5 text-left min-w-[220px] ${
                            isWinner ? 'bg-teal-50/70' : ''
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-[#1f2933]">{item.product.name}</span>
                            {isWinner && (
                              <span className="rounded-full bg-teal-700 text-white text-[10px] font-semibold px-2 py-0.5">
                                Best Fit
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-medium text-teal-800 mt-0.5">
                            Weighted Score: {item.weighted_score}/10
                          </p>
                        </th>
                      )
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eceae4]">
                  <tr className={columnDiffs.price ? 'bg-amber-50/35' : ''}>
                    <td className="p-3.5 font-medium text-[#323f4b]">Price</td>
                    {rankings.map((item) => (
                      <td key={item.product.id} className="p-3.5 font-semibold text-[#1f2933]">
                        {formatPrice(item.product.price, item.product.currency)}
                        {!item.within_budget && (
                          <span className="ml-2 text-xs font-medium text-rose-600">(Over budget)</span>
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr className={columnDiffs.brand ? 'bg-amber-50/35' : ''}>
                    <td className="p-3.5 font-medium text-[#323f4b]">Brand</td>
                    {rankings.map((item) => (
                      <td key={item.product.id} className="p-3.5 text-[#3e4c59]">
                        {item.product.brand || NA}
                      </td>
                    ))}
                  </tr>
                  {(comparisonResult.spec_matrix || []).map((row) => (
                    <tr key={row.attribute} className={row.differs ? 'bg-amber-50/35' : ''}>
                      <td className="p-3.5 font-medium text-[#323f4b]">
                        {row.attribute}
                        {row.differs && (
                          <span className="ml-1.5 text-[10px] uppercase font-semibold text-amber-700">
                            Diff
                          </span>
                        )}
                      </td>
                      {rankings.map((item) => (
                        <td key={item.product.id} className="p-3.5 text-[#3e4c59]">
                          {row.values[item.product.id] ?? NA}
                        </td>
                      ))}
                    </tr>
                  ))}
                  <tr>
                    <td className="p-3.5 font-medium text-[#323f4b]">Features</td>
                    {rankings.map((item) => (
                      <td key={item.product.id} className="p-3.5">
                        {item.product.features?.length ? (
                          <div className="flex flex-wrap gap-1">
                            {item.product.features.map((f) => (
                              <span
                                key={f}
                                className="rounded-md bg-teal-50 text-teal-800 border border-teal-100 px-2 py-0.5 text-xs"
                              >
                                {f}
                              </span>
                            ))}
                          </div>
                        ) : (
                          NA
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr className={columnDiffs.performance ? 'bg-amber-50/35' : ''}>
                    <td className="p-3.5 font-medium text-[#323f4b]">Performance</td>
                    {rankings.map((item) => (
                      <td key={item.product.id} className="p-3.5 text-[#3e4c59]">
                        {item.product.performance || NA}
                      </td>
                    ))}
                  </tr>
                  <tr className={columnDiffs.battery_life ? 'bg-amber-50/35' : ''}>
                    <td className="p-3.5 font-medium text-[#323f4b]">Battery Life</td>
                    {rankings.map((item) => (
                      <td key={item.product.id} className="p-3.5 text-[#3e4c59]">
                        {item.product.battery_life || NA}
                      </td>
                    ))}
                  </tr>
                  <tr className={columnDiffs.durability ? 'bg-amber-50/35' : ''}>
                    <td className="p-3.5 font-medium text-[#323f4b]">Durability</td>
                    {rankings.map((item) => (
                      <td key={item.product.id} className="p-3.5 text-[#3e4c59]">
                        {item.product.durability || NA}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="p-3.5 font-medium text-[#323f4b]">Advantages</td>
                    {rankings.map((item) => (
                      <td key={item.product.id} className="p-3.5">
                        {item.product.advantages?.length ? (
                          <ul className="space-y-1 text-xs text-emerald-900">
                            {item.product.advantages.map((a, idx) => (
                              <li key={idx} className="flex items-start gap-1.5">
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                                {a}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          NA
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="p-3.5 font-medium text-[#323f4b]">Disadvantages</td>
                    {rankings.map((item) => (
                      <td key={item.product.id} className="p-3.5">
                        {item.product.disadvantages?.length ? (
                          <ul className="space-y-1 text-xs text-rose-900">
                            {item.product.disadvantages.map((d, idx) => (
                              <li key={idx} className="flex items-start gap-1.5">
                                <AlertTriangle className="h-3.5 w-3.5 text-rose-500 shrink-0 mt-0.5" />
                                {d}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          NA
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="p-3.5 font-medium text-[#323f4b]">Customer Review Summary</td>
                    {rankings.map((item) => (
                      <td key={item.product.id} className="p-3.5 space-y-1">
                        <SentimentBadge sentiment={item.review_summary?.overall_sentiment} />
                        {item.review_summary?.total_reviews > 0 && (
                          <p className="text-xs text-[#52606d]">
                            {item.review_summary.positive_count} positive ·{' '}
                            {item.review_summary.neutral_count} neutral ·{' '}
                            {item.review_summary.negative_count} negative
                          </p>
                        )}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
