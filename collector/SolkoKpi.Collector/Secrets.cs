// 설정 파일 비밀번호 암호화 — 서버(Node, 2-5)와 같은 형식을 쓴다.
//   형식: "enc:v1:" + base64( nonce(12) | tag(16) | 암호문 )   알고리즘: AES-256-GCM
//   키: <dataDir>/secret.key  (base64 32바이트, 처음 필요할 때 생성. 이 PC에만 두고 복사·공유하지 않는다)
//   빈 값은 빈 값 그대로. "enc:v1:"로 시작하지 않는 값은 평문으로 보고 그대로 쓴다(개발용).
using System.Security.Cryptography;
using System.Text;

namespace SolkoKpi.Collector;

public static class Secrets
{
    private const string Prefix = "enc:v1:";

    public static byte[] LoadOrCreateKey(string dataDir)
    {
        Directory.CreateDirectory(dataDir);
        var file = Path.Combine(dataDir, "secret.key");
        if (File.Exists(file)) return Convert.FromBase64String(File.ReadAllText(file).Trim());
        var key = RandomNumberGenerator.GetBytes(32);
        File.WriteAllText(file, Convert.ToBase64String(key));
        return key;
    }

    public static string Encrypt(string plain, byte[] key)
    {
        if (string.IsNullOrEmpty(plain)) return "";
        var nonce = RandomNumberGenerator.GetBytes(12);
        var data = Encoding.UTF8.GetBytes(plain);
        var cipher = new byte[data.Length];
        var tag = new byte[16];
        using var aes = new AesGcm(key, 16);
        aes.Encrypt(nonce, data, cipher, tag);
        return Prefix + Convert.ToBase64String([.. nonce, .. tag, .. cipher]);
    }

    public static string Decrypt(string stored, byte[] key)
    {
        if (string.IsNullOrEmpty(stored)) return "";
        if (!stored.StartsWith(Prefix, StringComparison.Ordinal)) return stored;
        var all = Convert.FromBase64String(stored[Prefix.Length..]);
        var nonce = all[..12];
        var tag = all[12..28];
        var cipher = all[28..];
        var plain = new byte[cipher.Length];
        using var aes = new AesGcm(key, 16);
        aes.Decrypt(nonce, cipher, tag, plain);
        return Encoding.UTF8.GetString(plain);
    }
}
