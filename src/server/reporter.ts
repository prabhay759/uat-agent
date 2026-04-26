import fs from 'fs/promises'
import path from 'path'
import type { Session, ScenarioResult, StepResult } from '../shared/types.js'

const RESULTS_DIR = () => {
  const base = process.env.SCENARIOS_REPO_PATH || './scenarios'
  return path.resolve(base, '..', 'results')
}

function statusIcon(status: string): string {
  return status === 'passed' ? '✅' : status === 'failed' ? '❌' : status === 'running' ? '🔄' : '⏭️'
}

function formatMs(ms?: number): string {
  if (!ms) return '—'
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`
}

function renderStep(step: StepResult, idx: number): string {
  const icon = statusIcon(step.status)
  const screenshotHtml = step.screenshot
    ? `<div class="screenshot-wrap">
        <img class="screenshot" src="data:image/png;base64,${step.screenshot}" alt="Step screenshot" onclick="this.classList.toggle('expanded')"/>
        <span class="hint">click to expand</span>
       </div>`
    : ''

  return `
    <div class="step ${step.status}">
      <div class="step-header">
        <span class="step-num">Step ${idx + 1}</span>
        <span class="step-icon">${icon}</span>
        <span class="step-action">${escapeHtml(step.action)}</span>
        ${step.durationMs ? `<span class="step-dur">${formatMs(step.durationMs)}</span>` : ''}
      </div>
      ${step.expect ? `<div class="step-expect">Expected: ${escapeHtml(step.expect)}</div>` : ''}
      ${step.narrative ? `<div class="step-narrative">${escapeHtml(step.narrative)}</div>` : ''}
      ${step.error ? `<div class="step-error">⚠️ ${escapeHtml(step.error)}</div>` : ''}
      ${screenshotHtml}
    </div>`
}

function renderScenario(result: ScenarioResult): string {
  const icon = statusIcon(result.status)
  const stepsHtml = result.steps.map((s, i) => renderStep(s, i)).join('\n')

  return `
    <details class="scenario ${result.status}" open>
      <summary class="scenario-header">
        <span class="scenario-icon">${icon}</span>
        <span class="scenario-name">${escapeHtml(result.scenarioName)}</span>
        <span class="scenario-dur">${formatMs(result.durationMs)}</span>
        <span class="scenario-badge ${result.status}">${result.status.toUpperCase()}</span>
      </summary>
      <div class="scenario-body">
        ${result.error ? `<div class="scenario-error">Error: ${escapeHtml(result.error)}</div>` : ''}
        <div class="steps">${stepsHtml}</div>
      </div>
    </details>`
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export async function generateReport(session: Session): Promise<string> {
  const dir = RESULTS_DIR()
  await fs.mkdir(dir, { recursive: true })

  const date = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const fileName = `session-${date}.html`
  const filePath = path.join(dir, fileName)

  const passed = session.results.filter(r => r.status === 'passed').length
  const failed = session.results.filter(r => r.status === 'failed').length
  const total = session.results.length
  const duration = session.results.reduce((sum, r) => sum + (r.durationMs ?? 0), 0)

  const scenariosHtml = session.results.map(renderScenario).join('\n')

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>UAT Report — ${date}</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: system-ui, -apple-system, sans-serif; background: #f4f5f7; color: #1a1a2e; padding: 24px; }
    .container { max-width: 960px; margin: 0 auto; }
    h1 { font-size: 22px; font-weight: 700; margin-bottom: 4px; }
    .meta { color: #666; font-size: 13px; margin-bottom: 24px; }
    .summary { display: flex; gap: 16px; margin-bottom: 28px; flex-wrap: wrap; }
    .stat { background: white; border-radius: 10px; padding: 16px 24px; flex: 1; min-width: 120px;
            box-shadow: 0 1px 4px rgba(0,0,0,.08); text-align: center; }
    .stat .val { font-size: 32px; font-weight: 700; }
    .stat .lbl { font-size: 12px; color: #888; margin-top: 4px; text-transform: uppercase; letter-spacing: .05em; }
    .stat.passed .val { color: #22c55e; }
    .stat.failed .val { color: #ef4444; }
    .scenario { background: white; border-radius: 10px; margin-bottom: 16px;
                box-shadow: 0 1px 4px rgba(0,0,0,.08); overflow: hidden; border-left: 4px solid #ccc; }
    .scenario.passed { border-left-color: #22c55e; }
    .scenario.failed { border-left-color: #ef4444; }
    .scenario-header { display: flex; align-items: center; gap: 10px; padding: 14px 18px;
                       cursor: pointer; user-select: none; list-style: none; }
    .scenario-header::-webkit-details-marker { display: none; }
    .scenario-name { font-weight: 600; flex: 1; }
    .scenario-dur { font-size: 12px; color: #888; }
    .scenario-badge { font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 99px; letter-spacing: .05em; }
    .scenario-badge.passed { background: #dcfce7; color: #166534; }
    .scenario-badge.failed { background: #fee2e2; color: #991b1b; }
    .scenario-body { padding: 0 18px 18px; border-top: 1px solid #f0f0f0; }
    .scenario-error { background: #fee2e2; color: #991b1b; padding: 8px 12px; border-radius: 6px; margin: 12px 0; font-size: 13px; }
    .steps { display: flex; flex-direction: column; gap: 10px; margin-top: 14px; }
    .step { border: 1px solid #eee; border-radius: 8px; padding: 12px; }
    .step.failed { border-color: #fecaca; background: #fff5f5; }
    .step.passed { border-color: #bbf7d0; background: #f0fdf4; }
    .step-header { display: flex; align-items: center; gap: 8px; }
    .step-num { font-size: 11px; color: #aaa; min-width: 42px; }
    .step-action { font-size: 13px; font-weight: 500; flex: 1; }
    .step-dur { font-size: 11px; color: #aaa; }
    .step-expect { font-size: 12px; color: #6b7280; margin-top: 6px; padding-left: 50px; }
    .step-narrative { font-size: 12px; color: #374151; margin-top: 6px; padding-left: 50px; line-height: 1.5; }
    .step-error { font-size: 12px; color: #b91c1c; margin-top: 6px; padding-left: 50px; }
    .screenshot-wrap { margin-top: 10px; padding-left: 50px; }
    .screenshot { max-width: 100%; border-radius: 6px; border: 1px solid #e5e7eb; cursor: zoom-in;
                  max-height: 200px; object-fit: cover; transition: max-height .3s; }
    .screenshot.expanded { max-height: 900px; cursor: zoom-out; }
    .hint { display: block; font-size: 11px; color: #aaa; margin-top: 3px; }
  </style>
</head>
<body>
<div class="container">
  <h1>UAT Test Report</h1>
  <div class="meta">Session ${session.id} &nbsp;·&nbsp; ${new Date(session.startedAt ?? '').toLocaleString()} &nbsp;·&nbsp; ${formatMs(duration)} total</div>

  <div class="summary">
    <div class="stat"><div class="val">${total}</div><div class="lbl">Total</div></div>
    <div class="stat passed"><div class="val">${passed}</div><div class="lbl">Passed</div></div>
    <div class="stat failed"><div class="val">${failed}</div><div class="lbl">Failed</div></div>
    <div class="stat"><div class="val">${total > 0 ? Math.round((passed / total) * 100) : 0}%</div><div class="lbl">Pass Rate</div></div>
  </div>

  ${scenariosHtml}
</div>
</body>
</html>`

  await fs.writeFile(filePath, html, 'utf-8')
  return filePath
}
