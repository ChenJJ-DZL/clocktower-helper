/**
 * 牙噶巴卜（Yaggababble）新引擎技能实现
 *
 * 【官方角色能力】"在你的首个夜晚，你会得知一段秘密短语。每次你在白天公开说出这段短语，当天便可能会有一名玩家在这之后死亡。"
 *
 * 规则与流程要点：
 * - 首夜：向牙噶巴卜展示秘密短语（支持 `storytellerInput.phrase` / `snapshot.yaggababblePhrase` 或默认短语），不产生击杀；
 * - 后续夜晚：依据今日白天公开说出短语的次数（`storytellerInput.curseSpoken` / `spokenCount` / `snapshot.yaggababbleSpokenCountToday`）
 *   执行 0~spokenCount 名死亡（受中毒/醉酒 `abilityEffective === false`、士兵/僧侣保护与镇长弹刀约束）。
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import { isSeatAlive } from "../../utils/seatAlive";
import {
  getDemonKillImmunityType,
  isImmuneToDemonKill,
  isSeatProtected,
  resolveMayorDemonKill,
} from "../../utils/soldierImmunity";
import { isTaowuSeat, tryTaowuSubstitute } from "../../utils/taowuImmunity";
import {
  AbilityTriggerTiming,
  commonPreCheckAlive,
  createRoleAbility,
} from "../core/roleAbility.types";

const DEFAULT_YAGGABABBLE_PHRASES = [
  "这很可疑",
  "今夜不太平",
  "我觉得问题很大",
  "你们怎么看",
] as const;

export function pickYaggababblePhrase(seatId: number): string {
  const idx = Math.abs(seatId) % DEFAULT_YAGGABABBLE_PHRASES.length;
  return DEFAULT_YAGGABABBLE_PHRASES[idx] ?? "这很可疑";
}

const preCheckAlive = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  return commonPreCheckAlive(ctx);
};

const calculateResult = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const isFirstNight = Boolean(
    ctx.snapshot.isFirstNight || Number(ctx.snapshot.nightCount ?? 1) === 1
  );
  const phrase = String(
    (ctx.storytellerInput as any)?.phrase ||
      (ctx.snapshot as any)?.yaggababblePhrase ||
      pickYaggababblePhrase(ctx.actionNode.seatId)
  );

  // 首夜只得知秘密短语，不执行击杀
  if (isFirstNight) {
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        abilityResult: {
          firstNightPhrase: true,
          phrase,
          targetId: null,
          targetIds: [],
          killedIds: [],
          curseSpoken: false,
          spokenCount: 0,
          willDie: false,
          blockedReasons: [],
        },
      },
    };
  }

  const rawTargets = (ctx.targetIds ?? []).filter(
    (id): id is number => id !== undefined && id !== null
  );
  const hasExplicitCurseInput =
    (ctx.storytellerInput as any)?.curseSpoken !== undefined;
  const spokenCountInput = (ctx.storytellerInput as any)?.spokenCount;
  const snapshotSpokenCount = Number(
    (ctx.snapshot as any)?.yaggababbleSpokenCountToday ?? 0
  );

  const curseSpoken = hasExplicitCurseInput
    ? Boolean((ctx.storytellerInput as any).curseSpoken)
    : snapshotSpokenCount > 0;
  const spokenCount =
    typeof spokenCountInput === "number"
      ? spokenCountInput
      : curseSpoken
        ? Math.max(1, snapshotSpokenCount, rawTargets.length)
        : 0;

  const effective = ctx.meta.abilityEffective !== false;
  const killedIds: number[] = [];
  const blockedReasons: string[] = [];

  if (curseSpoken && rawTargets.length > 0) {
    if (!effective) {
      blockedReasons.push("牙噶巴卜处于中毒/醉酒状态，本次短语不会造成死亡");
    } else {
      const cap = Math.max(1, spokenCount);
      const selected = rawTargets.slice(0, cap);
      const seats = ctx.snapshot.seats ?? [];
      for (const tid of selected) {
        const targetSeat = seats.find((s: any) => s.id === tid);
        if (!targetSeat || !isSeatAlive(targetSeat)) {
          blockedReasons.push(`${tid + 1}号无效或已死亡`);
          continue;
        }
        if (isSeatProtected(targetSeat)) {
          blockedReasons.push(`${tid + 1}号受到保护，免于死亡`);
          continue;
        }
        if (isImmuneToDemonKill(targetSeat, true, undefined, seats)) {
          const immType = getDemonKillImmunityType(targetSeat);
          blockedReasons.push(`${tid + 1}号受到保护（${immType}），免于死亡`);
          continue;
        }
        if (
          targetSeat.role?.id === "zombuul" &&
          !(targetSeat as any).zombuulTrulyDead
        ) {
          blockedReasons.push(`${tid + 1}号为僵怖首次免死`);
          continue;
        }
        const mayorResult = resolveMayorDemonKill(
          seats,
          targetSeat,
          undefined,
          undefined,
          (ctx.storytellerInput as any)?.mayorSubstituteId,
          `mayorKill|${(ctx.snapshot as any)?.nightCount ?? 0}|yaggababble|${tid}`
        );
        if (mayorResult.substituted && mayorResult.substituteSeat) {
          if (!killedIds.includes(mayorResult.substituteSeat.id)) {
            killedIds.push(mayorResult.substituteSeat.id);
          }
        } else if (!killedIds.includes(tid)) {
          killedIds.push(tid);
        }
      }
    }
  }

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      isCorrupted: !effective,
      abilityResult: {
        firstNightPhrase: false,
        phrase,
        targetId: rawTargets[0] ?? null,
        targetIds: rawTargets,
        killedIds,
        curseSpoken,
        spokenCount,
        willDie: killedIds.length > 0,
        blockedReasons,
      },
    },
  };
};

const stateUpdateResult = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const abilityResult = ctx.meta.abilityResult as any;
  if (!abilityResult) return ctx;

  const { firstNightPhrase, phrase, targetId, killedIds, curseSpoken, willDie } =
    abilityResult;
  const nightCount = Number(ctx.snapshot.nightCount ?? 1);
  let updatedSeats = [...(ctx.snapshot.seats ?? [])];

  if (!firstNightPhrase && Array.isArray(killedIds) && killedIds.length > 0) {
    const survivedByTaowu = new Set<number>();
    for (const tid of killedIds) {
      const targetSeat = updatedSeats.find((s: any) => s.id === tid);
      if (targetSeat && isTaowuSeat(targetSeat)) {
        const sub = tryTaowuSubstitute(updatedSeats, targetSeat);
        if (sub.saved) {
          updatedSeats = sub.seats;
          survivedByTaowu.add(tid);
        }
      }
    }
    updatedSeats = updatedSeats.map((s: any) => {
      if (!killedIds.includes(s.id) || survivedByTaowu.has(s.id)) return s;
      return {
        ...s,
        isDead: true,
        markedForDeath: true,
        diedAtNight: nightCount,
        deathSource: "yaggababble_curse",
        deathSourceSeatId: ctx.actionNode.seatId,
      };
    });
  }

  const record = {
    firstNightPhrase: Boolean(firstNightPhrase),
    phrase,
    targetId,
    killedIds: killedIds ?? [],
    curseSpoken: Boolean(curseSpoken),
    willDie: Boolean(willDie),
    nightCount,
    timestamp: Date.now(),
  };

  return {
    ...ctx,
    snapshot: {
      ...ctx.snapshot,
      yaggababblePhrase: phrase,
      seats: updatedSeats,
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        yaggababble: record,
      },
    },
    meta: {
      ...ctx.meta,
      yaggaResult: record,
    },
  };
};

const postProcessResult = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const record = ctx.meta.yaggaResult as any;
  if (!record) return ctx;

  if (record.firstNightPhrase) {
    const prompt = `唤醒${ctx.actionNode.seatId + 1}号【牙噶巴卜】，告知秘密短语：【${record.phrase}】。`;
    const log = `[牙噶巴卜] 首夜得知秘密短语：【${record.phrase}】`;
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        prompt,
        abilityLog: log,
        displayInfo: {
          type: "yaggababble_phrase",
          phrase: record.phrase,
          log,
          playerFacingLog: `你的秘密短语是：【${record.phrase}】\n\n每个白天你每次公开说出这段短语，当天便可能会有一名玩家在这之后死亡。`,
        },
      },
    };
  }

  const killedLabels = (record.killedIds as number[]).map(
    (id) => `${id + 1}号`
  );
  const blockedNote =
    Array.isArray(r?.blockedReasons) && r.blockedReasons.length > 0
      ? `（${r.blockedReasons.join("；")}）`
      : "";
  const curseStatus = record.curseSpoken
    ? `已公开说出${r?.spokenCount ? ` ${r.spokenCount} 次` : ""}`
    : "今日未说出";

  const abilityLog =
    killedLabels.length > 0
      ? `牙噶巴卜（短语【${record.phrase}】${curseStatus}），击杀：【${killedLabels.join("、")}】${blockedNote}`
      : `牙噶巴卜（短语【${record.phrase}】${curseStatus}），今晚无人因该能力死亡${blockedNote}`;

  console.log(`[亚加巴布] ${abilityLog}`);

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt: `唤醒${ctx.actionNode.seatId + 1}号【牙噶巴卜】环节：短语【${record.phrase}】${curseStatus}。${killedLabels.length > 0 ? `${killedLabels.join("、")}死亡。` : "今晚无死亡。"}`,
      abilityLog,
      displayInfo: {
        type: "yaggababble_action",
        targetId: record.targetId,
        killedIds: record.killedIds,
        curseSpoken: record.curseSpoken,
        phrase: record.phrase,
        log: abilityLog,
        playerFacingLog: "你的行动已记录，请闭眼入睡。",
        storytellerCorrection:
          Array.isArray(r?.blockedReasons) && r.blockedReasons.length > 0
            ? r.blockedReasons.join("；")
            : undefined,
      },
    },
  };
};

export const yaggababbleAbility = createRoleAbility({
  roleId: "yaggababble",
  abilityId: "yaggababble_night_curse",
  abilityName: "秘密短语",
  triggerTiming: [
    AbilityTriggerTiming.FIRST_NIGHT,
    AbilityTriggerTiming.EVERY_NIGHT,
  ],
  firstNightPriority: 46,
  otherNightPriority: 59,
  firstNightOnly: false,
  wakePromptId: "role.yaggababble.wake",
  targetConfig: {
    min: 0,
    max: 3,
    allowSelf: true,
    allowDead: false,
  },
  preCheck: [preCheckAlive],
  calculate: [calculateResult],
  stateUpdate: [stateUpdateResult],
  postProcess: [postProcessResult],
});
