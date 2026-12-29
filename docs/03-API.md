# SOLKO KPI Dashboard — 서버 API (1-3, 2-5 로그인·설정 추가)

- 주소: `http://<서버>:3100`
- 모든 응답은 JSON입니다. 오류 응답 형식은 `{ "error": "안내 문구" }`입니다.
- 숫자는 소수 둘째 자리에서 반올림해서 보냅니다. 계산 자체는 반올림하지 않은 값으로 합니다.
- 테스트: `apps/server/test/api.test.ts` (20개)
- **2-5부터 `/api/health`, `/api/auth/info`, `/api/auth/login` 외에는 모두 로그인이 필요합니다.** 로그인하지 않으면 401 (`reason: "login_required"`).

## 실행

```
npm install
npm run build -w packages/core
# 샘플 데이터로 실행 (1단계)
KPI_DATA_FILE=samples/collect-result.sample.json npm run dev -w apps/server
# Windows PowerShell:  $env:KPI_DATA_FILE="samples/collect-result.sample.json"; npm run dev -w apps/server
```

| 환경 변수 | 기본값 | 설명 |
|---|---|---|
| `KPI_CONFIG_DIR` | `config/` | 설정 폴더 |
| `KPI_DATA_FILE` | `<dataDir>/collect-result.json` | 수집 결과 파일. 1단계에서는 샘플 파일을 지정 |
| `KPI_WEB_DIST` | `apps/web/dist` | 화면 빌드 폴더 |
| `PORT` | `settings.json`의 `server.port` (3100) | |

---

## 로그인 (2-5)

| 메서드 | 경로 | 권한 | 설명 |
|---|---|---|---|
| GET | `/api/auth/info` | 누구나 | `{ vault, loginGroup }` — 로그인 화면 안내용 |
| POST | `/api/auth/login` | 누구나 | `{ user, password }` → `{ user, fullName, admin }` + 쿠키 `kpi_session` |
| GET | `/api/auth/me` | 로그인 | 현재 사용자 |
| POST | `/api/auth/logout` | 로그인 | |

- 로그인 확인: 서버가 수집기(`SolkoKpi.Collector verify`)를 실행합니다. 수집기는 그 계정으로 Vault에 로그인하고 그룹 소속을 읽습니다. 비밀번호는 표준 입력으로만 넘기므로 명령줄이나 기록에 남지 않습니다.
- **로그인 허용 그룹**(`settings.pdm.loginGroup`, 기본 `KPI`)의 구성원만 들어갈 수 있습니다. 그룹을 직접 읽지 못하면 수집기가 갱신마다 남기는 `data/kpi-group.json`으로 판단합니다.
- 세션은 서버 메모리에 8시간 보관합니다. 쿠키는 HttpOnly, SameSite=Strict입니다. 서버를 다시 켜면 다시 로그인해야 합니다.
- 같은 계정으로 10분 안에 5번 틀리면 5분 동안 잠깁니다(429, `reason: "locked"`).
- `kpi-group.json`에서 빠진 계정은 다음 요청에서 로그아웃됩니다(401, `reason: "removed_from_group"`).

| 상태 코드 | `reason` | 경우 |
|---|---|---|
| 401 | `bad_credentials` | 계정 또는 비밀번호가 틀림 |
| 403 | `not_in_group` | 로그인 허용 그룹이 아님 |
| 429 | `locked` | 잠김 |
| 502 | `error` | 수집기 실행 오류 |

## 관리자 (2-5) — `settings.pdm.admins`에 있는 계정만 (403 `admin_only`)

| 메서드 | 경로 | 설명 |
|---|---|---|
| PUT | `/api/settings` | `{ refreshMinutes }` — 갱신 주기만 변경 |
| GET | `/api/admin/settings` | 설정 전체. 비밀번호는 내보내지 않고 `pdm.hasPassword`, `database.hasPassword`만 보냄 |
| PUT | `/api/admin/settings` | 설정 전체 저장. 비밀번호는 `newPassword`(새 값, 암호화 저장) / `clearPassword: true`(지움) / 둘 다 없으면 유지. `schema/settings.schema.json`으로 검증하고, 본인을 관리자 목록에서 빼는 변경은 거부 |
| POST | `/api/admin/test-connection` | `{ pdm: {ok, message}, database: {ok, message} }` |
| POST | `/api/admin/collect-now` | 수집기를 한 번 실행 → `{ ok, message }` (동시에 한 번만) |

## GET /api/kpis — KPI 탭 목록

