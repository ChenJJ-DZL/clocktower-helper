/* eslint-disable react-hooks/exhaustive-deps */
"use client";

import { useCallback, useMemo, useRef } from "react";
import type { GamePhase, Role, Seat } from "../../app/data";
import { isPlayerEvil } from "../../app/gameLogic";
import { gameActions } from "../contexts/GameContext";
import { LEGION_MUTUAL_RECOGNITION_ID } from "../roles/demon/demonFirstNightHelper";
import type { NightInfoResult } from "../types/game";
import type { ModalType } from "../types/modal";
import { applyHereticVictoryFlip } from "../utils/actorVictory";
import { appendExecutedDeathTriggeredToQueue } from "../utils/dynamicQueueGenerator";
import { resolveEvilTwinPair } from "../utils/evilTwinHelper";
import { FABLED_SEAT_ID } from "../utils/fabledLock";
import {
  canFoolSurvive,
  isProtectedByDevilsAdvocate,
} from "../utils/bmrMechanics";
import {
  hasExecutionProof,
  hasTeaLadyProtection,
  isBaristaCleared,
} from "../utils/gameRules";
import { isProtectedByAliveLeechHost } from "../utils/leechHostRule";
import { shouldZeroLegionVote } from "../utils/legionVoteRule";
import { resolveMastermindExtraDay } from "../utils/mastermindRule";
import {
  shouldMorticianTransform,
  transformMorticianToDemon,
} from "../utils/morticianTransform";
import { showAlert } from "../utils/nativeDialogShim";
import { markVoteSettled } from "../utils/nominationEligibility";
import { checkPacifistSave } from "../utils/pacifistRule";
import { isSeatDemon, isSeatTownsfolkOrOutsider } from "../utils/seatAlignment";
import { isSeatDisabled } from "../utils/seatDisabled";
import {
  formatVoterLabel,
  hasTravelerRole,
  listAliveTravelerSlots,
  travelerExecutedId,
  travelerScapegoatCanSubstitute,
  travelerSlotId,
  voudonSkipsGhostVote,
  voudonThreshold,
} from "../utils/travelerHooks";
import { applyXaanDoomPoison } from "../utils/xaanRule";
import type { executePoisonAction } from "./roleActionHandlers";
// 单数 useExecutionHandler 为本文件直接依赖的活代码（非死文件；勿因与复数 useExecutionHandlers 命名撞车而误删）
import { useExecutionHandler } from "./useExecutionHandler";
import type { NightActionHandlerContext } from "./useNightActionHandler";

/**
 * 处决/击杀/投票处理函数的依赖接口
 */
export interface ExecutionHandlersDeps {
  // State
  seats: Seat[];
  roles: Role[];
  nightInfo: NightInfoResult | null;
  currentModal: ModalType;
  gamePhase: GamePhase;
  nightCount: number;
  nominationMap: Record<number, number>;
  initialSeats: Seat[];
  voteRecords: { voterId: number; isDemon: boolean }[];
  isVortoxWorld: boolean;
  todayExecutedId: number | null;
  hasExecutedThisDay?: boolean;
  /**
   * 🧠 2026-10-22：补上 `triggeredAtNight` —— 「额外一夜一昼」的结算时机判据。
   *   没有它无法区分「触发当天」（应进额外一夜）与「额外那个白天」（应结算）。
   */
  mastermindFinalDay: { active: boolean; triggeredAtNight?: number } | null;
  winResult: "good" | "evil" | null;
  winReason: string | null;
  evilTwinPair?: { evilId: number; goodId: number } | null;
  /**
   * 暮色阶段官员/窃贼选中的投票目标（官方：明天白天生效）。
   * 由 `useGameController` 从 `state.twilightVoteTargets` 透传进来。
   */
  twilightVoteTargets?: {
    bureaucratTargetId: number | null;
    thiefTargetId: number | null;
  };
  /**
   * 旅行者接线（批 1）：替罪羊 / 枪手 的说书人裁决与频次闩锁。
   * 由 `useGameController` 从 `state.travelerHookChoices` 透传进来。
   * 判据见 `src/utils/travelerHooks.ts`（旅行者不占 seats，走独立 state）。
   */
  travelerHookChoices?: {
    scapegoatSubstituteForId: number | null;
    gunslingerEligibleVoterIds: number[];
    gunslingerTargetId: number | null;
    gunslingerWindowNight: number | null;
    gunslingerUsedNight: number | null;
    /** ⚖️ 法官「每局限一次」闩锁（本轮新增，供类型对齐） */
    judgeUsedThisGame?: boolean;
    /** 🥩 屠夫「本白天已用第二次处决」标记（= 使用时的 nightCount） */
    butcherExtraExecutionDay?: number | null;
  };
  /** `state.travelers`：旅行者槽位（定长 4，null = 空/已离场）。旅行者判据必须读此数组 */
  travelers?: (Role | null)[];
  /** ✊ 传奇角色在场名单（fabled 不占 seats）——玩具匠等传奇效果要读它 */
  activeFabled?: Role[] | null;
  /** 旅行者阵营映射（P0）：说书人落座时逐个指定，判据唯一收口 `isTravelerEvil` */
  travelerAlignments?: { [slot: number]: "good" | "evil" };

  // Setters
  setCurrentModal: React.Dispatch<React.SetStateAction<ModalType>>;
  setSeats: React.Dispatch<React.SetStateAction<Seat[]>>;
  setSelectedActionTargets: React.Dispatch<React.SetStateAction<number[]>>;
  setOutsiderDiedToday: (val: boolean) => void;
  setWakeQueueIds: React.Dispatch<React.SetStateAction<number[]>>;
  setDeadThisNight: React.Dispatch<React.SetStateAction<number[]>>;
  setTodayDemonVoted: React.Dispatch<React.SetStateAction<boolean>>;
  setTodayExecutedId: React.Dispatch<React.SetStateAction<number | null>>;
  setHasExecutedThisDay?: React.Dispatch<React.SetStateAction<boolean>>;
  setVotedThisRound: React.Dispatch<React.SetStateAction<number[]>>;
  setNominationRecords: React.Dispatch<
    React.SetStateAction<{ nominators: Set<number>; nominees: Set<number> }>
  >;
  setNominationMap: React.Dispatch<
    React.SetStateAction<Record<number, number>>
  >;
  setWinReason: React.Dispatch<React.SetStateAction<string | null>>;
  setWinResult: React.Dispatch<React.SetStateAction<"good" | "evil" | null>>;
  setGamePhase: React.Dispatch<React.SetStateAction<GamePhase>>;
  setMastermindFinalDay: (
    v: { active: boolean; triggeredAtNight?: number } | null
  ) => void;
  /** 🛐 P1-5 无神论者：说书人被处决标记 */
  setStorytellerExecuted?: (v: boolean) => void;
  setVoteInputValue: (val: string) => void;
  setShowVoteErrorToast: (val: boolean) => void;
  // 🔧 女巫诅咒桥接（可选）：透传给 handleNightAction → executeViaNewEngine，
  //   新引擎快照 witchCurse 需桥接到 legacy witchCursedId 才能在白天提名触发死亡。
  setWitchCursedId?: (id: number | null) => void;
  setWitchActive?: (v: boolean) => void;
  setSystemStepRoleIds?: React.Dispatch<
    React.SetStateAction<Map<number, string>>
  >;
  systemStepRoleIdsRef?: React.MutableRefObject<Map<number, string>>;

  // Functions
  addLog: (msg: string | { message: string; summary?: string }) => void;
  addLogWithDeduplication: (
    msg: string | { message: string; summary?: string },
    playerId?: number,
    roleName?: string
  ) => void;
  killPlayer: (targetId: number, options?: any) => void;
  continueToNextAction: () => void;
  checkGameOver: (
    seats: Seat[],
    executedPlayerId?: number | null,
    isEndOfDay?: boolean,
    damselGuessed?: boolean,
    klutzGuessedEvil?: boolean
  ) => void;
  isActorDisabledByPoisonOrDrunk: (...args: any[]) => boolean;
  getRegistrationCached: (targetPlayer: Seat, viewingRole?: Role | null) => any;
  saveHistory: () => void;
  dispatch: (action: any) => void;
  // baseDispatch: 上下文真正的 reducer dispatch（logicDispatch 不会更新 gamePhase 等主状态）
  baseDispatch: (action: any) => void;
  getRandom: <T>(arr: T[]) => T;
  getAliveNeighbors: (seats: Seat[], seatId: number) => Seat[];
  isGoodAlignment: (seat: Seat) => boolean;
  addPoisonMark: (...args: any[]) => any;
  computeIsPoisoned: (...args: any[]) => boolean;
  handleNightAction: (
    ctx: NightActionHandlerContext
  ) => boolean | Promise<boolean>;
  executePoisonActionFn: typeof executePoisonAction;
  enqueueDeathTriggeredIfNeeded: (targetId: number, roleId?: string) => void;
  markAbilityUsed: (roleId: string, seatId: number) => void;
  hasUsedAbility: (roleId: string, seatId: number) => boolean;
  undo?: () => void;
  reviveSeat: (seat: Seat) => Seat;
  insertIntoWakeQueueAfterCurrent: (seatId: number, options?: any) => void;
  getMisinformation: { [roleId: string]: (data: any) => any };
  findNearestAliveNeighbor: (
    originId: number,
    direction: 1 | -1
  ) => Seat | null;

  // Sub-hook results
  nightLogic: {
    processDemonKill: (
      targetId: number,
      options?: any
    ) => "pending" | "resolved";
    startNight: (isFirstNight: boolean) => void;
  };
  onEnterNextNight?: () => void;

  // Refs
  processingRef: React.MutableRefObject<boolean>;
  moonchildChainPendingRef: React.MutableRefObject<boolean>;
  victoryRef: React.MutableRefObject<{
    winner: "good" | "evil";
    reason: string;
  } | null>;
}

/**
 * useExecutionHandlers - 处理处决、击杀、投票相关逻辑的 Hook
 * 从 useGameController 中提取
 */
