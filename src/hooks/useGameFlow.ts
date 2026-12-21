/* eslint-disable react-hooks/exhaustive-deps */
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type GamePhase,
  roles as globalRoles,
  type Role,
  type Seat,
} from "../../app/data";
import { gameActions, useGameContext } from "../contexts/GameContext";
import {
  applyBountyHunterEvilConversion,
  isRealBountyHunterSeat,
} from "../utils/bountyHunterSetup";
import { hasPendingCerenovusCheck as hasPendingCerenovusGate } from "../utils/cerenovusGate";
import { applyCharadePermanentDrunk } from "../utils/charadeSetup";
import {
  getRandom,
  hasOpeningDemonOrAtheist,
  isGoodAlignment,
} from "../utils/gameRules";
import { buildLunaticFakeInfo } from "../utils/lunaticFakeInfo";
import { hasPendingMutantMadnessCheck as hasPendingMutantGate } from "../utils/mutantGate";
import { showAlert } from "../utils/nativeDialogShim";
import { isSeatMinionOrDemon, isSeatTraveler } from "../utils/seatAlignment";
import { isSeatAlive } from "../utils/seatAlive";
import { isDuskExpiringEffect } from "../utils/statusExpiry";
import { hasTwilightPhase } from "../utils/travelerDusk";
import { unifiedEventBus } from "../utils/unifiedEventBus";
import { applyXaanDoomPoison } from "../utils/xaanRule";

/**
 * 🔧 跨角色状态时序修复（W8.14.13）：清除"次日黄昏"类临时标记并同步重置布尔。
 *
 * 背景：legacy 路径（executePoisonAction / 水手致醉等）直写 isPoisoned/isDrunk
 * 布尔但不写引擎 statusEffects——若只清 statusDetails/statuses 而布尔残留，
 * 被毒玩家永久中毒（实测：投毒者毒小恶魔 → 小恶魔杀不死人、无法自杀传星 →
 * 平安夜死局）。本函数统一：清标记 + 按残留状态重置 isPoisoned/isDrunk/isProtected。
 */
function cleanseTempStatuses(
  seat: Seat,
  clearExpired: (s: Seat) => Seat
): Seat {
  // 🔴 2026-10-21：必须先剔除非字符串条目再调用 `.includes`。
  //   实测（凶宅魅影 5 人局 seed=91007）：普卡（新引擎主动毒）会把**对象**写进
  //   `statusDetails`（`{type:"poisoned",…}`），此处直接 `st.includes(...)` 抛
  //   `e.includes is not a function` ⇒ 点「进入黄昏处决阶段」弹「操作失败」，
  //   白天永远推进不到夜晚（E2E 记 I6-progress 超时）。
  const filteredStatusDetails = (seat.statusDetails || [])
    .filter((st): st is string => typeof st === "string")
    .filter((st) => {
      if (st.includes("永久中毒") || st.includes("永久")) return true;
      if (st.includes("普卡中毒")) return true;
      return !(
        st.includes("次日黄昏清除") ||
        st.includes("下个黄昏清除") ||
        st.includes("至下个黄昏清除") ||
        st.includes("黄昏清除") || // 🔧 兼容"新引擎中毒（黄昏清除）"等格式
        st.includes("次日黄昏") ||
        st.includes("下个黄昏")
      );
    });

  const filteredStatuses = (seat.statuses || []).filter((status) => {
    const isTempPoisonOrDrunk =
      (status.effect === "Poison" || status.effect === "Drunk") &&
      typeof status.duration === "string" &&
      (status.duration.includes("次日黄昏") ||
        status.duration.includes("下个黄昏") ||
        status.duration.includes("黄昏清除") ||
        status.duration === "Night+Day" ||
        status.duration === "1 Day");
    return !isTempPoisonOrDrunk;
  });

  const cleaned = clearExpired({
    ...seat,
    statusDetails: filteredStatusDetails,
    statuses: filteredStatuses,
  });

  // 基于"过滤后残留状态"同步重置布尔（不依赖 statusEffects——legacy 不写它）
  const hasPoison =
    filteredStatusDetails.some((d) => d.includes("毒") || d.includes("投毒")) ||
    filteredStatuses.some((st) => st.effect === "Poison") ||
    (cleaned.statusEffects ?? []).some(
      (e: any) => e.type === "poisoned" || e.type === "poison"
    );
  const hasDrunk =
    filteredStatusDetails.some((d) => d.includes("醉酒")) ||
    filteredStatuses.some((st) => st.effect === "Drunk") ||
    (cleaned.statusEffects ?? []).some((e: any) => e.type === "drunk");
  const hasProtect =
    filteredStatusDetails.some((d) => d.includes("保护")) ||
    (cleaned.statusEffects ?? []).some((e: any) => e.type === "protected");

  if (!hasPoison) cleaned.isPoisoned = false;
  if (!hasDrunk) cleaned.isDrunk = false;
  if (!hasProtect) {
    cleaned.isProtected = false;
    cleaned.protectedBy = null;
    (cleaned as any).protectedTonight = false;
  }
  return cleaned;
}

/**
 * UseGameFlowResult - 流程控制 Hook 的返回结果
 */
export interface UseGameFlowResult {
  gamePhase: GamePhase;
  nightCount: number;
  timer: number;
  isTimerRunning: boolean;
  handleTimerPause: () => void;
  handleTimerStart: () => void;
  handleTimerReset: () => void;
  setGamePhase: React.Dispatch<React.SetStateAction<GamePhase>>;
  setNightCount: React.Dispatch<React.SetStateAction<number>>;
  setTimer: React.Dispatch<React.SetStateAction<number>>;
  startNight: (isFirstNight: boolean) => void;
  /** 暮色（官方 Dusk）：入夜之前逐个唤醒有行动的旅行者 */
  enterTwilight: () => void;
  enterNightPhase: (target: GamePhase, isFirstNight: boolean) => void;
  enterDayPhase: () => void;
  enterDuskPhase: () => void;
  handleDayEndTransition: (options?: { forceNight?: boolean }) => void;
  handleSwitchScript: () => void;
  handleNewGame: () => void;
  closeNightOrderPreview: () => void;
  confirmNightOrderPreview: () => void;
  proceedToCheckPhase: (seatsToUse: Seat[]) => void;
  handlePreStartNight: () => void;
  handleStartNight: (isFirst: boolean) => void;
  proceedToFirstNight: (roles?: Role[]) => void;
  confirmNightDeathReport: () => void;
  tickTimer: (delta: number) => void;
}

/**
 * useGameFlow - 游戏流程控制 Hook
 * 现已重构为原生使用 GameContext，消除冗余的 Prop Drilling
 */
