// PDM Vault에서 KPI 데이터를 읽는다 (읽기 전용). 해석·계산은 하지 않는다 — packages/core 가 한다.
// 근거: docs/01-개발기준.md 5절, docs/05-테스트데이터-기대값.md 2절(리비전 규칙 B), docs/06-API-연결검증.md
using System.Diagnostics;
using System.Globalization;
using EPDM.Interop.epdm;

namespace SolkoKpi.Collector;

public sealed class PdmCollector
{
    private readonly AppSettings _s;
    private readonly Action<string> _log;
    private IEdmVault5 _vault = null!;
    private Dictionary<string, string> _varNames = new(StringComparer.OrdinalIgnoreCase); // 소문자 무시 → 실제 이름

    public PdmCollector(AppSettings settings, Action<string> log)
    {
        _s = settings;
        _log = log;
    }

    /// <summary>Vault 로그인. 설정에 계정이 있으면 그 계정, 없으면 현재 Windows 사용자의 PDM 로그인(개발용).</summary>
    public IEdmVault5 Login()
    {
        var type = Type.GetTypeFromProgID("ConisioLib.EdmVault") ?? throw new InvalidOperationException("PDM 클라이언트가 설치되어 있지 않습니다 (ConisioLib.EdmVault)");
        _vault = (IEdmVault5)Activator.CreateInstance(type)!;
        if (string.IsNullOrWhiteSpace(_s.Pdm.User))
        {
            _vault.LoginAuto(_s.Pdm.Vault, 0);
            _log($"Vault {_s.Pdm.Vault} 로그인 (현재 Windows 사용자의 PDM 로그인)");
        }
        else
        {
            var pwd = Secrets.Decrypt(_s.Pdm.Password, Secrets.LoadOrCreateKey(_s.DataPath));
            _vault.Login(_s.Pdm.User, pwd, _s.Pdm.Vault);
            _log($"Vault {_s.Pdm.Vault} 로그인 (계정 {_s.Pdm.User})");
        }
        if (!_vault.IsLoggedIn) throw new InvalidOperationException($"Vault {_s.Pdm.Vault} 로그인 실패");
        return _vault;
    }

    public CollectResult Collect()
    {
        var sw = Stopwatch.StartNew();
        var result = new CollectResult { Vault = _s.Pdm.Vault };
        LoadVariableNames(result.Warnings);

        // 카드 목록: 설정 파일 (2026.12.23 결정 — PDM API로는 읽을 수 없음)
        result.CardList = new CardList { Source = "file", Items = _s.CardList.Select(c => c).ToList() };
        var extensions = ParseExtensions(_s.CardList.FirstOrDefault(c => c.Key == "KPI2")?.Extensions);

        // 1) 전체 폴더를 돌며 KPI = 1 폴더 찾기
        var kpiFolders = new List<IEdmFolder5>();
        var queue = new Queue<IEdmFolder5>();
        queue.Enqueue(_vault.RootFolder);
        var visited = 0;
        while (queue.Count > 0)
        {
            var f = queue.Dequeue();
            visited++;
            if (ReadVar(f, _s.Variables.Kpi)?.Trim() == "1") kpiFolders.Add(f);
            var p = f.GetFirstSubFolderPosition();
            while (!p.IsNull) queue.Enqueue(f.GetNextSubFolder(p));
        }

        // 2) 상위 KPI 폴더 판별 (경로 기준, 가장 가까운 상위)
        var byPath = kpiFolders.ToDictionary(f => VaultPath(f), f => f, StringComparer.OrdinalIgnoreCase);
        int? ParentKpi(string path)
        {
            for (var p = ParentPath(path); p != null; p = ParentPath(p))
                if (byPath.TryGetValue(p, out var parent)) return parent.ID;
            return null;
        }

        // 3) 폴더별 카드 값과 (최상위만) 파일
        var fileCount = 0;
        foreach (var f in kpiFolders.OrderBy(VaultPath, StringComparer.OrdinalIgnoreCase))
        {
            var path = VaultPath(f);
            var nested = ParentKpi(path);
            var folder = new CollectedFolder
            {
                FolderId = f.ID,
                Path = path,
                Name = f.Name,
                NestedUnder = nested,
                Variables = new FolderVariables
                {
                    ProjectNo = ReadVar(f, _s.Variables.ProjectNo),
                    ProjectName = ReadVar(f, _s.Variables.ProjectName),
                    StartDate = ReadVar(f, _s.Variables.StartDate),
                    FinishDate = ReadVar(f, _s.Variables.FinishDate),
                    TargetDate = ReadVar(f, _s.Variables.TargetDate),
                    Cost = ReadVar(f, _s.Variables.Cost),
                },
            };
            if (nested == null)
            {
                folder.Files = CollectFiles(f, extensions);
                fileCount += folder.Files.Count;
            }
            result.Folders.Add(folder);
        }

        sw.Stop();
        result.DurationMs = sw.ElapsedMilliseconds;
        result.CollectedAt = DateTimeOffset.Now.ToString("yyyy-MM-dd'T'HH:mm:sszzz", CultureInfo.InvariantCulture);
        _log($"수집 완료: 폴더 {visited}개 조회, KPI 폴더 {kpiFolders.Count}개, 대상 파일 {fileCount}개, {sw.ElapsedMilliseconds}ms");
        return result;
    }

