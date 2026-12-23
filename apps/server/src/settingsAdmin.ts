/**
 * 설정 화면용: 비밀번호를 가린 설정을 보내고, 받은 변경을 검증해서 저장한다.
 * 화면 → 서버 비밀번호 규칙 (pdm, database 각각)
 *   newPassword: "..."  → 암호화해서 저장
 *   clearPassword: true → 비움
 *   둘 다 없으면        → 기존 값 유지
 */
import fs from "node:fs";
import path from "node:path";
import Ajv2020Module from "ajv/dist/2020.js";
import type { Settings } from "@solko-kpi/core";
import { REPO_ROOT } from "./config.js";
import { encrypt } from "./secrets.js";

type Ajv = { compile: (s: object) => ((d: unknown) => boolean) & { errors?: { instancePath: string; message?: string }[] | null } };
const Ajv2020 = ((Ajv2020Module as unknown as { default?: unknown }).default ?? Ajv2020Module) as new (o: object) => Ajv;
const schema = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "schema/settings.schema.json"), "utf8"));
const validate = new Ajv2020({ allErrors: true, strict: false }).compile(schema);

export interface MaskedSettings extends Omit<Settings, "pdm" | "database"> {
  pdm: Omit<Settings["pdm"], "password"> & { hasPassword: boolean };
  database: Omit<Settings["database"], "password"> & { hasPassword: boolean };
}

export function masked(s: Settings): MaskedSettings {
  const { password: p1, ...pdm } = s.pdm;
  const { password: p2, ...database } = s.database;
  return { ...s, pdm: { ...pdm, hasPassword: !!p1 }, database: { ...database, hasPassword: !!p2 } };
}

type PasswordInput = { newPassword?: string; clearPassword?: boolean; hasPassword?: unknown; password?: unknown };

export function applyUpdate(current: Settings, body: unknown, key: Buffer, editor: string): { settings?: Settings; errors?: string[] } {
  if (!body || typeof body !== "object") return { errors: ["설정 형식이 잘못되었습니다"] };
  const next = structuredClone(body) as Settings & { pdm: PasswordInput; database: PasswordInput };
  for (const k of ["pdm", "database"] as const) {
    const part = next[k] as PasswordInput & Record<string, unknown>;
    if (!part || typeof part !== "object") return { errors: [`${k} 항목이 없습니다`] };
    const old = current[k].password;
    part.password = part.clearPassword ? "" : part.newPassword ? encrypt(part.newPassword, key) : old;
    delete part.newPassword; delete part.clearPassword; delete part.hasPassword;
  }
  // 공백 정리
  next.pdm.admins = (next.pdm.admins ?? []).map((a) => String(a).trim()).filter(Boolean);
  if (!validate(next)) {
    return { errors: (validate.errors ?? []).map((e) => `${e.instancePath || "(전체)"} ${e.message ?? ""}`.trim()) };
  }
  if (!next.pdm.admins.some((a) => a.toLowerCase() === editor.toLowerCase())) {
    return { errors: [`관리자 목록에서 본인(${editor})을 뺄 수 없습니다 — 설정 화면에 다시 들어올 수 없게 됩니다`] };
  }
  return { settings: next };
}
