// 수집기 자체 점검 (PDM 접속 없이):  SolkoKpi.Collector self-test
//   1) 리비전 규칙 B   2) 확장자 해석   3) 비밀번호 암호화 — 서버(Node)가 만든 암호문을 풀 수 있는지
namespace SolkoKpi.Collector;

public static class SelfTest
{
    public static int Run()
    {
        var fails = 0;
        void Check(string name, bool ok) { Console.WriteLine($"{(ok ? "통과" : "실패")}  {name}"); if (!ok) fails++; }

        // 실제 Vault 이력 (docs/05 2절)
        Check("규칙 B: [R00] [ ] [R01] [R02] → R00,R01,R02",
            string.Join(",", PdmCollector.RuleB([(2, "R00"), (4, "  "), (6, "R01"), (8, "R02")])) == "R00,R01,R02");
        Check("규칙 B: 같은 이름 R01 두 번 → 한 번",
            string.Join(",", PdmCollector.RuleB([(2, "R00"), (4, " "), (6, "R01"), (8, "R01"), (10, "R02")])) == "R00,R01,R02");
        Check("규칙 B: 버전 순서로 정렬", string.Join(",", PdmCollector.RuleB([(6, "R01"), (4, "R00")])) == "R00,R01");
        Check("규칙 B: 이름 없는 리비전만 → 미승인(빈 목록)", PdmCollector.RuleB([(3, " "), (5, "")]).Count == 0);
        Check("확장자: 'dwg, .SLDDRW,, s l d p r t' → dwg,slddrw,sldprt",
            string.Join(",", PdmCollector.ParseExtensions("dwg, .SLDDRW,, s l d p r t").OrderBy(x => x)) == "dwg,slddrw,sldprt");

        var key = Enumerable.Repeat((byte)1, 32).ToArray();
        // apps/server/src/secrets.ts encrypt("비밀-123 Pw!", 32바이트 0x01 키) 결과
        const string fromNode = "enc:v1:jOCUGCzpREAYYVWZlR/tmFgfOKZyIk5bW6zvwg0SbgNVs+Vh55O/yJ23";
        Check("암호화: 서버(Node)가 만든 암호문 풀기", Secrets.Decrypt(fromNode, key) == "비밀-123 Pw!");
        Check("암호화: 수집기에서 암호화 → 풀기", Secrets.Decrypt(Secrets.Encrypt("한글 pw", key), key) == "한글 pw");
        Check("암호화: 평문은 그대로", Secrets.Decrypt("plain", key) == "plain");

        Console.WriteLine(fails == 0 ? "자체 점검 모두 통과" : $"자체 점검 실패 {fails}건");
        return fails == 0 ? 0 : 1;
    }
}
