// 2-2 Vault 현황 조회 — 읽기 전용 (체크아웃·쓰기 없음)
//   dotnet run -c Release -- [Vault 이름] [최대 폴더 수]
// 1) Vault에 정의된 변수 이름  2) 폴더 데이터 카드 KPI 값이 있는 폴더와 그 카드 값
// 3) KPI 폴더 아래 파일의 확장자 분포와 리비전 이력 (일부)
using EPDM.Interop.epdm;

Console.OutputEncoding = System.Text.Encoding.UTF8;
var vaultName = args.Length > 0 ? args[0] : "PDM_DEMO";
var maxFolders = args.Length > 1 ? int.Parse(args[1]) : 5000;
string[] cardVars = { "KPI", "Project number", "Project Name", "Start Date", "Finish Date", "Target Date", "Cost" };

var vault = (IEdmVault5)Activator.CreateInstance(Type.GetTypeFromProgID("ConisioLib.EdmVault")!)!;
vault.LoginAuto(vaultName, 0);
if (!vault.IsLoggedIn) { Console.WriteLine("로그인 실패"); return 2; }

// ── dump 모드: dotnet run -- PDM_DEMO 0 dump <폴더ID> → 하위 모든 파일의 리비전 이력 (탭 구분) ──
if (args.Length > 3 && args[2] == "dump")
{
    var top = (IEdmFolder5)vault.GetObject(EdmObjectType.EdmObject_Folder, int.Parse(args[3]));
    var dq = new Queue<IEdmFolder5>(); dq.Enqueue(top);
    Console.WriteLine("folder\tfile\text\tcurrentRev\tversion\tstate\trevisions");
    while (dq.Count > 0)
    {
        var f = dq.Dequeue();
        var pos = f.GetFirstFilePosition();
        while (!pos.IsNull)
        {
            var file = f.GetNextFile(pos);
            var revs = new List<string>();
            var en = (IEdmEnumeratorVersion5)file;
            var rp = en.GetFirstRevisionPosition();
            while (!rp.IsNull) { var r = en.GetNextRevision(rp); revs.Add($"[{r.Name}]v{r.VersionNo}"); }
            Console.WriteLine($"{f.LocalPath.Replace(vault.RootFolderPath, "")}\t{file.Name}\t{Path.GetExtension(file.Name).TrimStart('.').ToLowerInvariant()}\t{file.CurrentRevision}\t{file.CurrentVersion}\t{file.CurrentState?.Name}\t{string.Join(" ", revs)}");
        }
        var sp = f.GetFirstSubFolderPosition();
        while (!sp.IsNull) dq.Enqueue(f.GetNextSubFolder(sp));
    }
    return 0;
}

// ── 1) 변수 목록 ──
var allVars = new List<string>();
var vm = (IEdmVariableMgr5)vault;
var vp = vm.GetFirstVariablePosition();
while (!vp.IsNull) allVars.Add(vm.GetNextVariable(vp).Name);
Console.WriteLine($"[변수] {allVars.Count}개");
foreach (var want in cardVars)
{
    var hit = allVars.FirstOrDefault(v => string.Equals(v, want, StringComparison.OrdinalIgnoreCase));
    Console.WriteLine($"  {want,-15} → {(hit == null ? "없음" : $"있음 (실제 이름: \"{hit}\")")}");
}
var similar = allVars.Where(v => v.Contains("date", StringComparison.OrdinalIgnoreCase) || v.Contains("cost", StringComparison.OrdinalIgnoreCase)
    || v.Contains("project", StringComparison.OrdinalIgnoreCase) || v.Contains("kpi", StringComparison.OrdinalIgnoreCase) || v.Contains("프로젝트") || v.Contains("일")).Take(30);
Console.WriteLine($"  관련 있어 보이는 변수: {string.Join(", ", similar)}");

