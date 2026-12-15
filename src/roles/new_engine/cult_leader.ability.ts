/**
 * 异教领袖（Cult Leader）新引擎技能实现
 *
 * 【官方角色能力】"每个夜晚，你会转变为与你邻近的一名存活的玩家的阵营。
 *  每个白天，你可以提议所有玩家加入你的教派，如果所有善良玩家同意加入，你的阵营获胜。"
 *
 * 夜间流程与规则要点：
 * - 使用 commonPreCheckAlive、isSeatAlive、isSeatEvil（唯一阵营真相来源）；
 * - 若健康清醒（meta.abilityEffective !== false）：
 *   · 两名最近存活邻座均为善良 → 转为/保持善良；
 *   · 两名最近存活邻座均为邪恶 → 转为/保持邪恶；
 *   · 一善一邪（evilCount === 1）→ 说书人可指定好或坏（默认转为邪恶），并唤醒通知最新阵营变化；
 * - 若醉酒/中毒（!abilityEffective）：不发生阵营转变，信息亦按受干扰处理。
 * targetConfig: { min: 0, max: 0 }
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import { isSeatAlive } from "../../utils/seatAlive";
import { isSeatEvil } from "../../utils/seatAlignment";
import {
  AbilityTriggerTiming,
  commonPreCheckAlive,
  createRoleAbility,
} from "../core/roleAbility.types";

const preCheck = async (ctx: MiddlewareContext): Promise<MiddlewareContext> => {
  return commonPreCheckAlive(ctx);
};

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const seats = ctx.snapshot.seats ?? [];
  const selfSeatId = ctx.actionNode.seatId;
  const selfIndex = seats.findIndex((s: any) => s.id === selfSeatId);
  const selfSeat = seats[selfIndex];
  const effective = ctx.meta.abilityEffective !== false;

  if (selfIndex === -1 || seats.length < 3 || !selfSeat) {
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        cultLeaderNoConvert: true,
        abilityResult: {
          result: false,
          hasOneEvilNeighbor: false,
          answer: false,
          evilNeighborCount: 0,
          alignmentChanged: false,
          isCorrupted: !effective,
        },
      },
    };
  }

  // 顺时针找最近存活邻居
  let rightNeighbor: any = null;
  for (let i = 1; i < seats.length; i++) {
    const s = seats[(selfIndex + i) % seats.length];
    if (isSeatAlive(s)) {
      rightNeighbor = s;
      break;
    }
  }

  // 逆时针找最近存活邻居
  let leftNeighbor: any = null;
  for (let i = 1; i < seats.length; i++) {
    const s = seats[(selfIndex - i + seats.length) % seats.length];
    if (isSeatAlive(s)) {
      leftNeighbor = s;
      break;
    }
  }

  const leftEvil = leftNeighbor ? isSeatEvil(leftNeighbor) : false;
  const rightEvil = rightNeighbor ? isSeatEvil(rightNeighbor) : false;
  const evilCount = (leftEvil ? 1 : 0) + (rightEvil ? 1 : 0);

  const currentlyEvil = isSeatEvil(selfSeat);
  let targetAlignment: "good" | "evil" = currentlyEvil ? "evil" : "good";

  if (effective && (leftNeighbor || rightNeighbor)) {
    const aliveNeighborCount =
      (leftNeighbor ? 1 : 0) +
      (rightNeighbor && rightNeighbor.id !== leftNeighbor?.id ? 1 : 0);
    if (evilCount === 0) {
      targetAlignment = "good";
    } else if (evilCount >= aliveNeighborCount) {
      targetAlignment = "evil";
    } else {
      // 恰有一善一邪：尊重说书人指定，否则默认向邪恶转变
      const override = (ctx.storytellerInput as any)?.cultLeaderAlignment;
      targetAlignment =
        override === "good" || override === "evil"
          ? override
          : "evil";
    }
  }

  const alignmentChanged =
    effective && targetAlignment !== (currentlyEvil ? "evil" : "good");

  // 兼容既有契约：左右恰有1个邪恶邻居时 result=true，中毒醉酒时反转告知手势
  let hasOneEvil = evilCount === 1;
  if (!effective) {
    hasOneEvil = !hasOneEvil;
  }

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      isCorrupted: !effective,
      abilityResult: {
        result: hasOneEvil,
        hasOneEvilNeighbor: hasOneEvil,
        answer: hasOneEvil,
        evilNeighborCount: evilCount,
        leftNeighborId: leftNeighbor?.id,
        rightNeighborId: rightNeighbor?.id,
        previousAlignment: currentlyEvil ? "evil" : "good",
        newAlignment: targetAlignment,
        alignmentChanged,
        isCorrupted: !effective,
      },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const selfSeatId = ctx.actionNode.seatId;
  let updatedSeats = ctx.snapshot.seats;

  if (r?.alignmentChanged) {
    const toEvil = r.newAlignment === "evil";
    updatedSeats = ctx.snapshot.seats.map((s: any) => {
      if (s.id !== selfSeatId) return s;
      const cleaned = (s.statusDetails || []).filter(
        (d: any) =>
          typeof d === "string" &&
          d !== "异教领袖转为邪恶" &&
          d !== "异教领袖转为善良"
      );
      return {
        ...s,
        isEvilConverted: toEvil,
        isGoodConverted: !toEvil,
        statusDetails: [
          ...cleaned,
          toEvil ? "异教领袖转为邪恶" : "异教领袖转为善良",
        ],
      };
    });
  }

  return {
    ...ctx,
    snapshot: {
      ...ctx.snapshot,
      seats: updatedSeats,
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        cult_leader: r,
      },
    },
    meta: { ...ctx.meta, cultLeaderResult: r },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const tag = r?.isCorrupted ? "【受干扰】" : "";
  const alignLabel = r?.newAlignment === "evil" ? "邪恶阵营" : "善良阵营";
  const resultText = r?.alignmentChanged
    ? `你的阵营已转变为【${alignLabel}】（大拇指${r.newAlignment === "evil" ? "向下" : "向上"}）`
    : r?.result
      ? `是（邻座存在邪恶玩家，当前：${alignLabel}）`
      : `阵营未变（当前：${alignLabel}）`;
  const log = `[CultLeader]${tag} 异教领袖邻座邪恶=${r?.evilNeighborCount ?? 0}，${r?.alignmentChanged ? `转变为${alignLabel}` : `维持${alignLabel}`}（手势：${r?.result ? "是" : "否"}）`;
  const playerFacingLog = r?.alignmentChanged
    ? `你的阵营已转变为：${alignLabel}`
    : `你当前所属阵营为：${alignLabel}`;
  console.log(log);
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      abilityLog: log,
      prompt: `唤醒${ctx.actionNode.seatId + 1}号【异教领袖】，告知其最新阵营为【${alignLabel}】（手势：${r?.result ? "是/拇指指示" : "否/未变"}）。`,
      displayInfo: {
        type: "cult_leader_info",
        result: r?.result,
        resultText,
        newAlignment: r?.newAlignment,
        alignmentChanged: Boolean(r?.alignmentChanged),
        log,
        playerFacingLog,
        isCorrupted: r?.isCorrupted,
      },
    },
  };
};

export const cultLeaderAbility = createRoleAbility({
  roleId: "cult_leader",
  abilityId: "cult_leader_ally",
  abilityName: "异教领袖",
  triggerTiming: [AbilityTriggerTiming.EVERY_NIGHT],
  firstNightPriority: 74,
  otherNightPriority: 107,
  firstNightOnly: false,
  wakePromptId: "role.cult_leader.wake",
  targetConfig: { min: 0, max: 0, allowSelf: false, allowDead: false },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
