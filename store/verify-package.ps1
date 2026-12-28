# Validate a local verification APK and its store handoff. This does not authorize Play submission.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string] $Apk,
    [string] $Sdk = $env:ANDROID_HOME,
    [string] $BuildTools = '36.0.0',
    [switch] $CheckPublicPages
)
$ErrorActionPreference = 'Stop'
$apkPath = (Resolve-Path -LiteralPath $Apk).Path
$root = Split-Path -Parent $PSScriptRoot
$tools = Join-Path $Sdk "build-tools\$BuildTools"
$listing = Get-Content "$PSScriptRoot\store-listing.md" -Raw -Encoding UTF8
$record = Get-Content "$PSScriptRoot\verified-apk.json" -Raw | ConvertFrom-Json
$android = & "$tools\aapt.exe" dump badging $apkPath
if ($LASTEXITCODE) { throw 'Unreadable Android package' }
$cert = & "$tools\apksigner.bat" verify --print-certs $apkPath
if ($LASTEXITCODE) { throw 'Invalid APK signature' }
$signers = @($cert | Select-String 'certificate SHA-256 digest:')
if ($signers.Count -ne 1 -or $signers[0].Line.Split(' ')[-1] -ne $record.signerSha256) { throw 'Incorrect signer' }
if ((Get-FileHash -LiteralPath $apkPath -Algorithm SHA256).Hash -ne $record.sha256) { throw 'Unrecognized APK. Review build evidence before updating verified-apk.json.' }
if ($android -match '^application-debuggable') { throw 'Debuggable APK' }
if ($android -match 'READ_EXTERNAL_STORAGE|WRITE_EXTERNAL_STORAGE|MANAGE_EXTERNAL_STORAGE') { throw 'Unexpected storage permission' }

function Assert-InText([string] $body, [string] $expected) {
    if (!$body.Contains($expected)) { throw "Missing or different value $expected" }
}
$manifest = $android -join ' '
Assert-InText $manifest "name='$($record.id)' versionCode='$($record.versionCode)' versionName='$($record.version)'"
Assert-InText $manifest "application-label:'$($record.name)'"
Assert-InText $manifest "sdkVersion:'$($record.minApi)'"
Assert-InText $manifest "targetSdkVersion:'$($record.targetApi)'"
foreach ($property in @{
    'App name' = $record.name
    'Android application ID' = $record.id
    'Version' = $record.version
    'Version code' = $record.versionCode
    'Target Android API' = $record.targetApi
    'Minimum Android API' = $record.minApi
}.GetEnumerator()) {
    Assert-InText $listing "| $($property.Key) | $($property.Value) |"
}
$short = [regex]::Match($listing, '(?s)## Short description\s+(.*?)\s+## Full description').Groups[1].Value
if (!$short -or $short.Length -gt 80 -or $short -match '[\r\n]') { throw 'Invalid short description' }
$package = Get-Content "$root\package.json" -Raw | ConvertFrom-Json
$lock = Get-Content "$root\package-lock.json" -Raw | ConvertFrom-Json -AsHashtable
$app = Get-Content "$root\app.json" -Raw | ConvertFrom-Json
if ($app.displayName -cne $record.name -or $package.version -ne $record.version -or
    $lock.version -ne $record.version -or $lock.packages[''].version -ne $record.version) { throw 'Project version or display name mismatch' }
$config = Get-Content "$root\src\config.ts" -Raw
foreach ($key in 'apiBaseUrl','socketUrl','mediaUrl') {
    Assert-InText $config ($key + ": 'https://api.thinkersocial.com'")
}
Assert-InText $config "webAppUrl: 'https://thinkersocial.com'"
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead($apkPath)
try {
    $reader = [IO.StreamReader]::new($zip.GetEntry('assets/index.android.bundle').Open(),[Text.Encoding]::ASCII)
    try { $bundle = $reader.ReadToEnd() } finally { $reader.Dispose() }
    foreach ($token in 'https://api.thinkersocial.com','https://thinkersocial.com','https://thinkersocial.com/assets/','Post preview','ThinkerVideoPreview','Open video full screen','Play audio by','View post','Previous media','Next media','Open profile photo','Close image viewer','Zoom in','Zoom out','Pinch or double-tap','Jump to latest','Yesterday','onVisibleKeys','loadPreview','Search conversations','All chats','No unread messages','Message formatting','Message preview','Superscript','Subscript','tryAllTransports','privacy@thinkersocial.com','Request account deletion') {
        Assert-InText $bundle $token
    }
    foreach ($token in 'Phase6E5OfflineTest','Phase6E4OfflineTest','Phase6E3OfflineTest','Phase6E2OfflineTest','Phase6E1OfflineTest','Phase6EOfflineTest','Phase6DOfflineTest','Phase6COfflineTest','Phase6BOfflineTest','PostChatScreensTest','https://app.thinkersocial.com','Phase6OfflineScreens','Phase5PrivateTest','https://dev.thinkersocial.com','http://10.0.2.2:') {
        if ($bundle.Contains($token)) { throw "Non-production marker $token" }
    }
} finally { $zip.Dispose() }

function Test-Png([string] $file, [int] $width, [int] $height, [int] $color) {
    $b = [IO.File]::ReadAllBytes($file)
    if (($b[0..7] -join ',') -ne '137,80,78,71,13,10,26,10' -or $b[24] -ne 8 -or $b[25] -ne $color -or
        [Net.IPAddress]::NetworkToHostOrder([BitConverter]::ToInt32($b,16)) -ne $width -or
        [Net.IPAddress]::NetworkToHostOrder([BitConverter]::ToInt32($b,20)) -ne $height) { throw "Invalid PNG $file" }
}
Test-Png "$PSScriptRoot\assets\icon.png" 512 512 6
if ((Get-Item "$PSScriptRoot\assets\icon.png").Length -gt 1MB) { throw 'Icon too large' }
Test-Png "$PSScriptRoot\assets\feature.png" 1024 500 2
$shots = @(Get-ChildItem "$PSScriptRoot\assets\phone" -File -Filter '*.png')
if ($shots.Count -lt 4) { throw 'Expected at least four phone captures' }
foreach ($shot in $shots) { Test-Png $shot.FullName 1080 1920 2 }
$audit = Import-Csv "$PSScriptRoot\phase6-audit.csv"
if (Compare-Object (1..44 | ForEach-Object { 'TS-{0:00}' -f $_ }) $audit.ID) { throw 'Audit coverage mismatch' }
foreach ($item in $audit) {
    if (!$item.Evidence -or !$item.Status) { throw "Missing evidence for $($item.ID)" }
}
if ($CheckPublicPages) {
    foreach ($page in 'privacyPolicy','termsAndConditions','userGuide','platformRules','aboutUs','cookiePolicy') {
        $url = "https://thinkersocial.com/assets/$page.html"
        $result = Invoke-WebRequest -Uri $url -TimeoutSec 20 -MaximumRedirection 0
        if ($result.StatusCode -ne 200 -or $result.Content -notmatch '<title>[^<]+</title>') { throw "Page unavailable $url" }
        if ($page -eq 'privacyPolicy' -and $result.Content -notmatch 'mailto:privacy@thinkersocial\.com') { throw 'Recheck privacy contact' }
        "$page $($result.StatusCode)"
    }
}
"Verified $($record.id) $($record.version) ($($record.versionCode)), signer, hash, production URLs, listing, $($shots.Count) screenshots and $($audit.Count) audit records."
