import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { api } from '../api/client'
import Dashboard from '../pages/Dashboard'
import ProductResearch from '../pages/ProductResearch'
import ProductComparison from '../pages/ProductComparison'
import ReviewAnalysis from '../pages/ReviewAnalysis'
import AIRecommendation from '../pages/AIRecommendation'
import Layout from '../components/Layout'
import LoginPage from '../pages/LoginPage'
import SignUpPage from '../pages/SignUpPage'
import App from '../App'

const importedProducts = [
  {
    id: 'u1',
    name: 'ThinkBook 14 Gen 7',
    brand: 'Lenovo',
    category: 'Laptop',
    price: 1149,
    currency: 'USD',
    source: 'Uploaded File (laptops.csv)',
    is_sample: false,
    missing_fields: [],
    description: 'Compact business laptop for daily coding.',
    specifications: { RAM: '16 GB', Storage: '512 GB NVMe SSD' },
    features: ['Fast Charging', 'Backlit Keyboard'],
    advantages: ['Lightweight aluminum build'],
    disadvantages: ['Integrated GPU'],
    reviews: ['Battery lasts all day during classes.'],
  },
  {
    id: 'u2',
    name: 'ROG Zephyrus G14',
    brand: 'ASUS',
    category: 'Laptop',
    price: 1599,
    currency: 'USD',
    source: 'Public URL Metadata (example.com)',
    url: 'https://example.com/rog-g14',
    is_sample: false,
    missing_fields: ['battery_life'],
    description: 'Portable gaming laptop with OLED display.',
    specifications: { RAM: '32 GB', GPU: 'RTX 4060' },
    features: ['OLED Display', 'Dedicated GPU'],
    advantages: ['Strong gaming speed'],
    disadvantages: ['Fans loud under load'],
    reviews: ['Super fast for rendering and gaming!'],
  },
]

const sampleDemoProduct = {
  id: 'sample-1',
  name: 'AeroBook Pro 14',
  brand: 'AeroTech',
  category: 'Laptop',
  price: 1299,
  currency: 'USD',
  source: 'Sample Dataset (Demo)',
  is_sample: true,
  missing_fields: [],
  description: 'Demo sample record.',
  specifications: { RAM: '16 GB' },
  features: ['OLED Display'],
  advantages: ['Lightweight'],
  disadvantages: ['Soldered RAM'],
  reviews: ['Demo review excerpt.'],
}

