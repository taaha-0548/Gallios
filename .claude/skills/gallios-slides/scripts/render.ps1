# Saves every slide as a PNG with PowerPoint (Windows): pwsh scripts/render.ps1 deck.pptx outFolder
param([Parameter(Mandatory)][string]$Deck, [Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
$Deck = (Resolve-Path $Deck).Path; $Out = (New-Item -ItemType Directory -Force $Out).FullName
$wasOpen = @(Get-Process POWERPNT -ErrorAction SilentlyContinue).Count -gt 0
$app = New-Object -ComObject PowerPoint.Application
try { $d = $app.Presentations.Open($Deck, -1, 0, 0); $d.Export($Out, 'PNG', 1600, 900); "$($d.Slides.Count) slides saved to $Out"; $d.Close() }
finally { if (-not $wasOpen) { $app.Quit() } }
