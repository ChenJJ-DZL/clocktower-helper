/**
 * 新夜晚引擎 React 适配器 Hook
 *
 * 集成状态（更正原"已完全替代旧版 useNightLogic"的过期表述）：
 * - 已���入主流程（useGameController 实例化本 Hook），负责夜晚队列编排与
 *   能力管道执行。
 * - 与仍在大量引用的 legacy 系统 src/utils/nightLogic.ts 并存，迁移进行中，
 *   尚未"完全替代"旧系统。
 * - processDemonKill 为兼容旧接口的空桩，实际恶魔击杀由 imp 能力管道在
 *   executeNightAbility 中完成。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { canWakeOnDeathEvent } from "../utils/dynamicQueueGenerator";
import type {
  GamePhase,
  LogEntry,
  Script,
  Seat,
  WinResult,
} from "../../app/data";
import { AbilityTriggerTiming } from "../roles/core/roleAbility.types";
import { LEGION_MUTUAL_RECOGNITION_ID } from "../roles/demon/demonFirstNightHelper";
import { getRawAbilityMap } from "../roles/new_engine/abilityRegistry";
import { unifiedRoleDefinition } from "../roles/unifiedRoleDefinition";
import type { NightInfoResult } from "../types/game";
import type { ModalType } from "../types/modal";
import type { NightOrderEntry } from "../utils/dynamicQueueGenerator";
import { createSnapshotFromGameState } from "../utils/historySnapshot";
import { NightEngine, type NightEngineState } from "../utils/nightEngineFacade";
import { nightOrderParser } from "../utils/nightOrderParser";
import type {
  NightActionNode,
  GameStateSnapshot as NightStateMachineSnapshot,
} from "../utils/nightStateMachine";
import { unifiedEventBus } from "../utils/unifiedEventBus";

// ============================================================
// 类型定义（原 useNightLogic 中的类型已内联至此，旧引擎已废弃）
// ============================================================

/** 新引擎 Hook 的输入接口 */
export interface NightLogicGameState {
  seats: Seat[];
  gamePhase: GamePhase;
  nightCount: number;
  hasCompletedFirstNight?: boolean;
  executedPlayerId: number | null;
  wakeQueueIds: number[];
  currentWakeIndex: number;
  selectedActionTargets: number[];
  gameLogs: LogEntry[];
  selectedScript: Script | null;
  deadThisNight: number[];
  currentDuskExecution: number | null;
  pukkaPoisonQueue: Array<{ targetId: number; nightsUntilDeath: number }>;
  todayDemonVoted: boolean;
  todayMinionNominated: boolean;
  todayExecutedId: number | null;
  witchCursedId: number | null;
  witchActive: boolean;
  cerenovusTarget: {
    targetId: number;
    roleName: string;
    checkedToday?: boolean;
  } | null;
  voteRecords: Array<{ voterId: number; isDemon: boolean }>;
  nominationMap: Record<number, number>;
  poChargeState: Record<number, boolean>;
  goonDrunkedThisNight: boolean;
  isVortoxWorld: boolean;
  outsiderDiedToday: boolean;
  nightInfo: NightInfoResult | null;
  nightQueuePreviewTitle: string;
  poppyGrowerDead?: boolean;
  poppyGrowerRecognized?: boolean;
  gossipStatementToday?: string;
  gossipTrueTonight?: boolean;
}

