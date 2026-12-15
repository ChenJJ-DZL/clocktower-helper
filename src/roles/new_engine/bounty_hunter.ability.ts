/**
 * 赏金猎人（Bounty Hunter）新引擎技能实现
 *
 * 官方 Wiki（罂粟花开 1:1 规格书）：
 *   1. 设置调整阶段：会有一名镇民转变为邪恶阵营（[会有一名镇民转变为邪恶阵营]）。
 *   2. 首夜：得知一名邪恶玩家。
 *   3. 得知玩家死亡时：每当你得知的玩家死亡，你会在当晚得知另一名邪恶玩家
 *      （不能重复告知同一人）。
 *
 * 实现要点：
 *   - setupConfig.bountyHunterEvilConvertedId 记录被转邪恶的镇民 seatId
 *   - snapshot.bountyHunterKnownTargets: number[]  维护已告知列表
 *   - 死亡轮转：由 preCheck.rotationOnlyAfterKnownDeathCheck 把关 ——
 *     非首夜且"当前已知目标仍存活"时直接 aborted 跳过，不再每夜白送信息；
 *     因目标死亡而唤醒时会设 ctx.meta.isRotationTrigger = true（日志显示"（死亡轮转）"）。
 *
 *   - 首夜阵营告知：官方《规则细节》「应该在首个夜晚立即告知他是邪恶的」——
 *     由队列最前的 EVIL_CONVERTED_NOTICE_ID 步骤承担（见 utils/nightStepIds.ts）。
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import { isSeatEvil } from "../../utils/seatAlignment";
import { isVortoxWorldActive } from "../../utils/vortoxWorld";
import {
  createDeterministicRandom,
  type DeterministicRandom,
  nightInfoSeed,
} from "../core/deterministicRandom";
import {
  AbilityTriggerTiming,
  commonPreCheckAlive,
  createRoleAbility,
} from "../core/roleAbility.types";
import { isSeatAlive, isSeatDead } from "../../utils/seatAlive";

// ─── 辅助函数 ─────────────────────────────────────────────────────────

/**
 * 醉酒/中毒/涡流：从「非邪恶的存活玩家」中随机挑一名作为假目标。
 * 极端全邪恶情况下退回指向自己。
 *
 * ⚠️ 排除判据必须是 `isSeatEvil` **本体**（2026-10-20 修复）：
 *   旧实现只排除传入的 `aliveEvils`，而调用方的 aliveEvils 带
 *   `!knownTargets.includes` 过滤 —— 于是「已告知过的邪恶」既不在
 *   aliveEvils 里、又活着 ⇒ 回流进假目标池 ⇒ 假信息「X号是邪恶的」
 *   指向真邪恶 = **翻真**（模拟器实测 + bounty_hunter_vortox_truth_leak
 *   实验 E1 复现）。假信息的语义是「必须指善良」，与是否已告知无关。
 *
 * @param rng 确定性随机源（默认 Math.random，管线内传入按夜次播种的序列）
 */
export function pickFakeBountyTargetId(
  seats: any[],
  selfSeatId: number,
  aliveEvils: any[],
  rng: DeterministicRandom = Math.random
): number {
  const nonEvilAlive = seats.filter(
    (s: any) =>
      isSeatAlive(s) &&
      s.id !== selfSeatId &&
      !isSeatEvil(s) &&
      !aliveEvils.some((e: any) => e.id === s.id)
  );
  if (nonEvilAlive.length === 0) {
    // 极端全邪恶情况，指向自己作为假目标
    return selfSeatId;
  }
  return nonEvilAlive[Math.floor(rng() * nonEvilAlive.length)].id;
}

/**
 * 正常情况：优先得知非恶魔的邪恶玩家，并从中随机挑一名。
 *
 * @param rng 确定性随机源（默认 Math.random，管线内传入按夜次播种的序列）
 */
export function pickEvilBountyTargetId(
  aliveEvils: any[],
  rng: DeterministicRandom = Math.random
): number | null {
  if (aliveEvils.length === 0) return null;
  const nonDemonEvils = aliveEvils.filter(
    (s: any) => s.role?.type !== "demon"
  );
  const pool = nonDemonEvils.length > 0 ? nonDemonEvils : aliveEvils;
  return pool[Math.floor(rng() * pool.length)].id;
}

/**
 * preCheck 第 2 步：后续夜晚的唤醒条件
 *
 * 官方依据（赏金猎人·角色能力）：
 *   「在你的首个夜晚，你会得知一名邪恶玩家。**每当你得知的玩家死亡**，
 *    你会在当晚得知另一名邪恶玩家。」
 *
 * → 非首夜时，只有「当前已知的那名玩家已死亡」才需要唤醒；
 *   否则这一步必须跳过。旧实现声明了 triggerTiming: [FIRST_NIGHT, EVERY_NIGHT]
 *   却没有任何唤醒条件，导致**每夜都白送一名邪恶玩家**（与官方不符）。
 *
 * 注：本判定只看"当前已知"的那名（knownTargets 的最后一项）——
 * 官方口径是"放置「得知」标记的那名玩家死亡时"才移动标记。
 */