describe('Smart Product Research and Comparison Agent UI', () => {
  it('renders Dashboard stats and welcome banner', () => {
    const onNavigate = vi.fn()
    render(
      <Dashboard
        dashboard={{
          total_products: 2,
          total_comparisons: 1,
          total_reports: 1,
          recent_comparisons: [],
          recent_research: [],
          recent_products: importedProducts,
        }}
        health={{ status: 'ok', components: { ai_llm: { configured: true }, database: { connected: true } } }}
        onNavigate={onNavigate}
        onOpenComparison={vi.fn()}
        presentationMode={true}
        hiddenSampleCount={6}
      />
    )
    expect(screen.getByText(/Welcome to Smart Product Research/i)).toBeInTheDocument()
    expect(screen.getByText('Products Researched')).toBeInTheDocument()
    expect(screen.getByText('Comparisons Completed')).toBeInTheDocument()
    // Presentation Mode banner and yellow Service Notice are removed from the audience dashboard
    expect(screen.queryByText(/built-in sample record\(s\) are hidden/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Service Notice/i)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Research Products/i }))
    expect(onNavigate).toHaveBeenCalledWith('research')
  })

  it('keeps ProductResearch catalog separated into its own tab and supports search/expandable details', () => {
    render(
      <ProductResearch
        products={[...importedProducts, sampleDemoProduct]}
        presentationMode={true}
        onRefresh={vi.fn()}
        onSelectForCompare={vi.fn()}
      />
    )
    // Research tab active by default; catalog products are NOT dumped automatically
    expect(screen.getByLabelText(/Product Name/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Product URL/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Natural-Language Requirements/i)).toBeInTheDocument()
    expect(screen.queryByText('ThinkBook 14 Gen 7')).not.toBeInTheDocument()

    // Switch to separate Product Catalog tab
    fireEvent.click(screen.getByRole('button', { name: /Product Catalog \(2\)/i }))
    expect(screen.getByText('ThinkBook 14 Gen 7')).toBeInTheDocument()
    expect(screen.getByText('ROG Zephyrus G14')).toBeInTheDocument()
    // Seeded demo product is hidden in Presentation Mode
    expect(screen.queryByText('AeroBook Pro 14')).not.toBeInTheDocument()
    expect(screen.queryByText('Sample Dataset (Demo)')).not.toBeInTheDocument()
    // No "Imported Dataset" badges beside product names
    expect(screen.queryByText('Imported Dataset')).not.toBeInTheDocument()

    // Search filters catalog cleanly
    fireEvent.change(screen.getByLabelText(/Search catalog/i), { target: { value: 'Zephyrus' } })
    expect(screen.queryByText('ThinkBook 14 Gen 7')).not.toBeInTheDocument()
    expect(screen.getByText('ROG Zephyrus G14')).toBeInTheDocument()
  })

  it('renders concise formatted Markdown AI assessment and expandable compact cards without raw tags', async () => {
    const spy = vi.spyOn(api, 'research').mockResolvedValueOnce({
      query: 'coding laptop',
      ai_mode: 'live',
      ai_provider: 'groq (openai/gpt-oss-120b)',
      url_status: null,
      summary:
        '### Verdict\n**ThinkBook 14 Gen 7** is a **strong choice** for students.<br><b>No raw HTML!</b>\n\n- Solid value under budget',
      products: [...importedProducts, sampleDemoProduct],
    })

    render(
      <ProductResearch
        products={[...importedProducts, sampleDemoProduct]}
        presentationMode={true}
        onRefresh={vi.fn()}
        onSelectForCompare={vi.fn()}
      />
    )

    fireEvent.change(screen.getByLabelText(/Natural-Language Requirements/i), {
      target: { value: 'coding laptop' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Start Research/i }))

    await waitFor(() => {
      expect(screen.getByText('AI Assessment')).toBeInTheDocument()
    })

    // Markdown rendered properly, zero raw tags
    expect(screen.getByText('Verdict')).toBeInTheDocument()
    expect(screen.getByText('strong choice').tagName).toBe('STRONG')
    expect(screen.queryByText(/\*\*/)).not.toBeInTheDocument()
    expect(screen.queryByText(/###/)).not.toBeInTheDocument()
    expect(screen.queryByText(/<b>/i)).not.toBeInTheDocument()

    // Demo sample record hidden in Presentation Mode
    expect(screen.queryByText('AeroBook Pro 14')).not.toBeInTheDocument()
    expect(screen.getAllByText('ThinkBook 14 Gen 7').length).toBeGreaterThanOrEqual(2)

    // Detailed specs are collapsed by default, then shown on expand
    expect(screen.queryByText('512 GB NVMe SSD')).not.toBeInTheDocument()
    const expandButtons = screen.getAllByRole('button', { name: /View details/i })
    fireEvent.click(expandButtons[0])
    expect(screen.getByText('512 GB NVMe SSD')).toBeInTheDocument()

    spy.mockRestore()
  })

  it('shows clean empty state in Presentation Mode when only sample records exist', () => {
    render(
      <ProductResearch
        products={[sampleDemoProduct]}
        presentationMode={true}
        onRefresh={vi.fn()}
        onSelectForCompare={vi.fn()}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: /Product Catalog \(0\)/i }))
    expect(screen.getByText(/No user-imported or researched products yet/i)).toBeInTheDocument()
  })

  it('uses searchable selector and selected tray in ProductComparison', () => {
    const onSelectedIdsChange = vi.fn()
    const comparisonResult = {
      id: 'cmp-1',
      column_differences: { price: true, brand: true },
      spec_matrix: [
        { attribute: 'RAM', differs: true, values: { u1: '16 GB', u2: '32 GB' } },
      ],
      conflicts: [],
      recommendation: {
        recommended_product_id: 'u1',
        recommended_product_name: 'ThinkBook 14 Gen 7',
        score: 8.5,
        summary: 'Best overall value for students.',
      },
      rankings: [
        {
          product: importedProducts[0],
          weighted_score: 8.5,
          within_budget: true,
          review_summary: { overall_sentiment: 'Positive', total_reviews: 1, positive_count: 1, neutral_count: 0, negative_count: 0 },
        },
        {
          product: importedProducts[1],
          weighted_score: 8.0,
          within_budget: false,
          review_summary: { overall_sentiment: 'Positive', total_reviews: 1, positive_count: 1, neutral_count: 0, negative_count: 0 },
        },
      ],
    }

    render(
      <ProductComparison
        products={[...importedProducts, sampleDemoProduct]}
        presentationMode={true}
        selectedIds={['u1', 'u2']}
        onSelectedIdsChange={onSelectedIdsChange}
        comparisonResult={comparisonResult}
        onComparisonComplete={vi.fn()}
        onGenerateReport={vi.fn()}
      />
    )

    expect(screen.getByPlaceholderText(/Search by product name/i)).toBeInTheDocument()
    expect(screen.getByText('Side-by-Side Comparison Table')).toBeInTheDocument()
    expect(screen.getByText('Best overall value for students.')).toBeInTheDocument()
    expect(screen.getByText('16 GB')).toBeInTheDocument()
    expect(screen.getByText('32 GB')).toBeInTheDocument()
    expect(screen.queryByText('AeroBook Pro 14')).not.toBeInTheDocument()
    expect(screen.queryByText('Imported Dataset')).not.toBeInTheDocument()

    // Remove one selected product works
    fireEvent.click(screen.getByRole('button', { name: /Remove ThinkBook 14 Gen 7/i }))
    expect(onSelectedIdsChange).toHaveBeenCalledWith(['u2'])
  })

  it('hides Presentation Mode toggle from top header in Layout', () => {
    render(
      <Layout activePage="dashboard" onNavigate={vi.fn()} health={{ status: 'ok' }}>
        <div>Content</div>
      </Layout>
    )
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
    expect(screen.queryByText('Presentation Mode')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /New Comparison/i })).toBeInTheDocument()
  })

  it('shows empty state in ReviewAnalysis until a single product is selected and distinguishes illustrative reviews', async () => {
    const spy = vi.spyOn(api, 'analyzeReviews').mockResolvedValueOnce({
      analyses: [
        {
          product_id: 'u1',
          product_name: 'ThinkBook 14 Gen 7',
          total_reviews: 3,
          positive_count: 1,
          neutral_count: 1,
          negative_count: 1,
          positive: ['Great battery life and smooth multitasking for daily classes.'],
          neutral: ['Build and keyboard meet standard business expectations.'],
          negative: ['Integrated graphics limit heavy 3D gaming.'],
          frequent_advantages: ['Great', 'Smooth'],
          frequent_limitations: ['Limit'],
          sentiment_score: 50,
          overall_sentiment: 'Mixed / Neutral',
          review_source_type: 'illustrative_demo',
          review_sources: [],
        },
      ],
    })

    render(<ReviewAnalysis products={[...importedProducts, sampleDemoProduct]} presentationMode={true} />)
    expect(screen.getByText('Select a product to analyze reviews')).toBeInTheDocument()
    expect(spy).not.toHaveBeenCalled()
    expect(screen.queryByText('AeroBook Pro 14')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /ThinkBook 14 Gen 7/i }))
    await waitFor(() => {
      expect(screen.getByText('50%')).toBeInTheDocument()
    })
    expect(spy).toHaveBeenCalledWith({ product_ids: ['u1'] })
    expect(screen.getByText('Illustrative Demo Reviews')).toBeInTheDocument()
    expect(screen.getByText(/Not Genuine Customer Reviews/i)).toBeInTheDocument()
    expect(screen.getByText(/Great battery life and smooth multitasking/i)).toBeInTheDocument()
    spy.mockRestore()
  })

  it('renders AIRecommendation use-case selector and budget field', () => {
    render(<AIRecommendation products={importedProducts} presentationMode={true} />)
    expect(screen.getByText('Get Personalized AI Recommendation')).toBeInTheDocument()
    expect(screen.getByText('Student')).toBeInTheDocument()
    expect(screen.getByText('Professional')).toBeInTheDocument()
    expect(screen.getByText('Gamer')).toBeInTheDocument()
    expect(screen.getByLabelText(/Maximum Budget/i)).toBeInTheDocument()
  })

  it('validates SignUpPage form, toggles password visibility, and calls signup API', async () => {
    const onGoToLogin = vi.fn()
    const spy = vi.spyOn(api, 'signup').mockResolvedValueOnce({
      user: { id: 'u-new', email: 'alice@example.com' },
      message: 'Account created successfully. Please log in.',
    })
    render(<SignUpPage onGoToLogin={onGoToLogin} />)

    fireEvent.change(screen.getByLabelText(/Email Address/i), { target: { value: 'alice@example.com' } })
    fireEvent.change(screen.getByLabelText(/^Password$/i), { target: { value: 'StrongPass1!' } })
    fireEvent.change(screen.getByLabelText(/^Confirm Password$/i), { target: { value: 'Different1!' } })
    fireEvent.click(screen.getByRole('button', { name: /Create Account/i }))
    expect(screen.getByText(/Passwords do not match/i)).toBeInTheDocument()

    // Toggle show password
    const pwInput = screen.getByLabelText(/^Password$/i)
    expect(pwInput).toHaveAttribute('type', 'password')
    fireEvent.click(screen.getByRole('button', { name: /^Show password$/i }))
    expect(pwInput).toHaveAttribute('type', 'text')

    fireEvent.change(screen.getByLabelText(/^Confirm Password$/i), { target: { value: 'StrongPass1!' } })
    fireEvent.click(screen.getByRole('button', { name: /Create Account/i }))
    await waitFor(() => {
      expect(screen.getByText(/^Account Created$/i)).toBeInTheDocument()
    })
    expect(spy).toHaveBeenCalledWith({
      email: 'alice@example.com',
      password: 'StrongPass1!',
      confirm_password: 'StrongPass1!',
    })
    spy.mockRestore()
  })

  it('shows invalid credentials error and handles successful login on LoginPage', async () => {
    const onLoginSuccess = vi.fn()
    const spy = vi
      .spyOn(api, 'login')
      .mockRejectedValueOnce(new Error('Invalid email or password.'))
      .mockResolvedValueOnce({ user: { id: 'u1', email: 'alice@example.com' }, message: 'ok' })

    render(<LoginPage onLoginSuccess={onLoginSuccess} onGoToSignUp={vi.fn()} />)

    fireEvent.change(screen.getByLabelText(/Email Address/i), { target: { value: 'alice@example.com' } })
    fireEvent.change(screen.getByLabelText(/^Password$/i), { target: { value: 'WrongPass!' } })
    fireEvent.click(screen.getByRole('button', { name: /Log In/i }))
    await waitFor(() => {
      expect(screen.getByText('Invalid email or password.')).toBeInTheDocument()
    })

    fireEvent.change(screen.getByLabelText(/^Password$/i), { target: { value: 'StrongPass1!' } })
    fireEvent.click(screen.getByRole('button', { name: /Log In/i }))
    await waitFor(() => {
      expect(onLoginSuccess).toHaveBeenCalledWith({ id: 'u1', email: 'alice@example.com' })
    })
    spy.mockRestore()
  })

  it('redirects unauthenticated visitors in App to LoginPage and shows email + logout when authenticated', async () => {
    const hSpy = vi.spyOn(api, 'health').mockResolvedValue({ status: 'ok', components: {} })
    const meSpy = vi.spyOn(api, 'me').mockRejectedValueOnce(new Error('Authentication required.'))

    render(<App />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Log In/i })).toBeInTheDocument()
    })
    expect(window.location.pathname).toBe('/login')

    // Verify Layout displays user email & logout button
    const onLogout = vi.fn()
    render(
      <Layout
        activePage="dashboard"
        onNavigate={vi.fn()}
        health={{ status: 'ok' }}
        user={{ id: 'u1', email: 'alice@example.com' }}
        onLogout={onLogout}
      >
        <div>Protected content</div>
      </Layout>
    )
    expect(screen.getByText('alice@example.com')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Log Out/i }))
    expect(onLogout).toHaveBeenCalled()

    hSpy.mockRestore()
    meSpy.mockRestore()
  })
})
