/**
 * 状态效果（statusEffects）过期协议 —— 唯一判据
 * ==================================================================
 * 背景（P0-2）：各能力文件对「持续到下一个黄昏」的写法碎片化：
 *   · `expiresAtDusk: true`
 *   · `duration: "until_dusk"` / `"黄昏"` / `"下个黄昏"` / `"次日黄昏"`
 *   · 数字 `duration`（按黄昏递减）、`expiresAtNight`、`drunkUntilNight`
 * 旧清理层 `clearExpiredNightEffects` 只认 `expiresAtNight / expiresAtDusk /
 * 数字 duration / drunkUntilNight`，字面量 `"黄昏"` 两边都不匹配 ⇒
 * 莽夫令选者**永久醉酒**（第 11 局 N12–N25 连卡 14 夜）。
 *
 * 本模块只做**判据**，不修改座位；写入方与清理方统一引用这里。
 */

export interface ExpiryEffect {
  type?: string;
  duration?: number | string;
  expiresAtDusk?: boolean;
  expiresAtNight?: number | boolean;
  drunkUntilNight?: number;
  [key: string]: unknown;
}

/** 这些字符串 duration 都表示「持续到下个黄昏」 */
export const DUSK_EXPIRING_DURATIONS = new Set([
  "黄昏",
  "下个黄昏",
  "次日黄昏",
  "黄昏清除",
  "until_dusk",
  "dusk",
  "next_dusk",
]);

/** 该效果是否应在进入黄昏时结算过期 */
export function isDuskExpiringEffect(e: any): boolean {
  if (!e || typeof e !== "object") return false;
  if (e.expiresAtDusk === true) return true;
  if (e.expiresAtNight !== undefined) return true;
  if (typeof e.drunkUntilNight === "number") return true;
  if (typeof e.duration === "number") return true;
  if (
    typeof e.duration === "string" &&
    DUSK_EXPIRING_DURATIONS.has(e.duration.trim())
  ) {
    return true;
  }
  return false;
}

/** 标准「至下个黄昏」效果标记（写入方统一展开） */
export const DUSK_EXPIRY_FIELDS = {
  expiresAtDusk: true,
  duration: "until_dusk",
} as const;
