param([switch]$Inicializar)
$ErrorActionPreference = 'Stop'
$keyName = 'Rumbo.Desktop.Distribucion.v1'
$publicFile = Join-Path $PSScriptRoot 'UpdatePublicKey.xml'
if (![Security.Cryptography.CngKey]::Exists($keyName)) {
    if (!$Inicializar -or (Test-Path -LiteralPath $publicFile)) {
        throw 'Falta la clave de publicación. Usá la cuenta de Windows que preparó el primer instalador.'
    }
    $config = [Security.Cryptography.CngKeyCreationParameters]::new()
    $config.KeyUsage = [Security.Cryptography.CngKeyUsages]::Signing
    $config.ExportPolicy = [Security.Cryptography.CngExportPolicies]::None
    $config.Parameters.Add([Security.Cryptography.CngProperty]::new(
        'Length', [BitConverter]::GetBytes([int]3072), [Security.Cryptography.CngPropertyOptions]::None))
    [Security.Cryptography.CngKey]::Create([Security.Cryptography.CngAlgorithm]::Rsa, $keyName, $config).Dispose()
}
$key = [Security.Cryptography.CngKey]::Open($keyName)
try {
    $signer = [Security.Cryptography.RSACng]::new($key)
    $xml = $signer.ToXmlString($false)
    if ($Inicializar -and !(Test-Path -LiteralPath $publicFile)) {
        [IO.File]::WriteAllText($publicFile, $xml, [Text.Encoding]::ASCII)
    }
    if ([IO.File]::ReadAllText($publicFile) -cne $xml) {
        throw 'La clave de publicación no coincide con la clave de los clientes.'
    }
    if ($Inicializar) {
        $signer.Dispose()
        Write-Output 'Clave de publicación de Rumbo disponible en Windows. Clave pública verificada.'
    } else {
        return $signer
    }
} finally { $key.Dispose() }
