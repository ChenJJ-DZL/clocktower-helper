/**
 * 旅馆服务员（Inn Attendant）新引擎技能实现
 *
 * 【角色能力】"每个夜晚，你可以保护一名玩家免受伤害。"
 *
 * 每夜选择一名玩家施加保护效果，使其免疫夜间死亡。
 * allowSelf: true — 可以保护自己
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import {
  AbilityTriggerTiming,
  createRoleAbility,
  commonPreCheckAlive,
} from "../core/roleAbility.types";

const preCheck = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  return commonPreCheckAlive(ctx);
};

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const targetId = ctx.targetIds?.[0] ?? ctx.actionNode.targetIds?.[0] ?? null;
  if (targetId == null)
    return { ...ctx, aborted: true, abortReason: "未选择目标" };
  const effective = ctx.meta.abilityEffective !== false;
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      isCorrupted: !effective,
      abilityResult: {
        targetId,
        protected: effective,
        applied: effective,
        blockedByDrunkOrPoison: !effective,
        innAttendantId: ctx.actionNode.seatId,
      },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const effective = ctx.meta.abilityEffective !== false;
  const nightCount = Number(ctx.snapshot.nightCount ?? 1);
  if (!effective || !r?.applied || r?.targetId == null) {
    return {
      ...ctx,
      snapshot: {
        ...ctx.snapshot,
        _abilityResults: {
          ...((ctx.snapshot as any)._abilityResults ?? {}),
          inn_attendant: r,
        },
      },
      meta: { ...ctx.meta, innAttendantResult: r },
    };
  }
  const stripOwn = (effects: any[] | undefined) =>
    (effects ?? []).filter(
      (e: any) => !(e?.type === "protected" && e?.source === "inn_attendant")
    );
  // 为目标添加保护状态（受醉酒/中毒门控）
  const updatedSeats = ctx.snapshot.seats.map((s: any) => {
    const cleaned = stripOwn(s.statusEffects);
    if (s.id === r.targetId) {
      return {
        ...s,
        protectedTonight: true,
        statusEffects: [
          ...cleaned,
          {
            type: "protected",
            source: "inn_attendant",
            sourceSeatId: ctx.actionNode.seatId,
            appliedAtNight: nightCount,
            expiresAtNight: nightCount + 1,
          },
        ],
      };
    }
    return cleaned.length === (s.statusEffects ?? []).length
      ? s
      : { ...s, statusEffects: cleaned };
  });
  return {
    ...ctx,
    snapshot: {
      ...ctx.snapshot,
      seats: updatedSeats,
      protectedTonight: [
        ...((ctx.snapshot as any).protectedTonight ?? []),
        r.targetId,
      ],
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        inn_attendant: r,
      },
    },
    meta: { ...ctx.meta, innAttendantResult: r },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const tag = ctx.meta.isCorrupted ? "【受干扰】" : "";
  const log =
    r?.targetId != null
      ? r?.applied
        ? `[旅馆服务员] ${ctx.actionNode.seatId + 1}号 保护 ${r.targetId + 1}号`
        : `[旅馆服务员]${tag} ${ctx.actionNode.seatId + 1}号 选择保护 ${r.targetId + 1}号（因醉酒/中毒未生效）`
      : "[旅馆服务员] 未保护";
  console.log(log);
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt: `唤醒${ctx.actionNode.seatId + 1}号【旅馆服务员】，选择一名玩家保护。`,
      abilityLog: log,
    },
  };
};

export const inn_attendantAbility = createRoleAbility({
  roleId: "inn_attendant",
  effectSemantics: "protect",
  abilityId: "inn_attendant_protect",
  abilityName: "旅馆服务员",
  triggerTiming: [AbilityTriggerTiming.EVERY_NIGHT],
  firstNightPriority: 38,
  otherNightPriority: 38,
  firstNightOnly: false,
  wakePromptId: "role.inn_attendant.wake",
  targetConfig: { min: 1, max: 1, allowSelf: true, allowDead: false },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
