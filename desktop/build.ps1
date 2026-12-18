param(
    [string]$Wix = "$env:TEMP\rumbo-wix3141",
    [string]$WebView = "$env:USERPROFILE\.nuget\packages\microsoft.web.webview2\1.0.2792.45"
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root '.rumbo-build'
$dist = Join-Path $root 'dist'
$version = (Get-Content -Raw -LiteralPath "$PSScriptRoot\package.json" | ConvertFrom-Json).version
$compiler = "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe"
foreach ($file in @("$Wix\candle.exe", "$Wix\light.exe", "$WebView\lib\net462\Microsoft.Web.WebView2.Core.dll", $compiler)) {
    if (!(Test-Path -LiteralPath $file)) { throw "No se encuentra $file" }
}
[IO.Directory]::CreateDirectory($out) | Out-Null
[IO.Directory]::CreateDirectory($dist) | Out-Null
Push-Location $out
try {
    node "$PSScriptRoot\bundle.cjs" $WebView
    if ($LASTEXITCODE) { throw 'Error al compilar la interfaz' }
    Copy-Item -LiteralPath "$WebView\lib\net462\Microsoft.Web.WebView2.Core.dll",
        "$WebView\lib\net462\Microsoft.Web.WebView2.WinForms.dll",
        "$WebView\runtimes\win-x86\native\WebView2Loader.dll" -Destination $out
    $workerArgs = @(
        '/nologo', '/target:winexe', '/platform:x86', '/optimize+', '/codepage:65001',
        '/out:Actualizar.exe', '/win32icon:..\assets\LogisticsPro.ico', '/win32manifest:..\desktop\Rumbo.manifest',
        '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll',
        '/resource:..\desktop\UpdatePublicKey.xml,UpdatePublicKey.xml',
        'Version.cs', '..\desktop\Release.cs', '..\desktop\UpdateWorker.cs'
    )
    & $compiler @workerArgs
    if ($LASTEXITCODE) { throw 'Error al compilar el actualizador' }
    $compileArgs = @(
        '/nologo', '/target:winexe', '/platform:x86', '/optimize+', '/codepage:65001',
        '/out:Rumbo.exe', '/win32icon:..\assets\LogisticsPro.ico', '/win32manifest:..\desktop\Rumbo.manifest',
        '/r:Microsoft.Web.WebView2.Core.dll', '/r:Microsoft.Web.WebView2.WinForms.dll',
        '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll',
        '/resource:Rumbo.html,Rumbo.html', '/resource:Vendor.js,Vendor.js',
        '/r:System.Net.Http.dll', '/resource:Actualizar.exe,Actualizar.exe',
        '/resource:..\desktop\UpdatePublicKey.xml,UpdatePublicKey.xml',
        'Version.cs', '..\desktop\Rumbo.cs', '..\desktop\Release.cs', '..\desktop\UpdateClient.cs'
    )
    & $compiler @compileArgs
    if ($LASTEXITCODE) { throw 'Error al compilar Rumbo' }
    & "$Wix\candle.exe" -nologo -arch x86 "-dVersion=$version" ..\desktop\Installer.wxs
    if ($LASTEXITCODE) { throw 'Error al compilar el instalador' }
    & "$Wix\light.exe" -nologo -ext "$Wix\WixUIExtension.dll" -cultures:es-es -spdb -out "$dist\Instalar-Rumbo.msi" Installer.wixobj
    if ($LASTEXITCODE) { throw 'Error al crear el MSI' }
    & "$PSScriptRoot\acceso.ps1"
    Copy-Item -LiteralPath "$PSScriptRoot\Instalacion.txt" -Destination $dist
    $hash = (Get-FileHash -LiteralPath "$dist\Instalar-Rumbo.msi").Hash
    Set-Content -LiteralPath "$dist\Instalar-Rumbo.msi.sha256" -Value "$hash  Instalar-Rumbo.msi" -Encoding ascii
    Write-Output "Rumbo $version - $dist\Instalar-Rumbo.msi - SHA256 $hash"
} finally {
    Pop-Location
}
