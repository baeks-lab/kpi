/**
 * REST API (docs/03-API.md) + 화면 정적 파일 제공.
 *
 *  누구나       GET  /api/health, /api/auth/info
 *               POST /api/auth/login {user,password}   (Vault 로그인 허용 그룹 구성원만)
 *  로그인 후    GET  /api/auth/me, POST /api/auth/logout
 *               GET  /api/kpis, /api/kpis/:key?basis=&from=, /api/status, /api/settings
 *  관리자       PUT  /api/settings {refreshMinutes}
 *               GET/PUT /api/admin/settings, POST /api/admin/test-connection, POST /api/admin/collect-now
 */
import fs from "node:fs";
import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import { computeKpi, listKpis, round2, type KpiKey, type KpiResult, type SearchBasis, type Settings } from "@solko-kpi/core";
import { GroupFile, LoginLimiter, SESSION_COOKIE, SESSION_HOURS, SessionStore, readCookie, requireAdmin, requireLogin, sessionCookie } from "./auth.js";
import type { CollectorBridge } from "./collector.js";
import { REFRESH_CHOICES, readSettings, writeJsonAtomic, type Paths } from "./config.js";
import { loadOrCreateKey } from "./secrets.js";
import { applyUpdate, masked } from "./settingsAdmin.js";
import { CollectStore } from "./store.js";

const KEYS: KpiKey[] = ["KPI1", "KPI2", "KPI3", "KPI4"];
const BASES: SearchBasis[] = ["year", "month", "day"];
const FROM_RE: Record<SearchBasis, RegExp> = {
  year: /^\d{4}$/,
  month: /^\d{4}-\d{1,2}$/,
  day: /^\d{4}-\d{1,2}-\d{1,2}$/,
};

class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly reason?: string) {
    super(message);
  }
}

/** 표시용 반올림 (소수 둘째 자리) */
function rounded(r: KpiResult): KpiResult {
  return {
    ...r,
    rows: r.rows.map((x) => ({
      ...x,
      current: round2(x.current)!,
      improvementRate: round2(x.improvementRate),
      achievementRate: round2(x.achievementRate),
    })),
  };
}

/** async 처리기의 오류를 오류 처리기로 넘긴다 */
const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
  fn(req, res).catch(next);

export interface AppOptions {
  bridge: CollectorBridge;
}

