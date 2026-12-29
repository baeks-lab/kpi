/**
 * 지표별 화면 UQ-001 ~ UQ-004 (설계서 p.10~13)
 * - 목표값 대비 현재값 그래프 (Y축 = 개선후 단위, 목표선 고정)
 * - 검색: 프로젝트 시작일 기준, 선택한 연도/월/일 이후
 * - 표: 지표별 열 구성
 */
import { useEffect, useMemo, useState } from "react";
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Box, Card, CardContent, Chip, FormControl, InputLabel,
  MenuItem, Select, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TablePagination, TableRow, Typography,
} from "@mui/material";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import dayjs, { type Dayjs } from "dayjs";
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { KpiKey, KpiResult, KpiRow, KpiSearch, SearchBasis } from "@solko-kpi/core";
import type { Api } from "./api";
import { fmtDate, fmtRate, fmtValue } from "./format";

const SCREEN_NO: Record<KpiKey, string> = { KPI1: "UQ-001", KPI2: "UQ-002", KPI3: "UQ-003", KPI4: "UQ-004" };

interface Column {
  label: (r: KpiResult) => string;
  cell: (row: KpiRow, r: KpiResult) => string;
  align?: "left" | "right" | "center";
  rate?: boolean;
}

const C = {
  start: { label: () => "시작일", cell: (x) => fmtDate(x.startDate), align: "center" },
  finish: { label: () => "완료일", cell: (x) => fmtDate(x.finishDate), align: "center" },
  due: { label: () => "납기일", cell: (x) => fmtDate(x.targetDate), align: "center" },
  files: { label: () => "파일 수", cell: (x) => fmtValue(x.fileCount), align: "right" },
  changes: { label: () => "변경 횟수", cell: (x) => fmtValue(x.changeCount), align: "right" },
  target: { label: (r) => `목표 (${r.unit})`, cell: (_x, r) => fmtValue(r.target), align: "right" },
  current: { label: (r) => `현재 (${r.unit})`, cell: (x) => fmtValue(x.current), align: "right" },
  imp: { label: () => "개선율 (%)", cell: (x) => fmtRate(x.improvementRate), align: "right", rate: true },
  ach: { label: () => "달성율 (%)", cell: (x) => fmtRate(x.achievementRate), align: "right", rate: true },
} satisfies Record<string, Column>;

/** 설계서 화면별 표 열 */
const COLUMNS: Record<KpiKey, Column[]> = {
  KPI1: [C.start, C.finish, C.target, C.current, C.imp, C.ach],
  KPI2: [C.files, C.changes, C.target, C.current, C.imp, C.ach],
  KPI3: [C.files, C.target, C.current, C.imp, C.ach],
  KPI4: [C.start, C.due, C.finish, C.target, C.current, C.imp, C.ach],
};

type BasisChoice = "all" | SearchBasis;
const BASIS_LABEL: Record<BasisChoice, string> = { all: "전체", year: "연도", month: "월", day: "일" };
const VIEWS = { year: ["year"], month: ["year", "month"], day: ["year", "month", "day"] } as const;
const FORMAT = { year: "YYYY", month: "YYYY.MM", day: "YYYY.MM.DD" } as const;

function toSearch(basis: BasisChoice, date: Dayjs | null): KpiSearch | undefined {
  if (basis === "all" || !date || !date.isValid()) return undefined;
  const from = basis === "year" ? date.format("YYYY") : basis === "month" ? date.format("YYYY-MM") : date.format("YYYY-MM-DD");
  return { basis, from };
}

function searchText(s: KpiSearch | undefined): string {
  if (!s) return "전체 기간";
  return `${s.from.replaceAll("-", ".")} 이후 시작`;
}

