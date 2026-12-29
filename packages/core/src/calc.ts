/**
 * KPI 계산 (설계서 V2 p.4, p.7~8, p.10~13).
 * 입력: 수집 결과(원본 문자열) → 출력: 화면 표 행 + 표시하지 않은 프로젝트와 이유.
 * 값은 반올림하지 않는다. 표시용 반올림은 round2()로 서버에서 한다.
 */
import {
  KPI_AREA,
  type CardListItem,
  type CollectResult,
  type CollectedFile,
  type CollectedFolder,
  type ExcludedProject,
  type KpiKey,
  type KpiResult,
  type KpiRow,
  type KpiSearch,
  type KpiSummary,
} from "./types.js";
import {
  compareDate,
  daysInclusive,
  fileExtension,
  formatDate,
  nonEmpty,
  parseCardNumber,
  parseCost,
  parseDate,
  parseExtensions,
  type CalendarDate,
} from "./parse.js";

const DEFAULT_NAME: Record<KpiKey, string> = {
  KPI1: "제조 리드 타임",
  KPI2: "공정 불량율",
  KPI3: "제품 원가",
  KPI4: "납기 단축",
};
const DEFAULT_UNIT: Record<KpiKey, string> = { KPI1: "일", KPI2: "%", KPI3: "원", KPI4: "일" };
const KEY_ORDER: KpiKey[] = ["KPI1", "KPI2", "KPI3", "KPI4"];

export function round2(v: number | null): number | null {
  return v == null ? null : Math.round(v * 100) / 100;
}

// ───────── 개선율·달성율 ─────────

export interface Rates {
  improvementRate: number | null;
  achievementRate: number | null;
}

/**
 * P·Q·C 공통 식 (값이 작을수록 좋은 지표)
 *   개선율 = (개선전 − 개선후) / 개선전 × 100
 *   달성율 = (개선후 − 개선전) / (목표 − 개선전) × 100
 *          (C의 "(개선전 − 비용) / (개선전 − 목표)"와 같은 식)
 * 예외
 *   - 개선전 = 개선후 → 둘 다 0% (요구사항 4)
 *   - 개선전 = 0, 개선전 = 목표 → 둘 다 0% (요구사항 9)
 *   - 상하한 없음, 음수 그대로 (요구사항 5)
 *   - 카드 목록에 개선전이 없으면 둘 다 null, 목표만 없으면 달성율만 null
 */
export function standardRates(before: number | null, target: number | null, after: number): Rates {
  if (before == null) return { improvementRate: null, achievementRate: null };
  if (before === after || before === 0 || before === target) {
    return { improvementRate: 0, achievementRate: 0 };
  }
  return {
    improvementRate: ((before - after) / before) * 100,
    achievementRate: target == null ? null : ((after - before) / (target - before)) * 100,
  };
}

/**
 * D(납기 단축) 식 (p.8) — 계획기간·실제기간은 당일 포함 (요구사항 11)
 *   단축일 = 계획기간 − 실제기간
 *   개선율 = 단축일 / 계획기간 × 100
 *   달성율 = 단축일 / 목표 × 100   (목표 = 0 → 0%)
 * 예외: 납기일 = 시작일 → 둘 다 0% (요구사항 9). 카드 목록에 목표가 없으면 달성율 null
 */
export function deliveryRates(planDays: number, shortenedDays: number, target: number | null, sameDay: boolean): Rates {
  if (sameDay) return { improvementRate: 0, achievementRate: 0 };
  return {
    improvementRate: (shortenedDays / planDays) * 100,
    achievementRate: target == null ? null : target === 0 ? 0 : (shortenedDays / target) * 100,
  };
}

// ───────── 프로젝트 준비 ─────────

interface Project {
  folder: CollectedFolder;
  projectNo: string;
  projectName: string;
  start: CalendarDate | null;
  finish: CalendarDate | null;
  due: CalendarDate | null;
}

function toProject(f: CollectedFolder): Project {
  return {
    folder: f,
    projectNo: nonEmpty(f.variables.projectNo) ?? f.name,
    projectName: nonEmpty(f.variables.projectName) ?? f.name,
    start: parseDate(f.variables.startDate),
    finish: parseDate(f.variables.finishDate),
    due: parseDate(f.variables.targetDate),
  };
}

