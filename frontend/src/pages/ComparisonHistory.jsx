import React, { useMemo, useState } from 'react'
import { ExternalLink, FileText, History, Search, Trash2 } from 'lucide-react'
import { InfoCallout } from '../components/StatusBadge'

export default function ComparisonHistory({
  history = [],
  onOpenComparison,
  onDeleteComparison,
  onGenerateReport,
  onNavigate,
}) {
  const [query, setQuery] = useState('')

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return history
    return history.filter(
      (item) =>
        String(item.title || '').toLowerCase().includes(q) ||
        String(item.use_case || '').toLowerCase().includes(q) ||
        String(item.recommendation?.recommended_product_name || '').toLowerCase().includes(q)
    )
  }, [history, query])

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-[#1f2933]">
            Saved Comparisons ({filtered.length})
          </h3>
          <p className="text-xs text-[#52606d]">
            View, reopen, generate reports, or delete previously saved comparison sessions.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {history.length > 0 && (
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-[#7b8794] absolute left-3 top-2.5" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter history…"
                className="input-field pl-8 py-1.5 text-xs w-44 sm:w-56"
              />
            </div>
          )}
          <button
            type="button"
            onClick={() => onNavigate('comparison')}
            className="btn-primary text-xs py-2"
          >
            New Comparison
          </button>
        </div>
      </div>

      {history.length === 0 ? (
        <InfoCallout tone="neutral" title="No Saved Comparisons Yet">
          Run a side-by-side comparison from the <strong>Product Comparison</strong> page and it will automatically be saved here.
        </InfoCallout>
      ) : filtered.length === 0 ? (
        <InfoCallout tone="neutral">No saved comparisons match “{query}”.</InfoCallout>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((item) => (
            <div key={item.id} className="card p-5 flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <History className="h-4 w-4 text-teal-700 shrink-0" />
                    <h4 className="text-sm font-bold text-[#1f2933] truncate">{item.title}</h4>
                  </div>
                  <span className="rounded-full bg-teal-50 text-teal-800 border border-teal-100 px-2.5 py-0.5 text-[11px] font-medium capitalize shrink-0">
                    {item.use_case || 'general'}
                  </span>
                </div>
                <p className="text-xs text-[#52606d]">
                  Winner:{' '}
                  <strong className="text-[#1f2933]">
                    {item.recommendation?.recommended_product_name || 'Information not available'}
                  </strong>{' '}
                  ({item.recommendation?.score ?? 0}/10)
                </p>
                <p className="text-xs text-[#7b8794]">
                  {item.budget != null ? `Budget: $${Number(item.budget).toLocaleString()} · ` : ''}
                  {item.created_at ? new Date(item.created_at).toLocaleString() : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#eceae4]">
                <button
                  type="button"
                  onClick={() => onOpenComparison(item)}
                  className="btn-primary py-1.5 px-3 text-xs"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open Research
                </button>
                <button
                  type="button"
                  onClick={() => onGenerateReport(item.id)}
                  className="btn-secondary py-1.5 px-3 text-xs"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Report
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteComparison(item.id)}
                  className="ml-auto rounded-lg p-2 text-[#9aa5b1] hover:text-rose-600 hover:bg-rose-50 transition"
                  aria-label={`Delete ${item.title}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
