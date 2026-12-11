/**
 * nominationFlow.ts —— 提名成立后的「下一步弹窗」唯一收口
 * ==================================================================
 * 背景（2026-12-11 W0-6）：提名成立后要按顺序介入旅行者：
 *   ① 🧙 侏儒 —— 同伴被提名，说书人裁定是否杀死提名者（提名照常继续）；
 *   ② ⚖️ 法官 —— 每局限一次，直接处决或让本次投票无效；
 *   ③ 否则进入常规投票输入。
 *
 * ⚠️ 为什么抽成纯函数：上述判断原本只写在 `GameStage.handlePerformNomination`；
 *   侏儒弹窗在 `GameModals` 层回调「继续」，若两处各写一份判断，必然漂移
 *   （历史教训：处决拦截链曾在 3 个文件各抄一遍，最终行为不一致）。
 *   本函数是**唯一**的后续步骤判据，两个宿主都必须调用它。
 */
import type { Role } from "../../app/data";
import type { ModalType } from "../types/modal";
import { listAliveTravelerSlots, shouldGnomeKillNominator } from "./travelerHooks";

export interface NominationStepInput {
  travelers: (Role | null)[] | null | undefined;
  judgeUsedThisGame: boolean | null | undefined;
  gnomeAmigoSeatId: number | null | undefined;
  nomineeId: number;
  nominatorId: number;
}

/**
 * 返回提名成立后应打开的下一层弹窗：
 *   · 侏儒可发动 ⇒ `TRAVELER_GNOME_CHOICE`（裁定完再由调用方递归/继续）
 *   · 法官可介入 ⇒ `TRAVELER_JUDGE_CHOICE`
 *   · 否则 ⇒ `VOTE_INPUT`
 */
export function nextNominationModal(
  input: NominationStepInput
): NonNullable<ModalType> {
  const { travelers, nomineeId, nominatorId } = input;

  if (
    shouldGnomeKillNominator({
      travelers,
      amigoSeatId: input.gnomeAmigoSeatId ?? null,
      nomineeId,
      nominatorId,
    })
  ) {
    return {
      type: "TRAVELER_GNOME_CHOICE",
      data: {
        nomineeId,
        nominatorId,
        amigoSeatId: input.gnomeAmigoSeatId as number,
      },
    };
  }

  const judgeSlot = listAliveTravelerSlots(travelers).find(
    (t) => t.role.id === "judge"
  );
  if (judgeSlot && !input.judgeUsedThisGame) {
    return {
      type: "TRAVELER_JUDGE_CHOICE",
      data: { nomineeId, nominatorId, judgeIndex: judgeSlot.index },
    };
  }

  return { type: "VOTE_INPUT", data: { voterId: nomineeId } };
}

/**
 * 侏儒已经问过之后，继续走「法官 → 投票」的后半段。
 * （避免 `nextNominationModal` 再次返回侏儒分支造成死循环。）
 */
export function nextNominationModalAfterGnome(
  input: NominationStepInput
): NonNullable<ModalType> {
  const judgeSlot = listAliveTravelerSlots(input.travelers).find(
    (t) => t.role.id === "judge"
  );
  if (judgeSlot && !input.judgeUsedThisGame) {
    return {
      type: "TRAVELER_JUDGE_CHOICE",
      data: {
        nomineeId: input.nomineeId,
        nominatorId: input.nominatorId,
        judgeIndex: judgeSlot.index,
      },
    };
  }
  return { type: "VOTE_INPUT", data: { voterId: input.nomineeId } };
}