카드 목록에 등록된 KPI만 KPI1 → KPI4 순으로 돌려줍니다.

```json
{
  "collectedAt": "2026-12-22T16:30:00+09:00",
  "items": [
    { "key": "KPI1", "area": "P", "name": "제조 리드 타임", "unit": "일" },
    { "key": "KPI2", "area": "Q", "name": "공정 불량율", "unit": "%" }
  ]
}
```

## GET /api/kpis/:key — 지표별 표

| 쿼리 | 값 | 설명 |
|---|---|---|
| `basis` | `year` / `month` / `day` | 검색 구분. `from`과 함께 지정 |
| `from` | `2025` / `2025-05` / `2025-05-02` | 이 시점 **이후** 시작한 프로젝트. 둘 다 생략하면 전체 |

예: `GET /api/kpis/KPI2?basis=year&from=2025`

```json
{
  "key": "KPI2", "area": "Q", "name": "공정 불량율", "unit": "%",
  "before": 20, "target": 10,
  "collectedAt": "2026-12-22T16:30:00+09:00",
  "rows": [
    {
      "folderId": 101, "projectNo": "PRJ2505-01", "projectName": "정상 프로젝트",
      "startDate": "2025-05-02", "finishDate": "2025-05-31", "targetDate": "2025-06-06",
      "fileCount": 2, "changeCount": 1,
      "current": 50, "improvementRate": -150, "achievementRate": -300
    }
  ],
  "excluded": [
    { "folderId": 107, "projectNo": "PRJ2511-07", "reason": "시작일 없음 또는 형식 오류 (검색 기준)" }
  ]
}
```

| 필드 | 설명 |
|---|---|
| `before`, `target` | 카드 목록의 개선전·목표 (목표선 표시용). 없으면 `null` |
| `rows[].current` | 개선후 값. P: 일, Q: %, C: 원, D: 단축일 |
| `rows[].fileCount` | Q: 승인 파일 수 / C: 파일 수 / P·D: `null` |
| `rows[].changeCount` | Q: 설계변경 횟수 합 / 그 외 `null` |
| `excluded[]` | 계산에서 빠진 프로젝트와 이유. `nestedCount`가 있는 항목은 빠진 프로젝트가 아니라, 그 최상위 KPI 폴더 아래에서 따로 세지 않은 하위 KPI 폴더 수 (프로젝트별 한 줄로 묶음) |
| `rows[].improvementRate`, `achievementRate` | %. 카드 목록 값이 없으면 `null` → 화면에 "-" |
| `excluded[]` | 표시하지 않은 프로젝트와 이유 |

| 상태 코드 | 경우 |
|---|---|
| 400 | `basis`·`from` 중 하나만 있음, 형식 오류, 없는 날짜 |
| 404 | KPI1~4가 아님, 카드 목록에 없는 KPI |
| 503 | 수집 결과가 한 번도 만들어지지 않음 |

## GET /api/status — 수집 상태

```json
{
  "dataAvailable": true,
  "lastCollectedAt": "2026-12-22T16:30:00+09:00",
  "durationMs": 4210,
  "ok": true,
  "message": null,
  "warnings": []
}
```

- 수집기가 실패하면 `data/collect-status.json`에 `{ "ok": false, "at": "...", "message": "..." }`를 남깁니다.
- 이 경우 `ok: false`와 함께 실패 문구를 보여 주고, 화면에는 **마지막 정상 결과**가 계속 표시됩니다.
- 수집 결과 파일이 깨져도 마지막 정상 결과를 유지합니다.
- 화면은 1분마다 이 API를 확인하고, `lastCollectedAt`이 바뀌면 표를 다시 불러옵니다.

## GET /api/settings · PUT /api/settings — 갱신 주기 (PUT은 관리자만)

```
GET  → { "refreshMinutes": 10, "choices": [10, 30, 60] }
PUT  { "refreshMinutes": 30 } → { "refreshMinutes": 30, "choices": [10, 30, 60] }
```

- 10, 30, 60 이외의 값을 보내면 400을 돌려줍니다.
- 변경하면 `config/settings.json`에 저장되고, 다른 설정 값은 그대로 둡니다.
- 수집기는 다음 주기부터 새 값을 반영합니다.

## 화면 제공

- `/api` 이외의 경로는 `apps/web/dist`의 화면 파일로 응답합니다(단일 페이지 앱).
- 화면을 아직 빌드하지 않았으면 안내 문구를 보여 줍니다.
