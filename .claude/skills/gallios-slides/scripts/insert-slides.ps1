# Copies slides into an existing deck without touching its other slides (Windows, PowerPoint).
# pwsh scripts/insert-slides.ps1 -From new.pptx -First 1 -Last 2 -Into deck.pptx -After 7 -Out deck-new.pptx
# Always writes a new file, so edits made by hand in the original are safe.
param([Parameter(Mandatory)][string]$From, [Parameter(Mandatory)][int]$First, [Parameter(Mandatory)][int]$Last,
      [Parameter(Mandatory)][string]$Into, [Parameter(Mandatory)][int]$After, [Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
$From = (Resolve-Path $From).Path; $Into = (Resolve-Path $Into).Path
$Out = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Out)
if (Test-Path $Out) { throw "$Out already exists; choose a new name" }
$wasOpen = @(Get-Process POWERPNT -ErrorAction SilentlyContinue).Count -gt 0
$app = New-Object -ComObject PowerPoint.Application
try {
  $d = $app.Presentations.Open($Into, -1, 0, 0)
  $n = $d.Slides.InsertFromFile($From, $After, $First, $Last)
  $d.SaveCopyAs($Out); "$n slide(s) added after slide $After; $($d.Slides.Count) slides in $Out"; $d.Close()
} finally { if (-not $wasOpen) { $app.Quit() } }