/** 검색 시작일: year "2025" → 2025-01-01, month "2025-05" → 2025-05-01, day "2025-05-02" */
export function searchStart(search: KpiSearch): CalendarDate | null {
  const parts = search.from.trim().split(/[-./]/).map(Number);
  const [y, m = 1, d = 1] = parts;
  if (search.basis === "year") return parseDate(`${y}-1-1`);
  if (search.basis === "month") return parseDate(`${y}-${m}-1`);
  return parseDate(`${y}-${m}-${d}`);
}

/**
 * 같은 이름의 파일은 처음 나온 1개만 (p.7, 대소문자 무시).
 * 확장자 목록이 있으면 그 확장자만 남긴다 (수집기가 이미 거르지만 한 번 더 확인).
 */
export function targetFiles(files: CollectedFile[], extensions: string[]): CollectedFile[] {
  const seen = new Set<string>();
  const out: CollectedFile[] = [];
  for (const f of files) {
    if (extensions.length > 0 && !extensions.includes(fileExtension(f.name))) continue;
    const k = f.name.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(f);
  }
  return out;
}

function emptyRow(p: Project): KpiRow {
  return {
    folderId: p.folder.folderId,
    projectNo: p.projectNo,
    projectName: p.projectName,
    startDate: p.start ? formatDate(p.start) : null,
    finishDate: p.finish ? formatDate(p.finish) : null,
    targetDate: p.due ? formatDate(p.due) : null,
    fileCount: null,
    changeCount: null,
    current: 0,
    improvementRate: null,
    achievementRate: null,
  };
}

type RowOrReason = KpiRow | string;

// ───────── 지표별 계산 ─────────

function calcP(p: Project, card: CardListItem): RowOrReason {
  if (!p.start) return p.folder.variables.startDate ? "시작일 형식 오류" : "시작일 없음";
  if (!p.finish) return p.folder.variables.finishDate ? "완료일 형식 오류" : "완료일 없음 (진행 중)";
  if (compareDate(p.finish, p.start) < 0) return "완료일이 시작일보다 앞섬";
  const days = daysInclusive(p.start, p.finish);
  return {
    ...emptyRow(p),
    current: days,
    ...standardRates(parseCardNumber(card.before), parseCardNumber(card.target), days),
  };
}

function calcQ(p: Project, card: CardListItem): RowOrReason {
  const files = targetFiles(p.folder.files, parseExtensions(card.extensions));
  const approved = files.filter((f) => f.revisions.length > 0); // 미승인 파일 제외 (p.7)
  if (approved.length === 0) return "승인 파일 없음";
  const changes = approved.reduce((sum, f) => sum + (f.revisions.length - 1), 0); // 최초 승인은 변경 아님
  const pct = (changes / approved.length) * 100;
  return {
    ...emptyRow(p),
    fileCount: approved.length,
    changeCount: changes,
    current: pct,
    ...standardRates(parseCardNumber(card.before), parseCardNumber(card.target), pct),
  };
}

function calcC(p: Project, card: CardListItem, kpi2: CardListItem | undefined): RowOrReason {
  const cost = parseCost(p.folder.variables.cost);
  if (cost == null) return p.folder.variables.cost?.trim() ? "비용 형식 오류 (빈 값 처리)" : "비용 없음";
  const files = targetFiles(p.folder.files, parseExtensions(kpi2?.extensions ?? null));
  return {
    ...emptyRow(p),
    fileCount: files.length,
    current: cost,
    ...standardRates(parseCardNumber(card.before), parseCardNumber(card.target), cost),
  };
}

function calcD(p: Project, card: CardListItem): RowOrReason {
  if (!p.start) return p.folder.variables.startDate ? "시작일 형식 오류" : "시작일 없음";
  if (!p.due) return p.folder.variables.targetDate ? "납기일 형식 오류" : "납기일 없음";
  if (!p.finish) return p.folder.variables.finishDate ? "완료일 형식 오류" : "완료일 없음 (진행 중)";
  if (compareDate(p.due, p.start) < 0) return "납기일이 시작일보다 앞섬";
  if (compareDate(p.finish, p.start) < 0) return "완료일이 시작일보다 앞섬";
  const plan = daysInclusive(p.start, p.due);
  const actual = daysInclusive(p.start, p.finish);
  const shortened = plan - actual;
  const sameDay = compareDate(p.due, p.start) === 0;
  return {
    ...emptyRow(p),
    current: shortened,
    ...deliveryRates(plan, shortened, parseCardNumber(card.target), sameDay),
  };
}

