/**
 * app/gameLogic.ts
 *
 * 说明：
 * - 这是给 Jest 的“纯逻辑”测试使用的一组最小核心函数。
 * - 运行时游戏逻辑主要在 hooks（例如 `src/hooks/useGameController.ts`）中；
 *   但单测不应依赖 React hooks，因此这里提供无副作用的纯函数实现。
 */

import { resolveEvilTwinPair } from "../src/utils/evilTwinHelper";
import {
  hasExecutionProof,
  hasTeaLadyProtection,
  isActorDisabledByPoisonOrDrunk,
  isBaristaCleared,
  isGoodAlignment,
} from "../src/utils/gameRules";
import { isSeatDisabled } from "../src/utils/seatDisabled";
import { isProtectedByAliveLeechHost } from "../src/utils/leechHostRule";
import {
  isTravelerEvil,
  listAliveTravelerSlots,
  type TravelerAlignments,
} from "../src/utils/travelerSlots";
import {
  resolveMastermindExtraDay,
  shouldEnterMastermindExtraDay,
} from "../src/utils/mastermindRule";
import { resolveScriptAutoEvilWin } from "../src/utils/scriptSpecialRules";
import { isVortoxWorldActive } from "../src/utils/vortoxWorld";
import { auditWinResult } from "../src/utils/winConditions/winAudit";
import {
  GOOD_TWIN_EXECUTED_REASON,
  makeWinResult,
  SAINT_EXECUTED_REASON,
  type WinEvidence,
  type WinReasonCode,
} from "../src/utils/winConditions/winReasonCodes";
import type { GamePhase, Role, Seat } from "./data";
import { roles } from "./data";

// --- 类型定义 ---

export type Faction = "Good" | "Evil";

export interface GameEndResult {
  isGameOver: boolean;
  winner: Faction | null; // null 表示游戏未结束
  reason: string | null;
  /**
   * ⭐ 2026-10-21：主谋「额外一夜一昼」标记。
   * 由 `processGameEvent` 转成 `nextActionHint = "MASTERMIND_EXTRA_DAY"`，
   * 供调用方（`useLogicDispatcher`）激活 `mastermindFinalDay` 状态。
   */
  extraDay?: boolean;
  /**
   * ⭐ 2026-11-01：终局原因码（唯一事实源 `utils/winConditions/winReasonCodes`）。
   * 只有 `isGameOver === true` 的结果才允许携带；用于测试断言「判胜可被状态严格证明」，
   * 以及复盘/日志溯源。禁止在注册表之外新造原因字符串。
   */
  reasonCode?: WinReasonCode;
  /**
   * ⭐ 2026-11-01：判胜证据（见 `WinEvidence`）。
   * 每个 reasonCode 都声明了必须携带的证据字段；证据不足**不允许**判胜
   * （属性测试 `winConditionSoundness.test.ts` 会对此做泛化断言）。
   */
  evidence?: WinEvidence;
}

export interface NightActionSnapshot {
  // Meta
  roleId: string;
  index: number;

  // Constraints (The "Truth")
  targetLimit: { min: number; max: number };
  canSelectDead: boolean;
  canSelectSelf: boolean;
  validTargetIds: number[]; // Pre-calculated list of selectable seats

  // UI Helpers (Pre-calculated)
  guideText: string;
  actionText: string;

  interaction?: {
    type: "choose_player" | "confirm" | "other";
    amount: number; // Legacy support
  };
}

export interface GameStateSnapshot {
  seats: Seat[];
  gamePhase: GamePhase;
  winner: Faction | null;
  winReason: string | null;
  /**
   * ⭐ 2026-11-01：判胜溯源透传（`checkGameEnd` 的唯一事实源输出）。
   * 生产 UI / 日志 / 复盘读这里即可知道「凭什么判胜」，
   * 避免注册表只活在单测里（审计发现：旧实现把它们丢弃了）。
   */
  reasonCode?: WinReasonCode;
  evidence?: WinEvidence;
  nextActionHint?: string;
  // Logs generated during this pure transition
  logs: string[];
}

// Context for logic decisions that depend on external state
export interface GameContext {
  isMastermindActive?: boolean;
  /**
   * 当前是否处于「主谋额外白天」——与 `isMastermindActive`（主谋在场）**不同**：
   * 前者只在恶魔死于处决后的那一个白天为 true。二者混用会导致
   * 「主谋在场 + 普通平安日 ⇒ 邪恶获胜」这种误判。
   */
  isMastermindExtraDay?: boolean;
  todayHasExecution?: boolean;
  damselGuessed?: boolean;
  klutzGuessedEvil?: boolean;
  isVortoxWorld?: boolean;
  evilTwinPair?: {
    goodId?: number;
    evilId?: number;
    goodSeatId?: number;
    evilSeatId?: number;
  } | null;
  executedSeatId?: number | null; // For historical context if needed
  isMoonchildActive?: boolean;
  pacifistSaves?: boolean;
  // 利维坦相关状态
  leviathanDay?: number; // 当前是第几个白天（从1开始）
  goodExecutionsCount?: number; // 善良玩家被处决的数量
  // 恐惧之灵相关状态
  fearmongerTargetId?: number | null; // 恐惧之灵选定的目标
  fearmongerNominated?: boolean; // 恐惧之灵是否已提名目标
  // 异端分子相关状态
  hereticActive?: boolean; // 异端分子是否在场且生效
  /**
   * ⭐ 2026-09-22 新增：**剧本级特殊规则**（见 `src/utils/scriptSpecialRules.ts`）。
   * 由 `useLogicDispatcher::checkGameOver` 注入，判据**不在本文件硬编码**。
   */
  scriptSpecialRules?: {
    demonCannotKill?: boolean;
    evilAutoWinOnEnteringNight?: number;
  } | null;
  /** 当前 `nightCount`（剧本级「固定天数后自动获胜」判据需要） */
  nightCount?: number;
  // 无神论者相关状态
  atheistPresent?: boolean; // 无神论者是否在场
  storytellerExecuted?: boolean; // 说书人是否被处决
  // 炸弹人相关状态
  boomdandyExploded?: boolean; // 炸弹人是否已爆炸
  boomdandyVoteTied?: boolean; // 炸弹人爆炸后的投票是否平局
  // 祖母与利维坦
  grandmotherGrandchildId?: number | null; // 祖母的孙子ID（用于检查）
  // 异教领袖全体入教一致同意
  cultLeaderUnanimousSeatId?: number | null;
  // 戏法师公开猜测全部命中
  conjurerCorrectSeatId?: number | null;
  // 旅行者槽位与阵营（state.travelers 不在 seats 中，镇长三人胜与全邪恶判定需计入）
  travelers?: (Role | null)[] | null;
  travelerAlignments?: TravelerAlignments;
}

export type GameAction =
  | {
      type: "KILL_PLAYER";
      targetId: number;
      source: string;
      killerRoleId?: string;
      force?: boolean;
    }
  | { type: "EXECUTE_PLAYER"; targetId: number }
  | {
      type: "CHECK_GAME_OVER";
      executedId?: number;
      lastAction?: "execution" | "night_death" | "check_phase";
      context?: GameContext;
    }
  | { type: "IMP_STAR_PASS"; oldImpId: number; newImpId: number }
  | { type: "DECLARE_MAYOR_WIN" };

