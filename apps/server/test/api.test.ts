/**
 * API 서버 테스트 — 샘플 수집 결과와 가짜 수집기(로그인 확인)로 실행.
 * 숫자는 docs/02-계산-기대값.md 와 같다.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { CollectorBridge, VerifyResult } from "../src/collector.js";
import { REPO_ROOT, readSettings, resolvePaths } from "../src/config.js";
import { decrypt, loadOrCreateKey } from "../src/secrets.js";

const SAMPLE = path.join(REPO_ROOT, "samples/collect-result.sample.json");
let dir: string;

/** 가짜 수집기: Admin·baeksh 는 KPI 그룹, guest 는 그룹 없음, legacy 는 그룹 확인 불가 — 비밀번호는 모두 "pw" */
const USERS: Record<string, { fullName: string; groups: string[] | null }> = {
  Admin: { fullName: "관리자", groups: ["KPI", "Admins"] },
  baeksh: { fullName: "백승환", groups: ["KPI"] },
  guest: { fullName: "손님", groups: ["Engineers"] },
  legacy: { fullName: "예전 계정", groups: null },
};
const fakeBridge = (): CollectorBridge & { collects: number } => ({
  collects: 0,
  async verify(user, password): Promise<VerifyResult> {
    const u = Object.keys(USERS).find((k) => k.toLowerCase() === user.toLowerCase());
    if (!u || password !== "pw") return { result: "bad_credentials", user: null, fullName: null, groups: [], message: "PDM 로그인 실패" };
    const g = USERS[u].groups;
    if (g == null) return { result: "group_unknown", user: u, fullName: USERS[u].fullName, groups: [], message: "그룹을 읽지 못함" };
    return { result: g.includes("KPI") ? "ok" : "not_in_group", user: u, fullName: USERS[u].fullName, groups: g, message: null };
  },
  async testConnection() {
    return { pdm: { ok: true, message: "Vault PDM_DEMO 접속 성공" }, database: { ok: false, message: "DB 접속 실패" } };
  },
  async collectNow() {
    this.collects++;
    return { ok: true, message: "수집 완료" };
  },
});

function setup(opts: { withData?: boolean; status?: object; group?: object } = {}) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "kpi-"));
  const configDir = path.join(dir, "config");
  fs.mkdirSync(configDir);
  fs.mkdirSync(path.join(dir, "data"));
  // 운영 설정(config/settings.json)은 서버마다 다르므로 테스트는 고정된 설정을 쓴다
  fs.copyFileSync(path.join(REPO_ROOT, "apps/server/test/fixtures/settings.json"), path.join(configDir, "settings.json"));
  if (opts.withData !== false) fs.copyFileSync(SAMPLE, path.join(dir, "data/collect-result.json"));
  if (opts.status) fs.writeFileSync(path.join(dir, "data/collect-status.json"), JSON.stringify(opts.status));
  if (opts.group) fs.writeFileSync(path.join(dir, "data/kpi-group.json"), JSON.stringify(opts.group));
  const paths = resolvePaths(readSettings(configDir), configDir, { KPI_WEB_DIST: path.join(dir, "no-web") });
  const bridge = fakeBridge();
  const app = createApp(paths, { bridge });
  return { app, bridge, configDir, dataFile: paths.dataFile, dataDir: path.join(dir, "data") };
}

/** 로그인한 요청 도구 */
async function login(app: ReturnType<typeof setup>["app"], user = "baeksh") {
  const agent = request.agent(app);
  const r = await agent.post("/api/auth/login").send({ user, password: "pw" });
  expect(r.status).toBe(200);
  return agent;
}

afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

// ───────── 로그인 ─────────

