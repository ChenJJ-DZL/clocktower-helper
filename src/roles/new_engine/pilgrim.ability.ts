/**
 * 修行者（Pilgrim）新引擎技能实现（实验角色）
 *
 * 【角色能力】"每个夜晚，你会得知距离最近的邪恶玩家方向。"
 *
 * 计算最近邪恶玩家的方向（座位索引差值）。如果左右距离相等，随机选择。
 * 如果没有邪恶玩家存活，得知"没有邪恶玩家"。
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import {
  AbilityTriggerTiming,
  commonPreCheckAlive,
  createRoleAbility,
} from "../core/roleAbility.types";
import { isSeatAlive } from "../../utils/seatAlive";

const EVIL_TYPES = new Set(["minion", "demon"]);

function calcDirection(seats: any[], selfId: number): string {
  const alive = seats.filter(
    (s: any) =>
      s.id !== selfId && isSeatAlive(s) && s.role && EVIL_TYPES.has(s.role.type)
  );
  if (alive.length === 0) return "无邪恶玩家";

  // 计算最近邪恶玩家的方向（基于座位索引差值的绝对值）
  let nearest: any = alive[0];
  let minDist = Infinity;
  for (const e of alive) {
    const dist = Math.abs(e.id - selfId);
    if (dist < minDist) {
      minDist = dist;
      nearest = e;
    }
  }
  return nearest.id < selfId ? "左方" : "右方";
}

export function pickFakeDirection(realDirection: string): string {
  if (realDirection === "左方") return "右方";
  if (realDirection === "右方") return "左方";
  return "左方";
}

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const isCorrupted = ctx.meta.abilityEffective === false;
  const realDirection = calcDirection(
    ctx.snapshot.seats,
    ctx.actionNode.seatId
  );
  const direction = isCorrupted
    ? pickFakeDirection(realDirection)
    : realDirection;
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      isCorrupted,
      playerInfoAlreadyMasked: isCorrupted,
      abilityResult: { direction, isCorrupted },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  return {
    ...ctx,
    meta: { ...ctx.meta, pilgrimResult: r },
    snapshot: {
      ...ctx.snapshot,
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        pilgrim: r,
      },
    },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const log = `[Pilgrim] 最近邪恶玩家方向: ${r?.direction ?? "未知"}`;
  console.log(log);
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt: `唤醒${ctx.actionNode.seatId + 1}号【修行者】，告知${r?.direction ?? "无结果"}。`,
      abilityLog: log,
      displayInfo: { type: "pilgrim_info", direction: r?.direction ?? "", log },
    },
  };
};

export const pilgrimAbility = createRoleAbility({
  roleId: "pilgrim",
  abilityId: "pilgrim_nightly_direction",
  abilityName: "邪恶感知",
  /**
   * 🔴 孤儿审计修复（2026-10-08）：官方能力是「在你的**首个**夜晚，你会得知……」
   * （见 townsfolk/pilgrim.ts detailedDescription——此前头注漏抄了「首个」二字，
   *  导致 16/16 每夜唤醒）。官方 = 首夜 only ⇒ otherNightPriority 归 null。
   */
  triggerTiming: [AbilityTriggerTiming.FIRST_NIGHT],
  firstNightPriority: 16,
  otherNightPriority: null,
  firstNightOnly: true,
  wakePromptId: "role.pilgrim.wake",
  targetConfig: { min: 0, max: 0, allowSelf: false, allowDead: false },
  preCheck: [commonPreCheckAlive],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
