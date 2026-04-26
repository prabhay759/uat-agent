# 🧪 UAT Testing Agent

AI-powered UAT testing for React applications. Claude navigates your app, executes test scenarios, and generates detailed HTML reports — all in a single browser session with your SSO credentials.

## Quick Start

### 1. Install dependencies
```bash
npm install
npx playwright install chromium
```

### 2. Configure environment
```bash
cp .env.example .env
```
Edit `.env`:
```
ANTHROPIC_API_KEY=sk-ant-...          # Your Claude API key
SCENARIOS_REPO_PATH=../my-app/uat     # Path to your scenarios folder
UAT_BASE_URL=https://uat.yourapp.com  # Your UAT environment URL
```

### 3. Add test scenarios
Place `.yaml` files in your `SCENARIOS_REPO_PATH` folder.
See `scenarios/example-purchase-order.yaml` for the format.

### 4. Run
```bash
npm run dev
```
Open **http://localhost:3000** in your browser.

---

## How It Works

1. Select the scenarios you want to test
2. Click **Run** — a real browser window opens pointing at your UAT URL
3. Log in via SSO as you normally would
4. The agent takes over: navigates, clicks, fills forms, and asserts outcomes
5. Watch live results stream in — screenshots at every step
6. When done, a full HTML report is saved to `results/` in your repo

---

## Scenario Format

```yaml
id: my-scenario-001
name: Create Purchase Order
description: Verify a user can create a new PO
tags:
  - purchase-orders
  - smoke
steps:
  - action: Navigate to Purchase Orders from the main menu
  - action: Click the Create New button
  - action: Fill in the Vendor field with "Acme Corp"
  - action: Fill in Amount with "5000"
  - action: Click Submit
    expect: New PO appears in the list with status Pending Approval
```

**Rules:**
- `action` — plain English instruction (Claude interprets it)
- `expect` — optional assertion checked after the action
- `dependsOn` — scenario ID whose browser state to reuse
- `tags` — for filtering (coming soon)

---

## Adding Scenarios via UI

No need to edit YAML manually. In the app:
1. Click **+ Add Scenario**
2. Give it a name and describe the test in plain English
3. Click **Save to Repo** — the YAML is written to your `SCENARIOS_REPO_PATH`
4. Commit and push so teammates get it too

---

## Project Structure

```
uat-agent/
├── src/
│   ├── server/
│   │   ├── index.ts       Express + WebSocket server
│   │   ├── agent.ts       Claude agentic loop with tool use
│   │   ├── browser.ts     Playwright browser controls
│   │   ├── scenarios.ts   YAML reader/writer
│   │   └── reporter.ts    HTML report generator
│   ├── client/
│   │   └── App.tsx        React UI
│   └── shared/
│       └── types.ts       Shared TypeScript types
├── scenarios/             Example scenarios (or point to your repo)
├── .env.example
└── package.json
```

---

## Requirements

- Node.js 18+
- A Claude API key (get one at https://console.anthropic.com)
- Your UAT environment accessible from your machine
