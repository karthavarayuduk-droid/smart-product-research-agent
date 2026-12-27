import React, { useState } from 'react'
import { Bot, MessageSquare, Send, X } from 'lucide-react'
import { api } from '../api/client'

export default function ChatWidget({ selectedProductIds = [] }) {
  const [open, setOpen] = useState(false)
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: 'Ask about specifications, budgets, or trade-offs for your products. Responses are grounded strictly in stored product records.',
      provider: 'ready',
    },
  ])

  const sendMessage = async (e) => {
    e.preventDefault()
    const q = input.trim()
    if (!q || loading) return
    setInput('')
    setMessages((prev) => [...prev, { role: 'user', text: q }])
    setLoading(true)
    try {
      const res = await api.chat({
        message: q,
        product_ids: selectedProductIds.length ? selectedProductIds : undefined,
      })
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: res.answer,
          provider: res.provider,
          sources: res.retrieved_sources || [],
        },
      ])
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: `Error: ${err.message}`, error: true },
      ])
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="no-print fixed bottom-5 right-5 z-40">
      {open ? (
        <div className="w-[340px] sm:w-[400px] h-[480px] card flex flex-col overflow-hidden shadow-xl border-[#d9d6cd]">
          <div className="flex items-center justify-between bg-[#1f2933] px-4 py-3 text-white">
            <div className="flex items-center gap-2">
              <div className="h-7 w-7 rounded-lg bg-teal-600 flex items-center justify-center">
                <Bot className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-semibold leading-tight">AI Research Assistant</p>
                <p className="text-[11px] text-teal-200">Grounded in stored catalog</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg p-1 hover:bg-white/10 transition"
              aria-label="Close AI chat"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-[#f7f6f2]">
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'bg-teal-700 text-white rounded-br-sm'
                      : m.error
                      ? 'bg-rose-50 text-rose-800 border border-rose-200 rounded-bl-sm'
                      : 'bg-white text-[#323f4b] border border-[#e5e3dc] rounded-bl-sm shadow-sm'
                  }`}
                >
                  {m.text}
                  {m.sources && m.sources.length > 0 && (
                    <div className="mt-2 pt-2 border-t border-[#eceae4] text-[10px] text-[#7b8794]">
                      Sources: {m.sources.map((s) => s.name).join(', ')}
                    </div>
                  )}
                  {m.provider && m.provider !== 'ready' && (
                    <p className="mt-1 text-[10px] text-[#9aa5b1]">via {m.provider}</p>
                  )}
                </div>
              </div>
            ))}
            {loading && (
              <div className="flex justify-start">
                <div className="rounded-2xl bg-white border border-[#e5e3dc] px-3.5 py-2 text-xs text-[#7b8794]">
                  Analyzing relevant products…
                </div>
              </div>
            )}
          </div>

          <form onSubmit={sendMessage} className="p-3 bg-white border-t border-[#e5e3dc] flex gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about specs, budget, or trade-offs…"
              className="input-field py-2 text-xs"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="btn-primary px-3 py-2"
              aria-label="Send message"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-2 rounded-full bg-teal-700 px-5 py-3 text-sm font-medium text-white shadow-soft hover:bg-teal-800 transition"
        >
          <MessageSquare className="h-4 w-4" />
          <span>Ask AI Agent</span>
        </button>
      )}
    </div>
  )
}
