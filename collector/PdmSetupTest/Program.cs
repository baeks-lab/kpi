// 2-2 테스트 폴더 생성 (docs/05-테스트데이터-기대값.md 3절)
//   dotnet run -c Release -- [Vault 이름]                       테스트 폴더 만들기·원래 값으로 돌리기
//   dotnet run -c Release -- PDM_DEMO set KPI_TEST_01 Cost 500,000   테스트 폴더 값 하나 바꾸기 (2-6)
// - \PROJECT\KPI_TEST 와 그 아래 KPI_TEST_01~06 만 만들거나(이미 있으면 그대로 사용) 폴더 카드 값을 쓴다.
// - 그 밖의 폴더·파일은 읽지도 쓰지도 않는다. 여러 번 실행해도 결과는 같다.
// - 쓴 뒤 다시 읽어서 값이 맞는지 확인한다.
using EPDM.Interop.epdm;

Console.OutputEncoding = System.Text.Encoding.UTF8;
var vaultName = args.Length > 0 ? args[0] : "PDM_DEMO";
var vault = (IEdmVault5)Activator.CreateInstance(Type.GetTypeFromProgID("ConisioLib.EdmVault")!)!;
vault.LoginAuto(vaultName, 0);
if (!vault.IsLoggedIn) { Console.WriteLine("로그인 실패"); return 2; }

// 폴더, KPI, Project number, Project Name, Start Date, Finish Date, Target Date, Cost (null = 비움)
var plan = new (string Folder, int Kpi, string No, string Name, string? Start, string? Finish, string? Due, string? Cost)[]
{
    ("KPI_TEST_01", 1, "KPI-T01", "정상·개선전=개선후",     "2026-03-02", "2026-05-30", "2026-06-05", "450,000"),
    ("KPI_TEST_02", 1, "KPI-T02", "진행 중",                "2026-10-05", null,         "2026-12-31", "1,000,000원"),
    ("KPI_TEST_03", 1, "KPI-T03", "납기 지연·만원 입력",    "2026-04-01", "2026-07-15", "2026-07-10", "50만원"),
    ("KPI_TEST_04", 1, "KPI-T04", "작년 시작",              "2025-11-20", "2026-01-10", "2026-01-20", "300000"),
    ("KPI_TEST_05", 0, "KPI-T05", "KPI 미체크",             "2026-05-01", "2026-05-10", "2026-05-20", "100000"),
    ("KPI_TEST_06", 1, "KPI-T06", "납기일=시작일·비용 없음", "2026-08-03", "2026-08-20", "2026-08-03", null),
};

IEdmFolder5 Child(IEdmFolder5 parent, string name)
{
    var path = Path.Combine(parent.LocalPath, name);
    var existing = vault.GetFolderFromPath(path);
    if (existing != null) { Console.WriteLine($"  있음: {path.Replace(vault.RootFolderPath, "")} (ID {existing.ID})"); return existing; }
    var created = parent.AddFolder(0, name, null); // 권한·카드는 상위 폴더에서 상속
    Console.WriteLine($"  생성: {path.Replace(vault.RootFolderPath, "")} (ID {created.ID})");
    return created;
}

var project = vault.GetFolderFromPath(Path.Combine(vault.RootFolderPath, "PROJECT")) ?? throw new Exception("\\PROJECT 폴더 없음");

// ── set 모드 (2-6 변경 반영 확인): dotnet run -- PDM_DEMO set KPI_TEST_01 Cost "500,000"
//    \PROJECT\KPI_TEST 아래 폴더의 카드 값 하나만 바꾼다. 원래대로 돌릴 때는 인자 없이 다시 실행.
if (args.Length >= 5 && args[1] == "set")
{
    var (folderName, varName, newValue) = (args[2], args[3], args[4]);
    if (!folderName.StartsWith("KPI_TEST_", StringComparison.OrdinalIgnoreCase)) { Console.WriteLine("KPI_TEST_ 폴더만 바꿀 수 있습니다"); return 2; }
    var target = vault.GetFolderFromPath(Path.Combine(project.LocalPath, "KPI_TEST", folderName));
    if (target == null) { Console.WriteLine($"폴더 없음: {folderName}"); return 2; }
    var tv = (IEdmEnumeratorVariable5)target;
    tv.GetVar(varName, "", out object before);
    object nv = newValue;
    tv.SetVar(varName, "", ref nv, true);
    tv.Flush();
    tv.GetVar(varName, "", out object after);
    Console.WriteLine($"{folderName}.{varName}: {before} → {after}");
    return Convert.ToString(after) == newValue ? 0 : 3;
}
Console.WriteLine("[1] 폴더");
var testRoot = Child(project, "KPI_TEST");

Console.WriteLine("[2] 폴더 카드 값 쓰기와 확인");
int bad = 0;
foreach (var p in plan)
{
    var f = Child(testRoot, p.Folder);
    var ev = (IEdmEnumeratorVariable5)f;
    var values = new (string Var, object Value)[]
    {
        ("KPI", p.Kpi), ("Project number", p.No), ("Project Name", p.Name),
        ("Start Date", (object?)p.Start ?? ""), ("Finish Date", (object?)p.Finish ?? ""),
        ("Target Date", (object?)p.Due ?? ""), ("Cost", (object?)p.Cost ?? ""),
    };
    foreach (var (v, val) in values) { object o = val; ev.SetVar(v, "", ref o, true); }
    ev.Flush();

    // 다시 읽어서 확인 (날짜는 앞 10자리 YYYY-MM-DD 비교)
    var check = new List<string>();
    foreach (var (v, val) in values)
    {
        ev.GetVar(v, "", out object got);
        var g = Convert.ToString(got) ?? "";
        var want = Convert.ToString(val) ?? "";
        var ok = v.EndsWith("Date") ? (g.Length >= 10 ? g[..10] : g) == want || (want == "" && g == "") : g == want;
        if (!ok) bad++;
        check.Add($"{v}={(g == "" ? "(빈 값)" : g)}{(ok ? "" : $" ≠ 기대 {want}")}");
    }
    Console.WriteLine($"      {string.Join(" | ", check)}");
}
Console.WriteLine(bad == 0 ? "완료: 모든 값이 기대대로 저장됨" : $"확인 필요: 기대와 다른 값 {bad}개");
return bad == 0 ? 0 : 3;
