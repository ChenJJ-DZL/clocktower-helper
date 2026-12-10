/**
 * 哲学家（Philosopher）新引擎技能实现
 *
 * 【角色能力】首日一次，选择一个不在场的镇民角色，获得其能力。如果该角色在场，该玩家变成酒鬼。
 *
 * DAY触发，limited ability（每局一次）。
 * 选择角色而非玩家——从storytellerInput获取所选角色ID。
 * 若所选角色在场中，哲学家变成酒鬼；否则获得该角色的能力。
 */
import { roles as appRoles } from "../../../app/data";
import {
  canUseLimitedAbility,
  consumeLimitedAbility,
} from "../../utils/LimitedAbilityManager";
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import {
  AbilityTriggerTiming,
  commonPreCheckAlive,
  createRoleAbility,
} from "../core/roleAbility.types";

// 前置校验：检查是否已使用能力
const preCheckLimitedAbility = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  if (!canUseLimitedAbility(ctx.actionNode.seatId, "philosopher_gain")) {
    return { ...ctx, aborted: true, abortReason: "哲学家已经使用过能力了" };
  }
  return ctx;
};

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const chosenRoleId = ctx.storytellerInput?.chosenRoleId ?? null;

  const isCorrupted = ctx.meta.abilityEffective === false;

  if (!chosenRoleId) {
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        isCorrupted,
        abilityResult: {
          chosenRoleId: null,
          roleInPlay: false,
          becomesDrunk: false,
          used: false,
          isCorrupted,
        },
      },
    };
  }

  // 官方规则：如果该角色在场，该角色玩家醉酒；无论在场与否，哲学家获得该能力
  const duplicateSeat = ctx.snapshot.seats.find(
    (s: any) =>
      s.id !== ctx.actionNode.seatId &&
      (s.role?.id === chosenRoleId || s.originalRole?.id === chosenRoleId)
  );

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      isCorrupted,
      abilityResult: {
        chosenRoleId,
        roleInPlay: !!duplicateSeat,
        duplicateSeatId: duplicateSeat ? duplicateSeat.id : null,
        used: true,
        isCorrupted,
      },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  if (!ctx.aborted) {
    consumeLimitedAbility(ctx.actionNode.seatId, "philosopher_gain");
  }

  /**
   * ⚠️⚠️ 2026-09-21 修复 P0-B（醉酒/中毒门控缺失）：
   *   `stateUpdate` 此前不消费 `abilityEffective` ⇒ 中毒的哲学家
   *   照样获得能力继承 / 让目标醉酒。
   *
   * 🔒 注意 **`consumeLimitedAbility` 保留在门控之前** ——
   *   官方：中毒玩家的能力「不生效，但能力仍被消耗（说书人走过场）」。
   *   blocked 分支**不写** `snapshot.seats`（`isDrunk` / 能力继承都是"效果"）。
   */
  const abilityEffective = ctx.meta.abilityEffective ?? true;
  if (!abilityEffective) {
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        philosopherResult: { ...r, blockedByDrunkOrPoison: true },
        isCorrupted: true,
      },
      snapshot: {
        ...ctx.snapshot,
        _abilityResults: {
          ...((ctx.snapshot as any)._abilityResults ?? {}),
          philosopher: { ...r, blockedByDrunkOrPoison: true },
        },
      },
    };
  }

  let nextSeats = ctx.snapshot.seats ?? [];
  if (r?.duplicateSeatId != null) {
    nextSeats = nextSeats.map((s: any) => {
      if (s.id === r.duplicateSeatId) {
        const effects = [...(s.statusEffects ?? [])];
        if (
          !effects.some(
            (e: any) => e.type === "drunk" && e.source === "philosopher"
          )
        ) {
          effects.push({
            type: "drunk",
            source: "philosopher",
            sourceSeatId: ctx.actionNode.seatId,
          });
        }
        return {
          ...s,
          isDrunk: true,
          statusEffects: effects,
        };
      }
      return s;
    });
  }

  // 🎭 能力继承写入（SST：utils/grantedAbilityHelper）
  //   官方：「哲学家获得该角色的能力」——身份**不变**，能力叠加。
  //   写入通用载体 acquiredAbilities，供夜间队列 / 能力执行两处路由识别；
  //   被继承角色是一次性技能 → 继承后亦为一次性；是持续技能 → 亦为持续。
  const getRoleName = (rid: string) =>
    ((ctx.snapshot as any).selectedScript?.roles ?? []).find(
      (x: any) => x.id === rid
    )?.name ??
    appRoles.find((x) => x.id === rid)?.name ??
    rid;

  if (r?.chosenRoleId) {
    const chosenRoleName = getRoleName(r.chosenRoleId);
    nextSeats = nextSeats.map((s: any) =>
      s.id === ctx.actionNode.seatId
        ? {
            ...s,
            philosopherGainedRole: r.chosenRoleId,
            acquiredAbilities: Array.isArray(s.acquiredAbilities)
              ? s.acquiredAbilities.includes(r.chosenRoleId)
                ? s.acquiredAbilities
                : [...s.acquiredAbilities, r.chosenRoleId]
              : [r.chosenRoleId],
            statusDetails: [
              ...((s.statusDetails || []) as string[]).filter(
                (d: string) => !d.startsWith("获得能力:")
              ),
              `获得能力:${chosenRoleName}`,
            ],
          }
        : s
    );
  }

  return {
    ...ctx,
    snapshot: {
      ...ctx.snapshot,
      seats: nextSeats,
      philosopherGainedRole: r?.chosenRoleId,
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        philosopher: r,
      },
    },
    meta: { ...ctx.meta, philosopherResult: r },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  if (!r?.used) {
    const log = "[哲学家] 未使用能力";
    console.log(log);
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        prompt: `唤醒${ctx.actionNode.seatId + 1}号【哲学家】，确认是否发动能力。`,
        abilityLog: log,
      },
    };
  }

  const isCorrupted =
    ctx.meta.isCorrupted ?? ctx.meta.abilityEffective === false;
  const tag = isCorrupted ? "【受干扰】" : "";
  const chosenRoleName =
    ((ctx.snapshot as any).selectedScript?.roles ?? []).find(
      (x: any) => x.id === r.chosenRoleId
    )?.name ??
    appRoles.find((x) => x.id === r.chosenRoleId)?.name ??
    r.chosenRoleId;
  let log: string;
  let prompt: string;
  if (r.roleInPlay) {
    log = `[哲学家]${tag} 获得了【${chosenRoleName}】的能力，但该角色在场，${(r.duplicateSeatId ?? 0) + 1}号玩家变成酒鬼`;
    prompt = `唤醒${ctx.actionNode.seatId + 1}号【哲学家】，获得了【${chosenRoleName}】的能力。由于该角色在场，${(r.duplicateSeatId ?? 0) + 1}号玩家变成酒鬼。`;
  } else {
    log = `[哲学家]${tag} 获得了【${chosenRoleName}】的能力`;
    prompt = `唤醒${ctx.actionNode.seatId + 1}号【哲学家】，获得了【${chosenRoleName}】的能力。`;
  }
  console.log(log);
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      isCorrupted,
      prompt,
      abilityLog: log,
      displayInfo: {
        type: "philosopher_gain",
        chosenRoleId: r.chosenRoleId,
        isCorrupted,
        log,
      },
    },
  };
};

