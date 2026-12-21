"use client";

import type { GameState } from "../contexts/GameContext";
import type { Script } from "../../app/data";
import type { GameRecord, GameSnapshot } from "../types/game";
import { TRAVELER_MAX } from "./fabledLock";
import { applyCharadePermanentDrunk } from "./charadeSetup";
import { inferWinnerFromReason } from "./winReasonInference";

const STORAGE_KEY = "clocktower_game_records";
const SNAPSHOT_KEY = "clocktower_current_snapshot";
const CUSTOM_SCRIPTS_KEY = "customScripts";
export const SNAPSHOT_SCHEMA_VERSION = 2;

/**
 * 对局记录最多保留条数。
 * 单条记录含完整对局快照（座位/状态/日志），体积可观，上限过大仍会写爆
 * localStorage 配额（QuotaExceededError），导致保存静默失败、记录丢失。
 */
const MAX_GAME_RECORDS = 12;

/**
 * 运行时快照结构基础校验（防止损坏的 JSON 字段污染运行时）
 */
export function isValidSnapshotShape(data: unknown): data is GameSnapshot {
  if (!data || typeof data !== "object") return false;
  const obj = data as Record<string, unknown>;
  if (typeof obj.gamePhase !== "string" || obj.gamePhase.length === 0) {
    return false;
  }
  if (!Array.isArray(obj.seats)) {
    return false;
  }
  return true;
}

/**
 * 从 localStorage 加载所有游戏记录
 */
export function loadGameRecords(): GameRecord[] {
  try {
    if (typeof window === "undefined") return [];
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (!stored) return [];
    const parsed = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r) =>
        r &&
        typeof r === "object" &&
        typeof r.id === "string" &&
        typeof r.scriptName === "string"
    ) as GameRecord[];
  } catch (error) {
    console.error(
      "Failed to load game records, clearing corrupted data:",
      error
    );
    // 数据损坏时清除 localStorage 中的记录
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(STORAGE_KEY);
    }
    return [];
  }
}

/**
 * 保存一条游戏记录到 localStorage
 */
export function saveGameRecord(record: GameRecord): void {
  try {
    if (typeof window === "undefined") return;
    const records = loadGameRecords();
    // 如果已存在相同 ID 的记录，替换它
    const existingIndex = records.findIndex((r) => r.id === record.id);
    if (existingIndex >= 0) {
      records[existingIndex] = record;
    } else {
      records.unshift(record);
    }
    // 🔧 限长：避免 localStorage 配额溢出（QuotaExceededError）
    if (records.length > MAX_GAME_RECORDS) records.length = MAX_GAME_RECORDS;

    // 🔧 配额兜底：只限条数不足以保证写得下（历史记录可能单条超大），
    //    写入失败时逐条丢弃最旧记录重试，直到成功或只剩 1 条，
    //    避免"保存失败且用户毫无感知"。
    for (;;) {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
        break;
      } catch (quotaError) {
        if (records.length <= 1) throw quotaError;
        records.length -= 1;
      }
    }
  } catch (error) {
    console.error("Failed to save game record:", error);
  }
}

/**
 * 删除一条游戏记录
 */
export function deleteGameRecord(recordId: string): void {
  try {
    if (typeof window === "undefined") return;
    const records = loadGameRecords();
    const filtered = records.filter((r) => r.id !== recordId);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(filtered));
  } catch (error) {
    console.error("Failed to delete game record:", error);
  }
}

/**
 * 从 GameState 生成 GameSnapshot
 */
/**
 * 安全深拷贝：值为 undefined/null 时原样返回，避免 JSON.parse('undefined') 抛错
 */
function safeJsonClone(value: unknown): any {
  if (value === undefined || value === null) return value;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return value;
  }
}

