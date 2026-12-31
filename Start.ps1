param([int]$Port = 4317, [switch]$Dev)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$Host.UI.RawUI.WindowTitle = "OpenEnds - port $Port"
if (!$env:PRODUCK_API_KEY) {
    $secret = Read-Host 'Produck key (hidden) or Enter for public APIs only' -AsSecureString
    if ($secret.Length) { $env:PRODUCK_API_KEY = [System.Net.NetworkCredential]::new('', $secret).Password.Trim() }
    $secret.Dispose()
}
try { $env:PORT = $Port; if ($Dev) { node.exe --watch .\server.mts } else { node.exe .\server.mts } } finally { $env:PRODUCK_API_KEY = $null }
