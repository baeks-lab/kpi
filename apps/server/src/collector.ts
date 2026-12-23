/**
 * 수집기 실행 파일 호출 (PDM API는 .NET에서만 쓸 수 있어서 서버가 수집기를 짧게 실행한다).
 *   verify          로그인 확인 (표준 입력으로 계정·비밀번호 전달 — 명령줄에 남지 않음)
 *   test-connection Vault·DB 접속 확인
 *   run-once        지금 수집
 * 실행 파일 위치: 환경 변수 KPI_COLLECTOR_EXE, 없으면 collector/SolkoKpi.Collector/bin/Release/net8.0-windows/
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { REPO_ROOT } from "./config.js";

export type VerifyResultCode = "ok" | "bad_credentials" | "not_in_group" | "group_unknown" | "error";
export interface VerifyResult {
  result: VerifyResultCode;
  user: string | null;
  fullName: string | null;
  groups: string[];
  message: string | null;
}
export interface ConnectionResult {
  pdm: { ok: boolean; message: string };
  database: { ok: boolean; message: string };
}

/** 서버가 수집기에 맡기는 일. 테스트에서는 가짜로 바꿔 끼운다. */
export interface CollectorBridge {
  verify(user: string, password: string): Promise<VerifyResult>;
  testConnection(): Promise<ConnectionResult>;
  collectNow(): Promise<{ ok: boolean; message: string }>;
}

export function defaultCollectorExe(env = process.env): string {
  return env.KPI_COLLECTOR_EXE
    ? path.resolve(env.KPI_COLLECTOR_EXE)
    : path.join(REPO_ROOT, "collector/SolkoKpi.Collector/bin/Release/net8.0-windows/SolkoKpi.Collector.exe");
}

function run(exe: string, args: string[], input: string | null, timeoutMs: number): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn(exe, args, { windowsHide: true });
    let out = "", err = "";
    const timer = setTimeout(() => { p.kill(); reject(new Error(`수집기 응답 시간 초과 (${timeoutMs / 1000}초)`)); }, timeoutMs);
    p.stdout.setEncoding("utf8").on("data", (d) => (out += d));
    p.stderr.setEncoding("utf8").on("data", (d) => (err += d));
    p.on("error", (e) => { clearTimeout(timer); reject(new Error(`수집기를 실행할 수 없습니다: ${e.message} (${exe})`)); });
    p.on("close", (code) => { clearTimeout(timer); resolve({ code, out, err }); });
    if (input != null) p.stdin.end(input, "utf8");
    else p.stdin.end();
  });
}

function lastJson<T>(out: string): T {
  const line = out.trim().split(/\r?\n/).filter((l) => l.trim().startsWith("{")).pop();
  if (!line) throw new Error("수집기 응답을 읽을 수 없습니다");
  return JSON.parse(line) as T;
}

export function processBridge(exe: string, configDir: string): CollectorBridge {
  const cfg = ["--config", configDir];
  let collecting: Promise<{ ok: boolean; message: string }> | null = null;
  return {
    async verify(user, password) {
      const r = await run(exe, ["verify", ...cfg], JSON.stringify({ user, password }), 30_000);
      return lastJson<VerifyResult>(r.out);
    },
    async testConnection() {
      const r = await run(exe, ["test-connection", ...cfg], null, 60_000);
      return lastJson<ConnectionResult>(r.out);
    },
    collectNow() {
      // 한 번에 하나만. 이미 수집 중이면 그 결과를 같이 기다린다.
      collecting ??= run(exe, ["run-once", ...cfg], null, 180_000)
        .then((r) => {
          const lines = r.out.trim().split(/\r?\n/);
          return { ok: r.code === 0, message: lines[lines.length - 1]?.replace(/^\S+ \S+ /, "") ?? "" };
        })
        .catch((e: Error) => ({ ok: false, message: e.message }))
        .finally(() => { collecting = null; });
      return collecting;
    },
  };
}
