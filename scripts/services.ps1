<#
  SOLKO KPI 서비스 시작·중지 (관리자 권한, 아니면 스스로 권한 요청)
    powershell -ExecutionPolicy Bypass -File scripts\services.ps1 -Action Start
    powershell -ExecutionPolicy Bypass -File scripts\services.ps1 -Action Stop
#>
param([ValidateSet('Start', 'Stop')][string]$Action = 'Start', [switch]$PauseAtEnd)
[Console]::OutputEncoding = [Text.Encoding]::UTF8
. (Join-Path $PSScriptRoot '_common.ps1')
Invoke-AsAdmin $PSCommandPath $PSBoundParameters

$names = 'SolkoKpiCollector', 'SolkoKpiWeb'
if (-not (Get-Service $names -ErrorAction SilentlyContinue)) {
    Write-Host '등록된 SOLKO KPI 서비스가 없습니다. 2-서비스등록.bat 을 먼저 실행하세요.' -ForegroundColor Red
    Wait-End $PauseAtEnd; exit 1
}
try {
    if ($Action -eq 'Start') { Start-Service $names -ErrorAction Stop; Write-Host '서비스를 시작했습니다.' }
    else { Stop-Service ($names[1], $names[0]) -Force -ErrorAction Stop; Write-Host '서비스를 멈췄습니다. 업데이트나 다시 빌드를 마친 뒤 서비스시작.bat 을 실행하세요.' }
} catch { Write-Host "실패: $($_.Exception.Message)" -ForegroundColor Red }
Get-Service $names | Format-Table Name, DisplayName, Status -AutoSize | Out-Host
Wait-End $PauseAtEnd