    /// <summary>로그인 허용 그룹(설정 pdm.loginGroup)의 구성원 — 대시보드 로그인 확인용 (2-5)</summary>
    public GroupMembers ReadLoginGroup()
    {
        var gm = new GroupMembers
        {
            Group = _s.Pdm.LoginGroup,
            At = DateTimeOffset.Now.ToString("yyyy-MM-dd'T'HH:mm:sszzz", CultureInfo.InvariantCulture),
        };
        var um = (IEdmUserMgr5)_vault;
        var gp = um.GetFirstUserGroupPosition();
        while (!gp.IsNull)
        {
            var g = um.GetNextUserGroup(gp);
            if (!string.Equals(g.Name, _s.Pdm.LoginGroup, StringComparison.OrdinalIgnoreCase)) continue;
            var mp = g.GetFirstUserPosition();
            while (!mp.IsNull)
            {
                var u = g.GetNextUser(mp);
                string? full = null;
                try { full = (u as IEdmUser6)?.FullName; } catch { /* 이름 없음 */ }
                gm.Members.Add(new GroupMember { User = u.Name, FullName = string.IsNullOrWhiteSpace(full) ? null : full });
            }
            gm.Found = true;
            break;
        }
        if (!gm.Found) _log($"경고: Vault에 '{_s.Pdm.LoginGroup}' 그룹이 없습니다 — 아무도 로그인할 수 없습니다");
        return gm;
    }

    // ───────── 내부 ─────────

    private void LoadVariableNames(List<string> warnings)
    {
        _varNames = new(StringComparer.OrdinalIgnoreCase);
        var vm = (IEdmVariableMgr5)_vault;
        var pos = vm.GetFirstVariablePosition();
        while (!pos.IsNull)
        {
            var v = vm.GetNextVariable(pos);
            _varNames.TryAdd(v.Name, v.Name);
        }
        var v1 = _s.Variables;
        foreach (var name in new[] { v1.Kpi, v1.ProjectNo, v1.ProjectName, v1.StartDate, v1.FinishDate, v1.TargetDate, v1.Cost })
            if (!_varNames.ContainsKey(name)) warnings.Add($"Vault에 변수 '{name}'이(가) 없습니다 (settings.json variables 확인)");
    }

    /// <summary>폴더 카드 값을 문자열 그대로 읽는다. 날짜는 YYYY-MM-DD. 비어 있으면 null.</summary>
    private string? ReadVar(IEdmFolder5 folder, string name)
    {
        if (!_varNames.TryGetValue(name, out var real)) return null;
        var ev = (IEdmEnumeratorVariable5)folder;
        if (!ev.GetVar(real, "", out object value) || value == null) return null;
        var text = value switch
        {
            DateTime d => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            IFormattable n => n.ToString(null, CultureInfo.InvariantCulture),
            _ => Convert.ToString(value, CultureInfo.InvariantCulture),
        };
        return string.IsNullOrWhiteSpace(text) ? null : text;
    }

    /// <summary>하위 폴더 전체의 대상 파일과 승인 리비전 (규칙 B). 확장자 목록이 비면 모든 파일.</summary>
    private List<CollectedFile> CollectFiles(IEdmFolder5 top, HashSet<string> extensions)
    {
        var files = new List<CollectedFile>();
        var queue = new Queue<IEdmFolder5>();
        queue.Enqueue(top);
        while (queue.Count > 0)
        {
            var f = queue.Dequeue();
            var pos = f.GetFirstFilePosition();
            while (!pos.IsNull)
            {
                var file = f.GetNextFile(pos);
                var ext = Path.GetExtension(file.Name).TrimStart('.').ToLowerInvariant();
                if (extensions.Count > 0 && !extensions.Contains(ext)) continue;
                files.Add(new CollectedFile
                {
                    FileId = file.ID,
                    Name = file.Name,
                    FolderPath = VaultPath(f),
                    Revisions = RevisionsRuleB(file),
                });
            }
            var sp = f.GetFirstSubFolderPosition();
            while (!sp.IsNull) queue.Enqueue(f.GetNextSubFolder(sp));
        }
        return files;
    }

    /// <summary>
    /// 리비전 규칙 B (2026.12.23 확정): 버전 순으로 정렬해 이름 있는 리비전만, 같은 이름은 처음 1번.
    /// 이름 있는 리비전이 없으면 빈 목록 = 미승인.
    /// </summary>
    public static List<string> RuleB(IEnumerable<(int Version, string Name)> revisions) =>
        revisions.OrderBy(r => r.Version)
                 .Select(r => (r.Name ?? "").Trim())
                 .Where(n => n.Length > 0)
                 .Distinct(StringComparer.Ordinal)
                 .ToList();

    private static List<string> RevisionsRuleB(IEdmFile5 file)
    {
        var list = new List<(int, string)>();
        var en = (IEdmEnumeratorVersion5)file;
        var p = en.GetFirstRevisionPosition();
        while (!p.IsNull)
        {
            var r = en.GetNextRevision(p);
            list.Add((r.VersionNo, r.Name));
        }
        return RuleB(list);
    }

    /// <summary>확장자 해석 (core parseExtensions 와 같은 규칙): 쉼표 구분, 공백·앞 점 제거, 소문자</summary>
    public static HashSet<string> ParseExtensions(string? raw)
    {
        var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (raw == null) return set;
        foreach (var part in raw.Split(','))
        {
            var e = new string(part.Where(c => !char.IsWhiteSpace(c)).ToArray()).TrimStart('.').ToLowerInvariant();
            if (e.Length > 0) set.Add(e);
        }
        return set;
    }

    private string VaultPath(IEdmFolder5 f)
    {
        var root = _vault.RootFolderPath.TrimEnd('\\');
        var p = f.LocalPath.TrimEnd('\\');
        var rel = p.Length > root.Length ? p[root.Length..] : "";
        return rel.Length == 0 ? "\\" : rel;
    }

    private static string? ParentPath(string path)
    {
        var i = path.LastIndexOf('\\');
        return i <= 0 ? null : path[..i];
    }
}
