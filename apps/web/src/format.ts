/** 화면 표시 형식 */

const num = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 2 });
const fixed2 = new Intl.NumberFormat("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 값 + 단위 없이 숫자만. 원은 천 단위 쉼표, 나머지는 소수 둘째 자리까지 */
export function fmtValue(v: number | null | undefined): string {
  return v == null ? "-" : num.format(v);
}

/** 개선율·달성율: 항상 소수 둘째 자리 (설계서 표 형식 28.57, 100.00) */
export function fmtRate(v: number | null | undefined): string {
  return v == null ? "-" : fixed2.format(v);
}

/** 2025-05-02 → 2025.05.02 (설계서 화면 표기) */
export function fmtDate(v: string | null | undefined): string {
  return v ? v.replaceAll("-", ".") : "-";
}

/** ISO 시각 → 2026.12.22 16:30 (브라우저 시간대) */
export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