export function processGameEvent(
  currentSeats: Seat[],
  currentPhase: GamePhase,
  action: GameAction,
  externalContext: GameContext = {} // Use this context for game over checks
): GameStateSnapshot {
  // 1. Deep Clone State
  const nextSeats: Seat[] = JSON.parse(JSON.stringify(currentSeats));
  const logs: string[] = [];
  const nextPhase = currentPhase;
  let winner: Faction | null = null;
  let winReason: string | null = null;
  let nextActionHint: string | undefined;

  // MERGE Context: Action-specific context takes precedence over global external context
  const context = {
    ...externalContext,
    ...(action.type === "CHECK_GAME_OVER" ? action.context : {}),
  };

  // 2. Process Action
  switch (action.type) {
    case "KILL_PLAYER": {
      const target = nextSeats.find((s) => s.id === action.targetId);
      if (!target) break;

      // Skip if already dead (unless zombuul logic handled inside)
      if (target.isDead) {
        if (target.role?.id !== "zombuul" || target.isZombuulTrulyDead) {
          break;
        }
      }

      const source = action.source;
      const killerRoleId = action.killerRoleId;

      // --- Protection Checks ---
      // 1. Sailor (Health immunity)
      if (
        target.role?.id === "sailor" &&
        !isActorDisabledByPoisonOrDrunk(target)
      ) {
        logs.push(`🍺 ${target.id + 1}号 [水手] 免疫死亡`);
        break;
      }
      // 2. Fool (First death immunity)
      if (target.role?.id === "fool" && killerRoleId !== "assassin") {
        const alreadyTriggered = (target.statusDetails || []).some((d) =>
          d.includes("弄臣免死已触发")
        );
        if (!alreadyTriggered && !isActorDisabledByPoisonOrDrunk(target)) {
          target.statusDetails = [
            ...(target.statusDetails || []),
            "弄臣免死已触发",
          ];
          logs.push(`🃏 ${target.id + 1}号 [弄臣] 免死一次`);
          break;
        }
      }
      // 3. Soldier (Demon immunity)
      if (
        source === "demon" &&
        target.role?.id === "soldier" &&
        !isActorDisabledByPoisonOrDrunk(target)
      ) {
        logs.push(`🛡️ ${target.id + 1}号 [士兵] 免疫恶魔攻击`);
        break;
      }
      // 4. Protected Checks (Monk, Innkeeper, etc.)
      if (target.isProtected && target.protectedBy !== null) {
        const protector = nextSeats.find((s) => s.id === target.protectedBy);
        if (protector) {
          const pid = protector.role?.id;
          // 保护者自己中毒/醉酒时，保护不生效
          if (
            pid === "monk" &&
            source === "demon" &&
            !isActorDisabledByPoisonOrDrunk(protector)
          ) {
            logs.push(`🛡️ ${target.id + 1}号 被僧侣保护`);
            break;
          }
          if (
            pid === "innkeeper" &&
            source !== "execution" &&
            !isActorDisabledByPoisonOrDrunk(protector)
          ) {
            logs.push(`🛡️ ${target.id + 1}号 被旅店老板保护`);
            break;
          }
        }
      }
      // 5. Tea Lady
      if (
        killerRoleId !== "assassin" &&
        hasTeaLadyProtection(target, nextSeats)
      ) {
        logs.push(`🛡️ ${target.id + 1}号 被茶艺师保护`);
        break;
      }

      // --- Apply Death ---
      // Zombuul Logic
      if (target.role?.id === "zombuul") {
        const zombuulLives = target.zombuulLives ?? 1;
        const isTrulyDead = target.isZombuulTrulyDead;
        const isFirstDeath = !target.isFirstDeathForZombuul;

        if (isFirstDeath && zombuulLives > 0 && !isTrulyDead) {
          target.isDead = false; // Remains "Alive" physically
          target.isFirstDeathForZombuul = true;
          target.zombuulLives = zombuulLives - 1;
          target.statusDetails = [...(target.statusDetails || []), "僵怖假死"];
          logs.push(`${target.id + 1}号(僵怖) 假死`);
        } else {
          target.isDead = true;
          target.isZombuulTrulyDead = true;
          target.zombuulLives = 0;
          logs.push(`${target.id + 1}号(僵怖) 真正死亡`);

          // Trigger death events for Zombuul true death
          handlePostDeathTriggers(
            target,
            nextSeats,
            logs,
            action.source || "unknown"
          );
        }
      } else {
        target.isDead = true;
        logs.push(`${target.id + 1}号 死亡`);

        // Trigger death events
        handlePostDeathTriggers(
          target,
          nextSeats,
          logs,
          action.source || "unknown"
        );
      }

      // --- Side Effects (Hint for Modal) ---
      /**
       * 🔴 2026-10-22 修复（两处）：
       *   ① 判据写的是 `barber_mr` —— **全仓不存在这个角色 id**（真实 id = `barber`，
       *      见 `src/roles/outsider/barber.ts`）⇒ 交换窗从不弹出。
       *   ② 只在 `KILL_PLAYER` 分支判，`EXECUTE_PLAYER` 分支没有
       *      ⇒ 官方「如果你死亡」（**不分死因**）被缩成了「只在夜杀时」。
       */
      if (
        target.role?.id === "barber" &&
        (isBaristaCleared(target) || !isSeatDisabled(target, nextSeats))
      ) {
        nextActionHint = "BARBER_SWAP_NEEDED";
        logs.push("理发师死亡，触发交换");
      }

      break;
    }
    case "EXECUTE_PLAYER": {
      const target = nextSeats.find((s) => s.id === action.targetId);
      if (!target) break;

      // 1. Tea Lady
      if (hasTeaLadyProtection(target, nextSeats)) {
        logs.push(`🛡️ ${target.id + 1}号 被茶艺师保护，免于处决`);
        nextActionHint = "EXECUTION_BLOCKED";
        break;
      }

      // 2. Pacifist
      const activePacifist = nextSeats.find(
        (s) =>
          s.role?.id === "pacifist" &&
          !s.isDead &&
          !isActorDisabledByPoisonOrDrunk(s)
      );
      if (activePacifist && isGoodAlignment(target)) {
        // Pure logic heuristic: Use context flag
        if (context.pacifistSaves) {
          logs.push(`☮️ ${target.id + 1}号 被和平主义者救下`);
          nextActionHint = "PACIFIST_SAVED";
          break;
        }
      }

      // 3. Generic Execution Proof
      if (hasExecutionProof(target)) {
        logs.push(`🛡️ ${target.id + 1}号 免于处决`);
        nextActionHint = "EXECUTION_BLOCKED";
        break;
      }

      // 4. Lleech host alive protection
      if (isProtectedByAliveLeechHost(nextSeats, target, "execution")) {
        logs.push(`🩸 ${target.id + 1}号(痢蛭) 的宿主仍存活，免于处决`);
        nextActionHint = "EXECUTION_BLOCKED";
        break;
      }

      // Execute
      target.isDead = true;
      target.isSentenced = true;
      if (
        target.role?.id === "zombuul" &&
        ((target.zombuulLives ?? 1) <= 0 ||
          target.isFirstDeathForZombuul === true ||
          target.isZombuulTrulyDead === true)
      ) {
        target.isZombuulTrulyDead = true;
        target.zombuulLives = 0;
      }
      logs.push(`${target.id + 1}号 被处决`);

      // Trigger death events
      handlePostDeathTriggers(target, nextSeats, logs, "execution");

      // 🪒 理发师：官方「如果你死亡，在当晚，说书人可以选择两名玩家：他们交换角色」
      //   ⇒ 死因不限（处决同样触发）。此前这里缺判据，只有 KILL_PLAYER 分支有（且 id 写错）。
      if (
        target.role?.id === "barber" &&
        (isBaristaCleared(target) || !isSeatDisabled(target, nextSeats))
      ) {
        nextActionHint = "BARBER_SWAP_NEEDED";
        logs.push("理发师死亡，触发交换");
      }
      break;
    }
    case "CHECK_GAME_OVER": {
      // Logic handled below
      break;
    }
    case "IMP_STAR_PASS": {
      const oldImp = nextSeats.find((s) => s.id === action.oldImpId);
      const newImp = nextSeats.find((s) => s.id === action.newImpId);

      if (!oldImp) break;

      // 1. Kill old Imp
      oldImp.isDead = true;
      logs.push(`${oldImp.id + 1}号(小恶魔) 选择自杀`);

      // 2. Pass to new Imp
      if (newImp) {
        const impRole = roles.find((r) => r.id === "imp");
        if (impRole) {
          newImp.role = impRole;
          newImp.displayRole = impRole; // Update display too? Usually UI handles display.
          newImp.isDemonSuccessor = true;
          newImp.statusDetails = [...(newImp.statusDetails || []), "小恶魔传"];
          logs.push(`${oldImp.id + 1}号(小恶魔) 传位给 ${newImp.id + 1}号`);
        }
      }
      // Note: Wake Queue cleanup and DeadThisNight update must be handled by Controller side effects
      break;
    }
    case "DECLARE_MAYOR_WIN": {
      winner = "Good";
      winReason = "镇长身份获胜";
      break;
    }
  }

  // 3. Universal Game Over Check
  let lastActionType: "execution" | "night_death" | "check_phase" =
    "check_phase";
  let executedId: number | null = null;

  if (action.type === "EXECUTE_PLAYER") {
    lastActionType = "execution";
    executedId = action.targetId;
  } else if (action.type === "KILL_PLAYER" && action.source === "demon") {
    lastActionType = "night_death";
  } else if (action.type === "CHECK_GAME_OVER" && action.lastAction) {
    lastActionType = action.lastAction;
    executedId = action.executedId ?? null;
  }

  const result = checkGameEnd(nextSeats, lastActionType, executedId, context);
  winner = result.winner;
  winReason = result.reason;
  if (result.extraDay) nextActionHint = "MASTERMIND_EXTRA_DAY";

  return {
    seats: nextSeats,
    gamePhase: nextPhase,
    winner,
    winReason,
    reasonCode: result.reasonCode,
    evidence: result.evidence,
    logs,
    nextActionHint,
  };
}

