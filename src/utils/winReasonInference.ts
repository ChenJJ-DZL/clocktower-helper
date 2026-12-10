/**
 * 终局胜方兜底推断
 *
 * 正常链路会同时写 `winResult` 与 `winReason`；但处决/夜间击杀收口在
 * React 同 tick 内连续 dispatch 时，`winResult` 偶尔会晚一帧落盘。
 * 只要 `winReason` 是可读的终局依据，UI 与快照就不该退回「👑 游戏结束」。
 *
 * 这里只做**语义明确的**关键词映射；无法判断时返回 null，不猜。
 */
export function inferWinnerFromReason(
  reason: string | null | undefined
): "good" | "evil" | null {
  if (!reason) return null;

  if (
    /恶魔已被彻底消灭|所有恶魔已被消灭|恶魔全部.*消灭|善良阵营获胜|善良阵营取得|善良.*最终胜利/.test(
      reason
    )
  ) {
    return "good";
  }

  if (
    /邪恶阵营获胜|邪恶阵营取得|邪恶.*最终胜利|存活人数仅剩\s*2\s*人|存活.*[≤<]\s*2|存活玩家全为邪恶|善良阵营存活人数不足|屠边|邪恶达成胜利/.test(
      reason
    )
  ) {
    return "evil";
  }

  return null;
}
