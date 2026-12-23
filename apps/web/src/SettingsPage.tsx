/**
 * 설정 화면 (2-5, 관리자만): config/settings.json 의 모든 항목.
 * 비밀번호는 화면에 내려오지 않는다 — '저장됨/없음'만 보이고, 바꿀 때만 입력한다.
 */
import { useEffect, useMemo, useState } from "react";
import {
  Alert, Box, Button, Card, CardContent, Checkbox, Chip, CircularProgress, FormControl, FormControlLabel, InputLabel,
  MenuItem, Select, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography,
} from "@mui/material";
import type { CardListItem, KpiKey } from "@solko-kpi/core";
import { ApiError, type AdminSettings, type Api, type ConnectionResult } from "./api";

const KEYS: KpiKey[] = ["KPI1", "KPI2", "KPI3", "KPI4"];
const AREA: Record<KpiKey, string> = { KPI1: "P", KPI2: "Q", KPI3: "C", KPI4: "D" };
const EMPTY: Record<KpiKey, CardListItem> = {
  KPI1: { key: "KPI1", name: "제조 리드 타임", unit: "일", before: "", target: "", weight: "", extensions: null },
  KPI2: { key: "KPI2", name: "공정 불량율", unit: "%", before: "", target: "", weight: "", extensions: "" },
  KPI3: { key: "KPI3", name: "제품 원가", unit: "원", before: "", target: "", weight: "", extensions: null },
  KPI4: { key: "KPI4", name: "납기 단축", unit: "일", before: "", target: "", weight: "", extensions: null },
};
const VAR_LABEL: [keyof AdminSettings["variables"], string][] = [
  ["kpi", "KPI 사용"], ["projectNo", "프로젝트번호"], ["projectName", "프로젝트명"],
  ["startDate", "시작일"], ["finishDate", "완료일"], ["targetDate", "납기일"], ["cost", "비용"],
];

function Section({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <Card variant="outlined">
      <CardContent>
        <Typography variant="subtitle1" fontWeight={700}>{title}</Typography>
        {desc && <Typography variant="body2" color="text.secondary" mb={2}>{desc}</Typography>}
        {!desc && <Box mb={2} />}
        {children}
      </CardContent>
    </Card>
  );
}

function PasswordField({ id, label, value, onChange }: {
  id: string; label: string;
  value: { hasPassword: boolean; newPassword?: string; clearPassword?: boolean };
  onChange: (v: { newPassword?: string; clearPassword?: boolean }) => void;
}) {
  return (
    <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" useFlexGap>
      <TextField
        id={id} label={label} type="password" size="small" sx={{ width: 240 }} autoComplete="new-password"
        value={value.newPassword ?? ""} disabled={!!value.clearPassword}
        placeholder={value.hasPassword ? "바꿀 때만 입력" : "입력하면 암호화해서 저장"}
        onChange={(e) => onChange({ newPassword: e.target.value || undefined, clearPassword: false })}
      />
      <Chip size="small" label={value.hasPassword ? "저장됨 (암호화)" : "없음"} color={value.hasPassword ? "success" : "default"} variant="outlined" />
      {value.hasPassword && (
        <FormControlLabel
          control={<Checkbox size="small" checked={!!value.clearPassword} onChange={(e) => onChange({ newPassword: undefined, clearPassword: e.target.checked })} />}
          label={<Typography variant="body2">비밀번호 지우기</Typography>}
        />
      )}
    </Stack>
  );
}

