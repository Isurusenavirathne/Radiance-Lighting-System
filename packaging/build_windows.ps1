$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$python = Join-Path $root ".venv\Scripts\python.exe"
$venvPython = $python

if (-not (Test-Path $python)) {
    $launcher = Get-Command py -ErrorAction SilentlyContinue
    if ($launcher) {
        & $launcher.Source -3 -m venv (Join-Path $root ".venv")
    } else {
        $launcher = Get-Command python -ErrorAction SilentlyContinue
        if (-not $launcher) {
            throw "Python 3.10 or newer is required to build the Windows packages."
        }
        & $launcher.Source -m venv (Join-Path $root ".venv")
    }
    if ($LASTEXITCODE -ne 0) {
        throw "Could not create the build environment."
    }
}

& $venvPython -m pip install -r (Join-Path $root "requirements-build.txt")
if ($LASTEXITCODE -ne 0) {
    throw "Could not install the package build requirements."
}

$dist = Join-Path $root "dist"
$portableDir = Join-Path $dist "RadianceLightingSystem"
New-Item -ItemType Directory -Force -Path $dist | Out-Null

Push-Location $root
try {
    & $venvPython -m PyInstaller --noconfirm --clean --distpath $dist --workpath (Join-Path $root "build") (Join-Path $root "packaging\radiance.spec")
    if ($LASTEXITCODE -ne 0) {
        throw "PyInstaller failed to build the portable application."
    }
} finally {
    Pop-Location
}

$portableZip = Join-Path $dist "RadianceLightingSystem-Portable.zip"
Compress-Archive -Path (Join-Path $portableDir "*") -DestinationPath $portableZip -Force

$compilerCommand = Get-Command ISCC.exe -ErrorAction SilentlyContinue
$compilerPath = if ($compilerCommand) { $compilerCommand.Source } else { $null }
if (-not $compilerPath) {
    $compilerPaths = @(
        (Join-Path ${env:ProgramFiles(x86)} "Inno Setup 6\ISCC.exe"),
        (Join-Path $env:ProgramFiles "Inno Setup 6\ISCC.exe")
    )
    foreach ($candidate in $compilerPaths) {
        if (Test-Path $candidate) {
            $compilerPath = $candidate
            break
        }
    }
}

if (-not $compilerPath) {
    Write-Warning "Portable package created at $portableZip. Install Inno Setup 6 to build the installer EXE."
    exit 0
}

& $compilerPath (Join-Path $PSScriptRoot "RadianceInstaller.iss")
if ($LASTEXITCODE -ne 0) {
    throw "Inno Setup failed to build the installer."
}

Write-Output "Portable package: $portableZip"
Write-Output "Installer: $(Join-Path $dist 'RadianceLightingSystemSetup.exe')"
