<#
  SOLKO KPI Dashboard - Windows 서비스 등록 (2-7)

  보통은 저장소 폴더의 배치 파일로 실행합니다: 2-서비스등록.bat, 서비스제거.bat
  관리자 권한이 아니면 스스로 권한을 요청해 새 창에서 진행합니다.
    powershell -ExecutionPolicy Bypass -File scripts\install-services.ps1            # 등록하고 시작
    powershell -ExecutionPolicy Bypass -File scripts\install-services.ps1 -Uninstall # 멈추고 등록 해제 (방화벽 규칙도 지움)

  등록하는 서비스 (둘 다 자동 시작(지연), 멈추면 1분 뒤 다시 시작)
    SolkoKpiCollector  SOLKO KPI Collector  PDM 에서 KPI 데이터를 주기적으로 수집
    SolkoKpiWeb        SOLKO KPI Web        대시보드 웹 서버 (포트는 설정 파일의 server.port)

  실행 계정은 기본값인 LocalSystem 입니다. PDM 로그인은 설정 화면에 저장한 Vault 계정을 씁니다.
  수집기나 서버를 다시 빌드할 때는 먼저 서비스를 멈추세요 (실행 중인 파일은 덮어쓸 수 없음).
#>
param([switch]$Uninstall, [switch]$Ask, [switch]$PauseAtEnd)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

. (Join-Path $PSScriptRoot '_common.ps1')
Invoke-AsAdmin $PSCommandPath $PSBoundParameters
trap { Write-Host "실패: $($_.Exception.Message)" -ForegroundColor Red; Wait-End $PauseAtEnd; exit 1 }

$root = Split-Path -Parent $PSScriptRoot
$collectorExe = Join-Path $root 'collector\SolkoKpi.Collector\bin\Release\net8.0-windows\SolkoKpi.Collector.exe'
$webExe = Join-Path $root 'collector\SolkoKpi.WebHost\bin\Release\net8.0-windows\SolkoKpi.WebHost.exe'
$services = @(
    @{ Name = 'SolkoKpiCollector'; Display = 'SOLKO KPI Collector'; Desc = 'SOLKO KPI Dashboard - SOLIDWORKS PDM 에서 KPI 데이터를 주기적으로 수집합니다.' },
    @{ Name = 'SolkoKpiWeb'; Display = 'SOLKO KPI Web'; Desc = 'SOLKO KPI Dashboard - 대시보드 웹 서버' }
)

function Remove-KpiService($name) {
    $svc = Get-Service -Name $name -ErrorAction SilentlyContinue
    if (-not $svc) { return }
    if ($svc.Status -ne 'Stopped') { Stop-Service -Name $name -Force; $svc.WaitForStatus('Stopped', '00:00:30') }
    sc.exe delete $name | Out-Null
    Write-Host "  등록 해제: $name"
}

if ($Uninstall) {
    if ($Ask) {
        $a = Read-Host 'SOLKO KPI 서비스 2개를 멈추고 등록을 해제합니다. 계속할까요? (Y/N)'
        if ($a -notmatch '^[yY]') { Write-Host '취소했습니다.'; Wait-End $PauseAtEnd; exit 0 }
    }
    Write-Host '서비스를 멈추고 등록을 해제합니다.'
    foreach ($s in $services) { Remove-KpiService $s.Name }
    if (Get-NetFirewallRule -DisplayName 'SOLKO KPI Web' -ErrorAction SilentlyContinue) {
        Remove-NetFirewallRule -DisplayName 'SOLKO KPI Web'; Write-Host '  방화벽 규칙도 지웠습니다.' }
    Write-Host '완료 (폴더와 설정 파일은 그대로 남아 있습니다)'
    Wait-End $PauseAtEnd
    exit 0
}

