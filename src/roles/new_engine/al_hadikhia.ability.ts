/**
 * 哈迪哈（Al-Hadikhia）新引擎技能实现
 *
 * 【角色能力】"每个夜晚*，选择3名玩家。拂晓时，依次询问这3名玩家是否愿意存活。
 *   如果所有人都选择存活，则所有人死亡。如果有任何人选择死亡，则选择死亡的人死亡。"
 *
 * 夜间选3人 → 拂晓阶段依次进行"选生/选死"交互。
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import {
  AbilityTriggerTiming,
  createRoleAbility,
  commonPreCheckAlive,
} from "../core/roleAbility.types";

export const preCheck = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const nightCount = ctx.snapshot?.nightCount ?? 1;
  const gamePhase = (ctx.snapshot as any)?.gamePhase;
  if (nightCount === 1 || gamePhase === "firstNight") {
    return {
      ...ctx,
      aborted: true,
      abortReason: "哈迪哈/哈迪寂亚仅在除首个夜晚之外的夜晚行动",
    };
  }
  return commonPreCheckAlive(ctx);
};

export const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const targetIds =
    ctx.targetIds?.length >= 3
      ? ctx.targetIds.slice(0, 3)
      : (ctx.actionNode.targetIds?.slice(0, 3) ?? []);

  if (targetIds.length < 3) {
    return { ...ctx, aborted: true, abortReason: "哈迪哈目标不足3人" };
  }

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      abilityResult: {
        targetIds,
        validTargetCount: targetIds.length,
        alHadikhiaActive: true,
      },
    },
  };
};

export const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const effective = ctx.meta.abilityEffective !== false;
  if (!effective) {
    return {
      ...ctx,
      snapshot: {
        ...ctx.snapshot,
        _abilityResults: {
          ...((ctx.snapshot as any)._abilityResults ?? {}),
          al_hadikhia: { ...r, blockedByDrunkOrPoison: true },
        },
      },
      meta: {
        ...ctx.meta,
        isCorrupted: true,
        alHadikhiaResult: { ...r, blockedByDrunkOrPoison: true },
      },
    };
  }
  if (!r?.targetIds?.length) return ctx;
  return {
    ...ctx,
    snapshot: {
      ...ctx.snapshot,
      alHadikhiaTargets: r.targetIds,
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        al_hadikhia: r,
      },
    },
    meta: { ...ctx.meta, alHadikhiaResult: r },
  };
};

export const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const effective = ctx.meta.abilityEffective !== false;
  const targets = (r?.targetIds ?? [])
    .map((id: number) => `${id + 1}号`)
    .join("、");
  const log = effective
    ? `[AlHadikhia] 哈迪哈选择: ${targets || "无"}`
    : `[AlHadikhia] 哈迪哈处于醉酒/中毒状态，选择(${targets || "无"})未生效`;
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      abilityLog: log,
      prompt: effective
        ? `唤醒${ctx.actionNode.seatId + 1}号【哈迪哈】，选择3名玩家。`
        : `${ctx.actionNode.seatId + 1}号【哈迪哈】处于醉酒/中毒状态，能力未生效。`,
      // 拂晓生/死交互：3 目标齐且未受干扰时挂 HADESIA_KILL_CONFIRM 弹窗
      // （GameModals 挂载，confirmHadesia 按官方规则结算：都活→全灭，否则选死者亡）
      ...(effective && r?.targetIds?.length === 3
        ? {
            modal: {
              type: "HADESIA_KILL_CONFIRM",
              data: { targetIds: r.targetIds },
            },
          }
        : {}),
    },
  };
};

export const alHadikhiaAbility = createRoleAbility({
  roleId: "al_hadikhia",
  effectSemantics: "kill",
  abilityId: "al_hadikhia_night",
  abilityName: "哈迪哈",
  triggerTiming: [AbilityTriggerTiming.EVERY_NIGHT],
  firstNightPriority: null,
  otherNightPriority: 51,
  firstNightOnly: false,
  otherNightOnly: true,
  wakePromptId: "role.al_hadikhia.wake",
  targetConfig: { min: 3, max: 3, allowSelf: true, allowDead: false },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