export function KpiPage({ api, kpiKey, reloadToken }: { api: Api; kpiKey: KpiKey; reloadToken: number }) {
  const [basis, setBasis] = useState<BasisChoice>("year"); // 기본: 연도, 올해
  const [date, setDate] = useState<Dayjs | null>(dayjs().startOf("year"));
  const [result, setResult] = useState<KpiResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const search = useMemo(() => toSearch(basis, date), [basis, date]);

  useEffect(() => {
    let alive = true;
    setError(null);
    api.kpi(kpiKey, search).then(
      (r) => { if (alive) { setResult(r); setPage(0); } },
      (e: Error) => { if (alive) { setResult(null); setError(e.message); } },
    );
    return () => { alive = false; };
  }, [api, kpiKey, search, reloadToken]);

  const cols = COLUMNS[kpiKey];
  const shown = result?.rows.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage) ?? [];

  return (
    <Stack spacing={2.5}>
      {/* 제목 + 검색 */}
      <Stack direction={{ xs: "column", md: "row" }} spacing={2} alignItems={{ md: "center" }} justifyContent="space-between">
        <Box>
          <Typography variant="h5" fontWeight={700}>
            {result ? `${result.name} (${result.area})` : " "}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {SCREEN_NO[kpiKey]} · {searchText(search)}
            {result && ` · 프로젝트 ${result.rows.length}건`}
          </Typography>
        </Box>
        <Stack direction="row" spacing={1.5}>
          <FormControl size="small" sx={{ minWidth: 110 }}>
            <InputLabel id="basis-label">검색 구분</InputLabel>
            <Select labelId="basis-label" label="검색 구분" value={basis} onChange={(e) => setBasis(e.target.value as BasisChoice)}>
              {(Object.keys(BASIS_LABEL) as BasisChoice[]).map((b) => (
                <MenuItem key={b} value={b}>{BASIS_LABEL[b]}</MenuItem>
              ))}
            </Select>
          </FormControl>
          <DatePicker
            label="검색 날짜"
            value={date}
            onChange={setDate}
            disabled={basis === "all"}
            views={basis === "all" ? ["year"] : [...VIEWS[basis]]}
            openTo={basis === "day" ? "day" : basis === "month" ? "month" : "year"}
            format={basis === "all" ? "YYYY" : FORMAT[basis]}
            slotProps={{ textField: { size: "small", sx: { width: 170 } } }}
          />
        </Stack>
      </Stack>

      {error && <Alert severity="error">{error}</Alert>}

      {/* 그래프 */}
      <Card variant="outlined">
        <CardContent>
          <Stack direction="row" justifyContent="space-between" alignItems="center" mb={1}>
            <Typography variant="subtitle1" fontWeight={700}>목표 대비 현재</Typography>
            {result && (
              <Stack direction="row" spacing={1}>
                {result.before != null && <Chip size="small" variant="outlined" label={`개선전 ${fmtValue(result.before)}${result.unit}`} />}
                {result.target != null && <Chip size="small" color="warning" label={`목표 ${fmtValue(result.target)}${result.unit}`} />}
              </Stack>
            )}
          </Stack>
          <Box height={300}>
            {result && result.rows.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={result.rows} margin={{ top: 24, right: 24, left: 8, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="projectNo" tick={{ fontSize: 12 }} />
                  <YAxis
                    allowDecimals={result.unit === "%"}
                    tick={{ fontSize: 12 }}
                    width={result.unit === "원" ? 90 : 56}
                    tickFormatter={(v: number) => fmtValue(v)}
                    label={{ value: `(${result.unit})`, position: "top", offset: 12, fontSize: 12 }}
                  />
                  <Tooltip
                    formatter={(v) => [`${fmtValue(Number(v))} ${result.unit}`, "현재"]}
                    labelFormatter={(no) => {
                      const r = result.rows.find((x) => x.projectNo === no);
                      return r ? `${r.projectNo} · ${r.projectName}` : String(no);
                    }}
                  />
                  <Bar dataKey="current" name="현재" fill="#1976d2" maxBarSize={56} radius={[3, 3, 0, 0]} />
                  {result.target != null && (
                    <ReferenceLine
                      y={result.target}
                      stroke="#ed6c02"
                      strokeWidth={2}
                      strokeDasharray="6 4"
                      ifOverflow="extendDomain"
                      label={{ value: `목표 ${fmtValue(result.target)}`, position: "insideTopRight", fill: "#ed6c02", fontSize: 12 }}
                    />
                  )}
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <Stack height="100%" alignItems="center" justifyContent="center">
                <Typography color="text.secondary">{result ? "조건에 맞는 프로젝트가 없습니다" : "불러오는 중…"}</Typography>
              </Stack>
            )}
          </Box>
        </CardContent>
      </Card>

      {/* 표 */}
      <Card variant="outlined">
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow sx={{ "& th": { fontWeight: 700, whiteSpace: "nowrap", bgcolor: "grey.50" } }}>
                <TableCell align="center">No</TableCell>
                <TableCell>프로젝트번호</TableCell>
                <TableCell>프로젝트명</TableCell>
                {result && cols.map((c, i) => <TableCell key={i} align={c.align}>{c.label(result)}</TableCell>)}
              </TableRow>
            </TableHead>
            <TableBody>
              {result && shown.map((row, i) => (
                <TableRow key={row.folderId} hover>
                  <TableCell align="center">{page * rowsPerPage + i + 1}</TableCell>
                  <TableCell sx={{ whiteSpace: "nowrap" }}>{row.projectNo}</TableCell>
                  <TableCell>{row.projectName}</TableCell>
                  {cols.map((c, j) => {
                    const text = c.cell(row, result);
                    const negative = c.rate && text.startsWith("-") && text !== "-";
                    return (
                      <TableCell key={j} align={c.align} sx={{ whiteSpace: "nowrap", color: negative ? "error.main" : undefined, fontVariantNumeric: "tabular-nums" }}>
                        {text}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
              {result && result.rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={3 + cols.length} align="center" sx={{ py: 4, color: "text.secondary" }}>
                    조건에 맞는 프로젝트가 없습니다
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
        <TablePagination
          component="div"
          count={result?.rows.length ?? 0}
          page={page}
          onPageChange={(_e, p) => setPage(p)}
          rowsPerPage={rowsPerPage}
          onRowsPerPageChange={(e) => { setRowsPerPage(Number(e.target.value)); setPage(0); }}
          rowsPerPageOptions={[10, 20, 50]}
          labelRowsPerPage="최대 행"
          labelDisplayedRows={({ from, to, count }) => `${from}-${to} / ${count}`}
        />
      </Card>

      {/* 표시하지 않은 프로젝트 (검증용) */}
      {result && result.excluded.length > 0 && (
        <Accordion variant="outlined" disableGutters sx={{ "&:before": { display: "none" } }}>
          <AccordionSummary expandIcon={<span aria-hidden>▾</span>}>
            <Typography variant="body2" color="text.secondary">
              {(() => {
                // 하위 KPI 폴더 묶음 줄은 '빠진 프로젝트'가 아니므로 따로 센다
                const missing = result.excluded.filter((e) => e.nestedCount == null).length;
                const sub = result.excluded.reduce((n, e) => n + (e.nestedCount ?? 0), 0);
                return `표시하지 않은 프로젝트 ${missing}건` + (sub > 0 ? ` · 하위 KPI 폴더 ${sub}개` : "");
              })()}
            </Typography>
          </AccordionSummary>
          <AccordionDetails sx={{ pt: 0 }}>
            <Table size="small">
              <TableBody>
                {/* 실제로 빠진 프로젝트를 먼저, 하위 KPI 폴더 묶음은 뒤에 흐리게 */}
                {[...result.excluded]
                  .sort((a, b) => Number(a.nestedCount != null) - Number(b.nestedCount != null))
                  .map((e) => (
                    <TableRow key={`${e.nestedCount != null ? "n" : "x"}-${e.folderId}`}>
                      <TableCell sx={{ width: 160, whiteSpace: "nowrap", color: e.nestedCount != null ? "text.disabled" : undefined }}>{e.projectNo}</TableCell>
                      <TableCell sx={{ color: e.nestedCount != null ? "text.disabled" : "text.secondary" }}>{e.reason}</TableCell>
                    </TableRow>
                  ))}
              </TableBody>
            </Table>
          </AccordionDetails>
        </Accordion>
      )}
    </Stack>
  );
}
