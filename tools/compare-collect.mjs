// 수집 결과와 기대값 대조 (2-4 확인, 2-6 대조 검증)
//   node tools/compare-collect.mjs [실제 결과] [기대값]
//   기본: data/collect-result.json  vs  samples/vault-expected-ruleB.json
// 비교: 폴더(ID·경로·상위 KPI·카드 값), 파일(이름별 승인 리비전), 카드 목록, 그리고 core로 계산한 4개 지표 표
import fs from "node:fs";
import { computeKpi, round2 } from "../packages/core/dist/index.js";

const root = new URL("..", import.meta.url);
const actualFile = process.argv[2] ?? new URL("data/collect-result.json", root);
const expectedFile = process.argv[3] ?? new URL("samples/vault-expected-ruleB.json", root);
const A = JSON.parse(fs.readFileSync(actualFile, "utf8").replace(/^\uFEFF/, ""));
const E = JSON.parse(fs.readFileSync(expectedFile, "utf8").replace(/^\uFEFF/, ""));
const diffs = [];
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// 카드 목록
if (!eq(A.cardList.items, E.cardList.items)) diffs.push(`카드 목록이 다름\n  실제 ${JSON.stringify(A.cardList.items)}\n  기대 ${JSON.stringify(E.cardList.items)}`);

// 폴더
const af = new Map(A.folders.map((f) => [f.folderId, f]));
const ef = new Map(E.folders.map((f) => [f.folderId, f]));
for (const [id, e] of ef) {
  const a = af.get(id);
  if (!a) { diffs.push(`폴더 ${id} ${e.path}: 실제 결과에 없음`); continue; }
  for (const k of ["path", "nestedUnder"]) if (!eq(a[k], e[k])) diffs.push(`폴더 ${id} ${k}: 실제 ${JSON.stringify(a[k])} / 기대 ${JSON.stringify(e[k])}`);
  for (const k of Object.keys(e.variables)) if (!eq(a.variables[k], e.variables[k])) diffs.push(`폴더 ${id} ${e.path} 변수 ${k}: 실제 ${JSON.stringify(a.variables[k])} / 기대 ${JSON.stringify(e.variables[k])}`);
  const am = new Map(a.files.map((x) => [x.name.toLowerCase(), x.revisions]));
  const em = new Map(e.files.map((x) => [x.name.toLowerCase(), x.revisions]));
  for (const [n, r] of em) if (!am.has(n)) diffs.push(`폴더 ${id} 파일 없음: ${n}`); else if (!eq(am.get(n), r)) diffs.push(`폴더 ${id} ${n} 리비전: 실제 ${JSON.stringify(am.get(n))} / 기대 ${JSON.stringify(r)}`);
  for (const n of am.keys()) if (!em.has(n)) diffs.push(`폴더 ${id} 기대에 없는 파일: ${n}`);
}
for (const [id, a] of af) if (!ef.has(id)) diffs.push(`기대에 없는 KPI 폴더: ${id} ${a.path}`);

// 지표 표
const table = (r, key) => (computeKpi(r, key) ?? { rows: [] }).rows.map((x) => [x.projectNo, x.fileCount, x.changeCount, round2(x.current), round2(x.improvementRate), round2(x.achievementRate)]);
const kpiResult = {};
for (const key of ["KPI1", "KPI2", "KPI3", "KPI4"]) {
  const a = table(A, key), e = table(E, key);
  kpiResult[key] = eq(a, e);
  if (!kpiResult[key]) diffs.push(`${key} 계산 결과가 다름\n  실제 ${JSON.stringify(a)}\n  기대 ${JSON.stringify(e)}`);
}

console.log(`수집 시각 ${A.collectedAt}, 소요 ${A.durationMs}ms, KPI 폴더 ${A.folders.length}개, 경고 ${A.warnings.length}개`);
console.log(`지표 표 일치: ${Object.entries(kpiResult).map(([k, v]) => `${k} ${v ? "O" : "X"}`).join(", ")}`);
console.log(diffs.length === 0 ? "결과: 기대값과 모두 일치" : `결과: 차이 ${diffs.length}건\n- ${diffs.join("\n- ")}`);
process.exit(diffs.length === 0 ? 0 : 1);