/** 新引擎 Hook 的 Actions 接口 */
export interface NightLogicActions {
  setSeats: React.Dispatch<React.SetStateAction<Seat[]>>;
  setGamePhase: React.Dispatch<React.SetStateAction<GamePhase>>;
  setNightCount: React.Dispatch<React.SetStateAction<number>>;
  setWakeQueueIds: React.Dispatch<React.SetStateAction<number[]>>;
  setCurrentWakeIndex: React.Dispatch<React.SetStateAction<number>>;
  setSelectedActionTargets: React.Dispatch<React.SetStateAction<number[]>>;
  setInspectionResult: React.Dispatch<React.SetStateAction<string | null>>;
  setDeadThisNight: React.Dispatch<React.SetStateAction<number[]>>;
  setLastDuskExecution: React.Dispatch<React.SetStateAction<number | null>>;
  setCurrentDuskExecution: React.Dispatch<React.SetStateAction<number | null>>;
  setPukkaPoisonQueue: React.Dispatch<
    React.SetStateAction<Array<{ targetId: number; nightsUntilDeath: number }>>
  >;
  setTodayDemonVoted: React.Dispatch<React.SetStateAction<boolean>>;
  setTodayMinionNominated: React.Dispatch<React.SetStateAction<boolean>>;
  setTodayExecutedId: React.Dispatch<React.SetStateAction<number | null>>;
  setWitchCursedId: React.Dispatch<React.SetStateAction<number | null>>;
  setWitchActive: React.Dispatch<React.SetStateAction<boolean>>;
  setCerenovusTarget: React.Dispatch<
    React.SetStateAction<{ targetId: number; roleName: string } | null>
  >;
  setVoteRecords: React.Dispatch<
    React.SetStateAction<Array<{ voterId: number; isDemon: boolean }>>
  >;
  setVotedThisRound?: React.Dispatch<React.SetStateAction<number[]>>;
  hasExecutedThisDay?: boolean;
  setHasExecutedThisDay?: React.Dispatch<React.SetStateAction<boolean>>;
  setWinResult?: React.Dispatch<React.SetStateAction<WinResult>>;
  setWinReason?: React.Dispatch<React.SetStateAction<string | null>>;
  setNominationMap: React.Dispatch<
    React.SetStateAction<Record<number, number>>
  >;
  setGoonDrunkedThisNight: React.Dispatch<React.SetStateAction<boolean>>;
  setIsVortoxWorld: React.Dispatch<React.SetStateAction<boolean>>;
  setCurrentModal: React.Dispatch<React.SetStateAction<ModalType>>;
  setPendingNightQueue: React.Dispatch<React.SetStateAction<Seat[] | null>>;
  setNightOrderPreview: React.Dispatch<
    React.SetStateAction<
      Array<{ roleName: string; seatNo: number; order: number }>
    >
  >;
  setNightQueuePreviewTitle: React.Dispatch<React.SetStateAction<string>>;
  setStartTime: React.Dispatch<React.SetStateAction<Date | null>>;
  setMayorRedirectTarget: React.Dispatch<React.SetStateAction<number | null>>;
  addLog: (message: string | { message: string; summary?: string }) => void;
  addLogWithDeduplication: (
    msg: string,
    playerId?: number,
    roleName?: string
  ) => void;
  killPlayer: (
    targetId: number,
    options?: {
      source?: "demon" | "execution" | "ability";
      recordNightDeath?: boolean;
      keepInWakeQueue?: boolean;
      seatTransformer?: (seat: Seat) => Seat;
      skipGameOverCheck?: boolean;
      executedPlayerId?: number | null;
      onAfterKill?: (latestSeats: Seat[]) => void;
      skipMayorRedirectCheck?: boolean;
      mayorId?: number;
      skipLunaticRps?: boolean;
      forceExecution?: boolean;
    }
  ) => void;
  saveHistory: () => void;
  resetRegistrationCache: (key: string) => void;
  getSeatRoleId: (seat?: Seat | null) => string | null;
  getDemonDisplayName: (roleId?: string, fallbackName?: string) => string;
  enqueueDeathTriggeredIfNeeded: (targetId: number, roleId?: string) => void;
  continueToNextAction: () => void;
  currentWakeIndexRef: React.MutableRefObject<number>;
}

/**
 * 从 unifiedRoleDefinition 的能力注册表生成 NightOrderEntry
 * 优先度直接取自 ability 文件（已对齐 JSON 官方规则）
 *
 * ⚠️ 导出仅为「镜像对拍」测试服务（与 invariantTesting/engineConfig
 *   ::buildFullNightOrder 逐字段比对）——两处是同源双份，历史上已出现
 *   军团互认步骤只写在一侧的分叉。改此函数必须同步对拍测试。
 */
