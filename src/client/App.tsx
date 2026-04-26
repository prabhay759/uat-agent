import { useState, useEffect, useRef, useCallback } from 'react'
import type { Scenario, ScenarioResult, StepResult, WsMessage, SessionStatus } from '../shared/types'

// ─── Types ────────────────────────────────────────────────────────────────────

interface LiveResult {
  scenarioId: string
  scenarioName: string
  status: 'running' | 'passed' | 'failed' | 'pending'
  steps: StepResult[]
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const API = '/api'
const WS_URL = `ws://${window.location.hostname}:3001/ws`

function statusColor(status: string) {
  if (status === 'passed') return '#22c55e'
  if (status === 'failed') return '#ef4444'
  if (status === 'running') return '#3b82f6'
  return '#9ca3af'
}

function statusIcon(status: string) {
  if (status === 'passed') return '✅'
  if (status === 'failed') return '❌'
  if (status === 'running') return '⏳'
  if (status === 'skipped') return '⏭️'
  return '⬜'
}

// ─── Main App ─────────────────────────────────────────────────────────────────

export default function App() {
  const [scenarios, setScenarios] = useState<Scenario[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [sessionStatus, setSessionStatus] = useState<SessionStatus>('idle')
  const [liveResults, setLiveResults] = useState<Map<string, LiveResult>>(new Map())
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [loginWaiting, setLoginWaiting] = useState(false)
  const [completionStats, setCompletionStats] = useState<{ passed: number; failed: number; total: number; reportPath?: string } | null>(null)
  const [newScenario, setNewScenario] = useState({ name: '', description: '', plainEnglish: '' })
  const [addingScenario, setAddingScenario] = useState(false)
  const [showAddForm, setShowAddForm] = useState(false)
  const [activeTab, setActiveTab] = useState<'scenarios' | 'results'>('scenarios')
  const wsRef = useRef<WebSocket | null>(null)
  const resultsEndRef = useRef<HTMLDivElement>(null)

  // ─── Load scenarios ─────────────────────────────────────────────────────────
  const loadScenarios = useCallback(async () => {
    const res = await fetch(`${API}/scenarios`)
    const data: Scenario[] = await res.json()
    setScenarios(data)
  }, [])

  useEffect(() => { loadScenarios() }, [loadScenarios])

  // ─── WebSocket ──────────────────────────────────────────────────────────────
  useEffect(() => {
    const ws = new WebSocket(WS_URL)
    wsRef.current = ws

    ws.onmessage = (event) => {
      const msg: WsMessage = JSON.parse(event.data)
      handleWsMessage(msg)
    }

    return () => ws.close()
  }, [])

  const handleWsMessage = (msg: WsMessage) => {
    switch (msg.type) {
      case 'login_ready':
        setLoginWaiting(true)
        setActiveTab('results')
        break

      case 'session_status':
        setSessionStatus((msg.payload as { status: SessionStatus }).status)
        setLoginWaiting(false)
        break

      case 'scenario_start': {
        const { scenarioId, scenarioName } = msg.payload as { scenarioId: string; scenarioName: string }
        setLiveResults(prev => new Map(prev).set(scenarioId, {
          scenarioId, scenarioName, status: 'running', steps: []
        }))
        setActiveTab('results')
        break
      }

      case 'step_complete': {
        const { scenarioId, ...step } = msg.payload as { scenarioId: string } & StepResult
        setLiveResults(prev => {
          const next = new Map(prev)
          const result = next.get(scenarioId)
          if (result) {
            next.set(scenarioId, { ...result, steps: [...result.steps, step as StepResult] })
          }
          return next
        })
        setTimeout(() => resultsEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 100)
        break
      }

      case 'scenario_complete': {
        const { scenarioId, status } = msg.payload as { scenarioId: string; status: 'passed' | 'failed' }
        setLiveResults(prev => {
          const next = new Map(prev)
          const result = next.get(scenarioId)
          if (result) next.set(scenarioId, { ...result, status })
          return next
        })
        break
      }

      case 'session_complete': {
        const payload = msg.payload as { passed: number; failed: number; total: number; reportPath: string }
        setSessionStatus('completed')
        setCompletionStats(payload)
        break
      }

      case 'error':
        setSessionStatus('error')
        break
    }
  }

  // ─── Actions ────────────────────────────────────────────────────────────────

  const toggleSelect = (id: string) => {
    setSelected(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  const selectAll = () => setSelected(new Set(scenarios.map(s => s.id)))
  const clearAll = () => setSelected(new Set())

  const startSession = async () => {
    setLiveResults(new Map())
    setCompletionStats(null)
    setSessionStatus('idle')

    const res = await fetch(`${API}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scenarioIds: Array.from(selected) })
    })
    const { sessionId: id } = await res.json()
    setSessionId(id)
    setSessionStatus('login_wait')
  }

  const addScenario = async () => {
    if (!newScenario.name || !newScenario.plainEnglish) return
    setAddingScenario(true)
    try {
      const res = await fetch(`${API}/scenarios`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newScenario)
      })
      await res.json()
      await loadScenarios()
      setNewScenario({ name: '', description: '', plainEnglish: '' })
      setShowAddForm(false)
    } finally {
      setAddingScenario(false)
    }
  }

  const isRunning = sessionStatus === 'running' || sessionStatus === 'login_wait'

  // ─── Render ──────────────────────────────────────────────────────────────────
  return (
    <div style={{ minHeight: '100vh', background: '#f0f2f5' }}>
      {/* Header */}
      <div style={{ background: '#1a1a2e', color: 'white', padding: '16px 28px', display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ fontSize: 24 }}>🧪</span>
        <div>
          <div style={{ fontWeight: 700, fontSize: 17 }}>UAT Testing Agent</div>
          <div style={{ fontSize: 12, opacity: .6 }}>Powered by Claude + Playwright</div>
        </div>
        {sessionStatus !== 'idle' && (
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{
              width: 8, height: 8, borderRadius: '50%',
              background: statusColor(sessionStatus),
              animation: isRunning ? 'pulse 1.2s ease-in-out infinite' : 'none'
            }} />
            <span style={{ fontSize: 13, opacity: .85, textTransform: 'capitalize' }}>
              {sessionStatus.replace('_', ' ')}
            </span>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div style={{ background: 'white', borderBottom: '1px solid #e5e7eb', padding: '0 28px', display: 'flex', gap: 0 }}>
        {(['scenarios', 'results'] as const).map(tab => (
          <button key={tab} onClick={() => setActiveTab(tab)} style={{
            padding: '12px 18px', border: 'none', background: 'none', cursor: 'pointer',
            fontWeight: activeTab === tab ? 600 : 400,
            color: activeTab === tab ? '#4361ee' : '#6b7280',
            borderBottom: activeTab === tab ? '2px solid #4361ee' : '2px solid transparent',
            textTransform: 'capitalize', fontSize: 14
          }}>
            {tab === 'results' && liveResults.size > 0 && (
              <span style={{ background: '#4361ee', color: 'white', borderRadius: 99, padding: '1px 7px', fontSize: 11, marginRight: 6 }}>
                {liveResults.size}
              </span>
            )}
            {tab}
          </button>
        ))}
      </div>

      <div style={{ padding: '24px 28px', maxWidth: 900, margin: '0 auto' }}>

        {/* ── Scenarios Tab ── */}
        {activeTab === 'scenarios' && (
          <div>
            {/* Toolbar */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
              <span style={{ fontWeight: 600, fontSize: 15, flex: 1 }}>
                Test Scenarios
                <span style={{ fontWeight: 400, color: '#9ca3af', fontSize: 13, marginLeft: 8 }}>
                  ({scenarios.length} total, {selected.size} selected)
                </span>
              </span>
              <button onClick={selectAll} style={btnStyle('ghost')}>Select All</button>
              <button onClick={clearAll} style={btnStyle('ghost')}>Clear</button>
              <button onClick={() => setShowAddForm(f => !f)} style={btnStyle('secondary')}>
                + Add Scenario
              </button>
              <button
                onClick={startSession}
                disabled={selected.size === 0 || isRunning}
                style={btnStyle('primary', selected.size === 0 || isRunning)}
              >
                {isRunning ? '⏳ Running…' : `▶ Run (${selected.size})`}
              </button>
            </div>

            {/* Login waiting banner */}
            {loginWaiting && (
              <div style={{ background: '#fffbeb', border: '1px solid #fbbf24', borderRadius: 10, padding: '14px 18px', marginBottom: 16, display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                <span style={{ fontSize: 22 }}>🔐</span>
                <div>
                  <div style={{ fontWeight: 600, marginBottom: 3 }}>Browser is open — please log in via SSO</div>
                  <div style={{ fontSize: 13, color: '#78716c' }}>Complete your login in the browser window that just opened. Testing will begin automatically once you're logged in.</div>
                </div>
              </div>
            )}

            {/* Add Scenario Form */}
            {showAddForm && (
              <div style={{ background: 'white', borderRadius: 12, border: '1px solid #e5e7eb', padding: 20, marginBottom: 16 }}>
                <div style={{ fontWeight: 600, marginBottom: 14 }}>Add New Test Scenario</div>
                <input
                  placeholder="Scenario name (e.g. Approve Purchase Order)"
                  value={newScenario.name}
                  onChange={e => setNewScenario(p => ({ ...p, name: e.target.value }))}
                  style={inputStyle}
                />
                <input
                  placeholder="Short description (optional)"
                  value={newScenario.description}
                  onChange={e => setNewScenario(p => ({ ...p, description: e.target.value }))}
                  style={{ ...inputStyle, marginTop: 8 }}
                />
                <textarea
                  placeholder={"Describe what to test in plain English, e.g.:\n1. Go to Purchase Orders\n2. Click on the first pending order\n3. Click Approve\n4. Verify status changes to Approved"}
                  value={newScenario.plainEnglish}
                  onChange={e => setNewScenario(p => ({ ...p, plainEnglish: e.target.value }))}
                  rows={5}
                  style={{ ...inputStyle, marginTop: 8, resize: 'vertical' }}
                />
                <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                  <button onClick={addScenario} disabled={addingScenario || !newScenario.name || !newScenario.plainEnglish} style={btnStyle('primary', addingScenario)}>
                    {addingScenario ? 'Saving…' : 'Save to Repo'}
                  </button>
                  <button onClick={() => setShowAddForm(false)} style={btnStyle('ghost')}>Cancel</button>
                </div>
              </div>
            )}

            {/* Scenario List */}
            {scenarios.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '48px 0', color: '#9ca3af' }}>
                <div style={{ fontSize: 36, marginBottom: 8 }}>📂</div>
                <div>No scenarios found. Add one above or check your SCENARIOS_REPO_PATH in .env</div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {scenarios.map(scenario => (
                  <div key={scenario.id} onClick={() => toggleSelect(scenario.id)}
                    style={{
                      background: 'white', borderRadius: 10, border: `2px solid ${selected.has(scenario.id) ? '#4361ee' : '#e5e7eb'}`,
                      padding: '14px 18px', cursor: 'pointer', display: 'flex', alignItems: 'flex-start', gap: 12,
                      transition: 'border-color .15s'
                    }}>
                    <input type="checkbox" checked={selected.has(scenario.id)} onChange={() => toggleSelect(scenario.id)}
                      style={{ marginTop: 3, accentColor: '#4361ee', width: 16, height: 16 }} />
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600, marginBottom: 3 }}>{scenario.name}</div>
                      {scenario.description && <div style={{ fontSize: 13, color: '#6b7280', marginBottom: 5 }}>{scenario.description}</div>}
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <span style={tagStyle('#e0e7ff', '#4361ee')}>{scenario.steps.length} steps</span>
                        {scenario.tags?.map(tag => <span key={tag} style={tagStyle('#f0fdf4', '#16a34a')}>{tag}</span>)}
                        {scenario.dependsOn && <span style={tagStyle('#fef3c7', '#d97706')}>depends on another scenario</span>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── Results Tab ── */}
        {activeTab === 'results' && (
          <div>
            {liveResults.size === 0 ? (
              <div style={{ textAlign: 'center', padding: '48px 0', color: '#9ca3af' }}>
                <div style={{ fontSize: 36, marginBottom: 8 }}>⏱️</div>
                <div>No results yet. Select scenarios and click Run.</div>
              </div>
            ) : (
              <>
                {completionStats && (
                  <div style={{ background: completionStats.failed === 0 ? '#f0fdf4' : '#fff5f5', border: `1px solid ${completionStats.failed === 0 ? '#86efac' : '#fca5a5'}`, borderRadius: 12, padding: '16px 20px', marginBottom: 20, display: 'flex', alignItems: 'center', gap: 16 }}>
                    <span style={{ fontSize: 28 }}>{completionStats.failed === 0 ? '🎉' : '⚠️'}</span>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 700, fontSize: 16 }}>
                        {completionStats.failed === 0 ? 'All tests passed!' : `${completionStats.failed} test${completionStats.failed > 1 ? 's' : ''} failed`}
                      </div>
                      <div style={{ fontSize: 13, color: '#6b7280', marginTop: 2 }}>
                        {completionStats.passed}/{completionStats.total} passed · Report saved to results/ in your repo
                      </div>
                    </div>
                  </div>
                )}

                {loginWaiting && (
                  <div style={{ background: '#fffbeb', border: '1px solid #fbbf24', borderRadius: 10, padding: '14px 18px', marginBottom: 16, display: 'flex', gap: 12 }}>
                    <span style={{ fontSize: 22 }}>🔐</span>
                    <div>
                      <div style={{ fontWeight: 600 }}>Waiting for SSO login…</div>
                      <div style={{ fontSize: 13, color: '#78716c', marginTop: 2 }}>Complete your login in the browser window. Testing starts automatically.</div>
                    </div>
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  {Array.from(liveResults.values()).map(result => (
                    <ScenarioResultCard key={result.scenarioId} result={result} />
                  ))}
                </div>
                <div ref={resultsEndRef} />
              </>
            )}
          </div>
        )}
      </div>

      <style>{`
        @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: .4; } }
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>
    </div>
  )
}

// ─── Scenario Result Card ────────────────────────────────────────────────────

function ScenarioResultCard({ result }: { result: LiveResult }) {
  const [expanded, setExpanded] = useState(true)
  const [expandedScreenshot, setExpandedScreenshot] = useState<string | null>(null)

  const borderColor = result.status === 'passed' ? '#22c55e' : result.status === 'failed' ? '#ef4444' : result.status === 'running' ? '#3b82f6' : '#e5e7eb'

  return (
    <div style={{ background: 'white', borderRadius: 12, borderLeft: `4px solid ${borderColor}`, boxShadow: '0 1px 4px rgba(0,0,0,.06)', overflow: 'hidden' }}>
      <div onClick={() => setExpanded(e => !e)}
        style={{ padding: '14px 18px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ fontSize: 16 }}>{statusIcon(result.status)}</span>
        <span style={{ fontWeight: 600, flex: 1 }}>{result.scenarioName}</span>
        {result.status === 'running' && (
          <span style={{ fontSize: 12, color: '#3b82f6', animation: 'pulse 1.2s ease-in-out infinite' }}>Running…</span>
        )}
        <span style={{
          fontSize: 11, fontWeight: 700, padding: '2px 9px', borderRadius: 99, textTransform: 'uppercase',
          background: result.status === 'passed' ? '#dcfce7' : result.status === 'failed' ? '#fee2e2' : result.status === 'running' ? '#dbeafe' : '#f3f4f6',
          color: result.status === 'passed' ? '#166534' : result.status === 'failed' ? '#991b1b' : result.status === 'running' ? '#1d4ed8' : '#6b7280',
        }}>{result.status}</span>
        <span style={{ color: '#9ca3af', fontSize: 13 }}>{expanded ? '▲' : '▼'}</span>
      </div>

      {expanded && (
        <div style={{ borderTop: '1px solid #f3f4f6', padding: '12px 18px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {result.steps.map((step, i) => (
            <div key={i} style={{
              border: `1px solid ${step.status === 'failed' ? '#fecaca' : step.status === 'passed' ? '#bbf7d0' : '#e5e7eb'}`,
              borderRadius: 8, padding: '10px 14px',
              background: step.status === 'failed' ? '#fff5f5' : step.status === 'passed' ? '#f0fdf4' : '#fafafa'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 14 }}>{statusIcon(step.status)}</span>
                <span style={{ fontSize: 13, fontWeight: 500, flex: 1 }}>{step.action}</span>
              </div>
              {step.narrative && step.narrative !== step.action && (
                <div style={{ fontSize: 12, color: '#6b7280', marginTop: 5, paddingLeft: 22, lineHeight: 1.5 }}>{step.narrative}</div>
              )}
              {step.error && (
                <div style={{ fontSize: 12, color: '#b91c1c', marginTop: 5, paddingLeft: 22 }}>⚠️ {step.error}</div>
              )}
              {step.screenshot && (
                <div style={{ marginTop: 8, paddingLeft: 22 }}>
                  <img
                    src={`data:image/png;base64,${step.screenshot}`}
                    alt="Step screenshot"
                    onClick={() => setExpandedScreenshot(expandedScreenshot === step.screenshot ? null : step.screenshot!)}
                    style={{
                      maxWidth: '100%', borderRadius: 6, border: '1px solid #e5e7eb', cursor: 'zoom-in',
                      maxHeight: expandedScreenshot === step.screenshot ? 800 : 160,
                      objectFit: expandedScreenshot === step.screenshot ? 'contain' : 'cover',
                      width: expandedScreenshot === step.screenshot ? '100%' : 'auto',
                      transition: 'max-height .2s'
                    }}
                  />
                  <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 2 }}>click to {expandedScreenshot === step.screenshot ? 'collapse' : 'expand'}</div>
                </div>
              )}
            </div>
          ))}
          {result.steps.length === 0 && result.status === 'running' && (
            <div style={{ color: '#9ca3af', fontSize: 13, padding: '8px 0' }}>Starting…</div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Style helpers ────────────────────────────────────────────────────────────

function btnStyle(variant: 'primary' | 'secondary' | 'ghost', disabled = false): React.CSSProperties {
  const base: React.CSSProperties = {
    padding: '8px 16px', borderRadius: 8, border: 'none', fontSize: 13,
    fontWeight: 600, transition: 'opacity .15s',
    opacity: disabled ? .45 : 1, cursor: disabled ? 'not-allowed' : 'pointer'
  }
  if (variant === 'primary') return { ...base, background: '#4361ee', color: 'white' }
  if (variant === 'secondary') return { ...base, background: '#e0e7ff', color: '#4361ee' }
  return { ...base, background: 'transparent', color: '#6b7280', border: '1px solid #e5e7eb' }
}

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '9px 12px', border: '1px solid #e5e7eb', borderRadius: 8,
  fontSize: 13, outline: 'none', display: 'block'
}

function tagStyle(bg: string, color: string): React.CSSProperties {
  return { background: bg, color, fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 99 }
}
