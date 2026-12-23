// 한 번 수집하고 결과 파일을 쓴다. 서비스(반복)와 run-once 가 같이 쓴다.
//   data/collect-result.json  수집 결과 (성공했을 때만 교체)
//   data/collect-status.json  { ok, at, message } — 실패해도 기록. 서버가 화면에 경고로 보여 줌
//   data/kpi-group.json       로그인 허용 그룹 구성원
//   data/collector.log        실행 기록 (1MB 넘으면 .old 로 넘김)
//   data/collect.lock         수집 중 표시 (동시 수집 방지)
using System.Globalization;
using System.Text.Encodings.Web;
using System.Text.Json;

namespace SolkoKpi.Collector;

public static class Runner
{
    private static readonly JsonSerializerOptions Json = new()
    {
        WriteIndented = true,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping, // 한글을 그대로 저장
    };

    public static bool RunOnce(string configDir, Action<string>? echo = null)
    {
        AppSettings? s = null;
        string? dataDir = null;
        void Log(string m)
        {
            var line = $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} {m}";
            echo?.Invoke(line);
            if (dataDir == null) return;
            try
            {
                var file = Path.Combine(dataDir, "collector.log");
                if (File.Exists(file) && new FileInfo(file).Length > 1_000_000) File.Move(file, file + ".old", true);
                File.AppendAllText(file, line + Environment.NewLine);
            }
            catch { /* 기록 실패는 무시 */ }
        }

        try
        {
            s = AppSettings.Load(configDir);
            dataDir = s.DataPath;
            Directory.CreateDirectory(dataDir);
            // 서비스의 주기 수집과 설정 화면의 '지금 수집'이 겹치지 않도록 한 번에 하나만 (2-7)
            using var running = AcquireLock(dataDir, Log);
            var c = new PdmCollector(s, Log);
            c.Login();
            var result = c.Collect();
            foreach (var w in result.Warnings) Log($"경고: {w}");
            WriteAtomic(Path.Combine(dataDir, "collect-result.json"), result);
            WriteAtomic(Path.Combine(dataDir, "kpi-group.json"), c.ReadLoginGroup());
            WriteAtomic(Path.Combine(dataDir, "collect-status.json"), new CollectStatusFile { Ok = true, At = Now(), Message = null });
            return true;
        }
        catch (Exception e)
        {
            var msg = e is System.Runtime.InteropServices.COMException ce ? $"PDM 오류 0x{ce.ErrorCode:X8}: {ce.Message}" : e.Message;
            Log($"수집 실패: {msg}");
            if (dataDir != null)
            {
                try { WriteAtomic(Path.Combine(dataDir, "collect-status.json"), new CollectStatusFile { Ok = false, At = Now(), Message = msg }); }
                catch { /* 상태 파일도 못 쓰면 로그만 남김 */ }
            }
            return false;
        }
    }

    /// <summary>data/collect.lock 을 혼자 열어 둔다. 다른 수집이 열고 있으면 최대 3분 기다린다.</summary>
    private static FileStream AcquireLock(string dataDir, Action<string> log)
    {
        var file = Path.Combine(dataDir, "collect.lock");
        var until = DateTime.Now.AddMinutes(3);
        var told = false;
        while (true)
        {
            try { return new FileStream(file, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None); }
            catch (IOException) when (DateTime.Now < until)
            {
                if (!told) { log("다른 수집이 진행 중이라 끝나기를 기다립니다"); told = true; }
                Thread.Sleep(1000);
            }
            catch (IOException) { throw new Exception("다른 수집이 3분 넘게 끝나지 않아 이번 수집을 건너뜁니다"); }
        }
    }

    /// <summary>임시 파일에 다 쓴 뒤 교체 — 서버가 쓰다 만 파일을 읽지 않도록</summary>
    public static void WriteAtomic<T>(string file, T data)
    {
        var tmp = file + ".tmp";
        File.WriteAllText(tmp, JsonSerializer.Serialize(data, Json) + Environment.NewLine);
        File.Move(tmp, file, true);
    }

    private static string Now() => DateTimeOffset.Now.ToString("yyyy-MM-dd'T'HH:mm:sszzz", CultureInfo.InvariantCulture);
}
