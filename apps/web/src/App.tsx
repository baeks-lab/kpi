/**
 * 공통 화면 틀: 로그인 확인 → 왼쪽 메뉴(카드 목록에 등록된 KPI만 + 관리자는 설정),
 * 위쪽 수집 상태·갱신 주기·사용자, 본문(지표 화면 또는 설정 화면).
 * 주소: #KPI1 ~ #KPI4, #settings
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert, Box, Button, Chip, CircularProgress, Divider, FormControl, List, ListItemButton, ListItemText, MenuItem, Select, Stack, Tooltip, Typography,
} from "@mui/material";
import type { KpiKey, KpiSummary } from "@solko-kpi/core";
import { IS_DEMO, authEvents, type Api, type Me, type Status } from "./api";
import { fmtDateTime } from "./format";
import { KpiPage } from "./KpiPage";
import { LoginPage } from "./LoginPage";
import { SettingsPage } from "./SettingsPage";

const STATUS_POLL_MS = 60_000; // 1분마다 수집 상태 확인 (docs/03-API.md)

type View = KpiKey | "settings";

function viewFromHash(): View | null {
  if (/^#\/?settings$/i.test(window.location.hash)) return "settings";
  const m = /^#\/?(KPI[1-4])$/i.exec(window.location.hash);
  return m ? (m[1].toUpperCase() as KpiKey) : null;
}

/** 로그인 확인 후 대시보드를 보여 준다 */
export function App({ api }: { api: Api }) {
  const [me, setMe] = useState<Me | null | undefined>(undefined); // undefined = 확인 중
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    api.me().then(setMe, () => setMe(null));
    const onLogout = (e: Event) => { setNotice((e as CustomEvent<string>).detail ?? null); setMe(null); };
    authEvents.addEventListener("logout", onLogout);
    return () => authEvents.removeEventListener("logout", onLogout);
  }, [api]);

  if (me === undefined) return <Stack height="100vh" alignItems="center" justifyContent="center"><CircularProgress /></Stack>;
  if (me === null) return <LoginPage api={api} notice={notice} onLogin={(m) => { setNotice(null); setMe(m); }} />;
  return <Dashboard api={api} me={me} onLogout={() => { api.logout().finally(() => { setNotice(null); setMe(null); }); }} />;
}

