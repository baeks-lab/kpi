// SOLKO KPI 웹 서버 실행기 (Windows 서비스 "SOLKO KPI Web")
//   SolkoKpi.WebHost [--node <node.exe 경로>] [--root <저장소 폴더>]
//   - node apps/server/dist/index.js 를 실행하고, 출력은 data/server.log 에 남긴다 (1MB 넘으면 .old)
//   - 서버가 멈추면 5초 뒤 다시 띄운다. 연달아 멈추면 최대 60초까지 간격을 늘린다
//   - 서비스를 멈추면 node 도 같이 멈춘다
using System.Diagnostics;

// 서비스로 실행되면 콘솔이 없어 인코딩 설정이 실패한다 → 콘솔이 있을 때만 (2-7)
try { Console.OutputEncoding = System.Text.Encoding.UTF8; } catch (IOException) { }
string Arg(string name) { var i = Array.IndexOf(args, name); return i >= 0 && i + 1 < args.Length ? args[i + 1] : ""; }

var root = Arg("--root");
if (root == "")
    for (var d = new DirectoryInfo(AppContext.BaseDirectory); d != null; d = d.Parent)
        if (File.Exists(Path.Combine(d.FullName, "apps", "server", "dist", "index.js"))) { root = d.FullName; break; }
if (root == "" || !File.Exists(Path.Combine(root, "apps", "server", "dist", "index.js")))
{
    Console.Error.WriteLine("apps/server/dist/index.js 를 찾을 수 없습니다. 서버를 빌드했는지 확인하거나 --root 로 저장소 폴더를 지정하세요.");
    return 2;
}

var node = Arg("--node");
if (node == "")
    node = (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';', StringSplitOptions.RemoveEmptyEntries)
        .Select(p => Path.Combine(p.Trim(), "node.exe")).FirstOrDefault(File.Exists)
        ?? @"C:\Program Files\nodejs\node.exe";
if (!File.Exists(node)) { Console.Error.WriteLine($"node.exe 를 찾을 수 없습니다: {node} (--node 로 지정)"); return 2; }

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddWindowsService(o => o.ServiceName = "SOLKO KPI Web");
builder.Services.AddSingleton(new HostOptions2(Path.GetFullPath(root), Path.GetFullPath(node)));
builder.Services.AddHostedService<WebWorker>();
builder.Build().Run();
return 0;

public sealed record HostOptions2(string Root, string Node);

public sealed class WebWorker(HostOptions2 opt, ILogger<WebWorker> logger) : BackgroundService
{
    private readonly object _logLock = new();
    private string LogFile => Path.Combine(opt.Root, "data", "server.log");

    private void Write(string line)
    {
        lock (_logLock)
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(LogFile)!);
                if (File.Exists(LogFile) && new FileInfo(LogFile).Length > 1_000_000) File.Move(LogFile, LogFile + ".old", true);
                File.AppendAllText(LogFile, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} {line}{Environment.NewLine}");
            }
            catch { /* 기록 실패는 무시 */ }
        }
    }

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        var delay = 5;
        while (!stop.IsCancellationRequested)
        {
            var psi = new ProcessStartInfo(opt.Node, "apps/server/dist/index.js")
            {
                WorkingDirectory = opt.Root,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = System.Text.Encoding.UTF8,
                StandardErrorEncoding = System.Text.Encoding.UTF8,
            };
            Write($"[실행기] 서버 시작 ({opt.Node}, 실행 계정 {Environment.UserName})");
            var started = DateTime.Now;
            using var p = new Process { StartInfo = psi };
            p.OutputDataReceived += (_, e) => { if (e.Data != null) Write(e.Data); };
            p.ErrorDataReceived += (_, e) => { if (e.Data != null) Write("[오류] " + e.Data); };
            try
            {
                p.Start();
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();
                await p.WaitForExitAsync(stop);
            }
            catch (OperationCanceledException)
            {
                try { if (!p.HasExited) p.Kill(entireProcessTree: true); } catch { }
                Write("[실행기] 서비스 중지로 서버를 멈춤");
                return;
            }
            catch (Exception e)
            {
                Write($"[실행기] 서버를 실행할 수 없습니다: {e.Message}");
                logger.LogError("서버 실행 실패: {Message}", e.Message);
            }

            // 1분 넘게 잘 돌다가 멈췄으면 간격을 처음으로 되돌린다
            if (DateTime.Now - started > TimeSpan.FromMinutes(1)) delay = 5;
            int code; try { code = p.ExitCode; } catch { code = -1; }
            Write($"[실행기] 서버가 멈춤 (종료 코드 {code}). {delay}초 뒤 다시 시작");
            await Task.Delay(TimeSpan.FromSeconds(delay), stop).ContinueWith(_ => { });
            delay = Math.Min(delay * 2, 60);
        }
    }
}
