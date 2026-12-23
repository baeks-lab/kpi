// 2-1 환경 확인 (읽기 전용)
//   dotnet run -- [Vault 이름]      기본: PDM_DEMO
// 현재 Windows 사용자로 PDM에 이미 로그인된 세션을 사용한다 (LoginAuto). 비밀번호를 다루지 않는다.
using EPDM.Interop.epdm;

var vaultName = args.Length > 0 ? args[0] : "PDM_DEMO";
Console.OutputEncoding = System.Text.Encoding.UTF8;
Console.WriteLine($".NET {Environment.Version}, 64bit 프로세스: {Environment.Is64BitProcess}");

try
{
    var type = Type.GetTypeFromProgID("ConisioLib.EdmVault") ?? throw new Exception("PDM 클라이언트 COM 등록을 찾을 수 없습니다 (ConisioLib.EdmVault)");
    var vault = (IEdmVault5)Activator.CreateInstance(type)!;
    Console.WriteLine("[1] PDM API 객체 생성: 성공");

    vault.LoginAuto(vaultName, 0);
    Console.WriteLine($"[2] {vaultName} 로그인: {(vault.IsLoggedIn ? "성공" : "실패")}");
    if (!vault.IsLoggedIn) return 2;

    Console.WriteLine($"    루트 폴더: {vault.RootFolderPath}");
    var root = vault.RootFolder;
    var pos = root.GetFirstSubFolderPosition();
    var names = new List<string>();
    while (!pos.IsNull && names.Count < 20) names.Add(root.GetNextSubFolder(pos).Name);
    Console.WriteLine($"[3] 최상위 폴더 {names.Count}개: {string.Join(", ", names)}");
    Console.WriteLine("환경 확인 완료");
    return 0;
}
catch (System.Runtime.InteropServices.COMException e)
{
    Console.WriteLine($"PDM 오류 0x{e.ErrorCode:X8}: {e.Message}");
    return 1;
}
catch (Exception e)
{
    Console.WriteLine($"오류: {e.Message}");
    return 1;
}
