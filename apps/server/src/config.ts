/**
 * 설정 파일 (config/settings.json) 읽기·쓰기.
 * 경로 기본값: 저장소 루트의 config/. 환경 변수 KPI_CONFIG_DIR 로 바꿀 수 있다.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { RefreshMinutes, Settings } from "@solko-kpi/core";

const here = path.dirname(fileURLToPath(import.meta.url)); // apps/server/src 또는 apps/server/dist
export const REPO_ROOT = path.resolve(here, "../../..");

export const REFRESH_CHOICES: RefreshMinutes[] = [10, 30, 60];

export interface Paths {
  configDir: string;
  settingsFile: string;
  /** 수집 결과 파일. 환경 변수 KPI_DATA_FILE 로 바꿀 수 있다 (1단계에서는 샘플 파일) */
  dataFile: string;
  statusFile: string;
  webDist: string;
}

export function resolvePaths(settings: Settings, configDir: string, env = process.env): Paths {
  const dataDir = path.resolve(configDir, settings.dataDir);
  return {
    configDir,
    settingsFile: path.join(configDir, "settings.json"),
    dataFile: env.KPI_DATA_FILE ? path.resolve(env.KPI_DATA_FILE) : path.join(dataDir, "collect-result.json"),
    statusFile: path.join(dataDir, "collect-status.json"),
    webDist: env.KPI_WEB_DIST ? path.resolve(env.KPI_WEB_DIST) : path.join(REPO_ROOT, "apps/web/dist"),
  };
}

export function defaultConfigDir(env = process.env): string {
  return env.KPI_CONFIG_DIR ? path.resolve(env.KPI_CONFIG_DIR) : path.join(REPO_ROOT, "config");
}

export function readSettings(configDir: string): Settings {
  const file = path.join(configDir, "settings.json");
  const s = JSON.parse(fs.readFileSync(file, "utf8")) as Settings;
  if (!REFRESH_CHOICES.includes(s.refreshMinutes)) {
    throw new Error(`settings.json: refreshMinutes는 10, 30, 60 중 하나여야 합니다 (현재 ${s.refreshMinutes})`);
  }
  return s;
}

/** 쓰다 만 파일을 다른 프로그램(수집기)이 읽지 않도록 임시 파일에 쓴 뒤 교체 */
export function writeJsonAtomic(file: string, data: unknown): void {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, file);
}
