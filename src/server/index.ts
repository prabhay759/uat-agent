import 'dotenv/config'
import express from 'express'
import { createServer } from 'http'
import { WebSocketServer, WebSocket } from 'ws'
import cors from 'cors'
import { v4 as uuidv4 } from 'uuid'
import path from 'path'
import { fileURLToPath } from 'url'

import * as scenariosRepo from './scenarios.js'
import * as browser from './browser.js'
import { runScenario } from './agent.js'
import { generateReport } from './reporter.js'
import type {
  Session,
  WsMessage,
  StartSessionRequest,
  AddScenarioRequest
} from '../shared/types.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PORT = parseInt(process.env.PORT ?? '3001')

const app = express()
const httpServer = createServer(app)
const wss = new WebSocketServer({ server: httpServer, path: '/ws' })

app.use(cors())
app.use(express.json())

// Serve built client in production
app.use(express.static(path.join(__dirname, '../client')))

// ─── Active sessions store (in-memory) ───────────────────────────────────────

const sessions = new Map<string, Session>()

// ─── WebSocket broadcast ──────────────────────────────────────────────────────

function broadcast(msg: WsMessage): void {
  const payload = JSON.stringify(msg)
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload)
    }
  })
}

// ─── REST API ─────────────────────────────────────────────────────────────────

// GET /api/scenarios — list all scenarios from repo
app.get('/api/scenarios', async (_req, res) => {
  try {
    const scenarios = await scenariosRepo.loadAllScenarios()
    res.json(scenarios)
  } catch (err) {
    res.status(500).json({ error: String(err) })
  }
})

// POST /api/scenarios — add a new scenario from plain English
app.post('/api/scenarios', async (req, res) => {
  try {
    const body = req.body as AddScenarioRequest
    const scenario = scenariosRepo.buildScenario({
      name: body.name,
      description: body.description,
      plainEnglish: body.plainEnglish,
      tags: body.tags
    })
    const filePath = await scenariosRepo.saveScenario(scenario)
    res.json({ scenario, filePath })
  } catch (err) {
    res.status(500).json({ error: String(err) })
  }
})

// POST /api/sessions — start a new test session
app.post('/api/sessions', async (req, res) => {
  try {
    const { scenarioIds } = req.body as StartSessionRequest

    if (!scenarioIds?.length) {
      return res.status(400).json({ error: 'No scenario IDs provided' })
    }

    const session: Session = {
      id: uuidv4(),
      status: 'idle',
      scenarioIds,
      results: [],
      startedAt: new Date().toISOString()
    }

    sessions.set(session.id, session)
    res.json({ sessionId: session.id })

    // Run session async — results streamed via WebSocket
    runSession(session).catch(err => {
      console.error('[session] Error:', err)
      session.status = 'error'
      broadcast({ type: 'error', sessionId: session.id, payload: { message: String(err) } })
    })
  } catch (err) {
    res.status(500).json({ error: String(err) })
  }
})

// GET /api/sessions/:id — get session state
app.get('/api/sessions/:id', (req, res) => {
  const session = sessions.get(req.params.id)
  if (!session) return res.status(404).json({ error: 'Session not found' })
  res.json(session)
})

// ─── Session runner ───────────────────────────────────────────────────────────

async function runSession(session: Session): Promise<void> {
  const baseUrl = process.env.UAT_BASE_URL ?? ''

  if (!baseUrl) {
    throw new Error('UAT_BASE_URL is not set in .env')
  }

  // 1. Launch browser and wait for SSO login
  session.status = 'login_wait'
  broadcast({ type: 'login_ready', sessionId: session.id, payload: { message: 'Browser is open — please log in via SSO' } })

  await browser.launchBrowser()

  try {
    await browser.waitForLogin(baseUrl)
  } catch {
    throw new Error('SSO login timed out after 2 minutes')
  }

  // 2. Run each selected scenario
  session.status = 'running'
  broadcast({ type: 'session_status', sessionId: session.id, payload: { status: 'running' } })

  const allScenarios = await scenariosRepo.loadAllScenarios()

  for (const scenarioId of session.scenarioIds) {
    const scenario = allScenarios.find(s => s.id === scenarioId)

    if (!scenario) {
      console.warn(`[session] Scenario ${scenarioId} not found, skipping`)
      continue
    }

    broadcast({ type: 'scenario_start', sessionId: session.id, payload: { scenarioId, scenarioName: scenario.name } })

    const result = await runScenario(scenario, (stepUpdate) => {
      broadcast({
        type: 'step_complete',
        sessionId: session.id,
        payload: { scenarioId, ...stepUpdate }
      })
    })

    session.results.push(result)

    broadcast({
      type: 'scenario_complete',
      sessionId: session.id,
      payload: { scenarioId, status: result.status, durationMs: result.durationMs }
    })
  }

  // 3. Generate report
  session.completedAt = new Date().toISOString()
  session.status = 'completed'

  const reportPath = await generateReport(session)
  session.reportPath = reportPath

  broadcast({
    type: 'session_complete',
    sessionId: session.id,
    payload: {
      status: 'completed',
      reportPath,
      passed: session.results.filter(r => r.status === 'passed').length,
      failed: session.results.filter(r => r.status === 'failed').length,
      total: session.results.length
    }
  })

  await browser.closeBrowser()
}

// ─── Start server ─────────────────────────────────────────────────────────────

httpServer.listen(PORT, () => {
  console.log(`\n🧪 UAT Agent server running at http://localhost:${PORT}`)
  console.log(`   WebSocket at ws://localhost:${PORT}/ws`)
  console.log(`   Scenarios from: ${process.env.SCENARIOS_REPO_PATH ?? './scenarios'}`)
  console.log(`   UAT URL: ${process.env.UAT_BASE_URL ?? '(not set)'}\n`)
})
