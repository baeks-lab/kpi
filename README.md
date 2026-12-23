# SOLKO KPI Dashboard

SOLIDWORKS PDM 데이터 기반 스마트공장 KPI(P·Q·C·D) 대시보드.

- 개발 기준: `docs/01-개발기준.md`
- 수집 결과 형식: `schema/collect-result.schema.json` (예시: `samples/`)
- 진행 단계: 1-1 개발 기준 ✅ → 1-2 계산 로직 ✅ → 1-3 API 서버 ✅ → 1-4 화면 ✅ → 1-5 검수 ✅ (docs/04-1단계-검수.md) → 2-1 실행 환경 ✅ → 2-2 테스트 데이터 ✅ (docs/05-테스트데이터-기대값.md) → 2-3 API 연결 검증 ✅ (docs/06-API-연결검증.md) → 2-4 수집 모듈 ✅ → 2-5 설정·로그인 ✅ → 2-6 대조 검증 ✅ (docs/07-대조검증.md) → 2-7 연동·서비스 등록 ✅ (docs/08-연동-서비스.md) → 2-8 설치·문서·시연 ✅ — 개발 완료

## 계산 로직 테스트 (1-2)

```
cd packages/core
npm install
npx vitest run
```
기대값: `docs/02-계산-기대값.md`

## API 서버 실행 (1-3)

```
npm install
npm run build -w packages/core
npm run build -w apps/server
npm run start:sample
```
→ http://localhost:3100/api/kpis · API 설명: `docs/03-API.md` · 전체 테스트: `npm test`

## 화면 (1-4)

```
npm install
npm run build            # core → web → server
npm run start:sample     # 샘플 데이터로 실행 (Windows·Linux 공통)
```
→ http://localhost:3100 (화면과 API를 같은 포트에서 제공)

- 개발 중 화면만 고칠 때: 서버를 띄운 채 `npm run dev:web` → http://localhost:5173
- 서버 없이 샘플로 보는 미리보기: `npm run build:demo -w apps/web` → `apps/web/dist-demo`
- 화면 구성: 왼쪽 메뉴(카드 목록의 KPI만), 위쪽 수집 시각·자동 갱신(10분/30분/1시간),
  본문 = 제목·검색(전체/연도/월/일, 기본: 연도·올해) → 막대그래프 + 목표선 → 표(설계서 열 구성) → 표시하지 않은 프로젝트(이유)

## Windows 서버 설치 (2-1에서 확인)

확인 환경: Windows 11 Pro, Node.js 26.15.1, .NET SDK 8.0.428, SOLIDWORKS PDM 2026 SP05.2, Vault 보기 `C:\PDM_DEMO`

```powershell
cd C:\Users\HP\source\solko-kpi-dashboard
npm.cmd ci --include=dev      # 이 PC는 NODE_ENV=production이 전역 설정되어 있어 --include=dev 필요
npm.cmd run build
npm.cmd test                  # 42개 통과
npm.cmd run start:sample      # 샘플 데이터로 http://localhost:3100
```

- PowerShell에서는 `npm` 대신 `npm.cmd`를 씁니다 (스크립트 실행 정책 때문에 `npm.ps1`이 막혀 있음).
- 압축 파일은 `tar -xf <파일>.zip`으로 풉니다 (PowerShell `Expand-Archive`는 한글 파일 이름을 처리하지 못함).

PDM API 연결 확인 (읽기 전용, 현재 Windows 사용자의 PDM 로그인 사용):
```powershell
cd collector\PdmCheck
dotnet run -c Release          # 기본 Vault: PDM_DEMO
```

## 수집기 (2-4)

```powershell
cd collector\SolkoKpi.Collector
dotnet build -c Release
$exe = ".\bin\Release\net8.0-windows\SolkoKpi.Collector.exe"
& $exe run-once                 # 한 번 수집 → data\collect-result.json, kpi-group.json, collect-status.json
& $exe set-password pdm         # 수집기용 PDM 비밀번호를 암호화해 settings.json 에 저장
& $exe                          # 반복 수집 (refreshMinutes 마다, data\collect-now.flag 가 생기면 바로 수집)
node ..\..\tools\compare-collect.mjs   # 수집 결과를 기대값(samples\vault-expected-ruleB.json)과 대조
```

- 설정 폴더는 `--config <폴더>`, 환경 변수 `KPI_CONFIG_DIR`, 실행 파일 위쪽의 `config\settings.json` 순으로 찾습니다.
- 실행 기록: `data\collector.log`

## 로그인과 설정 (2-5)

- 대시보드: http://localhost:3100 — Vault 로그인 허용 그룹(기본 KPI)의 PDM 계정으로 로그인
- 관리자(`settings.pdm.admins`)는 왼쪽 메뉴의 **설정**에서 Vault·수집기 계정·DB·카드 목록·변수명·수집 주기를 고치고, 연결 테스트와 지금 수집을 할 수 있습니다.
- 비밀번호는 `data\secret.key`로 암호화해서 settings.json 에 저장합니다. **secret.key는 복사·공유하지 마세요** (잃어버리면 비밀번호를 다시 입력하면 됩니다).
- 수집기 자체 점검: `SolkoKpi.Collector.exe self-test` (규칙 B, 확장자, 서버와 같은 암호화 형식)

## Windows 서비스 (2-7)

수집기와 웹 서버를 Windows 서비스(SolkoKpiCollector, SolkoKpiWeb)로 등록하면 PC가 켜질 때 자동으로 시작됩니다. 저장소 폴더의 `2-서비스등록.bat`을 더블클릭합니다(관리자 권한 확인 창에서 [예]). 멈추기·시작·제거는 `서비스중지.bat`, `서비스시작.bat`, `서비스제거.bat`. 다시 빌드할 때는 서비스를 먼저 멈추세요. 자세한 내용은 docs/08-연동-서비스.md.

## 설치와 문서 (2-8)

| 문서 | 대상 |
|---|---|
| docs/09-설치안내.md | 설치 담당자: 준비물, 설치 순서, 업데이트, 문제 해결 |
| docs/10-사용설명서.md | 사용자·관리자: 화면 보는 법, 검색, 계산식, 설정 |
| docs/11-시연.md | 시연 순서와 예상 질문 |

배치 파일 (저장소 폴더 맨 위, 더블클릭)

| 파일 | 내용 |
|---|---|
| `1-설치.bat` | 준비물 확인·빌드·테스트 |
| `2-서비스등록.bat` | 서비스 등록·시작 (관리자) |
| `3-방화벽열기.bat` | 다른 PC 접속용 포트 열기 (관리자, 선택) |
| `서비스중지.bat` / `서비스시작.bat` / `서비스제거.bat` | 서비스 관리 (관리자) |
| `배포묶음만들기.bat` | `dist-package\solko-kpi-dashboard-<날짜>.zip` 만들기 (비밀번호·암호화 키·data 제외) |

새 서버 설치: 압축 풀기 → `1-설치.bat` → `config\settings.json` 수정 → `2-서비스등록.bat` → 설정 화면에서 수집 계정 입력
