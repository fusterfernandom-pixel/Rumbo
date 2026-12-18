$ErrorActionPreference = 'Stop'
Push-Location (Join-Path (Split-Path -Parent $PSScriptRoot) '.rumbo-build')
try {
    $arguments = @('/nologo','/target:exe','/platform:x86','/codepage:65001','/out:VerifyRelease.exe',
        '/resource:..\desktop\UpdatePublicKey.xml,UpdatePublicKey.xml',
        '..\desktop\Release.cs','..\desktop\VerifyRelease.cs')
    & "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe" @arguments
    if ($LASTEXITCODE) { throw 'Error al compilar las pruebas.' }
    & '.\VerifyRelease.exe'
    if ($LASTEXITCODE) { throw 'Publicación cancelada por un error de validación.' }
} finally { Pop-Location }
