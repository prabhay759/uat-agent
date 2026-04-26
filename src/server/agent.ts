import Anthropic from '@anthropic-ai/sdk'
import * as browser from './browser.js'
import type { Scenario, StepResult, ScenarioResult } from '../shared/types.js'

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

// ─── Tool Definitions (Claude uses these to interact with the browser) ────────

const TOOLS: Anthropic.Tool[] = [
  {
    name: 'navigate',
    description: 'Navigate the browser to a URL or a path within the UAT app.',
    input_schema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Full URL or relative path like /purchase-orders' }
      },
      required: ['url']
    }
  },
  {
    name: 'click_element',
    description: 'Click a button, link, or interactive element on the page by its visible text, label, or description.',
    input_schema: {
      type: 'object',
      properties: {
        description: { type: 'string', description: 'The visible text or aria-label of the element to click' }
      },
      required: ['description']
    }
  },
  {
    name: 'fill_input',
    description: 'Type a value into an input field, identified by its label or placeholder text.',
    input_schema: {
      type: 'object',
      properties: {
        label: { type: 'string', description: 'The label or placeholder of the input field' },
        value: { type: 'string', description: 'The value to type' }
      },
      required: ['label', 'value']
    }
  },
  {
    name: 'select_option',
    description: 'Select a value from a dropdown or select input.',
    input_schema: {
      type: 'object',
      properties: {
        label: { type: 'string', description: 'The label of the dropdown' },
        value: { type: 'string', description: 'The option to select' }
      },
      required: ['label', 'value']
    }
  },
  {
    name: 'scroll',
    description: 'Scroll the page up or down to reveal more content.',
    input_schema: {
      type: 'object',
      properties: {
        direction: { type: 'string', enum: ['up', 'down'] }
      },
      required: ['direction']
    }
  },
  {
    name: 'assert_visible',
    description: 'Assert that specific text or an element is visible on the page. Use this to verify expected outcomes.',
    input_schema: {
      type: 'object',
      properties: {
        description: { type: 'string', description: 'Text or element description to look for on the page' }
      },
      required: ['description']
    }
  },
  {
    name: 'get_page_text',
    description: 'Get all visible text content from the current page. Use when you need to understand current page state.',
    input_schema: {
      type: 'object',
      properties: {},
      required: []
    }
  },
  {
    name: 'screenshot',
    description: 'Take a screenshot of the current browser state. Always take a screenshot before and after key actions.',
    input_schema: {
      type: 'object',
      properties: {},
      required: []
    }
  },
  {
    name: 'complete_scenario',
    description: 'Mark the scenario as complete. Call this when all steps are done.',
    input_schema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['passed', 'failed'] },
        summary: { type: 'string', description: 'A one-paragraph summary of what was tested and the outcome' }
      },
      required: ['status', 'summary']
    }
  }
]

// ─── Execute a single tool call from Claude ───────────────────────────────────

interface ToolCallResult {
  content: string
  screenshot?: string
  assertResult?: { passed: boolean; message: string }
  isDone?: boolean
  finalStatus?: 'passed' | 'failed'
  summary?: string
}

async function executeTool(
  name: string,
  input: Record<string, unknown>
): Promise<ToolCallResult> {
  switch (name) {
    case 'navigate': {
      const result = await browser.navigate(input.url as string)
      const ss = await browser.screenshot()
      return { content: result, screenshot: ss }
    }
    case 'click_element': {
      const result = await browser.clickElement(input.description as string)
      const ss = await browser.screenshot()
      return { content: result, screenshot: ss }
    }
    case 'fill_input': {
      const result = await browser.fillInput(input.label as string, input.value as string)
      return { content: result }
    }
    case 'select_option': {
      const result = await browser.selectOption(input.label as string, input.value as string)
      return { content: result }
    }
    case 'scroll': {
      const result = await browser.scrollPage(input.direction as 'up' | 'down')
      return { content: result }
    }
    case 'assert_visible': {
      const result = await browser.assertVisible(input.description as string)
      const ss = await browser.screenshot()
      return { content: result.message, screenshot: ss, assertResult: result }
    }
    case 'get_page_text': {
      const text = await browser.getPageText()
      return { content: text.slice(0, 4000) } // cap to avoid token overflow
    }
    case 'screenshot': {
      const ss = await browser.screenshot()
      return { content: 'Screenshot taken', screenshot: ss }
    }
    case 'complete_scenario': {
      return {
        content: input.summary as string,
        isDone: true,
        finalStatus: input.status as 'passed' | 'failed',
        summary: input.summary as string
      }
    }
    default:
      return { content: `Unknown tool: ${name}` }
  }
}

// ─── Run a single scenario through the agentic loop ──────────────────────────

export type StepCallback = (step: Partial<StepResult> & { type: 'step_update' }) => void