describe("로그인 (Vault KPI 그룹만)", () => {
  it("로그인 전에는 데이터 API가 막힘, 로그인 화면 정보는 열림", async () => {
    const { app } = setup();
    expect((await request(app).get("/api/kpis")).status).toBe(401);
    expect((await request(app).get("/api/auth/info")).body).toEqual({ vault: "PDM_DEMO", loginGroup: "KPI" });
    expect((await request(app).get("/api/health")).status).toBe(200);
  });

  it("KPI 그룹 구성원은 로그인 — 쿠키는 HttpOnly·SameSite=Strict", async () => {
    const { app } = setup();
    const r = await request(app).post("/api/auth/login").send({ user: "BAEKSH", password: "pw" });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ user: "baeksh", fullName: "백승환", admin: false });
    expect(r.headers["set-cookie"][0]).toMatch(/kpi_session=.+; Path=\/; HttpOnly; SameSite=Strict; Max-Age=28800/);
  });

  it("비밀번호 틀림 401, 그룹 밖 403", async () => {
    const { app } = setup();
    const bad = await request(app).post("/api/auth/login").send({ user: "baeksh", password: "x" });
    expect(bad.status).toBe(401);
    expect(bad.body.reason).toBe("bad_credentials");
    const out = await request(app).post("/api/auth/login").send({ user: "guest", password: "pw" });
    expect(out.status).toBe(403);
    expect(out.body.error).toContain("'KPI' 그룹");
  });

  it("그룹을 직접 못 읽으면 수집기가 남긴 kpi-group.json 으로 판단", async () => {
    const yes = setup({ group: { group: "KPI", at: "", found: true, members: [{ user: "legacy", fullName: null }] } });
    expect((await request(yes.app).post("/api/auth/login").send({ user: "legacy", password: "pw" })).status).toBe(200);
    fs.rmSync(dir, { recursive: true, force: true });
    const no = setup({ group: { group: "KPI", at: "", found: true, members: [] } });
    expect((await request(no.app).post("/api/auth/login").send({ user: "legacy", password: "pw" })).status).toBe(403);
  });

  it("10분 안에 5번 틀리면 잠김 (맞는 비밀번호도 429)", async () => {
    const { app } = setup();
    for (let i = 0; i < 5; i++) await request(app).post("/api/auth/login").send({ user: "baeksh", password: "x" });
    const r = await request(app).post("/api/auth/login").send({ user: "baeksh", password: "pw" });
    expect(r.status).toBe(429);
    expect(r.body.reason).toBe("locked");
  });

  it("로그아웃하면 다시 막힘", async () => {
    const { app } = setup();
    const agent = await login(app);
    expect((await agent.get("/api/auth/me")).body).toEqual({ user: "baeksh", fullName: "백승환", admin: false });
    await agent.post("/api/auth/logout");
    expect((await agent.get("/api/kpis")).status).toBe(401);
  });

  it("KPI 그룹에서 빠지면 다음 요청에서 로그아웃", async () => {
    const { app, dataDir } = setup({ group: { group: "KPI", at: "", found: true, members: [{ user: "baeksh", fullName: "백승환" }] } });
    const agent = await login(app);
    expect((await agent.get("/api/kpis")).status).toBe(200);
    const f = path.join(dataDir, "kpi-group.json");
    fs.writeFileSync(f, JSON.stringify({ group: "KPI", at: "", found: true, members: [{ user: "Admin", fullName: "관리자" }] }));
    const t = new Date(Date.now() + 5000);
    fs.utimesSync(f, t, t);
    const r = await agent.get("/api/kpis");
    expect(r.status).toBe(401);
    expect(r.body.reason).toBe("removed_from_group");
    expect((await agent.get("/api/auth/me")).status).toBe(401);
  });
});

// ───────── 데이터 (1-3 테스트, 로그인 후) ─────────

describe("GET /api/kpis", () => {
  it("카드 목록에 있는 KPI 4개", async () => {
    const agent = await login(setup().app);
    const res = await agent.get("/api/kpis");
    expect(res.status).toBe(200);
    expect(res.body.items.map((k: { key: string; area: string }) => `${k.key}:${k.area}`)).toEqual(["KPI1:P", "KPI2:Q", "KPI3:C", "KPI4:D"]);
  });

  it("수집 결과가 없으면 503과 안내 문구", async () => {
    const agent = await login(setup({ withData: false }).app);
    const res = await agent.get("/api/kpis");
    expect(res.status).toBe(503);
    expect(res.body.error).toContain("수집 결과 파일이 아직 없습니다");
  });
});

describe("GET /api/kpis/:key", () => {
  it("D 납기 단축 — 반올림된 값", async () => {
    const agent = await login(setup().app);
    const res = await agent.get("/api/kpis/KPI4");
    expect(res.body.rows.map((r: any) => [r.projectNo, r.current, r.improvementRate, r.achievementRate])).toEqual([
      ["PRJ2412-04", -19, 0, 0],
      ["PRJ2505-01", 6, 16.67, 120],
      ["PRJ2506-02", -5, -14.29, -100],
      ["PRJ2510-06", 4, 80, 80],
    ]);
  });

  it("검색: 연도·월·일", async () => {
    const agent = await login(setup().app);
    expect((await agent.get("/api/kpis/kpi2?basis=year&from=2025")).body.rows.map((r: any) => r.projectNo)).toEqual(["PRJ2505-01", "PRJ2506-02"]);
    expect((await agent.get("/api/kpis/KPI3?basis=month&from=2025-06")).body.rows.map((r: any) => r.projectNo)).toEqual(["PRJ2507-03", "PRJ2510-06"]);
    expect((await agent.get("/api/kpis/KPI4?basis=day&from=2025-07-22")).body.rows.map((r: any) => r.projectNo)).toEqual(["PRJ2510-06"]);
  });

  it("잘못된 요청", async () => {
    const agent = await login(setup().app);
    expect((await agent.get("/api/kpis/KPI9")).status).toBe(404);
    expect((await agent.get("/api/kpis/KPI1?basis=year")).status).toBe(400);
    expect((await agent.get("/api/kpis/KPI1?basis=week&from=2025")).status).toBe(400);
    expect((await agent.get("/api/kpis/KPI1?basis=day&from=2025-02-30")).status).toBe(400);
  });

  it("깨진 파일이 들어오면 마지막 정상 결과를 유지하고 상태에 표시", async () => {
    const { app, dataFile } = setup();
    const agent = await login(app);
    await agent.get("/api/kpis");
    fs.writeFileSync(dataFile, "{ 깨진 JSON");
    const t = new Date(Date.now() + 5000);
    fs.utimesSync(dataFile, t, t);
    expect((await agent.get("/api/kpis/KPI1")).body.rows.length).toBe(4);
    const st = await agent.get("/api/status");
    expect(st.body.ok).toBe(false);
  });
});

