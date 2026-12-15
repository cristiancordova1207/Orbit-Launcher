# Abre el Orbit instalado y comprueba que se actualiza solo a la versión del manifest.
$exe = "$env:LOCALAPPDATA\Programs\Orbit Launcher\Orbit Launcher.exe"
$antes = (Get-Item $exe).VersionInfo.ProductVersion
"Antes:   $antes"
if (-not (Get-Process 'Orbit Launcher' -ErrorAction SilentlyContinue)) { Start-Process $exe }
for ($i = 0; $i -lt 120; $i++) {
  Start-Sleep 2
  $v = (Get-Item $exe -ErrorAction SilentlyContinue).VersionInfo.ProductVersion
  if ($v -and $v -ne $antes) { break }
}
Start-Sleep 8
"Despues: " + (Get-Item $exe).VersionInfo.ProductVersion
"Abierto de nuevo: " + [bool](Get-Process 'Orbit Launcher' -ErrorAction SilentlyContinue)
