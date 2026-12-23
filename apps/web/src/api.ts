/**
 * 서버 API 호출 (docs/03-API.md).
 * 미리보기 빌드(--mode demo)에서는 서버 없이 샘플 수집 결과를 브라우저에서 직접 계산하고,
 * 로그인도 흉내만 낸다 (Admin·baeksh 는 KPI 그룹, 비밀번호는 아무거나).
 */
import type { CollectResult, CollectStatus, KpiKey, KpiResult, KpiSearch, KpiSummary, Settings } from "@solko-kpi/core";

export interface KpiList {
  collectedAt: string;
  items: KpiSummary[];
}
export type Status = CollectStatus & { dataAvailable: boolean };
export interface RefreshSettings {
  refreshMinutes: number;
  choices: number[];
}
export interface Me {
  user: string;
  fullName: string | null;
  admin: boolean;
}
export interface AuthInfo {
  vault: string;
  loginGroup: string;
}
/** 설정 화면용: 비밀번호 대신 hasPassword. 보낼 때 newPassword / clearPassword */
export interface AdminSettings extends Omit<Settings, "pdm" | "database"> {
  pdm: Omit<Settings["pdm"], "password"> & { hasPassword: boolean; newPassword?: string; clearPassword?: boolean };
  database: Omit<Settings["database"], "password"> & { hasPassword: boolean; newPassword?: string; clearPassword?: boolean };
}
export interface ConnectionResult {
  pdm: { ok: boolean; message: string };
  database: { ok: boolean; message: string };
}

/** 서버 오류 (status, reason 포함) */
export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly reason?: string, readonly details?: string[]) {
    super(message);
  }
}

export interface Api {
  authInfo(): Promise<AuthInfo>;
  login(user: string, password: string): Promise<Me>;
  me(): Promise<Me>;
  logout(): Promise<void>;
  kpis(): Promise<KpiList>;
  kpi(key: KpiKey, search?: KpiSearch): Promise<KpiResult>;
  status(): Promise<Status>;
  settings(): Promise<RefreshSettings>;
  saveRefresh(minutes: number): Promise<RefreshSettings>;
  adminSettings(): Promise<AdminSettings>;
  saveAdminSettings(s: AdminSettings): Promise<{ settings: AdminSettings; notice: string }>;
  testConnection(): Promise<ConnectionResult>;
  collectNow(): Promise<{ ok: boolean; message: string }>;
}

/** 로그인이 끊기면(401) 화면이 로그인 페이지로 돌아가도록 알린다 */
export const authEvents = new EventTarget();

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: "same-origin", ...init });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new ApiError(body.error ?? `요청 실패 (${res.status})`, res.status, body.reason, body.details);
    if (res.status === 401 && !url.endsWith("auth/login") && !url.endsWith("auth/me")) authEvents.dispatchEvent(new CustomEvent("logout", { detail: err.message }));
    throw err;
  }
  return body as T;
}
const json = (method: string, data?: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: data === undefined ? undefined : JSON.stringify(data),
});

const serverApi: Api = {
  authInfo: () => call("api/auth/info"),
  login: (user, password) => call("api/auth/login", json("POST", { user, password })),
  me: () => call("api/auth/me"),
  logout: async () => { await call("api/auth/logout", json("POST")); },
  kpis: () => call("api/kpis"),
  kpi: (key, s) => call(`api/kpis/${key}${s ? `?basis=${s.basis}&from=${encodeURIComponent(s.from)}` : ""}`),
  status: () => call("api/status"),
  settings: () => call("api/settings"),
  saveRefresh: (m) => call("api/settings", json("PUT", { refreshMinutes: m })),
  adminSettings: () => call("api/admin/settings"),
  saveAdminSettings: (s) => call("api/admin/settings", json("PUT", s)),
  testConnection: () => call("api/admin/test-connection", json("POST")),
  collectNow: () => call("api/admin/collect-now", json("POST")),
};

