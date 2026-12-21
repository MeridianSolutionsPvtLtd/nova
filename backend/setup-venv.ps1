<#
.SYNOPSIS
    Sets up the Python 3.11 virtual environment named "AI Arena" for the backend.
#>

$ErrorActionPreference = "Stop"

Write-Host "=== Setting up AI Arena Backend Virtual Environment (.venv) ===" -ForegroundColor Cyan

# 1. Verify Python 3.11 is available
try {
    $pythonVersion = py -3.11 --version 2>&1
    Write-Host "Found Python 3.11: $pythonVersion" -ForegroundColor Green
} catch {
    Write-Error "Python 3.11 was not found via the 'py -3.11' launcher. Please install Python 3.11."
    exit 1
}

# 2. Create the virtual environment if it doesn't already exist
$venvPath = Join-Path $PSScriptRoot ".venv"
if (-not (Test-Path $venvPath)) {
    Write-Host "Creating virtual environment in .venv with prompt 'AI Arena'..." -ForegroundColor Yellow
    py -3.11 -m venv $venvPath --prompt "AI Arena"
    Write-Host "Virtual environment created successfully." -ForegroundColor Green
} else {
    Write-Host "Virtual environment already exists at $venvPath." -ForegroundColor Green
}

# 3. Upgrade pip
$pythonExe = Join-Path $venvPath "Scripts\python.exe"
Write-Host "Upgrading pip..." -ForegroundColor Yellow
& $pythonExe -m pip install --upgrade pip

# 4. Optional install of requirements
if (Test-Path (Join-Path $PSScriptRoot "requirements.txt")) {
    $installDeps = Read-Host "Do you want to install requirements.txt now? (Y/n)"
    if ($installDeps -ne 'n' -and $installDeps -ne 'N') {
        Write-Host "Installing dependencies from requirements.txt..." -ForegroundColor Yellow
        & $pythonExe -m pip install -r (Join-Path $PSScriptRoot "requirements.txt")
        Write-Host "Dependencies installed successfully." -ForegroundColor Green
    }
}

# 5. Turn on the pre-push check (same checks as CI)
& $pythonExe (Join-Path $PSScriptRoot "scripts\preflight.py") --install

Write-Host "`nTo activate the environment in PowerShell, run:" -ForegroundColor Cyan
Write-Host "    .\.venv\Scripts\Activate.ps1" -ForegroundColor White
Write-Host "`nDone!" -ForegroundColor Green