export function useExecutionHandlers(deps: ExecutionHandlersDeps) {
  const {
    seats,
    roles,
    nightInfo,
    currentModal,
    gamePhase,
    nightCount,
    nominationMap,
    initialSeats,
    voteRecords,
    isVortoxWorld,
    todayExecutedId,
    hasExecutedThisDay,
    mastermindFinalDay,
    evilTwinPair,
    twilightVoteTargets,
    travelerHookChoices,
    travelers,
    activeFabled,
    travelerAlignments,
    setCurrentModal,
    setSeats,
    setSelectedActionTargets,
    setOutsiderDiedToday,
    setWakeQueueIds,
    setDeadThisNight,
    setTodayDemonVoted,
    setTodayExecutedId,
    setHasExecutedThisDay,
    setVotedThisRound,
    setNominationRecords,
    setNominationMap,
    setWinReason,
    setMastermindFinalDay,
    setStorytellerExecuted,
    setVoteInputValue,
    setShowVoteErrorToast,
    setWitchCursedId,
    setWitchActive,
    setSystemStepRoleIds,
    systemStepRoleIdsRef,
    addLog,
    addLogWithDeduplication,
    killPlayer,
    continueToNextAction,
    checkGameOver,
    isActorDisabledByPoisonOrDrunk,
    getRegistrationCached,
    saveHistory,
    dispatch,
    baseDispatch,
    getRandom,
    getAliveNeighbors,
    isGoodAlignment,
    addPoisonMark,
    computeIsPoisoned,
    handleNightAction,
    executePoisonActionFn,
    enqueueDeathTriggeredIfNeeded,
    nightLogic,
    onEnterNextNight,
    processingRef,
    moonchildChainPendingRef,
    victoryRef,
    winResult,
    setWinResult,
    setGamePhase,
    markAbilityUsed,
    hasUsedAbility,
    undo,
    reviveSeat,
    insertIntoWakeQueueAfterCurrent,
    getMisinformation,
    findNearestAliveNeighbor,
  } = deps;

  const { handleExecution } = useExecutionHandler();

  // Execute player (execution logic)
  const executePlayer = useCallback(
    (
      id: number,
      options?: {
        skipLunaticRps?: boolean;
        forceExecution?: boolean;
        /** 跳过替罪羊代刑裁决（说书人已选「正常处决」时用，避免重复弹窗） */
        skipScapegoat?: boolean;
      }
    ) => {
      let seatsSnapshot = seats;
      const t = seatsSnapshot.find((s) => s.id === id);
      if (!t || !t.role) return;

      /**
       * 💀 M-02 配套：官方允许「提名并处决已死亡玩家」，但已死玩家不会再次死亡，
       *   也绝不消耗弄臣首次免死 / 魔鬼代言人处决保护等「将被处决」能力。
       *   ⚠️ 此前落入下方 legacy 分支时会调用 `killPlayer(id, {source:"execution"})`，
       *   而 `canFoolSurvive(..., {ignoreAlive:true})` 会把已死弄臣写回 `isDead:false`
       *   ⇒ 「处决死弄臣反而复活」（X05 seed=94035 实测 I2-resurrect）。
       *   这里只登记“今日已处决”并走正常结果弹窗，不调 killPlayer / 能力保护链。
       */
      const protectedByDa = isProtectedByDevilsAdvocate(t);
      const protectedByLeech = isProtectedByAliveLeechHost(
        seatsSnapshot,
        t,
        "execution"
      );
      const protectedByTeaLady = hasTeaLadyProtection(t, seatsSnapshot);
      const executionProtectedBeforeDeath =
        protectedByDa ||
        protectedByLeech ||
        protectedByTeaLady ||
        hasExecutionProof(t);
      const isZombuulFakeDead =
        t.role.id === "zombuul" && t.isZombuulTrulyDead !== true;

      if (t.isDead === true && !isZombuulFakeDead) {
        dispatch({ type: "EXECUTE_PLAYER", targetId: id });
        setTodayExecutedId(id);
        setHasExecutedThisDay?.(true);
        addLog(
          `⚖️ ${id + 1}号已死亡，本次处决不会使其再次死亡（无事发生）`
        );
        return false;
      }

      // --- Modular onExecution Support ---
      // 🧟 僵怖若已被魔鬼代言人/茶艺师/痢蛭宿主等处决保护免疫，先跳过 onExecution，
      // 避免在「并未死亡」时白白消耗 zombuulLives (1 → 0) 与置假死标记。
      const skipZombuulHandleExecution =
        t.role.id === "zombuul" &&
        !options?.forceExecution &&
        executionProtectedBeforeDeath;

      const execResult = skipZombuulHandleExecution
        ? { handled: false }
        : handleExecution({
            executedSeat: t,
            seats,
            gamePhase,
            nightCount,
            nominationMap,
            forceExecution: options?.forceExecution,
            skipLunaticRps: options?.skipLunaticRps,
            setSeats,
            setWinResult,
            setWinReason,
            setGamePhase,
            addLog,
            checkGameOver,
            setCurrentModal,
          });

      // If modular logic handled it or returned shouldWait, handle cleanly without swallowing Saint/Psychopath modals
      if (execResult && (execResult.handled || execResult.shouldWait)) {
        if (execResult.gameOver) {
          return true;
        }
        if (execResult.modal) {
          return true;
        }
        const isInteractiveFallbackRole =
          (t.role.id === "saint" && !options?.forceExecution) ||
          (t.role.id === "psychopath" && !options?.skipLunaticRps);
        if (!isInteractiveFallbackRole) {
          if (t.role.id === "zombuul" && execResult.handled) {
            setTodayExecutedId(id);
            setHasExecutedThisDay?.(true);
            setNominationMap({});
            checkGameOver(seatsSnapshot, id, false);
            return false;
          }
          return Boolean(execResult.shouldWait);
        }
      }

      // --- Legacy/Standard Execution Logic ---
      // Mid execution force override (If a player is executed due to madness or forced execution, skip ability confirmations)
      if (options?.forceExecution) {
        // Log it
        addLog(`⚖️ ${t.id + 1}号被强制执行处决！`);
        setTodayExecutedId(id);
        dispatch({ type: "EXECUTE_PLAYER", targetId: id });
        // 实际杀死玩家
        killPlayer(id, { source: "execution", recordNightDeath: false });
        addLog(`⚖️ ${id + 1}号玩家被处决死亡`);
        // 检查游戏是否结束
        checkGameOver(seatsSnapshot, id, false);
        return true;
      }

      // Saint: Confirm if not forced
      if (t.role.id === "saint" && !options?.forceExecution) {
        // 官方规则：如果圣徒处于中毒或醉酒状态，被处决时善良阵营不会失败，直接普通处决死亡
        const isSaintDisabled =
          !isBaristaCleared(t) && isSeatDisabled(t, seatsSnapshot);
        if (!isSaintDisabled) {
          setCurrentModal({
            type: "SAINT_EXECUTION_CONFIRM",
            data: {
              targetId: id,
              skipLunaticRps: options?.skipLunaticRps,
              // 官方是「圣徒**自己的阵营**落败」⇒ 判定时要知道他此刻的阵营
              saintIsEvil: !isGoodAlignment(t),
            },
          });
          return true;
        } else {
          addLog(
            `⚖️ ${id + 1}号(圣徒) 处于中毒/醉酒状态被处决，豁免落败判定，正常死亡`
          );
        }
      }

      // 👥 镜像双子（Evil Twin）：若双子均存活且被处决者为善良双子，弹出确认弹窗警告邪恶将获胜
      if (!options?.forceExecution) {
        const activeEvilTwin = seatsSnapshot.find(
          (s) =>
            s.role?.id === "evil_twin" &&
            !s.isDead &&
            (isBaristaCleared(s) || !isSeatDisabled(s, seatsSnapshot))
        );
        if (activeEvilTwin) {
          const { goodTwinSeat, isGoodTwin } = resolveEvilTwinPair(
            seatsSnapshot,
            evilTwinPair
          );
          if (goodTwinSeat && !goodTwinSeat.isDead && isGoodTwin(id)) {
            setCurrentModal({
              type: "EVIL_TWIN_EXECUTION_CONFIRM",
              data: { targetId: id, skipLunaticRps: options?.skipLunaticRps },
            });
            return true;
          }
        }
      }
      // Psychopath: RPS if not skipped
      if (t.role.id === "psychopath" && !options?.skipLunaticRps) {
        const nominatorId = nominationMap[id] ?? null;
        setCurrentModal({
          type: "LUNATIC_RPS",
          data: { targetId: id, nominatorId },
        });
        return true;
      }
      // ❌ 2026-10-21 删除「镇长被处决不死」——这是**自造规则**。
      //   官方【镇长】只写：「如果仅有 3 名玩家存活，且**没有发生处决**，你的阵营获胜。」
      //   ⇒ 镇长**没有**处决免疫，被处决就是死。
      //   旧实现（注释自承「当前先保证不死」）导致：处决镇长 ⇒ 无人死亡 ⇒
      //   白天不消耗性命、终局阈值永远推不动。5 人局 E2E 一跑就抓到：
      //   dusk#2「执行了处决结算但无新增死亡（死前=5号 死后=5号）」。
      //   「3 人存活 + 平安日 ⇒ 善良胜」由 app/gameLogic.ts::hasMayorPeacefulWin
      //   自动结算，与本分支无关，删除后不影响那条规则。

      // 🐑 替罪羊（traveler）：说书人裁定代刑 —— 替罪羊死、原被处决者免死。
      //   判据：utils/travelerHooks.ts::travelerScapegoatCanSubstitute（读 state.travelers，
      //   旅行者不占 seats）。说书人未选中（scapegoatSubstituteForId !== id）⇒ 不触发，
      //   保持改动前行为（零回归）。官方原文：「如果你的阵营的一名玩家被处决，
      //   你可能会代替他被处决。」
      const scapegoatCand = travelerScapegoatCanSubstitute(
        travelers,
        t,
        travelerAlignments
      );
      if (scapegoatCand && !options?.skipScapegoat) {
        if (travelerHookChoices?.scapegoatSubstituteForId === id) {
          // 说书人已裁定「代刑」⇒ 执行：替罪羊死、原被处决者免死
          addLog(
            `🐑 替罪羊代刑：${id + 1}号免于处决，旅行者替罪羊代为受刑死亡`
          );
          setTodayExecutedId(travelerExecutedId(scapegoatCand.travelerIndex));
          dispatch({
            type: "EXECUTE_TRAVELER_SLOT",
            index: scapegoatCand.travelerIndex,
          });
          setCurrentModal({
            type: "EXECUTION_RESULT",
            data: { message: `${id + 1}号被替罪羊代为受刑，免于死亡` },
          });
          return true;
        }
        // 尚未裁定 ⇒ 弹窗让说书人裁决（官方「可能会代替他被处决」= 主观判断）
        setCurrentModal({
          type: "TRAVELER_SCAPEGOAT_CHOICE",
          data: { targetId: id, scapegoatIndex: scapegoatCand.travelerIndex },
        });
        return true;
      }

      const savedByFool =
        t.role.id === "fool" && canFoolSurvive(t, { ignoreAlive: true });
      const survivedExecution =
        protectedByDa ||
        savedByFool ||
        protectedByLeech ||
        protectedByTeaLady ||
        hasExecutionProof(t);

      // Atomic Dispatch
      setTodayExecutedId(id);
      setHasExecutedThisDay?.(true);
      dispatch({ type: "EXECUTE_PLAYER", targetId: id });

      // 实际杀死玩家（处决必须实际杀死玩家；延迟胜负判定待入殓师变形等副作用完成后统一检查）
      killPlayer(id, {
        source: "execution",
        recordNightDeath: false,
        skipGameOverCheck: true,
      });
      if (!survivedExecution) {
        seatsSnapshot = seatsSnapshot.map((s) => {
          if (s.id !== id) return s;
          const zombuulTrulyDeadNow =
            s.role?.id === "zombuul" &&
            ((s.zombuulLives ?? 1) <= 0 ||
              s.isFirstDeathForZombuul === true ||
              s.isZombuulTrulyDead === true);
          return {
            ...s,
            isDead: true,
            executedToday: true,
            ...(zombuulTrulyDeadNow
              ? { isZombuulTrulyDead: true, zombuulLives: 0 }
              : {}),
          };
        });
        addLog(`⚖️ ${id + 1}号玩家被处决死亡`);
      } else {
        seatsSnapshot = seatsSnapshot.map((s) =>
          s.id === id
            ? {
                ...s,
                isDead: false,
                executedToday: true,
                ...(protectedByDa
                  ? {
                      isExecutionProtected: false,
                      statusEffects: (s.statusEffects ?? []).filter(
                        (e: any) => e?.source !== "devils_advocate"
                      ),
                    }
                  : {}),
                ...(savedByFool
                  ? { foolUsed: true, hasUsedFoolAbility: true }
                  : {}),
              }
            : s
        );
        addLog(`⚖️ ${id + 1}号今日被处决，但免于死亡`);
      }

      if (!survivedExecution) {
        // Godfather: If outsider executed, trigger night ability
        if (t.role.type === "outsider") {
          setOutsiderDiedToday(true);
          addLog(
            "📜 规则提示：今日有外来者被处决，若场上有教父且未醉/毒，当晚将被唤醒执行额外杀人"
          );
        }

        // 🔧 吟游诗人（Bard）被动：爪牙死于处决 → 除吟游诗人、爪牙、旅行者外的存活玩家醉酒直到明天黄昏
        const bardSeat = seatsSnapshot.find(
          (s) =>
            s.role?.id === "bard" &&
            !s.isDead &&
            (isBaristaCleared(s) || !isSeatDisabled(s, seatsSnapshot))
        );
        const isMinionExecuted = t.role.type === "minion";
        if (bardSeat && isMinionExecuted) {
          const drunkIds = seatsSnapshot
            .filter(
              (s) =>
                !s.isDead &&
                s.id !== bardSeat.id &&
                s.role?.type !== "minion" &&
                s.role?.type !== "traveler"
            )
            .map((s) => s.id);
          if (drunkIds.length > 0) {
            setSeats((prev: Seat[]) =>
              prev.map((s) =>
                drunkIds.includes(s.id)
                  ? {
                      ...s,
                      isDrunk: true,
                      statusEffects: [
                        ...(s.statusEffects ?? []).filter(
                          (e: any) => !(e.type === "drunk" && e.source === "bard")
                        ),
                        {
                          type: "drunk",
                          source: "bard",
                          appliedAtNight: nightCount,
                          expiresAtNight: nightCount + 1,
                          duration: 1,
                        },
                      ],
                      statuses: [
                        ...(s.statuses ?? []).filter(
                          (st: any) =>
                            !(
                              st.effect === "Drunk" &&
                              st.duration === "至下个黄昏"
                            )
                        ),
                        { effect: "Drunk", duration: "至下个黄昏" },
                      ],
                      statusDetails: [
                        ...(s.statusDetails || []).filter(
                          (d) => !d.includes("醉酒（至下个黄昏）")
                        ),
                        "醉酒（至下个黄昏）",
                      ],
                    }
                  : s
              )
            );
            addLog(
              `🎵 吟游诗人能力触发：${id + 1}号爪牙被处决，其他非爪牙存活玩家醉酒直到明天黄昏`
            );
          }
        }

        // 🔧 入殓师（Mortician）：提名恶魔且恶魔死于处决 → 入殓师变为该恶魔，游戏继续。
        //   判定用"处决后"视角（恶魔已死）；转化后传入判胜的座位列表含新恶魔 → 判胜不触发。
        const executedIsDemon =
          t.role.type === "demon" || t.isDemonSuccessor === true;
        if (executedIsDemon) {
          const nominatorId = nominationMap[id] ?? null;
          const seatsAfterExec = seatsSnapshot.filter(
            (s) => !(s.id === id && !s.isDead)
          ); // 恶魔视为已死
          const mt = shouldMorticianTransform(seatsAfterExec, id, nominatorId);
          if (mt.transformed) {
            const demonRoleId = t.role.id;
            setSeats((prev: Seat[]) =>
              transformMorticianToDemon(prev, nominatorId!, demonRoleId)
            );
            addLog(
              `⚰️ ${nominatorId! + 1}号入殓师提名并使${id + 1}号恶魔死于处决，变为邪恶的${demonRoleId}，游戏继续！`
            );
            seatsSnapshot = transformMorticianToDemon(
              seatsSnapshot,
              nominatorId!,
              demonRoleId
            );
          } else if (mt.reason.includes("失去能力")) {
            addLog(`⚰️ 入殓师能力失效（${mt.reason}），游戏正常判定胜负`);
          }
        }
      }

      // 检查游戏是否结束（处决后立即检查）
      checkGameOver(seatsSnapshot, id, false);

      const klutzModalOpened =
        ((t as any).charadeRole?.id === "klutz" || t.role?.id === "klutz") &&
        !victoryRef.current;

      return Boolean(execResult?.modal || klutzModalOpened);
    },
    [
      dispatch,
      seats,
      nominationMap,
      setCurrentModal,
      setOutsiderDiedToday,
      addLog,
      handleExecution,
      setSeats,
      setWinResult,
      setWinReason,
      setGamePhase,
      checkGameOver,
      gamePhase,
      nightCount,
      killPlayer,
      setTodayExecutedId,
    ]
  );

  // Confirm kill handler
  const confirmKill = useCallback(() => {
    if (!nightInfo || !currentModal || currentModal.type !== "KILL_CONFIRM")
      return;

    if (processingRef.current) return;
    processingRef.current = true;

    const targetId = (currentModal.data as { targetId: number }).targetId;
    const impSeat = nightInfo.seat;

    const actorSeat = seats.find((s) => s.id === nightInfo?.seat?.id);
    if (isActorDisabledByPoisonOrDrunk(actorSeat, nightInfo.isPoisoned, seats)) {
      addLogWithDeduplication(
        `${nightInfo?.seat?.id ? nightInfo.seat.id + 1 : 0}号(${nightInfo?.effectiveRole?.name ?? ""}) 处于中毒/醉酒状态，本夜对${targetId + 1}号的攻击无效，无事发生`,
        nightInfo.seat.id,
        nightInfo.effectiveRole.name
      );
      setCurrentModal(null);
      setSelectedActionTargets([]);
      continueToNextAction();
      return;
    }

    // 小恶魔自杀逻辑 (Star Pass)
    if (targetId === impSeat.id && nightInfo.effectiveRole.id === "imp") {
      const aliveMinions = seats.filter(
        (s) => s.role?.type === "minion" && !s.isDead && s.id !== impSeat.id
      );

      if (aliveMinions.length > 0) {
        const newImp = getRandom(aliveMinions);
        dispatch({
          type: "IMP_STAR_PASS",
          oldImpId: impSeat.id,
          newImpId: newImp.id,
        });

        setWakeQueueIds((prev) => prev.filter((id) => id !== impSeat.id));
        setDeadThisNight((prev) => [...prev, impSeat.id]);
        enqueueDeathTriggeredIfNeeded(impSeat.id, impSeat.role?.id);

        // 🔧 W8.14.13：传星后新恶魔必须加入本夜唤醒队列（按恶魔优先级排序）。
        //   否则新恶魔不在夜间队列 → 夜晚无恶魔杀人 → 平安夜死循环（实测 9 人局死局）。
        //   注意闭包 seats 里 newImp 还是爪牙（dispatch 异步更新），必须显式传 roleOverride。
        const impRoleDef = roles.find((r: any) => r.id === "imp");
        insertIntoWakeQueueAfterCurrent(newImp.id, {
          roleOverride: impRoleDef ?? null,
          logLabel: `${newImp.id + 1}号(新小恶魔)`,
        });

        console.warn(
          `%c 小恶魔传位成功 -> ${newImp.id + 1}号`,
          "color: #FFD700; font-weight: bold;"
        );

        setCurrentModal(null);
        return;
      } else {
        addLogWithDeduplication(
          `${impSeat.id + 1}号(小恶魔) 自杀但无爪牙传位，直接死亡`,
          impSeat.id,
          "小恶魔"
        );
        dispatch({
          type: "KILL_PLAYER",
          targetId: impSeat.id,
          source: "demon",
        });
        setCurrentModal(null);
        return;
      }
    } else {
      const result = nightLogic.processDemonKill(targetId);
      if (result === "pending") return;
    }
    setCurrentModal(null);
    if (moonchildChainPendingRef.current) {
      processingRef.current = false;
      return;
    }

    setTimeout(() => {
      continueToNextAction();
      processingRef.current = false;
    }, 50);
  }, [
    nightInfo,
    currentModal,
    seats,
    isActorDisabledByPoisonOrDrunk,
    addLogWithDeduplication,
    setCurrentModal,
    setSelectedActionTargets,
    continueToNextAction,
    getRandom,
    setWakeQueueIds,
    setDeadThisNight,
    enqueueDeathTriggeredIfNeeded,
    nightLogic,
    moonchildChainPendingRef,
    dispatch,
    processingRef,
    insertIntoWakeQueueAfterCurrent,
    roles.find,
  ]);

  // Submit votes handler
  const submitVotes = useCallback(
    (v: number, voters?: number[]) => {
      if (currentModal?.type !== "VOTE_INPUT") return;
      const voterId = currentModal.data.voterId;

      const initialPlayerCount =
        initialSeats.length > 0
          ? initialSeats.filter((s) => s.role !== null).length
          : seats.filter((s) => s.role !== null).length;
      // 🧳 旅行者不占 seats，但**可以投票** ⇒ 票数上限须把他们计入，
      //    否则「4 名旅行者全举手」会被误判为非法票数而弹 alert 卡死投票。
      const aliveTravelerCount = (travelers ?? []).filter(Boolean).length;
      // 🧙 巫毒师（voudon）：官方「只有你和死亡的玩家可以投票，且投票不需要
      //   使用投票标记。忽略票数需要过半的要求。」
      //   ⇒ 本函数内三处受其影响：幽灵票过滤 / 幽灵票消耗 / 上台门槛。
      const voudonHere = hasTravelerRole(travelers, "voudon");

      if (Number.isNaN(v) || v < 0 || !Number.isInteger(v)) {
        showAlert("票数必须是大于等于0的整数");
        return;
      }

      if (v > initialPlayerCount + aliveTravelerCount) {
        showAlert(
          `票数不能超过开局时的玩家数${initialPlayerCount}人${
            aliveTravelerCount > 0 ? `（+${aliveTravelerCount} 名旅行者）` : ""
          }`
        );
        return;
      }

      if (voters && voters.length > 0) {
        // 🔧 幽灵票防御：静默过滤已用完幽灵票的死亡玩家（正常 UI 已禁用此类按钮，
        // 此处兜底修正数据错乱，避免 alert + return 导致投票弹窗永久卡死）
        // 🧙 巫毒师在场时**跳过**该过滤（死者投票不需要投票标记）
        let effectiveVoters = voudonSkipsGhostVote(voudonHere)
          ? [...voters]
          : voters.filter((id) => {
              const seat = seats.find((s) => s.id === id);
              return !(seat?.isDead && seat.hasGhostVote === false);
            });

        // 管家（Butler）规则检查：如果管家投票但主人不投票，管家票计为0
        for (const voterId of [...effectiveVoters]) {
          const voterSeat = seats.find((s) => s.id === voterId);
          if (!voterSeat) continue;
          const isButler =
            (voterSeat.role?.id === "butler" ||
              voterSeat.role?.id === "qutler") &&
            !voterSeat.isDead &&
            !isActorDisabledByPoisonOrDrunk(voterSeat, false, seats);
          // 🔧 防御：masterId 无效（null/undefined/等于自己）时不做管家拦截，
          // 避免初始化值为 null 时误报"主人未投票"（null !== undefined 的坑）
          const rawMaster = (voterSeat as any).masterId;
          const hasValidMaster =
            rawMaster !== undefined &&
            rawMaster !== null &&
            rawMaster !== voterId;
          if (isButler && hasValidMaster) {
            const masterId = rawMaster;
            const masterVoting = effectiveVoters.includes(masterId);
            if (!masterVoting) {
              // 🔧 管家票不计算：不再使用原生 alert（UI 丑且阻塞），
              //   改为日志记录。实时状态由 VoteInputModal 内联展示
              //   （"x号管家因为x号主人未投票，本次票数不计算"）。
              addLog(
                `🗳️ ${voterId + 1}号管家(管家)的票不计入：主人(${masterId + 1}号)未投票（规则：如果仅管家投票而主人不投票，则管家票计为0票）`
              );
              // 移除管家的投票记录
              effectiveVoters = effectiveVoters.filter((id) => id !== voterId);
              // 🔧 管家已举手：即便票作废，其幽灵票同样视为已使用（官方规则：死者每天仅一票）
              // 🧙 巫毒师在场 ⇒ 死者投票不消耗幽灵票，此处同样豁免
              if (voterSeat.isDead && !voudonSkipsGhostVote(voudonHere)) {
                setSeats((prev) =>
                  prev.map((s) =>
                    s.id === voterId ? { ...s, hasGhostVote: false } : s
                  )
                );
              }
            }
          }
        }

        // 若有票被过滤/作废（幽灵票用尽或管家票计 0），按实际有效票数重新提交。
        // 🔧 修复：此前递归传原票数 v（含被剔除的票），导致被提名者票数虚高、错误上台。
        if (effectiveVoters.length !== voters.length) {
          submitVotes(effectiveVoters.length, effectiveVoters);
          return;
        }

        // 🗳️ 官员（Bureaucrat）：「明天白天，他的投票算作三票。」
        //    该玩家本次投票已计入 v（1 票）⇒ 再 +2 使其合计 3 票。
        const bureaucratTarget = twilightVoteTargets?.bureaucratTargetId;
        if (
          bureaucratTarget != null &&
          effectiveVoters.includes(bureaucratTarget)
        ) {
          v += 2;
          addLog(
            `🗳️ 官员效果生效：${bureaucratTarget + 1}号投票算作三票（+2 票）`
          );
        }

        // 🗳️ 窃贼（Thief）：「明天白天他的投票会被算作负数。」
        //    官方语义：该玩家这一票算 -1。现 v 里已按 +1 计入 ⇒ 扣 2 变为 -1。
        const thiefTarget = twilightVoteTargets?.thiefTargetId;
        if (thiefTarget != null && effectiveVoters.includes(thiefTarget)) {
          v -= 2;
          addLog(`🗳️ 窃贼效果生效：${thiefTarget + 1}号投票算作负数（−1 票）`);
        }

        // 军团规则：若场上有军团在场，且所有投票者均为邪恶玩家（无善良玩家投票），则本次提名的表决记为 0 票，处决无效
        // （判据已抽为纯函数 `shouldZeroLegionVote`，可单测；见 src/utils/legionVoteRule.ts）
        if (
          shouldZeroLegionVote(
            seats as any,
            effectiveVoters,
            (s) => isPlayerEvil(s as any),
            travelers,
            travelerAlignments ?? null
          )
        ) {
          addLog(
            "⚠️ 军团能力生效：本次提名的所有投票者均为邪恶阵营（无善良玩家投票），本次表决记为 0 票，处决无效！"
          );
          v = 0;
        }

        voters = effectiveVoters;
      }

      saveHistory();

      markVoteSettled();
      setCurrentModal(null);

      // 🥣 乞丐（traveler）：以自己名义投票 ⇒ 消耗 1 枚投票标记。
      //   官方：「你只能使用投票标记才能投票。」标记由死亡玩家交出（见 reducer
      //   GIVE_BEGGAR_TOKEN）。UI 已在无标记时置灰，此处为**咽喉兜底**：
      //   即便绕过 UI 提交，也只会把 tokens 减到 0 为止（reducer 不许为负）。
      const beggarIndex = (travelers ?? []).findIndex(
        (r) => r?.id === "beggar"
      );
      if (beggarIndex >= 0 && voters?.includes(travelerSlotId(beggarIndex))) {
        dispatch(gameActions.consumeBeggarToken());
        addLog("🥣 乞丐使用 1 枚投票标记举手投票（其投票标记数 -1）");
      }

      // 🔫 枪手（traveler）：当天**首次**投票被统计后开窗选目标。
      //   官方：「每个白天，当首次投票被统计后，你可以选择一名刚投过票的玩家：他死亡。」
      //   「仅首次」「每白天一次」由 reducer 把关（OPEN_GUNSLINGER_WINDOW / FIRE_GUNSLINGER）。
      //   「刚投过票」= 本次投票结算的真实投票人（voters 已被上面重算为 effectiveVoters）。
      const hasGunslinger = travelers?.some((r) => r?.id === "gunslinger");
      let openedFollowUpModal = false;
      if (hasGunslinger && voters && voters.length > 0) {
        dispatch({
          type: "OPEN_GUNSLINGER_WINDOW",
          voterIds: voters,
          night: nightCount,
        });
        setCurrentModal({
          type: "TRAVELER_GUNSLINGER_CHOICE",
          data: { eligibleVoterIds: voters, night: nightCount },
        });
        openedFollowUpModal = true;
      }

      const voteRecord = voteRecords.find((r) => r.voterId === voterId);
      const isDemonVote = voteRecord?.isDemon || false;
      if (isDemonVote) {
        setTodayDemonVoted(true);
      }

      const aliveCoreSeats = seats.filter(
        (s) => !s.isDead && s.role && s.role.type !== "traveler"
      );
      // M-16：过半门槛计入存活旅行者（仅邪恶 2 人终局阈值才排除）
      const aliveCount =
        aliveCoreSeats.length + listAliveTravelerSlots(travelers ?? []).length;
      // 🧙 巫毒师：官方「忽略票数需要过半的要求」⇒ 门槛降为 1
      const threshold = voudonThreshold(
        voudonHere,
        Math.max(1, Math.ceil(aliveCount / 2))
      );

      // 🛐 P1-5 无神论者：提名「说书人（77 号位）」的投票结算
      if (voterId === FABLED_SEAT_ID) {
        if (!voudonSkipsGhostVote(voudonHere) && voters?.length) {
          setSeats((prev) =>
            prev.map((s) =>
              voters.includes(s.id) && s.isDead && s.hasGhostVote !== false
                ? { ...s, hasGhostVote: false }
                : s
            )
          );
        }
        if (voters) {
          setVotedThisRound(voters);
        }
        setVoteInputValue("");
        setShowVoteErrorToast(false);
        setNominationMap({});
        if (v < threshold) {
          addLog(
            `🛐 提名说书人未达门槛（${v}/${threshold} 票），说书人未被处决`
          );
          return;
        }
        setStorytellerExecuted?.(true);
        addLog(`🛐 ${v} 名玩家投票处决说书人（门槛 ${threshold}）——说书人被处决！`);
        setCurrentModal(null);
        checkGameOver(seats, null, false);
        return;
      }

      setSeats((prev) =>
        prev.map((s) => {
          let next = s;
          // 🧙 巫毒师在场 ⇒ 死亡玩家投票**不消耗**幽灵票（官方：不需要投票标记）
          if (
            !voudonSkipsGhostVote(voudonHere) &&
            voters?.includes(s.id) &&
            s.isDead &&
            s.hasGhostVote !== false
          ) {
            next = { ...next, hasGhostVote: false };
          }
          if (s.id === voterId) {
            next = { ...next, voteCount: v, isCandidate: v >= threshold };
          }
          return next;
        })
      );

      if (voters) {
        setVotedThisRound(voters);
      }

      const voterSeat = seats.find((s) => s.id === voterId);
      const nomineeRole = voterSeat?.role?.name
        ? `-${voterSeat.role.name}`
        : "";
      const voterListText = voters?.length
        ? ` | 投票者: ${voters
            .map((id) => {
              const label = formatVoterLabel(id, seats, travelers);
              const s = seats.find((seat) => seat.id === id);
              const rName = s?.role?.name ? `-${s.role.name}` : "";
              return `【${label}${rName}】`;
            })
            .join("、")}`
        : "";
      addLog(
        `🗳️ 【${voterId + 1}号${nomineeRole}】获得 ${v} 票${
          v >= threshold ? " (达到处决门槛，上台)" : " (未达门槛)"
        }${isDemonVote ? "，恶魔投票" : ""}${
          voterSeat?.isDead ? "（死亡玩家投票）" : ""
        }${voterListText}`
      );
      setVoteInputValue("");
      setShowVoteErrorToast(false);
      setNominationMap({});

      // 检查维齐尔强制处决能力
      const activeVizier = seats.find(
        (s) =>
          s.role?.id === "vizier" &&
          !s.isDead &&
          !isActorDisabledByPoisonOrDrunk(s, false, seats)
      );

      if (!openedFollowUpModal && activeVizier && voters && voters.length > 0) {
        // 检查是否有善良玩家参与投票
        const hasGoodVoter = voters.some((voterId) => {
          const voterSeat = seats.find((s) => s.id === voterId);
          return voterSeat && isGoodAlignment(voterSeat);
        });

        if (hasGoodVoter) {
          // 维齐尔可以选择强制处决
          setCurrentModal({
            type: "VIZIER_EXECUTION",
            data: {
              targetId: voterId,
              vizierId: activeVizier.id,
              onResolve: (execute: boolean) => {
                if (execute) {
                  // 维齐尔选择强制处决
                  addLog(
                    `维齐尔(${activeVizier.id + 1}号)使用能力强制处决${voterId + 1}号`
                  );
                  const modalShown = executePlayer(voterId);
                  if (!modalShown && !victoryRef.current) {
                    setCurrentModal({
                      type: "EXECUTION_RESULT",
                      data: { message: `${voterId + 1}号被维齐尔强制处决` },
                    });
                  }
                  // 维齐尔强制处决后，当天不再有更多提名、投票和处决
                  setTodayExecutedId(voterId);
                } else {
                  // 维齐尔选择不使用能力
                  addLog(
                    `维齐尔(${activeVizier.id + 1}号)选择不使用强制处决能力`
                  );
                }
              },
            },
          });
        }
      }
    },
    [
      currentModal,
      initialSeats,
      seats,
      voteRecords,
      saveHistory,
      setTodayDemonVoted,
      setSeats,
      addLog,
      setVoteInputValue,
      setShowVoteErrorToast,
      setCurrentModal,
      setVotedThisRound,
      executePlayer,
      isGoodAlignment,
      isActorDisabledByPoisonOrDrunk,
      setTodayExecutedId,
      setNominationMap,
    ]
  );

  // Execute judgment handler
  const executeJudgment = useCallback(() => {
    saveHistory();

    // 检查今天是否已经有过处决
    if (todayExecutedId !== null) {
      // 🥩 屠夫（traveler）：官方「每个白天，首次处决后，你可以再次发起提名。」
      //   ⇒ 首次处决之后允许**第二次**处决（且仅第二次；每个白天限一次）。
      //   判据：屠夫在场（travelers 槽位，不读 seats）+ 本白天尚未用过。
      const butcherExtraAvailable =
        hasTravelerRole(travelers, "butcher") &&
        travelerHookChoices?.butcherExtraExecutionDay !== nightCount;
      if (!butcherExtraAvailable) {
        setCurrentModal({
          type: "EXECUTION_RESULT",
          data: { message: "今天已经有过处决，不能再进行处决" },
        });
        return;
      }
      dispatch(gameActions.markButcherExtraExecution(nightCount));
      addLog(
        "🥩 屠夫效果生效：首次处决后允许再次发起提名 —— 本次为当日第二次处决"
      );
    }

    const cands = seats
      .filter((s) => s.isCandidate)
      .sort((a, b) => (b.voteCount || 0) - (a.voteCount || 0));
    if (cands.length === 0) {
      setCurrentModal({
        type: "EXECUTION_RESULT",
        data: { message: "无人上台无人被处决" },
      });
      return;
    }

    const aliveCoreSeats = seats.filter(
      (s) => !s.isDead && s.role && s.role.type !== "traveler"
    );
    // M-16：过半门槛计入存活旅行者
    const aliveCount =
      aliveCoreSeats.length + listAliveTravelerSlots(travelers ?? []).length;
    // 正确规则：达到半数（≥50%）即可上处决台
    // 例如 6 人存活，Math.ceil(6/2) = 3，3 票即可
    const threshold = voudonThreshold(
      hasTravelerRole(travelers, "voudon"),
      Math.max(1, Math.ceil(aliveCount / 2))
    );

    const max = cands[0].voteCount || 0;

    const qualifiedCands = cands.filter((c) => (c.voteCount || 0) >= threshold);
    if (qualifiedCands.length === 0) {
      setCurrentModal({
        type: "EXECUTION_RESULT",
        data: { message: `最高票 ${max} 未达到半数 ${threshold}，无人被处决` },
      });
      return;
    }

    const maxVoteCount = qualifiedCands[0].voteCount || 0;
    const tops = qualifiedCands.filter((c) => c.voteCount === maxVoteCount);

    if (tops.length > 1) {
      setCurrentModal({
        type: "EXECUTION_RESULT",
        data: {
          message: `平票（${tops.length}人并列最高票 ${maxVoteCount}），平安日无人被处决`,
        },
      });
    } else if (tops.length === 1) {
      const executed = tops[0];

      // 1. 茶艺师保护逻辑
      if (hasTeaLadyProtection(executed, seats)) {
        const msg = `由于茶艺师保护，${executed.id + 1}号免于处决`;
        addLog(msg);
        setHasExecutedThisDay?.(true);
        setCurrentModal({ type: "EXECUTION_RESULT", data: { message: msg } });
        return;
      }

      // 2. 和平主义者逻辑
      /**
       * ⚠️ 2026-10-21：判据抽到 `utils/pacifistRule::checkPacifistSave`（可单测）。
       *   原实现在这里内联 `find(... role.id==="pacifist" && !isDead && !disabled)`
       *   再叠加 `isGoodAlignment(executed)`，逻辑虽对但**无法单测**，
       *   「只救善良 / 醉毒不生效 / 已死不生效」三条只能靠整局偶然撞见。
       */
      const pacifistCheck = checkPacifistSave(executed as any, seats as any);
      if (pacifistCheck.shouldPrompt) {
        setCurrentModal({
          type: "PACIFIST_CONFIRM",
          data: {
            targetId: executed.id,
            onResolve: (saved: boolean) => {
              if (saved) {
                const msg = `由于和平主义者能力，${executed.id + 1}号免于死亡`;
                addLog(msg);
                setHasExecutedThisDay?.(true);
                setCurrentModal({
                  type: "EXECUTION_RESULT",
                  data: { message: msg },
                });
              } else {
                const modalShown = executePlayer(executed.id);
                if (!modalShown && !victoryRef.current) {
                  setCurrentModal({
                    type: "EXECUTION_RESULT",
                    data: { message: `${executed.id + 1}号被处决` },
                  });
                }
              }
            },
          },
        });
        return;
      }

      const modalShown = executePlayer(executed.id);
      if (!modalShown && !victoryRef.current) {
        setCurrentModal({
          type: "EXECUTION_RESULT",
          data: { message: `${executed.id + 1}号被处决` },
        });
      }
    }
  }, [
    saveHistory,
    seats,
    setCurrentModal,
    isGoodAlignment,
    executePlayer,
    addLog,
    isActorDisabledByPoisonOrDrunk,
    todayExecutedId,
    setHasExecutedThisDay,
    travelers,
    victoryRef,
  ]);

  // Confirm poison handler
  const confirmPoison = useCallback(async () => {
    if (!nightInfo || !currentModal || currentModal.type !== "POISON_CONFIRM")
      return;

    if (processingRef.current) return;
    processingRef.current = true;

    const targetId = (currentModal.data as { targetId: number }).targetId;
    setCurrentModal(null);

    const nightActionHandlerContext: NightActionHandlerContext = {
      nightInfo,
      seats,
      selectedTargets: [targetId],
      gamePhase,
      nightCount,
      roles,
      setSeats,
      setSelectedActionTargets,
      addLog: addLogWithDeduplication,
      continueToNextAction,
      setCurrentModal,
      isConfirmed: true,
      markAbilityUsed,
      hasUsedAbility,
      undo,
      reviveSeat,
      insertIntoWakeQueueAfterCurrent,
      vortoxWorld: isVortoxWorld,
      activeFabled: activeFabled ?? null,
      getRegistration: getRegistrationCached,
      getMisinformation,
      findNearestAliveNeighbor,
      setDeadThisNight,
      setWitchCursedId,
      setWitchActive,
      checkGameOver,
    };

    const handled = await handleNightAction(nightActionHandlerContext);
    if (!handled) {
      const delayedContinue = () => {
        setTimeout(() => {
          continueToNextAction();
          processingRef.current = false;
        }, 50);
      };
      executePoisonActionFn(targetId, false, {
        nightInfo,
        seats,
        setSeats,
        setCurrentModal: () => {},
        setSelectedActionTargets: () => {},
        continueToNextAction: delayedContinue,
        isActorDisabledByPoisonOrDrunk,
        addLogWithDeduplication,
        addPoisonMark,
        computeIsPoisoned,
        markAbilityUsed,
      });
    } else {
      setTimeout(() => {
        processingRef.current = false;
      }, 50);
    }
  }, [
    currentModal,
    nightInfo,
    seats,
    setSeats,
    setCurrentModal,
    setSelectedActionTargets,
    continueToNextAction,
    isActorDisabledByPoisonOrDrunk,
    addLogWithDeduplication,
    addPoisonMark,
    computeIsPoisoned,
    executePoisonActionFn,
    gamePhase,
    nightCount,
    roles,
    handleNightAction,
    findNearestAliveNeighbor,
    getMisinformation,
    getRegistrationCached,
    hasUsedAbility,
    undo,
    insertIntoWakeQueueAfterCurrent,
    isVortoxWorld,
    markAbilityUsed,
    processingRef,
    reviveSeat,
    checkGameOver,
    setDeadThisNight,
    setWitchActive,
    setWitchCursedId,
  ]);

  // Confirm poison evil handler
  const confirmPoisonEvil = useCallback(async () => {
    if (
      !nightInfo ||
      !currentModal ||
      currentModal.type !== "POISON_EVIL_CONFIRM"
    )
      return;

    if (processingRef.current) return;
    processingRef.current = true;

    const targetId = (currentModal.data as { targetId: number }).targetId;
    setCurrentModal(null);

    const nightActionHandlerContext: NightActionHandlerContext = {
      nightInfo,
      seats,
      selectedTargets: [targetId],
      gamePhase,
      nightCount,
      roles,
      setSeats,
      setSelectedActionTargets,
      addLog: addLogWithDeduplication,
      continueToNextAction,
      setCurrentModal,
      isConfirmed: true,
      markAbilityUsed,
      hasUsedAbility,
      undo,
      reviveSeat,
      insertIntoWakeQueueAfterCurrent,
      vortoxWorld: isVortoxWorld,
      activeFabled: activeFabled ?? null,
      getRegistration: getRegistrationCached,
      getMisinformation,
      findNearestAliveNeighbor,
      setDeadThisNight,
      setWitchCursedId,
      setWitchActive,
      checkGameOver,
    };

    const handled = await handleNightAction(nightActionHandlerContext);
    if (!handled) {
      const delayedContinue = () => {
        setTimeout(() => {
          continueToNextAction();
          processingRef.current = false;
        }, 50);
      };
      executePoisonActionFn(targetId, true, {
        nightInfo,
        seats,
        setSeats,
        setCurrentModal: () => {},
        setSelectedActionTargets: () => {},
        continueToNextAction: delayedContinue,
        isActorDisabledByPoisonOrDrunk,
        addLogWithDeduplication,
        addPoisonMark,
        computeIsPoisoned,
        markAbilityUsed,
      });
    } else {
      setTimeout(() => {
        processingRef.current = false;
      }, 50);
    }
  }, [
    currentModal,
    nightInfo,
    seats,
    setSeats,
    setCurrentModal,
    setSelectedActionTargets,
    continueToNextAction,
    isActorDisabledByPoisonOrDrunk,
    addLogWithDeduplication,
    addPoisonMark,
    computeIsPoisoned,
    executePoisonActionFn,
    gamePhase,
    nightCount,
    roles,
    handleNightAction,
    findNearestAliveNeighbor,
    getMisinformation,
    getRegistrationCached,
    hasUsedAbility,
    undo,
    insertIntoWakeQueueAfterCurrent,
    isVortoxWorld,
    markAbilityUsed,
    processingRef,
    reviveSeat,
    checkGameOver,
    setDeadThisNight,
    setWitchActive,
    setWitchCursedId,
  ]);

  /**
   * 进入后续夜晚（处决/黄昏后）
   *
   * 修复（W7.2.2）：原先只调用 nightLogic.startNight(false)（引擎内部状态机），
   * 但该调用不更新 React 的 gamePhase，导致黄昏→夜晚过渡后游戏仍停留在 "dusk"，
   * 玩家反复看到"执行处决"按钮却无法进入夜晚（死循环）。
   *
   * 现在对齐首夜进入逻辑：先跑引擎生成唤醒队列，再从引擎读取队列，
   * 完整设置 React 夜晚状态（wakeQueueIds / currentWakeIndex / gamePhase / nightCount）。
   */
  /**
   * 🪒 理发师交换窗的幂等标记（按「今日被处决座位」记）。
   *   只作组件内瞬时记忆：同一次处决只弹一次，关窗后再次入夜不再重复打扰。
   */
  const barberSwapShownRef = useRef<number | null>(null);

  const startSubsequentNight = useCallback(() => {
    /**
     * 🧠 主谋：**额外那个白天结束**时的结算（无人被处决的路径）。
     *
     * 官方：「在那个白天如果有玩家被处决，他的阵营落败。」
     *   ⇒ 无人被处决 ⇒ 善良获胜（判据 `utils/mastermindRule::resolveMastermindExtraDay(null)`）。
     *
     * 时序判据与 `confirmExecutionResult` 保持一致：
     *   `triggeredAtNight` = 触发夜晚数 N；`nightCount > N` 说明已经过完额外一夜，
     *   此刻再要「入夜」就意味着额外那个白天已结束 ⇒ 必须结算，不能再进夜晚。
     */
    if (mastermindFinalDay?.active) {
      const triggeredNight = mastermindFinalDay.triggeredAtNight ?? 0;
      if (nightCount > triggeredNight) {
        const executedSeat =
          todayExecutedId === null || todayExecutedId === undefined
            ? null
            : (seats.find((s) => s.id === todayExecutedId) ?? null);
        const extra = resolveMastermindExtraDay(executedSeat as any);
        const swappedWinner =
          applyHereticVictoryFlip(extra.winner, seats) ?? extra.winner;
        const finalReason =
          swappedWinner !== extra.winner
            ? `异端分子胜负对调（原：${extra.reason}）`
            : extra.reason;
        addLog(`🧠 ${finalReason}`);
        setWinResult(swappedWinner);
        setWinReason(finalReason);
        setGamePhase("gameOver");
        setMastermindFinalDay?.(null);
        setCurrentModal({ type: "GAME_OVER", data: null });
        return;
      }
    }

    /**
     * 🪒 **理发师**：官方「如果你死亡，在当晚，说书人可以选择两名玩家：他们交换角色。」
     *
     * 🔴 2026-10-23 补的 UI 通路（此前完全缺失）。为什么放在「入夜前」这个收口点：
     *   · 处决主链 `executePlayer` 走 `dispatch({type:"EXECUTE_PLAYER"})`（**reducer 分支**），
     *     只置 `isDead = true`，**不经过 `processGameEvent`** ⇒ `gameLogic` 里
     *     `BARBER_SWAP_NEEDED` 那条判据在处决路径上根本不执行；
     *   · 也不适合塞进 `executePlayer`：它的返回值被调用方当成「已弹过窗，别再弹
     *     EXECUTION_RESULT」，塞进去会顶掉处决结果窗、且关窗后无人推进；
     *   · `confirmExecutionResult` 也不稳（实测本局处决没走那个弹窗）。
     *   ⇒ 放在**入夜前**：此时处决流程已收尾，弹窗不会覆盖任何东西；
     *     关窗后白天仍可正常「进入黄昏 → 入夜」，第二次进来靠 ref 幂等不再弹。
     */
    if (todayExecutedId !== null && todayExecutedId !== undefined) {
      const executedForBarber = seats.find((s) => s.id === todayExecutedId);
      if (
        executedForBarber?.role?.id === "barber" &&
        executedForBarber.isDead &&
        (isBaristaCleared(executedForBarber) ||
          !isSeatDisabled(executedForBarber, seats)) &&
        barberSwapShownRef.current !== todayExecutedId
      ) {
        barberSwapShownRef.current = todayExecutedId;
        const demon = seats.find((s) => isSeatDemon(s) && s.isDead !== true);
        addLog(
          "🪒 理发师死亡：说书人可以选择两名玩家交换角色（关闭后再次入夜即可）"
        );
        setCurrentModal({
          type: "BARBER_SWAP",
          data: { demonId: demon?.id ?? null, firstId: null, secondId: null },
        } as any);
        return;
      }
    }

    // 1. 运行引擎生成夜晚队列（供新引擎能力管道使用）
    const nextNightCount = nightCount + 1;
    const xaanResult = applyXaanDoomPoison(seats, initialSeats, nextNightCount);
    if (xaanResult.resolution.triggered) {
      addLog(
        `☠️ 限（大限将至）：第 ${nextNightCount} 夜触发，${xaanResult.resolution.targetTownsfolkIds.length} 名镇民中毒直到下个黄昏`
      );
    }

    nightLogic.startNight(false);

    // 2. 从引擎实例读取实时队列
    //    注意：nightLogic 在运行时确实持有 .engine（NightEngine 实例），
    //    但其类型声明较窄未暴露该字段，故用 any 转换（与 useGameController
    //    中 handleStartFirstNight 的读取方式一致）。
    const engineState: any = (nightLogic as any).engine?.state;
    const queue: any[] = engineState?.queue || [];

    if (queue.length === 0) {
      // 兜底：即使队列为空也强制进入夜晚，避免卡在 dusk
      console.warn("[startSubsequentNight] 引擎队列为空，强制进入夜晚");
      if (xaanResult.resolution.triggered) {
        setSeats((prev: Seat[]) =>
          applyXaanDoomPoison(prev, initialSeats, nextNightCount).seats
        );
      }
      // 🔴 夜数必须函数式自增：闭包里的 nightCount 可能是旧值（实测冻在 3）
      baseDispatch(gameActions.incrementNightCount());
      baseDispatch(
        gameActions.updateState({
          currentWakeIndex: 0,
          deadThisNight: [],
        })
      );
      baseDispatch(
        gameActions.addLog({
          day: nightCount + 1,
          phase: "night",
          message: `🌙 进入第 ${nightCount + 1} 夜（空队列兜底）`,
        })
      );
      baseDispatch(gameActions.setGamePhase("night"));
      baseDispatch(gameActions.setModal(null));
      return;
    }

    // 3. 由队列节点 seatId 推导 wakeQueueIds（仅保留在场座位）
    //    与首夜 handleStartFirstNight 逻辑对齐：依据当前引擎快照重新生成队列，
    //    这样白天被处决/夜晚死亡的玩家不会在后续夜晚被错误唤醒。
    const baseWakeIds: number[] = queue
      .map((node: any) => node.seatId)
      .filter((id: number) => seats.some((s: Seat) => s.id === id));

    /**
     * 👑 2026-09-21 修复 P1-16【处决死的「死亡触发」角色当晚不被唤醒】
     *
     * 官方【帽匠】范例：「刺客杀死了一名玩家。**帽匠被处决了。当晚**，刺客选择变成了主谋。」
     *   ⇒「如果你死亡」类（心上人 / 理发师 / 贤者 / 呆瓜 / 帽匠…）**不分死因**、**当晚**生效。
     *
     * 🔴 为什么这里必须**手工补**：
     *   `deathTriggered` 角色**刻意不走静态队列生成器** —— 这是**既有设计契约**
     *   （`ravenkeeper.test.ts`：「入队由击杀后专用路径注入，非队列生成器」；
     *     `trouble_brewing_matrix_full.test.ts`：「即便本人当晚已死，队列生成器也不产出其节点」）。
     *   原因：队列在**夜晚开始时**生成，而「恶魔杀谁」在**夜晚过程中**才发生
     *   ⇒ 由 `useNightActionHandler` 的 newlyDead 动态插入兜住。
     *   ⚠️ 但**处决**发生在**黄昏（dusk）**，走不到那条路径
     *   ⇒ 处决死的死亡触发角色**没有任何入队路径** ⇒ 效果落空。
     *   ⚠️ 且 `enterNightPhase` 会**清空 `deadThisNight`** ⇒ 即便处决写了它也留不住。
     *
     * ✅ 判据用 `todayExecutedId`（进入夜晚时**仍有效**，到「新白天」才被 `enterDayPhase` 清空）
     *   + `currentDuskExecution` / `lastDuskExecution` 兜底；
     *   角色资格走**同源** `canWakeOnDeathEvent`（= 自己死亡触发 ∪ 他人死亡订阅）。
     *   排在队尾（优先级上位于恶魔之后，与官方「恶魔行动后」的口径一致）。
     */
    // ⚠️ 只取 `todayExecutedId`：它就是「**当日**被处决」的权威字段，且在本 hook 作用域内
    //   （`enterDayPhase` 会在新白天把它清空 ⇒ 进入夜晚时仍有效）。
    //   `currentDuskExecution` / `lastDuskExecution` 不在本 hook 作用域，且语义重叠，不引入。
    // 🔒 逻辑收敛到 SST 纯函数（可单测）：`dynamicQueueGenerator::appendExecutedDeathTriggeredToQueue`
    //
    // 🐛🔴 2026-09-21 修复 P0【**后续夜晚队列恒为空** ⇒ 无人被唤醒 ⇒ 恶魔永不杀人】
    //   原写法（本轮 P1-16 引入，属**回归**）：
    //     const wakeIdsWithExecuted = append…(seats, todayExecutedId, wakeIds);
    //     wakeIds.length = 0;                       // ← 原地清空
    //     wakeIds.push(...wakeIdsWithExecuted);     // ← 再从「已空的同一个数组」spread
    //   `appendExecutedDeathTriggeredToQueue` 在**无需追加**时执行 `return wakeIds;`
    //   —— 返回的是**同一个引用** ⇒ `wakeIdsWithExecuted === wakeIds`
    //   ⇒ 第 2 行把源数据清空、第 3 行 spread 空数组 ⇒ `wakeIds` **恒为空**。
    //
    //   🔬 实测证据（E2E 探针，日志 `[DBG-*]`）：
    //     `[DBG-queue]   len=5 queueSeatIds=[1,2,4,6,3]`
    //     `[DBG-wakeIds] computed= [1,2,4,6,3]`          ← 队列本身完全正确
    //     `[startSubsequentNight] 进入第 2 夜，队列长度: 0` ← 打印时已被清空
    //   后果：第二夜起 `wakeQueueIds=[]` ⇒ 引擎逐个能力都不派发 ⇒
    //     **整晚「平安夜」**（UI 上仍显示完整的「夜晚行动顺序」面板，极具欺骗性）。
    //   ⚠️ 这正是「**双写入点/别名**」类反模式的又一次命中（累计第 9 次）：
    //     纯函数只要**可能返回入参引用**，调用方就**禁止原地改**。
    //
    // ✅ 正确写法：**整体替换**，绝不原地清空；且 SST 纯函数已改为**恒返回新数组**。
    const wakeIds: number[] = appendExecutedDeathTriggeredToQueue(
      seats as any[],
      todayExecutedId,
      baseWakeIds,
      nightCount
    );

    // 🛡️ 自愈机制：确保夜晚唤醒队列中的死亡触发角色具备 hasAbilityEvenDead 标记，
    // 防止被 preProcessAbility 已死亡门控误拦截；同时若当夜触发限（Xaan），写入镇民中毒
    setSeats((prev: Seat[]) => {
      const withXaan = xaanResult.resolution.triggered
        ? applyXaanDoomPoison(prev, initialSeats, nextNightCount).seats
        : prev;
      return withXaan.map((s) =>
        wakeIds.includes(s.id) && s.isDead && !s.hasAbilityEvenDead
          ? { ...s, hasAbilityEvenDead: true }
          : s
      );
    });

    // 重新计算非首夜的系统步骤映射（如罂粟种植者死亡触发的邪恶互认；无则清空旧首夜映射）
    const stepMap = new Map<number, string>();
    queue.forEach((node: any, idx: number) => {
      const seat = seats.find((s: Seat) => s.id === node.seatId);
      if (
        node.roleId === "minion_info" ||
        node.roleId === "demon_info" ||
        node.roleId === LEGION_MUTUAL_RECOGNITION_ID ||
        (seat && node.roleId !== seat.role?.id)
      ) {
        stepMap.set(idx, node.roleId);
      }
    });
    if (systemStepRoleIdsRef) {
      systemStepRoleIdsRef.current = stepMap;
    }
    setSystemStepRoleIds?.(stepMap);

    const preview = queue.map((node: any, idx: number) => ({
      roleName: node.roleName || "未知角色",
      seatNo: (node.seatId ?? 0) + 1,
      order: idx + 1,
    }));

    // 4. 完整设置 React 夜晚状态（对齐 confirmNightOrderPreview / 首夜流程）
    //    - 重新生成 wakeQueueIds（覆盖首夜缩水后的旧队列）
    //    - 复位 currentWakeIndex 以支持从队列头重新开始遍历
    //    - 清空上一天残留的选中目标与查验结果
    //    - 切换 gamePhase 到 "night" 并关闭模态框（修复 W7.2.2 dusk→night 死循环）
    //    关键：此处必须用 baseDispatch（上下文真正 reducer）而非 logicDispatch，
    //    因为 logicDispatch 不会更新 gamePhase / wakeQueueIds 等主状态。
    // 🔴 夜数必须函数式自增（判据在 reducer：state.nightCount + 1）
    baseDispatch(gameActions.incrementNightCount());
    baseDispatch(
      gameActions.updateState({
        wakeQueueIds: wakeIds,
        currentWakeIndex: 0,
        selectedActionTargets: [],
        inspectionResult: null,
        // 🔧 新夜晚清空 deadThisNight，避免死亡报告跨夜累积
        deadThisNight: [],
        nightOrderPreview: preview,
      })
    );
    // 复盘时间线：记录后续夜晚开始。
    baseDispatch(
      gameActions.addLog({
        day: nightCount + 1,
        phase: "night",
        message: `🌙 进入第 ${nightCount + 1} 夜`,
      })
    );
    baseDispatch(gameActions.setGamePhase("night"));
    baseDispatch(gameActions.setModal(null));

    console.log(
      `[startSubsequentNight] 进入第 ${nightCount + 1} 夜，队列长度:`,
      wakeIds.length
    );
  }, [
    nightLogic,
    seats,
    initialSeats,
    nightCount,
    setSeats,
    baseDispatch,
    setSystemStepRoleIds,
    systemStepRoleIdsRef,
    // 🧠 主谋「额外一天」结算所需（见函数开头守卫）
    mastermindFinalDay,
    todayExecutedId,
    addLog,
    setWinResult,
    setWinReason,
    setGamePhase,
    setMastermindFinalDay,
    setCurrentModal,
  ]);

  // Confirm execution result handler
  const confirmExecutionResult = useCallback(() => {
    if (currentModal?.type !== "EXECUTION_RESULT") return;
    const isInstantNight = Boolean(
      currentModal.data.isVirginTrigger ||
        currentModal.data.isInstantNight ||
        currentModal.data.isMadnessTrigger
    );
    setCurrentModal(null);

    if (isInstantNight) {
      if (winResult) {
        console.log(
          "[confirmExecutionResult] 处决已导致游戏结束，跳过进入夜晚"
        );
        return;
      }
      if (victoryRef.current) return;
      if (onEnterNextNight) {
        onEnterNextNight();
      } else {
        startSubsequentNight();
      }
      return;
    }

    /**
     * BMR：主谋「额外一夜一昼」的结算。
     *
     * 官方：「在那个白天如果有玩家被处决，**他的阵营落败**」；
     *      「若一名邪恶玩家被处决，或者**没有人被处决**，则**善良阵营获胜**」。
     *
     * 🔴 2026-10-21 修正两处：
     *   ① 原来这里 dispatch `CHECK_GAME_OVER` 并把 `isMastermindActive` 传 true，
     *      会落进 `checkGameEnd` 的「无人处决 ⇒ 邪恶获胜」分支（本来就是**判反**的）；
     *   ② `mastermindFinalDay` 从未被激活 ⇒ 这段代码根本不执行。
     *   ✅ 现在改为直接用唯一判据 `utils/mastermindRule::resolveMastermindExtraDay`。
     */
    if (mastermindFinalDay?.active) {
      /**
       * 🧠 2026-10-22 修复：这段此前**在触发当天就结算**，与官方时序相反。
       *
       * 官方：「恶魔因为死于处决而因此导致游戏结束时，**再额外进行一个夜晚和一个白天**。
       *   在那个白天如果有玩家被处决，他的阵营落败。」
       * ⇒ 触发当天只是「进入额外一夜」，**不能**立刻用今天的处决者判胜；
       *   真正的结算必须等到**额外那个白天**结束。
       *
       * 判据：`triggeredAtNight` = 触发时所在夜晚数（第 N 夜）。
       *   · 触发当天（`nightCount === N`）⇒ 进额外一夜，标记保留；
       *   · 额外白天（`nightCount === N + 1`）⇒ 这时候的处决才参与结算。
       */
      const triggeredNight = mastermindFinalDay.triggeredAtNight ?? 0;
      if (nightCount <= triggeredNight) {
        addLog("🧠 主谋：恶魔死于处决 ⇒ 额外进行一个夜晚和一个白天");
        setSeats((prev: Seat[]) =>
          prev.map((s) =>
            s.isCandidate || s.voteCount
              ? { ...s, isCandidate: false, voteCount: undefined }
              : s
          )
        );
        if (onEnterNextNight) {
          onEnterNextNight();
        } else {
          startSubsequentNight();
        }
        return;
      }
      const executedSeat =
        todayExecutedId === null || todayExecutedId === undefined
          ? null
          : (seats.find((s) => s.id === todayExecutedId) ?? null);
      const extra = resolveMastermindExtraDay(executedSeat as any);
      const swappedWinner =
        applyHereticVictoryFlip(extra.winner, seats) ?? extra.winner;
      const finalReason =
        swappedWinner !== extra.winner
          ? `异端分子胜负对调（原：${extra.reason}）`
          : extra.reason;
      addLog(`🧠 ${finalReason}`);
      setWinResult(swappedWinner);
      setWinReason(finalReason);
      setGamePhase("gameOver");
      setMastermindFinalDay(null);
      return;
    }

    const cands = seats
      .filter((s) => s.isCandidate)
      .sort((a, b) => (b.voteCount || 0) - (a.voteCount || 0));
    setSeats((prev: Seat[]) =>
      prev.map((s) =>
        s.isCandidate || s.voteCount
          ? { ...s, isCandidate: false, voteCount: undefined }
          : s
      )
    );
    if (cands.length === 0) {
      if (onEnterNextNight) {
        onEnterNextNight();
      } else {
        startSubsequentNight();
      }
      return;
    }

    const aliveCoreSeats = seats.filter(
      (s) => !s.isDead && s.role && s.role.type !== "traveler"
    );
    // M-16：过半门槛计入存活旅行者
    const aliveCount =
      aliveCoreSeats.length + listAliveTravelerSlots(travelers ?? []).length;
    const threshold = voudonThreshold(
      hasTravelerRole(travelers, "voudon"),
      Math.max(1, Math.ceil(aliveCount / 2))
    );

    const _max = cands[0].voteCount || 0;
    const qualifiedCands = cands.filter((c) => (c.voteCount || 0) >= threshold);
    const maxVoteCount =
      qualifiedCands.length > 0 ? qualifiedCands[0].voteCount || 0 : 0;
    const tops = qualifiedCands.filter((c) => c.voteCount === maxVoteCount);
    if (tops.length !== 1) {
      if (isVortoxWorld && todayExecutedId === null && !hasExecutedThisDay) {
        dispatch({
          type: "CHECK_GAME_OVER",
          executedId: undefined,
          lastAction: "execution",
          context: { isVortoxWorld },
        });
        return;
      }
      if (onEnterNextNight) {
        onEnterNextNight();
      } else {
        startSubsequentNight();
      }
    } else {
      // 正常处决（恰一名候选人得票达标）：确认后直接进入下一夜。
      // 此前该分支为空，导致黄昏处决后游戏停留在 "dusk" 无法进入夜晚（死循环）。
      // 注意：tops.length===1 时 someone 已被 executeJudgment→executePlayer 实际处决，
      // 这里只需推进阶段到夜晚。
      // 防护：若处决本身已使游戏结束（如处决了恶魔→善良胜利），则不进入夜晚，
      // 保持 gameOver 阶段（checkGameOver 已在 executePlayer 中设置 winResult）。
      if (winResult) {
        console.log(
          "[confirmExecutionResult] 处决已导致游戏结束，跳过进入夜晚"
        );
        return;
      }
      if (victoryRef.current) return;
      if (onEnterNextNight) {
        onEnterNextNight();
      } else {
        startSubsequentNight();
      }
    }
  }, [
    currentModal,
    setCurrentModal,
    seats,
    isVortoxWorld,
    todayExecutedId,
    hasExecutedThisDay,
    nightCount,
    travelers,
    dispatch,
    mastermindFinalDay,
    setMastermindFinalDay,
    startSubsequentNight,
    onEnterNextNight,
    setSeats,
    winResult,
    victoryRef,
    // 主谋额外一天结算用到（缺失只会触发 lint 警告，但补上更严谨）
    setWinResult,
    setWinReason,
    setGamePhase,
    addLog,
  ]);

  // Resolve lunatic RPS handler
  const resolveLunaticRps = useCallback(
    (result: "win" | "lose" | "tie") => {
      if (currentModal?.type !== "LUNATIC_RPS") return;
      const { targetId, nominatorId } = currentModal.data;
      const nominatorNote =
        nominatorId !== null ? `提名者${nominatorId + 1}号` : "";
      if (result === "lose") {
        addLog(
          `${targetId + 1}号(精神病患者) 在石头剪刀布中落败${nominatorNote}，被处决`
        );
        const modalShown = executePlayer(targetId, { skipLunaticRps: true });
        if (!modalShown && !victoryRef.current) {
          setCurrentModal({
            type: "EXECUTION_RESULT",
            data: {
              message: `${targetId + 1}号被处决，石头剪刀布落败`,
              isInstantNight: true,
            },
          });
        }
      } else {
        /**
         * 🔴 2026-10-22（文案对账批 2 查出）：官方【运作方式】原文
         *   「如果精神病患者在猜拳中输了，那么他死亡。
         *     **如果精神病患者在猜拳中平局或获胜，他会仍然存活。**
         *     不论猜拳是哪种结果，白天阶段会随即结束。」
         *   范例三连：三次猜拳里精神病患者都存活，**没有任何一处提到提名者死亡**。
         *
         * 原实现把「赢/平」处理成**提名者被处决** —— 这是自创规则，
         * 而且方向与官方相反（官方根本不让提名者死）。
         * ⇒ 赢/平：谁也不死，处决取消，白天结束。
         */
        addLog(
          `${targetId + 1}号(精神病患者) 在石头剪刀布中获胜或打平${nominatorNote}，他不会死亡，处决取消`
        );
        setHasExecutedThisDay?.(true);
        setSeats((p: Seat[]) =>
          p.map((s) => ({ ...s, isCandidate: false, voteCount: undefined }))
        );
        setNominationRecords({ nominators: new Set(), nominees: new Set() });
        setNominationMap({});
        setCurrentModal({
          type: "EXECUTION_RESULT",
          data: {
            message: `${targetId + 1}号存活，处决取消`,
            isInstantNight: true,
          },
        });
      }
    },
    [
      currentModal,
      executePlayer,
      addLog,
      setSeats,
      setCurrentModal,
      setNominationRecords,
      setNominationMap,
      setHasExecutedThisDay,
      victoryRef,
      killPlayer,
    ]
  );

  // Confirm shoot result handler
  const confirmShootResult = useCallback(() => {
    setCurrentModal(null);
  }, [setCurrentModal]);

  // Handle slayer target selection
  const handleSlayerTargetSelect = useCallback(
    (targetId: number) => {
      if (currentModal?.type !== "SLAYER_SELECT_TARGET") return;
      const { shooterId } = currentModal.data;

      const shooter = seats.find((s) => s.id === shooterId);
      if (!shooter) return;

      saveHistory();
      setSeats((p: Seat[]) =>
        p.map((s) =>
          s.id === shooterId
            ? { ...s, hasUsedSlayerAbility: true, hasUsedDayAbility: true }
            : s
        )
      );

      const target = seats.find((s) => s.id === targetId);
      if (!target) {
        showAlert("目标不存在");
        setCurrentModal(null);
        return;
      }

      const phaseText =
        gamePhase === "day"
          ? "白天阶段"
          : gamePhase === "dusk"
            ? "黄昏阶段"
            : gamePhase === "firstNight"
              ? "首夜阶段"
              : "夜晚阶段";

      if (target.isDead) {
        addLog(`${shooterId + 1}号对${targetId + 1}号的尸体开枪未产生效果`);
        const resultData = {
          type: "SHOOT_RESULT",
          message: "无事发生",
          isDemonDead: false,
          targetId,
          shooterId,
          phaseText,
          detail: `${phaseText}向【${targetId + 1}号】玩家开枪，结果：`,
        };
        setSeats((p: Seat[]) =>
          p.map((s) =>
            s.id === shooterId
              ? {
                  ...s,
                  hasUsedSlayerAbility: true,
                  hasUsedDayAbility: true,
                  dayAbilityResult: resultData,
                }
              : s
          )
        );
        setCurrentModal({
          type: "SHOOT_RESULT",
          data: resultData,
        });
        return;
      }

      const isRealSlayer =
        shooter.role?.id === "slayer" &&
        !isActorDisabledByPoisonOrDrunk(shooter) &&
        !shooter.isDead;
      const targetRegistration = getRegistrationCached(target, shooter.role);
      const isDemon = targetRegistration.registersAsDemon;

      if (isRealSlayer && isDemon) {
        addLog(`${shooterId + 1}号(猎手) 开枪击杀 ${targetId + 1}号(恶魔)`);
        addLog(
          "猎手的子弹击中了恶魔，按照规则游戏立即结束，不再进行今天的处决和后续夜晚"
        );
        setWinReason("猎手击杀恶魔");
        killPlayer(targetId, { skipGameOverCheck: false, isEndOfDay: true });
        const resultData = {
          type: "SHOOT_RESULT",
          message: "恶魔死亡，善良阵营获胜",
          isDemonDead: true,
          targetId,
          shooterId,
          phaseText,
          detail: `${phaseText}向【${targetId + 1}号】玩家开枪，结果：`,
        };
        setSeats((p: Seat[]) =>
          p.map((s) =>
            s.id === shooterId
              ? {
                  ...s,
                  hasUsedSlayerAbility: true,
                  hasUsedDayAbility: true,
                  dayAbilityResult: resultData,
                }
              : s
          )
        );
        setCurrentModal({
          type: "SHOOT_RESULT",
          data: resultData,
        });
      } else {
        const isPoisonedOrDrunk =
          isActorDisabledByPoisonOrDrunk(shooter) ||
          shooter.role?.id === "drunk" ||
          shooter.isDrunk;
        const shooterRoleName =
          shooter.role?.id === "drunk" ? "猎手 (实:酒鬼)" : "猎手";
        if (isPoisonedOrDrunk) {
          addLog(
            `${shooterId + 1}号(${shooterRoleName}) 开枪，但由于${shooter.role?.id === "drunk" ? "酒鬼" : shooter.isPoisoned ? "中毒" : "醉酒"}状态，能力失效`
          );
        } else {
          addLog(
            `${shooterId + 1}号(${shooterRoleName}) 开枪，${targetId + 1}号不是恶魔`
          );
        }
        const resultData = {
          type: "SHOOT_RESULT",
          message: "无事发生",
          isDemonDead: false,
          targetId,
          shooterId,
          phaseText,
          detail: `${phaseText}向【${targetId + 1}号】玩家开枪，结果：`,
        };
        setSeats((p: Seat[]) =>
          p.map((s) =>
            s.id === shooterId
              ? {
                  ...s,
                  hasUsedSlayerAbility: true,
                  hasUsedDayAbility: true,
                  dayAbilityResult: resultData,
                }
              : s
          )
        );
        setCurrentModal({
          type: "SHOOT_RESULT",
          data: resultData,
        });
      }
    },
    [
      currentModal,
      seats,
      saveHistory,
      getRegistrationCached,
      addLog,
      setCurrentModal,
      setSeats,
      setWinReason,
      isActorDisabledByPoisonOrDrunk,
      killPlayer,
      gamePhase,
    ]
  );

  return useMemo(
    () => ({
      executePlayer,
      confirmKill,
      submitVotes,
      executeJudgment,
      confirmPoison,
      confirmPoisonEvil,
      startSubsequentNight,
      confirmExecutionResult,
      resolveLunaticRps,
      confirmShootResult,
      handleSlayerTargetSelect,
    }),
    [
      executePlayer,
      confirmKill,
      submitVotes,
      executeJudgment,
      confirmPoison,
      confirmPoisonEvil,
      startSubsequentNight,
      confirmExecutionResult,
      resolveLunaticRps,
      confirmShootResult,
      handleSlayerTargetSelect,
    ]
  );
}
