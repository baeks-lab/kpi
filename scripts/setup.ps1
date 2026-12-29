<#
  SOLKO KPI Dashboard - 설치 (빌드와 점검) (2-8)

  압축을 푼 폴더에서 실행합니다. 관리자 권한은 필요 없습니다.
    cd C:\SOLKO\solko-kpi-dashboard
    1-설치.bat              (= powershell -ExecutionPolicy Bypass -File scripts\setup.ps1)
    1-설치.bat /notest      (= ... -SkipTests, 테스트 생략)

  하는 일
    1. 필요한 프로그램 확인 (Node.js 24 이상, .NET SDK 8, SOLIDWORKS PDM 클라이언트 - 설치 경로는 자동으로 찾음)
    2. 화면·서버 빌드 (npm ci, npm run build)
    3. 수집기·웹 실행기 빌드 (dotnet build, Release)
    4. 자동 테스트와 수집기 자체 점검
  끝나면 서비스 등록(2-서비스등록.bat)으로 넘어갑니다.

  참고: 이 PC 의 NODE_ENV 가 production 이어도 빌드 도구를 설치하도록 --include=dev 를 씁니다.
        PC 설정(NODE_ENV, 실행 정책)은 바꾸지 않습니다.
#>
param([switch]$SkipTests)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'; $env:DOTNET_NOLOGO = '1'

function Step($t) { Write-Host ''; Write-Host $t -ForegroundColor Cyan }
function Fail($t) { Write-Host "실패: $t" -ForegroundColor Red; exit 1 }

Step '[1] 필요한 프로그램 확인'
$node = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $node) { Fail 'Node.js 가 없습니다. https://nodejs.org 에서 LTS(24 이상)를 설치하세요.' }
$nv = (node -v).TrimStart('v'); $major = [int]($nv.Split('.')[0])
if ($major -lt 24) { Fail "Node.js $nv 입니다. 24 이상이 필요합니다." }
Write-Host "  Node.js $nv"
$sdk = (dotnet --list-sdks 2>$null) | Where-Object { $_ -match '^8\.' }
if (-not $sdk) { Fail '.NET SDK 8 이 없습니다. https://dotnet.microsoft.com/download/dotnet/8.0 에서 SDK(x64)를 설치하세요.' }
Write-Host "  .NET SDK $(($sdk | Select-Object -Last 1).Split(' ')[0])"
. (Join-Path $PSScriptRoot '_common.ps1')
$interop = Find-PdmInterop
if (-not $interop) {
    Fail ('SOLIDWORKS PDM 클라이언트(EPDM.Interop.epdm.dll)를 찾지 못했습니다. PDM 클라이언트를 설치하세요. ' +
          '다른 위치에 있으면 set PdmInteropPath=<dll 전체 경로> 를 실행한 뒤 같은 창에서 다시 설치하세요.')
}
Write-Host "  SOLIDWORKS PDM 클라이언트: $interop"
if (-not (Test-Path (Join-Path $root 'config\settings.json'))) { Fail 'config\settings.json 이 없습니다.' }

Step '[2] 화면·서버 빌드'
npm.cmd ci --include=dev --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { Fail 'npm ci' }
npm.cmd run build
if ($LASTEXITCODE -ne 0) { Fail 'npm run build' }

Step '[3] 수집기·웹 실행기 빌드'
foreach ($p in 'collector\SolkoKpi.Collector', 'collector\SolkoKpi.WebHost') {
    $svc = Get-Service SolkoKpi* -ErrorAction SilentlyContinue | Where-Object Status -eq 'Running'
    dotnet build $p -c Release --nologo -v q "-p:PdmInteropPath=$interop"
    if ($LASTEXITCODE -ne 0) {
        if ($svc) { Fail "$p 빌드 실패. 서비스가 실행 중이면 먼저 멈추세요 (실행 중인 파일은 덮어쓸 수 없음)." }
        Fail "$p 빌드 실패"
    }
    Write-Host "  빌드: $p"
}

Step '[4] 점검'
if (-not $SkipTests) {
    npm.cmd test
    if ($LASTEXITCODE -ne 0) { Fail '자동 테스트' }
}
& (Join-Path $root 'collector\SolkoKpi.Collector\bin\Release\net8.0-windows\SolkoKpi.Collector.exe') self-test
if ($LASTEXITCODE -ne 0) { Fail '수집기 자체 점검' }

Write-Host ''
Write-Host '설치(빌드)가 끝났습니다. 다음 순서로 진행하세요 (docs\09-설치안내.md).' -ForegroundColor Green
Write-Host '  1. config\settings.json 에서 Vault 이름, 로그인 허용 그룹, 관리자 계정, DB 서버를 이 서버에 맞게 수정'
Write-Host '  2. 2-서비스등록.bat 실행 (관리자 권한 확인 창에서 [예])'
Write-Host '  3. 브라우저에서 http://localhost:<포트> 접속 → 관리자 계정으로 로그인'
Write-Host '  4. 설정 화면에서 수집기 PDM 계정·비밀번호 저장 → 연결 테스트 → 지금 수집'
