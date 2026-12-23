<#
  다른 PC에서 대시보드에 접속할 수 있도록 Windows 방화벽에서 웹 서버 포트(설정 파일 server.port)를 연다.
  관리자 권한 (아니면 스스로 권한 요청). -Remove 로 규칙 삭제.
#>
param([switch]$Remove, [switch]$PauseAtEnd)
[Console]::OutputEncoding = [Text.Encoding]::UTF8
. (Join-Path $PSScriptRoot '_common.ps1')
Invoke-AsAdmin $PSCommandPath $PSBoundParameters

$rule = 'SOLKO KPI Web'
Get-NetFirewallRule -DisplayName $rule -ErrorAction SilentlyContinue | Remove-NetFirewallRule
if ($Remove) { Write-Host "방화벽 규칙 '$rule' 을 지웠습니다."; Wait-End $PauseAtEnd; exit 0 }

$root = Split-Path -Parent $PSScriptRoot
$port = (Get-Content -Raw -Encoding UTF8 (Join-Path $root 'config\settings.json') | ConvertFrom-Json).server.port
New-NetFirewallRule -DisplayName $rule -Direction Inbound -Protocol TCP -LocalPort $port -Action Allow | Out-Null
Write-Host "방화벽 규칙 '$rule': TCP $port 포트를 열었습니다."
Write-Host "다른 PC에서 http://$($env:COMPUTERNAME):$port 로 접속하세요."
Wait-End $PauseAtEnd
