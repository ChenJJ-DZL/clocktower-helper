/**
 * 🩸 痢蛭（Lleech）宿主共生判据
 *
 * 官方【角色能力】：
 *   "每个夜晚*，你要选择一名玩家：他死亡。在你的首个夜晚，你要选择一名存活的玩家：
 *    他中毒，只有当他处于死亡状态时你才会立即死亡。"
 *
 * 纯函数供 `useGameController::killPlayer` 与单测共享。
 */

import type { Seat } from "../../app/data";
import { isBaristaCleared } from "./gameRules";
import { isSeatAlive, isSeatDead } from "./seatAlive";
import { isSeatDisabled } from "./seatDisabled";

function isLeechSeat(seat: Partial<Seat> & { roleId?: string }): boolean {
  return (seat.role?.id ?? (seat as any).roleId) === "leech";
}

function getLeechHostEffects(
  seat: Partial<Seat>
): Array<{ type?: string; source?: string; sourceSeatId?: number }> {
  return ((seat as any).statusEffects ?? []).filter(
    (e: any) => e?.type === "leech_host"
  );
}

/** 场上是否存在存活的、对应于指定痢蛭（或任意痢蛭）的宿主玩家 */
export function hasAliveLeechHost(
  seats: readonly Partial<Seat>[],
  leechSeatId?: number
): boolean {
  return seats.some((s) => {
    if (!isSeatAlive(s)) return false;
    const hostEffects = getLeechHostEffects(s);
    if (hostEffects.length === 0) return false;
    if (leechSeatId === undefined) return true;
    return hostEffects.some(
      (e) => e.sourceSeatId == null || e.sourceSeatId === leechSeatId
    );
  });
}

/**
 * 判断目标座位是否因「痢蛭存活宿主未死」而免受死亡。
 * - 若痢蛭自身处于醉酒/中毒/失去能力状态（isSeatDisabled），其能力失效，正常死亡；
 * - 若来源为宿主连带死亡（`leech_host_death`），不再自保。
 */
export function isProtectedByAliveLeechHost(
  seats: readonly Partial<Seat>[],
  targetSeat: (Partial<Seat> & { roleId?: string }) | undefined | null,
  source?: string
): boolean {
  if (!targetSeat || !isLeechSeat(targetSeat)) return false;
  if (source === "leech_host_death") return false;
  if (isSeatDisabled(targetSeat as Seat)) return false;
  return hasAliveLeechHost(seats, targetSeat.id);
}

/**
 * 找出「因宿主刚死亡而必须立即死亡」的存活痢蛭座位 ID。
 *
 * @param seats 死亡落库后的座位列表
 * @param deadHostId 刚死亡的座位 ID
 * @param options 可选上下文（处决来源 + 主谋联动相克）
 */
export function resolveLeechChainDeaths(
  seats: readonly (Partial<Seat> & { roleId?: string })[],
  deadHostId: number,
  options?: { isExecution?: boolean }
): number[] {
  const deadHost = seats.find((s) => s.id === deadHostId);
  if (!deadHost || !isSeatDead(deadHost)) return [];

  const hostEffects = getLeechHostEffects(deadHost);
  const legacyHostMatched = (s: any) =>
    (seats as any).lleechHost === deadHostId || s.lleechHost === deadHostId;
  if (hostEffects.length === 0 && !legacyHostMatched(deadHost)) {
    return [];
  }

  // Jinx【主谋 × 痢蛭】：如果主谋存活且痢蛭的宿主死于处决，痢蛭存活但失去能力
  if (options?.isExecution) {
    const mastermindAlive = seats.some(
      (s) =>
        isSeatAlive(s) &&
        (s.role?.id ?? (s as any).roleId) === "mastermind" &&
        (isBaristaCleared(s) || !isSeatDisabled(s as Seat, seats as Seat[]))
    );
    if (mastermindAlive) return [];
  }

  const out: number[] = [];
  for (const s of seats) {
    if (!isSeatAlive(s) || !isLeechSeat(s) || s.id === undefined) continue;
    // 官方：痢蛭醉酒/中毒失去能力时，宿主死亡不会触发痢蛭连带死亡
    if (!isBaristaCleared(s) && isSeatDisabled(s as Seat, seats as Seat[])) {
      continue;
    }
    const matchesEffect =
      hostEffects.length > 0 &&
      hostEffects.some(
        (e) => e.sourceSeatId == null || e.sourceSeatId === s.id
      );
    if (matchesEffect || !hasAliveLeechHost(seats, s.id)) {
      out.push(s.id);
    }
  }
  return out;
}
