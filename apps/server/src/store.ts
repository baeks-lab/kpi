/**
 * 수집 결과 파일 읽기. 파일 수정 시각이 바뀔 때만 다시 읽는다.
 * 파일이 없거나 형식이 틀리면 마지막으로 읽은 정상 결과를 계속 쓴다.
 */
import fs from "node:fs";
import type { CollectResult, CollectStatus } from "@solko-kpi/core";

export class CollectStore {
  private cached: CollectResult | null = null;
  private cachedMtime = 0;
  private lastError: string | null = null;

  constructor(private readonly dataFile: string, private readonly statusFile: string) {}

  /** 최신 수집 결과. 한 번도 읽지 못했으면 null */
  get(): CollectResult | null {
    let mtime: number;
    try {
      mtime = fs.statSync(this.dataFile).mtimeMs;
    } catch {
      this.lastError = this.cached ? null : "수집 결과 파일이 아직 없습니다 (수집기가 한 번도 실행되지 않음)";
      return this.cached;
    }
    if (mtime !== this.cachedMtime) {
      try {
        const data = JSON.parse(fs.readFileSync(this.dataFile, "utf8")) as CollectResult;
        if (data.schemaVersion !== "1.0" || !Array.isArray(data.folders) || !data.cardList) {
          throw new Error(`지원하지 않는 형식 (schemaVersion ${data.schemaVersion})`);
        }
        this.cached = data;
        this.cachedMtime = mtime;
        this.lastError = null;
      } catch (e) {
        this.lastError = `수집 결과 파일을 읽을 수 없습니다: ${(e as Error).message}`;
      }
    }
    return this.cached;
  }

  /**
   * 수집 상태. 수집기가 data/collect-status.json 에 남긴 실패 정보가 있으면 함께 보여 준다.
   * collect-status.json 형식: { "ok": boolean, "at": ISO 시각, "message": string | null }
   */
  status(): CollectStatus & { dataAvailable: boolean } {
    const data = this.get();
    let collector: { ok?: boolean; at?: string; message?: string | null } = {};
    try {
      collector = JSON.parse(fs.readFileSync(this.statusFile, "utf8"));
    } catch {
      /* 상태 파일은 없어도 됨 */
    }
    const collectorFailed = collector.ok === false;
    return {
      dataAvailable: data != null,
      lastCollectedAt: data?.collectedAt ?? null,
      durationMs: data?.durationMs ?? null,
      ok: data != null && !collectorFailed && this.lastError == null,
      message: collectorFailed
        ? `마지막 수집 실패 (${collector.at ?? "시각 없음"}): ${collector.message ?? "원인 없음"}`
        : this.lastError,
      warnings: data?.warnings ?? [],
    };
  }
}
