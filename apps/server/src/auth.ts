/**
 * 대시보드 로그인 (2-5)
 * - Vault 그룹(settings.pdm.loginGroup, 기본 KPI)에 속한 PDM 계정만 로그인
 * - 세션: 메모리 보관, 쿠키 kpi_session (HttpOnly, SameSite=Strict), 8시간. 서버를 다시 켜면 다시 로그인
 * - 같은 계정으로 10분 안에 5번 틀리면 5분 잠금
 * - 수집기가 갱신마다 남기는 data/kpi-group.json 에서 빠진 사람은 다음 요청부터 로그아웃
 */
import crypto from "node:crypto";
import fs from "node:fs";
import type { NextFunction, Request, Response } from "express";
import type { GroupMembers } from "@solko-kpi/core";

export const SESSION_COOKIE = "kpi_session";
export const SESSION_HOURS = 8;
const MAX_FAILURES = 5;
const FAILURE_WINDOW_MS = 10 * 60_000;
const LOCK_MS = 5 * 60_000;

export interface Session {
  user: string;
  fullName: string | null;
  admin: boolean;
  expires: number;
}

declare module "express-serve-static-core" {
  interface Request {
    session?: Session;
  }
}

export class SessionStore {
  private sessions = new Map<string, Session>();
  create(s: Omit<Session, "expires">): string {
    const token = crypto.randomBytes(32).toString("base64url");
    this.sessions.set(token, { ...s, expires: Date.now() + SESSION_HOURS * 3_600_000 });
    return token;
  }
  get(token: string | undefined): Session | null {
    if (!token) return null;
    const s = this.sessions.get(token);
    if (!s) return null;
    if (s.expires < Date.now()) { this.sessions.delete(token); return null; }
    return s;
  }
  delete(token: string | undefined) { if (token) this.sessions.delete(token); }
  /** 그룹에서 빠진 사람 등 한 계정의 세션을 모두 끝낸다 */
  deleteUser(user: string) {
    for (const [t, s] of this.sessions) if (s.user.toLowerCase() === user.toLowerCase()) this.sessions.delete(t);
  }
}

export class LoginLimiter {
  private failures = new Map<string, number[]>();
  private locked = new Map<string, number>();
  /** 잠겨 있으면 풀리는 시각(ms), 아니면 null */
  lockedUntil(user: string): number | null {
    const k = user.toLowerCase();
    const until = this.locked.get(k);
    if (until && until > Date.now()) return until;
    if (until) this.locked.delete(k);
    return null;
  }
  fail(user: string) {
    const k = user.toLowerCase();
    const now = Date.now();
    const list = (this.failures.get(k) ?? []).filter((t) => now - t < FAILURE_WINDOW_MS);
    list.push(now);
    this.failures.set(k, list);
    if (list.length >= MAX_FAILURES) { this.locked.set(k, now + LOCK_MS); this.failures.delete(k); }
  }
  succeed(user: string) { this.failures.delete(user.toLowerCase()); }
}

/** data/kpi-group.json — 수정 시각이 바뀔 때만 다시 읽는다 */
export class GroupFile {
  private cached: GroupMembers | null = null;
  private mtime = 0;
  constructor(private readonly file: string) {}
  get(): GroupMembers | null {
    try {
      const m = fs.statSync(this.file).mtimeMs;
      if (m !== this.mtime) { this.cached = JSON.parse(fs.readFileSync(this.file, "utf8")); this.mtime = m; }
    } catch { /* 아직 없으면 그대로 */ }
    return this.cached;
  }
  /** 구성원 목록이 있으면 true/false, 판단할 수 없으면 null */
  isMember(user: string): boolean | null {
    const g = this.get();
    if (!g || !g.found) return null;
    return g.members.some((m) => m.user.toLowerCase() === user.toLowerCase());
  }
}

export function readCookie(req: Request, name: string): string | undefined {
  const raw = req.headers.cookie;
  if (!raw) return undefined;
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}

export function sessionCookie(token: string, maxAgeSec: number): string {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}`;
}

/** 로그인한 사람만 통과. 그룹에서 빠졌으면 세션을 끝낸다. */
export function requireLogin(sessions: SessionStore, group: GroupFile) {
  return (req: Request, res: Response, next: NextFunction) => {
    const token = readCookie(req, SESSION_COOKIE);
    const s = sessions.get(token);
    if (!s) return res.status(401).json({ error: "로그인이 필요합니다", reason: "login_required" });
    if (group.isMember(s.user) === false) {
      sessions.deleteUser(s.user);
      res.setHeader("Set-Cookie", sessionCookie("", 0));
      return res.status(401).json({ error: "로그인 허용 그룹에서 빠져 로그아웃되었습니다", reason: "removed_from_group" });
    }
    req.session = s;
    next();
  };
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.session?.admin) return res.status(403).json({ error: "관리자만 할 수 있습니다", reason: "admin_only" });
  next();
}
