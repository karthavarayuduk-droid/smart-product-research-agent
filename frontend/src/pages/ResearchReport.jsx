import React, { useState } from 'react'
import { Download, FileJson, FileText, Printer } from 'lucide-react'
import { api } from '../api/client'
import { InfoCallout } from '../components/StatusBadge'
import { NA, formatPrice, getSourceMeta } from '../utils/catalog'

export default function ResearchReport({
  products = [],
  reports = [],
  activeReport,
  onSelectReport,
  onReportGenerated,
}) {
  const [title, setTitle] = useState('')
  const [useCase, setUseCase] = useState('general')
  const [budget, setBudget] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const handleGenerate = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const report = await api.generateReport({
        title: title.trim() || undefined,
        use_case: useCase,
        budget: budget !== '' ? Number(budget) : null,
        product_ids: products.slice(0, 4).map((p) => p.id),
      })
      onReportGenerated(report)
      setTitle('')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 no-print">
        <form onSubmit={handleGenerate} className="card p-5 lg:col-span-2 space-y-4">
          <h3 className="text-base font-semibold text-[#1f2933]">Generate Structured Research Report</h3>
          {products.length < 2 && (
            <InfoCallout tone="neutral">
              At least two eligible products are needed to generate a new comparison report.
            </InfoCallout>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              placeholder="Report title (optional)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="input-field"
            />
            <select
              value={useCase}
              onChange={(e) => setUseCase(e.target.value)}
              className="input-field"
            >
              <option value="general">General</option>
              <option value="student">Student</option>
              <option value="professional">Professional</option>
              <option value="gamer">Gamer</option>
            </select>
            <input
              type="number"
              min="0"
              placeholder="Budget (USD)"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              className="input-field"
            />
          </div>
          {error && <InfoCallout tone="rose">{error}</InfoCallout>}
          <button type="submit" disabled={loading || products.length < 2} className="btn-primary">
            <FileText className="h-4 w-4" />
            {loading ? 'Generating…' : 'Generate New Report'}
          </button>
        </form>

        <div className="card p-5 space-y-3">
          <h4 className="text-sm font-semibold text-[#1f2933]">Saved Reports ({reports.length})</h4>
          <div className="space-y-2 max-h-40 overflow-y-auto">
            {reports.length === 0 ? (
              <p className="text-xs text-[#7b8794]">No reports generated yet.</p>
            ) : (
              reports.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onSelectReport(r)}
                  className={`w-full text-left rounded-xl border px-3 py-2 text-xs transition ${
                    activeReport?.id === r.id
                      ? 'border-teal-600 bg-teal-50 text-teal-900 font-semibold'
                      : 'border-[#e5e3dc] hover:bg-[#f7f6f2] text-[#323f4b]'
                  }`}
                >
                  <p className="truncate">{r.title}</p>
                  <p className="text-[10px] text-[#7b8794]">
                    {r.created_at ? new Date(r.created_at).toLocaleString() : ''}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {activeReport ? (
        <div className="card p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#eceae4] pb-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-teal-700">
                Smart Product Research Report
              </p>
              <h2 className="text-2xl font-bold text-[#1f2933] mt-1">{activeReport.title}</h2>
              <p className="text-xs text-[#52606d] mt-1">{activeReport.overview}</p>
            </div>
            <div className="no-print flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => api.downloadReport(activeReport.id, 'markdown').catch((e) => setError(e.message))}
                className="btn-primary py-2 text-xs"
              >
                <Download className="h-3.5 w-3.5" />
                Markdown (.md)
              </button>
              <button
                type="button"
                onClick={() => api.downloadReport(activeReport.id, 'json').catch((e) => setError(e.message))}
                className="btn-secondary py-2 text-xs"
              >
                <FileJson className="h-3.5 w-3.5" />
                JSON
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="btn-secondary py-2 text-xs"
              >
                <Printer className="h-3.5 w-3.5" />
                Print / PDF
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-bold text-[#1f2933]">1. Comparison Overview</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-[#e5e3dc] text-xs uppercase text-[#7b8794]">
                    <th className="py-2 pr-4">Product</th>
                    <th className="py-2 pr-4">Brand</th>
                    <th className="py-2 pr-4">Price</th>
                    <th className="py-2 pr-4">Score</th>
                    <th className="py-2 pr-4">Sentiment</th>
                    <th className="py-2">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eceae4]">
                  {(activeReport.rankings || []).map((item) => (
                    <tr key={item.product.id}>
                      <td className="py-2.5 pr-4 font-semibold text-[#1f2933]">{item.product.name}</td>
                      <td className="py-2.5 pr-4 text-[#52606d]">{item.product.brand || NA}</td>
                      <td className="py-2.5 pr-4 text-[#1f2933]">
                        {item.product.price != null ? formatPrice(item.product.price, item.product.currency) : NA}
                      </td>
                      <td className="py-2.5 pr-4 font-bold text-teal-800">{item.weighted_score}/10</td>
                      <td className="py-2.5 pr-4 text-[#52606d]">
                        {item.review_summary?.overall_sentiment || NA}
                      </td>
                      <td className="py-2.5 text-xs text-[#7b8794]">{getSourceMeta(item.product).label}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl bg-teal-50/60 border border-teal-200 p-5 space-y-2">
            <h3 className="text-sm font-bold text-teal-900">2. Final AI Recommendation</h3>
            <p className="text-base font-bold text-[#1f2933]">
              {activeReport.recommendation?.recommended_product_name} (
              {activeReport.recommendation?.score}/10)
            </p>
            <p className="text-sm text-[#323f4b]">{activeReport.recommendation?.summary}</p>
            <ul className="list-disc pl-5 text-xs text-[#3e4c59] space-y-1 pt-1">
              {(activeReport.recommendation?.reasons || []).map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          </div>

          <details className="rounded-xl border border-[#e5e3dc] p-4">
            <summary className="text-xs font-semibold text-[#323f4b] cursor-pointer">
              View Raw Markdown Content
            </summary>
            <pre className="mt-3 text-xs text-[#52606d] whitespace-pre-wrap overflow-x-auto bg-[#f7f6f2] p-3 rounded-lg">
              {activeReport.markdown}
            </pre>
          </details>
        </div>
      ) : (
        <InfoCallout tone="neutral">
          Generate a report above or click <strong>Report</strong> on any saved comparison to preview and download it.
        </InfoCallout>
      )}
    </div>
  )
}