export function createSnapshotFromState(
  state: GameState,
  options?: { maxHistory?: number }
): GameSnapshot {
  const historySource = Array.isArray(state.history) ? state.history : [];
  const rawHistory =
    typeof options?.maxHistory === "number"
      ? historySource.slice(-options.maxHistory).map((h) => ({
          ...h,
          history: [],
        }))
      : historySource;
  const effectiveWinResult =
    state.winResult ??
    (state.gamePhase === "gameOver"
      ? inferWinnerFromReason(state.winReason)
      : null);
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    gamePhase: state.gamePhase,
    nightCount: state.nightCount,
    deadThisNight: [...state.deadThisNight],
    executedPlayerId: state.executedPlayerId,
    wakeQueueIds: [...state.wakeQueueIds],
    currentWakeIndex: state.currentWakeIndex,
    selectedActionTargets: [...state.selectedActionTargets],
    currentHint: state.currentHint
      ? safeJsonClone(state.currentHint)
      : state.currentHint,
    inspectionResult: state.inspectionResult,
    inspectionResultKey: state.inspectionResultKey,
    todayDemonVoted: state.todayDemonVoted,
    todayMinionNominated: state.todayMinionNominated,
    todayExecutedId: state.todayExecutedId,
    witchCursedId: state.witchCursedId,
    witchActive: state.witchActive,
    cerenovusTarget: state.cerenovusTarget
      ? { ...state.cerenovusTarget }
      : null,
    isVortoxWorld: state.isVortoxWorld,
    fangGuConverted: state.fangGuConverted,
    jugglerGuesses: safeJsonClone(state.jugglerGuesses),
    evilTwinPair: state.evilTwinPair ? { ...state.evilTwinPair } : null,
    outsiderDiedToday: state.outsiderDiedToday,
    gossipStatementToday: state.gossipStatementToday,
    gossipTrueTonight: state.gossipTrueTonight,
    gossipSourceSeatId: state.gossipSourceSeatId,
    lilMonstaHolder: state.lilMonstaHolder,
    yaggababblePhrase: state.yaggababblePhrase,
    yaggababbleSpokenCountToday: state.yaggababbleSpokenCountToday,
    timer: state.timer,
    startTime: state.startTime ? state.startTime.toISOString() : null,
    selectedRole: state.selectedRole,
    spyDisguiseMode: state.spyDisguiseMode,
    spyDisguiseProbability: state.spyDisguiseProbability,
    poppyGrowerDead: state.poppyGrowerDead,
    poppyGrowerRecognized: state.poppyGrowerRecognized,
    goodExecutionsCount: state.goodExecutionsCount ?? 0,
    fearmongerTargetId: state.fearmongerTargetId ?? null,
    fearmongerNominated: state.fearmongerNominated ?? false,
    storytellerExecuted: state.storytellerExecuted ?? false,
    godfatherAdjustment: state.godfatherAdjustment ?? 0,
    balloonistAdjustment: state.balloonistAdjustment ?? 0,
    pukkaPoisonQueue: safeJsonClone(state.pukkaPoisonQueue),
    poChargeState: { ...state.poChargeState },
    usedOnceAbilities: safeJsonClone(state.usedOnceAbilities),
    usedDailyAbilities: safeJsonClone(state.usedDailyAbilities),
    balloonistKnownTypes: JSON.parse(
      JSON.stringify(state.balloonistKnownTypes)
    ),
    hasExecutedThisDay: state.hasExecutedThisDay,
    votedThisRound: [...state.votedThisRound],
    lastDuskExecution: state.lastDuskExecution,
    currentDuskExecution: state.currentDuskExecution,
    history: safeJsonClone(rawHistory),
    historyIndex: state.historyIndex ?? -1,
    reminderTokens: safeJsonClone(state.reminderTokens ?? {}),
    seats: safeJsonClone(state.seats),
    initialSeats: safeJsonClone(state.initialSeats),
    victorySnapshot: safeJsonClone(state.victorySnapshot),
    winResult: effectiveWinResult,
    winReason: state.winReason,
    mayorRedirectTarget: state.mayorRedirectTarget,
    damselGuessed: state.damselGuessed,
    damselGuessUsedBy: [...state.damselGuessUsedBy],
    klutzChoiceTarget: state.klutzChoiceTarget,
    shamanKeyword: state.shamanKeyword,
    shamanTriggered: state.shamanTriggered,
    shamanConvertTarget: state.shamanConvertTarget,
    autoRedHerringInfo: state.autoRedHerringInfo,
    dayAbilityLogs: safeJsonClone(state.dayAbilityLogs),
    nominationMap: { ...state.nominationMap },
    nominationRecords: {
      nominators: Array.from(state.nominationRecords?.nominators || []),
      nominees: Array.from(state.nominationRecords?.nominees || []),
    },
    mastermindFinalDay: state.mastermindFinalDay
      ? { ...state.mastermindFinalDay }
      : null,
    remainingDays: state.remainingDays,
    goonDrunkedThisNight: state.goonDrunkedThisNight,
    hadesiaChoices: { ...state.hadesiaChoices },
    virginGuideInfo: state.virginGuideInfo,
    voteRecords: safeJsonClone(state.voteRecords),
    seatNotes: { ...state.seatNotes },
    hadesiaChoiceEnabled: state.hadesiaChoiceEnabled,
    lastExecutedPlayerId: state.lastExecutedPlayerId,
    fangGuConvertedSeatId: null,
    exileProposedToday: state.exileProposedToday
      ? safeJsonClone(state.exileProposedToday)
      : null,
    // 📋 操作记录随快照持久化（2026-09-24 用户实测：刷新/继续对局后复盘"没有信息"
    //    —— 快照此前不含 gameLogs ⇒ 自动恢复的对局只剩恢复之后新产生的日志）。
    //    复盘从落座开始依赖完整日志，必须随档走。
    gameLogs: safeJsonClone((state as any).gameLogs ?? []),
    // ⭐ 传奇角色 / 旅行者座位随快照持久化（刷新恢复不得丢选择）
    activeFabled: safeJsonClone(state.activeFabled ?? []),
    travelers: safeJsonClone(state.travelers ?? []),
    // 🌆 暮色（官方 Dusk）：步骤游标 + 官员/窃贼投票目标
    //    ⚠️ 漏登记 ⇒ 刷新/恢复对局后"选了目标却失效"（2026-10-13 实测：
    //       E2E 断言快照时才发现字段根本没进 localStorage）
    twilightStepIndex: state.twilightStepIndex ?? 0,
    twilightVoteTargets: {
      bureaucratTargetId: state.twilightVoteTargets?.bureaucratTargetId ?? null,
      thiefTargetId: state.twilightVoteTargets?.thiefTargetId ?? null,
    },
    travelerHookChoices: {
      scapegoatSubstituteForId:
        state.travelerHookChoices?.scapegoatSubstituteForId ?? null,
      gunslingerEligibleVoterIds:
        state.travelerHookChoices?.gunslingerEligibleVoterIds ?? [],
      gunslingerTargetId: state.travelerHookChoices?.gunslingerTargetId ?? null,
      gunslingerWindowNight:
        state.travelerHookChoices?.gunslingerWindowNight ?? null,
      gunslingerUsedNight: state.travelerHookChoices?.gunslingerUsedNight ?? null,
      // ⚖️ 法官「每局限一次」闩锁（漏登记 ⇒ 刷新后法官能力可被反复使用）
      judgeUsedThisGame:
        state.travelerHookChoices?.judgeUsedThisGame ?? false,
      // 🥩 屠夫「本白天已用第二次处决」（漏登记 ⇒ 刷新后可反复二次处决）
      butcherExtraExecutionDay:
        state.travelerHookChoices?.butcherExtraExecutionDay ?? null,
      // 🦴 集骨者（漏登记 ⇒ 刷新后"每局限一次"失效 + 死者祝福丢失）
      boneCollectorUsed: state.travelerHookChoices?.boneCollectorUsed ?? false,
      boneCollectorTargetId:
        state.travelerHookChoices?.boneCollectorTargetId ?? null,
      // ☕ 咖啡师 / 🌙 流莺（漏登记 ⇒ 刷新后效果与裁定全部丢失）
      baristaTargetId: state.travelerHookChoices?.baristaTargetId ?? null,
      baristaEffect: state.travelerHookChoices?.baristaEffect ?? null,
      harlotTargetId: state.travelerHookChoices?.harlotTargetId ?? null,
      harlotAgreed: state.travelerHookChoices?.harlotAgreed ?? false,
      harlotDoomed: state.travelerHookChoices?.harlotDoomed ?? false,
      // 🎓 学徒（漏登记 ⇒ 刷新后"获得的能力"丢失）
      apprenticeGrantedRoleId:
        state.travelerHookChoices?.apprenticeGrantedRoleId ?? null,
      // 🪑 女舍监本日换座记录（漏登记 ⇒ 刷新后"至多三对"上限失效）
      matronSwaps: state.travelerHookChoices?.matronSwaps ?? [],
    },
    // 🎴 传奇角色说书人状态（漏登记 ⇒ 刷新后 fibbin/天使/革命者 等裁定全部丢失）
    fabledState: safeJsonClone(state.fabledState ?? {}),
    travelerAlignments: state.travelerAlignments ?? {},
    // 🥣 乞丐投票标记账本（漏登记 ⇒ 刷新后标记清零、乞丐"又没票了"）
    beggarState: {
      tokens: state.beggarState?.tokens ?? 0,
      donations: state.beggarState?.donations ?? [],
    },
    selectedScript: state.selectedScript
      ? safeJsonClone(state.selectedScript)
      : null,
    scriptId: state.selectedScript?.id,
    scriptName: state.selectedScript?.name,
  };
}

