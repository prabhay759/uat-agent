# UAT Agent — GitHub publish script
# Run this once from the uat-agent folder to push to GitHub

$ErrorActionPreference = "Stop"

Write-Host "`n🧪 UAT Agent — Publishing to GitHub" -ForegroundColor Cyan
Write-Host "====================================`n" -ForegroundColor Cyan

# Navigate to the script's own directory (works when run via right-click > Run)
Set-Location $PSScriptRoot

# Initialise git if not already done
if (-not (Test-Path ".git")) {
    Write-Host "Initialising git repository..." -ForegroundColor Yellow
    git init
    git branch -M main
} else {
    Write-Host "Git repository already initialised." -ForegroundColor Green
}

# Stage all files
Write-Host "Staging files..." -ForegroundColor Yellow
git add .

# Commit
Write-Host "Creating initial commit..." -ForegroundColor Yellow
git commit -m "Initial commit: AI-powered UAT testing agent (Claude + Playwright)"

# Add remote (skip if already set)
$remotes = git remote
if ($remotes -notcontains "origin") {
    Write-Host "Adding remote origin..." -ForegroundColor Yellow
    git remote add origin https://github.com/prabhay759/uat-agent.git
} else {
    Write-Host "Remote origin already set." -ForegroundColor Green
}

# Push
Write-Host "Pushing to GitHub..." -ForegroundColor Yellow
git push -u origin main

Write-Host "`n✅ Done! Your repo is live at:" -ForegroundColor Green
Write-Host "   https://github.com/prabhay759/uat-agent`n" -ForegroundColor Cyan