function Dashboard({ api, me, onLogout }: { api: Api; me: Me; onLogout: () => void }) {
  const [kpis, setKpis] = useState<KpiSummary[] | null>(null);
  const [active, setActive] = useState<View | null>(viewFromHash());
  const [status, setStatus] = useState<Status | null>(null);
  const [refresh, setRefresh] = useState<{ value: number; choices: number[] } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const lastCollected = useRef<string | null>(null);

  const loadKpis = useCallback(() => {
    api.kpis().then(
      (r) => { setKpis(r.items); setLoadError(null); },
      (e: Error) => setLoadError(e.message),
    );
  }, [api]);

  // 처음 불러오기
  useEffect(() => {
    loadKpis();
    api.settings().then((s) => setRefresh({ value: s.refreshMinutes, choices: s.choices }), () => {});
  }, [api, loadKpis]);

  // 수집 상태 확인 → 수집 시각이 바뀌면 메뉴와 표를 다시 불러온다
  useEffect(() => {
    const check = () =>
      api.status().then((s) => {
        setStatus(s);
        if (lastCollected.current !== null && s.lastCollectedAt !== lastCollected.current) {
          loadKpis();
          setReloadToken((t) => t + 1);
        }
        lastCollected.current = s.lastCollectedAt;
      }, () => {});
    check();
    const id = window.setInterval(check, STATUS_POLL_MS);
    return () => window.clearInterval(id);
  }, [api, loadKpis]);

  // 주소(#KPI1)와 선택 메뉴 맞추기
  useEffect(() => {
    const onHash = () => setActive(viewFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    if (!kpis || kpis.length === 0) return;
    if (active === "settings" && me.admin) return;
    if (!active || !kpis.some((k) => k.key === active)) window.location.hash = `#${kpis[0].key}`;
  }, [kpis, active, me.admin]);

  const changeRefresh = (m: number) => {
    api.saveRefresh(m).then((s) => setRefresh({ value: s.refreshMinutes, choices: s.choices }), () => {});
  };

  return (
    <Box display="flex" minHeight="100vh" bgcolor="#f5f7fa">
      {/* 왼쪽 메뉴 */}
      <Box component="nav" width={240} flexShrink={0} bgcolor="#fff" borderRight="1px solid" borderColor="divider" display="flex" flexDirection="column">
        <Box px={3} pt={3} pb={2}>
          <Typography fontSize={15} fontWeight={700} letterSpacing={1} color="text.secondary">SOLKO</Typography>
          <Typography fontSize={22} fontWeight={800} color="primary.dark" lineHeight={1.2}>KPI Dashboard</Typography>
        </Box>
        <List sx={{ px: 1.5 }}>
          {kpis?.map((k) => (
            <ListItemButton
              key={k.key}
              selected={k.key === active}
              onClick={() => { window.location.hash = `#${k.key}`; }}
              sx={{ borderRadius: 1.5, mb: 0.5 }}
            >
              <Box
                width={26} height={26} mr={1.5} borderRadius={1} display="flex" alignItems="center" justifyContent="center"
                fontSize={13} fontWeight={700}
                bgcolor={k.key === active ? "primary.main" : "grey.200"} color={k.key === active ? "#fff" : "text.secondary"}
              >
                {k.area}
              </Box>
              <ListItemText primary={k.name} primaryTypographyProps={{ fontSize: 14, fontWeight: k.key === active ? 700 : 500 }} />
            </ListItemButton>
          ))}
        </List>
        {me.admin && (
          <>
            <Divider sx={{ mx: 2, my: 1 }} />
            <List sx={{ px: 1.5 }}>
              <ListItemButton selected={active === "settings"} onClick={() => { window.location.hash = "#settings"; }} sx={{ borderRadius: 1.5 }}>
                <Box width={26} height={26} mr={1.5} borderRadius={1} display="flex" alignItems="center" justifyContent="center" fontSize={15}
                  bgcolor={active === "settings" ? "primary.main" : "grey.200"} color={active === "settings" ? "#fff" : "text.secondary"}>⚙</Box>
                <ListItemText primary="설정" primaryTypographyProps={{ fontSize: 14, fontWeight: active === "settings" ? 700 : 500 }} />
              </ListItemButton>
            </List>
          </>
        )}
        <Box mt="auto" p={3}>
          <Typography variant="caption" color="text.secondary">Copyright 2026. SOLKO.</Typography>
        </Box>
      </Box>

      {/* 본문 */}
      <Box flex={1} minWidth={0}>
        {/* 수집 상태 줄 */}
        <Stack direction="row" alignItems="center" spacing={2} px={4} py={1.5} bgcolor="#fff" borderBottom="1px solid" borderColor="divider">
          {IS_DEMO && <Chip size="small" color="secondary" label="미리보기 · 샘플 데이터" />}
          <Typography variant="body2" color="text.secondary">
            마지막 수집 <b>{fmtDateTime(status?.lastCollectedAt)}</b>
            {status?.durationMs != null && ` (${(status.durationMs / 1000).toFixed(1)}초)`}
          </Typography>
          <Box flex={1} />
          <Typography variant="body2" color="text.secondary">자동 갱신</Typography>
          <Tooltip title={me.admin ? "" : "관리자만 바꿀 수 있습니다"}>
            <FormControl size="small">
              <Select value={refresh?.value ?? ""} disabled={!me.admin} onChange={(e) => changeRefresh(Number(e.target.value))} sx={{ fontSize: 14, minWidth: 96 }}>
                {(refresh?.choices ?? [10, 30, 60]).map((m) => (
                  <MenuItem key={m} value={m}>{m === 60 ? "1시간" : `${m}분`}</MenuItem>
                ))}
              </Select>
            </FormControl>
          </Tooltip>
          <Divider orientation="vertical" flexItem />
          <Typography variant="body2"><b>{me.fullName ?? me.user}</b>{me.fullName && <Typography component="span" variant="body2" color="text.secondary"> ({me.user})</Typography>}</Typography>
          {me.admin && <Chip size="small" label="관리자" variant="outlined" />}
          <Button size="small" onClick={onLogout}>로그아웃</Button>
        </Stack>

        <Box px={4} py={3} maxWidth={1400}>
          {status && !status.ok && status.message && (
            <Alert severity={status.dataAvailable ? "warning" : "error"} sx={{ mb: 2 }}>
              {status.message}
              {status.dataAvailable && " — 마지막 정상 수집 결과를 표시하고 있습니다."}
            </Alert>
          )}
          {loadError && !status?.message && <Alert severity="error" sx={{ mb: 2 }}>{loadError}</Alert>}
          {active !== "settings" && kpis && kpis.length === 0 && <Alert severity="info">카드 목록에 등록된 KPI가 없습니다 (PDM 카드 목록 KPI1~KPI4 확인).</Alert>}
          {active === "settings" && me.admin && <SettingsPage api={api} me={me.user} />}
          {active && active !== "settings" && kpis?.some((k) => k.key === active) && <KpiPage api={api} kpiKey={active} reloadToken={reloadToken} />}
        </Box>
      </Box>
    </Box>
  );
}
