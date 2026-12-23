// SOLKO KPI 수집기
//   SolkoKpi.Collector run-once [--config <폴더>]        한 번 수집하고 끝냄 (검증·수동 실행)
//   SolkoKpi.Collector set-password pdm|database [--config <폴더>]
//                                                          비밀번호를 입력받아 암호화해서 settings.json 에 저장
//   SolkoKpi.Collector verify [--config <폴더>]           표준 입력 {"user","password"} → 로그인·KPI 그룹 확인 결과 JSON (서버가 사용)
//   SolkoKpi.Collector test-connection [--config <폴더>]  Vault·DB 접속 확인 결과 JSON (설정 화면에서 사용)
//   SolkoKpi.Collector self-test                          PDM 접속 없이 규칙 B·확장자·암호화 점검
//   SolkoKpi.Collector [--config <폴더>]                  반복 실행 (settings.refreshMinutes 마다). Windows 서비스로 등록 가능 (2-7)
using System.Text.Json.Nodes;
using SolkoKpi.Collector;

// 서비스로 실행되면 콘솔이 없어 인코딩 설정이 실패한다 → 콘솔이 있을 때만 (2-7)
try { Console.OutputEncoding = System.Text.Encoding.UTF8; } catch (IOException) { }
string configDir;
try { configDir = AppSettings.FindConfigDir(args); }
catch (Exception e) { Console.Error.WriteLine(e.Message); return 2; }

// 모르는 명령이면 반복 실행으로 넘어가지 않고 멈춘다 (실수로 서비스 모드가 뜨는 것 방지)
string[] known = ["run-once", "set-password", "verify", "test-connection", "self-test", "pdm", "database"];
var unknown = args.Where((a, i) => !a.StartsWith("--") && (i == 0 || args[i - 1] != "--config") && !known.Contains(a)).ToList();
if (unknown.Count > 0) { Console.Error.WriteLine($"알 수 없는 명령: {string.Join(" ", unknown)}"); return 2; }

if (args.Contains("self-test")) return SelfTest.Run();

var jsonOut = new System.Text.Json.JsonSerializerOptions { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
if (args.Contains("verify"))
{
    Console.InputEncoding = System.Text.Encoding.UTF8;
    VerifyResult vr;
    try
    {
        var req = System.Text.Json.JsonSerializer.Deserialize<VerifyRequest>(Console.In.ReadToEnd()) ?? new VerifyRequest();
        vr = Auth.Verify(AppSettings.Load(configDir), req);
    }
    catch (Exception e) { vr = new VerifyResult { Result = "error", Message = e.Message }; }
    Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(vr, jsonOut));
    return 0;
}
if (args.Contains("test-connection"))
{
    Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(Auth.TestConnection(AppSettings.Load(configDir)), jsonOut));
    return 0;
}

if (args.Contains("run-once"))
    return Runner.RunOnce(configDir, Console.WriteLine) ? 0 : 1;

if (args.Contains("set-password"))
{
    var target = args.SkipWhile(a => a != "set-password").Skip(1).FirstOrDefault();
    if (target is not ("pdm" or "database")) { Console.Error.WriteLine("사용법: set-password pdm|database"); return 2; }
    Console.Write($"{target} 비밀번호: ");
    var pwd = ReadHidden();
    var s = AppSettings.Load(configDir);
    var file = Path.Combine(configDir, "settings.json");
    var json = JsonNode.Parse(File.ReadAllText(file))!;
    json[target]!["password"] = Secrets.Encrypt(pwd, Secrets.LoadOrCreateKey(s.DataPath));
    File.WriteAllText(file, json.ToJsonString(new() { WriteIndented = true, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }));
    Console.WriteLine($"저장했습니다 ({target}.password, 암호화됨)");
    return 0;
}

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddWindowsService(o => o.ServiceName = "SOLKO KPI Collector");
builder.Services.AddSingleton(new ConfigLocation(configDir));
builder.Services.AddHostedService<CollectorWorker>();
builder.Build().Run();
return 0;

static string ReadHidden()
{
    var sb = new System.Text.StringBuilder();
    while (true)
    {
        var k = Console.ReadKey(true);
        if (k.Key == ConsoleKey.Enter) { Console.WriteLine(); return sb.ToString(); }
        if (k.Key == ConsoleKey.Backspace) { if (sb.Length > 0) sb.Length--; continue; }
        sb.Append(k.KeyChar);
    }
}

public sealed record ConfigLocation(string Dir);

/// <summary>
/// 반복 수집. 기다리는 동안에도 30초마다 설정을 다시 읽어, 화면에서 갱신 주기를 바꾸면 바로 반영한다.
/// 설정 화면의 '지금 수집'은 서버가 직접 run-once 를 실행하고, collect-now.flag 가 있으면 대기를 끝낸다.
/// </summary>
public sealed class CollectorWorker(ConfigLocation config, ILogger<CollectorWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        logger.LogInformation("SOLKO KPI 수집기 시작 (설정 {Dir}, 실행 계정 {User})", config.Dir, Environment.UserName);
        while (!stop.IsCancellationRequested)
        {
            var started = DateTime.Now;
            await Task.Run(() => Runner.RunOnce(config.Dir, m => logger.LogInformation("{Message}", m)), stop).ContinueWith(_ => { });
            var nextCheck = DateTime.MinValue;
            var (minutes, flag) = (10, Path.Combine(config.Dir, "..", "data", "collect-now.flag"));
            while (!stop.IsCancellationRequested)
            {
                if (DateTime.Now >= nextCheck)
                {
                    try { var s = AppSettings.Load(config.Dir); minutes = s.RefreshMinutes; flag = Path.Combine(s.DataPath, "collect-now.flag"); }
                    catch { /* 설정 오류면 앞의 값 유지 */ }
                    nextCheck = DateTime.Now.AddSeconds(30);
                }
                if (DateTime.Now >= started.AddMinutes(minutes)) break;
                if (File.Exists(flag)) { try { File.Delete(flag); } catch { } break; }
                await Task.Delay(TimeSpan.FromSeconds(5), stop).ContinueWith(_ => { });
            }
        }
    }
}