// ───────── 공개 함수 ─────────

/** 중첩된 KPI 폴더의 맨 위 KPI 폴더 ID. 목록에 없는 ID나 순환이 있으면 거기서 멈춘다 */
function topKpiFolder(id: number, byId: Map<number, { nestedUnder?: number | null }>): number {
  const seen = new Set<number>();
  let cur = id;
  while (!seen.has(cur)) {
    seen.add(cur);
    const up = byId.get(cur)?.nestedUnder;
    if (up == null) break;
    cur = up;
  }
  return cur;
}

/** 화면 탭: 카드 목록에 등록된 KPI만, KPI1→KPI4 순 */
export function listKpis(result: CollectResult): KpiSummary[] {
  return KEY_ORDER.flatMap((key) => {
    const c = result.cardList.items.find((i) => i.key === key);
    if (!c) return [];
    return [{ key, area: KPI_AREA[key], name: nonEmpty(c.name) ?? DEFAULT_NAME[key], unit: nonEmpty(c.unit) ?? DEFAULT_UNIT[key] }];
  });
}

/**
 * 지표 하나 계산. 카드 목록에 없는 KPI면 null.
 * search가 있으면 그 시점 이후에 시작한 프로젝트만 (시작일이 없거나 잘못되면 표시하지 않음).
 * 행은 시작일 순(없으면 뒤), 같으면 프로젝트번호 순.
 */
export function computeKpi(result: CollectResult, key: KpiKey, search?: KpiSearch): KpiResult | null {
  const card = result.cardList.items.find((i) => i.key === key);
  if (!card) return null;
  const kpi2 = result.cardList.items.find((i) => i.key === "KPI2");
  const from = search ? searchStart(search) : null;
  if (search && !from) throw new Error(`검색 날짜 형식 오류: ${search.basis} ${search.from}`);

  const rows: KpiRow[] = [];
  const excluded: ExcludedProject[] = [];
  const byId = new Map(result.folders.map((f) => [f.folderId, f]));
  const nested = new Map<number, number>(); // 최상위 KPI 폴더 ID → 그 아래 하위 KPI 폴더 수

  for (const folder of result.folders) {
    const p = toProject(folder);
    const exclude = (reason: string) => excluded.push({ folderId: folder.folderId, projectNo: p.projectNo, reason });

    if (folder.nestedUnder != null) {
      // 중첩 KPI 폴더는 최상위만 계산 (요구사항 10). 목록에는 최상위 프로젝트별로 묶어 한 줄만 보여 준다
      const top = topKpiFolder(folder.nestedUnder, byId);
      nested.set(top, (nested.get(top) ?? 0) + 1);
      continue;
    }
    if (from) {
      if (!p.start) { exclude("시작일 없음 또는 형식 오류 (검색 기준)"); continue; }
      if (compareDate(p.start, from) < 0) { exclude(`검색 기간 이전 시작 (${formatDate(p.start)})`); continue; }
    }

    const r =
      key === "KPI1" ? calcP(p, card)
      : key === "KPI2" ? calcQ(p, card)
      : key === "KPI3" ? calcC(p, card, kpi2)
      : calcD(p, card);

    if (typeof r === "string") exclude(r);
    else rows.push(r);
  }

  for (const [top, count] of nested) {
    const f = byId.get(top);
    excluded.push({
      folderId: top,
      projectNo: f ? toProject(f).projectNo : `폴더 ID ${top}`,
      reason: `하위 KPI 폴더 ${count}개는 이 프로젝트에 포함 (최상위 폴더만 계산)`,
      nestedCount: count,
    });
  }

  rows.sort((a, b) =>
    a.startDate === b.startDate ? a.projectNo.localeCompare(b.projectNo)
    : a.startDate == null ? 1 : b.startDate == null ? -1
    : a.startDate.localeCompare(b.startDate));

  return {
    key,
    area: KPI_AREA[key],
    name: nonEmpty(card.name) ?? DEFAULT_NAME[key],
    unit: nonEmpty(card.unit) ?? DEFAULT_UNIT[key],
    before: parseCardNumber(card.before),
    target: parseCardNumber(card.target),
    rows,
    excluded,
    collectedAt: result.collectedAt,
  };
}
