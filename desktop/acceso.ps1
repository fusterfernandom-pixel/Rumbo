$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$icon = [Convert]::ToBase64String([IO.File]::ReadAllBytes("$root\assets\LogisticsPro.ico"))
$template = [IO.File]::ReadAllText("$PSScriptRoot\acceso.html")
$notice = $template.Replace('ICONO_RUMBO', $icon)
[IO.File]::WriteAllText("$root\.rumbo-build\acceso.html", $notice, [Text.UTF8Encoding]::new($false))
