$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $projectRoot

if (-not (Test-Path (Join-Path $projectRoot 'node_modules'))) {
    npm install
}

Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', "cd /d `"$projectRoot`" && npm start" -WindowStyle Minimized

$healthUrl = 'http://localhost:3000/api/health'
$deadline = (Get-Date).AddSeconds(90)

while ((Get-Date) -lt $deadline) {
    try {
        $response = Invoke-RestMethod -Uri $healthUrl -Method Get -TimeoutSec 3
        if ($response.status -eq 'ok') {
            break
        }
    } catch {
    }

    Start-Sleep -Seconds 2
}

if ([Environment]::UserInteractive) {
    Start-Process 'http://localhost:3000'
}
