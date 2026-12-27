import React from 'react'
import { getSourceMeta } from '../utils/catalog'

export function SentimentBadge({ sentiment }) {
  const s = (sentiment || '').toLowerCase()
  let cls = 'bg-stone-100 text-stone-600 border-stone-200'
  if (s.includes('positive')) cls = 'bg-emerald-50 text-emerald-800 border-emerald-200'
  else if (s.includes('negative')) cls = 'bg-rose-50 text-rose-800 border-rose-200'
  else if (s.includes('mixed') || s.includes('neutral')) cls = 'bg-amber-50 text-amber-800 border-amber-200'

  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${cls}`}>
      {sentiment || 'Information not available'}
    </span>
  )
}

export function SourceBadge({ source, isSample, product }) {
  const meta = getSourceMeta(product || { source, is_sample: isSample })
  return (
    <span
      title={meta.detail}
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${meta.className}`}
    >
      {meta.label}
    </span>
  )
}

export function ReviewProvenanceBadge({ type }) {
  const key = String(type || '').toLowerCase()
  if (key === 'illustrative_demo') {
    return (
      <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 whitespace-nowrap">
        Illustrative Demo Reviews
      </span>
    )
  }
  if (key === 'sourced' || key === 'genuine_sourced') {
    return (
      <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 whitespace-nowrap">
        Sourced Reviews
      </span>
    )
  }
  if (key === 'user_provided') {
    return (
      <span className="inline-flex items-center rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-800 whitespace-nowrap">
        User-Provided Reviews
      </span>
    )
  }
  return null
}

export function InfoCallout({ tone = 'teal', title, children }) {
  const styles = {
    teal: 'bg-teal-50/70 border-teal-200 text-teal-950',
    blue: 'bg-teal-50/70 border-teal-200 text-teal-950',
    amber: 'bg-amber-50/80 border-amber-200 text-amber-950',
    rose: 'bg-rose-50/80 border-rose-200 text-rose-950',
    emerald: 'bg-emerald-50/80 border-emerald-200 text-emerald-950',
    neutral: 'bg-[#f2f1ec] border-[#dedbd2] text-[#323f4b]',
  }
  return (
    <div className={`rounded-xl border px-4 py-3 text-sm ${styles[tone] || styles.teal}`}>
      {title && <p className="font-semibold mb-0.5">{title}</p>}
      <div className="opacity-90">{children}</div>
    </div>
  )
}
