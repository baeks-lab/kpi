/**
 * 공통 타입 — schema/collect-result.schema.json 과 1:1로 맞춘다.
 * 형식을 바꿀 때는 schema, 이 파일, collector/SolkoKpi.Collector/Models.cs 를 함께 바꾼다.
 */

// ───────── 수집 결과 (수집기 → 서버) ─────────

/** KPI1=P(제조 리드 타임), KPI2=Q(공정 불량율), KPI3=C(제품 원가), KPI4=D(납기 단축) — 고정 매핑 */
export type KpiKey = "KPI1" | "KPI2" | "KPI3" | "KPI4";

export const KPI_AREA: Record<KpiKey, "P" | "Q" | "C" | "D"> = {
  KPI1: "P",
  KPI2: "Q",
  KPI3: "C",
  KPI4: "D",
};

/** 카드 목록 한 항목. 값은 PDM에서 읽은 문자열 그대로 (해석은 core). */
export interface CardListItem {
  key: KpiKey;
  name: string | null;
  unit: string | null;
  before: string | null;
  target: string | null;
  weight: string | null;
  /** KPI2만 사용. 예: "dwg, SLDDRW" */
  extensions: string | null;
}

export interface CardList {
  source: "pdm" | "file";
  items: CardListItem[];
}

/** 폴더 데이터 카드 값 — 원본 문자열 그대로, 없으면 null */
export interface FolderVariables {
  projectNo: string | null;
  projectName: string | null;
  startDate: string | null;
  finishDate: string | null;
  targetDate: string | null;
  cost: string | null;
}

export interface CollectedFile {
  fileId: number;
  /** 확장자 포함 파일 이름 */
  name: string;
  folderPath: string;
  /** 승인 리비전 이름, 오래된 순. 미승인 파일은 [] */
  revisions: string[];
}

export interface CollectedFolder {
  folderId: number;
  path: string;
  name: string;
  /** 상위 KPI 폴더 ID. 값이 있으면 프로젝트로 계산하지 않음 (요구사항 10) */
  nestedUnder: number | null;
  variables: FolderVariables;
  /** 최상위 KPI 폴더에만 채움 */
  files: CollectedFile[];
}

export interface CollectResult {
  schemaVersion: "1.0";
  collectedAt: string;
  durationMs: number;
  vault: string;
  cardList: CardList;
  folders: CollectedFolder[];
  warnings: string[];
}

// ───────── 설정 ─────────

export type RefreshMinutes = 10 | 30 | 60;

export interface Settings {
  /** 수집 주기(분), 처음 값 10 */
  refreshMinutes: RefreshMinutes;
  /** 수집 결과·로그·암호화 키 폴더 (config 폴더 기준 상대 경로 가능) */
  dataDir: string;
  server: { port: number };
  pdm: {
    vault: string;
    /** 수집기가 로그인할 PDM 계정. 비우면 현재 Windows 사용자의 PDM 로그인 사용(개발용) */
    user: string;
    /** 암호문 "enc:v1:..." 또는 빈 값 */
    password: string;
    /** 대시보드에 로그인할 수 있는 Vault 그룹 */
    loginGroup: string;
    /** 설정 화면을 고칠 수 있는 PDM 계정 (대소문자 무시) */
    admins: string[];
  };
  /** Vault 데이터베이스 정보. 현재 기능에서는 보관·연결 테스트용 */
  database: { server: string; name: string; auth: "windows" | "sql"; user: string; password: string };
  /** 폴더 데이터 카드 변수 이름 (대소문자 무시) */
  variables: {
    kpi: string;
    projectNo: string;
    projectName: string;
    startDate: string;
    finishDate: string;
    targetDate: string;
    cost: string;
  };
  /** KPI1~4 카드 목록 (설정 파일로 관리, 2026.12.23 결정) */
  cardList: CardListItem[];
}

/** 수집기가 갱신마다 남기는 로그인 허용 그룹 구성원 (data/kpi-group.json) */
export interface GroupMembers {
  group: string;
  at: string;
  /** Vault에 그 그룹이 있었는지 */
  found: boolean;
  members: { user: string; fullName: string | null }[];
}

// ───────── 계산 결과 (서버 → 화면) ─────────

export type SearchBasis = "year" | "month" | "day";

/** 화면 표 한 행. 지표에 따라 쓰지 않는 칸은 null */
export interface KpiRow {
  folderId: number;
  projectNo: string;
  projectName: string;
  /** YYYY-MM-DD */
  startDate: string | null;
  finishDate: string | null;
  targetDate: string | null;
  /** Q: 승인 파일 수 / C: 하위 폴더 파일 수 */
  fileCount: number | null;
  /** Q 참고: 설계변경 횟수 합 */
  changeCount: number | null;
  /** 개선후 값 (P: 일, Q: %, C: 원, D: 단축일) */
  current: number;
  /** 개선율 (%). 카드 목록에 개선전 값이 없으면 null (화면에 "-") */
  improvementRate: number | null;
  /** 달성율 (%). 카드 목록에 필요한 값이 없으면 null (화면에 "-") */
  achievementRate: number | null;
}

/** 표시하지 않은 프로젝트와 이유 — 2-5 대조 검증용 */
export interface ExcludedProject {
  folderId: number;
  projectNo: string;
  reason: string;
  /**
   * 있으면 '빠진 프로젝트'가 아니라, 이 최상위 KPI 폴더 아래에 있어 계산에서 뺀 하위 KPI 폴더 수.
   * 하위 폴더마다 한 줄씩 쌓이지 않도록 프로젝트별 한 줄로 묶는다 (folderId·projectNo 는 최상위 폴더).
   */
  nestedCount?: number;
}

export interface KpiResult {
  key: KpiKey;
  area: "P" | "Q" | "C" | "D";
  name: string;
  unit: string;
  before: number | null;
  target: number | null;
  rows: KpiRow[];
  excluded: ExcludedProject[];
  collectedAt: string;
}

/** 검색 조건: 선택한 시점 이후에 시작한 프로젝트 (설계서 p.10~13) */
export interface KpiSearch {
  basis: SearchBasis;
  /** year: "2025", month: "2025-05", day: "2025-05-02" */
  from: string;
}

/** 화면 탭용 요약 */
export interface KpiSummary {
  key: KpiKey;
  area: "P" | "Q" | "C" | "D";
  name: string;
  unit: string;
}

export interface CollectStatus {
  lastCollectedAt: string | null;
  durationMs: number | null;
  ok: boolean;
  message: string | null;
  warnings: string[];
}