async function demoApi(): Promise<Api> {
  const core = await import("@solko-kpi/core");
  const sample = (await import("../../../samples/collect-result.sample.json")).default as CollectResult;
  const r2 = core.round2;
  const users: Record<string, Me> = {
    admin: { user: "Admin", fullName: "관리자", admin: true },
    baeksh: { user: "baeksh", fullName: "백승환", admin: false },
  };
  let me: Me | null = null;
  let settings: AdminSettings = {
    refreshMinutes: 10,
    dataDir: "../data",
    server: { port: 3100 },
    pdm: { vault: "PDM_DEMO", user: "", hasPassword: false, loginGroup: "KPI", admins: ["Admin"] },
    database: { server: "NOTEBOOK-BAEK", name: "PDM_DEMO", auth: "windows", user: "", hasPassword: false },
    variables: { kpi: "KPI", projectNo: "Project number", projectName: "Project Name", startDate: "Start Date", finishDate: "Finish Date", targetDate: "Target Date", cost: "Cost" },
    cardList: structuredClone(sample.cardList.items),
  };
  const need = () => { if (!me) throw new ApiError("로그인이 필요합니다", 401, "login_required"); };
  const needAdmin = () => { need(); if (!me!.admin) throw new ApiError("관리자만 할 수 있습니다", 403, "admin_only"); };
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  return {
    authInfo: async () => ({ vault: settings.pdm.vault, loginGroup: settings.pdm.loginGroup }),
    login: async (user, password) => {
      await wait(400);
      if (!user || !password) throw new ApiError("PDM 계정과 비밀번호를 입력하세요", 400);
      const u = users[user.trim().toLowerCase()];
      if (!u) throw new ApiError(`'${settings.pdm.loginGroup}' 그룹에 속한 PDM 계정만 로그인할 수 있습니다`, 403, "not_in_group");
      me = { ...u, admin: settings.pdm.admins.some((a) => a.toLowerCase() === u.user.toLowerCase()) };
      return me;
    },
    me: async () => { need(); return me!; },
    logout: async () => { me = null; },
    kpis: async () => { need(); return { collectedAt: sample.collectedAt, items: core.listKpis(sample) }; },
    kpi: async (key, s) => {
      need();
      const r = core.computeKpi(sample, key, s);
      if (!r) throw new ApiError(`${key}가 카드 목록에 없습니다`, 404);
      return { ...r, rows: r.rows.map((x) => ({ ...x, current: r2(x.current)!, improvementRate: r2(x.improvementRate), achievementRate: r2(x.achievementRate) })) };
    },
    status: async () => ({ dataAvailable: true, lastCollectedAt: sample.collectedAt, durationMs: sample.durationMs, ok: true, message: null, warnings: [] }),
    settings: async () => ({ refreshMinutes: settings.refreshMinutes, choices: [10, 30, 60] }),
    saveRefresh: async (m) => { needAdmin(); settings.refreshMinutes = m as AdminSettings["refreshMinutes"]; return { refreshMinutes: m, choices: [10, 30, 60] }; },
    adminSettings: async () => { needAdmin(); return structuredClone(settings); },
    saveAdminSettings: async (s) => {
      needAdmin();
      await wait(300);
      if (!s.pdm.admins.some((a) => a.toLowerCase() === me!.user.toLowerCase())) {
        throw new ApiError("설정을 저장할 수 없습니다", 400, undefined, [`관리자 목록에서 본인(${me!.user})을 뺄 수 없습니다`]);
      }
      const next = structuredClone(s);
      for (const k of ["pdm", "database"] as const) {
        next[k].hasPassword = s[k].clearPassword ? false : s[k].newPassword ? true : settings[k].hasPassword;
        delete next[k].newPassword; delete next[k].clearPassword;
      }
      settings = next;
      return { settings: structuredClone(settings), notice: "저장했습니다 (미리보기: 실제 파일은 바뀌지 않습니다)" };
    },
    testConnection: async () => { needAdmin(); await wait(800); return { pdm: { ok: true, message: "미리보기: Vault PDM_DEMO 접속 성공" }, database: { ok: true, message: "미리보기: DB PDM_DEMO 접속 성공 (Windows 인증)" } }; },
    collectNow: async () => { needAdmin(); await wait(1200); return { ok: true, message: "미리보기: 수집 완료" }; },
  };
}

export const IS_DEMO = import.meta.env.MODE === "demo";
export const apiPromise: Promise<Api> = IS_DEMO ? demoApi() : Promise.resolve(serverApi);