// ── 2) 폴더 순회, 폴더 카드 값 읽기 ──
string? ReadVar(IEdmFolder5 f, string name)
{
    var real = allVars.FirstOrDefault(v => string.Equals(v, name, StringComparison.OrdinalIgnoreCase));
    if (real == null) return null;
    try
    {
        var ev = (IEdmEnumeratorVariable5)f;
        return ev.GetVar(real, "", out object val) && val != null ? Convert.ToString(val) : null;
    }
    catch (InvalidCastException) { return "(폴더 카드 읽기 방식 확인 필요)"; }
}

var kpiFolders = new List<IEdmFolder5>();
int visited = 0, withAnyCard = 0;
var queue = new Queue<IEdmFolder5>();
queue.Enqueue(vault.RootFolder);
while (queue.Count > 0 && visited < maxFolders)
{
    var f = queue.Dequeue();
    visited++;
    var kpi = ReadVar(f, "KPI");
    var start = ReadVar(f, "Start Date");
    if (!string.IsNullOrWhiteSpace(kpi) || !string.IsNullOrWhiteSpace(start)) withAnyCard++;
    if (!string.IsNullOrWhiteSpace(kpi) && kpi.Trim() != "0") kpiFolders.Add(f);
    var p = f.GetFirstSubFolderPosition();
    while (!p.IsNull) queue.Enqueue(f.GetNextSubFolder(p));
}
Console.WriteLine($"\n[폴더] 조회 {visited}개{(queue.Count > 0 ? $" (상한 {maxFolders}에서 멈춤)" : "")}, KPI 또는 시작일 값이 있는 폴더 {withAnyCard}개, KPI 체크 폴더 {kpiFolders.Count}개");
foreach (var f in kpiFolders.Take(30))
{
    Console.WriteLine($"  [{f.ID}] {f.LocalPath.Replace(vault.RootFolderPath, "")}");
    foreach (var n in cardVars) Console.WriteLine($"      {n,-15} = {ReadVar(f, n) ?? "(빈 값)"}");
}

// ── 3) KPI 폴더(없으면 PROJECT 폴더) 아래 파일: 확장자 분포, 리비전 이력 ──
var sampleRoots = kpiFolders.Count > 0 ? kpiFolders.Take(3).ToList()
    : new List<IEdmFolder5> { vault.GetFolderFromPath(Path.Combine(vault.RootFolderPath, "PROJECT")) };
foreach (var root in sampleRoots.Where(r => r != null))
{
    var ext = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
    var shown = 0;
    Console.WriteLine($"\n[파일] {root.LocalPath.Replace(vault.RootFolderPath, "")} 하위");
    var fq = new Queue<IEdmFolder5>(); fq.Enqueue(root);
    int nfiles = 0;
    while (fq.Count > 0 && nfiles < 3000)
    {
        var f = fq.Dequeue();
        var pos = f.GetFirstFilePosition();
        while (!pos.IsNull)
        {
            var file = f.GetNextFile(pos); nfiles++;
            var e = Path.GetExtension(file.Name).TrimStart('.').ToLowerInvariant();
            ext[e] = ext.GetValueOrDefault(e) + 1;
            if (shown < 12 && (e == "slddrw" || e == "dwg"))
            {
                var revs = new List<string>();
                var en = (IEdmEnumeratorVersion5)file;
                var rp = en.GetFirstRevisionPosition();
                while (!rp.IsNull) { var r = en.GetNextRevision(rp); revs.Add($"{r.Name}(v{r.VersionNo})"); }
                Console.WriteLine($"  {file.Name,-40} 현재 리비전 '{file.CurrentRevision}', 버전 {file.CurrentVersion}, 상태 '{file.CurrentState?.Name}', 리비전 이력 [{string.Join(", ", revs)}]");
                shown++;
            }
        }
        var sp = f.GetFirstSubFolderPosition();
        while (!sp.IsNull) fq.Enqueue(f.GetNextSubFolder(sp));
    }
    Console.WriteLine($"  파일 {nfiles}개, 확장자: {string.Join(", ", ext.OrderByDescending(kv => kv.Value).Take(12).Select(kv => $"{kv.Key}={kv.Value}"))}");
}
return 0;