export async function runScenario(
  scenario: Scenario,
  onUpdate: StepCallback
): Promise<ScenarioResult> {
  const startedAt = new Date().toISOString()
  const steps: StepResult[] = []
  let stepIndex = 0
  let failed = false

  const systemPrompt = `You are a UAT testing agent for a React web application.
Your job is to test specific scenarios by controlling a real browser.

IMPORTANT RULES:
- Take a screenshot at the start of each major action to understand current state
- After filling forms or clicking buttons, take a screenshot to verify the result
- Use assert_visible to check expected outcomes explicitly
- If an expected element is not found, try scrolling or waiting briefly, then try once more
- Be precise — if a step says "Click Approve", find and click that exact button
- When all steps are complete, call complete_scenario with a detailed summary
- If a step fails and cannot be recovered, call complete_scenario with status "failed"
- The app uses SSO — the user is already logged in, do not attempt to log in again`

  // Build the initial user message with all scenario steps
  const scenarioText = scenario.steps
    .map((s, i) => `Step ${i + 1}: ${s.action}${s.expect ? `\n   → Expect: ${s.expect}` : ''}`)
    .join('\n')

  const userMessage = `Please test this scenario: "${scenario.name}"

${scenario.description ? `Description: ${scenario.description}\n` : ''}
Steps to perform:
${scenarioText}

Start by taking a screenshot to see the current state of the application.`

  const messages: Anthropic.MessageParam[] = [
    { role: 'user', content: userMessage }
  ]

  // ─── Agentic loop ────────────────────────────────────────────────────────────
  let isDone = false
  let finalStatus: 'passed' | 'failed' = 'passed'
  let iterations = 0
  const MAX_ITERATIONS = 40

  while (!isDone && iterations < MAX_ITERATIONS) {
    iterations++

    const response = await client.messages.create({
      model: 'claude-opus-4-6',
      max_tokens: 4096,
      system: systemPrompt,
      tools: TOOLS,
      messages
    })

    // Add assistant response to message history
    messages.push({ role: 'assistant', content: response.content })

    if (response.stop_reason === 'end_turn') {
      isDone = true
      break
    }

    if (response.stop_reason !== 'tool_use') break

    // Process all tool calls in this response
    const toolResults: Anthropic.ToolResultBlockParam[] = []

    for (const block of response.content) {
      if (block.type !== 'tool_use') continue

      const toolInput = block.input as Record<string, unknown>
      let result: ToolCallResult

      try {
        result = await executeTool(block.name, toolInput)
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err)
        result = { content: `Error executing ${block.name}: ${errMsg}` }

        // Record failed step
        const stepResult: StepResult = {
          stepIndex,
          action: `${block.name}(${JSON.stringify(toolInput)})`,
          status: 'failed',
          error: errMsg,
          narrative: `Tool execution failed: ${errMsg}`
        }
        steps.push(stepResult)
        onUpdate({ type: 'step_update', ...stepResult })
        stepIndex++
        failed = true
      }

      // Record meaningful actions as steps (skip pure screenshots)
      if (block.name !== 'screenshot' && block.name !== 'get_page_text' && !result.isDone) {
        const stepResult: StepResult = {
          stepIndex,
          action: block.name === 'assert_visible'
            ? `Assert: ${toolInput.description}`
            : result.content,
          status: result.assertResult
            ? (result.assertResult.passed ? 'passed' : 'failed')
            : 'passed',
          screenshot: result.screenshot,
          narrative: result.content,
          error: result.assertResult?.passed === false ? result.assertResult.message : undefined
        }

        if (!result.assertResult?.passed) failed = true

        steps.push(stepResult)
        onUpdate({ type: 'step_update', ...stepResult })
        stepIndex++
      }

      if (result.isDone) {
        isDone = true
        finalStatus = result.finalStatus ?? (failed ? 'failed' : 'passed')

        // Final step with summary
        const finalStep: StepResult = {
          stepIndex,
          action: 'Scenario Complete',
          status: finalStatus,
          screenshot: await browser.screenshot(),
          narrative: result.summary
        }
        steps.push(finalStep)
        onUpdate({ type: 'step_update', ...finalStep })
      }

      toolResults.push({
        type: 'tool_result',
        tool_use_id: block.id,
        content: result.screenshot
          ? [
              { type: 'text', text: result.content },
              { type: 'image', source: { type: 'base64', media_type: 'image/png', data: result.screenshot } }
            ]
          : result.content
      })
    }

    if (!isDone) {
      messages.push({ role: 'user', content: toolResults })
    }
  }

  const completedAt = new Date().toISOString()

  return {
    scenarioId: scenario.id,
    scenarioName: scenario.name,
    status: failed ? 'failed' : 'passed',
    steps,
    startedAt,
    completedAt,
    durationMs: new Date(completedAt).getTime() - new Date(startedAt).getTime()
  }
}
