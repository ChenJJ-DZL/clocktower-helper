/**
 * 寡妇（Widow）新引擎技能实现
 *
 * 【角色能力】"在你的首个夜晚，你能查看魔典并选择一名玩家：他中毒。随后，始终会有一名善良玩家知道寡妇在场。"
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import { isSeatEvil } from "../../utils/seatAlignment";
import {
  createDeterministicRandom,
  nightInfoSeed,
} from "../core/deterministicRandom";
import {
  AbilityTriggerTiming,
  commonPreCheckAlive,
  createRoleAbility,
} from "../core/roleAbility.types";
import { buildGrimoireData } from "./spy.ability";

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const abilityEffective = ctx.meta.abilityEffective ?? true;
  const targetId = ctx.targetIds?.[0] ?? ctx.actionNode.targetIds?.[0] ?? null;

  const goodSeats = (ctx.snapshot.seats ?? []).filter((s: any) => {
    const role = s.role ?? ctx.snapshot.roleAssignments?.[s.id];
    if (!role) return false;
    const roleType = role.type ?? role.team;
    return (
      !isSeatEvil(s) && (roleType === "townsfolk" || roleType === "outsider")
    );
  });
  const goodRoles = goodSeats.map((s: any) => ({
    seatId: s.id,
    roleId: s.role?.id ?? ctx.snapshot.roleAssignments?.[s.id]?.id ?? null,
    roleName: s.role?.name ?? null,
  }));

  const rng = createDeterministicRandom(
    nightInfoSeed("widow", ctx.actionNode.seatId, ctx.snapshot.nightCount ?? 1)
  );
  const grimoire = buildGrimoireData(
    ctx.snapshot.seats as any,
    ctx.snapshot,
    ctx.snapshot.nightCount ?? 1,
    !abilityEffective,
    rng
  );

  let notifiedGoodSeatId: number | null =
    ctx.storytellerInput?.notifiedGoodSeatId ?? null;
  if (notifiedGoodSeatId == null && abilityEffective && goodSeats.length > 0) {
    const picked = goodSeats[Math.floor(rng() * goodSeats.length)];
    notifiedGoodSeatId = picked?.id ?? null;
  }

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      isCorrupted: !abilityEffective,
      grimoireData: grimoire,
      abilityResult: {
        targetId,
        widowConnected: targetId != null,
        poisonedTargetId: abilityEffective ? targetId : null,
        notifiedGoodSeatId,
        goodRoles,
      },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const abilityEffective = ctx.meta.abilityEffective ?? true;
  const selfSeatId = ctx.actionNode.seatId;

  let updatedSeats = ctx.snapshot.seats ?? [];
  if (abilityEffective && r?.targetId != null) {
    updatedSeats = updatedSeats.map((s: any) => {
      if (s.id !== r.targetId) return s;
      const existing = (s.statusEffects ?? []).filter(
        (e: any) => !(e.type === "poisoned" && e.source === "widow")
      );
      return {
        ...s,
        isPoisoned: true,
        statusEffects: [
          ...existing,
          {
            type: "poisoned",
            source: "widow",
            sourceSeatId: selfSeatId,
            duration: "until_source_dead",
          },
        ],
      };
    });
  }

  return {
    ...ctx,
    snapshot: {
      ...ctx.snapshot,
      seats: updatedSeats,
      widowConnected: r.widowConnected,
      widowConnectedTarget: r.targetId,
      widowNotifiedGoodSeatId: r.notifiedGoodSeatId ?? null,
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        widow: r,
      },
    },
    meta: { ...ctx.meta, widowResult: r },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const grimoire = ctx.meta.grimoireData;
  const notifyText =
    r?.notifiedGoodSeatId != null
      ? `，通知 ${r.notifiedGoodSeatId + 1}号善良玩家：寡妇在场`
      : "";
  const log =
    r?.targetId != null
      ? `[寡妇] 查看魔典并令 ${r.targetId + 1} 号玩家中毒${notifyText}`
      : `[寡妇] 查看魔典，未选择中毒目标${notifyText}`;
  console.log(log);
  const grimoireSummary = (grimoire?.players ?? [])
    .map((p: any) => `${p.seatId + 1}号:${p.roleName}`)
    .join(" / ");
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt: `唤醒${ctx.actionNode.seatId + 1}号【寡妇】，查看魔典并选择一名玩家中毒；随后通知一名善良玩家寡妇在场。`,
      abilityLog: log,
      displayInfo: {
        type: "widow_grimoire",
        targetId: r?.targetId,
        notifiedGoodSeatId: r?.notifiedGoodSeatId ?? null,
        grimoire,
        goodRoles: r?.goodRoles ?? [],
        isCorrupted: ctx.meta.isCorrupted ?? false,
        log: grimoireSummary ? `${log}\n魔典：${grimoireSummary}` : log,
      },
    },
  };
};

export const widowAbility = createRoleAbility({
  roleId: "widow",
  effectSemantics: "poison",
  abilityId: "widow_night",
  abilityName: "寡妇",
  triggerTiming: [AbilityTriggerTiming.FIRST_NIGHT],
  firstNightPriority: 31,
  otherNightPriority: null,
  firstNightOnly: true,
  wakePromptId: "role.widow.wake",
  targetConfig: { min: 1, max: 1, allowSelf: true, allowDead: false },
  preCheck: [commonPreCheckAlive],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