export function createApp(paths: Paths, opts: AppOptions) {
  const store = new CollectStore(paths.dataFile, paths.statusFile);
  const sessions = new SessionStore();
  const limiter = new LoginLimiter();
  const group = new GroupFile(path.join(path.dirname(paths.statusFile), "kpi-group.json"));
  const settings = () => readSettings(paths.configDir);
  const app = express();
  app.use(express.json({ limit: "64kb" }));

  // ───────── 누구나 ─────────
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.get("/api/auth/info", (_req, res) => {
    const s = settings();
    res.json({ vault: s.pdm.vault, loginGroup: s.pdm.loginGroup });
  });

  app.post("/api/auth/login", wrap(async (req, res) => {
    const user = String(req.body?.user ?? "").trim();
    const password = String(req.body?.password ?? "");
    if (!user || !password) throw new HttpError(400, "PDM 계정과 비밀번호를 입력하세요");
    const until = limiter.lockedUntil(user);
    if (until) throw new HttpError(429, `비밀번호를 여러 번 틀려 잠겼습니다. ${Math.ceil((until - Date.now()) / 60_000)}분 뒤에 다시 시도하세요`, "locked");

    const s = settings();
    const v = await opts.bridge.verify(user, password);
    if (v.result === "bad_credentials") {
      limiter.fail(user);
      throw new HttpError(401, "PDM 계정 또는 비밀번호가 맞지 않습니다", "bad_credentials");
    }
    if (v.result === "error") throw new HttpError(502, `로그인 확인 중 오류: ${v.message ?? "원인 없음"}`, "error");
    const name = v.user ?? user;
    const allowed = v.result === "ok" || (v.result === "group_unknown" && group.isMember(name) === true);
    if (!allowed) throw new HttpError(403, `'${s.pdm.loginGroup}' 그룹에 속한 PDM 계정만 로그인할 수 있습니다`, "not_in_group");

    limiter.succeed(user);
    const admin = s.pdm.admins.some((a) => a.toLowerCase() === name.toLowerCase());
    const token = sessions.create({ user: name, fullName: v.fullName, admin });
    res.setHeader("Set-Cookie", sessionCookie(token, SESSION_HOURS * 3600));
    res.json({ user: name, fullName: v.fullName, admin });
  }));

  // ───────── 로그인 후 ─────────
  app.use("/api", (req, res, next) => (req.path === "/health" ? next() : requireLogin(sessions, group)(req, res, next)));

  app.get("/api/auth/me", (req, res) => {
    const s = req.session!;
    res.json({ user: s.user, fullName: s.fullName, admin: s.admin });
  });

  app.post("/api/auth/logout", (req, res) => {
    sessions.delete(readCookie(req, SESSION_COOKIE));
    res.setHeader("Set-Cookie", sessionCookie("", 0));
    res.json({ ok: true });
  });

  const requireData = () => {
    const data = store.get();
    if (!data) throw new HttpError(503, store.status().message ?? "수집 결과가 없습니다");
    return data;
  };

  app.get("/api/kpis", (_req, res) => {
    const data = requireData();
    res.json({ collectedAt: data.collectedAt, items: listKpis(data) });
  });

  app.get("/api/kpis/:key", (req, res) => {
    const key = String(req.params.key).toUpperCase() as KpiKey;
    if (!KEYS.includes(key)) throw new HttpError(404, `알 수 없는 KPI: ${req.params.key}`);

    const basis = req.query.basis as string | undefined;
    const from = req.query.from as string | undefined;
    if ((basis == null) !== (from == null)) throw new HttpError(400, "basis와 from은 함께 지정해야 합니다");
    if (basis != null && !BASES.includes(basis as SearchBasis)) {
      throw new HttpError(400, "basis는 year, month, day 중 하나입니다");
    }
    if (basis != null && !FROM_RE[basis as SearchBasis].test(from!)) {
      throw new HttpError(400, `from 형식 오류 (${basis}: ${basis === "year" ? "2025" : basis === "month" ? "2025-05" : "2025-05-02"})`);
    }

    const data = requireData();
    let result: KpiResult | null;
    try {
      result = computeKpi(data, key, basis ? { basis: basis as SearchBasis, from: from! } : undefined);
    } catch (e) {
      throw new HttpError(400, (e as Error).message);
    }
    if (!result) throw new HttpError(404, `${key}가 카드 목록에 없습니다`);
    res.json(rounded(result));
  });

  app.get("/api/status", (_req, res) => {
    res.json(store.status());
  });

  app.get("/api/settings", (_req, res) => {
    res.json({ refreshMinutes: settings().refreshMinutes, choices: REFRESH_CHOICES });
  });

  app.put("/api/settings", requireAdmin, (req, res) => {
    const v = Number(req.body?.refreshMinutes);
    if (!REFRESH_CHOICES.includes(v as never)) throw new HttpError(400, "refreshMinutes는 10, 30, 60 중 하나입니다");
    const s = settings();
    s.refreshMinutes = v as Settings["refreshMinutes"];
    writeJsonAtomic(paths.settingsFile, s);
    res.json({ refreshMinutes: s.refreshMinutes, choices: REFRESH_CHOICES });
  });

  // ───────── 관리자: 설정 화면 ─────────
  app.get("/api/admin/settings", requireAdmin, (_req, res) => {
    res.json(masked(settings()));
  });

  app.put("/api/admin/settings", requireAdmin, (req, res) => {
    const current = settings();
    const key = loadOrCreateKey(path.dirname(paths.statusFile));
    const r = applyUpdate(current, req.body, key, req.session!.user);
    if (r.errors) return res.status(400).json({ error: "설정을 저장할 수 없습니다", details: r.errors });
    writeJsonAtomic(paths.settingsFile, r.settings);
    const restart: string[] = [];
    if (r.settings!.server.port !== current.server.port) restart.push("서버 포트");
    if (r.settings!.dataDir !== current.dataDir) restart.push("데이터 폴더");
    res.json({
      settings: masked(r.settings!),
      notice: restart.length
        ? `${restart.join(", ")} 변경은 서버와 수집기를 다시 시작해야 반영됩니다`
        : "저장했습니다. 수집기는 다음 수집부터 반영합니다",
    });
  });

  app.post("/api/admin/test-connection", requireAdmin, wrap(async (_req, res) => {
    res.json(await opts.bridge.testConnection());
  }));

  app.post("/api/admin/collect-now", requireAdmin, wrap(async (_req, res) => {
    res.json(await opts.bridge.collectNow());
  }));

  app.use("/api", (_req, _res, next) => next(new HttpError(404, "없는 API 경로입니다")));

  // 화면 (apps/web 빌드 결과). 빌드 전이면 안내만.
  const index = path.join(paths.webDist, "index.html");
  app.use(express.static(paths.webDist));
  app.get("*", (_req, res) => {
    if (fs.existsSync(index)) res.sendFile(index);
    else res.status(404).type("text").send("화면이 아직 빌드되지 않았습니다 (npm run build)");
  });

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    const status = err instanceof HttpError ? err.status : 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: err.message, reason: err instanceof HttpError ? err.reason : undefined });
  });

  return app;
}