# 1. 실행 파일 확인 (없으면 빌드)
Write-Host '[1] 실행 파일 확인'
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'; $env:DOTNET_NOLOGO = '1'
foreach ($p in @(@{ Exe = $collectorExe; Proj = 'collector\SolkoKpi.Collector' }, @{ Exe = $webExe; Proj = 'collector\SolkoKpi.WebHost' })) {
    if (-not (Test-Path $p.Exe)) {
        Write-Host "  빌드: $($p.Proj)"
        $interop = Find-PdmInterop
        if (-not $interop) { throw 'SOLIDWORKS PDM 클라이언트(EPDM.Interop.epdm.dll)를 찾지 못했습니다. 1-설치.bat 을 먼저 실행하세요.' }
        dotnet build (Join-Path $root $p.Proj) -c Release --nologo -v q "-p:PdmInteropPath=$interop" | Out-Host
        if ($LASTEXITCODE -ne 0) { throw "빌드 실패: $($p.Proj)" }
    }
    Write-Host "  있음: $($p.Exe)"
}
if (-not (Test-Path (Join-Path $root 'apps\server\dist\index.js'))) { throw '서버가 빌드되지 않았습니다. 저장소 폴더에서 npm.cmd run build 를 먼저 실행하세요.' }
$node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
if (-not $node) { $node = 'C:\Program Files\nodejs\node.exe' }
if (-not (Test-Path $node)) { throw "node.exe 를 찾을 수 없습니다: $node" }
Write-Host "  Node: $node"

# 2. 같은 포트를 쓰는 서버가 있으면: 이 저장소에서 수동으로 띄운 서버는 멈추고, 다른 프로그램이면 알려 줌
Get-Process -Name SolkoKpi.WebHost -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$root*" } | ForEach-Object {
    Write-Host "  수동으로 실행 중인 웹 실행기를 멈춥니다 (PID $($_.Id))"; Stop-Process -Id $_.Id -Force }
$settings = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'config\settings.json') | ConvertFrom-Json
$port = $settings.server.port
Start-Sleep -Seconds 1
$listen = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
if ($listen) {
    $ownerId = $listen[0].OwningProcess
    $cmd = (Get-CimInstance Win32_Process -Filter "ProcessId=$ownerId").CommandLine
    if ($cmd -like '*apps*server*dist*index.js*') {
        Write-Host "  수동으로 실행 중인 대시보드 서버를 멈춥니다 (PID $ownerId)"; Stop-Process -Id $ownerId -Force
    } else {
        Write-Host "  주의: 포트 $port 를 다른 프로그램이 쓰고 있습니다 (PID $ownerId). 멈추지 않으면 웹 서비스가 다시 시작을 반복합니다." -ForegroundColor Yellow
    }
}

# 3. 등록 (이미 있으면 지우고 다시)
Write-Host '[2] 서비스 등록'
foreach ($s in $services) { Remove-KpiService $s.Name }
$bin = @{
    SolkoKpiCollector = "`"$collectorExe`""
    SolkoKpiWeb       = "`"$webExe`" --node `"$node`" --root `"$root`""
}
foreach ($s in $services) {
    New-Service -Name $s.Name -DisplayName $s.Display -Description $s.Desc -BinaryPathName $bin[$s.Name] -StartupType Automatic | Out-Null
    sc.exe config $s.Name start= delayed-auto | Out-Null
    sc.exe failure $s.Name reset= 86400 actions= restart/60000/restart/60000/restart/300000 | Out-Null
    Write-Host "  등록: $($s.Name) ($($s.Display))"
}

# 4. 시작과 확인
Write-Host '[3] 시작'
foreach ($s in $services) {
    try { Start-Service -Name $s.Name -ErrorAction Stop; Write-Host "  시작: $($s.Name)" }
    catch { Write-Host "  시작 실패: $($s.Name) - 이벤트 뷰어 > Windows 로그 > 응용 프로그램에서 원인을 확인하세요." -ForegroundColor Red }
}
Start-Sleep -Seconds 15
Get-Service -Name ($services | ForEach-Object { $_.Name }) | Format-Table Name, DisplayName, Status -AutoSize | Out-Host
try {
    $h = Invoke-RestMethod -Uri "http://localhost:$port/api/health" -TimeoutSec 10
    Write-Host "  웹 서버 응답: $($h | ConvertTo-Json -Compress)"
} catch { Write-Host "  웹 서버 응답 없음: $($_.Exception.Message) - data\server.log 를 확인하세요." -ForegroundColor Yellow }
$log = Join-Path $root 'data\collector.log'
if (Test-Path $log) { Write-Host '  수집 기록 (마지막 3줄)'; Get-Content $log -Tail 3 -Encoding UTF8 | ForEach-Object { "    $_" } }
Write-Host "완료: http://localhost:$port"
Wait-End $PauseAtEnd
