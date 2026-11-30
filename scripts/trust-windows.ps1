param([switch]$Install)
$ErrorActionPreference = 'Stop'
$certificatePath = Join-Path $PSScriptRoot '../.certs/lan/root-ca.crt'
if (-not (Test-Path -LiteralPath $certificatePath)) { throw 'Run npm run setup:lan first.' }
$certificate = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2((Resolve-Path -LiteralPath $certificatePath).Path)
$store = New-Object System.Security.Cryptography.X509Certificates.X509Store('Root', 'CurrentUser')
try {
    $mode = if ($Install) { 'ReadWrite' } else { 'ReadOnly' }
    $store.Open([System.Security.Cryptography.X509Certificates.OpenFlags]::$mode)
    $found = $store.Certificates.Find([System.Security.Cryptography.X509Certificates.X509FindType]::FindByThumbprint, $certificate.Thumbprint, $false)
    if ($found.Count -gt 0) {
        Write-Output 'PeerDrop CA is already trusted for this Windows user.'
    } elseif ($Install) {
        $store.Add($certificate)
        Write-Output 'Installed PeerDrop CA into the current Windows user Trusted Root store. Restart your browser.'
    } else {
        Write-Output 'PeerDrop CA is NOT trusted in the current Windows user store. Run npm run trust:windows to install it.'
    }
    Write-Output ('Certificate: ' + $certificate.Subject)
    Write-Output ('Thumbprint: ' + $certificate.Thumbprint)
    Write-Output 'Android requires a separate installation of .certs/lan/root-ca.crt as a CA certificate. Never copy private-key files.'
} finally { $store.Close(); $certificate.Dispose() }
