/**
 * 传教士（Missionary）新引擎技能实现
 *
 * 每个夜晚，你要选择一名玩家：如果你选择了一名爪牙，
 * 他会得知他被传教士选中。被选中的爪牙会失去能力。
 */

import {
  AbilityTriggerTiming,
  commonPreCheckAlive,
  createRoleAbility,
} from "../core/roleAbility.types";

export const missionaryAbility = createRoleAbility({
  roleId: "missionary",
  abilityId: "missionary_night_ability",
  abilityName: "传教",
  triggerTiming: [
    AbilityTriggerTiming.FIRST_NIGHT,
    AbilityTriggerTiming.EVERY_NIGHT,
  ],
  // 官方夜序（json/full 归一化 → outputs/rule_conformance/official_spec.json）：
  // 传教士/Priest 首夜 25、其他夜 10；triggerTiming 仍为「每个夜晚」（无 *）。
  firstNightPriority: 25,
  otherNightPriority: 10,
  firstNightOnly: false,
  wakePromptId: "role.missionary.wake",
  targetConfig: { min: 1, max: 1, allowSelf: false, allowDead: false },
  preCheck: [commonPreCheckAlive],
  calculate: [
    async (ctx) => {
      const { targetIds, snapshot } = ctx;
      const targetId = targetIds?.[0];
      if (targetId === undefined)
        return { ...ctx, aborted: true, abortReason: "未选择目标" };
      const target = snapshot.seats.find((s: any) => s.id === targetId);
      if (!target) return { ...ctx, aborted: true, abortReason: "目标不存在" };
      const effective = ctx.meta.abilityEffective !== false;
      const isMinion = target.role?.type === "minion";
      const isMarionette = target.role?.id === "marionette";
      const isBlocked = effective && isMinion && !isMarionette;
      return {
        ...ctx,
        meta: {
          ...ctx.meta,
          isCorrupted: !effective,
          abilityResult: {
            targetId,
            isMinion,
            isMarionette,
            isBlocked,
            blockedByDrunkOrPoison: !effective,
          },
        },
      };
    },
  ],
  stateUpdate: [
    async (ctx) => {
      const r = ctx.meta.abilityResult;
      if (!r?.isBlocked) return ctx;
      const actorId = ctx.actionNode.seatId;
      return {
        ...ctx,
        snapshot: {
          ...ctx.snapshot,
          seats: ctx.snapshot.seats.map((s: any) =>
            s.id === r.targetId
              ? {
                  ...s,
                  preached: true,
                  isAbilityDisabled: true,
                  preacherSeatId: actorId,
                  statusEffects: [
                    ...(s.statusEffects || []).filter(
                      (e: any) =>
                        !(e?.type === "blocked" && e?.source === "missionary")
                    ),
                    {
                      type: "blocked",
                      source: "missionary",
                      sourceSeatId: actorId,
                    },
                  ],
                }
              : s
          ),
        },
      };
    },
  ],
  postProcess: [
    async (ctx) => {
      const r = ctx.meta.abilityResult;
      // 🔴 孤儿审计修复（2026-10-08）：此前只 console.log 不写 meta 文案（I-S2 零提示）
      const log = r?.isBlocked
        ? "[Missionary] 选中的爪牙能力被封禁"
        : r?.blockedByDrunkOrPoison
          ? "[Missionary]【受干扰】因醉酒/中毒，能力未生效"
          : r?.isMarionette
            ? "[Missionary] 选中提线木偶，官方规则不通知且不封禁"
            : "[Missionary] 选中的玩家不是爪牙，无事发生";
      console.log(log);
      return {
        ...ctx,
        meta: {
          ...ctx.meta,
          abilityLog: log,
          prompt: `唤醒${ctx.actionNode.seatId + 1}号【传教士】，选择一名玩家：若他是爪牙，其能力被封禁且他会得知被选中。`,
        },
      };
    },
  ],
});
