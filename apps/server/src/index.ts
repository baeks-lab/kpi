/**
 * SOLKO KPI Dashboard 서버 실행.
 *   npm run dev   (개발, 코드 바뀌면 자동 재시작)
 *   npm start     (빌드 후 실행)
 *
 * 환경 변수 (선택)
 *   KPI_CONFIG_DIR  설정 폴더 (기본: 저장소 루트/config)
 *   KPI_DATA_FILE   수집 결과 파일 (기본: settings.dataDir/collect-result.json)
 *                   1단계에서는 ../../samples/collect-result.sample.json 을 지정해 샘플로 실행
 *   KPI_WEB_DIST    화면 빌드 폴더 (기본: apps/web/dist)
 *   KPI_COLLECTOR_EXE 수집기 실행 파일 (기본: collector/SolkoKpi.Collector/bin/Release/net8.0-windows/SolkoKpi.Collector.exe)
 *
 * 실행 인자 (선택, 환경 변수보다 우선)
 *   --data <파일>    수집 결과 파일. 예: npm run start:sample (저장소 루트에서, 샘플 데이터로 실행)
 */
import { createApp } from "./app.js";
import { defaultCollectorExe, processBridge } from "./collector.js";
import { defaultConfigDir, readSettings, resolvePaths } from "./config.js";

const dataArg = process.argv.indexOf("--data");
if (dataArg > 0 && process.argv[dataArg + 1]) process.env.KPI_DATA_FILE = process.argv[dataArg + 1];

const configDir = defaultConfigDir();
const settings = readSettings(configDir);
const paths = resolvePaths(settings, configDir);
const port = Number(process.env.PORT ?? settings.server.port);

const collectorExe = defaultCollectorExe();
createApp(paths, { bridge: processBridge(collectorExe, configDir) }).listen(port, () => {
  console.log(`SOLKO KPI Dashboard: http://localhost:${port}`);
  console.log(`  설정: ${paths.settingsFile}`);
  console.log(`  수집 결과: ${paths.dataFile}`);
  console.log(`  수집기: ${collectorExe}`);
});