export function generateNightOrderFromParser(): NightOrderEntry[] {
  const allAbilities = unifiedRoleDefinition.getAllAbilities();
  const firstNightOrder = nightOrderParser.getFirstNightOrder();
  const otherNightOrder = nightOrderParser.getOtherNightOrder();

  const entries: NightOrderEntry[] = [];

  for (const ability of allAbilities) {
    const fn = ability.firstNightPriority;
    const on = ability.otherNightPriority;
    const hasFn = fn !== null && fn > 0;
    const hasOn = on !== null && on > 0;

    if (!hasFn && !hasOn) continue; // 无夜晚行动

    const firstNightItem = firstNightOrder.find(
      (item) => item.roleId === ability.roleId
    );
    const otherNightItem = otherNightOrder.find(
      (item) => item.roleId === ability.roleId
    );

    entries.push({
      roleId: ability.roleId,
      roleName:
        firstNightItem?.roleName || otherNightItem?.roleName || ability.roleId,
      abilityId: ability.abilityId,
      firstNightPriority: hasFn ? fn! : 0,
      otherNightPriority: hasOn ? on! : 0,
      firstNightOnly: hasFn && !hasOn,
      otherNightOnly: (ability as any).otherNightOnly ?? (hasOn && !hasFn),
      wakeMessage: ability.wakePromptId || `${ability.roleId}请行动`,
      // 间谍死后仍可唤醒查看魔典（规则明确允许）
      deadActorWakes: ability.roleId === "spy",
      // 🔧 送葬者：仅当日有玩家死于处决时才入队（平票/镇长免疫等无人死亡场景不应唤醒）
      requiresExecutedToday: ability.roleId === "undertaker",
      // 🔧 死亡触发型角色（守鸦人 ON_DEATH）：仅当晚死亡时入队
      deathTriggered:
        ability.triggerTiming?.includes(AbilityTriggerTiming.ON_DEATH) ?? false,
      // 🏹 赏金猎人：仅在"得知的玩家死亡"当晚才入队（官方：每当你得知的玩家死亡，
      //    你会在当晚得知另一名邪恶玩家）——不是每夜唤醒。
      requiresKnownTargetDead: ability.roleId === "bounty_hunter",
    });
  }

  // 首夜系统信息步骤（爪牙互认与恶魔互认）
  entries.push({
    roleId: "minion_info",
    roleName: "爪牙互认",
    abilityId: "minion_info",
    firstNightPriority: 1.5,
    otherNightPriority: 0,
    firstNightOnly: true,
    otherNightOnly: false,
    wakeMessage: "minion_info",
  });
  entries.push({
    roleId: "demon_info",
    roleName: "恶魔互认",
    abilityId: "demon_info",
    firstNightPriority: 2.5,
    otherNightPriority: 0,
    firstNightOnly: true,
    otherNightOnly: false,
    wakeMessage: "demon_info",
  });
  // 军团专项：首夜在恶魔信息前插入「全员互认」步骤（官方运作方式）
  entries.push({
    roleId: LEGION_MUTUAL_RECOGNITION_ID,
    roleName: "军团互认",
    abilityId: LEGION_MUTUAL_RECOGNITION_ID,
    firstNightPriority: 2.25,
    otherNightPriority: 0,
    firstNightOnly: true,
    otherNightOnly: false,
    wakeMessage: LEGION_MUTUAL_RECOGNITION_ID,
  });

  entries.sort((a, b) => {
    const pa =
      a.firstNightPriority > 0 ? a.firstNightPriority : a.otherNightPriority;
    const pb =
      b.firstNightPriority > 0 ? b.firstNightPriority : b.otherNightPriority;
    return pa - pb;
  });
  return entries;
}

/**
 * 构建能力映射表 - 从 abilityRegistry 获取原始 IRoleAbility（保留中间件管道）
 * NightEngine.submitAction 需要 preCheck/calculate/stateUpdate/postProcess 中间件
 */
function buildAbilityMap() {
  const rawMap = getRawAbilityMap();
  const keys = Object.keys(rawMap);
  console.log(`[NightEngine] 构建能力映射表，共 ${keys.length} 个能力`);
  return rawMap;
}