/**
 * 判断一个快照是否是真正意义上的“未完成进行中对局”
 * 排除 setup, check, scriptSelection, gameOver, 以及未分配角色的空桌
 */
export function isRealUnfinishedGame(snapshot: GameSnapshot | null): boolean {
  if (!snapshot) return false;
  // 排除非实质游戏流程阶段
  const nonGamePhases = ["scriptSelection", "setup", "check", "gameOver"];
  if (!snapshot.gamePhase || nonGamePhases.includes(snapshot.gamePhase)) {
    return false;
  }
  // 排除已分胜负的已结束对局
  if (snapshot.winResult) return false;
  // 必须有座位且已分配角色
  if (!snapshot.seats || snapshot.seats.length === 0) return false;
  const hasAssignedRoles = snapshot.seats.some((s: any) => s.role?.id);
  if (!hasAssignedRoles) return false;
  return true;
}

/**
 * 保存当前游戏快照到 localStorage（用于意外关闭后恢复）
 */
export function saveCurrentSnapshot(snapshot: GameSnapshot): void {
  try {
    if (typeof window === "undefined") return;
    // 🔧 截断 history 只保留最近 5 条轻量记录，避免深层历史递归膨胀溢出 localStorage 配额
    const slim = {
      ...snapshot,
      history: Array.isArray(snapshot.history)
        ? snapshot.history.slice(-5).map((h) => ({
            ...h,
            history: [],
          }))
        : [],
    };
    try {
      window.localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(slim));
    } catch (innerError: any) {
      if (
        innerError?.name === "QuotaExceededError" ||
        innerError?.code === 22 ||
        innerError?.code === 1014
      ) {
        // 配额超限兜底：清理历史记录与多余日志，只保存纯净当前状态
        const minimal = {
          ...slim,
          history: [],
          dayAbilityLogs: [],
          // 📋 日志是复盘的生命线：配额吃紧时**截断到最近 150 条**而不是清空
          //    （清空 = 恢复对局后复盘"没有信息"，正是 2026-09-24 用户实测的缺陷形态）
          gameLogs: Array.isArray((slim as any).gameLogs)
            ? (slim as any).gameLogs.slice(-150)
            : [],
        };
        // 清理过期的游戏档案
        const records = loadGameRecords();
        if (records.length > 5) {
          try {
            window.localStorage.setItem(
              STORAGE_KEY,
              JSON.stringify(records.slice(0, 5))
            );
          } catch {}
        }
        window.localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(minimal));
      } else {
        throw innerError;
      }
    }
  } catch (error) {
    console.warn("Failed to save current snapshot:", error);
  }
}

