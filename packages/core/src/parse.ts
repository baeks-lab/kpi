/**
 * PDM에서 읽은 원본 문자열 해석.
 * 수집기는 값을 그대로 넘기고, 해석 규칙은 모두 여기에 둔다.
 */

/** 날짜 (시간대 없는 달력 날짜) */
export interface CalendarDate {
  y: number;
  m: number; // 1~12
  d: number; // 1~31
}

const DATE_RE = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[ T].*)?$/;

/**
 * 날짜 해석. 기본 형식은 YYYY-MM-DD(설계서 p.14).
 * PDM 화면 설정에 따라 "2025.05.02", "2025/5/2", 뒤에 시각이 붙은 값도 받아들인다.
 * 존재하지 않는 날짜(2025-13-01, 2025-02-30)는 null.
 */
export function parseDate(raw: string | null | undefined): CalendarDate | null {
  if (raw == null) return null;
  const m = DATE_RE.exec(raw.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return { y, m: mo, d };
}

export function formatDate(c: CalendarDate): string {
  return `${c.y}-${String(c.m).padStart(2, "0")}-${String(c.d).padStart(2, "0")}`;
}

function dayNumber(c: CalendarDate): number {
  return Date.UTC(c.y, c.m - 1, c.d) / 86_400_000;
}

/** 두 날짜 사이 일수, 당일 포함 (요구사항 11). 주말·휴일도 일수에 포함 (p.7). 같은 날이면 1 */
export function daysInclusive(start: CalendarDate, end: CalendarDate): number {
  return dayNumber(end) - dayNumber(start) + 1;
}

export function compareDate(a: CalendarDate, b: CalendarDate): number {
  return dayNumber(a) - dayNumber(b);
}

/**
 * 카드 목록 숫자 해석 (개선전, 목표). 쉼표·공백은 지운다. 숫자가 아니면 null.
 */
export function parseCardNumber(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  const s = raw.replace(/[,\s]/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

/**
 * 비용(Cost) 해석 (설계서 p.8).
 * - 쉼표, 공백, 금액 단위(원, ₩, KRW)는 지우고 계산한다.
 * - 만원·천원·백만원·억 등 배수가 붙은 단위나 그 밖의 문자가 있으면 빈 값(null)으로 처리한다.
 *   ("150만원"에서 단위만 지우면 150원이 되어 버리므로)
 * - 빈 값이면 null → 해당 프로젝트는 표시하지 않는다.
 */
export function parseCost(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  let s = raw.replace(/[,\s]/g, "");
  if (s === "") return null;
  s = s.replace(/^(₩|KRW)/i, "").replace(/(원|KRW)$/i, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

/**
 * 확장자 목록 해석 (설계서 p.7, p.9): 쉼표로 구분, 대소문자 무시, 공백 제거, 앞의 점 제거.
 * "dwg, .SLDDRW" → ["dwg", "slddrw"]
 */
export function parseExtensions(raw: string | null | undefined): string[] {
  if (raw == null) return [];
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const e = part.replace(/\s/g, "").replace(/^\.+/, "").toLowerCase();
    if (e && !out.includes(e)) out.push(e);
  }
  return out;
}

/** 파일 이름의 확장자 (소문자, 점 없이). 없으면 "" */
export function fileExtension(name: string): string {
  const i = name.lastIndexOf(".");
  return i < 0 ? "" : name.slice(i + 1).toLowerCase();
}

/** 비어 있지 않은 문자열이면 앞뒤 공백을 지워 돌려주고, 아니면 null */
export function nonEmpty(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const t = raw.trim();
  return t === "" ? null : t;
}
