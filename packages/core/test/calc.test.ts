/**
 * 1-2 계산 로직 테스트.
 * "샘플 기대값" 블록의 숫자는 docs/02-계산-기대값.md 표와 같다 (손계산 값).
 */
import { describe, expect, it } from "vitest";
import sampleJson from "../../../samples/collect-result.sample.json";
import {
  computeKpi,
  daysInclusive,
  deliveryRates,
  listKpis,
  parseCardNumber,
  parseCost,
  parseDate,
  parseExtensions,
  round2,
  standardRates,
  type CollectResult,
  type KpiKey,
  type KpiResult,
  type KpiSearch,
} from "../src/index.js";

const sample = sampleJson as CollectResult;

function calc(key: KpiKey, search?: KpiSearch): KpiResult {
  const r = computeKpi(sample, key, search);
  if (!r) throw new Error(`${key} 없음`);
  return r;
}
/** 표 비교용: [프로젝트번호, 현재, 개선율, 달성율] (소수 둘째 자리 반올림) */
function table(r: KpiResult) {
  return r.rows.map((x) => [x.projectNo, round2(x.current), round2(x.improvementRate), round2(x.achievementRate)]);
}
function reasons(r: KpiResult) {
  return Object.fromEntries(r.excluded.map((e) => [e.projectNo, e.reason]));
}

// ───────── 해석 규칙 ─────────

describe("날짜 해석", () => {
  it("YYYY-MM-DD와 점·빗금 구분, 시각이 붙은 값", () => {
    expect(parseDate("2025-05-02")).toEqual({ y: 2025, m: 5, d: 2 });
    expect(parseDate("2025.10.01")).toEqual({ y: 2025, m: 10, d: 1 });
    expect(parseDate("2025/5/2")).toEqual({ y: 2025, m: 5, d: 2 });
    expect(parseDate(" 2025-05-02 00:00:00 ")).toEqual({ y: 2025, m: 5, d: 2 });
  });
  it("없는 날짜·빈 값은 null", () => {
    expect(parseDate("2025-13-01")).toBeNull();
    expect(parseDate("2025-02-30")).toBeNull();
    expect(parseDate("")).toBeNull();
    expect(parseDate(null)).toBeNull();
  });
  it("당일 포함 (요구사항 11), 주말·월 경계 포함", () => {
    const d = (s: string) => parseDate(s)!;
    expect(daysInclusive(d("2025-10-01"), d("2025-10-01"))).toBe(1);
    expect(daysInclusive(d("2025-05-02"), d("2025-05-31"))).toBe(30);
    expect(daysInclusive(d("2024-12-15"), d("2025-01-03"))).toBe(20);
    expect(daysInclusive(d("2024-02-28"), d("2024-03-01"))).toBe(3); // 윤년
  });
});

describe("비용(Cost) 해석 (p.8)", () => {
  it("쉼표·공백·금액 단위(원, ₩, KRW) 제거", () => {
    expect(parseCost("1,500,000")).toBe(1_500_000);
    expect(parseCost("1000000 원")).toBe(1_000_000);
    expect(parseCost("₩1,000")).toBe(1000);
    expect(parseCost("2000 KRW")).toBe(2000);
  });
  it("만원·천원 등 배수 단위, 그 밖의 문자는 빈 값", () => {
    expect(parseCost("150만원")).toBeNull();
    expect(parseCost("3천원")).toBeNull();
    expect(parseCost("1.5백만원")).toBeNull();
    expect(parseCost("abc")).toBeNull();
    expect(parseCost("-1000")).toBeNull();
  });
  it("빈 값", () => {
    expect(parseCost("  ")).toBeNull();
    expect(parseCost(null)).toBeNull();
  });
});

describe("카드 목록 값 해석", () => {
  it("숫자 (쉼표 허용)", () => {
    expect(parseCardNumber("2,000,000")).toBe(2_000_000);
    expect(parseCardNumber(" 0.3 ")).toBe(0.3);
    expect(parseCardNumber("")).toBeNull();
    expect(parseCardNumber("없음")).toBeNull();
  });
  it("확장자: 쉼표 구분, 대소문자 무시, 공백·점 제거, 중복 제거", () => {
    expect(parseExtensions("dwg, .SLDDRW")).toEqual(["dwg", "slddrw"]);
    expect(parseExtensions(" DWG ,dwg,, s l d d r w ")).toEqual(["dwg", "slddrw"]);
    expect(parseExtensions(null)).toEqual([]);
  });
});