export const philosopherAbility = createRoleAbility({
  roleId: "philosopher",
  abilityId: "philosopher_gain",
  abilityName: "哲人之力",
  /**
   * ✅ 2026-09-22 按**官方**修正：`[DAY]` → `[EVERY_NIGHT]`
   * ------------------------------------------------------------------
   * 官方【哲学家】：「每局游戏限一次，**在夜晚时**，你可以选择一个善良角色：
   *   你获得该角色的能力。如果这个角色在场，他醉酒。」
   * ⇒ 触发时机是**夜晚**（"每局限一次"由 `preCheckLimitedAbility` 保证），
   *   与同为「每局游戏限一次·在夜晚时」的 `courtier` / `assassin`
   *   （二者都声明 `EVERY_NIGHT`）保持一致。
   *
   * 🔴 原状 `[DAY]` 造成「夜/日双入口」：日间按钮走 `dayAbilityBridge`
   *   → `useDayActions` 的 `ROLE_SELECT`；夜间节点却给**座位**选择。
   *
   * ✅ 迁移落点（已在同轮完成）：
   *   · `useNightActionHandler`：`requiresRoleSelection` 加 `philosopher`
   *     + 新增哲学家分支，把所选角色写进 `actionData.chosenRoleId`
   *     （`context.actionData` 会整体作为 `storytellerInput` 传入管道）；
   *   · `philosopher.ts`：删除 `day:` 块（撤销日间按钮）。
   */
  triggerTiming: [AbilityTriggerTiming.EVERY_NIGHT],
  firstNightPriority: 6,
  otherNightPriority: 4,
  firstNightOnly: false,
  wakePromptId: "role.philosopher.wake",
  targetConfig: { min: 0, max: 0, allowSelf: false, allowDead: false },
  preCheck: [commonPreCheckAlive, preCheckLimitedAbility],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