const rotationOnlyAfterKnownDeathCheck = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const snapshot = context.snapshot as any;
  const isFirstNight =
    snapshot?.gamePhase === "firstNight" || (snapshot?.nightCount ?? 1) <= 1;
  if (isFirstNight) return context;

  const known: number[] = snapshot?.bountyHunterKnownTargets ?? [];
  if (known.length === 0) return context; // 异常兜底：没有已知目标时保持原行为

  const current = known[known.length - 1];
  const seat = snapshot.seats?.find((s: any) => s.id === current);
  const diedThisNight: number[] = snapshot.deadThisNight ?? [];
  const knownIsDead =
    !seat || isSeatDead(seat) || diedThisNight.includes(current);

  if (knownIsDead) {
    // 因「已知目标死亡」而唤醒 → 标记为死亡轮转（日志/UI 会显示"（死亡轮转）"）
    return { ...context, meta: { ...context.meta, isRotationTrigger: true } };
  }

  return {
    ...context,
    aborted: true,
    abortReason: `赏金猎人已知的 ${current + 1}号 仍存活，本夜不唤醒（官方：仅在其死亡当晚再次得知）`,
  };
};

// 计算阶段：选择一名邪恶玩家（支持转邪恶镇民、说书人指定输入、首夜及后续击杀死亡轮转）
const calculateResult = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const isActive = ctx.meta.abilityEffective !== false;
  const storytellerTarget =
    ctx.storytellerInput?.targetSeatId ??
    ctx.storytellerInput?.targetId ??
    ctx.storytellerInput?.overrideResult;

  const knownTargets: number[] =
    (ctx.snapshot as any).bountyHunterKnownTargets ?? [];

  let targetId: number | null = null;

  // 🎲 确定性随机：同一夜、同一角色的重复计算（提示预演 / 实际执行）必须选出
  // 同一名玩家，否则说书人照提示念的目标会与结果弹窗、魔典标记对不上。
  const rng = createDeterministicRandom(
    nightInfoSeed(
      "bounty_hunter",
      ctx.actionNode.seatId,
      ctx.snapshot.nightCount ?? 1
    )
  );

  // 涡流判定统一走 SST（utils/vortoxWorld）——禁内联 role?.id==="vortox"
  // （三份各写各的实现漏存活检查的教训见该模块头注释）。
  const hasVortox = isVortoxWorldActive(ctx.snapshot.seats as any);
  // 🎪 骗人精（Fibbin）：官方「一名善良玩家可能得知"有问题"的信息」——
  //   打了 fibbin_misinfo 标记即按受干扰处理（与 utils/corruptedInfo 口径一致）。
  const actorSeat = ctx.snapshot.seats.find(
    (s: any) => s.id === ctx.actionNode.seatId
  );
  const hasFibbin =
    (actorSeat as any)?.statusEffects?.some?.(
      (e: any) => e?.type === "fibbin_misinfo"
    ) === true;
  const isCorrupted = !isActive || hasVortox || hasFibbin;

  if (storytellerTarget !== undefined && storytellerTarget !== null) {
    targetId = Number(storytellerTarget);
    // 受干扰时说书人指定值也不得指向真邪恶（否则假信息翻真）。
    // 说书人若主动指定善良玩家作为假目标则尊重其裁量。
    const specified = ctx.snapshot.seats.find((s: any) => s.id === targetId);
    if (isCorrupted && specified && isSeatEvil(specified)) {
      targetId = pickFakeBountyTargetId(
        ctx.snapshot.seats,
        ctx.actionNode.seatId,
        [],
        rng
      );
    }
  } else {
    // 排除：自己 + 已告知 + （默认）已死亡
    const aliveEvils = ctx.snapshot.seats.filter(
      (s: any) =>
        isSeatAlive(s) &&
        s.id !== ctx.actionNode.seatId &&
        !knownTargets.includes(s.id) &&
        isSeatEvil(s)
    );

    if (isCorrupted) {
      // 醉酒/中毒/涡流：必须返回虚假目标（绝对不能指向邪恶玩家）
      targetId = pickFakeBountyTargetId(
        ctx.snapshot.seats,
        ctx.actionNode.seatId,
        aliveEvils,
        rng
      );
    } else {
      // 正常情况：优先得知非恶魔的邪恶玩家
      targetId = pickEvilBountyTargetId(aliveEvils, rng);
    }
  }

  const targetSeat =
    targetId !== null
      ? ctx.snapshot.seats.find((s: any) => s.id === targetId)
      : null;

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      abilityResult: {
        targetId,
        targetSeatId: targetId,
        targetPlayerName:
          targetSeat?.playerName ??
          (targetId !== null ? `${targetId + 1}号` : null),
        evilFound: targetId !== null,
        isRotationTrigger: (ctx.meta as any).isRotationTrigger === true,
      },
      // ⚠️ 2026-10-20 修复：旧实现只写 `isCorrupted: !isActive`，漏了涡流分量
      //   且不写 hasVortox ⇒ UI 脱敏层拿不到干扰信号（实验 E2 复现）。
      //   两条标记都必须随涡流置真。
      hasVortox,
      isCorrupted,
      // 🎭 引擎已自掩码：受干扰时产出的目标本身就是同形假值
      //   （「X号玩家是邪恶的」指向的是**善良**玩家）。
      //   UI 脱敏层据此跳过二次替换 —— 旧缺陷正是把这枚假目标当真值
      //   再随机一次，翻到真邪恶 = 假信息变真信息（实验 E3 复现的事故链）。
      playerInfoAlreadyMasked: isCorrupted,
    },
  };
};