// --- 基础辅助函数 ---

export function initializeSeats(count: number): Seat[] {
  if (count <= 0) return [];
  return Array.from({ length: count }).map((_, idx) => ({
    id: idx,
    role: null,
    displayRole: null,
    charadeRole: null,
    apparentDemonRole: null,
    isDead: false,
    hasGhostVote: true,
    isEvilConverted: false,
    isGoodConverted: false,
    isDrunk: false,
    isPoisoned: false,
    isProtected: false,
    protectedBy: null,
    isRedHerring: false,
    isFortuneTellerRedHerring: false,
    isSentenced: false,
    masterId: null,
    hasUsedSlayerAbility: false,
    hasUsedDayAbility: false,
    hasUsedVirginAbility: false,
    hasBeenNominated: false,
    isDemonSuccessor: false,
    hasAbilityEvenDead: false,
    statusDetails: [],
    statuses: [],
    grandchildId: null,
    isGrandchild: false,
    isFirstDeathForZombuul: false,
    isZombuulTrulyDead: false,
    zombuulLives: 1,
  }));
}

export function allPlayersHaveRoles(seats: Seat[]): boolean {
  return seats.every((s) => !!s.role);
}

export function assignRoles(seats: Seat[], roleIds: string[]): Seat[] {
  if (seats.length !== roleIds.length) {
    throw new Error(
      `座位数量(${seats.length})与角色数量(${roleIds.length})不匹配`
    );
  }

  return seats.map((s, idx) => {
    const id = roleIds[idx];
    const role = roles.find((r) => r.id === id);
    if (!role) throw new Error(`找不到角色ID: ${id}`);
    return {
      ...s,
      role,
      // Drunk：默认标记为醉酒（测试用）
      isDrunk: id === "drunk" || id === "drunk_mr" ? true : s.isDrunk,
    };
  });
}

export function killPlayer(
  seats: Seat[],
  targetId: number,
  _options?: { isNightPhase?: boolean; checkProtection?: boolean }
): Seat[] {
  return seats.map((s) => (s.id === targetId ? { ...s, isDead: true } : s));
}

export function getAlivePlayerCount(seats: Seat[]): number {
  return seats.filter((s) => !s.isDead).length;
}

export function getDeadPlayerCount(seats: Seat[]): number {
  return seats.filter((s) => s.isDead).length;
}

export function canUseAbility(seat: Seat): boolean {
  if (!seat.role) return false;
  if (seat.isDead && !seat.hasAbilityEvenDead) return false;
  return true;
}

/**
 * 判断玩家是否属于邪恶阵营
 * (基于角色类型或转正状态，军团视为邪恶)
 */
export function isPlayerEvil(seat: Seat): boolean {
  if (seat.isEvilConverted) return true;
  if (seat.isGoodConverted) return false;
  if (!seat.role) return false;
  // 默认规则：恶魔(demon)、爪牙(minion)或军团(legion)是邪恶的
  return (
    seat.role.type === "demon" ||
    seat.role.type === "minion" ||
    seat.role.id === "legion"
  );
}

export function hasExplicitLilMonstaHolder(seats: Seat[]): boolean {
  return seats.some(
    (s) =>
      (s as any).isLilMonstaHolder === true ||
      Boolean(s.statusDetails?.includes("is_lil_monsta"))
  );
}

export function isPlayerDemon(seat: Seat, allSeats?: Seat[]): boolean {
  if (!seat) return false;
  if (
    (seat as any).isLilMonstaHolder === true ||
    seat.statusDetails?.includes("is_lil_monsta")
  ) {
    return true;
  }
  if (!seat.role) return false;
  // 若已明确指定小怪宝照看者，则只有照看者「是恶魔」，空置的小怪宝占位座不再独立充当恶魔
  if (
    seat.role.id === "lil_monsta" &&
    allSeats &&
    hasExplicitLilMonstaHolder(allSeats)
  ) {
    return false;
  }
  return seat.role.type === "demon" || seat.role.id === "legion";
}

export function isPlayerMinion(seat: Seat): boolean {
  if (!seat.role) return false;
  return seat.role.type === "minion" || seat.role.id === "legion";
}

// --- 核心胜负判定逻辑 (Priority Pyramid) ---

/**
 * 检查游戏是否结束及胜负方
 * @param seats 当前座位状态
 * @param lastAction 导致检查的最后一个动作
 * @param executedPlayerId 如果是处决，被处决的玩家ID
 * @param options 其他选项：主谋状态、特殊猜测状态、旋涡状态等
 *
 * ⚠️ 实现体命名为 `checkGameEndCore`：**唯一对外入口是下方的 `checkGameEnd`**
 *   包装函数，它在返回前把终局结果交给 `winAudit.auditWinResult` 观测
 *   （reasonCode 未登记 / winner 与 side 不一致 / 证据缺失 ⇒ 立刻告警并留痕）。
 *   新增判胜分支时**不要**直接 return 到外部，走 `makeWinResult` 即可被审计覆盖。
 */
function hasActiveHereticInSeats(
  seats: Seat[],
  hereticActiveOpt?: boolean
): boolean {
  if (hereticActiveOpt) return true;
  return seats.some(
    (s) =>
      (s.role?.id === "heretic" ||
        (s as any).philosopherGainedRole === "heretic" ||
        (s as any).grantedRoleId === "heretic") &&
      (isBaristaCleared(s) || !isSeatDisabled(s, seats))
  );
}

function checkGameEndCore(
  seats: Seat[],
  lastAction: "execution" | "night_death" | "check_phase",
  executedPlayerId: number | null = null,
  options: GameContext = {}
): GameEndResult {
  const raw = checkGameEndRaw(seats, lastAction, executedPlayerId, options);
  if (!raw.isGameOver) return raw;
  if (!hasActiveHereticInSeats(seats, options.hereticActive)) return raw;
  const flippedCode: WinReasonCode =
    raw.winner === "Good" ? "HERETIC_SWAP_EVIL_WIN" : "HERETIC_SWAP_GOOD_WIN";
  const flippedSideLabel = raw.winner === "Good" ? "邪恶阵营" : "善良阵营";
  return makeWinResult(
    flippedCode,
    `异端分子对调胜负：原【${raw.reason}】反转为${flippedSideLabel}获胜`,
    {
      trigger: `heretic_swap:${raw.reasonCode ?? raw.reason ?? "game_over"}`,
    }
  );
}

