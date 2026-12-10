/**
 * 召唤师（Summoner）新引擎技能实现
 *
 * 【角色能力】"在首个夜晚，你会得知三个伪装。在第三个夜晚，你要选择一名玩家：他变成由你选择的邪恶恶魔。[无恶魔在场]"
 */
import { roles as appRoles } from "../../../app/data";
import { computeDemonBluffNames } from "../../utils/lunaticFakeInfo";
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import { isSeatEvil } from "../../utils/seatAlignment";
import {
  AbilityTriggerTiming,
  commonPreCheckAlive,
  createRoleAbility,
} from "../core/roleAbility.types";

const summonerNightTimingCheck = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const nightCount = ctx.snapshot.nightCount ?? 1;
  const isFirstNight =
    ctx.snapshot.gamePhase === "firstNight" || nightCount === 1;
  if (!isFirstNight && nightCount === 2) {
    return {
      ...ctx,
      aborted: true,
      abortReason: "召唤师第2夜不行动（仅首夜得伪装，第3夜召唤恶魔）",
    };
  }
  return ctx;
};

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const abilityEffective = ctx.meta.abilityEffective ?? true;
  const nightCount = ctx.snapshot.nightCount ?? 1;
  const isFirstNight =
    ctx.snapshot.gamePhase === "firstNight" || nightCount === 1;

  if (isFirstNight) {
    const scriptIds = (ctx.snapshot as any).scriptRoleIds ?? [];
    const bluffs = computeDemonBluffNames(ctx.snapshot.seats as any, scriptIds);
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        isCorrupted: !abilityEffective,
        abilityResult: {
          isFirstNightBluffs: true,
          bluffs,
          summoned: false,
        },
      },
    };
  }

  const targetId = ctx.targetIds?.[0] ?? ctx.actionNode.targetIds?.[0] ?? null;
  if (targetId === null || targetId === undefined) {
    return {
      ...ctx,
      aborted: true,
      abortReason: "召唤师未选择转化为恶魔的目标玩家",
      meta: {
        ...ctx.meta,
        isCorrupted: !abilityEffective,
      },
    };
  }

  const chosenDemonId =
    ctx.storytellerInput?.newRoleId ??
    ctx.storytellerInput?.chosenRoleId ??
    ctx.storytellerInput?.demonRoleId ??
    ctx.storytellerInput?.roleId ??
    "imp";
  const matchedDemon = appRoles.find(
    (r) => r.id === chosenDemonId && r.type === "demon"
  );
  const finalDemonId = matchedDemon?.id ?? chosenDemonId;
  const finalDemonName = matchedDemon?.name ?? finalDemonId;

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      isCorrupted: !abilityEffective,
      abilityResult: {
        isFirstNightBluffs: false,
        targetId,
        chosenDemonId: finalDemonId,
        chosenDemonName: finalDemonName,
        summoned: abilityEffective,
      },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const abilityEffective = ctx.meta.abilityEffective ?? true;
  const newSnapshot = { ...ctx.snapshot };

  if (!r?.isFirstNightBluffs && r?.targetId != null && abilityEffective) {
    const demonRoleObj = appRoles.find((x) => x.id === r.chosenDemonId) ?? {
      id: r.chosenDemonId,
      name: r.chosenDemonName ?? r.chosenDemonId,
      type: "demon",
    };
    newSnapshot.seats = (ctx.snapshot.seats ?? []).map((s: any) => {
      if (s.id !== r.targetId) return s;
      const alreadyEvil = isSeatEvil(s);
      return {
        ...s,
        role: { ...demonRoleObj },
        isEvilConverted: alreadyEvil ? s.isEvilConverted : true,
        isGoodConverted: false,
        statusDetails: [
          ...(s.statusDetails ?? []),
          `第${ctx.snapshot.nightCount ?? 3}夜被召唤师转化为【${demonRoleObj.name}】`,
        ],
      };
    });
    if (!newSnapshot.roleAssignments)
      newSnapshot.roleAssignments = { ...ctx.snapshot.roleAssignments };
    newSnapshot.roleAssignments = {
      ...newSnapshot.roleAssignments,
      [r.targetId]: {
        ...newSnapshot.roleAssignments[r.targetId],
        id: demonRoleObj.id,
        team: "demon",
      },
    };
  }

  newSnapshot._abilityResults = {
    ...((ctx.snapshot as any)._abilityResults ?? {}),
    summoner: r,
  };

  return {
    ...ctx,
    snapshot: newSnapshot,
    meta: { ...ctx.meta, summonerResult: r },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const seatNo = ctx.actionNode.seatId + 1;
  if (r?.isFirstNightBluffs) {
    const bluffText =
      (r.bluffs?.length ?? 0) > 0
        ? `【${r.bluffs.join("】、【")}】`
        : "由说书人展示 3 个不在场善良角色伪装";
    const log = `[召唤师] 首夜得知伪装：${bluffText}`;
    console.log(log);
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        prompt: `唤醒${seatNo}号【召唤师】，向其展示三个不在场善良伪装：${bluffText}。`,
        abilityLog: log,
        displayInfo: {
          type: "summoner_bluffs",
          bluffs: r.bluffs ?? [],
          log,
          playerFacingLog: `不在场伪装：${bluffText}`,
        },
      },
    };
  }

  const demonLabel = r?.chosenDemonName ?? "恶魔";
  const log = r?.summoned
    ? `[召唤师] 将 ${r.targetId + 1} 号转化为邪恶恶魔【${demonLabel}】`
    : r?.targetId != null
      ? `[召唤师] 尝试将 ${r.targetId + 1} 号转化为【${demonLabel}】（能力失效）`
      : "[召唤师] 未选择目标";
  console.log(log);
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt: `唤醒${seatNo}号【召唤师】，在第3夜选择一名玩家转化为指定的邪恶恶魔。`,
      abilityLog: log,
      displayInfo: {
        type: "summoner_transform",
        targetId: r?.targetId,
        chosenDemonId: r?.chosenDemonId,
        chosenDemonName: demonLabel,
        summoned: Boolean(r?.summoned),
        isCorrupted: ctx.meta.isCorrupted ?? false,
        log,
      },
    },
  };
};

export const summonerAbility = createRoleAbility({
  roleId: "summoner",
  effectSemantics: "transform",
  abilityId: "summoner_night",
  abilityName: "召唤师",
  triggerTiming: [
    AbilityTriggerTiming.FIRST_NIGHT,
    AbilityTriggerTiming.EVERY_NIGHT,
  ],
  firstNightPriority: 14,
  otherNightPriority: 38,
  firstNightOnly: false,
  wakePromptId: "role.summoner.wake",
  targetConfig: { min: 1, max: 1, allowSelf: true, allowDead: false },
  preCheck: [commonPreCheckAlive, summonerNightTimingCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