// 保存结果到快照
const saveResult = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  let updatedSeats = ctx.snapshot.seats;
  if (r?.targetId != null) {
    // 把新目标加入 knownTargets（避免重复告知）
    const knownTargets: number[] =
      (ctx.snapshot as any).bountyHunterKnownTargets ?? [];
    const nextKnown = knownTargets.includes(r.targetId)
      ? knownTargets
      : [...knownTargets, r.targetId];

    updatedSeats = ctx.snapshot.seats.map((s: any) => {
      if (s.id === r.targetId) {
        const details = s.statusDetails || [];
        return {
          ...s,
          statusDetails: details.includes("赏金已知")
            ? details
            : [...details, "赏金已知"],
        };
      }
      return s;
    });

    return {
      ...ctx,
      snapshot: {
        ...ctx.snapshot,
        seats: updatedSeats,
        bountyHunterKnownTargets: nextKnown,
        _abilityResults: {
          ...((ctx.snapshot as any)._abilityResults ?? {}),
          bounty_hunter: r,
        },
      },
      meta: { ...ctx.meta, bountyHunterResult: r },
    };
  }
  return {
    ...ctx,
    snapshot: {
      ...ctx.snapshot,
      seats: updatedSeats,
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        bounty_hunter: r,
      },
    },
    meta: { ...ctx.meta, bountyHunterResult: r },
  };
};

// 日志输出与 UI 展示信息
const logResult = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const tag = ctx.meta.isCorrupted ? "【受干扰】" : "";
  const rot = r?.isRotationTrigger ? "（死亡轮转）" : "";
  const selfSeatId = ctx.actionNode.seatId;

  let abilityLog = "";
  let prompt = "";

  if (r?.targetId != null) {
    abilityLog = `赏金猎人${tag}${rot}得知：${r.targetId + 1}号玩家是邪恶的`;
    prompt = `唤醒${selfSeatId + 1}号【赏金猎人】，指向${r.targetId + 1}号玩家（告诉他${r.targetId + 1}号玩家是邪恶的）。`;
  } else {
    abilityLog = `赏金猎人${tag}${rot}未发现邪恶玩家`;
    prompt = `唤醒${selfSeatId + 1}号【赏金猎人】，未发现新的邪恶玩家。`;
  }

  console.log(`[BountyHunter] ${abilityLog}`);

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      abilityLog,
      prompt,
      displayInfo: {
        type: "bounty_hunter_info",
        targetId: r?.targetId,
        targetPlayerName: r?.targetPlayerName,
        isCorrupted: ctx.meta.isCorrupted ?? false,
        isRotationTrigger: r?.isRotationTrigger ?? false,
        log: abilityLog,
      },
    },
  };
};

export const bounty_hunterAbility = createRoleAbility({
  roleId: "bounty_hunter",
  abilityId: "bounty_hunter_reveal",
  abilityName: "悬赏猎杀",
  triggerTiming: [
    AbilityTriggerTiming.FIRST_NIGHT,
    AbilityTriggerTiming.EVERY_NIGHT,
  ],
  firstNightPriority: 72,
  otherNightPriority: 105,
  firstNightOnly: false,
  wakePromptId: "role.bounty_hunter.wake",
  targetConfig: { min: 0, max: 0, allowSelf: false, allowDead: false },
  preCheck: [commonPreCheckAlive, rotationOnlyAfterKnownDeathCheck],
  calculate: [calculateResult],
  stateUpdate: [saveResult],
  postProcess: [logResult],
});
