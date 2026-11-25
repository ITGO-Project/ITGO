[CmdletBinding()]
param([switch]$ServicesOnly,[switch]$NoBuild)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$run=Join-Path $root '.itgo'
[void][IO.Directory]::CreateDirectory($run)
function Run([string]$exe,[string[]]$argumentList) {
    & $exe @argumentList
    if($LASTEXITCODE -ne 0){throw "$exe exited with $LASTEXITCODE"}
}
function Secret([string]$name) {
    $file=Join-Path $run $name
    if(-not (Test-Path -LiteralPath $file)){
        $bytes=New-Object byte[] 24
        $rng=[Security.Cryptography.RandomNumberGenerator]::Create()
        try {$rng.GetBytes($bytes)} finally {$rng.Dispose()}
        [IO.File]::WriteAllText($file,[Convert]::ToBase64String($bytes))
    }
    return [IO.File]::ReadAllText($file).Trim()
}
function Background([string]$name,[string]$file,[string[]]$arguments,[string]$directory) {
    $pidFile=Join-Path $run "$name.pid"
    if(Test-Path -LiteralPath $pidFile) {
        $saved=Get-Content -Raw -LiteralPath $pidFile | ConvertFrom-Json
        $live=Get-Process -Id $saved.id -ErrorAction SilentlyContinue
        if($live -and $live.StartTime.ToUniversalTime().Ticks.ToString() -eq $saved.start){return}
    }
    $port=@{chain=8558;investment=8559;api=8188;web=3018}[$name]
    if($port -and [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port -contains $port){
        throw "Port $port is owned by another service. Stop that instance before starting this checkout."
    }
    $p=Start-Process -FilePath $file -ArgumentList $arguments -WorkingDirectory $directory -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $run "$name.out.log") -RedirectStandardError (Join-Path $run "$name.err.log")
    [IO.File]::WriteAllText($pidFile,(@{id=$p.Id;start=$p.StartTime.ToUniversalTime().Ticks.ToString()}|ConvertTo-Json -Compress))
}
function WaitHttp([string]$url) {
    for($i=0;$i -lt 90;$i++){
        try{if((Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 2).StatusCode -eq 200){return}}catch{}
        Start-Sleep -Milliseconds 650
    }
    throw "Service did not become ready at $url. Check .itgo/*.log."
}
$node=(Get-Command node -ErrorAction Stop).Source
$anvil=(Get-Command anvil -ErrorAction Stop).Source
$pg=if($env:ITGO_PG_BIN){$env:ITGO_PG_BIN}else{ 'C:/Program Files/PostgreSQL/17/bin' }
foreach ($name in 'initdb','pg_ctl','pg_isready','psql') { if(-not (Test-Path -LiteralPath (Join-Path $pg "$name.exe"))) {throw 'Set ITGO_PG_BIN to the installed PostgreSQL bin folder.'} }
$dbPass=Secret 'db-password'
$env:ITGO_DB_USER='itgo'
$env:ITGO_DB_PASSWORD=$dbPass
$env:ITGO_DATABASE_URL='jdbc:postgresql://127.0.0.1:55448/postgres'
$env:ITGO_DEPLOYMENT=Join-Path $run 'deployment.json'
$env:ITGO_RPC_URL='http://127.0.0.1:8558'
$env:ITGO_GIWA_RPC='http://127.0.0.1:8559'
$env:ITGO_GIWA_DEPLOYMENT=Join-Path $run 'investment.json'
$env:ITGO_CLEARING_FILE=Join-Path $run 'clearing.json'
$env:ITGO_ACTIVITY_FILE=Join-Path $run 'activity.json'
$env:ITGO_CHECKOUT_MODE='sandbox'
$env:ITGO_CHAIN_ID='31337'
$env:ITGO_OPERATOR_PRIVATE_KEY=$null
$env:ITGO_CLEARING_PRIVATE_KEY=$null
$env:ITGO_OPERATOR_KEY_FILE=$null
$env:ITGO_TERMINAL_KEY_2=Secret 'cafe-key'
$env:ITGO_TERMINAL_KEY_1=Secret 'grill-key'
$env:ITGO_TERMINAL_KEY_3=Secret 'shop-key'
$env:NEXT_TELEMETRY_DISABLED='1'
$pgData=Join-Path $run 'postgres'
if(-not (Test-Path -LiteralPath (Join-Path $pgData 'PG_VERSION'))){
    Run (Join-Path $pg 'initdb.exe') @('-D',$pgData,'-U','itgo','--encoding=UTF8','--locale=C','-A','scram-sha-256',("--pwfile="+(Join-Path $run 'db-password')))
}
& (Join-Path $pg 'pg_ctl.exe') status -D $pgData *> $null
if($LASTEXITCODE -ne 0) {
    Run (Join-Path $pg 'pg_ctl.exe') @('start','-w','-D',$pgData,'-l',(Join-Path $run 'postgres.log'),'-o','-h 127.0.0.1 -p 55448')
}
$contractDir=Join-Path $root 'contracts'
Push-Location $contractDir
try {
    if(-not (Test-Path node_modules/hardhat)){Run 'npm.cmd' @('ci','--no-audit','--no-fund')}
    if(-not $NoBuild -or -not(Test-Path artifacts/contracts/muruk/MurukCoupon.sol/MurukCoupon.json)){Run 'npm.cmd' @('run','compile')}
    Background 'chain' $anvil @('--host','127.0.0.1','--port','8558','--chain-id','31337','--hardfork','cancun','--state',('"' + (Join-Path $run 'chain.json') + '"'),'--state-interval','1','--silent') $run
    $up=$false
    for($i=0;$i -lt 30;$i++){
        try{$rpc=Invoke-RestMethod -Uri $env:ITGO_RPC_URL -Method Post -ContentType 'application/json' -Body '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}';if($rpc.result -eq '0x7a69'){$up=$true;break}}catch{}
        Start-Sleep -Milliseconds 300
    }
    if(-not $up){throw 'Local EVM on port 8558 did not become ready.'}
    Run $node @('scripts/setup-travel.mjs')
    Background 'investment' $anvil @('--host','127.0.0.1','--port','8559','--chain-id','31338','--hardfork','cancun','--state',('"' + (Join-Path $run 'investment-chain.json') + '"'),'--state-interval','1','--silent') $run
    $up=$false
    for($i=0;$i -lt 30;$i++){
        try{$rpc=Invoke-RestMethod -Uri $env:ITGO_GIWA_RPC -Method Post -ContentType 'application/json' -Body '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}';if($rpc.result -eq '0x7a6a'){$up=$true;break}}catch{}
        Start-Sleep -Milliseconds 300
    }
    if(-not $up){throw 'Local investment EVM on port 8559 did not become ready.'}
    Run $node @('scripts/setup-investment.mjs')
} finally {Pop-Location}
$api=Join-Path $root 'backend'
Push-Location $api
try {
    if(-not $NoBuild -or -not(Test-Path build/libs/itgo-api-1.0.0.jar)){Run '.\gradlew.bat' @('--console=plain','bootJar')}
    Background 'api' (Get-Command java).Source @('-jar','build/libs/itgo-api-1.0.0.jar') $api
} finally {Pop-Location}
WaitHttp 'http://127.0.0.1:8188/api/health'
$toolDir=Join-Path $root 'tools'
Push-Location $toolDir
try {
    if(-not (Test-Path node_modules/pg)){Run 'npm.cmd' @('ci','--no-audit','--no-fund')}
    Background 'clearing' $node @('settlement-worker.mjs') $toolDir
    Background 'activity' $node @('activity-worker.mjs') $toolDir
} finally {Pop-Location}
if(-not $ServicesOnly){
    $web=Join-Path $root 'frontend'
    Push-Location $web
    try{
        if(-not(Test-Path node_modules/next)){Run 'npm.cmd' @('ci','--no-audit','--no-fund')}
        if(-not $NoBuild -or -not(Test-Path .next/BUILD_ID)){Run 'npm.cmd' @('run','build')}
        Background 'web' $node @('node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port','3018') $web
    } finally {Pop-Location}
    WaitHttp 'http://127.0.0.1:3018'
    Write-Output 'Traveler: http://127.0.0.1:3018  /  Terminal: http://127.0.0.1:3018/merchant'
}
Write-Output 'Cafe terminal credential: .itgo/cafe-key (local file)'
