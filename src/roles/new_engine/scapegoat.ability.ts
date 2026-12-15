/**
 * 替罪羊（Scapegoat）新引擎技能实现
 *
 * 【官方百科能力】"如果你的阵营的一名玩家被处决，你可能会代替他被处决。"
 *
 * 运作方式：
 * - 当一名与替罪羊同阵营的玩家（考虑间谍/陌客等注册判定）即将被处决时，
 *   说书人可以选择由替罪羊来代替该玩家被处决。
 * - 替罪羊会因此被处决并死亡，原被提名的玩家免于处决和死亡。
 * - 若当晚送葬者存活，送葬者会得知替罪羊在白天被处决。
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import {
  AbilityTriggerTiming,
  createRoleAbility,
  commonPreCheckAlive,
} from "../core/roleAbility.types";
import { canScapegoatSubstitute } from "../../utils/expansionMechanics";

const preCheck = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const aliveCtx = await commonPreCheckAlive(ctx);
  if (aliveCtx.aborted) return aliveCtx;

  const scapegoatSeat = ctx.snapshot.seats.find(
    (s: any) => s.id === ctx.actionNode.seatId
  );
  if (!scapegoatSeat) {
    return { ...aliveCtx, aborted: true, abortReason: "替罪羊已死亡" };
  }

  // 检查原被处决者
  const nominatedSeatId =
    ctx.storytellerInput?.nominatedSeatId ??
    (ctx.actionNode as any).nominatedSeatId ??
    ctx.snapshot.nominatedPlayerId;

  const nominatedSeat = ctx.snapshot.seats.find((s: any) => s.id === nominatedSeatId);
  if (!nominatedSeat) {
    return { ...aliveCtx, aborted: true, abortReason: "未找到被处决玩家" };
  }

  // 必须是同阵营（考虑伪装）
  if (!canScapegoatSubstitute(scapegoatSeat, nominatedSeat)) {
    return { ...aliveCtx, aborted: true, abortReason: "被处决玩家与替罪羊不同阵营" };
  }

  return aliveCtx;
};

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const scapegoatSeatId = ctx.actionNode.seatId;
  const nominatedSeatId =
    ctx.storytellerInput?.nominatedSeatId ??
    (ctx.actionNode as any).nominatedSeatId ??
    ctx.snapshot.nominatedPlayerId;

  // 说书人选择是否触发替罪羊替代
  const shouldSubstitute =
    ctx.storytellerInput?.shouldSubstitute !== undefined
      ? ctx.storytellerInput.shouldSubstitute
      : true;

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      abilityResult: {
        scapegoatSeatId,
        nominatedSeatId,
        substituted: shouldSubstitute,
        executedSeatId: shouldSubstitute ? scapegoatSeatId : nominatedSeatId,
      },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  if (!r?.substituted) return ctx;

  const scapegoatSeatId = r.scapegoatSeatId;
  const nominatedSeatId = r.nominatedSeatId;

  // 替罪羊代替死亡，原玩家存活
  const updatedSeats = ctx.snapshot.seats.map((s: any) => {
    if (s.id === scapegoatSeatId) {
      return {
        ...s,
        isDead: true,
        deathReason: "executed",
        statusDetails: [...(s.statusDetails ?? []), "代替同阵营玩家被处决"],
      };
    }
    if (s.id === nominatedSeatId) {
      // 免死
      return {
        ...s,
        isDead: false,
      };
    }
    return s;
  });

  return {
    ...ctx,
    snapshot: {
      ...ctx.snapshot,
      seats: updatedSeats,
      executedTodayId: scapegoatSeatId,
      deadTodayIds: [...(ctx.snapshot.deadTodayIds ?? []), scapegoatSeatId],
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        scapegoat: r,
      },
    },
    meta: { ...ctx.meta, scapegoatResult: r },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  if (!r?.substituted) {
    const log = `[替罪羊] 说书人决定不触发替罪羊代替处决，${(r?.nominatedSeatId ?? -1) + 1}号正常被处决`;
    console.log(log);
    return { ...ctx, meta: { ...ctx.meta, abilityLog: log } };
  }

  const log = `[替罪羊] ${r.scapegoatSeatId + 1}号替罪羊代替${r.nominatedSeatId + 1}号被处决并死亡！`;
  console.log(log);
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      abilityLog: log,
      prompt: `替罪羊代替${r.nominatedSeatId + 1}号被处决。宣告替罪羊死亡。`,
      displayInfo: {
        type: "scapegoat_substitution",
        scapegoatSeatId: r.scapegoatSeatId,
        nominatedSeatId: r.nominatedSeatId,
        log,
      },
    },
  };
};

/**
 * 替罪代刑 · 能力配置（宿主无关）
 *
 * ⚠️ 官方替罪羊**仅 traveler**（`roles_index` outsider 24 个中无替罪羊）。
 * 仓库内另有一条 outsider 侧 `scapegoat`（剧本「无名之墓」），系**历史误植**，
 * 删除留待独立批次。故 traveler 正身 id 隔离为 `scapegoat_traveler`。
 */
const scapegoatConfig = {
  abilityName: "替罪代刑",
  triggerTiming: [AbilityTriggerTiming.PASSIVE],
  firstNightPriority: null,
  otherNightPriority: null,
  firstNightOnly: false,
  wakePromptId: "",
  targetConfig: { min: 0, max: 0, allowSelf: false, allowDead: false },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
};

export const scapegoatAbility = createRoleAbility({
  ...scapegoatConfig,
  roleId: "scapegoat",
  abilityId: "scapegoat_execution_substitution",
});

/**
 * ⭐ 旅行者正身别名（2026-10-13 修「零接线」缺陷）
 *
 * 缺陷事实：能力查找 `getAbilityForRole` 走
 *   `abilityId.startsWith(roleId) || ability.roleId === roleId`
 * 两个判据对 `scapegoat_traveler` **都不成立**（注册键为
 * `scapegoat_execution_substitution`，roleId 为 `scapegoat`）
 * ⇒ 圆桌上落座的旅行者替罪羊**查不到任何能力**。
 *
 * 修法：显式注册同形别名，使 traveler 正身可被命中；
 * 两套 id 各自独立，不影响 outsider 侧误植条目的后续删除。
 */
export const scapegoatTravelerAbility = createRoleAbility({
  ...scapegoatConfig,
  roleId: "scapegoat_traveler",
  abilityId: "scapegoat_traveler_execution_substitution",
});