// 从正式配置源动态获取
export const ENGINE_CONFIG = {
  get fullNightOrder(): NightOrderEntry[] {
    return generateNightOrderFromParser();
  },
  get abilityMap(): Record<string, any> {
    return buildAbilityMap();
  },
};

// 转换为 NightStateMachine 的快照格式
function convertToNightStateMachineSnapshot(
  snapshot: ReturnType<typeof createSnapshotFromGameState>,
  forcePhase?: GamePhase
): NightStateMachineSnapshot {
  return {
    nightCount: snapshot.nightCount,
    hasCompletedFirstNight: (snapshot as any).hasCompletedFirstNight ?? false,
    seats: snapshot.seats,
    statusEffects: {},
    gamePhase: forcePhase ?? snapshot.phase,
    // 🔧 守鸦人修复：把 deadThisNight 传给 NightEngine，
    //   供 generateDynamicNightQueue 判断死亡触发型角色（守鸦人等）是否入队
    deadThisNight: [...(snapshot.deadThisNight ?? [])],
    // 🔧 送葬者修复：把 todayExecutedId 传给 NightEngine，
    //   供 generateDynamicNightQueue 判断"今日有玩家死于处决"是否成立
    todayExecutedId: snapshot.todayExecutedId ?? null,
    // 🌺 罂粟种植者：死亡触发互认 + 已消费标记（P0-3：漏传 ⇒ 死后每夜重复唤醒邪恶互认）
    poppyGrowerDead: (snapshot as any).poppyGrowerDead ?? false,
    poppyGrowerRecognized:
      (snapshot as any).poppyGrowerRecognized ?? false,
    gossipStatementToday: (snapshot as any).gossipStatementToday ?? "",
    gossipTrueTonight: (snapshot as any).gossipTrueTonight ?? false,
  };
}