export function SettingsPage({ api, me }: { api: Api; me: string }) {
  const [saved, setSaved] = useState<AdminSettings | null>(null);
  const [s, setS] = useState<AdminSettings | null>(null);
  const [cards, setCards] = useState<Record<KpiKey, { on: boolean; item: CardListItem }> | null>(null);
  const [busy, setBusy] = useState<null | "save" | "test" | "collect">(null);
  const [msg, setMsg] = useState<{ type: "success" | "error" | "info"; text: string; details?: string[] } | null>(null);
  const [conn, setConn] = useState<ConnectionResult | null>(null);

  const load = (x: AdminSettings) => {
    setSaved(x);
    setS(structuredClone(x));
    setCards(Object.fromEntries(KEYS.map((k) => {
      const item = x.cardList.find((c) => c.key === k);
      return [k, { on: !!item, item: structuredClone(item ?? EMPTY[k]) }];
    })) as Record<KpiKey, { on: boolean; item: CardListItem }>);
  };
  useEffect(() => {
    api.adminSettings().then(load, (e: Error) => setMsg({ type: "error", text: e.message }));
  }, [api]);

  const draft = useMemo<AdminSettings | null>(() => {
    if (!s || !cards) return null;
    return { ...s, cardList: KEYS.filter((k) => cards[k].on).map((k) => ({ ...cards[k].item, extensions: k === "KPI2" ? cards[k].item.extensions : null })) };
  }, [s, cards]);
  const dirty = !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved);

  if (!s || !cards || !draft) {
    return msg ? <Alert severity="error">{msg.text}</Alert> : <Stack alignItems="center" py={8}><CircularProgress /></Stack>;
  }

  const set = (f: (x: AdminSettings) => void) => setS((p) => { const n = structuredClone(p!); f(n); return n; });
  const setCard = (k: KpiKey, f: (c: { on: boolean; item: CardListItem }) => void) =>
    setCards((p) => { const n = structuredClone(p!); f(n[k]); return n; });

  const save = async () => {
    setBusy("save"); setMsg(null);
    try {
      const r = await api.saveAdminSettings(draft);
      load(r.settings);
      setMsg({ type: "success", text: r.notice });
    } catch (e) {
      setMsg({ type: "error", text: (e as Error).message, details: e instanceof ApiError ? e.details : undefined });
    } finally { setBusy(null); }
  };
  const test = async () => {
    setBusy("test"); setConn(null);
    try { setConn(await api.testConnection()); } catch (e) { setMsg({ type: "error", text: (e as Error).message }); } finally { setBusy(null); }
  };
  const collect = async () => {
    setBusy("collect"); setMsg(null);
    try {
      const r = await api.collectNow();
      setMsg({ type: r.ok ? "success" : "error", text: r.ok ? `지금 수집: ${r.message}` : `수집 실패: ${r.message}` });
    } catch (e) { setMsg({ type: "error", text: (e as Error).message }); } finally { setBusy(null); }
  };

  return (
    <Stack spacing={2.5} pb={10}>
      <Box>
        <Typography variant="h5" fontWeight={700}>설정</Typography>
        <Typography variant="body2" color="text.secondary">
          config/settings.json · 관리자({s.pdm.admins.join(", ")})만 바꿀 수 있습니다. 저장하면 수집기는 다음 수집부터 반영합니다.
        </Typography>
      </Box>

      {msg && (
        <Alert severity={msg.type} onClose={() => setMsg(null)}>
          {msg.text}
          {msg.details && <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>{msg.details.map((d) => <li key={d}>{d}</li>)}</ul>}
        </Alert>
      )}

      <Section title="Vault와 로그인" desc="수집기가 쓰는 PDM 계정과, 대시보드에 로그인할 수 있는 Vault 그룹입니다.">
        <Stack spacing={2}>
          <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap>
            <TextField id="pdm-vault" label="Vault 이름" size="small" value={s.pdm.vault} onChange={(e) => set((x) => { x.pdm.vault = e.target.value; })} />
            <TextField id="pdm-group" label="로그인 허용 그룹" size="small" value={s.pdm.loginGroup} onChange={(e) => set((x) => { x.pdm.loginGroup = e.target.value; })} helperText="이 그룹의 PDM 계정만 로그인" />
            <TextField
              id="pdm-admins" label="관리자 계정 (쉼표로 구분)" size="small" sx={{ minWidth: 260 }}
              value={s.pdm.admins.join(", ")} onChange={(e) => set((x) => { x.pdm.admins = e.target.value.split(",").map((a) => a.trim()); })}
              helperText={`본인(${me})은 뺄 수 없습니다`}
            />
          </Stack>
          <Stack direction="row" spacing={2} flexWrap="wrap" alignItems="flex-start" useFlexGap>
            <TextField id="pdm-user" label="수집기 PDM 계정" size="small" value={s.pdm.user} onChange={(e) => set((x) => { x.pdm.user = e.target.value; })} helperText="비우면 이 PC의 현재 PDM 로그인 사용 (개발용)" />
            <PasswordField id="pdm-password" label="수집기 PDM 비밀번호" value={s.pdm} onChange={(v) => set((x) => { Object.assign(x.pdm, v); })} />
          </Stack>
        </Stack>
      </Section>

      <Section title="데이터베이스" desc="Vault 데이터베이스 정보입니다. 현재 기능에서는 보관과 연결 테스트에만 씁니다.">
        <Stack spacing={2}>
          <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap>
            <TextField id="db-server" label="서버" size="small" value={s.database.server} onChange={(e) => set((x) => { x.database.server = e.target.value; })} />
            <TextField id="db-name" label="데이터베이스" size="small" value={s.database.name} onChange={(e) => set((x) => { x.database.name = e.target.value; })} />
            <FormControl size="small" sx={{ minWidth: 160 }}>
              <InputLabel id="db-auth-label">인증</InputLabel>
              <Select labelId="db-auth-label" id="db-auth" label="인증" value={s.database.auth} onChange={(e) => set((x) => { x.database.auth = e.target.value as "windows" | "sql"; })}>
                <MenuItem value="windows">Windows 인증</MenuItem>
                <MenuItem value="sql">SQL 계정</MenuItem>
              </Select>
            </FormControl>
          </Stack>
          {s.database.auth === "sql" && (
            <Stack direction="row" spacing={2} flexWrap="wrap" alignItems="flex-start" useFlexGap>
              <TextField id="db-user" label="SQL 계정" size="small" value={s.database.user} onChange={(e) => set((x) => { x.database.user = e.target.value; })} helperText="읽기 전용 계정 권장" />
              <PasswordField id="db-password" label="SQL 비밀번호" value={s.database} onChange={(v) => set((x) => { Object.assign(x.database, v); })} />
            </Stack>
          )}
        </Stack>
      </Section>

      <Section title="카드 목록 (KPI1~4)" desc="PDM 카드 목록과 같은 값을 여기서 관리합니다. 끈 KPI는 대시보드 메뉴에서 빠집니다.">
        <Box sx={{ overflowX: "auto" }}>
          <Table size="small" sx={{ minWidth: 820, "& td": { verticalAlign: "top" } }}>
            <TableHead>
              <TableRow sx={{ "& th": { fontWeight: 700, whiteSpace: "nowrap" } }}>
                <TableCell>사용</TableCell><TableCell>KPI</TableCell><TableCell>지표 명칭</TableCell><TableCell>단위</TableCell>
                <TableCell>개선전</TableCell><TableCell>목표</TableCell><TableCell>가중치</TableCell><TableCell>확장자 (KPI2만)</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {KEYS.map((k) => {
                const c = cards[k];
                const field = (f: keyof CardListItem, w: number, extra?: object) => (
                  <TextField
                    id={`card-${k}-${f}`} size="small" sx={{ width: w }} disabled={!c.on}
                    value={(c.item[f] as string | null) ?? ""} inputProps={{ "aria-label": `${k} ${f}` }}
                    onChange={(e) => setCard(k, (x) => { (x.item as unknown as Record<string, string>)[f] = e.target.value; })}
                    {...extra}
                  />
                );
                return (
                  <TableRow key={k}>
                    <TableCell><Checkbox size="small" checked={c.on} onChange={(e) => setCard(k, (x) => { x.on = e.target.checked; })} inputProps={{ "aria-label": `${k} 사용` }} /></TableCell>
                    <TableCell sx={{ pt: 2, whiteSpace: "nowrap" }}><b>{k}</b> ({AREA[k]})</TableCell>
                    <TableCell>{field("name", 150)}</TableCell>
                    <TableCell>{field("unit", 64)}</TableCell>
                    <TableCell>{field("before", 110)}</TableCell>
                    <TableCell>{field("target", 110)}</TableCell>
                    <TableCell>{field("weight", 70)}</TableCell>
                    <TableCell>{k === "KPI2" ? field("extensions", 270, { placeholder: "예: dwg, slddrw" }) : <Typography color="text.disabled" pt={1}>—</Typography>}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Box>
      </Section>

      <Section title="폴더 데이터 카드 변수 이름" desc="Vault의 변수 이름입니다. 대소문자는 구분하지 않습니다.">
        <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap>
          {VAR_LABEL.map(([k, label]) => (
            <TextField key={k} id={`var-${k}`} label={label} size="small" sx={{ width: 170 }} value={s.variables[k]} onChange={(e) => set((x) => { x.variables[k] = e.target.value; })} />
          ))}
        </Stack>
      </Section>

      <Section title="수집과 서버">
        <Stack direction="row" spacing={2} flexWrap="wrap" alignItems="flex-start" useFlexGap>
          <FormControl size="small" sx={{ minWidth: 140 }}>
            <InputLabel id="refresh-label">수집 주기</InputLabel>
            <Select labelId="refresh-label" id="refresh" label="수집 주기" value={s.refreshMinutes} onChange={(e) => set((x) => { x.refreshMinutes = Number(e.target.value) as 10 | 30 | 60; })}>
              <MenuItem value={10}>10분</MenuItem><MenuItem value={30}>30분</MenuItem><MenuItem value={60}>1시간</MenuItem>
            </Select>
          </FormControl>
          <TextField id="port" label="서버 포트" size="small" type="number" sx={{ width: 170 }} value={s.server.port} onChange={(e) => set((x) => { x.server.port = Number(e.target.value); })} helperText="바꾸면 서버 다시 시작" />
          <TextField id="data-dir" label="데이터 폴더" size="small" sx={{ width: 300 }} value={s.dataDir} onChange={(e) => set((x) => { x.dataDir = e.target.value; })} helperText="config 폴더 기준, 바꾸면 다시 시작 필요" />
        </Stack>
      </Section>

      <Section title="점검" desc="저장된 설정으로 확인합니다. 바꾼 내용은 먼저 저장하세요.">
        <Stack direction="row" spacing={1.5} flexWrap="wrap" useFlexGap>
          <Button variant="outlined" onClick={test} disabled={!!busy}>{busy === "test" ? <CircularProgress size={20} /> : "연결 테스트"}</Button>
          <Button variant="outlined" onClick={collect} disabled={!!busy}>{busy === "collect" ? <CircularProgress size={20} /> : "지금 수집"}</Button>
        </Stack>
        {conn && (
          <Stack spacing={1} mt={2}>
            <Alert severity={conn.pdm.ok ? "success" : "error"}>Vault: {conn.pdm.message}</Alert>
            <Alert severity={conn.database.ok ? "success" : "error"}>데이터베이스: {conn.database.message}</Alert>
          </Stack>
        )}
      </Section>

      {/* 저장 막대 */}
      <Box position="fixed" bottom={0} left={{ xs: 0, md: 240 }} right={0} bgcolor="#fff" borderTop="1px solid" borderColor="divider" px={4} py={1.5} zIndex={10}>
        <Stack direction="row" spacing={1.5} alignItems="center" maxWidth={1400}>
          {dirty ? <Chip size="small" color="warning" label="저장하지 않은 변경이 있습니다" /> : <Typography variant="body2" color="text.secondary">저장된 상태입니다</Typography>}
          <Box flex={1} />
          <Button onClick={() => saved && load(saved)} disabled={!dirty || !!busy}>되돌리기</Button>
          <Button variant="contained" onClick={save} disabled={!dirty || !!busy}>{busy === "save" ? <CircularProgress size={20} color="inherit" /> : "저장"}</Button>
        </Stack>
      </Box>
    </Stack>
  );
}