// ───────── 개선율·달성율 규칙 ─────────

describe("P·Q·C 공통 식과 예외", () => {
  it("기본 식", () => {
    const r = standardRates(40, 30, 30);
    expect(r.improvementRate).toBe(25);
    expect(r.achievementRate).toBe(100);
  });
  it("개선전 = 개선후 → 0% (요구사항 4)", () => {
    expect(standardRates(40, 30, 40)).toEqual({ improvementRate: 0, achievementRate: 0 });
  });
  it("개선전 = 0 → 0% (요구사항 9)", () => {
    expect(standardRates(0, 10, 5)).toEqual({ improvementRate: 0, achievementRate: 0 });
  });
  it("개선전 = 목표 → 개선율·달성율 모두 0% (요구사항 9 문구대로)", () => {
    expect(standardRates(30, 30, 20)).toEqual({ improvementRate: 0, achievementRate: 0 });
  });
  it("상하한 없음, 음수 그대로 (요구사항 5)", () => {
    const r = standardRates(20, 10, 50);
    expect(r.improvementRate).toBe(-150);
    expect(r.achievementRate).toBe(-300);
  });
  it("카드 목록 값이 없으면 null (화면에 '-')", () => {
    expect(standardRates(null, 30, 20)).toEqual({ improvementRate: null, achievementRate: null });
    expect(standardRates(40, null, 20)).toEqual({ improvementRate: 50, achievementRate: null });
  });
});

describe("D 식과 예외 (p.8)", () => {
  it("기본 식", () => {
    const r = deliveryRates(36, 6, 5, false);
    expect(round2(r.improvementRate)).toBe(16.67);
    expect(r.achievementRate).toBe(120);
  });
  it("목표 = 0 → 달성율 0%", () => {
    expect(deliveryRates(36, 6, 0, false).achievementRate).toBe(0);
  });
  it("납기일 = 시작일 → 0% (요구사항 9)", () => {
    expect(deliveryRates(1, -19, 5, true)).toEqual({ improvementRate: 0, achievementRate: 0 });
  });
  it("목표가 없으면 달성율 null", () => {
    expect(deliveryRates(36, 6, null, false).achievementRate).toBeNull();
  });
});

// ───────── 샘플 기대값 (docs/02-계산-기대값.md) ─────────

