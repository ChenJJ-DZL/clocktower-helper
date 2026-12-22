/* eslint-disable react-hooks/exhaustive-deps */
"use client";

import { useCallback, useMemo } from "react";
import type { GamePhase, Role, Seat } from "../../app/data";
import { checkGameEnd, isPlayerEvil } from "../../app/gameLogic";
import { getRoleDefinition } from "../roles";
import type { ModalType } from "../types/modal";
import type { DayActionContext } from "../types/roleDefinition";
import { applyActorVictoryFlip } from "../utils/actorVictory";
import {
  checkCannotGainAbility,
  isAntagonismEnabled,
} from "../utils/antagonism";
import { withCharadePermanentDrunk } from "../utils/charadeSetup";
import {
  executeDayAbilityViaNewEngine,
  getNewEngineDayAbility,
} from "../utils/dayAbilityBridge";
import {
  FABLED_SEAT_ID,
  isStorytellerNominatorId,
} from "../utils/fabledLock";
import { computeIsPoisoned, isBaristaCleared } from "../utils/gameRules";
import { showAlert } from "../utils/nativeDialogShim";
import {
  checkNominationPair,
  revokeNominationOnVoteCancelled,
} from "../utils/nominationEligibility";
import { executePlagueDoctorMinionAbility } from "../utils/plagueDoctorMinion";
import {
  isSeatDemon,
  isSeatMinion,
  isSeatTraveler,
} from "../utils/seatAlignment";
import { isSeatDead } from "../utils/seatAlive";
import { isSeatDisabled } from "../utils/seatDisabled";
import { hasTravelerRole } from "../utils/travelerHooks";
import { isVortoxWorldActive } from "../utils/vortoxWorld";

/**
 * DayAbilityConfig 类型重新声明（与 useGameController 中一致）
 */
export interface DayAbilityConfig {
  roleId: string;
  title: string;
  description: string;
  usage: "daily" | "once";
  actionType?: "lunaticKill";
  logMessage: (seat: Seat) => string;
}

/**
 * 白天行动函数的依赖接口
 */
export interface DayActionsDeps {
  // State
  seats: Seat[];
  roles: Role[];
  currentModal: ModalType;
  gamePhase: GamePhase;
  /** ⭐ 当前夜数（P0-3：供日间桥接的确定性随机播种，必须与结算路径同源） */
  nightCount?: number;
  nominationMap: Record<number, number>;
  nominationRecords: { nominators: Set<number>; nominees: Set<number> };
  witchActive: boolean;
  witchCursedId: number | null;
  /**
   * 🧳 旅行者槽位（定长 4，null = 空/已离场）。
   * 主教（Bishop）等旅行者规则需要读它 —— **禁止** `seats.filter(type==="traveler")`。
   */
  travelers?: (Role | null)[];
  virginGuideInfo: {
    targetId: number;
    nominatorId: number;
    isFirstTime: boolean;
    nominatorIsTownsfolk: boolean;
  } | null;
  dayAbilityForm: Record<string, any>;
  cerenovusTarget?: {
    targetId: number;
    roleName: string;
    checkedToday?: boolean;
  } | null;
  setCerenovusTarget?: (val: any) => void;

  // Setters
  setCurrentModal: React.Dispatch<React.SetStateAction<ModalType>>;
  setSeats: React.Dispatch<React.SetStateAction<Seat[]>>;
  setNominationMap: React.Dispatch<
    React.SetStateAction<Record<number, number>>
  >;
  setNominationRecords: React.Dispatch<
    React.SetStateAction<{ nominators: Set<number>; nominees: Set<number> }>
  >;
  setTodayMinionNominated: React.Dispatch<React.SetStateAction<boolean>>;
  setVirginGuideInfo: React.Dispatch<React.SetStateAction<any>>;
  setWitchCursedId: React.Dispatch<React.SetStateAction<number | null>>;
  setWitchActive: React.Dispatch<React.SetStateAction<boolean>>;
  setVoteInputValue: (val: string) => void;
  setShowVoteErrorToast: (val: boolean) => void;
  setExecutedPlayerId: React.Dispatch<React.SetStateAction<number | null>>;
  setTodayExecutedId: React.Dispatch<React.SetStateAction<number | null>>;
  setHasExecutedThisDay:
    | React.Dispatch<React.SetStateAction<boolean>>
    | undefined;
  setCurrentDuskExecution: React.Dispatch<React.SetStateAction<number | null>>;
  setVfxTrigger: React.Dispatch<React.SetStateAction<any>>;
  setWinResult: React.Dispatch<React.SetStateAction<any>>;
  setWinReason: React.Dispatch<React.SetStateAction<string | null>>;
  setGamePhase: React.Dispatch<React.SetStateAction<GamePhase>>;
  setDayAbilityForm: React.Dispatch<React.SetStateAction<Record<string, any>>>;
  setVotedThisRound: React.Dispatch<React.SetStateAction<number[]>>;

  // Functions
  addLog: (msg: string | { message: string; summary?: string }) => void;
  killPlayer: (targetId: number, options?: any) => void;
  checkGameOver: (
    seats: Seat[],
    executedPlayerId?: number | null,
    isEndOfDay?: boolean,
    damselGuessed?: boolean,
    klutzGuessedEvil?: boolean
  ) => void;
  isActorDisabledByPoisonOrDrunk: (seat: Seat) => boolean;
  getRegistrationCached: (targetPlayer: Seat, viewingRole?: Role | null) => any;
  saveHistory: () => void;
  hasUsedAbility: (roleId: string, seatId: number) => boolean;
  hasUsedDailyAbility: (roleId: string, seatId: number) => boolean;
  markAbilityUsed: (roleId: string, seatId: number) => void;
  markDailyAbilityUsed: (roleId: string, seatId: number) => void;
  continueToNextAction: () => void;
  proceedToFirstNight: (rolesToUse?: Role[]) => void;
  changeRole: (seatId: number, roleId: string, roles: Role[]) => void;
  dispatch: (action: any) => void;
  victoryRef?: React.MutableRefObject<{ winner: string; reason: string } | null>;
  /** 终局时冻结复盘快照（GameContext 写入；不能经 logicDispatch，终局后会被守卫忽略） */
  setVictorySnapshot?: (snapshot: Seat[]) => void;
  /** 👁️ P1-5 恐惧之灵：记录提名关系与取消提名回调，用于精确识别是否由恐惧之灵本人提名 */
  onNominationRecorded?: (nomineeId: number, nominatorId: number) => void;
  onNominationCancelled?: (nomineeId?: number | null) => void;
}

/**
 * useDayActions - 处理白天行动的 Hook
 * 从 useGameController 中提取的 Group B 函数
 */