/**
 * 把历史存档里残留的 `isAlive` 死亡标记迁移为统一的 `isDead`。
 *
 * 背景（2026-09-14 死亡标记统一）：
 *   项目曾同时使用 `isDead: true` 与 `isAlive: false` 表示「已死亡」。
 *   统一后全仓只认 `isDead`，但 **localStorage 里的旧快照**
 *   （尤其只写了 `isAlive: false` 的引擎路径，如 shabaloth/po/zombuul/assassin）
 *   若原样加载，会被当成**活人** → 死亡玩家复活、天亮播报错乱。
 *   因此在**加载边界**做一次性迁移，转换后不留 `isAlive` 字段。
 *
 * 幂等：已迁移过的快照再跑一次无变化。
 */
export function migrateLegacyDeathMarkers(
  snapshot: GameSnapshot | null
): GameSnapshot | null {
  if (!snapshot || !Array.isArray((snapshot as any).seats)) return snapshot;
  let touched = false;
  const seats = (snapshot as any).seats.map((seat: any) => {
    if (!seat || typeof seat !== "object") return seat;
    if (!("isAlive" in seat)) return seat;
    touched = true;
    const { isAlive, ...rest } = seat;
    // 旧语义：isAlive 明确为 false ⇒ 已死亡；否则沿用已有 isDead
    const isDead = isAlive === false ? true : rest.isDead === true;
    return { ...rest, isDead };
  });
  return touched ? ({ ...(snapshot as any), seats } as GameSnapshot) : snapshot;
}

