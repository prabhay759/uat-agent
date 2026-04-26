// ─── Scenario Types ───────────────────────────────────────────────────────────

export interface ScenarioStep {
  action: string           // Plain-English instruction, e.g. "Click the Approve button"
  expect?: string          // Optional assertion, e.g. "Status changes to Approved"
}

export interface Scenario {
  id: string
  name: string
  description?: string
  tags?: string[]
  dependsOn?: string       // ID of scenario whose state this builds on
  steps: ScenarioStep[]
  createdAt?: string
  createdBy?: string
}

// ─── Session / Run Types ──────────────────────────────────────────────────────

export type StepStatus = 'pending' | 'running' | 'passed' | 'failed' | 'skipped'
export type ScenarioStatus = 'pending' | 'running' | 'passed' | 'failed' | 'skipped'
export type SessionStatus = 'idle' | 'login_wait' | 'running' | 'completed' | 'error'

export interface StepResult {
  stepIndex: number
  action: string
  expect?: string
  status: StepStatus
  screenshot?: string      // base64 PNG
  narrative?: string       // Claude's description of what it observed
  error?: string
  durationMs?: number
}

export interface ScenarioResult {
  scenarioId: string
  scenarioName: string
  status: ScenarioStatus
  steps: StepResult[]
  startedAt?: string
  completedAt?: string
  durationMs?: number
  error?: string
}

export interface Session {
  id: string
  status: SessionStatus
  scenarioIds: string[]
  results: ScenarioResult[]
  startedAt?: string
  completedAt?: string
  reportPath?: string      // Path to generated HTML report
}

// ─── WebSocket Message Types ──────────────────────────────────────────────────

export type WsMessageType =
  | 'session_status'
  | 'scenario_start'
  | 'scenario_complete'
  | 'step_start'
  | 'step_complete'
  | 'login_ready'          // Browser is open, waiting for SSO login
  | 'session_complete'
  | 'error'

export interface WsMessage {
  type: WsMessageType
  sessionId: string
  payload: unknown
}

// ─── API Request/Response Types ──────────────────────────────────────────────

export interface StartSessionRequest {
  scenarioIds: string[]
}

export interface AddScenarioRequest {
  name: string
  description?: string
  plainEnglish: string     // Free-form text; agent will parse into steps
  tags?: string[]
  runImmediately?: boolean
}
