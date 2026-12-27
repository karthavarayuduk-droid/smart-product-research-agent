import React, { useMemo, useState } from 'react'
import { AlertCircle, CheckCircle2, Sparkles, Trophy } from 'lucide-react'
import { api } from '../api/client'
import WeightSliders, { PRESET_WEIGHTS } from '../components/WeightSliders'
import { InfoCallout, SentimentBadge } from '../components/StatusBadge'
import { NA, filterCatalogProducts, formatPrice } from '../utils/catalog'

const USE_CASES = [
  { id: 'student', label: 'Student', desc: 'Budget value & all-day battery' },
  { id: 'professional', label: 'Professional', desc: 'Durability, battery & quiet speed' },
  { id: 'gamer', label: 'Gamer', desc: 'Maximum performance & high-refresh' },
  { id: 'general', label: 'General', desc: 'Balanced everyday choice' },
]

export default function AIRecommendation({ products = [], presentationMode = false }) {
  const [useCase, setUseCase] = useState('student')
  const [budget, setBudget] = useState('1300')
  const [requirementsText, setRequirementsText] = useState('')
  const [requiredFeatures, setRequiredFeatures] = useState('')
  const [weights, setWeights] = useState(PRESET_WEIGHTS.student)
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const eligibleProducts = useMemo(
    () => filterCatalogProducts(products, presentationMode),
    [products, presentationMode]
  )

  const selectUseCase = (id) => {
    setUseCase(id)
    setWeights({ ...PRESET_WEIGHTS[id] })
  }

  const handleRecommend = async (e) => {
    e.preventDefault()
    setError('')
    if (presentationMode && eligibleProducts.length === 0) {
      setError('No eligible products available in Presentation Mode. Import or research products first.')
      return
    }
    setLoading(true)
    try {
      const payload = {
        budget: budget !== '' ? Number(budget) : null,
        use_case: useCase,
        requirements_text: requirementsText.trim() || null,
        required_features: requiredFeatures
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        weights,
      }
      if (presentationMode && eligibleProducts.length > 0) {
        payload.product_ids = eligibleProducts.map((p) => p.id)
      }
      const res = await api.recommend(payload)
      setResult(res)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const rec = result?.recommendation

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form onSubmit={handleRecommend} className="card p-6 lg:col-span-2 space-y-5">
          <div>
            <h3 className="text-base font-semibold text-[#1f2933]">Get Personalized AI Recommendation</h3>
            <p className="text-xs text-[#52606d] mt-0.5">
              Evaluates budget, intended usage, required features, performance, and customer feedback without simply choosing the cheapest option.
            </p>
          </div>

          {presentationMode && products.length > 0 && eligibleProducts.length === 0 && (
            <InfoCallout tone="neutral" title="No Eligible Products Available">
              Built-in sample records are hidden in Presentation Mode. Import a CSV/JSON dataset or research a product URL to generate recommendations.
            </InfoCallout>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {USE_CASES.map((uc) => (
              <button
                key={uc.id}
                type="button"
                onClick={() => selectUseCase(uc.id)}
                className={`rounded-xl border p-3 text-left transition ${
                  useCase === uc.id
                    ? 'border-teal-600 bg-teal-50 ring-1 ring-teal-500/20'
                    : 'border-[#e5e3dc] hover:border-[#c9c5ba] bg-white'
                }`}
              >
                <p className="text-sm font-semibold text-[#1f2933]">{uc.label}</p>
                <p className="text-[11px] text-[#52606d] mt-0.5">{uc.desc}</p>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="rec-budget" className="block text-xs font-medium text-[#323f4b] mb-1">
                Maximum Budget (USD)
              </label>
              <input
                id="rec-budget"
                type="number"
                min="0"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                placeholder="e.g., 1300"
                className="input-field"
              />
            </div>
            <div>
              <label htmlFor="rec-features" className="block text-xs font-medium text-[#323f4b] mb-1">
                Required Features (comma-separated)
              </label>
              <input
                id="rec-features"
                type="text"
                value={requiredFeatures}
                onChange={(e) => setRequiredFeatures(e.target.value)}
                placeholder="e.g., Fast Charging, OLED"
                className="input-field"
              />
            </div>
          </div>

          <div>
            <label htmlFor="rec-query" className="block text-xs font-medium text-[#323f4b] mb-1">
              Focus Category or Extra Preferences (optional)
            </label>
            <input
              id="rec-query"
              type="text"
              value={requirementsText}
              onChange={(e) => setRequirementsText(e.target.value)}
              placeholder="e.g., laptop for coding and multitasking"
              className="input-field"
            />
          </div>

          {error && <InfoCallout tone="rose">{error}</InfoCallout>}

          <button
            type="submit"
            disabled={loading || (presentationMode && products.length > 0 && eligibleProducts.length === 0)}
            className="btn-primary"
          >
            <Sparkles className="h-4 w-4" />
            {loading ? 'Generating Recommendation…' : 'Generate AI Recommendation'}
          </button>
        </form>

        <WeightSliders weights={weights} onChange={setWeights} />
      </div>

      {rec && (
        <div className="space-y-6">
          <div className="card p-6 bg-[#1f2933] text-white border-[#1f2933]">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-2 max-w-3xl">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-600/30 border border-teal-400/40 px-3 py-1 text-xs font-semibold text-teal-100">
                  <Trophy className="h-3.5 w-3.5" />
                  Top Recommendation ({result.use_case} profile)
                </span>
                <h3 className="text-2xl sm:text-3xl font-bold">{rec.recommended_product_name}</h3>
                <p className="text-sm text-slate-200 leading-relaxed">{rec.summary}</p>
                <p className="text-[11px] text-slate-400">Generated by: {rec.generated_by}</p>
              </div>
              <div className="rounded-2xl bg-teal-600 text-white px-6 py-4 text-center">
                <p className="text-3xl font-bold">{rec.score}</p>
                <p className="text-xs font-medium text-teal-100">Score / 10</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="card p-5 space-y-3">
              <h4 className="text-sm font-semibold text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Why This Product Is Recommended
              </h4>
              <ul className="space-y-2 text-sm text-[#323f4b]">
                {(rec.reasons || []).map((r, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-emerald-600 shrink-0" />
                    <span>{r}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="card p-5 space-y-3">
              <h4 className="text-sm font-semibold text-amber-800 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 text-amber-600" />
                Key Limitations &amp; Trade-offs
              </h4>
              <ul className="space-y-2 text-sm text-[#323f4b]">
                {(rec.limitations || []).map((l, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-amber-500 shrink-0" />
                    <span>{l}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="card p-5">
            <h4 className="text-sm font-semibold text-[#1f2933] mb-3">All Evaluated Options (Ranked)</h4>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-[#e5e3dc] text-xs uppercase text-[#7b8794]">
                    <th className="py-2 pr-4">Rank</th>
                    <th className="py-2 pr-4">Product</th>
                    <th className="py-2 pr-4">Price</th>
                    <th className="py-2 pr-4">Budget Fit</th>
                    <th className="py-2 pr-4">Sentiment</th>
                    <th className="py-2 text-right">Weighted Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eceae4]">
                  {result.rankings.map((item, idx) => (
                    <tr key={item.product.id} className={idx === 0 ? 'bg-teal-50/50' : ''}>
                      <td className="py-2.5 pr-4 font-bold text-teal-800">#{idx + 1}</td>
                      <td className="py-2.5 pr-4 font-medium text-[#1f2933]">{item.product.name}</td>
                      <td className="py-2.5 pr-4 text-[#52606d]">
                        {item.product.price != null ? formatPrice(item.product.price, item.product.currency) : NA}
                      </td>
                      <td className="py-2.5 pr-4">
                        <span
                          className={`text-xs font-medium ${
                            item.within_budget ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {item.within_budget ? 'Within budget' : 'Over budget'}
                        </span>
                      </td>
                      <td className="py-2.5 pr-4">
                        <SentimentBadge sentiment={item.review_summary?.overall_sentiment} />
                      </td>
                      <td className="py-2.5 text-right font-bold text-[#1f2933]">
                        {item.weighted_score}/10
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