/**
 * 读档兜底：给酒鬼 / 提线木偶补上「永久醉酒」。
 *
 * 为什么要在读档处也做（而不只在游戏开始处）：
 *   旧版本存档（或"未设伪装"的进行中对局）可能只有 `charadeRole` 而没有
 *   `statusEffects: [{ type:"drunk", permanent:true }]` → 中间件会判其能力**有效**
 *   → 信息类能力（如赏金猎人）**泄漏真值**。用户在**进行中的对局**里遇到的就是这种。
 * 幂等：已带该效果的座位原样保留。
 */
export function migrateCharadePermanentDrunk(
  snapshot: GameSnapshot | null
): GameSnapshot | null {
  if (!snapshot || !Array.isArray((snapshot as any).seats)) return snapshot;
  const seats = (snapshot as any).seats;
  const next = applyCharadePermanentDrunk(seats as any[]);
  return next === seats ? snapshot : ({ ...(snapshot as any), seats: next } as GameSnapshot);
}

/**
 * 从 localStorage 加载当前游戏快照
 */
export function loadCurrentSnapshot(): GameSnapshot | null {
  try {
    if (typeof window === "undefined") return null;
    const stored = window.localStorage.getItem(SNAPSHOT_KEY);
    if (!stored) return null;
    const snapshot = JSON.parse(stored);
    if (!isValidSnapshotShape(snapshot)) {
      console.warn("Invalid snapshot shape detected, clearing corrupted data");
      window.localStorage.removeItem(SNAPSHOT_KEY);
      return null;
    }
    // 🔧 死亡标记统一迁移（见 migrateLegacyDeathMarkers 注释）
    const migrated = migrateLegacyDeathMarkers(snapshot);
    // 🍺 酒鬼 / 提线木偶的「永久醉酒」兜底（见 utils/charadeSetup.ts 注释）：
    //   旧存档可能只落了伪装身份而没落 drunk 效果 → 信息类能力会泄漏真值。
    return migrateCharadePermanentDrunk(migrated);
  } catch (error) {
    console.error(
      "Failed to load current snapshot, clearing corrupted data:",
      error
    );
    // 数据损坏时清除 localStorage 中的快照
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(SNAPSHOT_KEY);
    }
    return null;
  }
}

/**
 * 清除当前游戏快照
 */
export function clearCurrentSnapshot(): void {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.removeItem(SNAPSHOT_KEY);
  } catch (error) {
    console.error("Failed to clear current snapshot:", error);
  }
}

/**
 * 生成唯一 ID
 */
export function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

const DEFAULT_TRAVELER_HOOK_CHOICES = {
  scapegoatSubstituteForId: null,
  gunslingerEligibleVoterIds: [],
  gunslingerTargetId: null,
  gunslingerWindowNight: null,
  gunslingerUsedNight: null,
  judgeUsedThisGame: false,
  butcherExtraExecutionDay: null,
  boneCollectorUsed: false,
  boneCollectorTargetId: null,
  baristaTargetId: null,
  baristaEffect: null,
  harlotTargetId: null,
  harlotAgreed: false,
  harlotDoomed: false,
  apprenticeGrantedRoleId: null,
  matronSwaps: [],
};

const DEFAULT_FABLED_STATE = {
  fibbinUsed: false,
  fibbinTargetId: null,
  angelProtectedSeatId: null,
  angelPunishedSeatId: null,
  revolutionaryPair: null,
  revolutionaryDisguiseUsed: false,
  sentinelOutsiderDelta: 0,
  spiritOfIvoryCapped: false,
  ferrymanLastDayResolved: false,
  toymakerAttackSkipped: false,
  revolutionaryDisguise: null,
  fiddlerPair: null,
  fiddlerWinner: null,
  fiddlerUsed: false,
  duchessVisitIds: [],
  duchessEvilCount: null,
};

