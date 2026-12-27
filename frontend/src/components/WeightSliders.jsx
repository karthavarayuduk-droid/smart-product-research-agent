import React from 'react'
import { SlidersHorizontal } from 'lucide-react'

const FIELDS = [
  { key: 'price', label: 'Price' },
  { key: 'performance', label: 'Performance' },
  { key: 'battery_life', label: 'Battery Life' },
  { key: 'durability', label: 'Durability' },
  { key: 'features', label: 'Features' },
]

export const PRESET_WEIGHTS = {
  general: { price: 30, performance: 30, battery_life: 20, durability: 10, features: 10 },
  student: { price: 35, performance: 20, battery_life: 25, durability: 10, features: 10 },
  professional: { price: 15, performance: 30, battery_life: 25, durability: 20, features: 10 },
  gamer: { price: 15, performance: 45, battery_life: 10, durability: 10, features: 20 },
}

export default function WeightSliders({ weights, onChange }) {
  const total = Object.values(weights).reduce((acc, v) => acc + Number(v || 0), 0)

  const handleSlide = (key, value) => {
    onChange({ ...weights, [key]: Number(value) })
  }

  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-teal-700" />
          <h3 className="text-sm font-semibold text-[#1f2933]">Feature Importance Weights</h3>
        </div>
        <span
          className={`text-xs font-medium px-2.5 py-0.5 rounded-full border ${
            Math.round(total) === 100
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-teal-50 text-teal-800 border-teal-200'
          }`}
        >
          Total: {Math.round(total)}% {Math.round(total) !== 100 ? '(auto-normalized)' : ''}
        </span>
      </div>

      <div className="space-y-3.5">
        {FIELDS.map(({ key, label }) => {
          const val = Number(weights[key] || 0)
          const pct = total > 0 ? Math.round((val / total) * 100) : 20
          return (
            <div key={key}>
              <div className="flex justify-between text-xs mb-1">
                <label htmlFor={`weight-${key}`} className="font-medium text-[#3e4c59]">
                  {label}
                </label>
                <span className="text-teal-800 font-semibold">
                  {val}% {Math.round(total) !== 100 ? `(${pct}% eff.)` : ''}
                </span>
              </div>
              <input
                id={`weight-${key}`}
                type="range"
                min="0"
                max="100"
                step="5"
                value={val}
                onChange={(e) => handleSlide(key, e.target.value)}
                className="w-full h-2 bg-[#e5e3dc] rounded-lg appearance-none cursor-pointer accent-teal-700"
              />
            </div>
          )
        })}
      </div>

      <div className="mt-4 flex flex-wrap gap-1.5">
        {Object.entries(PRESET_WEIGHTS).map(([presetKey, preset]) => (
          <button
            key={presetKey}
            type="button"
            onClick={() => onChange({ ...preset })}
            className="rounded-lg border border-[#d9d6cd] bg-[#f7f6f2] px-2.5 py-1 text-xs font-medium capitalize text-[#3e4c59] hover:border-teal-400 hover:bg-teal-50 hover:text-teal-800 transition"
          >
            {presetKey}
          </button>
        ))}
      </div>
    </div>
  )
}
