<#
.SYNOPSIS
    Checks a GroveMinder theme repo against README "Setting up a new site" and says what is left to do.

.DESCRIPTION
    Prints one line per check: [ok], [todo] (with the README step to follow), [skip] or [manual].
    Every check is read-only. Nothing is fetched from the network. The only change this script can
    make is the explicit -DeployRules switch, which deploys firestore.rules with the Firebase CLI.
    site-config.js is read with regular expressions, so no JavaScript engine is needed.

    Exit code: 0 when every automatic check is ok, 1 when any check is todo, 2 on bad input.

.PARAMETER Theme
    Folder of the theme repo (holds site-config.js and .github\). Required.

.PARAMETER DeployRules
    Also run: firebase deploy --only firestore:rules --project <projectId>, from this repo's root.
    Honours -WhatIf.

.EXAMPLE
    .\tools\setup.ps1 -Theme ..\my-site

.EXAMPLE
    .\tools\setup.ps1 -Theme ..\my-site -DeployRules -WhatIf
#>
[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)][string]$Theme,
    [switch]$DeployRules
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot

if (-not (Test-Path -LiteralPath $Theme -PathType Container)) {
    Write-Host "Theme folder not found: $Theme"
    exit 2
}
$themeDir = (Resolve-Path -LiteralPath $Theme).Path

$script:todo = 0
function Out-Check([string]$State, [string]$Text) {
    Write-Host ("[{0}] {1}" -f $State, $Text)
    if ($State -eq 'todo') { $script:todo++ }
}

# Value of a quoted string property (apiKey: "x") from JS text; $null when absent. Comment lines are skipped.
function Get-JsValue([string]$Text, [string]$Name) {
    $m = [regex]::Match($Text, '(?m)^\s*["'']?' + [regex]::Escape($Name) + '["'']?\s*:\s*(["''])(.*?)\1')
    if ($m.Success) { return $m.Groups[2].Value }
    return $null
}

# Placeholders: whatever this repo's own site-config.js holds for the Firebase keys.
$own = Get-Content -LiteralPath (Join-Path $repo 'site-config.js') -Raw
$ph = @{}
foreach ($k in 'apiKey', 'projectId', 'appId') {
    $ph[$k] = Get-JsValue $own $k
}

# ---- site-config.js (step 4) ----
$cfgPath = Join-Path $themeDir 'site-config.js'
$projectId = $null
if (-not (Test-Path -LiteralPath $cfgPath -PathType Leaf)) {
    Out-Check 'todo' 'site-config.js is missing from the theme folder (README step 4: copy it from this repo)'
} else {
    Out-Check 'ok' 'site-config.js exists'
    $cfg = Get-Content -LiteralPath $cfgPath -Raw
    foreach ($k in 'apiKey', 'projectId', 'appId') {
        $v = Get-JsValue $cfg $k
        if ([string]::IsNullOrWhiteSpace($v) -or $v -eq $ph[$k]) {
            Out-Check 'todo' "firebase.$k is not set (README step 1: paste your web app config, then step 4)"
        } else {
            Out-Check 'ok' "firebase.$k is set"
        }
    }
    $projectId = Get-JsValue $cfg 'projectId'
    $name = Get-JsValue $cfg 'siteName'
    if ([string]::IsNullOrWhiteSpace($name) -or $name -eq 'GroveMinder') {
        Out-Check 'todo' 'siteName is still "GroveMinder" (README step 4)'
    } else {
        Out-Check 'ok' 'siteName is set'
    }
    if ([string]::IsNullOrWhiteSpace((Get-JsValue $cfg 'mailDomain'))) {
        Out-Check 'todo' 'mailDomain is empty (README step 4: the domain mail is sent from)'
    } else {
        Out-Check 'ok' 'mailDomain is set'
    }
    if ([string]::IsNullOrWhiteSpace((Get-JsValue $cfg 'appCheckSiteKey'))) {
        Out-Check 'todo' 'appCheckSiteKey is empty (README step 8.2: create a reCAPTCHA v3 key and set it)'
    } else {
        Out-Check 'ok' 'appCheckSiteKey is set'
    }
}

