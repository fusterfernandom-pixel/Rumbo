param([switch]$Publicar)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$package = "$root\dist\Instalar-Rumbo.msi"
$version = (Get-Content -Raw -LiteralPath "$PSScriptRoot\package.json" | ConvertFrom-Json).version
$hash = (Get-FileHash -LiteralPath $package).Hash
if ((Get-Content -Raw -LiteralPath "$package.sha256").Trim() -cne "$hash  Instalar-Rumbo.msi") {
    throw 'El instalador cambió desde la compilación.'
}
$database = (New-Object -ComObject WindowsInstaller.Installer).OpenDatabase($package, 0)
function Get-RumboMsiProperty([string]$name) {
    $view = $database.OpenView("SELECT Value FROM Property WHERE Property='$name'")
    [void]$view.Execute()
    try { $view.Fetch().StringData(1) } finally { [void]$view.Close() }
}
if ((Get-RumboMsiProperty 'ProductName') -ne 'Rumbo' -or
    (Get-RumboMsiProperty 'UpgradeCode') -ne '{C455FB12-65FF-4DDC-B122-962CFFE30909}' -or
    (Get-RumboMsiProperty 'ProductVersion') -ne $version) {
    throw 'Se requiere el MSI de Rumbo para la versión indicada en package.json.'
}
$bytes = [IO.File]::ReadAllBytes($package)
if ($bytes.Length -gt 16MB) { throw 'El instalador supera el límite del actualizador.' }
$signed = "RUMBO-DESKTOP-MSI/1 $version $($bytes.Length) $hash"
$signer = & "$PSScriptRoot\clave.ps1"
try {
    $signature = $signer.SignData([Text.Encoding]::ASCII.GetBytes($signed),
        [Security.Cryptography.HashAlgorithmName]::SHA256, [Security.Cryptography.RSASignaturePadding]::Pkcs1)
} finally { $signer.Dispose() }
$header = "<!--$signed $([Convert]::ToBase64String($signature))-->"
$body = "<!--RUMBO-MSI-BASE64:$([Convert]::ToBase64String($bytes))-->"
$template = [IO.File]::ReadAllText("$root\.rumbo-build\acceso.html")
$charset = '<meta charset="utf-8">'
$page = $template.Replace($charset, $charset + $header).Replace('</body>', $body + '</body>')
if (!$page.Substring(0,1024).Contains($header) -or !$page.Contains($body)) { throw 'Aviso de instalación incompatible.' }
$candidate = "$root\.rumbo-build\publicacion.html"
[IO.File]::WriteAllText($candidate, $page, [Text.UTF8Encoding]::new($false))
Write-Output "Versión firmada $version. SHA256 del MSI $hash"
& "$PSScriptRoot\verificar.ps1"
if (!$Publicar) { return }

# Only replace the known static notice, with the same visible text and icon.
$destination = Join-Path $root 'index(1).html'
$current = [IO.File]::ReadAllText($destination)
if ($current -ceq $page) { Write-Output 'Esta versión ya está publicada.'; return }
$old = [regex]::Match($current,'<!--RUMBO-DESKTOP-MSI/1 ([0-9.]+) [^>]+-->')
if ($old.Success -and [version]$old.Groups[1].Value -ge [version]$version) {
    throw 'Incrementá la versión antes de publicar otro instalador.'
}
$clean = [regex]::Replace($current,'<!--RUMBO-MSI-BASE64:[A-Za-z0-9+/=]+-->','')
if ($old.Success) { $clean = $clean.Replace($old.Value,'') }
if ($clean -cne $template) { throw 'La página de acceso cambió. Revisala antes de publicar.' }
$id = [guid]::NewGuid().ToString('N')
$staged = "$destination.$id.tmp"
$backup = "$root\.rumbo-build\acceso-anterior-$id.html"
[IO.File]::Copy($candidate, $staged)
[IO.File]::Replace($staged, $destination, $backup)
try {
    $address = 'http://127.0.0.1:5000/'
    $check = Invoke-WebRequest -Uri $address -UseBasicParsing -Headers @{Range='bytes=0-1023'} -TimeoutSec 8
    if ($check.StatusCode -ne 206 -or !$check.Content.Contains($header)) { throw 'Versión de red incorrecta.' }
    $full = Invoke-WebRequest -Uri $address -UseBasicParsing -TimeoutSec 15
    if ([Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($full.RawContentStream.ToArray())) -ne (Get-FileHash -LiteralPath $candidate).Hash) {
        throw 'La descarga no coincide con el paquete local.'
    }
} catch {
    [IO.File]::Replace($backup, $destination, "$root\.rumbo-build\publicacion-fallida-$id.html")
    throw
}
Write-Output "Rumbo $version publicado y verificado en la red local."