function resolveRestoredScript(
  record: GameRecord,
  snap: Record<string, any>,
  builtinScripts: Script[]
): Script | undefined {
  if (snap.selectedScript?.id && Array.isArray(snap.selectedScript?.roleIds)) {
    return snap.selectedScript;
  }
  const byBuiltin = builtinScripts.find(
    (s) =>
      (snap.scriptId && s.id === snap.scriptId) ||
      s.name === (snap.scriptName || record.scriptName)
  );
  if (byBuiltin) return byBuiltin;
  if (typeof window !== "undefined") {
    try {
      const stored = window.localStorage.getItem(CUSTOM_SCRIPTS_KEY);
      if (stored) {
        const customList = JSON.parse(stored);
        if (Array.isArray(customList)) {
          const found = customList.find(
            (s: any) =>
              (snap.scriptId && s?.id === snap.scriptId) ||
              s?.name === (snap.scriptName || record.scriptName)
          );
          if (found) return found;
        }
      }
    } catch {
      // ignore corrupted customScripts
    }
  }
  return snap.selectedScript || undefined;
}

/**
 * 唯一事实来源：从 GameRecord.snapshot 构造安全、完整的状态恢复对象
 * 供 `app/page.tsx` 与 `useGameController.ts` 共用，避免双份逻辑分叉。
 */
