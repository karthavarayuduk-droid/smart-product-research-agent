import React, { useState } from 'react'
import {
  LayoutDashboard,
  Search,
  Scale,
  MessageSquareHeart,
  Sparkles,
  History,
  FileText,
  Menu,
  X,
  Activity,
  LogOut,
  UserCircle2,
} from 'lucide-react'

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'research', label: 'Product Research', icon: Search },
  { id: 'comparison', label: 'Product Comparison', icon: Scale },
  { id: 'reviews', label: 'Review Analysis', icon: MessageSquareHeart },
  { id: 'recommendation', label: 'AI Recommendation', icon: Sparkles },
  { id: 'history', label: 'Comparison History', icon: History },
  { id: 'report', label: 'Research Report', icon: FileText },
]

export default function Layout({
  activePage,
  onNavigate,
  health,
  user,
  onLogout,
  children,
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [showDiagnostics, setShowDiagnostics] = useState(false)

  const apiOnline = health?.status === 'ok'
  const dbConnected = Boolean(health?.components?.database?.connected)
  const dbMode = dbConnected ? 'MongoDB Atlas' : 'In-Memory Fallback'
  const dbDetail = health?.components?.database?.mode || 'Unavailable'
  const aiConfigured = Boolean(health?.components?.ai_llm?.configured)
  const aiMode = aiConfigured ? `Groq (${health?.components?.ai_llm?.model || 'live'})` : 'Fallback Mode'
  const vectorEngine = health?.components?.vector_search?.engine || 'Unknown'
  const indexedCount = health?.components?.vector_search?.indexed_products ?? 0
  const prometheusStatus = health?.components?.monitoring?.prometheus || 'unknown'
  const langfuseStatus = health?.components?.monitoring?.langfuse || 'unknown'

  const handleNav = (id) => {
    onNavigate(id)
    setSidebarOpen(false)
  }

  return (
    <div className="min-h-screen flex bg-[#f7f6f2] text-[#1f2933]">
      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-[#1f2933]/30 backdrop-blur-xs lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-white border-r border-[#e5e3dc] flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-5 py-5 border-b border-[#eceae4]">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-teal-700 text-white flex items-center justify-center shadow-sm">
              <Scale className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-bold text-[#1f2933] leading-tight">SmartResearch AI</h1>
              <p className="text-[11px] text-[#7b8794]">Product Research Agent</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden rounded-lg p-1 text-[#52606d] hover:bg-[#f2f1ec]"
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Main navigation">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activePage === id
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleNav(id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition ${
                  active
                    ? 'bg-teal-50 text-teal-800 border border-teal-200/70'
                    : 'text-[#52606d] hover:bg-[#f7f6f2] hover:text-[#1f2933] border border-transparent'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-teal-700' : 'text-[#7b8794]'}`} />
                <span className="truncate">{label}</span>
              </button>
            )
          })}
        </nav>

        <div className="p-4 border-t border-[#eceae4] space-y-2">
          {user?.email && (
            <div className="flex items-center gap-2 rounded-xl bg-[#f7f6f2] border border-[#eceae4] px-3 py-2 text-xs text-[#323f4b]">
              <UserCircle2 className="h-4 w-4 text-teal-700 shrink-0" />
              <span className="truncate font-medium" title={user.email}>
                {user.email}
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setShowDiagnostics(true)}
            className="w-full flex items-center justify-between rounded-xl px-3 py-2 text-xs text-[#52606d] hover:bg-[#f7f6f2] hover:text-[#1f2933] transition"
            aria-label="Open system diagnostics"
          >
            <span className="flex items-center gap-2 font-medium">
              <Activity className="h-3.5 w-3.5 text-teal-700" />
              System Diagnostics
            </span>
            <span
              className={`h-2 w-2 rounded-full ${
                apiOnline && dbConnected ? 'bg-emerald-500' : apiOnline ? 'bg-amber-500' : 'bg-rose-500'
              }`}
              aria-hidden="true"
            />
          </button>
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="w-full flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[#52606d] hover:bg-rose-50 hover:text-rose-700 transition"
            >
              <LogOut className="h-3.5 w-3.5" />
              Log Out
            </button>
          )}
        </div>
      </aside>

      {/* Developer / Diagnostics Modal (honest technical status outside main dashboard) */}
      {showDiagnostics && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1f2933]/40 p-4 backdrop-blur-xs"
          onClick={() => setShowDiagnostics(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="System Diagnostics"
            className="w-full max-w-md card p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#eceae4] pb-3">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-teal-700" />
                <h3 className="text-sm font-bold text-[#1f2933]">System Diagnostics</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowDiagnostics(false)}
                className="rounded-lg p-1 text-[#7b8794] hover:bg-[#f2f1ec]"
                aria-label="Close diagnostics"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between gap-3 py-1.5 border-b border-[#eceae4]">
                <span className="text-[#7b8794]">Backend API</span>
                <span className={`font-semibold ${apiOnline ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {apiOnline ? 'Online' : 'Offline'}
                </span>
              </div>
              <div className="space-y-0.5 py-1.5 border-b border-[#eceae4]">
                <div className="flex justify-between gap-3">
                  <span className="text-[#7b8794]">Database</span>
                  <span className={`font-semibold ${dbConnected ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {dbMode}
                  </span>
                </div>
                {!dbConnected && (
                  <p className="text-[11px] text-[#7b8794] break-words">
                    Status: {dbDetail}. Check MongoDB Atlas Network Access IP allowlist if using Atlas.
                  </p>
                )}
              </div>
              <div className="flex justify-between gap-3 py-1.5 border-b border-[#eceae4]">
                <span className="text-[#7b8794]">AI Engine</span>
                <span className="font-medium text-[#1f2933] text-right">{aiMode}</span>
              </div>
              <div className="flex justify-between gap-3 py-1.5 border-b border-[#eceae4]">
                <span className="text-[#7b8794]">Vector Search</span>
                <span className="font-medium text-[#1f2933] text-right">
                  {vectorEngine} ({indexedCount} indexed)
                </span>
              </div>
              <div className="flex justify-between gap-3 py-1.5 border-b border-[#eceae4]">
                <span className="text-[#7b8794]">Prometheus Metrics</span>
                <span className="font-medium text-[#1f2933] capitalize">{prometheusStatus}</span>
              </div>
              <div className="flex justify-between gap-3 py-1.5">
                <span className="text-[#7b8794]">Langfuse Tracing</span>
                <span className="font-medium text-[#1f2933] capitalize">{langfuseStatus}</span>
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setShowDiagnostics(false)}
                className="btn-secondary py-1.5 px-3.5 text-xs"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 h-16 bg-white/95 backdrop-blur border-b border-[#e5e3dc] px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden rounded-lg p-2 text-[#52606d] hover:bg-[#f2f1ec]"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h2 className="text-base sm:text-lg font-semibold text-[#1f2933] truncate">
              {NAV_ITEMS.find((i) => i.id === activePage)?.label || 'Dashboard'}
            </h2>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => handleNav('comparison')}
              className="btn-primary py-2 px-3.5 text-xs sm:text-sm"
            >
              New Comparison
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1360px] w-full mx-auto">{children}</main>
      </div>
    </div>
  )
}
