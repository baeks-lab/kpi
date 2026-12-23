/**
 * 설정 파일 비밀번호 암호화 — 수집기(collector/SolkoKpi.Collector/Secrets.cs)와 같은 형식.
 *   "enc:v1:" + base64( nonce(12) | tag(16) | 암호문 ),  AES-256-GCM
 *   키: <dataDir>/secret.key (base64 32바이트, 없으면 생성). 이 PC에만 두고 복사·공유하지 않는다.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const PREFIX = "enc:v1:";

export function loadOrCreateKey(dataDir: string): Buffer {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, "secret.key");
  if (fs.existsSync(file)) return Buffer.from(fs.readFileSync(file, "utf8").trim(), "base64");
  const key = crypto.randomBytes(32);
  fs.writeFileSync(file, key.toString("base64"), { mode: 0o600 });
  return key;
}

export function encrypt(plain: string, key: Buffer): string {
  if (!plain) return "";
  const nonce = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, nonce);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return PREFIX + Buffer.concat([nonce, c.getAuthTag(), body]).toString("base64");
}

export function decrypt(stored: string, key: Buffer): string {
  if (!stored) return "";
  if (!stored.startsWith(PREFIX)) return stored; // 평문(개발용)
  const all = Buffer.from(stored.slice(PREFIX.length), "base64");
  const d = crypto.createDecipheriv("aes-256-gcm", key, all.subarray(0, 12));
  d.setAuthTag(all.subarray(12, 28));
  return Buffer.concat([d.update(all.subarray(28)), d.final()]).toString("utf8");
}
