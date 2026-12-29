# 배치 파일에서 부르는 스크립트들이 같이 쓰는 함수 (2-8)

# 관리자 권한이 아니면 관리자 권한 창으로 다시 실행하고 지금 창은 끝낸다.
# 다시 연 창은 끝날 때 엔터를 기다린다 (-PauseAtEnd).
function Invoke-AsAdmin([string]$ScriptPath, [hashtable]$BoundParameters) {
    $principal = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
    if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { return }
    $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$ScriptPath`"")
    foreach ($k in $BoundParameters.Keys) {
        $v = $BoundParameters[$k]
        if ($v -is [System.Management.Automation.SwitchParameter]) { if ($v.IsPresent) { $argList += "-$k" } }
        else { $argList += "-$k"; $argList += "`"$v`"" }
    }
    if (-not $BoundParameters.ContainsKey('PauseAtEnd')) { $argList += '-PauseAtEnd' }
    Write-Host '관리자 권한이 필요합니다. 권한 확인 창에서 [예]를 누르면 새 창에서 진행합니다.' -ForegroundColor Yellow
    try { Start-Process powershell.exe -Verb RunAs -ArgumentList $argList | Out-Null }
    catch { Write-Host '관리자 권한을 얻지 못해 취소했습니다.' -ForegroundColor Red }
    exit 0
}

function Wait-End([bool]$PauseAtEnd) {
    if ($PauseAtEnd) { Write-Host ''; Read-Host '엔터를 누르면 창을 닫습니다' | Out-Null }
}

# SOLIDWORKS PDM API 참조 파일(EPDM.Interop.epdm.dll)을 찾는다. 못 찾으면 빈 문자열.
# 설치 경로가 PDM 버전·설치 방식에 따라 다르다 (예: SOLIDWORKS PDM, SOLIDWORKS Corp\SOLIDWORKS PDM).
function Find-PdmInterop {
    $name = 'EPDM.Interop.epdm.dll'
    if ($env:PdmInteropPath -and (Test-Path $env:PdmInteropPath)) { return (Resolve-Path $env:PdmInteropPath).Path }
    $pf = if ($env:ProgramW6432) { $env:ProgramW6432 } else { 'C:\Program Files' }
    $dirs = @("$pf\SOLIDWORKS PDM", "$pf\SOLIDWORKS Corp\SOLIDWORKS PDM")
    # PDM API(ConisioLib.EdmVault)가 등록된 폴더
    try {
        $clsid = (Get-ItemProperty 'Registry::HKEY_CLASSES_ROOT\ConisioLib.EdmVault\CLSID' -ErrorAction Stop).'(default)'
        foreach ($k in 'LocalServer32', 'InprocServer32') {
            $v = (Get-ItemProperty "Registry::HKEY_CLASSES_ROOT\CLSID\$clsid\$k" -ErrorAction SilentlyContinue).'(default)'
            # 예: "C:\...\SOLIDWORKS PDM\ConisioAdmin.exe" /automation → 실행 파일 경로만
            if ($v -match '^\s*"([^"]+)"' -or $v -match '^\s*(.+?\.(exe|dll))') { $dirs += Split-Path -Parent $Matches[1] }
        }
    } catch { }
    foreach ($d in $dirs) { $f = Join-Path $d $name; if (Test-Path $f) { return $f } }
    # 마지막으로 Program Files\SOLIDWORKS* 아래를 찾아본다
    $hit = Get-ChildItem "$pf\SOLIDWORKS*" -Directory -ErrorAction SilentlyContinue |
        ForEach-Object { Get-ChildItem $_.FullName -Filter $name -Recurse -Depth 3 -ErrorAction SilentlyContinue } |
        Select-Object -First 1
    if ($hit) { return $hit.FullName }
    return ''
}