# ---- deploy workflow (step 4) ----
$wfPath = Join-Path $themeDir '.github\workflows\deploy.yml'
if (-not (Test-Path -LiteralPath $wfPath -PathType Leaf)) {
    Out-Check 'todo' '.github\workflows\deploy.yml is missing (README step 4: copy theme-template\deploy.yml)'
} else {
    Out-Check 'ok' '.github\workflows\deploy.yml exists'
    $wf = @(Get-Content -LiteralPath $wfPath)
    $tplPath = Join-Path $repo 'theme-template\deploy.yml'
    $tplLines = @(Get-Content -LiteralPath $tplPath | Where-Object { $_ -match '\S\s+#\s*CHANGE' -and $_ -notmatch '^\s*ref:' })
    $strip = { param($s) (($s -replace '\s+#.*$', '') -replace '\s+', ' ').Trim() }
    $wfNorm = @($wf | ForEach-Object { & $strip $_ })
    $left = 0
    foreach ($t in $tplLines) {
        $n = & $strip $t
        if ($wfNorm -contains $n) {
            $left++
            Out-Check 'todo' "deploy.yml still has the template value: $n (README step 4)"
        }
    }
    if ($left -eq 0) { Out-Check 'ok' 'deploy.yml placeholder values are changed' }

    $refLine = $wf | Where-Object { $_ -match '^\s*ref:\s*\S' } | Select-Object -First 1
    $ref = if ($refLine) { ($refLine -replace '^\s*ref:\s*', '' -replace '\s+#.*$', '').Trim().Trim('"', "'") } else { '' }
    if ($ref -match '^[0-9a-f]{40}$') {
        Out-Check 'ok' 'deploy.yml pins the product at a commit SHA'
    } else {
        Out-Check 'todo' "deploy.yml pins the product at '$ref', not a 40-character commit SHA; a tag can move (README step 4 / template comment)"
    }
}

# ---- known_hosts (step 4 / 5) ----
$khPath = Join-Path $themeDir '.github\known_hosts'
if ((Test-Path -LiteralPath $khPath -PathType Leaf) -and ((Get-Item -LiteralPath $khPath).Length -gt 0)) {
    Out-Check 'ok' '.github\known_hosts exists and is not empty'
} else {
    Out-Check 'todo' '.github\known_hosts is missing or empty (README step 4: ssh-keyscan your server)'
}

# ---- firebase CLI (step 3) ----
$fb = Get-Command firebase -ErrorAction SilentlyContinue
if ($fb) {
    Out-Check 'ok' 'firebase CLI found on PATH'
} else {
    Out-Check 'skip' 'firebase CLI not on PATH (needed for README step 3: npm install -g firebase-tools)'
}

# ---- cannot be checked from here ----
Out-Check 'manual' 'admin user and admins/{uid} document exist (README step 2)'
Out-Check 'manual' 'public sign-ups are turned off in Firebase Authentication (README step 1.5)'
Out-Check 'manual' 'web API key is restricted to your site (README step 8.1)'
Out-Check 'manual' 'App Check is enforced for Cloud Firestore (README step 8.2)'

# ---- optional: deploy rules (step 3) ----
if ($DeployRules) {
    if ([string]::IsNullOrWhiteSpace($projectId) -or $projectId -eq $ph['projectId']) {
        Write-Host 'Cannot deploy rules: firebase.projectId is not set in the theme site-config.js'
        exit 2
    }
    if (-not $fb) {
        Write-Host 'Cannot deploy rules: the firebase CLI is not on PATH'
        exit 2
    }
    if ($PSCmdlet.ShouldProcess("project $projectId", 'firebase deploy --only firestore:rules')) {
        Push-Location $repo
        try {
            & firebase deploy --only firestore:rules --project $projectId
            if ($LASTEXITCODE -ne 0) {
                Write-Host "firebase deploy failed with exit code $LASTEXITCODE"
                exit 2
            }
        } finally {
            Pop-Location
        }
    }
}

if ($script:todo -gt 0) { exit 1 }
exit 0
