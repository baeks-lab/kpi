<#
  SOLKO KPI Dashboard - 배포 묶음 만들기 (2-8)

    cd C:\Users\HP\source\solko-kpi-dashboard
    배포묶음만들기.bat  (= powershell -ExecutionPolicy Bypass -File scripts\make-package.ps1)

  결과: dist-package\solko-kpi-dashboard-<날짜>.zip
  - 소스와 문서만 담습니다. node_modules, 빌드 결과(bin, obj, dist), data 폴더는 넣지 않습니다.
  - data\secret.key 와 수집 기록은 절대 넣지 않습니다.
  - config\settings.json 의 비밀번호(pdm.password, database.password)는 비워서 넣습니다.
    암호화 키가 서버마다 다르므로, 새 서버에서는 설정 화면에서 비밀번호를 다시 입력합니다.
#>
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$root = Split-Path -Parent $PSScriptRoot
$name = 'solko-kpi-dashboard'
$stamp = Get-Date -Format 'yyyyMMdd'
$stageRoot = Join-Path $env:TEMP "solko-kpi-package-$stamp"
$stage = Join-Path $stageRoot $name
$outDir = Join-Path $root 'dist-package'
$zip = Join-Path $outDir "$name-$stamp.zip"

if (Test-Path $stageRoot) { Remove-Item $stageRoot -Recurse -Force }
New-Item -ItemType Directory -Force $stage, $outDir | Out-Null

Write-Host '[1] 파일 모으기'
robocopy $root $stage /E /NFL /NDL /NJH /NJS /NP `
    /XD node_modules bin obj dist dist-demo dist-package data .vs .vscode .git `
    /XF secret.key *.log *.old *.tmp *.flag *.lock | Out-Null
if ($LASTEXITCODE -ge 8) { throw "파일 복사 실패 (robocopy $LASTEXITCODE)" }
New-Item -ItemType Directory -Force (Join-Path $stage 'data') | Out-Null
Set-Content -Path (Join-Path $stage 'data\.gitkeep') -Value '' -NoNewline

Write-Host '[2] 설정 파일 비밀번호 비우기'
$cfg = Join-Path $stage 'config\settings.json'
node -e "const fs=require('fs');const f=process.argv[1];const s=JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));if(s.pdm)s.pdm.password='';if(s.database)s.database.password='';fs.writeFileSync(f,JSON.stringify(s,null,2)+'\n')" $cfg
if ($LASTEXITCODE -ne 0) { throw '설정 파일을 정리하지 못했습니다' }

# 넣으면 안 되는 파일이 섞이지 않았는지 다시 확인
$bad = Get-ChildItem $stage -Recurse -File | Where-Object { $_.Name -in 'secret.key', 'collect-result.json', 'kpi-group.json' -or $_.FullName -match '\\node_modules\\' }
if ($bad) { throw "넣으면 안 되는 파일이 있습니다: $($bad.FullName -join ', ')" }
$enc = Select-String -Path $cfg -Pattern 'enc:v1:' -Quiet
if ($enc) { throw '설정 파일에 암호화된 비밀번호가 남아 있습니다' }

Write-Host '[3] 압축'
if (Test-Path $zip) { Remove-Item $zip -Force }
tar.exe -a -c -f $zip -C $stageRoot $name
if ($LASTEXITCODE -ne 0) { throw '압축 실패' }
Remove-Item $stageRoot -Recurse -Force

$files = (tar.exe -t -f $zip | Measure-Object).Count
Write-Host ("완료: {0} ({1:N0} KB, 항목 {2}개)" -f $zip, ((Get-Item $zip).Length / 1KB), $files)
Write-Host '새 서버에서는 압축을 풀고 1-설치.bat 을 실행하세요 (docs\09-설치안내.md).'
