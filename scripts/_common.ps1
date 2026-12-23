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