describe("GET /api/status", () => {
  it("수집기가 실패를 남긴 경우", async () => {
    const agent = await login(setup({ status: { ok: false, at: "2026-12-22T16:40:00+09:00", message: "Vault 로그인 실패" } }).app);
    const res = await agent.get("/api/status");
    expect(res.body.ok).toBe(false);
    expect(res.body.message).toBe("마지막 수집 실패 (2026-12-22T16:40:00+09:00): Vault 로그인 실패");
  });
});

// ───────── 관리자 ─────────

describe("갱신 주기와 설정 화면 (관리자만)", () => {
  it("관리자가 아니면 설정 변경 403", async () => {
    const agent = await login(setup().app, "baeksh");
    expect((await agent.put("/api/settings").send({ refreshMinutes: 30 })).status).toBe(403);
    expect((await agent.get("/api/admin/settings")).status).toBe(403);
    expect((await agent.post("/api/admin/collect-now")).status).toBe(403);
  });

  it("갱신 주기 변경 (10/30/60만)", async () => {
    const { app, configDir } = setup();
    const agent = await login(app, "Admin");
    expect((await agent.put("/api/settings").send({ refreshMinutes: 30 })).status).toBe(200);
    expect(readSettings(configDir).refreshMinutes).toBe(30);
    expect((await agent.put("/api/settings").send({ refreshMinutes: 5 })).status).toBe(400);
  });

  it("설정 조회는 비밀번호를 가림, 새 비밀번호는 암호화 저장, 빈 칸이면 유지", async () => {
    const { app, configDir, dataDir } = setup();
    const agent = await login(app, "Admin");
    const s = (await agent.get("/api/admin/settings")).body;
    expect(s.pdm).not.toHaveProperty("password");
    expect(s.pdm.hasPassword).toBe(false);

    s.pdm.user = "kpi_collector";
    s.pdm.newPassword = "비밀-123";
    s.cardList[0].target = "65";
    const r = await agent.put("/api/admin/settings").send(s);
    expect(r.status).toBe(200);
    expect(r.body.settings.pdm.hasPassword).toBe(true);
    const saved = readSettings(configDir);
    expect(saved.pdm.password).toMatch(/^enc:v1:/);
    expect(decrypt(saved.pdm.password, loadOrCreateKey(dataDir))).toBe("비밀-123");
    expect(saved.cardList[0].target).toBe("65");

    const again = r.body.settings; // 비밀번호 칸 비움 → 유지
    again.pdm.user = "kpi_collector2";
    await agent.put("/api/admin/settings").send(again);
    expect(readSettings(configDir).pdm.password).toBe(saved.pdm.password);

    again.pdm.clearPassword = true;
    await agent.put("/api/admin/settings").send(again);
    expect(readSettings(configDir).pdm.password).toBe("");
  });

  it("잘못된 설정과 본인을 관리자에서 빼는 변경은 거부, 파일은 그대로", async () => {
    const { app, configDir } = setup();
    const agent = await login(app, "Admin");
    const before = fs.readFileSync(path.join(configDir, "settings.json"), "utf8");
    const s = (await agent.get("/api/admin/settings")).body;
    const bad = await agent.put("/api/admin/settings").send({ ...s, refreshMinutes: 15 });
    expect(bad.status).toBe(400);
    expect(bad.body.details.join(" ")).toContain("refreshMinutes");
    const self = await agent.put("/api/admin/settings").send({ ...s, pdm: { ...s.pdm, admins: ["baeksh"] } });
    expect(self.status).toBe(400);
    expect(self.body.details[0]).toContain("본인");
    expect(fs.readFileSync(path.join(configDir, "settings.json"), "utf8")).toBe(before);
  });

  it("연결 테스트와 지금 수집", async () => {
    const { app, bridge } = setup();
    const agent = await login(app, "admin");
    const t = await agent.post("/api/admin/test-connection");
    expect(t.body.pdm.ok).toBe(true);
    expect(t.body.database.ok).toBe(false);
    expect((await agent.post("/api/admin/collect-now")).body.ok).toBe(true);
    expect(bridge.collects).toBe(1);
  });
});

describe("기타 경로", () => {
  it("없는 API는 404 JSON, 화면 빌드 전에는 안내 문구", async () => {
    const { app } = setup();
    const agent = await login(app);
    expect((await agent.get("/api/nothing")).status).toBe(404);
    const page = await request(app).get("/");
    expect(page.text).toContain("빌드되지 않았습니다");
  });
});
