[CmdletBinding()]
param(
    [switch]$Detached
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Write-Error "Docker is not installed or is not available in PATH."
    exit 1
}

docker info 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) {
    Write-Error "Docker is not running. Start Docker Desktop, then run this script again."
    exit 1
}

docker compose version 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) {
    Write-Error "Docker Compose is unavailable. Update Docker Desktop to enable the docker compose command."
    exit 1
}

if (-not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
    Write-Host "Created .env from .env.example. Configure its passwords and secrets before production use." -ForegroundColor Yellow
}

Write-Host "Starting the ServiceNow Escalation System..." -ForegroundColor Cyan

$composeArgs = @("compose", "up", "--build")
if ($Detached) {
    $composeArgs += "--detach"
}

& docker @composeArgs
$exitCode = $LASTEXITCODE

if ($exitCode -eq 0) {
    Write-Host ""
    Write-Host "API docs:      http://localhost:8000/docs" -ForegroundColor Green
    Write-Host "Beacon UI:     http://localhost:3000" -ForegroundColor Green
}

exit $exitCode