export function buildRestoreUpdatesFromSnapshot(
  record: GameRecord,
  builtinScripts: Script[]
): Record<string, any> | null {
  if (!record?.snapshot || typeof record.snapshot !== "object") return null;
  const rawSnap = record.snapshot as Record<string, any>;
  const migratedSnap =
    (migrateCharadePermanentDrunk(
      migrateLegacyDeathMarkers(rawSnap as GameSnapshot)
    ) as Record<string, any>) || rawSnap;

  const rawNominators = migratedSnap.nominationRecords?.nominators;
  const rawNominees = migratedSnap.nominationRecords?.nominees;
  const restoredNominationRecords = {
    nominators: new Set<number>(
      Array.isArray(rawNominators)
        ? rawNominators
        : rawNominators instanceof Set
          ? Array.from(rawNominators)
          : []
    ),
    nominees: new Set<number>(
      Array.isArray(rawNominees)
        ? rawNominees
        : rawNominees instanceof Set
          ? Array.from(rawNominees)
          : []
    ),
  };

  const resolvedScript = resolveRestoredScript(
    record,
    migratedSnap,
    builtinScripts
  );
  const restoredHistory = Array.isArray(migratedSnap.history)
    ? safeJsonClone(migratedSnap.history)
    : [];

  const updates: Record<string, any> = {
    showIntroLoading: false,
    gamePhase: migratedSnap.gamePhase || migratedSnap.phase || "setup",
    nightCount: migratedSnap.nightCount ?? 1,
    hasCompletedFirstNight:
      migratedSnap.hasCompletedFirstNight ??
      (migratedSnap.nightCount ?? 1) > 1,
    seats: Array.isArray(migratedSnap.seats)
      ? safeJsonClone(migratedSnap.seats)
      : [],
    initialSeats: Array.isArray(migratedSnap.initialSeats)
      ? safeJsonClone(migratedSnap.initialSeats)
      : [],
    victorySnapshot: Array.isArray(migratedSnap.victorySnapshot)
      ? safeJsonClone(migratedSnap.victorySnapshot)
      : [],
    winResult: migratedSnap.winResult ?? null,
    winReason: migratedSnap.winReason ?? null,
    deadThisNight: Array.isArray(migratedSnap.deadThisNight)
      ? [...migratedSnap.deadThisNight]
      : [],
    executedPlayerId: migratedSnap.executedPlayerId ?? null,
    wakeQueueIds: Array.isArray(migratedSnap.wakeQueueIds)
      ? [...migratedSnap.wakeQueueIds]
      : [],
    currentWakeIndex: migratedSnap.currentWakeIndex ?? 0,
    selectedActionTargets: Array.isArray(migratedSnap.selectedActionTargets)
      ? [...migratedSnap.selectedActionTargets]
      : [],
    currentHint: migratedSnap.currentHint
      ? safeJsonClone(migratedSnap.currentHint)
      : { isPoisoned: false, guide: "", speak: "" },
    inspectionResult: migratedSnap.inspectionResult ?? null,
    inspectionResultKey: migratedSnap.inspectionResultKey ?? 0,
    todayDemonVoted: migratedSnap.todayDemonVoted ?? false,
    todayMinionNominated: migratedSnap.todayMinionNominated ?? false,
    todayExecutedId: migratedSnap.todayExecutedId ?? null,
    witchCursedId: migratedSnap.witchCursedId ?? null,
    witchActive: migratedSnap.witchActive ?? false,
    cerenovusTarget: migratedSnap.cerenovusTarget
      ? { ...migratedSnap.cerenovusTarget }
      : null,
    isVortoxWorld: migratedSnap.isVortoxWorld ?? false,
    fangGuConverted: migratedSnap.fangGuConverted ?? false,
    jugglerGuesses:
      migratedSnap.jugglerGuesses &&
      typeof migratedSnap.jugglerGuesses === "object"
        ? safeJsonClone(migratedSnap.jugglerGuesses)
        : {},
    evilTwinPair: migratedSnap.evilTwinPair
      ? { ...migratedSnap.evilTwinPair }
      : null,
    outsiderDiedToday: migratedSnap.outsiderDiedToday ?? false,
    gossipStatementToday: migratedSnap.gossipStatementToday ?? "",
    gossipTrueTonight: migratedSnap.gossipTrueTonight ?? false,
    gossipSourceSeatId: migratedSnap.gossipSourceSeatId ?? null,
    lilMonstaHolder: migratedSnap.lilMonstaHolder ?? null,
    yaggababblePhrase: migratedSnap.yaggababblePhrase ?? "",
    yaggababbleSpokenCountToday: migratedSnap.yaggababbleSpokenCountToday ?? 0,
    timer: migratedSnap.timer ?? 0,
    startTime: migratedSnap.startTime
      ? new Date(migratedSnap.startTime)
      : null,
    selectedRole: migratedSnap.selectedRole ?? null,
    spyDisguiseMode: migratedSnap.spyDisguiseMode ?? "default",
    spyDisguiseProbability: migratedSnap.spyDisguiseProbability ?? 0.8,
    poppyGrowerDead: migratedSnap.poppyGrowerDead ?? false,
    poppyGrowerRecognized: migratedSnap.poppyGrowerRecognized ?? false,
    goodExecutionsCount: migratedSnap.goodExecutionsCount ?? 0,
    fearmongerTargetId: migratedSnap.fearmongerTargetId ?? null,
    fearmongerNominated: migratedSnap.fearmongerNominated ?? false,
    storytellerExecuted: migratedSnap.storytellerExecuted ?? false,
    godfatherAdjustment: migratedSnap.godfatherAdjustment ?? 0,
    balloonistAdjustment: migratedSnap.balloonistAdjustment ?? 0,
    pukkaPoisonQueue: Array.isArray(migratedSnap.pukkaPoisonQueue)
      ? safeJsonClone(migratedSnap.pukkaPoisonQueue)
      : [],
    poChargeState:
      migratedSnap.poChargeState && typeof migratedSnap.poChargeState === "object"
        ? { ...migratedSnap.poChargeState }
        : {},
    usedOnceAbilities:
      migratedSnap.usedOnceAbilities &&
      typeof migratedSnap.usedOnceAbilities === "object"
        ? safeJsonClone(migratedSnap.usedOnceAbilities)
        : {},
    usedDailyAbilities:
      migratedSnap.usedDailyAbilities &&
      typeof migratedSnap.usedDailyAbilities === "object"
        ? safeJsonClone(migratedSnap.usedDailyAbilities)
        : {},
    balloonistKnownTypes:
      migratedSnap.balloonistKnownTypes &&
      typeof migratedSnap.balloonistKnownTypes === "object"
        ? safeJsonClone(migratedSnap.balloonistKnownTypes)
        : {},
    hasExecutedThisDay: migratedSnap.hasExecutedThisDay ?? false,
    votedThisRound: Array.isArray(migratedSnap.votedThisRound)
      ? [...migratedSnap.votedThisRound]
      : [],
    lastDuskExecution: migratedSnap.lastDuskExecution ?? null,
    currentDuskExecution: migratedSnap.currentDuskExecution ?? null,
    history: restoredHistory,
    historyIndex:
      typeof migratedSnap.historyIndex === "number"
        ? migratedSnap.historyIndex
        : restoredHistory.length - 1,
    reminderTokens:
      migratedSnap.reminderTokens &&
      typeof migratedSnap.reminderTokens === "object"
        ? safeJsonClone(migratedSnap.reminderTokens)
        : {},
    mayorRedirectTarget: migratedSnap.mayorRedirectTarget ?? null,
    damselGuessed: migratedSnap.damselGuessed ?? false,
    damselGuessUsedBy: Array.isArray(migratedSnap.damselGuessUsedBy)
      ? [...migratedSnap.damselGuessUsedBy]
      : [],
    klutzChoiceTarget: migratedSnap.klutzChoiceTarget ?? null,
    shamanKeyword: migratedSnap.shamanKeyword ?? null,
    shamanTriggered: migratedSnap.shamanTriggered ?? false,
    shamanConvertTarget: migratedSnap.shamanConvertTarget ?? null,
    autoRedHerringInfo: migratedSnap.autoRedHerringInfo ?? null,
    dayAbilityLogs: Array.isArray(migratedSnap.dayAbilityLogs)
      ? safeJsonClone(migratedSnap.dayAbilityLogs)
      : [],
    nominationMap:
      migratedSnap.nominationMap &&
      typeof migratedSnap.nominationMap === "object"
        ? { ...migratedSnap.nominationMap }
        : {},
    nominationRecords: restoredNominationRecords,
    mastermindFinalDay: migratedSnap.mastermindFinalDay ?? null,
    remainingDays: migratedSnap.remainingDays ?? null,
    goonDrunkedThisNight: migratedSnap.goonDrunkedThisNight ?? false,
    hadesiaChoices:
      migratedSnap.hadesiaChoices &&
      typeof migratedSnap.hadesiaChoices === "object"
        ? { ...migratedSnap.hadesiaChoices }
        : {},
    virginGuideInfo: migratedSnap.virginGuideInfo ?? null,
    voteRecords: Array.isArray(migratedSnap.voteRecords)
      ? safeJsonClone(migratedSnap.voteRecords)
      : [],
    seatNotes:
      migratedSnap.seatNotes && typeof migratedSnap.seatNotes === "object"
        ? { ...migratedSnap.seatNotes }
        : {},
    hadesiaChoiceEnabled: migratedSnap.hadesiaChoiceEnabled ?? false,
    lastExecutedPlayerId: migratedSnap.lastExecutedPlayerId ?? null,
    exileProposedToday: migratedSnap.exileProposedToday ?? null,
    gameLogs: Array.isArray(migratedSnap.gameLogs)
      ? safeJsonClone(migratedSnap.gameLogs)
      : Array.isArray(record.gameLogs)
        ? safeJsonClone(record.gameLogs)
        : [],
    activeFabled: Array.isArray(migratedSnap.activeFabled)
      ? safeJsonClone(migratedSnap.activeFabled)
      : [],
    travelers:
      Array.isArray(migratedSnap.travelers) &&
      migratedSnap.travelers.length === TRAVELER_MAX
        ? safeJsonClone(migratedSnap.travelers)
        : Array.from({ length: TRAVELER_MAX }, () => null),
    twilightStepIndex: migratedSnap.twilightStepIndex ?? 0,
    twilightVoteTargets: {
      bureaucratTargetId:
        migratedSnap.twilightVoteTargets?.bureaucratTargetId ?? null,
      thiefTargetId: migratedSnap.twilightVoteTargets?.thiefTargetId ?? null,
    },
    travelerHookChoices: {
      ...DEFAULT_TRAVELER_HOOK_CHOICES,
      ...(migratedSnap.travelerHookChoices || {}),
    },
    fabledState: {
      ...DEFAULT_FABLED_STATE,
      ...(migratedSnap.fabledState || {}),
    },
    travelerAlignments:
      migratedSnap.travelerAlignments &&
      typeof migratedSnap.travelerAlignments === "object"
        ? { ...migratedSnap.travelerAlignments }
        : {},
    beggarState: {
      tokens: migratedSnap.beggarState?.tokens ?? 0,
      donations: Array.isArray(migratedSnap.beggarState?.donations)
        ? [...migratedSnap.beggarState.donations]
        : [],
    },
    currentModal: null,
    contextMenu: null,
  };
  if (resolvedScript) {
    updates.selectedScript = resolvedScript;
  }
  return updates;
}
