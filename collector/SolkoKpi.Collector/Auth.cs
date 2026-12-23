// 대시보드 로그인 확인과 연결 테스트 — 서버(Node)가 이 실행 파일을 짧게 실행해서 쓴다 (2-5).
//   verify          표준 입력 {"user","password"} → 그 계정으로 Vault 로그인, KPI 그룹 소속 확인
//   test-connection 설정의 Vault(수집기 계정)와 DB에 접속되는지 확인
// 매 요청이 별도 프로세스라서 수집기 본체의 로그인 세션과 섞이지 않는다.
using System.Runtime.InteropServices;
using System.Text.Json.Serialization;
using EPDM.Interop.epdm;
using Microsoft.Data.SqlClient;

namespace SolkoKpi.Collector;

public sealed class VerifyRequest
{
    [JsonPropertyName("user")] public string User { get; set; } = "";
    [JsonPropertyName("password")] public string Password { get; set; } = "";
}

public sealed class VerifyResult
{
    /// <summary>ok | bad_credentials | not_in_group | group_unknown | error</summary>
    [JsonPropertyName("result")] public string Result { get; set; } = "error";
    [JsonPropertyName("user")] public string? User { get; set; }
    [JsonPropertyName("fullName")] public string? FullName { get; set; }
    [JsonPropertyName("groups")] public List<string> Groups { get; set; } = new();
    [JsonPropertyName("message")] public string? Message { get; set; }
}

public sealed class ConnectionResult
{
    [JsonPropertyName("pdm")] public CheckResult Pdm { get; set; } = new();
    [JsonPropertyName("database")] public CheckResult Database { get; set; } = new();
}

public sealed class CheckResult
{
    [JsonPropertyName("ok")] public bool Ok { get; set; }
    [JsonPropertyName("message")] public string Message { get; set; } = "";
}

public static class Auth
{
    public static VerifyResult Verify(AppSettings s, VerifyRequest req)
    {
        if (string.IsNullOrWhiteSpace(req.User) || string.IsNullOrEmpty(req.Password))
            return new VerifyResult { Result = "bad_credentials", Message = "계정과 비밀번호를 입력하세요" };

        var vault = NewVault();
        try
        {
            vault.Login(req.User.Trim(), req.Password, s.Pdm.Vault);
        }
        catch (COMException e)
        {
            return new VerifyResult { Result = "bad_credentials", Message = $"PDM 로그인 실패 (0x{e.ErrorCode:X8})" };
        }
        if (!vault.IsLoggedIn) return new VerifyResult { Result = "bad_credentials", Message = "PDM 로그인 실패" };

        var r = new VerifyResult { User = req.User.Trim() };
        try
        {
            var me = ((IEdmUserMgr5)vault).GetLoggedInUser();
            r.User = me.Name;
            try { r.FullName = (me as IEdmUser6)?.FullName; } catch { /* 이름 없음 */ }
            object[] groups = [];
            ((IEdmUser8)me).GetGroupMemberships(out groups);
            r.Groups = groups.OfType<IEdmUserGroup5>().Select(g => g.Name).ToList();
            r.Result = r.Groups.Any(g => string.Equals(g, s.Pdm.LoginGroup, StringComparison.OrdinalIgnoreCase)) ? "ok" : "not_in_group";
        }
        catch (Exception e)
        {
            // 비밀번호는 맞았지만 그룹을 읽지 못함 → 서버가 kpi-group.json(수집기가 읽은 구성원)으로 판단
            r.Result = "group_unknown";
            r.Message = $"그룹 소속을 읽지 못함: {e.Message}";
        }
        return r;
    }

    public static ConnectionResult TestConnection(AppSettings s)
    {
        var res = new ConnectionResult();
        try
        {
            var c = new PdmCollector(s, _ => { });
            var v = c.Login();
            res.Pdm = new CheckResult { Ok = true, Message = $"Vault {s.Pdm.Vault} 접속 성공 ({(string.IsNullOrWhiteSpace(s.Pdm.User) ? "현재 Windows 사용자의 PDM 로그인" : $"계정 {s.Pdm.User}")}, 루트 {v.RootFolderPath})" };
        }
        catch (Exception e)
        {
            res.Pdm = new CheckResult { Ok = false, Message = e is COMException ce ? $"PDM 오류 0x{ce.ErrorCode:X8}: {ce.Message}" : e.Message };
        }

        try
        {
            var b = new SqlConnectionStringBuilder
            {
                DataSource = s.Database.Server,
                InitialCatalog = s.Database.Name,
                TrustServerCertificate = true,
                ConnectTimeout = 5,
                ApplicationIntent = ApplicationIntent.ReadOnly,
            };
            if (s.Database.Auth == "sql")
            {
                b.UserID = s.Database.User;
                b.Password = Secrets.Decrypt(s.Database.Password, Secrets.LoadOrCreateKey(s.DataPath));
            }
            else b.IntegratedSecurity = true;
            using var conn = new SqlConnection(b.ConnectionString);
            conn.Open();
            using var cmd = new SqlCommand("SELECT DB_NAME()", conn);
            res.Database = new CheckResult { Ok = true, Message = $"DB {cmd.ExecuteScalar()} 접속 성공 ({(s.Database.Auth == "sql" ? $"SQL 계정 {s.Database.User}" : "Windows 인증")})" };
        }
        catch (Exception e)
        {
            res.Database = new CheckResult { Ok = false, Message = e.Message };
        }
        return res;
    }

    private static IEdmVault5 NewVault() =>
        (IEdmVault5)Activator.CreateInstance(Type.GetTypeFromProgID("ConisioLib.EdmVault")
            ?? throw new InvalidOperationException("PDM 클라이언트가 설치되어 있지 않습니다"))!;
}
