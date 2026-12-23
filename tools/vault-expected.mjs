// 2-2 기대값 계산: 실제 Vault 데이터(GUNYANG) + 테스트 폴더(KPI_TEST_01~06, ID 1803~1808) → core 엔진으로 계산
// 확정 규칙 B: 이름 있는 리비전만, 같은 이름은 한 번. 결과는 samples/vault-expected-ruleB.json
// 실행: npm run build -w packages/core 후 node tools/vault-expected.mjs samples/vault-snapshot-gunyang.tsv
import fs from "node:fs";
import { computeKpi, round2 } from "../packages/core/dist/index.js";
const tsv = fs.readFileSync(process.argv[2], "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/).slice(1);
const raw = tsv.map((l) => { const [folder, file, ext, cur, ver, state, revs] = l.split("\t");
  return { folder, file, ext, state, revs: (revs ?? "").match(/\[[^\]]*\]v\d+/g)?.map((r) => r.slice(1, r.indexOf("]"))) ?? [] }; });

const rules = {
  A: (r) => r,                                                            // 리비전 항목 그대로 (빈 이름·중복 포함)
  B: (r) => [...new Set(r.map((x) => x.trim()).filter((x) => x))],         // 이름 있는 리비전만, 같은 이름은 1번
};
const card = { source: "pdm", items: [
  { key: "KPI1", name: "제조 리드 타임", unit: "일", before: "90", target: "70", weight: "0.3", extensions: null },
  { key: "KPI2", name: "공정 불량율", unit: "%", before: "20", target: "12", weight: "0.3", extensions: "sldasm, sldprt, slddrw, dwg" },
  { key: "KPI3", name: "제품 원가", unit: "원", before: "650000", target: "450000", weight: "0.2", extensions: null },
  { key: "KPI4", name: "납기 단축", unit: "일", before: "0", target: "5", weight: "0.2", extensions: null } ] };
const V = (no, nm, s, f, t, c) => ({ projectNo: no, projectName: nm, startDate: s, finishDate: f, targetDate: t, cost: c });
const tests = [
  [1803, "KPI_TEST_01", V("KPI-T01", "정상·개선전=개선후", "2026-03-02", "2026-05-30", "2026-06-05", "450,000")],
  [1804, "KPI_TEST_02", V("KPI-T02", "진행 중", "2026-10-05", null, "2026-12-31", "1,000,000원")],
  [1805, "KPI_TEST_03", V("KPI-T03", "납기 지연·만원 입력", "2026-04-01", "2026-07-15", "2026-07-10", "50만원")],
  [1806, "KPI_TEST_04", V("KPI-T04", "작년 시작", "2025-11-20", "2026-01-10", "2026-01-20", "300000")],
  [1808, "KPI_TEST_06", V("KPI-T06", "납기일=시작일·비용 없음", "2026-08-03", "2026-08-20", "2026-08-03", null)],
];
function result(rule) {
  const files = raw.filter((f) => ["sldasm","sldprt","slddrw","dwg"].includes(f.ext))
    .map((f, i) => ({ fileId: i + 1, name: f.file, folderPath: f.folder, revisions: rules[rule](f.revs) }));
  return { schemaVersion: "1.0", collectedAt: "2026-12-23T10:00:00+09:00", durationMs: 0, vault: "PDM_DEMO", cardList: card, warnings: [],
    folders: [
      { folderId: 1298, path: "\\PROJECT\\GUNYANG", name: "GUNYANG", nestedUnder: null, variables: V(null, null, "2026-09-01", "2026-12-01", "2026-12-10", "400000"), files },
      { folderId: 1299, path: "\\PROJECT\\GUNYANG\\2202", name: "2202", nestedUnder: 1298, variables: V(null, null, "2026-09-01", "2026-12-01", "2026-12-10", "400000"), files: [] },
      ...tests.map(([id, name, v]) => ({ folderId: id, path: `\\PROJECT\\KPI_TEST\\${name}`, name, nestedUnder: null, variables: v, files: [] })) ] };
}
const out = {};
for (const rule of ["A", "B"]) {
  const r = result(rule); out[rule] = {};  // 확정 규칙: B (2026.12.23)
  if (rule === "B") fs.writeFileSync(new URL(`../samples/vault-expected-rule${rule}.json`, import.meta.url), JSON.stringify(r, null, 2));
  for (const key of ["KPI1","KPI2","KPI3","KPI4"]) for (const [tag, s] of [["all", undefined], ["2026", { basis: "year", from: "2026" }]]) {
    const k = computeKpi(r, key, s);
    out[rule][`${key}/${tag}`] = { rows: k.rows.map((x) => [x.projectNo, x.fileCount, x.changeCount, round2(x.current), round2(x.improvementRate), round2(x.achievementRate)]), excluded: k.excluded.map((e) => [e.projectNo, e.reason]) };
  }
}
// GUNYANG 파일 분류 (확장자별, 규칙별)
for (const rule of ["A","B"]) {
  const by = {};
  for (const f of raw.filter((f) => ["sldasm","sldprt","slddrw","dwg"].includes(f.ext))) {
    const n = rules[rule](f.revs).length; const k = f.ext;
    by[k] ??= { files: 0, approved: 0, changes: 0 }; by[k].files++; if (n > 0) { by[k].approved++; by[k].changes += n - 1; }
  }
  out[rule].gunyangByExt = by;
}
console.log(JSON.stringify(out, null, 1));
