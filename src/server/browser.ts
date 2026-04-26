import { chromium, type Browser, type Page, type BrowserContext } from 'playwright'

let browser: Browser | null = null
let context: BrowserContext | null = null
let page: Page | null = null

// ─── Lifecycle ────────────────────────────────────────────────────────────────

export async function launchBrowser(): Promise<Page> {
  browser = await chromium.launch({ headless: false, slowMo: 100 })
  context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: './results/videos/' }
  })
  page = await context.newPage()

  // Capture console errors for reporting
  page.on('console', msg => {
    if (msg.type() === 'error') {
      consoleErrors.push(`[Console Error] ${msg.text()}`)
    }
  })

  page.on('pageerror', err => {
    consoleErrors.push(`[Page Error] ${err.message}`)
  })

  return page
}

export async function closeBrowser(): Promise<void> {
  await context?.close()
  await browser?.close()
  browser = null
  context = null
  page = null
  consoleErrors.length = 0
}

export function getPage(): Page {
  if (!page) throw new Error('Browser not launched. Call launchBrowser() first.')
  return page
}

// ─── Console error buffer ────────────────────────────────────────────────────

const consoleErrors: string[] = []

export function drainConsoleErrors(): string[] {
  return consoleErrors.splice(0)
}

// ─── Wait for SSO login ───────────────────────────────────────────────────────
// Polls until URL no longer contains known SSO patterns OR a post-login element appears

export async function waitForLogin(
  baseUrl: string,
  timeoutMs = 120_000
): Promise<void> {
  const p = getPage()
  await p.goto(baseUrl)

  console.log('[browser] Waiting for user to complete SSO login...')

  await p.waitForFunction(
    (url) => {
      // Consider logged in when URL settles back to the app (not SSO provider)
      const href = window.location.href
      return (
        !href.includes('login') &&
        !href.includes('auth') &&
        !href.includes('sso') &&
        !href.includes('signin') &&
        href.startsWith(url)
      )
    },
    baseUrl,
    { timeout: timeoutMs, polling: 1000 }
  )

  console.log('[browser] SSO login detected — session captured.')
}

// ─── Tool implementations (called by the agent) ──────────────────────────────

export async function screenshot(): Promise<string> {
  const p = getPage()
  const buf = await p.screenshot({ type: 'png', fullPage: false })
  return buf.toString('base64')
}

export async function navigate(url: string): Promise<string> {
  const p = getPage()
  const base = process.env.UAT_BASE_URL ?? ''
  const target = url.startsWith('http') ? url : `${base}${url}`
  await p.goto(target, { waitUntil: 'networkidle', timeout: 30_000 })
  return `Navigated to ${target}`
}

export async function clickElement(description: string): Promise<string> {
  const p = getPage()

  // Try accessible role/text first, then fall back to aria-label, placeholder, title
  const locator = p.getByRole('button', { name: description, exact: false })
    .or(p.getByRole('link', { name: description, exact: false }))
    .or(p.getByText(description, { exact: false }))
    .or(p.getByLabel(description, { exact: false }))
    .first()

  await locator.waitFor({ state: 'visible', timeout: 10_000 })
  await locator.click()
  await p.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {})
  return `Clicked "${description}"`
}

export async function fillInput(label: string, value: string): Promise<string> {
  const p = getPage()

  const locator = p.getByLabel(label, { exact: false })
    .or(p.getByPlaceholder(label, { exact: false }))
    .or(p.getByRole('textbox', { name: label, exact: false }))
    .first()

  await locator.waitFor({ state: 'visible', timeout: 10_000 })
  await locator.clear()
  await locator.fill(value)
  return `Filled "${label}" with "${value}"`
}

export async function selectOption(label: string, value: string): Promise<string> {
  const p = getPage()
  const locator = p.getByLabel(label, { exact: false }).first()
  await locator.selectOption({ label: value })
  return `Selected "${value}" in "${label}"`
}

export async function scrollPage(direction: 'up' | 'down'): Promise<string> {
  const p = getPage()
  await p.evaluate((dir) => window.scrollBy(0, dir === 'down' ? 400 : -400), direction)
  return `Scrolled ${direction}`
}

export async function getPageText(): Promise<string> {
  const p = getPage()
  return await p.evaluate(() => document.body.innerText)
}

export async function waitForText(text: string, timeoutMs = 10_000): Promise<string> {
  const p = getPage()
  await p.getByText(text, { exact: false }).first().waitFor({ state: 'visible', timeout: timeoutMs })
  return `Text "${text}" is visible`
}

export async function assertVisible(description: string): Promise<{ passed: boolean; message: string }> {
  const p = getPage()

  try {
    const locator = p.getByText(description, { exact: false })
      .or(p.getByRole('heading', { name: description, exact: false }))
      .or(p.getByLabel(description, { exact: false }))
      .first()

    await locator.waitFor({ state: 'visible', timeout: 8_000 })
    return { passed: true, message: `✅ "${description}" is visible on page` }
  } catch {
    const pageText = await getPageText()
    const found = pageText.toLowerCase().includes(description.toLowerCase())
    if (found) {
      return { passed: true, message: `✅ "${description}" found in page content` }
    }
    return { passed: false, message: `❌ "${description}" not found on page` }
  }
}