export function useDayActions(deps: DayActionsDeps) {
  const {
    seats,
    roles,
    currentModal,
    gamePhase,
    nightCount,
    nominationMap,
    nominationRecords,
    witchActive,
    witchCursedId,
    travelers,
    virginGuideInfo,
    cerenovusTarget,
    setCerenovusTarget,
    setCurrentModal,
    setSeats,
    setNominationMap,
    setNominationRecords,
    setTodayMinionNominated,
    setVirginGuideInfo,
    setWitchCursedId,
    setWitchActive,
    setVoteInputValue,
    setShowVoteErrorToast,
    setExecutedPlayerId,
    setTodayExecutedId,
    setHasExecutedThisDay,
    setCurrentDuskExecution,
    setVfxTrigger,
    setWinResult,
    setWinReason,
    setGamePhase,
    setDayAbilityForm,
    setVotedThisRound,
    addLog,
    killPlayer,
    checkGameOver,
    isActorDisabledByPoisonOrDrunk,
    getRegistrationCached,
    saveHistory,
    hasUsedAbility,
    hasUsedDailyAbility,
    markAbilityUsed,
    markDailyAbilityUsed,
    continueToNextAction,
    proceedToFirstNight,
    changeRole,
    dispatch,
    victoryRef,
    setVictorySnapshot,
    onNominationRecorded,
    onNominationCancelled,
  } = deps;

  const executeNomination = useCallback(
    (
      sourceId: number,
      id: number,
      options?: {
        virginGuideOverride?: {
          isFirstTime: boolean;
          nominatorIsTownsfolk: boolean;
        };
        openVoteModal?: boolean;
      }
    ) => {
      // 🕊️ 主教（traveler）：官方「**只有说书人可以发起提名**。每个白天说书人
      //   至少要提名一名你对立阵营的玩家。」
      //   ⇒ 主教在场时，提名者不再是座位，而是「说书人」（sourceId =
      //     STORYTELLER_NOMINATOR_ID）。反过来，**非**主教在场时不允许说书人提名。
      const isStorytellerNomination = isStorytellerNominatorId(sourceId);
      const bishopInPlay = hasTravelerRole(travelers, "bishop");
      if (isStorytellerNomination && !bishopInPlay) {
        addLog("说书人只有在主教（旅行者）在场时才能发起提名");
        return false;
      }
      if (!isStorytellerNomination && bishopInPlay) {
        addLog("🕊️ 主教在场：只有说书人可以发起提名（玩家无法自行提名）");
        return false;
      }

      // 🎯 官方规则（贞洁者条目原文）：「一名已死亡的玩家提名了贞洁者。然而已死亡
      // 玩家无法发起提名。说书人宣布这次提名无效。」——执行层必须再校验，不能只靠 UI 拦。
      const nominatorSeat = isStorytellerNomination
        ? null
        : seats.find((s) => s.id === sourceId);
      if (
        !isStorytellerNomination &&
        (!nominatorSeat || isSeatDead(nominatorSeat))
      ) {
        addLog("只有存活的玩家可以发起提名");
        return false;
      }

      // 🛐 P1-5 无神论者：可提名「说书人」（FABLED_SEAT_ID = 77，虚拟座位，不在 seats）
      if (id === FABLED_SEAT_ID) {
        if (!seats.some((s) => s.role?.id === "atheist")) {
          addLog("🛐 只有无神论者在场时才能提名说书人");
          return false;
        }
        const nominatorsSet0 =
          nominationRecords?.nominators instanceof Set
            ? nominationRecords.nominators
            : new Set(
                Array.isArray(nominationRecords?.nominators)
                  ? nominationRecords.nominators
                  : []
              );
        const nomineesSet0 =
          nominationRecords?.nominees instanceof Set
            ? nominationRecords.nominees
            : new Set(
                Array.isArray(nominationRecords?.nominees)
                  ? nominationRecords.nominees
                  : []
              );
        const pairCheck0 = checkNominationPair(
          { nominators: nominatorsSet0, nominees: nomineesSet0 },
          sourceId,
          id
        );
        if (!pairCheck0.ok) {
          addLog(pairCheck0.reason!);
          return false;
        }
        saveHistory();
        setNominationMap((prev) => ({ ...(prev || {}), [id]: sourceId }));
      onNominationRecorded?.(id, sourceId);
        setNominationRecords(
          (prev: { nominators: Set<number>; nominees: Set<number> }) => ({
            nominators: new Set(
              prev?.nominators instanceof Set
                ? prev.nominators
                : Array.isArray(prev?.nominators)
                  ? prev.nominators
                  : []
            ).add(sourceId),
            nominees: new Set(
              prev?.nominees instanceof Set
                ? prev.nominees
                : Array.isArray(prev?.nominees)
                  ? prev.nominees
                  : []
            ).add(id),
          })
        );
        addLog(`🛐 ${sourceId + 1}号提名了【说书人（${FABLED_SEAT_ID}号位）】`);
        setVoteInputValue("");
        setShowVoteErrorToast(false);
        if (options?.openVoteModal !== false) {
          setCurrentModal({ type: "VOTE_INPUT", data: { voterId: id } });
        }
        return { success: true, virginHandled: false };
      }

      // 🎯 官方规则（M-02）：已死亡玩家可以被提名（假死僵怖必须可被再次提名处决），
      //   仅禁止死亡玩家发起提名（上方已拦）。
      const nomineeSeat = seats.find((s) => s.id === id);
      if (!nomineeSeat) {
        addLog(`未找到 ${id + 1}号玩家，无法提名`);
        return false;
      }

      const nominatorsSet =
        nominationRecords?.nominators instanceof Set
          ? nominationRecords.nominators
          : new Set(
              Array.isArray(nominationRecords?.nominators)
                ? nominationRecords.nominators
                : []
            );
      const nomineesSet =
        nominationRecords?.nominees instanceof Set
          ? nominationRecords.nominees
          : new Set(
              Array.isArray(nominationRecords?.nominees)
                ? nominationRecords.nominees
                : []
            );

      // 🗣️ 每个黄昏「每名玩家最多发起 1 次提名、最多被提名 1 次」（官方规则）。
      //    判定收口在 utils/nominationEligibility，避免各调用点各写一份。
      const pairCheck = checkNominationPair(
        { nominators: nominatorsSet, nominees: nomineesSet },
        sourceId,
        id
      );
      if (!pairCheck.ok) {
        addLog(pairCheck.reason!);
        return false;
      }

      saveHistory();

      const isNomineeWitchCursed =
        (witchActive && witchCursedId === sourceId) ||
        (nominatorSeat as any)?.isCursed === true ||
        (nominatorSeat?.statusEffects ?? []).some(
          (e: any) => e.type === "cursed" && e.source === "witch"
        );
      if (isNomineeWitchCursed) {
        const witchSeat = seats.find((s) => s.role?.id === "witch");
        const witchHealthy =
          !witchSeat ||
          ((!witchSeat.isDead || witchSeat.hasAbilityEvenDead) &&
            (isBaristaCleared(witchSeat) || !isSeatDisabled(witchSeat, seats)));
        // 官方【女巫】：「当只有三名玩家存活时（不计旅行者），你失去能力。」
        const aliveCount = seats.filter(
          (s) => !s.isDead && !isSeatTraveler(s)
        ).length;
        if (witchHealthy && aliveCount > 3) {
          addLog(`${sourceId + 1}发起提名触发女巫诅咒立刻死亡`);
          killPlayer(sourceId, {
            skipGameOverCheck: false,
            recordNightDeath: false,
          });
          setWitchCursedId(null);
          setWitchActive(false);
          setSeats((prev) =>
            prev.map((s) =>
              s.id === sourceId
                ? {
                    ...s,
                    isCursed: false,
                    statusEffects: (s.statusEffects ?? []).filter(
                      (e: any) => !(e.type === "cursed" && e.source === "witch")
                    ),
                  }
                : s
            )
          );
          if (
            sourceId === id ||
            (nominatorSeat && isSeatDemon(nominatorSeat))
          ) {
            return false;
          }
        }
      }
      // 🗣️ 合并写入而不是整体覆盖：nominationMap 是「被提名者 → 提名者」的映射，
      //    同一黄昏内可能已存在他人提名的条目；覆盖会让先前条目的 UI 高亮消失。
      //    （对"每人每黄昏各限 1 次"无直接影响——那条由 nominationRecords 保证。）
      setNominationMap((prev) => ({ ...(prev || {}), [id]: sourceId }));
      onNominationRecorded?.(id, sourceId);

      // 爪牙提名判定（城镇公告员）：
      // 陌客默认注册为邪恶爪牙（造成干扰），间谍默认注册为善良（不主动算爪牙）
      const isRecluseMinion =
        nominatorSeat?.role?.id === "recluse" &&
        (nominatorSeat as any).registerAsEvil !== false;
      const isSpyGood =
        nominatorSeat?.role?.id === "spy" &&
        (nominatorSeat as any).registerAsGood !== false &&
        (nominatorSeat as any).registerAsEvil !== true;
      const isActualMinion =
        nominatorSeat && isSeatMinion(nominatorSeat) && !isSpyGood;
      if (isActualMinion || isRecluseMinion) {
        setTodayMinionNominated(true);
      }

      const target = seats.find((s) => s.id === id);
      const virginOverride = options?.virginGuideOverride;

      // 🔧 贞洁者（Virgin）规则：
      // 官方规则：当你首次被提名时，如果提名你的玩家是镇民，他立刻被处决。
      // 间谍默认注册为镇民（造成干扰），若间谍提名贞洁者，间谍被处决！
      // 陌客默认注册为邪恶/爪牙/恶魔（造成干扰），若陌客提名贞洁者，不触发处决。
      if (target?.role?.id === "virgin") {
        const isVirginUsed = !!(
          hasUsedAbility("virgin", id) ||
          target.hasUsedVirginAbility ||
          (target as any).hasBeenNominated ||
          (target as any).abilityUsed ||
          virginOverride?.isFirstTime === false
        );

        if (isVirginUsed) {
          addLog(
            `提示：【${id + 1}号-贞洁者】在整局游戏中已被提名过，其被动技能是一次性的且已失效，本次提名按正常投票流程处理`
          );
        } else {
          // 首次被提名：永久消耗贞洁者能力（双重持久化：markAbilityUsed + Seat 状态）
          markAbilityUsed("virgin", id);

          const isVirginDisabled =
            !isBaristaCleared(target) && isSeatDisabled(target, seats);
          const isSpyAsTownsfolk =
            nominatorSeat?.role?.id === "spy" &&
            (nominatorSeat as any).registerAsGood !== false &&
            (nominatorSeat as any).registerAsEvil !== true;
          const isRecluseAsTownsfolk =
            nominatorSeat?.role?.id === "recluse" &&
            (nominatorSeat as any).registerAsTownsfolk === true;
          const isRealTownsfolk =
            virginOverride?.nominatorIsTownsfolk ??
            (nominatorSeat &&
              ((nominatorSeat.role?.type === "townsfolk" &&
                nominatorSeat.role?.id !== "drunk" &&
                nominatorSeat.role?.id !== "recluse") ||
                isSpyAsTownsfolk ||
                isRecluseAsTownsfolk));

          const nominatorName = nominatorSeat?.role?.name || "镇民";

          if (!isVirginDisabled && isRealTownsfolk) {
            // 条件 ① + ② 均满足：处决提名者，跳过投票环节，当天白天结束推进至夜晚
            // 先标记贞洁者已消耗能力（保持提名者此刻仍为存活状态，以便 dispatch EXECUTE_PLAYER 正确计入利维坦善良处决计数）
            const virginConsumedSeats = seats.map((s) =>
              s.id === id
                ? {
                    ...s,
                    hasBeenNominated: true,
                    hasUsedVirginAbility: true,
                    abilityUsed: true,
                  }
                : s
            );
            setSeats(virginConsumedSeats);
            dispatch({ type: "EXECUTE_PLAYER", targetId: sourceId });

            const updatedSeats = virginConsumedSeats.map((s) =>
              s.id === sourceId ? { ...s, isDead: true } : s
            );
            setSeats(updatedSeats);

            setExecutedPlayerId(sourceId);
            setTodayExecutedId(sourceId);
            setHasExecutedThisDay?.(true);
            setCurrentDuskExecution(sourceId);

            setNominationMap({});
            setNominationRecords(
              (prev: { nominators: Set<number>; nominees: Set<number> }) => ({
                nominators: new Set(
                  prev?.nominators
                    ? prev.nominators instanceof Set
                      ? prev.nominators
                      : prev.nominators
                    : []
                ).add(sourceId),
                nominees: new Set(
                  prev?.nominees
                    ? prev.nominees instanceof Set
                      ? prev.nominees
                      : prev.nominees
                    : []
                ).add(id),
              })
            );

            addLog(
              `📣 【${sourceId + 1}号-${nominatorName}】提名了【${id + 1}号-贞洁者】`
            );
            addLog(
              `⚡️ 触发贞洁者能力：因【${sourceId + 1}号-${nominatorName}】是真实镇民，【${sourceId + 1}号】被立即处决死亡！`
            );

            checkGameOver(updatedSeats, sourceId);

            if (!victoryRef?.current) {
              setCurrentModal({
                type: "EXECUTION_RESULT",
                data: {
                  message: `【${sourceId + 1}号-${nominatorName}】提名了【${id + 1}号-贞洁者】\n触发贞洁者能力，【${sourceId + 1}号】被立即处决死亡！`,
                  isVirginTrigger: true,
                },
              });
            }
            // 🔧 返回 virginHandled 标记：贞洁者已自动处决提名者（跳过投票环节）
            return { success: true, virginHandled: true };
          } else {
            // 首次被提名，但贞洁者中毒醉酒或提名者非真实镇民：不处决，但能力已消耗
            setSeats((prevSeats) =>
              prevSeats.map((s) =>
                s.id === id
                  ? {
                      ...s,
                      hasBeenNominated: true,
                      hasUsedVirginAbility: true,
                      abilityUsed: true,
                    }
                  : s
              )
            );
            addLog(
              `📣 【${sourceId + 1}号-${nominatorSeat?.role?.name || "玩家"}】提名了【${id + 1}号-贞洁者】`
            );
            if (isVirginDisabled) {
              addLog(
                `ℹ️ 【${id + 1}号-贞洁者】处于中毒/醉酒状态，被动能力失效，贞洁者技能已消耗`
              );
            } else {
              addLog(
                `ℹ️ 【${sourceId + 1}号】非真实镇民，未触发贞洁者处决，贞洁者技能已消耗`
              );
            }
          }
        }
      }

      if (nominatorSeat?.role?.id === "golem") {
        const hasUsedGolem =
          hasUsedAbility("golem", sourceId) ||
          (nominatorSeat as any).golemUsed ||
          (nominatorSeat as any).abilityUsed;
        if (hasUsedGolem) {
          addLog(
            `提示：【${sourceId + 1}号-魔像】本局游戏已发起过一次提名，其能力每局限一次，本次提名无效`
          );
          return { success: false, virginHandled: false };
        }

        markAbilityUsed("golem", sourceId);

        const isGolemDisabled =
          !isBaristaCleared(nominatorSeat) && isSeatDisabled(nominatorSeat, seats);
        const targetSeat = seats.find((s) => s.id === id);
        const isRecluseDemon =
          targetSeat?.role?.id === "recluse" &&
          (targetSeat as any).registerAsEvil !== false &&
          (targetSeat as any).registerAsDemon !== false;
        const isSpyDemon =
          targetSeat?.role?.id === "spy" &&
          (targetSeat as any).registerAsDemon === true;
        const isDemon =
          targetSeat &&
          (targetSeat.role?.type === "demon" ||
            targetSeat.isDemonSuccessor ||
            isRecluseDemon ||
            isSpyDemon);

        setNominationRecords(
          (prev: { nominators: Set<number>; nominees: Set<number> }) => ({
            nominators: new Set(
              prev?.nominators
                ? prev.nominators instanceof Set
                  ? prev.nominators
                  : prev.nominators
                : []
            ).add(sourceId),
            nominees: new Set(
              prev?.nominees
                ? prev.nominees instanceof Set
                  ? prev.nominees
                  : prev.nominees
                : []
            ).add(id),
          })
        );

        const updatedSeats = seats.map((s) =>
          s.id === sourceId
            ? {
                ...s,
                golemUsed: true,
                abilityUsed: true,
              }
            : s
        );
        setSeats(updatedSeats);

        if (!isDemon && !isGolemDisabled) {
          addLog(
            `🗿 【${sourceId + 1}号-魔像】提名了【${id + 1}号】，被提名者不是恶魔，被魔像直接处决杀死！（不进行常规投票）`
          );
          killPlayer(id, {
            source: "golem",
            recordNightDeath: false,
            skipGameOverCheck: false,
          });
          setCurrentModal({
            type: "EXECUTION_RESULT",
            data: {
              message: `【${sourceId + 1}号-魔像】提名了【${id + 1}号】！\n被提名者不是恶魔，直接被魔像处决杀死！（不进行常规投票）`,
              isInstantNight: true,
            },
          });
        } else if (isGolemDisabled) {
          addLog(
            `🗿 【${sourceId + 1}号-魔像】处于醉酒/中毒状态，提名【${id + 1}号】未触发直接击杀。（魔像能力已消耗，不进行常规投票）`
          );
          setCurrentModal({
            type: "EXECUTION_RESULT",
            data: {
              message: `【${sourceId + 1}号-魔像】处于醉酒/中毒状态，提名【${id + 1}号】能力未生效！（魔像能力已消耗）`,
              isInstantNight: true,
            },
          });
        } else {
          addLog(
            `🗿 【${sourceId + 1}号-魔像】提名了【${id + 1}号-恶魔】，目标是恶魔，未产生击杀。（魔像能力已消耗，不进行常规投票）`
          );
          setCurrentModal({
            type: "EXECUTION_RESULT",
            data: {
              message: `【${sourceId + 1}号-魔像】提名了【${id + 1}号】！\n被提名者是恶魔，未产生击杀。（魔像能力已消耗，不进行常规投票）`,
              isInstantNight: true,
            },
          });
        }
        return { success: true, virginHandled: true };
      }

      setNominationRecords(
        (prev: { nominators: Set<number>; nominees: Set<number> }) => ({
          nominators: new Set(
            prev?.nominators
              ? prev.nominators instanceof Set
                ? prev.nominators
                : prev.nominators
              : []
          ).add(sourceId),
          nominees: new Set(
            prev?.nominees
              ? prev.nominees instanceof Set
                ? prev.nominees
                : prev.nominees
              : []
          ).add(id),
        })
      );
      addLog(
        isStorytellerNomination
          ? `🕊️ 说书人（主教规则）提名 ${id + 1}号`
          : `${sourceId + 1}号提名 ${id + 1}号`
      );
      setVoteInputValue("");
      setShowVoteErrorToast(false);
      if (options?.openVoteModal !== false) {
        setCurrentModal({ type: "VOTE_INPUT", data: { voterId: id } });
      }
      return { success: true, virginHandled: false };
    },
    [
      nominationRecords,
      seats,
      travelers,
      witchActive,
      witchCursedId,
      killPlayer,
      addLog,
      setNominationMap,
      setTodayMinionNominated,
      setSeats,
      setCurrentModal,
      setNominationRecords,
      setVoteInputValue,
      setShowVoteErrorToast,
      setWitchCursedId,
      setWitchActive,
      isActorDisabledByPoisonOrDrunk,
      setExecutedPlayerId,
      setTodayExecutedId,
      setHasExecutedThisDay,
      setCurrentDuskExecution,
      dispatch,
      hasUsedAbility,
      markAbilityUsed,
      checkGameOver,
      saveHistory,
      onNominationRecorded,
    ]
  );

  const cancelNomination = useCallback(
    (nominatorId?: number | null, nomineeId?: number | null) => {
      setNominationRecords(
        (prev: { nominators: Set<number>; nominees: Set<number> }) =>
          // 🗣️ 走共享模块：只有**显式取消**才恢复资格。
          //    （投票完成时上层用 consumeVoteSettled() 分流，不会走到这里。）
          revokeNominationOnVoteCancelled(
            prev,
            nominatorId ?? null,
            nomineeId ?? null
          )
      );
      setNominationMap((prev) => {
        if (!prev) return {};
        const next = { ...prev };
        if (nomineeId !== undefined && nomineeId !== null) {
          delete next[nomineeId];
        } else {
          return {};
        }
        return next;
      });
      onNominationCancelled?.(nomineeId ?? null);
      const nominatorText =
        nominatorId !== undefined && nominatorId !== null
          ? `${nominatorId + 1}号`
          : "";
      const nomineeText =
        nomineeId !== undefined && nomineeId !== null
          ? `${nomineeId + 1}号`
          : "";
      const pairText =
        nominatorText || nomineeText
          ? `（${nominatorText}${nominatorText && nomineeText ? " → " : ""}${nomineeText}）`
          : "";
      addLog(`ℹ️ 取消了提名${pairText}，已恢复提名与被提名资格`);
    },
    [setNominationRecords, setNominationMap, addLog, onNominationCancelled]
  );

  const handleVirginGuideConfirm = useCallback(() => {
    if (!virginGuideInfo) return;
    executeNomination(virginGuideInfo.nominatorId, virginGuideInfo.targetId, {
      virginGuideOverride: {
        isFirstTime: virginGuideInfo.isFirstTime,
        nominatorIsTownsfolk: virginGuideInfo.nominatorIsTownsfolk,
      },
    });
    setVirginGuideInfo(null);
    setCurrentModal(null);
  }, [virginGuideInfo, executeNomination, setVirginGuideInfo, setCurrentModal]);

  const handleDayAction = useCallback(
    (id: number) => {
      if (currentModal?.type !== "DAY_ACTION") return;
      const { type, sourceId } = currentModal.data;
      setCurrentModal(null);
      if (type === "nominate") {
        executeNomination(sourceId, id);
      } else if (type === "slayer") {
        const shooter = seats.find((s) => s.id === sourceId);
        if (!shooter) return;
        if (shooter.hasUsedSlayerAbility) {
          showAlert("该玩家已经使用过猎手能力了！");
          return;
        }
        if (shooter.isDead) {
          addLog(`${sourceId + 1}号已死亡无法开枪`);
          setCurrentModal({
            type: "SHOOT_RESULT",
            // 官方（officialRoleDocs.json · 猎手 · 角色能力）：「每局游戏限一次，你可以在白天时
            // 公开选择一名玩家：如果他是恶魔，他死亡。」——射手已死亡 ⇒ 能力无从发动 ⇒ 无事发生。
            data: { message: "无事发生（射手已死亡）", isDemonDead: false },
          });
          return;
        }
        setCurrentModal({
          type: "SLAYER_SELECT_TARGET",
          data: { shooterId: sourceId },
        });
        return;
      } else if (type === "lunaticKill") {
        saveHistory();
        const killer = seats.find((s) => s.id === sourceId);
        if (!killer || killer.role?.id !== "psychopath") return;
        if (hasUsedDailyAbility("psychopath", sourceId)) {
          addLog(
            `${sourceId + 1}号(精神病患者) 尝试再次使用日杀能力但本局每名精神病患者只能日杀一次当前已用完`
          );
          setCurrentModal({
            type: "EXECUTION_RESULT",
            data: { message: "精神病患者每局只能日杀一次当前已用完" },
          });
          return;
        }
        const target = seats.find((s) => s.id === id);
        if (!target) return;
        if (target.isDead) {
          addLog(
            `${sourceId + 1}号(精神病患者) 试图在白天杀死 ${id + 1}号，但对方已死亡`
          );
          setCurrentModal({
            type: "EXECUTION_RESULT",
            data: { message: `${id + 1}号已死亡，未产生新的死亡` },
          });
        } else {
          setVfxTrigger({ seatId: id, type: "slayer" });
          setTimeout(() => setVfxTrigger(null), 1000);

          addLog(`${sourceId + 1}号(精神病患者) 在提名前公开杀死 ${id + 1}号`);
          killPlayer(id);
        }
        markDailyAbilityUsed("psychopath", sourceId);
        addLog("精神病患者本局的日间击杀能力已经使用完毕，之后不能再发动");
      }
    },
    [
      currentModal,
      seats,
      saveHistory,
      hasUsedDailyAbility,
      markDailyAbilityUsed,
      executeNomination,
      addLog,
      setCurrentModal,
      killPlayer,
      setVfxTrigger,
    ]
  );

  const handleDrunkCharadeSelect = useCallback(
    (selectedCharadeRoleId: string) => {
      const targetSeat =
        (currentModal?.type === "DRUNK_CHARADE_SELECT" &&
        currentModal.data?.seatId !== undefined
          ? seats.find((s) => s.id === currentModal.data.seatId)
          : null) ||
        seats.find(
          (s) =>
            (s.role?.id === "drunk" || s.role?.id === "marionette") &&
            !s.charadeRole
        );
      if (!targetSeat) {
        addLog("[handleDrunkCharadeSelect] 未找到需要设置伪装身份的座位");
        setCurrentModal(null);
        continueToNextAction();
        return;
      }

      const selectedRole = roles.find((r) => r.id === selectedCharadeRoleId);
      if (!selectedRole) {
        showAlert("选择的伪装身份无效，请重试。");
        setCurrentModal(null);
        return;
      }

      setSeats((prevSeats) =>
        prevSeats.map((s) => {
          if (s.id === targetSeat.id) {
            const roleName = s.role?.name || "角色";
            addLog(
              `为 ${s.id + 1}号 ${roleName} 设置伪装身份：${selectedRole.name}`
            );
            // 🍺 伪装身份必须与「永久醉酒」同时落地（唯一入口）。
            //   ⚠️ 历史缺陷（用户实测）：这里曾只给**酒鬼**设 `isDrunk`，
            //   提线木偶既没 isDrunk 也没 statusEffects → 中间件判能力有效
            //   → 木偶被当作赏金猎人时**得知真实邪恶玩家**（违反官方）。
            return withCharadePermanentDrunk({
              ...s,
              charadeRole: selectedRole,
              displayRole: selectedRole,
            });
          }
          return s;
        })
      );
      setCurrentModal(null);

      if (gamePhase === "setup" || gamePhase === "check") {
        proceedToFirstNight(roles);
      } else {
        continueToNextAction();
      }
    },
    [
      seats,
      roles,
      gamePhase,
      setSeats,
      setCurrentModal,
      addLog,
      continueToNextAction,
      proceedToFirstNight,
      (currentModal?.data as any)?.seatId,
      currentModal?.type,
    ]
  );

  const registerVotes = useCallback(
    (seatIds: number[]) => {
      setVotedThisRound(seatIds);
    },
    [setVotedThisRound]
  );

  const handleDayAbilityTrigger = useCallback(
    (seat: Seat, config: DayAbilityConfig) => {
      if (!seat.role || seat.isDead) return;
      if (config.usage === "once" && hasUsedAbility(config.roleId, seat.id))
        return;
      if (
        config.usage === "daily" &&
        hasUsedDailyAbility(config.roleId, seat.id)
      )
        return;
      saveHistory();
      if (config.actionType === "lunaticKill") {
        setCurrentModal({
          type: "DAY_ACTION",
          data: { type: "lunaticKill", sourceId: seat.id },
        });
        return;
      }
      if (config.roleId === "savant" || config.roleId === "savant_mr") {
        if (seat.hasUsedDayAbility || seat.dayAbilityResult) {
          handleViewDayAbilityResult(seat.id);
          return;
        }
        setCurrentModal({
          type: "SAVANT_RESULT",
          data: { infoA: "", infoB: "", isReadOnly: false },
        });
        return;
      }
      if (
        ["amnesiac", "fisherman", "engineer", "gossip"].includes(config.roleId)
      ) {
        setCurrentModal({
          type: "DAY_ABILITY",
          data: { roleId: config.roleId, seatId: seat.id },
        });
        setDayAbilityForm({});
        return;
      }
      addLog(config.logMessage(seat));
      if (config.usage === "once") {
        markAbilityUsed(config.roleId, seat.id);
      } else {
        markDailyAbilityUsed(config.roleId, seat.id);
      }
    },
    [
      hasUsedAbility,
      hasUsedDailyAbility,
      saveHistory,
      markAbilityUsed,
      markDailyAbilityUsed,
      addLog,
      setCurrentModal,
      setDayAbilityForm,
    ]
  );

  const handleViewDayAbilityResult = useCallback(
    (sourceSeatId: number) => {
      const sourceSeat = seats.find((s) => s.id === sourceSeatId);
      if (!sourceSeat || !sourceSeat.role) return;

      const isCharade =
        sourceSeat.role.id === "drunk" || sourceSeat.role.id === "marionette";
      const effectiveRole = isCharade
        ? sourceSeat.charadeRole || sourceSeat.role
        : sourceSeat.role;
      const displayRoleName =
        isCharade && sourceSeat.charadeRole
          ? sourceSeat.charadeRole.name
          : sourceSeat.role?.name || "";

      // 1. 如果有明确保存的结构化 dayAbilityResult
      if ((sourceSeat as any).dayAbilityResult) {
        const res = (sourceSeat as any).dayAbilityResult;
        if (res.type === "SHOOT_RESULT") {
          const phaseText = res.phaseText || "白天阶段";
          const targetId = res.targetId;
          const detail =
            res.detail ||
            `${phaseText}${
              targetId !== undefined && targetId !== null
                ? `向【${targetId + 1}号】玩家开枪，`
                : ""
            }结果：`;
          setCurrentModal({
            type: "SHOOT_RESULT",
            data: {
              message: res.message || "无事发生",
              isDemonDead: !!res.isDemonDead,
              targetId: res.targetId,
              shooterId: sourceSeatId,
              phaseText,
              detail,
            },
          });
          return;
        }
        if (res.type === "ARTIST_RESULT" && res.result) {
          showAlert(res.result, "🎨 艺术家技能结果");
          return;
        }
        if (
          res.type === "SAVANT_RESULT" &&
          (res.infoA || res.infoB || res.info1 || res.info2)
        ) {
          setCurrentModal({
            type: "SAVANT_RESULT",
            data: {
              infoA: res.infoA || res.info1 || "",
              infoB: res.infoB || res.info2 || "",
              isReadOnly: true,
            },
          });
          return;
        }
        if (res.type === "JUGGLER_JUDGE" || res.correctCount !== undefined) {
          showAlert(
            `杂耍艺人公开猜测结果：\n得知的数字为 ${res.correctCount ?? 0}（猜对 ${res.correctCount ?? 0} 个角色）`,
            "🤹 杂耍艺人技能结果"
          );
          return;
        }
        if (res.message || res.summary) {
          showAlert(res.message || res.summary, `${displayRoleName} 技能结果`);
          return;
        }
      }

      // 2. 猎手默认回退展示
      if (effectiveRole?.id === "slayer") {
        setCurrentModal({
          type: "SHOOT_RESULT",
          data: {
            message: "无事发生",
            isDemonDead: false,
            detail: "白天阶段向玩家开枪，结果：",
          },
        });
        return;
      }

      // 3. 通用提示
      showAlert(
        `${sourceSeatId + 1}号【${displayRoleName}】的技能已在白天发动完毕。`,
        `${displayRoleName} 技能结果`
      );
    },
    [seats, setCurrentModal]
  );

  const handleDayAbility = useCallback(
    (sourceSeatId: number, targetSeatId?: number) => {
      const sourceSeat = seats.find((s) => s.id === sourceSeatId);
      if (!sourceSeat || !sourceSeat.role) return;

      const isCharade =
        sourceSeat.role.id === "drunk" || sourceSeat.role.id === "marionette";
      const effectiveRole = isCharade
        ? sourceSeat.charadeRole || sourceSeat.role
        : sourceSeat.role;
      if (!effectiveRole) return;

      // 🎩 戏法师：白天公开猜测走专用面板；新引擎 DAY 桥接在确认猜测时执行
      //   （若在此处走通用 fire-and-forget，会先用空猜测落库并提前标记已用）。
      if (effectiveRole.id === "conjurer") {
        if (isSeatDead(sourceSeat) && !(sourceSeat as any).hasAbilityEvenDead) {
          showAlert("戏法师已死亡，无法进行公开猜测。");
          return;
        }
        if (sourceSeat.hasUsedDayAbility || sourceSeat.dayAbilityResult) {
          handleViewDayAbilityResult(sourceSeatId);
          return;
        }
        setCurrentModal({
          type: "CONJURER_GUESS",
          data: { seatId: sourceSeatId },
        });
        return;
      }

      // ── 新引擎日间能力：统一桥接执行（SST：utils/dayAbilityBridge）────────
      // ⚠️ 2026-09-20 新增。根因：`AbilityTriggerTiming.DAY` 此前**全仓库无消费方**，
      //   新引擎的日间能力永不执行（落进下方通用回退，只标记已使用 + 记日志）。
      //
      // 分层职责（避免与现有弹窗体系冲突）：
      //   · 引擎侧：本块负责「真实执行」—— 走 middleware 管道，
      //     产出 abilityResult / displayInfo，并把结构化结果写回 seat.dayAbilityResult。
      //   · UI 侧：下方既有弹窗分支保持原样（艺术家问答窗 / 博学者双信息窗 / 杂耍判定窗…），
      //     仅消费引擎产出的结果，不再自行「假装执行」。
      //
      // 异步说明：handleDayAbility 为同步回调，而管道是异步的。此处 fire-and-forget，
      //   引擎结果通过 setSeats 异步落库；说书人弹窗同步打开，两者解耦。
      //   若角色无新引擎 DAY 能力，则整块跳过，行为与改动前一致（零回归风险）。
      const newEngineAbility = getNewEngineDayAbility(effectiveRole.id);
      if (newEngineAbility) {
        const fallbackDisabled =
          !isBaristaCleared(sourceSeat) && isSeatDisabled(sourceSeat, seats);
        void executeDayAbilityViaNewEngine(
          {
            seatId: sourceSeatId,
            seats,
            roles,
            gamePhase,
            targetIds: targetSeatId !== undefined ? [targetSeatId] : [],
            storytellerInput: (deps.dayAbilityForm ?? {}) as Record<
              string,
              any
            >,
            vortoxWorld: isVortoxWorldActive(seats),
            // ⚠️ P0-3：真实夜数必须传入，否则确定性种子与结算路径错位
            nightCount,
          },
          effectiveRole.id,
          newEngineAbility
        ).then((bridge) => {
          if (!bridge.success) {
            // preCheck 中止（已死亡 / 已使用等）：明确告知，不静默。
            if (bridge.abortReason) {
              addLog(
                `[${effectiveRole.name}] 日间能力未执行：${bridge.abortReason}`
              );
            }
            return;
          }

          const info = bridge.displayInfo ?? {};
          const result = bridge.abilityResult ?? {};

          // 引擎侧痕迹：写入 _abilityResults（与夜间通路同构，测试可断言）。
          setSeats((prev) =>
            prev.map((s) => {
              if (s.id !== sourceSeatId) return s;
              const prevResults = (s as any)._abilityResults ?? {};
              return {
                ...s,
                _abilityResults: {
                  ...prevResults,
                  [effectiveRole.id]: result,
                },
                // 结构化结果回流，供既有 handleViewDayAbilityResult 回显。
                dayAbilityResult: (s as any).dayAbilityResult ?? {
                  type: `${effectiveRole.id.toUpperCase()}_ENGINE_RESULT`,
                  message:
                    info.playerFacingLog ?? info.log ?? bridge.abilityLog,
                  summary: info.log ?? bridge.abilityLog,
                  abilityResult: result,
                  isActorDisabled:
                    bridge.raw?.meta?.abilityEffective === false ||
                    fallbackDisabled,
                },
              } as any;
            })
          );

          if (bridge.abilityLog) addLog(bridge.abilityLog);
        });
      }

      // ── 艺术家专用 ────────────────────────────────────
      if (effectiveRole.id === "artist") {
        if (sourceSeat.hasUsedDayAbility) {
          handleViewDayAbilityResult(sourceSeatId);
          return;
        }
        setSeats((prev) =>
          prev.map((s) =>
            s.id === sourceSeatId ? { ...s, hasUsedDayAbility: true } : s
          )
        );
        setCurrentModal({ type: "ARTIST_RESULT", data: { result: "" } });
        return;
      }

      // ── 博学者专用 ────────────────────────────────────
      if (effectiveRole.id === "savant" || effectiveRole.id === "savant_mr") {
        if (sourceSeat.isDead && !sourceSeat.hasAbilityEvenDead) {
          showAlert("博学者已死亡，无法发动技能。");
          return;
        }
        if (sourceSeat.hasUsedDayAbility || sourceSeat.dayAbilityResult) {
          handleViewDayAbilityResult(sourceSeatId);
          return;
        }
        setCurrentModal({
          type: "SAVANT_RESULT",
          data: { infoA: "", infoB: "", isReadOnly: false },
        });
        return;
      }

      // ── 赌徒专用：说书人判定猜测真假 ────────────────
      if (effectiveRole.id === "gambler") {
        if (sourceSeat.hasUsedDayAbility) {
          handleViewDayAbilityResult(sourceSeatId);
          return;
        }
        setSeats((prev) =>
          prev.map((s) =>
            s.id === sourceSeatId ? { ...s, hasUsedDayAbility: true } : s
          )
        );
        setCurrentModal({
          type: "GAMBLER_JUDGE",
          data: { seatId: sourceSeatId },
        });
        return;
      }

      // ── 杂耍艺人专用：说书人核对座位角色并记录猜对次数 ────────────────
      if (effectiveRole.id === "juggler") {
        if (sourceSeat.hasUsedDayAbility) {
          handleViewDayAbilityResult(sourceSeatId);
          return;
        }
        setCurrentModal({
          type: "JUGGLER_JUDGE",
          data: { seatId: sourceSeatId },
        });
        return;
      }

      // ── 洗脑师专用：疯狂洗脑判定 ─────────────────────
      if (effectiveRole.id === "cerenovus") {
        if (sourceSeat.hasUsedDayAbility || cerenovusTarget?.checkedToday) {
          showAlert("洗脑师今日已完成【疯狂洗脑】判定。");
          return;
        }

        let targetId = cerenovusTarget?.targetId;
        let roleName = cerenovusTarget?.roleName;

        if (targetId === undefined || !roleName) {
          const madSeat = seats.find(
            (s) => s.isMad || (s as any).cerenovusMadnessRole
          );
          if (madSeat) {
            targetId = madSeat.id;
            roleName = (madSeat as any).cerenovusMadnessRole || "未知角色";
          }
        }

        if (targetId === undefined || !roleName) {
          showAlert("昨晚洗脑师未指定洗脑目标，无法进行判定。");
          return;
        }

        const targetPlayerSeat = seats.find((s) => s.id === targetId);
        if (targetPlayerSeat?.isDead) {
          showAlert(`洗脑目标【${targetId + 1}号】已死亡，无需进行疯狂判定。`);
          return;
        }

        setCurrentModal({
          type: "MADNESS_CHECK",
          data: {
            targetId,
            roleName,
            sourceSeatId,
          },
        });
        return;
      }

      // ── 畸形秀演员专用：说书人独立仲裁【疯狂证明自己是外来者】────────
      // ⚠️ 2026-09-14：官方运作方式是**说书人独立裁定**，不是玩家主动发动。
      //   与洗脑师同构（否则玩家不点按钮说书人就无从仲裁），
      //   同时白天必须完成本仲裁才能进入黄昏（门禁见 utils/mutantGate.ts）。
      if (effectiveRole.id === "mutant") {
        if (
          sourceSeat.hasUsedDayAbility ||
          (sourceSeat as any).mutantMadnessCheckedToday
        ) {
          showAlert("畸形秀演员今日已完成【疯狂仲裁】判定。");
          return;
        }
        if (sourceSeat.isDead) {
          showAlert(
            `畸形秀演员【${sourceSeatId + 1}号】已死亡，无需进行疯狂仲裁。`
          );
          return;
        }
        setCurrentModal({
          type: "MUTANT_MADNESS",
          data: {
            targetId: sourceSeatId,
          },
        });
        return;
      }

      // ── 包含模态弹窗的日间能力（如造谣者/失忆者/渔夫/技师等） ─────
      if (
        ["amnesiac", "fisherman", "engineer", "gossip"].includes(
          effectiveRole.id
        )
      ) {
        if (
          sourceSeat.hasUsedDayAbility ||
          (effectiveRole.id === "slayer" && sourceSeat.hasUsedSlayerAbility) ||
          (effectiveRole.id === "engineer" &&
            (sourceSeat.statusDetails || []).includes(
              "engineer 一次性能力已用"
            ))
        ) {
          handleViewDayAbilityResult(sourceSeatId);
          return;
        }
        setCurrentModal({
          type: "DAY_ABILITY",
          data: { roleId: effectiveRole.id, seatId: sourceSeatId },
        });
        setDayAbilityForm({});
        return;
      }

      const modularHandler = getRoleDefinition(effectiveRole.id);
      if (modularHandler?.day) {
        if (effectiveRole.id === "cult_leader") {
          if (sourceSeat.isDead) {
            showAlert("异教领袖已死亡，无法发起入教提议。");
            return;
          }
          if (sourceSeat.hasUsedDayAbility) {
            handleViewDayAbilityResult(sourceSeatId);
            return;
          }
          const isEvilCult = isPlayerEvil(sourceSeat);
          setCurrentModal({
            type: "GENERIC_CONFIRM",
            data: {
              title: "🕯️ 异教领袖 · 提议全体入教",
              message: `${sourceSeatId + 1}号【异教领袖】（当前阵营：${isEvilCult ? "邪恶" : "善良"}）提议所有玩家加入教派。\n\n请问「所有存活善良玩家」是否全部同意加入？`,
              confirmLabel: "所有善良玩家同意（判胜）",
              cancelLabel: "未达成一致（消耗今日机会）",
              onConfirm: () => {
                saveHistory();
                const isFakeOrDisabled =
                  sourceSeat.role?.id === "drunk" ||
                  sourceSeat.role?.id === "marionette" ||
                  (!isBaristaCleared(sourceSeat) &&
                    isSeatDisabled(sourceSeat, seats)) ||
                  computeIsPoisoned(sourceSeat as any, seats as any);
                setSeats((prev) =>
                  prev.map((s) =>
                    s.id === sourceSeatId ? { ...s, hasUsedDayAbility: true } : s
                  )
                );
                if (isFakeOrDisabled) {
                  addLog(
                    `⚠️ ${sourceSeatId + 1}号(异教领袖) 处于中毒/醉酒或伪装状态，全体善良同意入教，但能力失效，无事发生。`
                  );
                  showAlert(
                    "异教领袖处于中毒/醉酒或伪装状态，入教提议失效，无事发生。"
                  );
                  return;
                }
                const endRes = checkGameEnd(seats, "check_phase", null, {
                  cultLeaderUnanimousSeatId: sourceSeatId,
                });
                if (endRes.isGameOver && endRes.winner) {
                  const baseWinner = endRes.winner === "Evil" ? "evil" : "good";
                  const flipped = applyActorVictoryFlip(baseWinner, seats);
                  const finalWinner = flipped ?? baseWinner;
                  const finalReason =
                    flipped && flipped !== baseWinner
                      ? `戏子在场，胜负对调（原判胜：${endRes.reason}）`
                      : endRes.reason || "异教领袖提议入教全员同意";
                  addLog(`🕯️ ${finalReason}`);
                  if (victoryRef) {
                    victoryRef.current = {
                      winner: finalWinner,
                      reason: finalReason,
                    };
                  }
                  setWinResult(finalWinner);
                  setWinReason(finalReason);
                  setGamePhase("gameOver");
                  setVictorySnapshot?.(seats.filter((s) => s.role));
                }
              },
              onCancel: () => {
                saveHistory();
                setSeats((prev) =>
                  prev.map((s) =>
                    s.id === sourceSeatId ? { ...s, hasUsedDayAbility: true } : s
                  )
                );
                addLog(
                  `🕯️ ${sourceSeatId + 1}号(异教领袖) 提议全体入教，未能获得所有善良玩家同意，无事发生。`
                );
              },
            },
          });
          return;
        }

        if (
          (sourceSeat.hasUsedDayAbility ||
            (effectiveRole.id === "slayer" &&
              sourceSeat.hasUsedSlayerAbility)) &&
          modularHandler.day.maxUses !== "infinity"
        ) {
          handleViewDayAbilityResult(sourceSeatId);
          return;
        }

        const dayContext: DayActionContext = {
          seats,
          selfId: sourceSeatId,
          targets: targetSeatId !== undefined ? [targetSeatId] : [],
          gamePhase,
          roles,
          killPlayer,
        };

        const result = modularHandler.day.handler?.(dayContext);

        // 有 handler → 使用 handler 结果
        if (result) {
          if (result.updates.length > 0) {
            const refreshedSeats = seats.map((s) => {
              const update = result.updates.find(
                (upd: { id: number }) => upd.id === s.id
              );
              return update ? { ...s, ...update } : s;
            });

            setSeats((prev) =>
              prev.map((s) => {
                const update = result.updates.find(
                  (upd: { id: number }) => upd.id === s.id
                );
                return update ? { ...s, ...update } : s;
              })
            );

            // Trigger game over check if state changed
            checkGameOver(refreshedSeats);
          }

          // 仅当没有后续交互弹窗时，直接在此处标记已使用；如果有交互弹窗 (result.modal)，由弹窗确认回调负责在真正触发确认时才标记已使用
          if (modularHandler.day.maxUses !== "infinity" && !result.modal) {
            setSeats((prev) =>
              prev.map((s) =>
                s.id === sourceSeatId
                  ? {
                      ...s,
                      hasUsedDayAbility: true,
                      hasUsedSlayerAbility:
                        effectiveRole.id === "slayer"
                          ? true
                          : s.hasUsedSlayerAbility,
                    }
                  : s
              )
            );
          }

          if (!result.modal) {
            if (result.logs.privateLog) addLog(result.logs.privateLog);
            if (result.logs.publicLog) addLog(result.logs.publicLog);
          }

          if (result.modal) {
            setCurrentModal(result.modal);
          }

          return;
        }

        // 无 handler → 通用回退：标记已使用 + 说书人提示
        if (modularHandler.day.maxUses !== "infinity") {
          setSeats((prev) =>
            prev.map((s) =>
              s.id === sourceSeatId
                ? {
                    ...s,
                    hasUsedDayAbility: true,
                    hasUsedSlayerAbility:
                      effectiveRole.id === "slayer"
                        ? true
                        : s.hasUsedSlayerAbility,
                  }
                : s
            )
          );
        }
        addLog(
          `${sourceSeatId + 1}号 [${effectiveRole.name}${sourceSeat.role?.id === "drunk" ? " (酒鬼)" : ""}] 发动技能`
        );
        return;
      }

      if (!effectiveRole.dayMeta) {
        return;
      }

      if (sourceSeat.hasUsedDayAbility) {
        showAlert("此玩家已经使用过技能了！");
        return;
      }

      const meta = effectiveRole.dayMeta;
      let logMessage = `${sourceSeatId + 1}号 [${effectiveRole.name}${sourceSeat.role?.id === "drunk" ? " (酒鬼)" : ""}] 发动技能`;

      saveHistory();

      setSeats((prev) =>
        prev.map((s) =>
          s.id === sourceSeatId
            ? {
                ...s,
                hasUsedDayAbility: true,
                hasUsedSlayerAbility:
                  effectiveRole.id === "slayer" ? true : s.hasUsedSlayerAbility,
              }
            : s
        )
      );

      if (meta.effectType === "kill" && targetSeatId !== undefined) {
        const targetSeat = seats.find((s) => s.id === targetSeatId);
        if (targetSeat) {
          logMessage += ` 对 ${targetSeatId + 1}号使用`;
          killPlayer(targetSeatId);
          addLog(logMessage);
        }
      } else if (meta.effectType === "transform_ability") {
        if (sourceSeat.role?.id === "philosopher") {
          setCurrentModal({
            type: "ROLE_SELECT",
            data: {
              type: "philosopher",
              targetId: sourceSeatId,
              onConfirm: (roleId: string) => {
                // 🎭 剧本扩展规则保留（罂粟花开 antagonism）：敌意互斥检查
                if (isAntagonismEnabled(seats)) {
                  const decision = checkCannotGainAbility({
                    seats,
                    gainerRoleId: sourceSeat.role?.id || "unknown",
                    abilityRoleId: roleId,
                    roles,
                  });
                  if (!decision.allowed) {
                    showAlert(decision.reason);
                    addLog(`⛔ ${decision.reason}（哲学家本次使用视作已消耗）`);
                    return;
                  }
                }

                // ⚠️ 2026-09-20 修正（官方语义）：哲学家「获得能力」而非「变成该角色」。
                //   官方范例 1：「哲学家选择获得筑梦师能力。**从现在起，他将在筑梦师
                //   应该行动时进行行动。**」→ 身份不变、能力叠加。
                //   旧实现调 changeRole() 直接改写 seat.role（变身），
                //   导致身份/阵营/夜序全部错乱，且违反"角色不变"。
                //   现改为写入 acquiredAbilities（SST：utils/grantedAbilityHelper），
                //   由夜间引擎按被继承角色的既有 rule 唤醒与结算——
                //   一次性技能即为一次性，持续技能即为持续。
                const grantedRole = roles.find((r) => r.id === roleId);
                const grantedName = grantedRole?.name || roleId;

                // 官方：若所选角色**在场**，该角色玩家变成酒鬼（哲学家仍获得能力）
                const duplicateSeat = seats.find(
                  (s) =>
                    s.id !== sourceSeatId &&
                    (s.role?.id === roleId ||
                      (s as any).originalRole?.id === roleId)
                );

                setSeats((prev) =>
                  prev.map((s) => {
                    // ① 哲学家自身：记录继承的能力（身份不变）
                    if (s.id === sourceSeatId) {
                      const existing: string[] = Array.isArray(
                        (s as any).acquiredAbilities
                      )
                        ? (s as any).acquiredAbilities
                        : [];
                      const details = (s.statusDetails || []).filter(
                        (d: string) => !d.startsWith("获得能力:")
                      );
                      return {
                        ...s,
                        philosopherGainedRole: roleId,
                        acquiredAbilities: existing.includes(roleId)
                          ? existing
                          : [...existing, roleId],
                        statusDetails: [...details, `获得能力:${grantedName}`],
                      };
                    }
                    // ② 在场同名角色：变成酒鬼（官方规则）
                    if (duplicateSeat && s.id === duplicateSeat.id) {
                      const effects = [...((s as any).statusEffects ?? [])];
                      if (
                        !effects.some(
                          (e: any) =>
                            e.type === "drunk" && e.source === "philosopher"
                        )
                      ) {
                        effects.push({
                          type: "drunk",
                          source: "philosopher",
                          sourceSeatId,
                        });
                      }
                      return { ...s, isDrunk: true, statusEffects: effects };
                    }
                    return s;
                  })
                );

                logMessage += ` 获得了 [${grantedName}] 的能力`;
                if (duplicateSeat) {
                  logMessage += `（该角色在场，${duplicateSeat.id + 1}号玩家变成酒鬼）`;
                }
                addLog(logMessage);
              },
            },
          });
        } else {
          showAlert("🧠 变身逻辑待UI配合 (需选择角色列表)");
        }
      } else {
        addLog(logMessage);
      }
    },
    [
      seats,
      saveHistory,
      killPlayer,
      setSeats,
      addLog,
      setWinReason,
      changeRole,
      roles,
      setCurrentModal,
      checkGameOver,
      gamePhase,
      handleViewDayAbilityResult,
      isActorDisabledByPoisonOrDrunk,
      setDayAbilityForm,
      deps.dayAbilityForm,
    ]
  );

  const handleConjurerGuess = useCallback(
    async (seatId: number, demonIds: number[], minionIds: number[]) => {
      const sourceSeat = seats.find((s) => s.id === seatId);
      if (!sourceSeat || !sourceSeat.role) return;
      const effectiveRole =
        sourceSeat.role.id === "drunk" || sourceSeat.role.id === "marionette"
          ? sourceSeat.charadeRole || sourceSeat.role
          : sourceSeat.role;
      if (effectiveRole?.id !== "conjurer") return;
      if (sourceSeat.hasUsedDayAbility || sourceSeat.dayAbilityResult) {
        handleViewDayAbilityResult(seatId);
        return;
      }
      saveHistory();
      const ability = getNewEngineDayAbility("conjurer");
      const bridge = await executeDayAbilityViaNewEngine(
        {
          seatId,
          seats,
          roles,
          gamePhase,
          targetIds: [],
          storytellerInput: {
            guessedDemonIds: demonIds,
            guessedMinionIds: minionIds,
          },
          vortoxWorld: isVortoxWorldActive(seats),
          nightCount,
        },
        "conjurer",
        ability
      );
      const result = bridge.abilityResult ?? {};
      const info = bridge.displayInfo ?? {};
      const guessedLabels =
        [
          ...demonIds.map((id) => `${id + 1}号(恶魔)`),
          ...minionIds.map((id) => `${id + 1}号(爪牙)`),
        ].join("、") || "（未猜任何人）";
      setSeats((prev) =>
        prev.map((s) =>
          s.id === seatId
            ? {
                ...s,
                hasUsedDayAbility: true,
                _abilityResults: {
                  ...((s as any)._abilityResults ?? {}),
                  conjurer: result,
                },
                dayAbilityResult: {
                  type: "CONJURER_GUESS",
                  message:
                    info.playerFacingLog ??
                    info.log ??
                    bridge.abilityLog ??
                    "",
                  summary: info.log ?? bridge.abilityLog ?? "",
                  abilityResult: result,
                },
              }
            : s
        )
      );
      addLog(
        `🎩 ${seatId + 1}号【戏法师】公开猜测：${guessedLabels}`
      );
      if (bridge.abilityLog) addLog(bridge.abilityLog);
      if (bridge.success && result.goodWinTriggered) {
        const endRes = checkGameEnd(seats, "check_phase", null, {
          conjurerCorrectSeatId: seatId,
        });
        if (endRes.isGameOver && endRes.winner) {
          const baseWinner = endRes.winner === "Evil" ? "evil" : "good";
          const flipped = applyActorVictoryFlip(baseWinner, seats);
          const finalWinner = flipped ?? baseWinner;
          const finalReason =
            flipped && flipped !== baseWinner
              ? `戏子在场，胜负对调（原判胜：${endRes.reason}）`
              : endRes.reason || "戏法师公开猜测命中全部恶魔与爪牙";
          addLog(`🎩 ${finalReason}`);
          if (victoryRef) {
            victoryRef.current = {
              winner: finalWinner,
              reason: finalReason,
            };
          }
          setWinResult(finalWinner);
          setWinReason(finalReason);
          setGamePhase("gameOver");
          setVictorySnapshot?.(seats.filter((s) => s.role));
        } else {
          addLog(
            "⚠️ 戏法师猜测命中但角色处于中毒/醉酒或伪装状态，判胜无效。"
          );
        }
      } else if (!bridge.success) {
        addLog(
          `[戏法师] 日间能力未执行：${bridge.abortReason ?? "管道中止"}`
        );
      }
      setCurrentModal(null);
    },
    [
      seats,
      roles,
      gamePhase,
      nightCount,
      saveHistory,
      setSeats,
      addLog,
      setCurrentModal,
      handleViewDayAbilityResult,
      victoryRef,
      setVictorySnapshot,
      setWinResult,
      setWinReason,
      setGamePhase,
    ]
  );

  const handlePlagueDoctorMinionAbility = useCallback(
    (sourceSeatId: number) => {
      const sourceSeat = seats.find((s) => s.id === sourceSeatId);
      const minionRoleId = (sourceSeat as any)?.storytellerGrantedMinion as
        | string
        | undefined;
      if (!sourceSeat || !minionRoleId) {
        showAlert("尚未获得瘟疫医生爪牙能力。");
        return;
      }
      const minionRoleName =
        (sourceSeat as any).storytellerGrantedMinionName ??
        roles.find((r) => r.id === minionRoleId)?.name ??
        minionRoleId;
      setCurrentModal({
        type: "PLAGUE_DOCTOR_MINION",
        data: { sourceSeatId, minionRoleId, minionRoleName },
      });
    },
    [seats, roles, setCurrentModal]
  );

  const handlePlagueDoctorMinionConfirm = useCallback(
    async (sourceSeatId: number, targetIds: number[]) => {
      const sourceSeat = seats.find((s) => s.id === sourceSeatId);
      const minionRoleId = (sourceSeat as any)?.storytellerGrantedMinion as
        | string
        | undefined;
      if (!sourceSeat || !minionRoleId) {
        showAlert("尚未获得瘟疫医生爪牙能力。");
        setCurrentModal(null);
        return;
      }
      const minionRoleName =
        (sourceSeat as any).storytellerGrantedMinionName ??
        roles.find((r) => r.id === minionRoleId)?.name ??
        minionRoleId;
      saveHistory();
      const res = await executePlagueDoctorMinionAbility({
        seats,
        roles,
        sourceSeatId,
        minionRoleId,
        targetIds,
        gamePhase,
        nightCount: nightCount ?? 0,
        vortoxWorld: isVortoxWorldActive(seats),
      });
      setCurrentModal(null);
      if (!res.success) {
        addLog(
          `🩺 [瘟疫医生] 说书人代行【${minionRoleName}】未能生效：${res.abortReason ?? "管道中止"}`
        );
        return;
      }
      setSeats(res.seats);
      const targetLabel =
        targetIds.length > 0
          ? targetIds.map((id) => `${id + 1}号`).join("、")
          : "（无目标）";
      addLog(
        `🩺 ${sourceSeatId + 1}号【瘟疫医生】遗赠的说书人爪牙能力【${minionRoleName}】已代行：目标 ${targetLabel}`
      );
      if (res.abilityLog) addLog(res.abilityLog);
    },
    [
      seats,
      roles,
      gamePhase,
      nightCount,
      saveHistory,
      setSeats,
      addLog,
      setCurrentModal,
    ]
  );

  return useMemo(
    () => ({
      executeNomination,
      cancelNomination,
      handleVirginGuideConfirm,
      handleDayAction,
      handleDrunkCharadeSelect,
      registerVotes,
      handleDayAbilityTrigger,
      handleDayAbility,
      handleConjurerGuess,
      handlePlagueDoctorMinionAbility,
      handlePlagueDoctorMinionConfirm,
      handleViewDayAbilityResult,
    }),
    [
      executeNomination,
      cancelNomination,
      handleVirginGuideConfirm,
      handleDayAction,
      handleDrunkCharadeSelect,
      registerVotes,
      handleDayAbilityTrigger,
      handleDayAbility,
      handleConjurerGuess,
      handlePlagueDoctorMinionAbility,
      handlePlagueDoctorMinionConfirm,
      handleViewDayAbilityResult,
    ]
  );
}