function checkGameEndRaw(
  seats: Seat[],
  lastAction: "execution" | "night_death" | "check_phase",
  executedPlayerId: number | null = null,
  options: GameContext = {}
): GameEndResult {
  const {
    isMastermindActive: isMastermindActiveOpt,
    isMastermindExtraDay = false,
    damselGuessed = false,
    klutzGuessedEvil = false,
    isVortoxWorld = false,
    evilTwinPair,
    leviathanDay = 0,
    goodExecutionsCount = 0,
    fearmongerTargetId = null,
    fearmongerNominated = false,
    hereticActive = false,
    atheistPresent = false,
    storytellerExecuted = false,
    boomdandyExploded = false,
    boomdandyVoteTied = false,
    grandmotherGrandchildId = null,
    cultLeaderUnanimousSeatId = null,
    conjurerCorrectSeatId = null,
    travelers = null,
    travelerAlignments = null,
  } = options;

  // 0. 特殊即时胜利/失败触发 (未在金字塔中明确列出，但属于即时结算，置于顶层)
  if (damselGuessed) {
    return makeWinResult("DAMSEL_GUESSED", "爪牙猜中落难少女", {
      trigger: "damselGuessed",
    });
  }
  if (klutzGuessedEvil) {
    return makeWinResult("KLUTZ_GUESSED_EVIL", "呆瓜误判", {
      trigger: "klutzGuessedEvil",
    });
  }
  if (
    cultLeaderUnanimousSeatId !== undefined &&
    cultLeaderUnanimousSeatId !== null
  ) {
    const clSeat = seats.find((s) => s.id === cultLeaderUnanimousSeatId);
    const clEffective =
      Boolean(clSeat) &&
      (isBaristaCleared(clSeat) || !isSeatDisabled(clSeat, seats));
    const hasCultAbility =
      Boolean(clSeat) &&
      !clSeat!.isDead &&
      (clSeat!.role?.id === "cult_leader" ||
        (clSeat as any).philosopherGainedRole === "cult_leader" ||
        (clSeat as any).grantedRoleId === "cult_leader") &&
      clEffective;
    if (hasCultAbility && clSeat) {
      const clIsEvil = isPlayerEvil(clSeat);
      return clIsEvil
        ? makeWinResult(
            "CULT_LEADER_EVIL_WIN",
            "异教领袖（邪恶阵营）提议入教获全体善良玩家同意，邪恶阵营获胜",
            {
              cultLeaderSeatId: clSeat.id,
              trigger: "cultLeaderUnanimousAgreement_evil",
            }
          )
        : makeWinResult(
            "CULT_LEADER_GOOD_WIN",
            "异教领袖提议入教获全体善良玩家同意，善良阵营获胜",
            {
              cultLeaderSeatId: clSeat.id,
              trigger: "cultLeaderUnanimousAgreement_good",
            }
          );
    }
  }

  if (
    conjurerCorrectSeatId !== undefined &&
    conjurerCorrectSeatId !== null
  ) {
    const conjurerSeat = seats.find((s) => s.id === conjurerCorrectSeatId);
    const conjurerEffective =
      Boolean(conjurerSeat) &&
      (isBaristaCleared(conjurerSeat) || !isSeatDisabled(conjurerSeat, seats));
    const hasConjurerAbility =
      Boolean(conjurerSeat) &&
      !conjurerSeat!.isDead &&
      conjurerSeat!.role?.id === "conjurer" &&
      conjurerEffective;
    if (hasConjurerAbility && conjurerSeat) {
      return makeWinResult(
        "CONJURER_GUESS_CORRECT",
        "戏法师公开猜测命中全部恶魔与爪牙，善良阵营获胜",
        { conjurerSeatId: conjurerSeat.id, trigger: "conjurerGuessCorrect" }
      );
    }
  }

  /**
   * ⭐ 2026-09-22 新增：**剧本级特殊规则 —— 「固定天数后自动获胜」**
   * ------------------------------------------------------------------
   * 官方（游园惊梦）简介逐字：「恶魔不会在夜晚攻击，**但是会在固定的天数后自动获胜**。」
   *   该剧本的官方 wiki 页面只有简介、无规则细节 ⇒ 天数与判定时点由**用户裁定**
   *   （2026-09-22）：天数可配置（默认 3）、判定时点 = **进入第 N+1 个夜晚时**。
   * 判据唯一事实源：`src/utils/scriptSpecialRules.ts::resolveScriptAutoEvilWin`。
   * ⚠️ 恶魔已死时不触发（让官方「恶魔死 ⇒ 善良胜」优先）。
   */
  const scriptAutoEvilWin = resolveScriptAutoEvilWin({
    script:
      options.scriptSpecialRules != null
        ? { specialRules: options.scriptSpecialRules }
        : null,
    nightCount: options.nightCount ?? 0,
    demonAlive: seats.some((s) => !s.isDead && isPlayerDemon(s, seats)),
  });
  if (scriptAutoEvilWin) {
    return makeWinResult("SCRIPT_AUTO_EVIL_WIN", scriptAutoEvilWin, {
      trigger: scriptAutoEvilWin,
      nightCount: options.nightCount ?? 0,
    });
  }

  const aliveSeats = seats.filter((s) => !s.isDead);
  const aliveCount = aliveSeats.length;
  const aliveTravelerSlots = travelers ? listAliveTravelerSlots(travelers) : [];
  const aliveTravelerSlotCount = aliveTravelerSlots.length;
  const aliveGoodTravelerCount = aliveTravelerSlots.filter(
    (slot) => !isTravelerEvil(travelerAlignments, slot.index)
  ).length;

  /**
   * 🧠 主谋「是否生效」的**兜底自算**（2026-10-22 真凶修复）。
   *
   * 🔴 缺陷：`isMastermindActive` 默认 `false`，完全依赖**调用方**在
   *   `GameAction.context` 里显式传值。而判胜有**两个入口**：
   *     · `useLogicDispatcher.checkGameOver` —— 传了（算得很细，含中毒）；
   *     · `useLogicDispatcher.logicDispatch` 处理 `EXECUTE_PLAYER` —— **没传**。
   *   于是处决恶魔那一刻 `logicDispatch` 先判：「恶魔已被彻底消灭 ⇒ 善良胜」
   *   （探针实证：`{"action":"EXECUTE_PLAYER","winner":"Good","hint":null}`），
   *   主谋分支根本没被执行；等 `checkGameOver` 再判时已经晚了。
   *
   * 修法：调用方给值就以调用方为准；**没给就按座位真值自算**
   *   （存活 + 非中毒 + 非醉酒 —— 与 `computeIsPoisoned` 的口径一致）。
   *   这样任何新增的判胜入口都不会再漏掉主谋。
   */
  const isSeatEffective = (s: Seat) =>
    isBaristaCleared(s) || !isSeatDisabled(s, seats);
  const isMastermindActive =
    isMastermindActiveOpt ??
    seats.some(
      (s) => s.role?.id === "mastermind" && !s.isDead && isSeatEffective(s)
    );

  const hasLegionInPlay = seats.some((s) => s.role?.id === "legion");

  // --- 1. 【第一优先级】检查恶魔是否全灭 (包含红唇女郎、僵尸、军团、小怪宝照看者等) ---
  const livingDemons = aliveSeats.filter((s) => isPlayerDemon(s, seats));
  // 统计“死而未僵”的恶魔 (僵尸 Zombuul 特判)
  // 官方【吟游诗人#2】：「僵怖被处决且第一次死亡。善良阵营获胜，因为僵怖醉酒，因而没有任何能力。」
  // 醉酒/中毒的僵怖失去假死能力，不能算作存活恶魔。
  const zombuulActive = seats.filter(
    (s) =>
      s.role?.id === "zombuul" &&
      s.isDead &&
      !s.isZombuulTrulyDead &&
      isSeatEffective(s)
  );
  const totalEffectiveDemons = livingDemons.length + zombuulActive.length;

  // 1.1 恶魔全灭 -> 好人获胜 (除非受阻)
  if (totalEffectiveDemons === 0) {
    // 官方【无神论者】：无邪恶角色在场，恶魔数量为0是预设状态；处决说书人时善良才获胜；
    // 未处决说书人时仅跳过“恶魔全灭 ⇒ 善良胜”，不得短路后方圣徒/两人阈值/镇长和平等通用终局。
    if (atheistPresent) {
      if (storytellerExecuted) {
        return makeWinResult(
          "ATHEIST_STORYTELLER_EXECUTED",
          "无神论者：说书人被处决，善良阵营获胜",
          { trigger: "storytellerExecuted_withAtheist" }
        );
      }
    } else {
      // M-15：LEGION_ALL_DEAD 不再提前 return —— 必须像其他恶魔全灭一样
      // 先经过下方镜像双子阻挡检查与主谋逻辑，再在最终分支落 LEGION_ALL_DEAD。

      // 特例：主谋 (Mastermind) 触发用于在处决导致恶魔死亡时延续游戏
      if (lastAction === "execution") {
        const demoSeat = seats.find((s) => s.id === executedPlayerId);
        const demonDied = Boolean(demoSeat && isPlayerDemon(demoSeat, seats));
        // 唯一判据：utils/mastermindRule
        if (
          shouldEnterMastermindExtraDay({
            mastermindActive: isMastermindActive,
            demonDiedByExecution: demonDied,
          })
        ) {
          return {
            isGameOver: false,
            winner: null,
            reason: "主谋使游戏在恶魔死后继续（额外一夜一昼）",
            extraDay: true,
          };
        }

        // 🔴 主谋额外一天结算：恶魔死后的额外白天中发生处决 ⇒ 其阵营落败
        // 官方【主谋#1】：「沙巴洛斯死亡。在下一个白天，教授被处决且死亡。邪恶阵营获胜。」
        // 官方【主谋#2】：「珀死亡。在下一个白天，教父被处决...由于一名邪恶玩家被处决，善良阵营获胜。」
        if (isMastermindExtraDay && isMastermindActive) {
          const r = resolveMastermindExtraDay(demoSeat as any);
          return makeWinResult(
            r.winner === "evil"
              ? "MASTERMIND_EXECUTION_EVIL_WINS"
              : "MASTERMIND_EXECUTION_GOOD_WINS",
            r.reason,
            {
              executedSeatId: executedPlayerId,
              executedRoleId: demoSeat?.role?.id ?? null,
              mastermindSeatId:
                seats.find(
                  (s) =>
                    s.role?.id === "mastermind" &&
                    !s.isDead &&
                    isSeatEffective(s)
                )?.id ?? null,
            }
          );
        }
      }

      // 检查邪恶双子阻挡（唯一事实源：utils/evilTwinHelper 的**严格**解析）
      let goodWinBlockedByTwin = false;
      //
      // ⚠️ 失败关闭（2026-11-01 P0 复盘）：恶魔已死 + 场上仍有存活镜像双子，但配对
      //   **无证据**（unresolved）时，既不能判善良胜、也不能落到下方「仅剩 2 人 ⇒ 邪恶胜」——
      //   两个结论都依赖"善良双子是谁 / 是否存活"这一无法证明的事实。
      //   ⇒ 不结束对局，交还说书人指定配对（UI 有指定入口），这才是 fail-closed。
      const livingEvilTwin = seats.find(
        (s) =>
          s.role?.id === "evil_twin" && !s.isDead && !s.isPoisoned && !s.isDrunk
      );
      if (livingEvilTwin) {
        const twin = resolveEvilTwinPair(seats, evilTwinPair);
        if (!twin.resolved) {
          return {
            isGameOver: false,
            winner: null,
            reason:
              "恶魔已死，但镜像双子配对未指定，无法判定胜负（请说书人指定对立善良双子）",
          };
        }
        // 配对有证据：善良双子存活 ⇒ 善良无法获胜（官方 "Good can't win if you both live."），
        // 游戏继续（好人还需处决邪恶双子），交由下方人数阈值收口。
        if (twin.goodTwinSeat && !twin.goodTwinSeat.isDead) {
          goodWinBlockedByTwin = true;
        }
      }

      if (!goodWinBlockedByTwin) {
        return makeWinResult(
          hasLegionInPlay ? "LEGION_ALL_DEAD" : "DEMON_ALL_DEAD",
          hasLegionInPlay ? "所有军团已被彻底消灭" : "恶魔已被彻底消灭",
          {
            livingDemonCount: 0,
            aliveCount,
          }
        );
      }
      // ⚠️ 被双子阻止 → 善良**无法**获胜，但**不代表**邪恶立刻获胜：
      //    官方 Evil Twin："Good can't win if you both live."
      //      → 只剥夺善良的胜利条件，游戏继续（好人还需处决邪恶双子）。
      //    此时若人数已到官方阈值（仅剩 2 人非旅行者存活）→ 邪恶仍然获胜：
      //      官方 Evil Twin Tips："evil will win if the Evil Twin and the Demon are
      //      both alive when just 3 players are left alive"
      //      （3 人 → 好人无处分票，下一轮必然只剩 2 人 → 邪恶胜）。
      //    因此这里**继续向下**走 1.5 的人数阈值判定，而非直接 return。
    }
  }

  // --- 1.2 【处决特殊结算】特殊角色导致邪恶获胜 (圣徒、地精、双子) ---
  if (lastAction === "execution" && executedPlayerId !== null) {
    const executedSeat = seats.find((s) => s.id === executedPlayerId);

    // 1.2.1 圣徒 / 地精：**其自身能力**被处决时触发；中毒/醉酒会令能力失效
    //       （这是官方 droison 语义，与下面的双子全局判据不同源）。
    if (executedSeat && !executedSeat.isPoisoned && !executedSeat.isDrunk) {
      /**
       * 🔴 2026-11-01：**必须真的死在这场处决里**。
       *   官方【圣徒#2】逐字：「圣徒被处决。然而，替罪羊的能力被触发，因此替罪羊代替
       *   圣徒被处决。**游戏继续，因为圣徒没有死亡。**」
       *   旧实现只看 `executedId` 指向谁，不看该座位是否真的死亡
       *   ⇒ 被替罪羊代刑 / 被和平主义者救下 / 被旅店老板保护时，圣徒明明活着却判善良落败。
       *   ⚠️ 正常路径安全：`checkGameEnd` 的唯一生产调用点传的是**已落库死亡**的 `nextSeats`
       *      （`app/gameLogic.ts` 的 `result = checkGameEnd(nextSeats, …)`）。
       */
      if (executedSeat.role?.id === "saint" && executedSeat.isDead === true) {
        // 官方：圣徒「如果你的阵营落败」——winner 由圣徒**当前阵营**派生。
        // 被转化的邪恶圣徒被处决 ⇒ 善良获胜（历史实现写死 Evil，是 P1-4 规则缺陷）。
        const saintIsEvil = isPlayerEvil(executedSeat);
        return makeWinResult(
          saintIsEvil ? "SAINT_CONVERTED_EXECUTED" : "SAINT_EXECUTED",
          SAINT_EXECUTED_REASON,
          {
            executedSeatId: executedSeat.id,
            executedRoleId: executedSeat.role?.id ?? null,
          }
        );
      }
      if (
        executedSeat.role?.id === "goblin" &&
        executedSeat.isDead === true &&
        (executedSeat as any).goblinClaimedToday === true
      ) {
        return makeWinResult("GOBLIN_EXECUTED", "哥布林已公开宣称且被处决", {
          executedSeatId: executedSeat.id,
          executedRoleId: executedSeat.role?.id ?? null,
        });
      }
    }

    // 1.2.2 镜像双子（Evil Twin）：若**权威配对**中的善良双子被处决，邪恶直接获胜。
    //   · 判据只认严格解析（explicit / seatFlag）；无证据 ⇒ 绝不猜测（见 evilTwinHelper）。
    //   · 被处决的善良双子自身中毒/醉酒**不影响**该判据：这是镜像双子的全局规则，
    //     不是被处决者的能力（例：善良双子是酒鬼 Drunk（永久醉酒）时仍必须判邪恶胜）。
    //   · 镜像双子本人中毒/醉酒 ⇒ 其能力失效 ⇒ 不判胜（与 1.1 的阻挡口径一致）。
    const livingEvilTwin = seats.find(
      (s) =>
        s.role?.id === "evil_twin" && !s.isDead && !s.isPoisoned && !s.isDrunk
    );
    if (executedSeat && executedSeat.isDead === true && livingEvilTwin) {
      const twin = resolveEvilTwinPair(seats, evilTwinPair);
      if (
        twin.resolved &&
        twin.goodTwinSeat !== null &&
        twin.isGoodTwin(executedSeat.id)
      ) {
        return makeWinResult("GOOD_TWIN_EXECUTED", GOOD_TWIN_EXECUTED_REASON, {
          executedSeatId: executedSeat.id,
          executedRoleId: executedSeat.role?.id ?? null,
          goodTwinSeatId: twin.goodTwinSeat.id,
          evilTwinSeatId: livingEvilTwin.id,
          twinPairSource: twin.source,
        });
      }
    }
  }

  // --- 1.5 【核心】邪恶阵营终局条件 ---
  // 旅行者(traveler)不计入阵营人数（与投票门槛逻辑一致）
  const aliveNonTraveler = aliveSeats.filter(
    (s) => s.role?.type !== "traveler"
  );
  const aliveEvil = aliveNonTraveler.filter((s) => isPlayerEvil(s));
  const aliveGood = aliveNonTraveler.filter((s) => !isPlayerEvil(s));
  const aliveNonTravelerCount = aliveNonTraveler.length;

  // ⚠️⚠️ 2026-09-15 修正：**删除杜撰的「存活邪恶 ≥ 存活善良」终局规则**。
  //
  //   官方规则书（Running the Game → Ending the Game）**只有一条**邪恶终局条件：
  //     "Good wins if the Demon dies.
  //      **Evil wins if only two players are left alive** (Travelers and Fabled do
  //      not count toward this).
  //      If both teams would win at the same time, good wins.
  //      … **if there is any way for the losing team to win, keep the game going.**"
  //   Glossary · Evil: "Evil wins when just 2 players are alive (not counting Travelers)."
  //
  //   旧实现（commit 7c42dbc 凭空插入、提交信息未提、无缺陷报告支撑）用
  //   `aliveEvil.length >= aliveGood.length` 在 **3 人及以上**时就判邪恶胜：
  //     · 4 人存活、2 好 : 2 恶  → 误判邪恶胜（用户截图实测）
  //     · 3 人存活、2 恶 : 1 好  → 误判邪恶胜（善良次日仍可提名处决恶魔）
  //   这与官方「固定阈值 = 2 人」及「善良还有翻盘路径就别判负」**直接冲突**。
  //
  //   保留的**唯一**提前判负情形，是官方明确点名的例子：
  //     全场存活者**全为邪恶**（善良已无人可提名恶魔）→ 邪恶胜。

  // ⭐⭐ 官方优先规则：「If both teams would win at the same time, good wins.」
  //
  //   镇长和平获胜与邪恶人数阈值用的是**两套不同的计数口径**（官方明写）：
  //     · 镇长：**恰好 3 人存活，旅行者算玩家**
  //       "Travellers count as players for the Mayor's victory, so must be exiled first."
  //     · 邪恶：**非旅行者仅剩 2 人**
  //       "Evil wins if only two players are left alive (Travelers and Fabled do not
  //        count toward this)."
  //   ⇒ 两套口径可以**同时成立**，此时官方裁定**善良优先**：
  //     例：镇长 + 恶魔 + 1 名旅行者 = 存活 3 人 / 非旅行者 2 人
  //         · 镇长条件成立（3 人含旅行者）→ 善良胜
  //         · 邪恶条件成立（非旅行者 2 人）→ 邪恶胜
  //         · 官方并行成立 → **善良胜**
  //   ⚠️ 因此这一判定必须放在人数阈值**之前**，否则邪恶会抢先返回。
  //   （本项目未建模 Fabled，故无需处理「Fabled 不计入」的附加条款。）
  //
  // ⚠️⚠️ 2026-09-20 修复 P0-1：**「平安日」不能靠 `lastAction === "execution"` 判定**。
  //   真实分发有两条入口（均已核对调用点）：
  //     · `useLogicDispatcher.ts:144`  → `executedPlayerId ? "execution" : "check_phase"`
  //       ⇒ **普通平安日**（无人被处决）传的是 `"check_phase"`，永远不满足 `==="execution"`！
  //     · `useExecutionHandlers.ts:1303` → `executedId: undefined, lastAction: "execution"`
  //       ⇒ 仅**涡流平票平安日**这一条冷门路径会传 `execution` + `null`。
  //   于是旧判据下：**普通平安日镇长永远不和平获胜**，反而被下方
  //   「存活仅 2 人 → 邪恶胜」抢判（实测 A 组 → Evil，官方应 Good）。
  //
  //   ⇒ 正解：改用**语义判据**「本轮没有人被处决」= `executedPlayerId === null`
  //      且 `lastAction` 属于**阶段结算类**（`check_phase` / `execution`），
  //      不再要求恰好等于 `"execution"`。
  //      这样 A、B 两条入口都收敛到同一口径（唯一事实来源）。
  const isNoExecutionResolution =
    executedPlayerId === null &&
    (lastAction === "execution" || lastAction === "check_phase");

  const totalAliveForMayor = aliveCount + aliveTravelerSlotCount;
  const totalAliveGood = aliveGood.length + aliveGoodTravelerCount;

  const peacefulMayorSeat = aliveSeats.find(
    (s) => s.role?.id === "mayor" && isSeatEffective(s)
  );
  const hasMayorPeacefulWin =
    isNoExecutionResolution &&
    totalAliveForMayor === 3 && // 恰好 3 人存活（含旅行者槽位 → 与官方口径一致）
    !!peacefulMayorSeat;

  // ⭐ 官方优先规则：「If both teams would win at the same time, good wins.」
  //   镇长和平获胜是**硬性**胜利条件，必须放在人数阈值**与军团分支之前**结算：
  //     · 放阈值之前 → 否则「镇长 + 恶魔 + 旅行者」被人数阈值抢先判邪恶；
  //     · 放军团分支之前 → 否则军团局（如 镇长 + 2 邪恶存活、平安日）会漏判。
  if (hasMayorPeacefulWin && peacefulMayorSeat) {
    // 官方：「你的阵营获胜」⇒ winner 由镇长**当前阵营**派生
    // （酒鬼/提线木偶/转化后可能属邪恶；历史实现写死 Good，是 P2-4 规则缺陷）。
    const mayorIsEvil = isPlayerEvil(peacefulMayorSeat);
    return makeWinResult(
      mayorIsEvil ? "MAYOR_CONVERTED_PEACEFUL_WIN" : "MAYOR_PEACEFUL_WIN",
      "镇长触发和平获胜条件",
      { aliveCount: totalAliveForMayor, mayorSeatId: peacefulMayorSeat.id }
    );
  }

  if (hasLegionInPlay) {
    // 军团在场专属规则：
    // 军团开局占全场多数，故豁免常规人数阈值判定
    // 邪恶获胜条件：存活善良（含善良旅行者）归零（无法提名）或核心存活总人数 <= 2 且有军团存活
    // M-15：移除「善良剩 1 人立即判邪恶胜」的非官方条件，只保留：
    //   ① 存活者全为邪恶（totalAliveGood===0，没人能提名）；② 仅剩 2 人规则。
    if (
      totalAliveGood === 0 ||
      (aliveCount <= 2 && totalEffectiveDemons > 0)
    ) {
      return makeWinResult(
        "LEGION_THRESHOLD",
        "善良阵营存活人数不足以战胜军团，邪恶阵营获胜",
        {
          aliveNonTravelerCount,
          livingDemonCount: totalEffectiveDemons,
          aliveCount,
        }
      );
    }
  } else {
    // 官方点名允许的提前结束：存活者**全部为邪恶**（含善良旅行者不在场）→ 善良无法提名恶魔
    if (
      totalEffectiveDemons > 0 &&
      totalAliveGood === 0 &&
      aliveEvil.length > 0
    ) {
      return makeWinResult(
        "ONLY_EVIL_ALIVE",
        "存活玩家全为邪恶阵营，善良无法提名恶魔",
        {
          aliveNonTravelerCount,
          livingDemonCount: totalEffectiveDemons,
        }
      );
    }

    // --- 3. 【第三优先级】官方固定阈值：**仅剩 2 人存活**（旅行者不计入）---
    // 官方原文："Evil wins if only two players are left alive (Travelers and Fabled
    //            do not count toward this)."
    //
    // ⚠️ 不附加"恶魔必须存活"的条件：
    //    分支 1.1 已在恶魔全灭时返回善良胜（除非被双子阻挡）。能走到这里的
    //    「恶魔全灭」只可能是**被存活的邪恶双子阻挡**——此时善良无法获胜
    //    （官方："Good can't win if you both live."），而人数已到阈值，
    //    邪恶获胜（官方 Evil Twin Tips 印证 3 人 → 2 人的必然收敛）。
    // 官方【僵怖#0】：「如果场上只剩下两名存活的玩家，且其中一名已死亡的玩家是假死的僵怖，游戏不会结束。
    // 只有当场上只剩下一名存活玩家时，邪恶阵营才会获胜。」
    // 假死的僵怖本质上仍占据一个隐性存活名额，实际存活人数 = aliveNonTravelerCount + zombuulActive.length
    if (aliveNonTravelerCount + zombuulActive.length <= 2) {
      return makeWinResult("TWO_ALIVE", "存活人数仅剩 2 人", {
        aliveNonTravelerCount,
        livingDemonCount: totalEffectiveDemons,
      });
    }
  }

  // --- 4. 【额外层】涡流（镇长和平获胜已上移至 1.5 之前，见 `hasMayorPeacefulWin`）---
  // 🌪️ 涡流世界判定（2026-09-15 收口）
  //   官方：涡流**存活**时所有信息为假，且「每个白天若无人被处决 → 邪恶获胜」。
  //   ⚠️ 旧实现**完全依赖调用方传入的 `isVortoxWorld`**：一旦调用方漏传/传了陈旧值
  //      （如 `processGameEvent` 走外部 context、或涡流刚死但 state 未刷新），
  //      涡流平安日获胜会**静默失效**，游戏卡在白天。
  //   ✅ 现在改为**从 seats 自推导**：座位上有存活涡流（或伪装成涡流的酒鬼/提线木偶）
  //      即成立，与 `GameStage` / `roleActionHandlers` / `useNightActionHandler` 同源
  //      （唯一事实来源 `src/utils/vortoxWorld.ts`）。
  //      入参 `isVortoxWorld` 仅作为「额外成立」的补充（保持向后兼容，
  //      例如涡流已死但本轮仍按涡流世界结算的历史行为）。
  const vortoxInSeats = isVortoxWorldActive(seats);
  const vortoxEffective = isVortoxWorld || vortoxInSeats;
  const todayHasExecution =
    (options as any)?.todayHasExecution === true ||
    seats.some((s: any) => s.executedToday === true);
  if (lastAction === "check_phase" && vortoxEffective) {
    if (!todayHasExecution) {
      return makeWinResult("VORTOX_NO_EXECUTION", "涡流：今日无人被处决", {
        nightCount: options.nightCount ?? 0,
        trigger: "check_phase_no_execution",
      });
    }
  }
  if (lastAction === "execution" && executedPlayerId === null) {
    // 涡流 (Vortox): 平安日直接邪恶获胜
    if (vortoxEffective && !todayHasExecution) {
      return makeWinResult("VORTOX_NO_EXECUTION", "涡流：今日无人被处决", {
        nightCount: options.nightCount ?? 0,
        trigger: "execution_null_no_execution",
      });
    }
    /**
     * 主谋（Mastermind）额外一天：**无人被处决 ⇒ 善良获胜**。
     *
     * 🔴 2026-10-21 修正：原实现是「无人处决 ⇒ **邪恶**获胜」，与官方**判反**。
     *   官方原文：「如果一名邪恶玩家被处决，或者**没有人被处决**，
     *   则**善良阵营获胜**。」
     *
     * ⚠️ 判据必须用 `isMastermindExtraDay`（只在恶魔死于处决后的那个白天为 true），
     *   **不能**用 `isMastermindActive`（主谋在场就为 true）——否则
     *   「主谋在场 + 普通平安日」会被误判成邪恶获胜。
     */
    if (isMastermindExtraDay) {
      const r = resolveMastermindExtraDay(null);
      // ⚠️ 胜负从注册表派生（`MASTERMIND_EXTRA_DAY_NO_EXECUTION` 的 side 已声明
      //    为 Good，与 utils/mastermindRule 的纯函数返回值由测试逐条对账）。
      return makeWinResult("MASTERMIND_EXTRA_DAY_NO_EXECUTION", r.reason, {
        trigger: "mastermindExtraDay_noExecution",
        mastermindSeatId:
          seats.find(
            (s) =>
              s.role?.id === "mastermind" &&
              !s.isDead &&
              isSeatEffective(s)
          )?.id ?? null,
      });
    }
    // 镇长 (Mayor): 和平获胜已**上移**到「1.5 邪恶人数阈值之前」统一结算
    //   —— 官方优先规则「两条同时成立时善良优先」要求它先于人数阈值。
    //   ⚠️ 唯一事实来源 = 上方 `hasMayorPeacefulWin`，此处**不得**重复实现
    //      （否则两处口径会分叉：一处含旅行者、一处不含）。
  }

  // --- 5. 【特殊角色胜利条件】利维坦、恐惧之灵、异端分子、无神论者、炸弹人等 ---
  // 5.1 利维坦 (Leviathan) 胜利条件（仅清醒健康存活的利维坦生效）
  const leviathanSeat =
    seats.find(
      (s) =>
        s.role?.id === "leviathan" &&
        !s.isDead &&
        (isBaristaCleared(s) || !isSeatDisabled(s, seats))
    ) ?? null;
  const leviathanPresent = Boolean(leviathanSeat);
  if (leviathanPresent) {
    // 条件1: 多于一名善良玩家被处决
    if (goodExecutionsCount > 1) {
      return makeWinResult(
        "LEVIATHAN_EXECUTIONS",
        "利维坦：多于一名善良玩家被处决",
        {
          goodExecutionsCount,
          leviathanSeatId: leviathanSeat?.id ?? null,
        }
      );
    }
    // 条件2: 第五个白天结束时利维坦存活
    if (leviathanDay >= 5) {
      return makeWinResult("LEVIATHAN_DAY5", "利维坦：第五个白天结束时存活", {
        nightCount: options.nightCount ?? 0,
        leviathanSeatId: leviathanSeat?.id ?? null,
      });
    }
  }

  // 5.2 恐惧之灵 (Fearmonger) 胜利条件
  if (
    fearmongerTargetId !== null &&
    fearmongerNominated &&
    lastAction === "execution" &&
    executedPlayerId === fearmongerTargetId
  ) {
    // M-04：恐惧之灵胜利看的是**恐惧之灵本人**是否清醒存活（不是被处决目标的毒醉状态）。
    const fearmongerSeat = seats.find((s) => s.role?.id === "fearmonger");
    if (
      fearmongerSeat &&
      !fearmongerSeat.isDead &&
      (isBaristaCleared(fearmongerSeat) ||
        !isSeatDisabled(fearmongerSeat, seats))
    ) {
      const targetSeat = seats.find((s) => s.id === executedPlayerId);
      if (targetSeat && isPlayerEvil(targetSeat)) {
        return makeWinResult(
          "FEARMONGER_EVIL_TARGET_EXECUTED",
          "恐惧之灵：选定并提名的邪恶目标被处决，善良阵营获胜",
          {
            executedSeatId: executedPlayerId,
            fearmongerTargetId,
          }
        );
      }
      return makeWinResult(
        "FEARMONGER_TARGET_EXECUTED",
        "恐惧之灵：选定的目标被处决",
        {
          executedSeatId: executedPlayerId,
          fearmongerTargetId,
        }
      );
    }
  }

  // 5.3 异端分子 (Heretic) 反转胜利条件（已收口于 checkGameEndCore 终局包装层，见上方 checkGameEndCore）

  // 5.4 无神论者 (Atheist) 胜利条件
  if (atheistPresent && storytellerExecuted) {
    return makeWinResult(
      "ATHEIST_STORYTELLER_EXECUTED",
      "无神论者：说书人被处决，善良阵营获胜",
      { trigger: "storytellerExecuted_withAtheist" }
    );
  }

  // 5.5 炸弹人 (Boomdandy) 胜利条件
  if (boomdandyExploded && boomdandyVoteTied) {
    // 炸弹人爆炸后投票平局，进入夜晚阶段，邪恶阵营极有可能获胜
    // 这里我们只标记游戏未结束，让夜晚继续
    // 实际实现可能需要特殊处理
  }

  // 5.6 祖母与利维坦特殊条件
  if (
    leviathanPresent &&
    grandmotherGrandchildId !== null &&
    lastAction === "execution" &&
    executedPlayerId === grandmotherGrandchildId
  ) {
    // 孙子死于处决且利维坦在场，邪恶获胜
    return makeWinResult(
      "GRANDMOTHER_GRANDCHILD_EXECUTED",
      "祖母与利维坦：孙子被处决",
      {
        executedSeatId: executedPlayerId,
        grandchildSeatId: grandmotherGrandchildId,
      }
    );
  }

  return { isGameOver: false, winner: null, reason: null };
}