describe("샘플 기대값 — 검색 조건 없음", () => {
  it("P 제조 리드 타임", () => {
    const r = calc("KPI1");
    expect(table(r)).toEqual([
      ["PRJ2412-04", 20, 50, 200],
      ["PRJ2505-01", 30, 25, 100],
      ["PRJ2506-02", 40, 0, 0],
      ["PRJ2510-06", 1, 97.5, 390],
    ]);
    expect(reasons(r)).toMatchObject({
      "PRJ2507-03": "완료일 없음 (진행 중)",
      "PRJ2511-07": "시작일 형식 오류",
    });
  });

  it("중첩 KPI 폴더는 최상위 프로젝트별 한 줄로 묶음", () => {
    const r = calc("KPI1");
    const nested = r.excluded.filter((e) => e.nestedCount != null);
    expect(nested).toHaveLength(1);
    expect(nested[0]).toMatchObject({ folderId: 101, nestedCount: 1 });
    expect(nested[0].reason).toContain("하위 KPI 폴더 1개");
    expect(r.excluded.some((e) => e.projectNo === "SUB-99")).toBe(false);
  });

  it("하위 KPI 폴더가 여러 단계·여러 개여도 맨 위 프로젝트 한 줄", () => {
    const base = structuredClone(sample);
    const top = base.folders.find((f) => f.folderId === 101)!;
    const mk = (id: number, under: number) => ({ ...structuredClone(top), folderId: id, nestedUnder: under, path: `${top.path}\\sub${id}` });
    base.folders.push(mk(901, 101), mk(902, 901), mk(903, 902));
    const r = computeKpi(base, "KPI1")!;
    const nested = r.excluded.filter((e) => e.nestedCount != null);
    expect(nested).toEqual([expect.objectContaining({ folderId: 101, nestedCount: 4 })]);
  });

  it("Q 공정 불량율", () => {
    const r = calc("KPI2");
    expect(table(r)).toEqual([
      ["PRJ2412-04", 100, -400, -800],
      ["PRJ2505-01", 50, -150, -300],
      ["PRJ2506-02", 25, -25, -50],
      ["PRJ2511-07", 100, -400, -800],
    ]);
    const counts = r.rows.map((x) => [x.projectNo, x.fileCount, x.changeCount]);
    expect(counts).toEqual([
      ["PRJ2412-04", 2, 2], // 같은 이름 part.DWG 제외
      ["PRJ2505-01", 2, 1], // 미승인 COVER.dwg, 확장자 외 MANUAL.pdf 제외
      ["PRJ2506-02", 4, 1],
      ["PRJ2511-07", 1, 1],
    ]);
    expect(reasons(r)).toMatchObject({ "PRJ2507-03": "승인 파일 없음", "PRJ2510-06": "승인 파일 없음" });
  });

  it("C 제품 원가", () => {
    const r = calc("KPI3");
    expect(table(r)).toEqual([
      ["PRJ2505-01", 1_500_000, 25, 100],
      ["PRJ2507-03", 1_000_000, 50, 200],
      ["PRJ2510-06", 2_000_000, 0, 0],
    ]);
    expect(r.rows.map((x) => x.fileCount)).toEqual([3, 2, 0]);
    expect(reasons(r)).toMatchObject({
      "PRJ2506-02": "비용 형식 오류 (빈 값 처리)",
      "PRJ2412-04": "비용 없음",
      "PRJ2511-07": "비용 형식 오류 (빈 값 처리)",
    });
  });

  it("D 납기 단축", () => {
    const r = calc("KPI4");
    expect(table(r)).toEqual([
      ["PRJ2412-04", -19, 0, 0],
      ["PRJ2505-01", 6, 16.67, 120],
      ["PRJ2506-02", -5, -14.29, -100],
      ["PRJ2510-06", 4, 80, 80],
    ]);
    expect(reasons(r)).toMatchObject({ "PRJ2507-03": "완료일 없음 (진행 중)", "PRJ2511-07": "시작일 형식 오류" });
  });

  it("프로젝트번호·명이 비어 있으면 폴더 이름", () => {
    const row = calc("KPI1").rows.find((x) => x.folderId === 106)!;
    expect(row.projectNo).toBe("PRJ2510-06");
    expect(row.projectName).toBe("PRJ2510-06");
    expect(row.startDate).toBe("2025-10-01");
  });
});

describe("샘플 기대값 — 검색 (선택한 시점 이후 시작)", () => {
  const nos = (r: KpiResult) => r.rows.map((x) => x.projectNo);
  it("연도 2025", () => {
    const r = calc("KPI2", { basis: "year", from: "2025" });
    expect(nos(r)).toEqual(["PRJ2505-01", "PRJ2506-02"]);
    expect(reasons(r)).toMatchObject({
      "PRJ2412-04": "검색 기간 이전 시작 (2024-12-15)",
      "PRJ2511-07": "시작일 없음 또는 형식 오류 (검색 기준)",
    });
  });
  it("월 2025-06", () => {
    expect(nos(calc("KPI3", { basis: "month", from: "2025-06" }))).toEqual(["PRJ2507-03", "PRJ2510-06"]);
  });
  it("일 2025-07-22 (당일 시작 포함)", () => {
    expect(nos(calc("KPI4", { basis: "day", from: "2025-07-22" }))).toEqual(["PRJ2510-06"]);
  });
  it("잘못된 검색 날짜는 오류", () => {
    expect(() => calc("KPI1", { basis: "day", from: "2025-02-30" })).toThrow();
  });
});

describe("KPI 탭 (카드 목록에 있는 것만, KPI1=P … KPI4=D)", () => {
  it("4개 모두", () => {
    expect(listKpis(sample).map((k) => `${k.key}:${k.area}`)).toEqual(["KPI1:P", "KPI2:Q", "KPI3:C", "KPI4:D"]);
  });
  it("KPI1, KPI3만 있으면 2개, 없는 KPI 계산은 null", () => {
    const two: CollectResult = {
      ...sample,
      cardList: { ...sample.cardList, items: sample.cardList.items.filter((i) => i.key === "KPI3" || i.key === "KPI1") },
    };
    expect(listKpis(two).map((k) => k.area)).toEqual(["P", "C"]);
    expect(computeKpi(two, "KPI2")).toBeNull();
  });
});
