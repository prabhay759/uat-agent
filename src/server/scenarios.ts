import fs from 'fs/promises'
import path from 'path'
import yaml from 'js-yaml'
import { v4 as uuidv4 } from 'uuid'
import type { Scenario } from '../shared/types.js'

const SCENARIOS_DIR = () => {
  const base = process.env.SCENARIOS_REPO_PATH || './scenarios'
  return path.resolve(base)
}

// ─── Read ─────────────────────────────────────────────────────────────────────

export async function loadAllScenarios(): Promise<Scenario[]> {
  const dir = SCENARIOS_DIR()

  try {
    await fs.access(dir)
  } catch {
    await fs.mkdir(dir, { recursive: true })
    return []
  }

  const files = await fs.readdir(dir)
  const yamlFiles = files.filter(f => f.endsWith('.yaml') || f.endsWith('.yml'))

  const scenarios: Scenario[] = []

  for (const file of yamlFiles) {
    try {
      const content = await fs.readFile(path.join(dir, file), 'utf-8')
      const parsed = yaml.load(content)

      // A file can contain a single scenario or an array
      if (Array.isArray(parsed)) {
        scenarios.push(...(parsed as Scenario[]))
      } else if (parsed && typeof parsed === 'object') {
        scenarios.push(parsed as Scenario)
      }
    } catch (err) {
      console.warn(`[scenarios] Could not parse ${file}:`, err)
    }
  }

  return scenarios
}

export async function getScenario(id: string): Promise<Scenario | null> {
  const all = await loadAllScenarios()
  return all.find(s => s.id === id) ?? null
}

// ─── Write ────────────────────────────────────────────────────────────────────

export async function saveScenario(scenario: Scenario): Promise<string> {
  const dir = SCENARIOS_DIR()
  await fs.mkdir(dir, { recursive: true })

  // Sanitise file name from scenario name
  const slug = scenario.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

  const filePath = path.join(dir, `${slug}.yaml`)

  // If file already exists (same name), load and append/update
  let existing: Scenario[] = []
  try {
    const content = await fs.readFile(filePath, 'utf-8')
    const parsed = yaml.load(content)
    existing = Array.isArray(parsed) ? (parsed as Scenario[]) : [parsed as Scenario]
  } catch {
    // file doesn't exist yet — start fresh
  }

  const idx = existing.findIndex(s => s.id === scenario.id)
  if (idx >= 0) {
    existing[idx] = scenario
  } else {
    existing.push(scenario)
  }

  await fs.writeFile(filePath, yaml.dump(existing.length === 1 ? existing[0] : existing), 'utf-8')
  return filePath
}

// ─── Parse free-form text into steps (basic, Claude will refine at runtime) ──

export function parseStepsFromPlainText(text: string): Scenario['steps'] {
  // Split on newlines or numbered lists
  const lines = text
    .split(/\n|(?=\d+\.)/)
    .map(l => l.replace(/^\d+[\.\)]\s*/, '').trim())
    .filter(Boolean)

  return lines.map(line => {
    // Detect expect-style lines
    const isExpect = /^(expect|verify|confirm|assert|check|ensure|should)/i.test(line)
    if (isExpect) {
      return { action: line, expect: line }
    }
    return { action: line }
  })
}

// ─── Create from plain-English description ───────────────────────────────────

export function buildScenario(params: {
  name: string
  description?: string
  plainEnglish: string
  tags?: string[]
}): Scenario {
  return {
    id: uuidv4(),
    name: params.name,
    description: params.description,
    tags: params.tags,
    steps: parseStepsFromPlainText(params.plainEnglish),
    createdAt: new Date().toISOString(),
  }
}
