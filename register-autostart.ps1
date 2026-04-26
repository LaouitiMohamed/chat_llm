$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$startupScript = Join-Path $projectRoot 'start-chatbot.ps1'

$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$startupScript`""
$logonTrigger = New-ScheduledTaskTrigger -AtLogOn
$startupTrigger = New-ScheduledTaskTrigger -AtStartup

Register-ScheduledTask -TaskName 'ChatBot Intelligent' -Action $action -Trigger @($logonTrigger, $startupTrigger) -Force | Out-Null
Write-Host 'Scheduled task created.'
