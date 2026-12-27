import React from 'react'
import {
  ArrowRight,
  BarChart3,
  Clock,
  FileText,
  Package,
  Scale,
  Search,
  Sparkles,
} from 'lucide-react'

export default function Dashboard({
  dashboard,
  health,
  onNavigate,
  onOpenComparison,
}) {
  const recentComparisons = (dashboard?.recent_comparisons || []).slice(0, 5)
  const recentResearch = (dashboard?.recent_research || []).slice(0, 5)
  const recentProducts = (dashboard?.recent_products || []).slice(0, 4)

  const stats = [
    {
      label: 'Products Researched',
      value: dashboard?.total_products ?? 0,
      icon: Package,
      color: 'bg-teal-50 text-teal-700 border-teal-100',
    },
    {
      label: 'Comparisons Completed',
      value: dashboard?.total_comparisons ?? 0,
      icon: Scale,
      color: 'bg-emerald-50 text-emerald-700 border-emerald-100',
    },
    {
      label: 'Research Reports',
      value: dashboard?.total_reports ?? 0,
      icon: FileText,
      color: 'bg-[#f2f1ec] text-[#323f4b] border-[#e5e3dc]',
    },
    {
      label: 'Indexed Vectors',
      value: health?.components?.vector_search?.indexed_products ?? dashboard?.total_products ?? 0,
      icon: BarChart3,
      color: 'bg-teal-50 text-teal-800 border-teal-100',
    },
  ]

  return (
    <div className="space-y-6">
      {/* Clean Editorial Hero */}
      <div className="card border-l-4 border-l-teal-700 p-6 sm:p-8">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="max-w-2xl space-y-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-teal-700">
              AI-Powered Product Intelligence
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#1f2933] tracking-tight">
              Welcome to Smart Product Research &amp; Comparison Agent
            </h1>
            <p className="text-sm text-[#52606d] leading-relaxed">
              Research products by name, public URL, requirements, or CSV/JSON import.
              Run structured side-by-side comparisons with weighted scoring, review insights, and grounded AI recommendations.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('research')}
              className="btn-primary"
            >
              <Search className="h-4 w-4" />
              Research Products
            </button>
            <button
              type="button"
              onClick={() => onNavigate('comparison')}
              className="btn-secondary"
            >
              <Scale className="h-4 w-4 text-teal-700" />
              Start Comparison
            </button>
          </div>
        </div>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {stats.map(({ label, value, icon: Icon, color }) => (
          <div key={label} className="card p-5 flex items-center gap-4">
            <div className={`h-11 w-11 rounded-xl border flex items-center justify-center shrink-0 ${color}`}>
              <Icon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-2xl font-bold text-[#1f2933] leading-tight">{value}</p>
              <p className="text-xs font-medium text-[#52606d] truncate">{label}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Main Two-Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recently Compared */}
        <section className="card p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-[#1f2933]">Recently Compared Products</h3>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs font-medium text-teal-700 hover:underline inline-flex items-center gap-1"
            >
              View history <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {recentComparisons.length ? (
            <div className="divide-y divide-[#eceae4]">
              {recentComparisons.map((cmp) => (
                <div key={cmp.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#1f2933] truncate">{cmp.title}</p>
                    <p className="text-xs text-[#52606d] truncate">
                      Winner:{' '}
                      <span className="text-teal-800 font-medium">
                        {cmp.recommendation?.recommended_product_name}
                      </span>{' '}
                      ({cmp.recommendation?.score}/10) · {cmp.use_case}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenComparison(cmp)}
                    className="btn-secondary px-3 py-1.5 text-xs shrink-0"
                  >
                    Open
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl bg-[#f7f6f2] border border-dashed border-[#d9d6cd] p-6 text-center">
              <p className="text-sm text-[#52606d] mb-3">No comparisons saved yet.</p>
              <button
                type="button"
                onClick={() => onNavigate('comparison')}
                className="btn-primary text-xs py-2"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Compare Products Now
              </button>
            </div>
          )}
        </section>

        {/* Recent Research Activity */}
        <section className="card p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-[#1f2933]">Recent Research Activity</h3>
            <button
              type="button"
              onClick={() => onNavigate('research')}
              className="text-xs font-medium text-teal-700 hover:underline inline-flex items-center gap-1"
            >
              Add research <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {recentResearch.length ? (
            <div className="space-y-2.5">
              {recentResearch.map((log, idx) => (
                <div
                  key={log.id || idx}
                  className="flex items-center justify-between gap-3 rounded-xl bg-[#f7f6f2] px-3.5 py-2.5 border border-[#eceae4]"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#1f2933] truncate">{log.query}</p>
                    <p className="text-xs text-[#7b8794] capitalize flex items-center gap-1 mt-0.5">
                      <Clock className="h-3 w-3 shrink-0" />
                      {(log.method || 'research').replace('_', ' ')} · {log.result_count} result(s)
                    </p>
                  </div>
                </div>
              ))}
            </div>
          ) : recentProducts.length ? (
            <div className="space-y-2.5">
              {recentProducts.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-[#f7f6f2] px-3.5 py-2.5 border border-[#eceae4]"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#1f2933] truncate">{p.name}</p>
                    <p className="text-xs text-[#52606d]">
                      {p.category} · {p.price != null ? `$${Number(p.price).toLocaleString()}` : 'Information not available'}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl bg-[#f7f6f2] border border-dashed border-[#d9d6cd] p-6 text-center">
              <p className="text-sm text-[#52606d] mb-3">
                No user-imported or researched products yet.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('research')}
                className="btn-primary text-xs py-2"
              >
                <Search className="h-3.5 w-3.5" />
                Research or Import Products
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