/**
 * 判胜唯一对外入口：执行判胜并**审计留痕**。
 *
 * L7（生产反馈闭环）：判胜不可逆，脏判胜必须在现场就能被发现。
 * 审计只观测不改写（不阻断对局），脏数据写进环形缓冲 + `console.warn`，
 * 浏览器里可通过 `window.__ctWinAudit.summary()` 直接取证。
 */
export function checkGameEnd(
  seats: Seat[],
  lastAction: "execution" | "night_death" | "check_phase",
  executedPlayerId: number | null = null,
  options: GameContext = {}
): GameEndResult {
  const result = checkGameEndCore(seats, lastAction, executedPlayerId, options);
  auditWinResult(result, "gameLogic.checkGameEnd");
  return result;
}

// ======================================================================
//  Death Triggers (Grandmother / Scarlet Woman)
// ======================================================================

function handlePostDeathTriggers(
  target: Seat,
  seats: Seat[],
  logs: string[],
  deathSource: string = "unknown"
) {
  // 1. 祖母 (Grandmother) 孙子连带死亡
  if (deathSource === "demon") {
    // 找出所有活着的祖母，检查被杀死的玩家是否是她们的孙子
    seats.forEach((grandmaSeat) => {
      if (
        grandmaSeat.role?.id === "grandmother" &&
        !grandmaSeat.isDead &&
        grandmaSeat.grandchildId === target.id &&
        (isBaristaCleared(grandmaSeat) || !isSeatDisabled(grandmaSeat, seats))
      ) {
        // Assuming onKillPlayer and onAddLog are defined elsewhere or need to be adapted
        // For this context, we'll simulate the effect on the seats array and logs
        const killedGrandma = seats.find((s) => s.id === grandmaSeat.id);
        if (killedGrandma) {
          killedGrandma.isDead = true;
          logs.push(
            `祖母技能：孙子 ${target.id + 1} 号位被恶魔杀害，${grandmaSeat.id + 1}号(老祖母) 👵 殉情`
          );
          // Recursively trigger for Grandmother death (safe to prevent infinite loop by source check)
          handlePostDeathTriggers(
            killedGrandma,
            seats,
            logs,
            "grandmother_death"
          );
        }
      }
    });
  }

  // 2. Scarlet Woman Trigger (scarlet_woman)
  // 官方规则：如果在恶魔死前有 5 名或更多存活玩家（即恶魔死后存活玩家 >= 4 人，排除旅行者），红唇女郎立刻成为恶魔。
  const targetWasLilMonstaHolder =
    (target as any).isLilMonstaHolder === true ||
    Boolean(target.statusDetails?.includes("is_lil_monsta"));
  if (
    (target.role?.type === "demon" || targetWasLilMonstaHolder) &&
    !target.isDemonSuccessor
  ) {
    // 计算存活玩家（此时 target 已被标记为 dead，所以 aliveCount 是幸存者人数）
    const aliveCount = seats.filter(
      (s) => !s.isDead && s.role?.type !== "traveler"
    ).length;

    if (aliveCount >= 4) {
      const sw = seats.find(
        (s) =>
          s.role?.id === "scarlet_woman" &&
          !s.isDead &&
          !s.isDemonSuccessor &&
          (isBaristaCleared(s) || !isSeatDisabled(s, seats))
      );
      if (sw) {
        sw.isDemonSuccessor = true;
        if (targetWasLilMonstaHolder) {
          (target as any).isLilMonstaHolder = false;
          target.statusDetails = (target.statusDetails || []).filter(
            (d) => d !== "is_lil_monsta" && d !== "照看小怪宝"
          );
          (sw as any).isLilMonstaHolder = true;
          sw.statusDetails = [
            ...(sw.statusDetails || []),
            "is_lil_monsta",
            "照看小怪宝",
            "红唇继任",
          ];
          logs.push(
            `💋 ${sw.id + 1}号(红唇女郎) 😈 照看者死亡（死前存活≥5人），接手照看小怪宝成为新恶魔！`
          );
        } else {
          // 继承恶魔角色（通常是 Imp）
          sw.role = target.role;
          sw.statusDetails = [...(sw.statusDetails || []), "红唇继任"];
          sw.displayRole = target.role; // UI Update
          logs.push(
            `💋 ${sw.id + 1}号(红唇女郎) 😈 恶魔死亡（死前存活≥5人），继任成为新的恶魔！`
          );
        }
      }
    }
  }

  // 3. Moonchild Trigger (moonchild)
  // 如果月之子死亡，标记触发陪葬状态（实际死亡在夜晚执行或立即执行取决于逻辑，此处标记日志）
  if (target.role?.id === "moonchild") {
    logs.push(
      `🌙 ${target.id + 1}号(月之子) 死亡，请让其公开选择一名存活玩家诅咒`
    );
  }
}
