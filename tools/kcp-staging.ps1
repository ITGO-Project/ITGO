[CmdletBinding()]
param([ValidateSet('up','down')][string]$Action='up',[switch]$SimulateCheckout,[switch]$SettleTestOrders)
$ErrorActionPreference='Stop'
$workspace=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
function Read-ProtectedSetting([string]$entry) {
    $path=Join-Path $env:LOCALAPPDATA ("ITGO/testnet/"+$entry+".dpapi")
    if(Test-Path -LiteralPath $path) {
        $protected=[IO.File]::ReadAllText($path) | ConvertTo-SecureString
        return [Net.NetworkCredential]::new('',$protected).Password
    }
}
if($Action -eq 'up') {
    if(-not $env:ITGO_RPC_URL){$env:ITGO_RPC_URL=Read-ProtectedSetting 'endpoint'}
    if(-not $env:ITGO_OPERATOR_PRIVATE_KEY){$env:ITGO_OPERATOR_PRIVATE_KEY=Read-ProtectedSetting 'signer'}
    if(-not $env:ITGO_GIWA_PUBLISHER_PRIVATE_KEY){$env:ITGO_GIWA_PUBLISHER_PRIVATE_KEY=Read-ProtectedSetting 'giwa-activity'}
    if(-not $env:ITGO_RPC_URL -or -not $env:ITGO_OPERATOR_PRIVATE_KEY){throw 'Set the authenticated KCP test RPC and test operator in this process or Windows credential storage.'}
    $env:ITGO_CHECKOUT_MODE=if($SimulateCheckout){'sandbox'}else{'unavailable'}
    $env:ITGO_TEST_SETTLEMENT=if($SettleTestOrders){'true'}else{'false'}
    if($SettleTestOrders -and -not $env:ITGO_CLEARING_PRIVATE_KEY){$env:ITGO_CLEARING_PRIVATE_KEY=Read-ProtectedSetting 'clearing'}
    if($SettleTestOrders -and -not $env:ITGO_CLEARING_PRIVATE_KEY){throw 'Set the separate test clearing signer before enabling test funds.'}
}
Push-Location $workspace
try {& node tools/staging.mjs $Action --kcp; exit $LASTEXITCODE} finally {Pop-Location}
