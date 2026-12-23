// 설정 파일(config/settings.json) — schema/settings.schema.json, packages/core/src/types.ts 의 Settings 와 맞춘다.
using System.Text.Json;
using System.Text.Json.Serialization;

namespace SolkoKpi.Collector;

public sealed class AppSettings
{
    public int RefreshMinutes { get; set; } = 10;
    public string DataDir { get; set; } = "../data";
    public PdmSettings Pdm { get; set; } = new();
    public DatabaseSettings Database { get; set; } = new();
    public VariableNames Variables { get; set; } = new();
    public List<CardListItem> CardList { get; set; } = new();

    // 읽은 위치 (경로 계산용)
    [JsonIgnore] public string ConfigDir { get; private set; } = "";
    [JsonIgnore] public string DataPath => Path.GetFullPath(Path.Combine(ConfigDir, DataDir));

    private static readonly JsonSerializerOptions Options = new()
    {
        PropertyNameCaseInsensitive = true,
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true,
    };

    public static AppSettings Load(string configDir)
    {
        var file = Path.Combine(configDir, "settings.json");
        var s = JsonSerializer.Deserialize<AppSettings>(File.ReadAllText(file), Options)
                ?? throw new InvalidDataException($"설정 파일을 읽을 수 없습니다: {file}");
        if (s.RefreshMinutes is not (10 or 30 or 60))
            throw new InvalidDataException($"refreshMinutes는 10, 30, 60 중 하나여야 합니다 (현재 {s.RefreshMinutes})");
        if (string.IsNullOrWhiteSpace(s.Pdm.Vault)) throw new InvalidDataException("pdm.vault가 비어 있습니다");
        s.ConfigDir = Path.GetFullPath(configDir);
        return s;
    }

    /// <summary>설정 폴더 찾기: --config 인자 → KPI_CONFIG_DIR → 실행 파일 위쪽 폴더의 config/settings.json</summary>
    public static string FindConfigDir(string[] args)
    {
        var i = Array.IndexOf(args, "--config");
        if (i >= 0 && i + 1 < args.Length) return Path.GetFullPath(args[i + 1]);
        var env = Environment.GetEnvironmentVariable("KPI_CONFIG_DIR");
        if (!string.IsNullOrWhiteSpace(env)) return Path.GetFullPath(env);
        for (var d = new DirectoryInfo(AppContext.BaseDirectory); d != null; d = d.Parent)
        {
            var c = Path.Combine(d.FullName, "config", "settings.json");
            if (File.Exists(c)) return Path.GetDirectoryName(c)!;
        }
        throw new FileNotFoundException("config/settings.json 을 찾을 수 없습니다. --config <폴더> 로 지정하세요.");
    }
}

public sealed class PdmSettings
{
    public string Vault { get; set; } = "";
    public string User { get; set; } = "";
    public string Password { get; set; } = "";
    public string LoginGroup { get; set; } = "KPI";
    public List<string> Admins { get; set; } = new();
}

public sealed class DatabaseSettings
{
    public string Server { get; set; } = "";
    public string Name { get; set; } = "";
    public string Auth { get; set; } = "windows";
    public string User { get; set; } = "";
    public string Password { get; set; } = "";
}

public sealed class VariableNames
{
    public string Kpi { get; set; } = "KPI";
    public string ProjectNo { get; set; } = "Project number";
    public string ProjectName { get; set; } = "Project Name";
    public string StartDate { get; set; } = "Start Date";
    public string FinishDate { get; set; } = "Finish Date";
    public string TargetDate { get; set; } = "Target Date";
    public string Cost { get; set; } = "Cost";
}
