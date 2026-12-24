param(
    [string]$MakeNsis = '',
    [string]$Node = (Get-Command node -ErrorAction Stop).Source
)
$ErrorActionPreference = 'Stop'
$flarexRoot = Split-Path $PSScriptRoot -Parent
$flarexBuild = Join-Path $flarexRoot '.installer-build'
$flarexPayload = Join-Path $flarexBuild 'payload'
if (!$MakeNsis) {
    $flarexArchive = Join-Path $flarexRoot '.build-tools/nsis-3.13-verified.zip'
    if (!(Test-Path -LiteralPath $flarexArchive)) {
        New-Item -ItemType Directory -Force -Path (Split-Path $flarexArchive -Parent) | Out-Null
        & curl.exe -L --fail --proto '=https' --proto-redir '=https' --max-time 60 'https://downloads.sourceforge.net/project/nsis/NSIS%203/3.13/nsis-3.13.zip?download=1' -o $flarexArchive
        if ($LASTEXITCODE -ne 0) { throw 'NSIS download failed' }
    }
    if ((Get-FileHash -LiteralPath $flarexArchive).Hash -ne 'BA63DFFC4410EE89193E1CB5A41989991BD77C61068DA17E3156D136B7B0B3D8') { throw 'NSIS archive hash mismatch' }
    Expand-Archive -LiteralPath $flarexArchive -DestinationPath (Join-Path $flarexRoot '.build-tools') -Force
    $MakeNsis = Join-Path $flarexRoot '.build-tools/nsis-3.13/Bin/makensis.exe'
}
if (!(Test-Path -LiteralPath $MakeNsis)) { throw 'NSIS compiler missing. Specify it with -MakeNsis.' }
$flarexSignature = Get-AuthenticodeSignature -LiteralPath $Node
if ($flarexSignature.Status -ne 'Valid' -or $flarexSignature.SignerCertificate.Subject -notmatch 'OpenJS Foundation') { throw 'Only signed official Node.js binaries may be bundled.' }
if ((& $Node --version) -ne 'v24.12.0') { throw 'This installer requires Node.js v24.12.0. Specify it with -Node.' }
Push-Location $flarexRoot
try {
    & pnpm build:desktop
    if ($LASTEXITCODE -ne 0) { throw 'WPS UI build failed' }
    # Only clean this generated payload, never the source or repository root.
    $flarexResolved = [IO.Path]::GetFullPath($flarexPayload)
    if ($flarexResolved -ne [IO.Path]::GetFullPath((Join-Path $flarexRoot '.installer-build/payload'))) { throw 'Unsafe build directory' }
    if (Test-Path -LiteralPath $flarexResolved) { Remove-Item -LiteralPath $flarexResolved -Recurse -Force }
    New-Item -ItemType Directory -Force -Path $flarexPayload, (Join-Path $flarexPayload 'web'), (Join-Path $flarexPayload 'runtime'), (Join-Path $flarexPayload 'licenses') | Out-Null
    Copy-Item -LiteralPath $Node -Destination (Join-Path $flarexPayload 'node.exe')
    Copy-Item -Path (Join-Path $flarexRoot 'dist-desktop/*') -Destination (Join-Path $flarexPayload 'web') -Recurse
    Copy-Item -LiteralPath (Join-Path $flarexRoot 'runtime/server.mjs') -Destination (Join-Path $flarexPayload 'runtime/server.mjs')
    Copy-Item -LiteralPath (Join-Path $flarexRoot 'runtime/session-store.mjs') -Destination (Join-Path $flarexPayload 'runtime/session-store.mjs')
    Copy-Item -LiteralPath (Join-Path $flarexRoot 'public/images/flarex.ico') -Destination (Join-Path $flarexPayload 'flarex-badge.ico')
    Copy-Item -LiteralPath (Join-Path $flarexRoot 'README.md') -Destination (Join-Path $flarexPayload 'README.md')
    $flarexLicense = Join-Path $flarexRoot '.build-tools/NODE-LICENSE.txt'
    if (!(Test-Path -LiteralPath $flarexLicense)) {
        New-Item -ItemType Directory -Force -Path (Split-Path $flarexLicense -Parent) | Out-Null
        Invoke-WebRequest 'https://raw.githubusercontent.com/nodejs/node/v24.12.0/LICENSE' -OutFile $flarexLicense
    }
    Copy-Item -LiteralPath $flarexLicense -Destination (Join-Path $flarexPayload 'licenses/NODE-LICENSE.txt')
    Copy-Item -LiteralPath (Join-Path $flarexRoot 'installer/THIRD-PARTY-NOTICES.txt') -Destination (Join-Path $flarexPayload 'licenses/THIRD-PARTY-NOTICES.txt')
    Copy-Item -LiteralPath (Join-Path (Split-Path (Split-Path $MakeNsis -Parent) -Parent) 'COPYING') -Destination (Join-Path $flarexPayload 'licenses/NSIS-LICENSE.txt')
    & $Node (Join-Path $PSScriptRoot 'licenses.mjs') (Join-Path $flarexPayload 'licenses/WEB-LICENSES.txt')
    if ($LASTEXITCODE -ne 0) { throw 'Dependency license collection failed' }
    & "$env:WINDIR/Microsoft.NET/Framework64/v4.0.30319/csc.exe" /nologo /codepage:65001 /target:winexe /platform:x64 /optimize+ "/win32icon:$flarexPayload/flarex-badge.ico" "/out:$flarexPayload/FlareXWps.exe" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Xml.Linq.dll (Join-Path $PSScriptRoot 'Launcher.cs') (Join-Path $PSScriptRoot 'Registration.cs')
    if ($LASTEXITCODE -ne 0) { throw 'Launcher compilation failed' }
    & "$env:WINDIR/Microsoft.NET/Framework64/v4.0.30319/csc.exe" /nologo /codepage:65001 /target:exe /platform:x64 /optimize+ "/out:$flarexPayload/SessionVault.exe" /reference:System.Security.dll (Join-Path $PSScriptRoot 'SessionVault.cs')
    if ($LASTEXITCODE -ne 0) { throw 'Session vault compilation failed' }
    & $Node (Join-Path $PSScriptRoot 'manifest.mjs') $flarexPayload (Join-Path $flarexBuild 'uninstall-files.nsh')
    if ($LASTEXITCODE -ne 0) { throw 'Uninstall manifest failed' }
    New-Item -ItemType Directory -Force -Path (Join-Path $flarexRoot 'release') | Out-Null
    & $MakeNsis /WX /INPUTCHARSET UTF8 "/DPAYLOAD=$flarexPayload" (Join-Path $PSScriptRoot 'flarex.nsi')
    if ($LASTEXITCODE -ne 0) { throw 'Installer compilation failed' }
    Get-Item (Join-Path $flarexRoot 'release/FlareXWpsSetup-0.4.1-x64.exe') | Select-Object FullName,Length
    Get-FileHash (Join-Path $flarexRoot 'release/FlareXWpsSetup-0.4.1-x64.exe') -Algorithm SHA256
} finally { Pop-Location }
