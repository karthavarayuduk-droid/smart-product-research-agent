import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { api, setUnauthorizedHandler } from './api/client'
import Layout from './components/Layout'
import ChatWidget from './components/ChatWidget'
import Dashboard from './pages/Dashboard'
import ProductResearch from './pages/ProductResearch'
import ProductComparison from './pages/ProductComparison'
import ReviewAnalysis from './pages/ReviewAnalysis'
import AIRecommendation from './pages/AIRecommendation'
import ComparisonHistory from './pages/ComparisonHistory'
import ResearchReport from './pages/ResearchReport'
import LoginPage from './pages/LoginPage'
import SignUpPage from './pages/SignUpPage'
import { filterCatalogProducts, isComparisonVisible } from './utils/catalog'

const STORAGE_KEY = 'spra_presentation_mode'

function readInitialPresentationMode() {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    if (saved === 'false') return false
    return true
  } catch {
    return true
  }
}

function getAuthRouteFromPath() {
  const path = window.location.pathname.toLowerCase()
  if (path === '/signup') return 'signup'
  return 'login'
}

export default function App() {
  const [authLoading, setAuthLoading] = useState(true)
  const [user, setUser] = useState(null)
  const [authView, setAuthView] = useState(getAuthRouteFromPath)
  const [sessionMessage, setSessionMessage] = useState('')

  const [activePage, setActivePage] = useState('dashboard')
  const [presentationMode] = useState(readInitialPresentationMode)
  const [health, setHealth] = useState(null)
  const [dashboard, setDashboard] = useState(null)
  const [products, setProducts] = useState([])
  const [history, setHistory] = useState([])
  const [reports, setReports] = useState([])

  const [selectedIds, setSelectedIds] = useState([])
  const [comparisonResult, setComparisonResult] = useState(null)
  const [activeReport, setActiveReport] = useState(null)

  const navigateAuth = useCallback((view) => {
    setAuthView(view)
    const targetPath = view === 'signup' ? '/signup' : '/login'
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath)
    }
  }, [])

  const clearPrivateState = useCallback(() => {
    setUser(null)
    setDashboard(null)
    setProducts([])
    setHistory([])
    setReports([])
    setSelectedIds([])
    setComparisonResult(null)
    setActiveReport(null)
    setActivePage('dashboard')
  }, [])

  // Handle browser back/forward on auth routes
  useEffect(() => {
    const onPopState = () => {
      if (!user) {
        setAuthView(getAuthRouteFromPath())
      }
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [user])

  // Global 401 session expiration handler
  useEffect(() => {
    setUnauthorizedHandler((msg) => {
      clearPrivateState()
      setSessionMessage(msg || 'Your session has expired. Please log in again.')
      navigateAuth('login')
    })
    return () => setUnauthorizedHandler(null)
  }, [clearPrivateState, navigateAuth])

  // Check active session on mount
  useEffect(() => {
    let mounted = true
    const checkSession = async () => {
      try {
        const [h, me] = await Promise.allSettled([api.health(), api.me()])
        if (!mounted) return
        if (h.status === 'fulfilled') setHealth(h.value)
        if (me.status === 'fulfilled' && me.value?.id) {
          setUser(me.value)
          setSessionMessage('')
          if (window.location.pathname === '/login' || window.location.pathname === '/signup') {
            window.history.replaceState({}, '', '/')
          }
        } else {
          setUser(null)
          const route = getAuthRouteFromPath()
          setAuthView(route)
          if (window.location.pathname !== '/login' && window.location.pathname !== '/signup') {
            window.history.replaceState({}, '', '/login')
          }
        }
      } finally {
        if (mounted) setAuthLoading(false)
      }
    }
    checkSession()
    return () => {
      mounted = false
    }
  }, [])

  const refreshAll = useCallback(async () => {
    if (!user) return
    try {
      const [h, d, p, hist, reps] = await Promise.allSettled([
        api.health(),
        api.dashboard(),
        api.getProducts(),
        api.getHistory(),
        api.getReports(),
      ])
      if (h.status === 'fulfilled') setHealth(h.value)
      if (d.status === 'fulfilled') setDashboard(d.value)
      if (p.status === 'fulfilled') {
        setProducts(p.value.products || [])
      }
      if (hist.status === 'fulfilled') setHistory(hist.value.comparisons || [])
      if (reps.status === 'fulfilled') {
        const rList = reps.value.reports || []
        setReports(rList)
        setActiveReport((prev) => prev || rList[0] || null)
      }
    } catch {
      // handled gracefully by individual states
    }
  }, [user])

  useEffect(() => {
    if (user) {
      refreshAll()
    }
  }, [user, refreshAll])

  const handleLoginSuccess = (loggedInUser) => {
    setSessionMessage('')
    setUser(loggedInUser)
    setActivePage('dashboard')
    if (window.location.pathname !== '/') {
      window.history.pushState({}, '', '/')
    }
  }

  const handleLogout = async () => {
    try {
      await api.logout()
    } catch {
      // clear local state regardless
    }
    clearPrivateState()
    setSessionMessage('')
    navigateAuth('login')
  }

  const visibleProducts = useMemo(
    () => filterCatalogProducts(products, presentationMode),
    [products, presentationMode]
  )

  const visibleIdsSet = useMemo(
    () => new Set(visibleProducts.map((p) => p.id)),
    [visibleProducts]
  )

  useEffect(() => {
    setSelectedIds((prev) => prev.filter((id) => visibleIdsSet.has(id)))
  }, [visibleIdsSet])

  const visibleHistory = useMemo(
    () => history.filter((cmp) => isComparisonVisible(cmp, visibleIdsSet, presentationMode)),
    [history, visibleIdsSet, presentationMode]
  )

  const visibleDashboard = useMemo(() => {
    if (!dashboard) return null
    if (!presentationMode) return dashboard
    return {
      ...dashboard,
      total_products: visibleProducts.length,
      total_comparisons: visibleHistory.length,
      recent_products: visibleProducts.slice(0, 4),
      recent_comparisons: visibleHistory.slice(0, 5),
    }
  }, [dashboard, presentationMode, visibleProducts, visibleHistory])

  const handleSelectForCompare = (productId) => {
    setSelectedIds((prev) => (prev.includes(productId) ? prev : [...prev, productId]))
    setActivePage('comparison')
  }

  const handleOpenComparison = (cmp) => {
    setComparisonResult(cmp)
    if (cmp.product_ids?.length) {
      setSelectedIds(cmp.product_ids)
    }
    setActivePage('comparison')
  }

  const handleDeleteComparison = async (id) => {
    try {
      await api.deleteHistoryItem(id)
      setHistory((prev) => prev.filter((c) => c.id !== id))
      refreshAll()
    } catch {
      // silent refresh
    }
  }

  const handleGenerateReport = async (comparisonId) => {
    try {
      const rep = await api.generateReport({ comparison_id: comparisonId })
      setActiveReport(rep)
      setReports((prev) => [rep, ...prev.filter((r) => r.id !== rep.id)])
      setActivePage('report')
      refreshAll()
    } catch {
      setActivePage('report')
    }
  }

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#f7f6f2] flex items-center justify-center">
        <p className="text-sm font-medium text-[#52606d]">Loading SmartResearch AI…</p>
      </div>
    )
  }

  if (!user) {
    if (authView === 'signup') {
      return <SignUpPage onGoToLogin={() => navigateAuth('login')} />
    }
    return (
      <LoginPage
        onLoginSuccess={handleLoginSuccess}
        onGoToSignUp={() => navigateAuth('signup')}
        sessionMessage={sessionMessage}
      />
    )
  }

  return (
    <Layout activePage={activePage} onNavigate={setActivePage} health={health} user={user} onLogout={handleLogout}>
      {activePage === 'dashboard' && (
        <Dashboard
          dashboard={visibleDashboard}
          health={health}
          onNavigate={setActivePage}
          onOpenComparison={handleOpenComparison}
        />
      )}

      {activePage === 'research' && (
        <ProductResearch
          products={products}
          presentationMode={presentationMode}
          onRefresh={refreshAll}
          onSelectForCompare={handleSelectForCompare}
        />
      )}

      {activePage === 'comparison' && (
        <ProductComparison
          products={products}
          presentationMode={presentationMode}
          selectedIds={selectedIds}
          onSelectedIdsChange={setSelectedIds}
          comparisonResult={comparisonResult}
          onComparisonComplete={(res) => {
            setComparisonResult(res)
            refreshAll()
          }}
          onGenerateReport={handleGenerateReport}
        />
      )}

      {activePage === 'reviews' && (
        <ReviewAnalysis products={products} presentationMode={presentationMode} />
      )}

      {activePage === 'recommendation' && (
        <AIRecommendation products={products} presentationMode={presentationMode} />
      )}

      {activePage === 'history' && (
        <ComparisonHistory
          history={visibleHistory}
          onOpenComparison={handleOpenComparison}
          onDeleteComparison={handleDeleteComparison}
          onGenerateReport={handleGenerateReport}
          onNavigate={setActivePage}
        />
      )}

      {activePage === 'report' && (
        <ResearchReport
          products={visibleProducts}
          reports={reports}
          activeReport={activeReport}
          onSelectReport={setActiveReport}
          onReportGenerated={(rep) => {
            setActiveReport(rep)
            setReports((prev) => [rep, ...prev.filter((r) => r.id !== rep.id)])
            refreshAll()
          }}
        />
      )}

      <ChatWidget selectedProductIds={selectedIds} />
    </Layout>
  )
}