export function useGameFlow(): UseGameFlowResult {
  const { state, dispatch } = useGameContext();
  const {
    gamePhase,
    nightCount,
    timer,
    mounted,
    seats,
    currentDuskExecution,
    lastDuskExecution,
    selectedScript,
    startTime,
    gameLogs,
    pendingNightQueue,
  } = state;

  // Timer running state
  const [isTimerRunning, setIsTimerRunning] = useState(true);
  // 使用Ref保存最新timer值，避免依赖导致无限循环
  const timerRef = useRef<number>(timer);

  // 同步timer到Ref
  useEffect(() => {
    timerRef.current = timer;
  }, [timer]);

  // 当相位切换时管理计时器
  // 🔧 秒表式计时器（用户需求）：
  //   白天/黄昏/夜晚等游戏阶段切换时，自动清零并从 0 开始计时。
  //   仅非游戏阶段（setup/check/scriptSelection/gameOver/dawnReport 结算页）不自动运行。
  const prevPhaseRef = useRef<GamePhase | null>(null);
  useEffect(() => {
    const phase = state.gamePhase;
    const phaseChanged =
      prevPhaseRef.current !== null && prevPhaseRef.current !== phase;
    prevPhaseRef.current = phase;
    const isGameplayPhase =
      phase === "day" ||
      phase === "dusk" ||
      phase === "night" ||
      phase === "firstNight";

    if (isGameplayPhase) {
      if (phaseChanged) {
        // 仅在真实阶段切换时清零计时器，避免恢复快照时清零已保存状态
        dispatch(gameActions.setTimer(0));
      }
      setIsTimerRunning(true);
    } else {
      // 非游戏阶段：停止计时
      setIsTimerRunning(false);
    }
  }, [dispatch, state.gamePhase]);

  // 计时器逻辑
  useEffect(() => {
    if (!mounted || !isTimerRunning) return;
    const i = setInterval(() => {
      dispatch(gameActions.setTimer(timerRef.current + 1));
    }, 1000);
    return () => clearInterval(i);
  }, [mounted, isTimerRunning, dispatch]);

  const handleTimerPause = useCallback(() => setIsTimerRunning(false), []);
  const handleTimerStart = useCallback(() => setIsTimerRunning(true), []);
  const handleTimerReset = useCallback(() => {
    dispatch(gameActions.setTimer(0));
    setIsTimerRunning(true);
  }, [dispatch]);

  const startNight = useCallback(
    (isFirstNight: boolean) => {
      // 非首夜统一走 startSubsequentNight 完整流程：重新生成夜间队列，
      // 避免沿用首夜残留队列导致洗衣妇/厨师等“仅首夜”角色在后续夜被重复唤醒。
      if (!isFirstNight) {
        // 🌆 暮色闸门：有旅行者需行动时先走暮色阶段（无则直接入夜，行为不变）。
        //    ⚠️ 这里**内联** dispatch 而不是调用 enterTwilight ——
        //    enterTwilight 定义在下方，放进依赖数组会触发 TDZ。
        if (hasTwilightPhase(state.travelers ?? [], false)) {
          dispatch(gameActions.setTwilightStep(0));
          dispatch(gameActions.clearTwilightVoteTargets());
          // 🦴 集骨者祝福失效（官方「直到**下个黄昏**」）
          dispatch(gameActions.clearBoneCollectorBlessing());
          // ☕ 咖啡师效果失效（官方「直至下个黄昏」）
          dispatch(gameActions.clearBaristaEffect());
          dispatch(gameActions.setGamePhase("twilight"));
          return;
        }
        unifiedEventBus.emit("startSubsequentNight", {});
        return;
      }
      dispatch(gameActions.setGamePhase("firstNight"));
    },
    [dispatch, state.travelers]
  );

  /**
   * 暮色（Twilight = 官方 Dusk）：进入"旅行者行动"阶段。
   *
   * ⚠️ 本仓库 `dusk` 是**白天提名阶段**，官方 Dusk 在**入夜之前**，
   *    两者不可混用 ⇒ 独立 `twilight` 阶段。
   * 步骤由 `buildTwilightSteps(travelers, isFirstNight)` 在 UI 侧即时推导，
   * 这里只把游标归零并切阶段。
   */
  const enterTwilight = useCallback(() => {
    dispatch(gameActions.setTwilightStep(0));
    // ⚠️ 必须清零上一夜的官员/窃贼目标：否则本夜取消发动时，
    //    白天投票仍会被残留目标错误加成/扣减。
    dispatch(gameActions.clearTwilightVoteTargets());
    // 🦴 集骨者祝福失效（官方「重新获得能力**直到下个黄昏**」）
    dispatch(gameActions.clearBoneCollectorBlessing());
    // ☕ 咖啡师效果失效（官方「**直至下个黄昏**」）
    dispatch(gameActions.clearBaristaEffect());
    dispatch(gameActions.setGamePhase("twilight"));
    dispatch(
      gameActions.addLog({
        day: nightCount,
        phase: "dusk",
        message: "🌆 进入暮色（旅行者行动）",
      })
    );
  }, [dispatch, nightCount]);

  const enterNightPhase = useCallback(
    (target: GamePhase, isFirstNight: boolean) => {
      // 🔧 每个新夜晚开始时清空 deadThisNight，否则死亡报告会跨夜累积
      //    （"昨晚X号、Y号"重复出现），且送葬者等依赖 deadThisNight 的
      //    功能读取到的是历史累积数据。
      dispatch(gameActions.updateState({ deadThisNight: [] }));
      if (!isFirstNight) {
        // 非首夜同样统一走 startSubsequentNight，保证队列实时重建。
        unifiedEventBus.emit("startSubsequentNight", {});
        return;
      }
      dispatch(gameActions.setGamePhase(target));
    },
    [dispatch]
  );

  const enterDayPhase = useCallback(() => {
    // 每个新白天开始时，重置“今日是否已处决”标记，
    // 否则该标记会一直为 true，导致后续每天直接跳过黄昏/处决阶段，游戏无法结束。
    dispatch(gameActions.updateState({ hasExecutedThisDay: false }));
    // 🔧 每个新白天同时重置今日被处决玩家 ID（todayExecutedId），
    // 否则一旦某天处决过，executeJudgment 会永远判定“今天已经有过处决”，
    // 导致后续所有白天都无法再处决，游戏永远无法推进/结束。
    dispatch(gameActions.updateState({ todayExecutedId: null }));
    // 🪑 女舍监换座额度按**白天**重置（官方「每个白天至多三对」）
    dispatch(gameActions.clearMatronSwaps());
    // 首个夜晚一旦结束，首夜信息类角色不再参与后续任何夜晚，
    // 即使后续夜序被重置为“首夜”也不重复唤醒。
    if (nightCount === 1) {
      dispatch(gameActions.updateState({ hasCompletedFirstNight: true }));
    }
    // 复盘时间线：记录进入白天的阶段日志。
    dispatch(
      gameActions.addLog({
        day: nightCount,
        phase: "day",
        message: `☀️ 进入第 ${nightCount} 天`,
      })
    );
    // 🔧 每天重置造谣者声明状态（造谣者每天可公开声明一次）
    const initialCerenovusTarget = state.cerenovusTarget;
    let nextCerenovusTarget = null;
    let targetDied = false;

    if (initialCerenovusTarget) {
      const targetSeat = seats.find(
        (s) => s.id === initialCerenovusTarget.targetId
      );
      const isTargetDead = Boolean(
        targetSeat?.isDead ||
          (state.deadThisNight &&
            state.deadThisNight.includes(initialCerenovusTarget.targetId))
      );
      if (isTargetDead) {
        targetDied = true;
        dispatch(
          gameActions.addLog({
            day: nightCount,
            phase: "day",
            message: `⚠️ 洗脑师指定目标【${initialCerenovusTarget.targetId + 1}号】昨夜已死亡，洗脑师白天技能【疯狂洗脑】不生效。`,
          })
        );
      } else {
        nextCerenovusTarget = {
          ...initialCerenovusTarget,
          checkedToday: false,
        };
      }
    }

    dispatch(
      gameActions.updateState({
        gossipStatementToday: "",
        gossipTrueTonight: false,
        gossipSourceSeatId: null,
        fearmongerNominated: false,
        yaggababbleSpokenCountToday: 0,
        cerenovusTarget: nextCerenovusTarget,
      })
    );

    // 更新座位状态：
    // 1. 若洗脑目标死亡，清除其身上疯狂标记
    // 2. 重置存活洗脑师白天技能使用标记（若目标死亡则直接置为 hasUsedDayAbility: true，避免再次提示）
    const updatedSeats = seats.map((s) => {
      let seatModified: Seat =
        s.executedToday || s.executedRoleSnapshot
          ? {
              ...s,
              executedToday: undefined,
              executedRoleSnapshot: undefined,
            }
          : s;
      if (
        targetDied &&
        initialCerenovusTarget &&
        s.id === initialCerenovusTarget.targetId
      ) {
        const cleanedDetails = (s.statusDetails || []).filter(
          (d) => !d.startsWith("洗脑") && !d.includes("疯狂")
        );
        seatModified = {
          ...seatModified,
          isMad: false,
          cerenovusMadnessRole: undefined,
          statusDetails: cleanedDetails,
        };
      }
      if (s.role?.id === "cerenovus") {
        /**
         * ⚠️ 夜晚行动会经 `markAbilityUsed` 往 statusDetails 写
         *   `${roleId} 一次性能力已用`。洗脑师的「疯狂洗脑」是**每个白天**的
         *   判定入口（`day.maxUses = 1` 是每天一次，不是每局一次），
         *   若不清掉这条夜晚标记，控制台会把入口渲染成「已使用」
         *   ⇒ 说书人无法点开判定 ⇒ 门禁永远无法解除、白天进不了黄昏。
         */
        const cleanedDetails = (seatModified.statusDetails || []).filter(
          (d) => typeof d !== "string" || !d.includes("cerenovus 一次性能力已用")
        );
        seatModified = {
          ...seatModified,
          hasUsedDayAbility: targetDied ? true : false,
          statusDetails: cleanedDetails,
        };
      }
      // 畸形秀演员：与洗脑师同构 —— 每个白天可重新进行一次【疯狂仲裁】。
      // （2026-09-14：官方为"说书人独立裁定"，因此每天复位仲裁标记与日间使用标记。）
      // ⚠️ 含酒鬼/提线木偶伪装成畸形秀演员的情形（effectiveRole === mutant）。
      if (
        s.role?.id === "mutant" ||
        (s.role?.id === "drunk" && s.charadeRole?.id === "mutant") ||
        (s.role?.id === "marionette" && s.charadeRole?.id === "mutant")
      ) {
        seatModified = {
          ...seatModified,
          hasUsedDayAbility: false,
          mutantMadnessCheckedToday: false,
        };
      }
      // 博学者 / 异教领袖：每天白天可使用一次技能，新白天重置使用标记
      if (
        s.role?.id === "savant" ||
        s.role?.id === "savant_mr" ||
        (s.role?.id === "drunk" && s.charadeRole?.id === "savant")
      ) {
        seatModified = {
          ...seatModified,
          hasUsedDayAbility: false,
          dayAbilityResult: undefined,
        };
      }
      if (
        s.role?.id === "cult_leader" ||
        ((s.role?.id === "drunk" || s.role?.id === "marionette") &&
          s.charadeRole?.id === "cult_leader")
      ) {
        const cleanedDetails = (seatModified.statusDetails || []).filter(
          (d) =>
            typeof d !== "string" || !d.includes("cult_leader 一次性能力已用")
        );
        seatModified = {
          ...seatModified,
          hasUsedDayAbility: false,
          statusDetails: cleanedDetails,
        };
      }
      // 戏法师：官方「每个白天」可公开猜测一次 ⇒ 新白天复位当日使用标记
      if (
        s.role?.id === "conjurer" ||
        ((s.role?.id === "drunk" || s.role?.id === "marionette") &&
          s.charadeRole?.id === "conjurer")
      ) {
        const cleanedDetails = (seatModified.statusDetails || []).filter(
          (d) =>
            typeof d !== "string" || !d.includes("conjurer 一次性能力已用")
        );
        seatModified = {
          ...seatModified,
          hasUsedDayAbility: false,
          dayAbilityResult: undefined,
          statusDetails: cleanedDetails,
        };
      }
      return seatModified;
    });

    dispatch(gameActions.setSeats(updatedSeats));
    const extraUpdates: any = { gamePhase: "day" };
    if (state.poppyGrowerDead === true) {
      extraUpdates.poppyGrowerDead = false;
      extraUpdates.poppyGrowerRecognized = true;
    }
    dispatch(gameActions.updateState(extraUpdates));
    dispatch(gameActions.saveHistory({ gamePhase: "day" }));
  }, [
    dispatch,
    nightCount,
    state.cerenovusTarget,
    state.deadThisNight,
    state.poppyGrowerDead,
    seats,
  ]);

  const confirmNightDeathReport = useCallback(() => {
    enterDayPhase();
    dispatch(gameActions.updateState({ currentModal: null }));
  }, [enterDayPhase, dispatch]);

  /**
   * 清除「已过期」的引擎状态效果（statusEffects 中带 expiresAtNight / expiresAtDusk，
   * 或带数字 duration 的效果），并同步重置对应的遗留布尔字段
   * （isPoisoned/isProtected/isDrunk）。
   *
   * 过期模型：
   * - expiresAtNight / expiresAtDusk：视为 1 个黄昏后过期（投毒者/僧侣/旅店老板等）
   * - duration 为数字 N：每次黄昏递减 1，减到 0 才移除（侍臣醉酒 3 晚等）
   * 幂等：无过期效果时原样返回。
   */
  const clearExpiredNightEffects = useCallback((seat: Seat): Seat => {
    const effects: any[] = seat.statusEffects ?? [];
    // P0-2：统一过期协议（含 "黄昏" / "until_dusk" / "下个黄昏" 等字面量），
    // 判据唯一来源 utils/statusExpiry，禁止各能力各写一套清理。
    const hasExpiry = (e: any) => isDuskExpiringEffect(e);
    const expiring = effects.filter(hasExpiry);
    if (expiring.length === 0) return seat;

    // 递减 duration；支持 drunkUntilNight 绝对夜数到期
    const processed = expiring.map((e: any) => {
      let dur = typeof e.duration === "number" ? e.duration - 1 : 0;
      if (
        typeof e.drunkUntilNight === "number" &&
        nightCount >= e.drunkUntilNight
      ) {
        dur = 0;
      }
      return {
        ...e,
        duration: dur,
      };
    });
    const kept = [
      ...effects.filter((e) => !hasExpiry(e)),
      ...processed.filter((e) => e.duration > 0),
    ];
    const removed = processed.filter((e) => e.duration <= 0);

    const next: Seat = { ...seat, statusEffects: kept };

    // 🛡️ 自愈机制：基于 kept 中残留效果状态动态重置布尔，杜绝洗白其他合法效果
    if (removed.some((e: any) => e.type === "protected")) {
      next.isProtected = kept.some((e: any) => e.type === "protected");
      if (!next.isProtected) {
        next.protectedBy = null;
        (next as any).protectedTonight = false;
      }
    }
    if (removed.some((e: any) => e.type === "poisoned")) {
      next.isPoisoned = kept.some((e: any) => e.type === "poisoned");
    }
    if (removed.some((e: any) => e.type === "drunk")) {
      next.isDrunk =
        seat.role?.id === "drunk" ||
        seat.role?.id === "marionette" ||
        kept.some((e: any) => e.type === "drunk");
    }
    return next;
  }, [nightCount]);

  const enterDuskPhase = useCallback(() => {
    // 保存历史 (这里需要实现 saveHistory 的 Action，目前先用 updateState 模拟)
    // dispatch(gameActions.saveHistory());

    // 进入新黄昏时保存处决记录供送葬者读取
    dispatch(gameActions.setDuskExecution(currentDuskExecution ?? null, null));

    // 每个新黄昏开始时，重置“白天有外来者死亡”标记
    dispatch(gameActions.setOutsiderDiedToday(false));

    // 清除临时状态（含布尔同步重置：投毒/致醉标记清除后 isPoisoned/isDrunk 必须复位）
    const cleanedSeats = seats.map((s) =>
      cleanseTempStatuses(s, clearExpiredNightEffects)
    );

    dispatch(gameActions.setSeats(cleanedSeats));
    dispatch(gameActions.setGamePhase("dusk"));
    dispatch(
      gameActions.setNominationRecords({
        nominators: new Set(),
        nominees: new Set(),
      })
    );
    dispatch(
      gameActions.updateState({
        nominationMap: {},
        votedThisRound: [],
        fearmongerNominated: false,
      })
    );
    dispatch(gameActions.setModal(null));
    dispatch(
      gameActions.saveHistory({ gamePhase: "dusk", seats: cleanedSeats })
    );
  }, [currentDuskExecution, seats, dispatch, clearExpiredNightEffects]);

  const handleDayEndTransition = useCallback(
    (options?: { forceNight?: boolean }) => {
      // 根据官方血染钟楼规则：白天处决后立即进入夜晚
      // 每天最多1次正常处决，处决后不进行额外的提名和投票

      // 检查今日是否已有处决或强制入夜
      const hasExecutedToday = Boolean(
        options?.forceNight || state.hasExecutedThisDay
      );

      // 检查洗脑师白天技能【疯狂洗脑】是否尚未发动
      const activeCerenovusTarget = state.cerenovusTarget;
      const hasPendingCerenovusCheck = hasPendingCerenovusGate(
        seats,
        activeCerenovusTarget
      );

      // 检查畸形秀演员白天技能【疯狂仲裁】是否尚未发动（2026-09-14 新增，与洗脑师同构）
      const hasPendingMutantCheck = hasPendingMutantGate(seats);

      if (!hasExecutedToday && hasPendingCerenovusCheck) {
        showAlert(
          "洗脑师的白天技能【疯狂洗脑】尚未发动，必须先发动并完成判定后才能进入黄昏！"
        );
        return;
      }

      if (!hasExecutedToday && hasPendingMutantCheck) {
        showAlert(
          "畸形秀演员的白天技能【疯狂仲裁】尚未发动，必须先由说书人裁定并完成判定后才能进入黄昏！"
        );
        return;
      }

      /**
       * ⚠️ 涡流「无人被处决 ⇒ 邪恶获胜」**不在这一步判**：
       *   本仓库的 `dusk` 才是白天提名/投票/处决阶段，进入黄昏时当然还没处决；
       *   在此判胜会让每局涡流游戏在**提名前**就终局（提名为死代码）。
       *   官方口径的收口点是「黄昏 → 入夜」：见 `useGameController` 里
       *   `startSubsequentNight` 监听器（c403910 确立的唯一收口）。
       */
      if (hasExecutedToday) {
        // 今日已有处决，直接进入夜晚
        console.log("[handleDayEndTransition] 今日已有处决，直接进入夜晚");
        // 🔧 处决后直接入夜会跳过 enterDuskPhase，这里先清除黄昏过期的引擎状态，
        // 避免中毒/保护残留到下一夜（投毒者/僧侣等能力需要每晚重新生效）。
        // W8.14.13：同样用 cleanseTempStatuses（清 statusDetails/statuses + 布尔复位）
        const expiredCleared = seats.map((s) =>
          cleanseTempStatuses(s, clearExpiredNightEffects)
        );
        dispatch(gameActions.setSeats(expiredCleared));
        // P0-4：跳过黄昏直接入夜时清除残留模态框，避免阻塞夜间推进按钮
        dispatch(gameActions.setModal(null));
        startNight(false); // 进入夜晚（非首夜）
      } else {
        // 今日尚无处决，进入黄昏（可以进行提名和投票）
        console.log("[handleDayEndTransition] 今日尚无处决，进入黄昏");
        enterDuskPhase();
      }
    },
    [
      enterDuskPhase,
      startNight,
      state.hasExecutedThisDay,
      state.cerenovusTarget,
      state.winResult,
      state.mastermindFinalDay,
      nightCount,
      seats,
      dispatch,
      clearExpiredNightEffects,
    ]
  );

  const handleSwitchScript = useCallback(() => {
    // 结束当前游戏并重置
    dispatch(gameActions.updateState({ showIntroLoading: true }));
    dispatch(gameActions.setGamePhase("scriptSelection"));
    dispatch(
      gameActions.updateState({
        selectedScript: null,
        nightCount: 1,
        executedPlayerId: null,
        todayExecutedId: null,
        hasExecutedThisDay: false,
        hasCompletedFirstNight: false,
        lastDuskExecution: null,
        currentDuskExecution: null,
        wakeQueueIds: [],
        currentWakeIndex: 0,
        selectedActionTargets: [],
        winResult: null,
        deadThisNight: [],
        pukkaPoisonQueue: [],
        selectedRole: null,
        inspectionResult: null,
        currentHint: { isPoisoned: false, guide: "", speak: "" },
        timer: 0,
        startTime: null,
        history: [],
        winReason: null,
        evilTwinPair: null,
        cerenovusTarget: null,
        witchCursedId: null,
        witchActive: false,
        nominationRecords: { nominators: new Set(), nominees: new Set() },
        nominationMap: {},
        votedThisRound: [],
        outsiderDiedToday: false,
        poppyGrowerDead: false,
        poppyGrowerRecognized: false,
        goodExecutionsCount: 0,
        fearmongerTargetId: null,
        fearmongerNominated: false,
        storytellerExecuted: false,
        godfatherAdjustment: 0,
        balloonistAdjustment: 0,
        fangGuConverted: false,
        goonDrunkedThisNight: false,
        poChargeState: {},
        jugglerGuesses: {},
        usedAbilities: {},
        usedDailyAbilities: {},
        gossipStatementToday: undefined,
        gossipTrueTonight: false,
        gossipSourceSeatId: undefined,
        lilMonstaHolder: null,
        yaggababblePhrase: "",
        yaggababbleSpokenCountToday: 0,
        mastermindFinalDay: null,
        activeFabled: [],
        travelers: [null, null, null, null],
        gameLogs: [],
      } as any)
    );

    // 重置座位
    dispatch(
      gameActions.setSeats(
        Array.from({ length: 15 }, (_, i) => ({
          id: i,
          role: null,
          charadeRole: null,
          isDead: false,
          isDrunk: false,
          isPoisoned: false,
          isProtected: false,
          protectedBy: null,
          protectedTonight: false,
          isRedHerring: false,
          isFortuneTellerRedHerring: false,
          isSentenced: false,
          masterId: null,
          hasUsedSlayerAbility: false,
          hasUsedVirginAbility: false,
          hasBeenNominated: false,
          isDemonSuccessor: false,
          hasAbilityEvenDead: false,
          statusDetails: [],
          statuses: [],
          grandchildId: null,
          isGrandchild: false,
          zombuulLives: 1,
        })) as any
      )
    );
  }, [dispatch]);

  const handleNewGame = useCallback(() => {
    handleSwitchScript(); // 对于简化版，行为一致
  }, [handleSwitchScript]);

  const proceedToCheckPhase = useCallback(
    (seatsToUse: Seat[]) => {
      const active = seatsToUse.filter((s) => s.role);
      if (active.length < 5) {
        showAlert(
          `当前仅有 ${active.length} 名玩家落座角色（官方规则最少需 5 人才能开局）。请先在圆桌上为至少 5 名玩家分配角色。`
        );
        return;
      }
      const hasDemonOrAtheist = hasOpeningDemonOrAtheist(active);
      if (!hasDemonOrAtheist) {
        showAlert(
          "当前阵容尚未分配恶魔（或军团）角色，无法开始游戏。请至少分配一名恶魔。"
        );
        return;
      }
      const processedSeats = active.map((seat) => {
        let nextDisplayRole = seat.displayRole || seat.role;
        // 处理酒鬼、提线木偶和疯子的初始显示
        if (seat.role?.id === "drunk" || seat.role?.id === "marionette") {
          nextDisplayRole = seat.charadeRole || nextDisplayRole;
        } else if (seat.role?.id === "lunatic") {
          nextDisplayRole = seat.apparentDemonRole || nextDisplayRole;
        }
        return { ...seat, displayRole: nextDisplayRole };
      });

      // 📋 开局落座记录（2026-09-24 用户要求：对局复盘要从落座开始详细记录）。
      //   写在 proceedToCheckPhase（开局唯一咽喉，快速开局/手动落座都走这里），
      //   特殊设置（赏金猎人转邪 / 红罗剎 / 伪装身份）各有自己的日志在后面。
      dispatch(
        gameActions.addLog({
          day: 0,
          phase: "setup",
          message: `🎬 开局落座完成：${active.length} 人局，剧本【${selectedScript?.name ?? "自定义"}】`,
        })
      );
      processedSeats.forEach((s) => {
        // ⚠️ 阵营标签必须走 seatAlignment（护栏：禁内联 role.type 裸判断）。
        //   落座时点在赏金猎人转邪**之前** ⇒ 这里显示的是**发牌牌面**阵营，
        //   转邪/阵营调整各有专属日志随后写入。
        const teamTag = isSeatMinionOrDemon(s)
          ? "😈 邪恶"
          : isSeatTraveler(s)
            ? "🧳 旅行者"
            : "😇 善良";
        dispatch(
          gameActions.addLog({
            day: 0,
            phase: "setup",
            message: `【落座】${s.id + 1}号 = 【${s.role?.name}】（${teamTag}）`,
          })
        );
      });

      const compact = processedSeats.map((s, i) => ({ ...s, id: i }));
      const withRed = [...compact];

      // 1. 赏金猎人开局转邪恶镇民分配（必须先于红罗刹分配，确立阵营归属）
      //    逻辑抽到 src/utils/bountyHunterSetup.ts（纯函数 + 官方依据 + 桌规裁定都在那里），
      //    这里只负责把结果写回座位数组并记日志。
      const bhResult = applyBountyHunterEvilConversion(withRed);
      if (bhResult.convertedSeatId !== null) {
        const idx = withRed.findIndex((s) => s.id === bhResult.convertedSeatId);
        if (idx !== -1) {
          withRed[idx] = bhResult.seats[idx];
          const bhIdx = withRed.findIndex((s) => isRealBountyHunterSeat(s));
          if (bhIdx !== -1) withRed[bhIdx] = bhResult.seats[bhIdx];
          const t = withRed[idx];
          dispatch(
            gameActions.addLog({
              day: 0,
              phase: "setup",
              message: `赏金猎人在场：${t.id + 1}号【${t.role?.name}】转变为邪恶阵营`,
            })
          );
        }
      }

      // 2. 占卜师红罗剎分配（官方规则：必须是一名真正的善良玩家，邪恶玩家绝不能是红罗刹）
      const ftIndex = withRed.findIndex((s) => s.role?.id === "fortune_teller");
      if (ftIndex !== -1 && !withRed.some((s) => s.isRedHerring)) {
        const goodCandidates = withRed.filter(
          (s) =>
            ["townsfolk", "outsider"].includes(s.role?.type || "") &&
            !s.isEvilConverted &&
            (s as any).alignment !== "evil" &&
            isGoodAlignment(s)
        );
        if (goodCandidates.length > 0) {
          const t = getRandom(goodCandidates);
          if (t) {
            withRed[t.id].isRedHerring = true;
            withRed[t.id].isFortuneTellerRedHerring = true;
            withRed[t.id].statusDetails = [
              ...(withRed[t.id].statusDetails || []),
              "天敌红罗剎",
            ];
            dispatch(
              gameActions.addLog({
                day: 0,
                phase: "setup",
                message: `天敌红罗剎分配${t.id + 1}号：${withRed[t.id].role?.name}`,
              })
            );
          }
        }
      }

      // 3. 👥 镜像双子对立双子开局分配（官方规则：初始设置时，在一名善良玩家的角色标记旁放置“对立双子”提示标记）
      const etIndex = withRed.findIndex((s) => s.role?.id === "evil_twin");
      let initialEvilTwinPair: {
        evilId: number;
        goodId: number;
        evilSeatId: number;
        goodSeatId: number;
      } | null = null;
      if (etIndex !== -1 && !withRed.some((s) => s.isGoodTwin)) {
        const goodCandidates = withRed.filter(
          (s) =>
            s.id !== etIndex &&
            ["townsfolk", "outsider"].includes(s.role?.type || "") &&
            !s.isEvilConverted &&
            (s as any).alignment !== "evil" &&
            isGoodAlignment(s)
        );
        if (goodCandidates.length > 0) {
          const t = getRandom(goodCandidates);
          if (t) {
            withRed[t.id].isGoodTwin = true;
            withRed[t.id].statusDetails = [
              ...(withRed[t.id].statusDetails || []),
              "对立双子",
            ];
            initialEvilTwinPair = {
              evilId: etIndex,
              goodId: t.id,
              evilSeatId: etIndex,
              goodSeatId: t.id,
            };
            dispatch(
              gameActions.addLog({
                day: 0,
                phase: "setup",
                message: `👥 镜像双子开局绑定：${etIndex + 1}号【镜像双子】与 ${t.id + 1}号【${withRed[t.id].role?.name}】对立绑定`,
              })
            );
          }
        }
      }

      // 4. 👵 祖母孙子开局绑定（官方规则：在为首个夜晚进行准备时，通过将“孙子”提示标记放置到任意一个善良角色的角色标记旁来选择一名“孙子”）
      const gmIndex = withRed.findIndex((s) => s.role?.id === "grandmother");
      if (gmIndex !== -1 && withRed[gmIndex].grandchildId == null) {
        const goodCandidates = withRed.filter(
          (s) =>
            s.id !== gmIndex &&
            ["townsfolk", "outsider"].includes(s.role?.type || "") &&
            !s.isEvilConverted &&
            (s as any).alignment !== "evil" &&
            isGoodAlignment(s)
        );
        if (goodCandidates.length > 0) {
          const t = getRandom(goodCandidates);
          if (t) {
            withRed[gmIndex].grandchildId = t.id;
            withRed[t.id].isGrandchild = true;
            withRed[t.id].statusDetails = [
              ...(withRed[t.id].statusDetails || []),
              "祖母的孙子",
            ];
            dispatch(
              gameActions.addLog({
                day: 0,
                phase: "setup",
                message: `👵 祖母开局绑定：${gmIndex + 1}号【祖母】的孙子是 ${t.id + 1}号【${withRed[t.id].role?.name}】`,
              })
            );
          }
        }
      }

      // 🎭 提线木偶、酒鬼、疯子伪装身份强制补齐与设定
      const inPlayIds = new Set(withRed.map((s) => s.role?.id).filter(Boolean));
      const takenCharadeIds = new Set(
        withRed
          .map((s) => s.charadeRole?.id || s.apparentDemonRole?.id)
          .filter(Boolean) as string[]
      );

      const scriptRoleIds = new Set(selectedScript?.roleIds || []);
      const scriptRoles = globalRoles.filter((r) =>
        scriptRoleIds.size > 0 ? scriptRoleIds.has(r.id) : true
      );

      withRed.forEach((seat) => {
        if (
          (seat.role?.id === "drunk" || seat.role?.id === "marionette") &&
          !seat.charadeRole
        ) {
          const availableTownsfolk = scriptRoles.filter(
            (r) =>
              r.type === "townsfolk" &&
              !inPlayIds.has(r.id) &&
              !takenCharadeIds.has(r.id)
          );
          const pool =
            availableTownsfolk.length > 0
              ? availableTownsfolk
              : scriptRoles.filter((r) => r.type === "townsfolk");
          if (pool.length > 0) {
            const fake = getRandom(pool);
            if (fake) {
              takenCharadeIds.add(fake.id);
              seat.charadeRole = fake;
              seat.displayRole = fake;
              const roleTitle =
                seat.role.id === "marionette" ? "提线木偶" : "酒鬼";
              dispatch(
                gameActions.addLog({
                  day: 0,
                  phase: "setup",
                  message: `伪装身份设定：${seat.id + 1}号【${roleTitle}】以为自己是【${fake.name}】`,
                })
              );
            }
          }
        } else if (seat.role?.id === "lunatic" && !seat.apparentDemonRole) {
          const availableDemons = scriptRoles.filter(
            (r) =>
              r.type === "demon" &&
              !inPlayIds.has(r.id) &&
              !takenCharadeIds.has(r.id)
          );
          const pool =
            availableDemons.length > 0
              ? availableDemons
              : scriptRoles.filter((r) => r.type === "demon");
          if (pool.length > 0) {
            const fakeDemon = getRandom(pool);
            if (fakeDemon) {
              takenCharadeIds.add(fakeDemon.id);
              seat.apparentDemonRole = fakeDemon;
              seat.displayRole = fakeDemon;
              dispatch(
                gameActions.addLog({
                  day: 0,
                  phase: "setup",
                  message: `伪装身份设定：${seat.id + 1}号【疯子】以为自己是【${fakeDemon.name}】`,
                })
              );
            }
          }
        }
      });

      // 🍺 酒鬼 / 提线木偶：伪装身份必须与「永久醉酒」**同时**落地。
      //   官方：其以为的镇民角色能力不生效、说书人对信息类能力给错误信息。
      //   ⚠️ 历史缺陷（用户实测）：只写 charadeRole/displayRole 而不写 drunk 效果时，
      //   `abilityPriorityMiddleware` 会判 abilityEffective=true → 赏金猎人之类**泄漏真值**。
      //   （drunk.ability / marionette.ability 里的写入跑不到 —— 生产按伪装角色调度能力。）
      const withCharade = applyCharadePermanentDrunk(withRed);

      dispatch(gameActions.setSeats(withCharade));
      const extraStateUpdates: any = {
        initialSeats: JSON.parse(JSON.stringify(withCharade)),
      };
      if (initialEvilTwinPair) {
        extraStateUpdates.evilTwinPair = initialEvilTwinPair;
      }
      dispatch(gameActions.updateState(extraStateUpdates));
      dispatch(gameActions.setGamePhase("check"));
      dispatch(
        gameActions.saveHistory({
          seats: withCharade,
          initialSeats: JSON.parse(JSON.stringify(withCharade)),
          gamePhase: "check",
          ...(initialEvilTwinPair ? { evilTwinPair: initialEvilTwinPair } : {}),
        })
      );
    },
    [dispatch, selectedScript]
  );

  const handlePreStartNight = useCallback(() => {
    proceedToCheckPhase(seats);
  }, [seats, proceedToCheckPhase]);

  const closeNightOrderPreview = useCallback(() => {
    dispatch(gameActions.setModal(null));
    dispatch(
      gameActions.updateState({
        pendingNightQueue: null,
      })
    );
  }, [dispatch]);

  const confirmNightOrderPreview = useCallback(() => {
    // 🛡️ Guard: If already in night phase, do NOT regenerate queue
    if (gamePhase === "firstNight" || gamePhase === "night") {
      console.warn(
        `[confirmNightOrderPreview] Already in ${gamePhase}, ignoring request.`
      );
      return;
    }

    // 如果队列不存在，说明预览模态框没有正确弹出，直接派发事件重新生成队列
    if (!pendingNightQueue || pendingNightQueue.length === 0) {
      console.warn(
        "[confirmNightOrderPreview] pendingNightQueue为空，重新触发首夜队列生成"
      );
      unifiedEventBus.emit("startFirstNight", {});
      return;
    }

    // 转换并启动夜晚
    const wakeIds = pendingNightQueue.map((s) => s.id);
    const xaanFirstNight = applyXaanDoomPoison(
      seats,
      state.initialSeats,
      1
    );
    if (xaanFirstNight.resolution.triggered) {
      dispatch(gameActions.setSeats(xaanFirstNight.seats));
    }
    console.log("[confirmNightOrderPreview] Setting wakeQueueIds:", wakeIds);
    console.log("[confirmNightOrderPreview] Setting gamePhase: firstNight");

    // 首先设置队列和索引（同时同步 nightActionQueue 和 wakeQueueIds）
    dispatch(
      gameActions.updateState({
        wakeQueueIds: wakeIds,
        currentWakeIndex: 0,
        selectedActionTargets: [],
        inspectionResult: null,
      })
    );
    // 同步设置 nightActionQueue，确保新老系统一致
    dispatch(gameActions.setNightActionQueue(pendingNightQueue));

    // 然后设置游戏阶段
    dispatch(gameActions.setGamePhase("firstNight"));
    // 复盘时间线：记录首夜开始。
    dispatch(
      gameActions.addLog({
        day: 1,
        phase: "firstNight",
        message: "🌙 进入首夜",
      })
    );

    // 清除模态框和待处理队列
    dispatch(gameActions.setModal(null));
    dispatch(gameActions.updateState({ pendingNightQueue: null }));
    dispatch(
      gameActions.saveHistory({
        gamePhase: "firstNight",
        wakeQueueIds: wakeIds,
        currentWakeIndex: 0,
        nightActionQueue: pendingNightQueue,
        selectedActionTargets: [],
      })
    );

    console.log(
      "[confirmNightOrderPreview] ✅ Night started with queue:",
      wakeIds
    );
  }, [pendingNightQueue, dispatch, gamePhase, seats, state.initialSeats]);

  /**
   * 入夜核心（**唯一**发射点，避免两条路径分叉）。
   * ⚠️ 首夜必须 emit startFirstNight，否则只切 phase 会缺夜间队列
   *    （小恶魔等恶魔不被唤醒）。
   */
  const startNightCore = useCallback(
    (isFirst: boolean) => {
      if (isFirst) {
        dispatch(gameActions.setGamePhase("firstNight"));
        unifiedEventBus.emit("startFirstNight", {});
        return;
      }
      unifiedEventBus.emit("startSubsequentNight", {});
    },
    [dispatch]
  );

  const handleStartNight = useCallback(
    (isFirst: boolean) => {
      // 🌆 暮色（官方 Dusk）：入夜之前先逐个唤醒有行动的旅行者。
      //    无旅行者需要行动时不插入空阶段，直接入夜（行为与修复前一致）。
      if (hasTwilightPhase(state.travelers ?? [], isFirst)) {
        enterTwilight();
        return;
      }
      startNightCore(isFirst);
    },
    [startNightCore, enterTwilight, state.travelers]
  );

  // 使用 ref 存储 proceedToFirstNight 以便在模态框回调中重新调用
  const proceedToFirstNightRef = useRef<typeof proceedToFirstNight>(() => {});

  const proceedToFirstNight = useCallback(
    (_rolesToUse?: Role[]) => {
      // 🛡️ Guard: If already in night phase, do NOT regenerate queue
      if (gamePhase === "firstNight" || gamePhase === "night") {
        console.warn(
          `[proceedToFirstNight] Already in ${gamePhase}, ignoring request.`
        );
        return;
      }

      // 🛡️ 校验落座人数（至少 5 人）
      const seatedSeats = seats.filter((s) => !!s.role);
      if (seatedSeats.length < 5) {
        showAlert(
          `当前落座玩家仅有 ${seatedSeats.length} 人（官方规则最少需 5 人才能开局），请先完成角色分配后再开始首夜。`
        );
        return;
      }

      // 🛡️ 校验必须包含恶魔（无神论者在场时允许无恶魔开局）
      const hasDemonOrAtheist = seats.some(
        (s) =>
          s.role?.type === "demon" ||
          s.role?.id === "legion" ||
          s.role?.id === "atheist"
      );
      if (!hasDemonOrAtheist) {
        showAlert(
          "当前阵容尚未分配恶魔（或军团）角色，无法开始首夜。请至少分配一名恶魔。"
        );
        return;
      }

      // 🧹 新局开始：清理上一局残留的「本局临时状态」，避免跨局污染。
      // 典型症状：上一局的洗脑师目标残留后，本局白天会一直误判为「需先完成疯狂洗脑」而无法进入黄昏。
      dispatch(
        gameActions.updateState({
          cerenovusTarget: null,
          witchCursedId: null,
          witchActive: false,
          ...(seats.some((s) => (s as any).isGoodTwin === true)
            ? {}
            : { evilTwinPair: null }),
          jugglerGuesses: {},
          todayDemonVoted: false,
          todayMinionNominated: false,
          todayExecutedId: null,
          deadThisNight: [],
          voteRecords: [],
          nominationMap: {},
          outsiderDiedToday: false,
          fangGuConverted: false,
          goonDrunkedThisNight: false,
          poChargeState: {},
          pukkaPoisonQueue: [],
          gossipStatementToday: undefined,
          gossipTrueTonight: false,
          gossipSourceSeatId: undefined,
          lilMonstaHolder: null,
          yaggababblePhrase: "",
          yaggababbleSpokenCountToday: 0,
          // 新局清理特殊判胜计数/配比修正，避免上一局残留影响本局
          poppyGrowerDead: false,
          poppyGrowerRecognized: false,
          goodExecutionsCount: 0,
          fearmongerTargetId: null,
          fearmongerNominated: false,
          storytellerExecuted: false,
          godfatherAdjustment: 0,
          balloonistAdjustment: 0,
        })
      );

      // 酒鬼/提线木偶伪装身份检查 - 弹出模态框引导设置
      const missingCharadeSeat = seats.find(
        (s) =>
          (s.role?.id === "drunk" || s.role?.id === "marionette") &&
          !s.charadeRole
      );
      if (missingCharadeSeat) {
        console.warn(
          `[proceedToFirstNight] ${missingCharadeSeat.role?.name || "角色"} ${missingCharadeSeat.id + 1} 未设置伪装身份，弹出设置窗口`
        );
        const seatedRoleIds = new Set(
          seats.map((s) => s.role?.id).filter(Boolean)
        );
        const otherCharadeIds = new Set(
          seats
            .filter((s) => s.id !== missingCharadeSeat.id && s.charadeRole?.id)
            .map((s) => s.charadeRole!.id)
        );
        const availableRoles =
          (selectedScript?.roleIds ?? [])
            .map((rid) => globalRoles.find((r) => r.id === rid))
            .filter(
              (r): r is Role =>
                !!r &&
                r.type === "townsfolk" &&
                !seatedRoleIds.has(r.id) &&
                !otherCharadeIds.has(r.id)
            ) ?? [];

        dispatch(
          gameActions.setModal({
            type: "DRUNK_CHARADE_SELECT",
            data: {
              seatId: missingCharadeSeat.id,
              availableRoles,
              scriptId: selectedScript?.id ?? "",
            },
          })
        );
        return;
      }

      let nextSeats = [...seats];
      let nextSeatsChanged = false;
      let nextEvilTwinPair: { evilId: number; goodId: number } | undefined;

      // 疯子伪装恶魔检查 - 若未设置，自动分配不在场的恶魔
      const missingLunaticSeat = nextSeats.find(
        (s) => s.role?.id === "lunatic" && !s.apparentDemonRole
      );
      if (missingLunaticSeat) {
        const seatedRoleIds = new Set(
          nextSeats.map((s) => s.role?.id).filter(Boolean)
        );
        const scriptRoles = (selectedScript?.roleIds ?? [])
          .map((rid) => globalRoles.find((r) => r.id === rid))
          .filter((r): r is Role => !!r);
        const availableDemons = scriptRoles.filter(
          (r) => r.type === "demon" && !seatedRoleIds.has(r.id)
        );
        const pool =
          availableDemons.length > 0
            ? availableDemons
            : scriptRoles.filter((r) => r.type === "demon");
        if (pool.length > 0) {
          const fakeDemon = getRandom(pool);
          if (fakeDemon) {
            nextSeats = nextSeats.map((s) =>
              s.id === missingLunaticSeat.id
                ? {
                    ...s,
                    apparentDemonRole: fakeDemon,
                    displayRole: fakeDemon,
                  }
                : s
            );
            nextSeatsChanged = true;
          }
        }
      }

      const lunaticMissingFakeInfo = nextSeats.filter(
        (s) => s.role?.id === "lunatic" && !(s as any).lunaticFakeInfo
      );
      if (lunaticMissingFakeInfo.length > 0) {
        nextSeats = nextSeats.map((s) => {
          if (s.role?.id !== "lunatic" || (s as any).lunaticFakeInfo) {
            return s;
          }
          return {
            ...s,
            lunaticFakeInfo: buildLunaticFakeInfo(
              nextSeats as any,
              selectedScript?.roleIds ?? [],
              s.id,
              selectedScript?.id
            ),
          } as any;
        });
        nextSeatsChanged = true;
      }

      // 红罗刹检查：有占卜师时必须设置红罗刹
      const hasFortuneTeller = nextSeats.some(
        (s) => s.role?.id === "fortune_teller"
      );
      const hasRedHerring = nextSeats.some(
        (s) => s.isRedHerring || s.isFortuneTellerRedHerring
      );
      if (hasFortuneTeller && !hasRedHerring) {
        console.warn(
          "[proceedToFirstNight] 有占卜师但未设置红罗刹，自动指派第一个非恶魔/爪牙玩家"
        );
        const eligiblePlayers = nextSeats.filter(
          (s) =>
            s.role &&
            s.role.type !== "demon" &&
            s.role.type !== "minion" &&
            !s.isEvilConverted &&
            (s as any).alignment !== "evil" &&
            !s.isDead
        );
        if (eligiblePlayers.length > 0) {
          const target = eligiblePlayers[0];
          nextSeats = nextSeats.map((s) =>
            s.id === target.id
              ? {
                  ...s,
                  isRedHerring: true,
                  isFortuneTellerRedHerring: true,
                }
              : s
          );
          nextSeatsChanged = true;
        }
      }

      // 镜像双子：有镜像双子但未配对善良双子时自动分配第一个存活善良玩家
      const hasEvilTwin = nextSeats.some((s) => s.role?.id === "evil_twin");
      const hasGoodTwin = nextSeats.some((s) => (s as any).isGoodTwin === true);
      if (hasEvilTwin && !hasGoodTwin) {
        const etSeat = nextSeats.find((s) => s.role?.id === "evil_twin");
        const eligibleGood = nextSeats.filter(
          (s) =>
            s.role &&
            s.id !== etSeat?.id &&
            s.role.type !== "demon" &&
            s.role.type !== "minion" &&
            !s.isEvilConverted &&
            (s as any).alignment !== "evil" &&
            isGoodAlignment(s) &&
            isSeatAlive(s)
        );
        if (eligibleGood.length > 0 && etSeat) {
          const target = eligibleGood[0];
          nextEvilTwinPair = {
            evilId: etSeat.id,
            goodId: target.id,
          };
          nextSeats = nextSeats.map((s) =>
            s.id === target.id
              ? {
                  ...s,
                  isGoodTwin: true,
                  statusDetails: [
                    ...(s.statusDetails || []),
                    "对立双子",
                  ],
                }
              : s
          );
          nextSeatsChanged = true;
        }
      }

      // 祖母孙子检查：有祖母但未设置孙子，自动指派第一个存活善良玩家
      const hasGrandmother = nextSeats.some((s) => s.role?.id === "grandmother");
      const gmSeat = nextSeats.find((s) => s.role?.id === "grandmother");
      if (hasGrandmother && gmSeat && gmSeat.grandchildId == null) {
        const eligibleGood = nextSeats.filter(
          (s) =>
            s.role &&
            s.id !== gmSeat.id &&
            s.role.type !== "demon" &&
            s.role.type !== "minion" &&
            !s.isEvilConverted &&
            (s as any).alignment !== "evil" &&
            isGoodAlignment(s) &&
            isSeatAlive(s)
        );
        if (eligibleGood.length > 0) {
          const target = eligibleGood[0];
          nextSeats = nextSeats.map((s) => {
            if (s.id === gmSeat.id) {
              return { ...s, grandchildId: target.id };
            }
            if (s.id === target.id) {
              return {
                ...s,
                isGrandchild: true,
                statusDetails: [
                  ...(s.statusDetails || []),
                  "祖母的孙子",
                ],
              };
            }
            return s;
          });
          nextSeatsChanged = true;
        }
      }

      const xaanFirstNight = applyXaanDoomPoison(
        nextSeats,
        state.initialSeats?.some((s) => s?.role) ? state.initialSeats : nextSeats,
        1
      );
      if (xaanFirstNight.resolution.triggered) {
        nextSeats = xaanFirstNight.seats;
        nextSeatsChanged = true;
        dispatch(
          gameActions.addLog({
            day: 1,
            phase: "firstNight",
            message: `☠️ 限（大限将至）：第 1 夜触发，${xaanFirstNight.resolution.targetTownsfolkIds.length} 名镇民中毒直到下个黄昏`,
          })
        );
      }

      if (nextSeatsChanged || nextEvilTwinPair) {
        dispatch(
          gameActions.updateState({
            ...(nextSeatsChanged ? { seats: nextSeats } : {}),
            ...(nextEvilTwinPair ? { evilTwinPair: nextEvilTwinPair } : {}),
          })
        );
      }

      // 🌆 暮色闸门：首夜同样先走暮色（官方 Dusk 在入夜之前）。
      //    放在**所有首夜准备之后**——这样暮色结束回到 `startFirstNight` 时，
      //    疯子假信息/红罗刹/木偶伪装等准备都已完成，不会被跳过。
      if (hasTwilightPhase(state.travelers ?? [], true)) {
        enterTwilight();
        return;
      }

      // 直接启动首夜（不再弹预览窗口）
      unifiedEventBus.emit("startFirstNight", {});
    },
    [
      seats,
      dispatch,
      gamePhase,
      selectedScript?.id,
      selectedScript?.roleIds,
      state.initialSeats,
      state.travelers,
      enterTwilight,
    ]
  );

  proceedToFirstNightRef.current = proceedToFirstNight;

  const tickTimer = useCallback(
    (delta: number) => {
      dispatch(gameActions.setTimer(Math.max(0, timer + delta)));
    },
    [timer, dispatch]
  );

  return useMemo(
    () => ({
      gamePhase,
      nightCount,
      timer,
      isTimerRunning,
      handleTimerPause,
      handleTimerStart,
      handleTimerReset,
      setGamePhase: (val: React.SetStateAction<GamePhase>) => {
        const next =
          typeof val === "function"
            ? (val as (p: GamePhase) => GamePhase)(state.gamePhase)
            : val;
        dispatch(gameActions.setGamePhase(next));
      },
      setNightCount: (val: React.SetStateAction<number>) => {
        const next =
          typeof val === "function"
            ? (val as (p: number) => number)(state.nightCount)
            : val;
        dispatch(gameActions.updateState({ nightCount: next }));
      },
      setTimer: (val: React.SetStateAction<number>) => {
        const next =
          typeof val === "function"
            ? (val as (p: number) => number)(state.timer)
            : val;
        dispatch(gameActions.setTimer(next));
      },
      startNight,
      enterTwilight,
      enterNightPhase,
      enterDayPhase,
      enterDuskPhase,
      handleDayEndTransition,
      handleSwitchScript,
      handleNewGame,
      closeNightOrderPreview,
      confirmNightOrderPreview,
      proceedToCheckPhase,
      handlePreStartNight,
      handleStartNight,
      proceedToFirstNight,
      confirmNightDeathReport,
      tickTimer,
    }),
    [
      gamePhase,
      nightCount,
      timer,
      isTimerRunning,
      handleTimerPause,
      handleTimerStart,
      handleTimerReset,
      startNight,
      enterTwilight,
      enterNightPhase,
      enterDayPhase,
      enterDuskPhase,
      handleDayEndTransition,
      handleSwitchScript,
      handleNewGame,
      closeNightOrderPreview,
      confirmNightOrderPreview,
      proceedToCheckPhase,
      handlePreStartNight,
      handleStartNight,
      proceedToFirstNight,
      tickTimer,
      confirmNightDeathReport,
      dispatch,
      state.gamePhase,
      state.nightCount,
      state.timer,
    ]
  );
}
