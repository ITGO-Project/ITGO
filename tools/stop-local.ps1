$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$run=Join-Path $root '.itgo'
foreach($name in 'web','activity','clearing','api','investment','chain'){
    $file=Join-Path $run "$name.pid"
    if(Test-Path -LiteralPath $file){
        $saved=Get-Content -Raw -LiteralPath $file|ConvertFrom-Json
        $p=Get-Process -Id $saved.id -ErrorAction SilentlyContinue
        if($p -and $p.StartTime.ToUniversalTime().Ticks.ToString() -eq $saved.start){
            if($name -eq 'chain' -or $name -eq 'investment'){
                $endpoint=if($name -eq 'investment'){'http://127.0.0.1:8559'}else{'http://127.0.0.1:8558'}
                $stateName=if($name -eq 'investment'){'investment-chain.json'}else{'chain.json'}
                $height=Invoke-RestMethod -Uri $endpoint -TimeoutSec 3 -Method Post -ContentType 'application/json' -Body '{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]}'
                $expected=[Convert]::ToInt64($height.result.Substring(2),16)
                $synced=$false
                for($attempt=0;$attempt -lt 30;$attempt++){
                    try{$dump=Get-Content -LiteralPath (Join-Path $run $stateName) -Raw | ConvertFrom-Json;if([int64]$dump.best_block_number -eq $expected){$synced=$true;break}}catch{}
                    Start-Sleep -Milliseconds 200
                }
                if(-not $synced){throw 'Local chain is still writing its final block. Keep it running and retry shutdown.'}
            }
            Stop-Process -Id $p.Id
            $p.WaitForExit(8000) | Out-Null
        }
    }
}
$pg=if($env:ITGO_PG_BIN){$env:ITGO_PG_BIN}else{'C:/Program Files/PostgreSQL/17/bin'}
$data=Join-Path $run 'postgres'
if(Test-Path -LiteralPath (Join-Path $data 'postmaster.pid')){& (Join-Path $pg 'pg_ctl.exe') stop -w -D $data -m fast}