export function useNightEngine(gameState: NightLogicGameState) {
  // 初始化夜晚引擎实例（仅创建一次，避免每次渲染重建 218 个能力映射并触发 reset()）
  const engineRef = useRef<NightEngine | null>(null);
  if (!engineRef.current) {
    const initialSnap = convertToNightStateMachineSnapshot(
      createSnapshotFromGameState(gameState)
    );
    engineRef.current = new NightEngine(initialSnap, ENGINE_CONFIG);
  }
  const engine = engineRef.current;

  // 当夜间引擎真正依赖的状态更新时，同步到引擎内部（排除 timer 等无关渲染）
  useEffect(() => {
    const snap = createSnapshotFromGameState(gameState);
    engine.updateSnapshot(convertToNightStateMachineSnapshot(snap));
  }, [
    engine,
    gameState.seats,
    gameState.gamePhase,
    gameState.nightCount,
    gameState.hasCompletedFirstNight,
    gameState.deadThisNight,
    gameState.todayExecutedId,
    gameState.pukkaPoisonQueue,
    gameState.poChargeState,
    gameState.witchCursedId,
    gameState.witchActive,
    gameState.cerenovusTarget,
    gameState.outsiderDiedToday,
    gameState.isVortoxWorld,
    gameState.poppyGrowerDead,
    gameState.poppyGrowerRecognized,
    gameState.gossipStatementToday,
    gameState.gossipTrueTonight,
  ]);

  // 🔧 持有最新 gameState 的 ref：startNight 可能在处决/继承等状态变更后
  //    立即被调用（同一事件循环），此时闭包中的 gameState 还是旧值，
  //    导致引擎快照未同步红唇继承等最新状态（Bug：新恶魔不在夜间队列）。
  const gameStateRef = useRef(gameState);
  useEffect(() => {
    gameStateRef.current = gameState;
  }, [gameState]);

  // 同步引擎状态到 React State
  const [engineState, setEngineState] = useState<NightEngineState>(
    engine.state
  );
  const [waitingForInput, setWaitingForInput] = useState(false);
  const [currentPrompt, setCurrentPrompt] = useState<string | null>(null);
  const [currentNode, setCurrentNode] = useState<NightActionNode | null>(null);

  // 监听事件总线的状态变更（仅挂载/卸载时注册和清理，不在普通重渲染时调用 reset）
  useEffect(() => {
    const syncState = () => {
      const newState = engine.state;
      setEngineState(newState);
      // 同步所有对外暴露的状态，确保与旧版接口一致
      setCurrentNode(newState.currentNode || null);
      setCurrentPrompt(newState.currentNode?.wakeMessage || null);
    };

    const handleNightStarted = syncState;
    const handleNightWake = syncState;
    const handleActionCompleted = () => {
      setWaitingForInput(false);
      syncState();
    };
    const handleNightEnded = () => {
      setWaitingForInput(false);
      setCurrentNode(null);
      setCurrentPrompt(null);
      syncState();
    };
    const handleStateUpdated = syncState;
    const handleAbilityTriggered = () => setWaitingForInput(true);

    const id1 = unifiedEventBus.on("night:started", handleNightStarted);
    const id2 = unifiedEventBus.on("night:wake", handleNightWake);
    const id3 = unifiedEventBus.on(
      "night:action_completed",
      handleActionCompleted
    );
    const id4 = unifiedEventBus.on("night:ended", handleNightEnded);
    const id5 = unifiedEventBus.on("state:updated", handleStateUpdated);
    const id6 = unifiedEventBus.on("ability:triggered", handleAbilityTriggered);

    return () => {
      unifiedEventBus.off("night:started", id1);
      unifiedEventBus.off("night:wake", id2);
      unifiedEventBus.off("night:action_completed", id3);
      unifiedEventBus.off("night:ended", id4);
      unifiedEventBus.off("state:updated", id5);
      unifiedEventBus.off("ability:triggered", id6);
      engine.reset();
    };
  }, [engine]);

  // 暴露对外接口，与旧版 useNightLogic 保持兼容
  const handleNext = useCallback(() => {
    setWaitingForInput(false);
    engine.nextAction();
  }, [engine]);

  const handleSkip = useCallback(() => {
    setWaitingForInput(false);
    engine.skipCurrent();
  }, [engine]);

  const handleTargetSelect = useCallback(
    async (targetIds: number[], storytellerInput?: any) => {
      setWaitingForInput(false);
      const snapshot = await engine.submitAction(targetIds, storytellerInput);
      return snapshot;
    },
    [engine]
  );

  const startNight = useCallback(
    (isFirst: boolean) => {
      // 🔧 使用 ref 中的最新 gameState 重建快照并同步引擎，避免闭包旧值
      //    导致红唇继承/处决死亡等最新状态未进入引擎快照。
      const latest = gameStateRef.current;
      const snap = createSnapshotFromGameState(latest);
      const targetPhase = isFirst ? "firstNight" : "night";
      const nightCount = isFirst ? 1 : latest.nightCount + 1;
      /**
       * 🔴 生成队列前必须同时修正两个字段：
       *   ① `nightCount`：调用方是在旧夜数上调用 startNight 的（夜数 +1 在队列生成
       *      之后才 dispatch）⇒ 队列生成器读到的 `snapshot.nightCount` 会少 1。
       *      死亡触发角色门控用 `diedAtNight === snapshot.nightCount` 判断
       *      「是否**本夜**死亡」⇒ 少 1 会把上一夜死亡的农夫/守鸦人等
       *      误判成本夜死亡，导致他们每个夜晚都被重新唤醒
       *      （实测无名之墓 90005：死亡农夫连续 5 夜执行「农夫继承」）。
       *   ② `deadThisNight`：同理，它表示「本夜死亡」，入夜时必须归零，
       *      否则上一夜死亡名单会让死亡触发门控恒为真。
       */
      engine.updateSnapshot(
        {
          ...convertToNightStateMachineSnapshot(snap, targetPhase),
          nightCount,
          deadThisNight: [],
        },
        true
      );
      engine.startNight(nightCount);
    },
    [engine]
  );

  const finalizeNightStart = useCallback(
    (_queue: any[], isFirst: boolean) => {
      // 新引擎内部已经处理了队列，这里只需触发开始
      const latest = gameStateRef.current;
      const snap = createSnapshotFromGameState(latest);
      const targetPhase = isFirst ? "firstNight" : "night";
      const nightCount = isFirst ? 1 : latest.nightCount + 1;
      // 与 startNight 同因：队列生成前同步新夜数并清空上一夜的 deadThisNight。
      engine.updateSnapshot(
        {
          ...convertToNightStateMachineSnapshot(snap, targetPhase),
          nightCount,
          deadThisNight: [],
        },
        true
      );
      engine.startNight(nightCount);
    },
    [engine]
  );

  const endNight = useCallback(() => {
    engine.endNight();
  }, [engine]);

  // 兼容旧接口的空桩：恶魔击杀的实际效果由 imp 能力的中间件管道
  // （calculate/stateUpdate）在 useNightActionHandler.executeNightAbility 中完成，
  // 此处仅返回 "resolved" 以维持 nightLogic.processDemonKill(...) 的调用契约。
  const processDemonKill = useCallback(
    (
      _targetId: number,
      _options: {
        skipMayorRedirectCheck?: boolean;
        mayorId?: number | null;
      } = {}
    ): "pending" | "resolved" => {
      return "resolved";
    },
    []
  );

  // 🔧 死亡触发角色动态入队：恶魔/处决杀死某死亡触发角色后，插入其觉醒节点。
  //
  // ⚠️⚠️ 2026-09-21 修复 P1-11【白名单扩散第 3 处，本函数体整段写死】：
  //   原实现在**函数体内**写死 `entry.roleId === "ravenkeeper"`、`roleId: "ravenkeeper"`、
  //   `roleName || "守鸦人"`、`priority || 80` ⇒ 只有守鸦人能入队。
  //   ✅ 改为由**调用方传入 `roleId`**（调用方都已持有 seat 对象），内部统一走
  //      SST `isDeathTriggeredRole` 早退 + 按该 roleId 查 `fullNightOrder` 的 entry。
  //   🔒 今后禁止在此硬编码角色名（护栏 ⑥ 已覆盖本文件）。
  const enqueueDeathTriggeredIfNeeded = useCallback(
    (targetId: number, roleId?: string) => {
      // 未传 roleId 或该角色不因死亡事件唤醒 ⇒ 直接返回。
      // ⚠️ 2026-09-21：判据从 `isDeathTriggeredRole` 升级为 `canWakeOnDeathEvent`
      //   —— 后者 = 自己死亡触发（ON_DEATH）∪ 他人死亡订阅（deathEventWatch，如唱诗男孩⇒国王）。
      if (!roleId || !canWakeOnDeathEvent(roleId)) return;
      const entry = ENGINE_CONFIG.fullNightOrder.find(
        (e) => e.roleId === roleId
      );
      if (!entry) return;
      engine.enqueueWakeNode({
        seatId: targetId,
        roleId,
        roleName: entry.roleName || roleId,
        priority: entry.otherNightPriority || 80,
        isFirstNightOnly: false,
        abilityId: entry.abilityId,
        wakeMessage: entry.wakeMessage,
        firstNightPriority: entry.firstNightPriority || 0,
        otherNightPriority: entry.otherNightPriority || 80,
        targetIds: [],
        processed: false,
        success: false,
        meta: {},
      });
    },
    [engine]
  );

  return useMemo(
    () => ({
      // 兼容旧版接口的字段
      currentPrompt,
      currentNode,
      waitingForInput,
      queue: engineState.queue,
      currentIndex: engineState.currentIndex,
      isNightStarted: engineState.isNightStarted,
      isNightEnded: engineState.isNightEnded,

      // 兼容旧版接口的方法
      handleNext,
      handleSkip,
      handleTargetSelect,
      startNight,
      finalizeNightStart,
      endNight,
      processDemonKill,
      // 🔧 守鸦人修复：新引擎版动态入队（恶魔杀守鸦人后插入觉醒节点）
      enqueueDeathTriggeredIfNeeded,

      // 新引擎扩展字段
      engineState,
      engine,
    }),
    [
      currentPrompt,
      currentNode,
      waitingForInput,
      engineState,
      handleNext,
      handleSkip,
      handleTargetSelect,
      startNight,
      finalizeNightStart,
      endNight,
      processDemonKill,
      enqueueDeathTriggeredIfNeeded,
      engine,
    ]
  );
}
