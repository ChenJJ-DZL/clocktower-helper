/**
 * 夜晚行动处理 Hook
 * 统一处理角色夜晚行动的确认和执行
 *
 * 职责：
 * 1. 从角色定义中获取处理函数（旧系统）
 * 2. 回退到新引擎能力注册表（当旧 handler 不存在时）
 * 3. 应用状态更新 + 状态同步（statusEffects ↔ Seat 布尔字段）
 */

import { useCallback } from "react";
import type { Role, Seat } from "../../app/data";
import { getRoleDefinition } from "../roles";
import {
  createDeterministicRandom,
  nightInfoSeed,
} from "../roles/core/deterministicRandom";
import { LEGION_MUTUAL_RECOGNITION_ID } from "../roles/demon/demonFirstNightHelper";
import {
  getAbilityForRole,
  getRawAbilityMap,
} from "../roles/new_engine/abilityRegistry";
import { chefMaxPlausiblePairs } from "../roles/new_engine/chef.ability";
import { poAllowedTargetCount } from "../roles/new_engine/po.ability";
import { pickYaggababblePhrase } from "../roles/new_engine/yaggababble.ability";
import type { NightInfoResult } from "../types/game";
import type { ModalType } from "../types/modal";
import type { NightActionContext } from "../types/roleDefinition";
import {
  CERENOVUS_NOTICE_STEP_ID,
  getCerenovusNoticeFromStep,
  getCerenovusNoticePlayerText,
  getPendingCerenovusNotice,
} from "../utils/cerenovusNotice";
import {
  buildCorruptedInfoMask,
  classifyCorruptedInfoRole,
  discardDisguisedSideEffects,
  ensureNotTruth,
  isDisguisedIneffectiveActor,
  isPlayerInfoCorrupted,
  shouldUiRemaskForCorruption,
} from "../utils/corruptedInfo";
import { resolveDeathEventWakeups } from "../utils/dynamicQueueGenerator";
// ⚠️ 仅调度/展示用途（夜间队列、双子告知弹窗与文案）：允许启发式占位，
//    该占位**绝不得**用于判胜（判胜见 app/gameLogic.ts / useExecutionHandlers 的严格解析）。
import { resolveEvilTwinPairForDisplay } from "../utils/evilTwinHelper";
import {
  applyFarmerSuccession,
  buildFarmerSuccessorGuide,
  findFarmerSuccessionTrigger,
} from "../utils/farmerSuccession";
import {
  cleanupDeadSourcePoisons,
  computeIsPoisoned,
  isBaristaCleared,
} from "../utils/gameRules";
import { isSeatDisabled } from "../utils/seatDisabled";
import { isSeatBlockedByExorcist } from "../utils/bmrMechanics";
import { resolveGrandmotherChainDeaths } from "../utils/grandmotherChain";
import {
  isProtectedByAliveLeechHost,
  resolveLeechChainDeaths,
} from "../utils/leechHostRule";
import {
  findAbilityGrantingSeat,
  seatHasAcquiredAbility,
} from "../utils/grantedAbilityHelper";
import { isInformationRole } from "../utils/informationRoles";
import { runAbilityPipeline } from "../utils/middlewarePipeline";
import type { GameStateSnapshot } from "../utils/middlewareTypes";
import { showAlert } from "../utils/nativeDialogShim";
import { calculateNightInfoViaNewEngine } from "../utils/nightInfoAdapter";
import { EVIL_CONVERTED_NOTICE_ID } from "../utils/nightStepIds";
import { checkAndUpdatePixieAbility } from "../utils/pixieHelper";
import {
  getLunaticNightHint,
  getLunaticTargetSeatIds,
  getPlayerFacingRole,
  sanitizePlayerFacingText,
} from "../utils/playerView";
import { availableRolesForRoleSelection } from "../utils/roleSelectionPool";
import { getScriptSpecialRules } from "../utils/scriptSpecialRules";
import {
  isSeatDemon,
  isSeatEvil,
  isSeatMinion,
  isTownsfolkOrOutsiderRole,
} from "../utils/seatAlignment";
import { isSeatAlive } from "../utils/seatAlive";
import { isVortoxWorldActive } from "../utils/vortoxWorld";

export interface NightActionHandlerContext {
  nightInfo: NightInfoResult | null;
  /** 当前剧本（用于限制假信息池只取剧本内角色） */
  selectedScript?: any;
  /** 传奇角色在场名单（fabled 不占 seats） */
  activeFabled?: any[] | null;
  seats: Seat[];
  selectedTargets: number[];
  gamePhase: string;
  nightCount: number;
  roles: Role[];
  isConfirmed?: boolean;
  actionData?: any;
  vortoxWorld: boolean;
  /** 🔧 今日被处决玩家ID（送葬者/食人族等读取，guide 路径已用，能力管道需同步传入） */
  todayExecutedId?: number | null;
  todayMinionNominated?: boolean;
  minionNominatedToday?: boolean;
  todayDemonVoted?: boolean;
  demonVotedToday?: boolean;
  getRegistration: (seat: Seat, viewer?: Role | null) => any;
  getMisinformation: { [key: string]: (data: any) => any };
  findNearestAliveNeighbor: (
    originId: number,
    direction: 1 | -1
  ) => Seat | null;

  // 状态更新函数
  setSeats: React.Dispatch<React.SetStateAction<Seat[]>>;
  setSelectedActionTargets: React.Dispatch<React.SetStateAction<number[]>>;
  // 🔧 新引擎管道（imp.ability 等）只设 markedForDeath → isDead，
  //    绕过了 killPlayer → setDeadThisNight 的写入，导致天亮报告永远"平安夜"、送葬者失效。
  //    此处显式传入 setDeadThisNight，让 executeViaNewEngine 在同步
  //    markedForDeath 后补调，保证天亮报告 / 送葬者等依赖 deadThisNight 的逻辑正确。
  setDeadThisNight?: React.Dispatch<React.SetStateAction<number[]>>;
  // 🔧 女巫诅咒桥接：新引擎快照 witchCurse → legacy witchCursedId（useDayActions 消费端）。
  //   无此桥接时女巫诅咒写入快照后永不落地，被诅咒者发起提名不死亡（引擎 P0）。
  setWitchCursedId?: (id: number | null) => void;
  setWitchActive?: (v: boolean) => void;
  /** 👁️ 恐惧之灵：把 nightly 目标同步到全局特殊判胜状态 */
  setFearmongerTargetId?: (id: number | null) => void;
  /**
   * 🗣️ 造谣者白天声明的两项状态（必须透传进管道快照）。
   *
   * 🔴 2026-10-22 修复：`gossip.ability.ts::calculateResult` 读的是
   *   `storytellerInput?.statement / isStatementTrue`，而 `storytellerInput`
   *   恒等于 `context.actionData`（只装本次弹窗的座位选择）⇒ `isStatementTrue` 恒 false
   *   ⇒ 夜间永远输出「声明错误」，「为真」永不产生死亡（实测 S13）。
   *   这里把两项带进快照，能力侧用 `storytellerInput?.x ?? snapshot.gossipX` 兜底。
   */
  gossipStatementToday?: string;
  gossipTrueTonight?: boolean;
  lilMonstaHolder?: number | null;
  yaggababblePhrase?: string;
  yaggababbleSpokenCountToday?: number;
  fangGuConverted?: boolean;
  setFangGuConverted?: (converted: boolean) => void;
  /**
   * 🌙 **本夜已经因自身能力被唤醒过的座位集合**（由 useGameController 持有同一个 Set）。
   *
   * 🔴 2026-10-22 修复：侍女「你们中有几人**当晚因其自身能力被唤醒**」此前**恒报 0**。
   *   根因：`chambermaid.ability` 从 `snapshot._abilityResults` / `snapshot.wokenPlayerIds`
   *   统计唤醒者，而 `executeViaNewEngine` 每次行动都**现构**一份临时快照
   *   ⇒ 前一个角色的结果不会传给后一个角色 ⇒ 集合永远是空的
   *   ⇒ 真值恒 0（实测黯月初升 S03：侍女查 1 号魔鬼代言人、2 号侍臣，
   *      两人本夜都行动过，却报「0 人被唤醒」）。
   *   修法：由 controller 持一个 `Set`，每个角色行动前 join、快照里带出去；
   *   进入新夜晚时清空。
   */
  wokenThisNight?: Set<number>;
  // 🔧 恶魔死亡判胜：新引擎击杀（executeViaNewEngine）只补记 deadThisNight，
  //   从不触发 checkGameOver → 恶魔夜晚被杀后游戏不立即结束，继续跑白天/黄昏
  //   流程（官方规则：恶魔死亡立即善良获胜）。此回调用于击杀恶魔后立即判胜。
  checkGameOver?: (
    updatedSeats: Seat[],
    executedPlayerId?: number | null,
    isEndOfDay?: boolean
  ) => void;
  setEvilTwinPair?: (pair: { evilId: number; goodId: number } | null) => void;
  dispatch?: (action: any) => void;

  // 辅助函数
  addLog: (message: string | { message: string; summary?: string }) => void;
  continueToNextAction: (latestSeats?: Seat[]) => void;
  setCurrentModal: React.Dispatch<React.SetStateAction<ModalType>>;
  preview?: boolean; // 预览模式：只计算不修改状态，弹出确认窗
  markAbilityUsed: (roleId: string, seatId: number) => void;
  hasUsedAbility: (roleId: string, seatId: number) => boolean;
  /** 撤销到上一步快照（用于「撤销本次行动」）。注意：无脑调用会回退到无关操作，
   *  只应在「该角色本夜行动已执行」时使用。 */
  undo?: () => void;
  reviveSeat: (seat: Seat) => Seat;
  insertIntoWakeQueueAfterCurrent: (seatId: number, options?: any) => void;
  /** 🔧 守鸦人修复：恶魔杀守鸦人后动态插入新引擎觉醒节点 */
  enqueueDeathTriggeredIfNeeded?: (targetId: number, roleId?: string) => void;
  // 🌺 罂粟种植者死亡处理
  setPoppyGrowerDead?: React.Dispatch<React.SetStateAction<boolean>>;
}

// ---------------------------------------------------------------------------
// Status sync helpers
// ---------------------------------------------------------------------------

/** 将 React Seat 的遗留布尔字段翻译为新引擎 statusEffects[] */
function translateLegacyStatusesToEffects(_seat: Seat): any[] {
  // 🔧 不再把 legacy 布尔字段（isPoisoned/isProtected/isDrunk）翻译为 statusEffects：
  //   1. legacy 效果无 expiresAtNight，clearExpiredNightEffects 永远清不掉 → 每夜累积
  //   2. 结算路径（abilityPriorityCalculation）与 guide 路径（computeIsPoisoned）
  //      均有 legacy 字段兜底检测（isPoisoned/isProtected/isDrunk），无需翻译。
  //   3. 新引擎角色（投毒者/僧侣等）写入带 source 的 statusEffects，由引擎自身管理过期。
  return [];
}

/** 将新引擎 statusEffects[] 翻译回 React Seat 的布尔字段 */
export function syncStatusEffectsToSeat(
  prev: Seat,
  updated: any
): Partial<Seat> {
  const effects: any[] = (updated as any).statusEffects || [];
  const hasPoison = effects.some((e: any) => e.type === "poisoned");
  const hasProtect = effects.some((e: any) => e.type === "protected");
  const hasDrunk = effects.some((e: any) => e.type === "drunk");
  const markedDead = !!(updated as any).markedForDeath;
  // 🔧 死亡标记已统一（2026-09-14）：引擎侧一律直接落地 `isDead`，
  //   过去「引擎只写 isAlive=false、由本处翻译成 isDead」的缝合层已拆除。
  //   这里仍接受 `markedForDeath`（黎明前待结算）与引擎刚落地的 isDead。
  const engineDead = (updated as any).isDead === true;
  /**
   * 🔴 2026-10-23 修复 P0（**复活被「死亡闩锁」静默回滚** —— 沙巴洛斯反刍的最后一公里）：
   *
   *   本函数返回的 `isDead` 原写法是 `prev.isDead || markedDead || engineDead`
   *   —— 一个**单向闩锁**：一旦 `prev.isDead === true`，引擎再怎么把
   *   `isDead: false` 写回来，都会被这一行**覆盖回 true**。
   *
   *   E2E 实证（黯月初升 S05 第 3 夜，反刍）：
   *     座位同时出现 `revivedAtNight: 3` + `statusEffects:[{type:"resurrected"}]`
   *     **与** `isDead: true`，且死亡字段全被清空（`diedAtNight/killedBy/deathSource`
   *     均为 undefined）⇒ 能力的复活分支**确实执行过**，却在合并层被 `prev.isDead` 顶掉。
   *     这也解释了「在能力层加守卫无效」——这一刀根本不在能力层。
   *
   *   ⇒ 判据：**引擎显式给出 `isDead === false` 且带复活证据时，以引擎为准**。
   *     复活证据取二选一（都在能力侧显式写入，不会由普通 seat 拷贝误带）：
   *       ① `statusEffects` 含 `{ type: "resurrected" }`；
   *       ② `revivedAtNight` 非空（黎明播报「宣布谁复活了」的唯一数据源）。
   *     ⚠️ 刻意**不**用「裸 isDead===false」当判据：`CANCEL_DEATH` 等
   *       路径也会写 false，语义是「本次不死亡」而非「曾经死亡者复活」，
   *       放宽会把死亡闩锁彻底拆掉（一个已死玩家被任何能力扫过就活过来）。
   */
  const resurrectedEffect = effects.some((e: any) => e?.type === "resurrected");
  const explicitlyRevived =
    (updated as any).isDead === false &&
    (resurrectedEffect || (updated as any).revivedAtNight != null);

  // 🔧 以新引擎 statusEffects 为准同步 legacy 展示字段：
  //   仅当新引擎存在该效果时为 true；不存在时显式清除，
  //   避免 `prev || hasX` 导致中毒/醉酒状态永不重置（信息不一致的根源）。
  const isPoisoned = hasPoison;
  const isProtected = hasProtect;
  const isDrunk = hasDrunk;

  // 同步到 statuses 和 statusDetails（供 legacy 读取）
  // 先移除旧的"新引擎"标记，再按当前状态追加，避免重复累积
  const extraStatuses: any[] = [];
  const extraDetails: string[] = [];
  if (isPoisoned) {
    extraStatuses.push({ effect: "Poison", duration: "至下个黄昏" });
    extraDetails.push("新引擎中毒（黄昏清除）");
  }
  if (isProtected) {
    extraStatuses.push({ effect: "Protected", duration: "至天亮" });
    extraDetails.push("新引擎保护（天亮清除）");
  }
  if (isDrunk) {
    extraStatuses.push({ effect: "Drunk", duration: "至下个黄昏" });
    extraDetails.push("新引擎致醉（黄昏清除）");
  }

  const stripEngineStatuses = (list: any[] | undefined) =>
    (list || []).filter(
      (x: any) =>
        !(
          x.effect === "Poison" ||
          x.effect === "Protected" ||
          x.effect === "Drunk"
        )
    );
  const stripEngineDetails = (list: any[] | undefined) =>
    (list || []).filter(
      (d: string) =>
        !d.includes("新引擎中毒") &&
        !d.includes("新引擎保护") &&
        !d.includes("新引擎致醉")
    );

  return {
    isPoisoned,
    isProtected,
    isDrunk,
    isDead: explicitlyRevived ? false : prev.isDead || markedDead || engineDead,
    statuses: [...stripEngineStatuses(prev.statuses), ...extraStatuses],
    statusDetails: [...stripEngineDetails(prev.statusDetails), ...extraDetails],
    // 🔧 显式保留引擎状态效果数组，确保管道 abilityPriorityCalculation 能读取到中毒/醉酒/保护
    statusEffects: effects,
  };
}

/**
 * 消费能力管道的 meta.stateUpdates 指令。
 *
 * 部分能力（赌徒/水手/吟游诗人/吟游歌手/造谣者/月之子等）不直接改 snapshot.seats，
 * 而是通过 meta.stateUpdates 下发结构化变更指令；此前全项目无消费点，
 * 导致这些角色的能力「计算了但不生效」。本函数在 executeViaNewEngine 执行
 * 完整管道后应用这些指令，使能力真正落地。
 *
 * 支持指令类型：
 * - MARK_FOR_DEATH      → 标记目标死亡（赌徒猜错/造谣者声明正确/月之子诅咒）
 * - CANCEL_DEATH        → 取消死亡（和平主义者处决不死亡，兼容 legacy 双保险）
 * - ADD_DRUNK           → 使单目标醉酒（水手）
 * - MARK_ALL_FOR_DRUNK  → 使多个目标醉酒（吟游诗人/吟游歌手使爪牙醉酒）
 *
 * @param seats      当前座位列表（来自引擎快照，已含管道状态变更）
 * @param updates    resultContext.meta.stateUpdates
 * @param nightCount 当前夜晚编号（用于标记死亡夜晚与醉酒过期）
 */
export function applyStateUpdates(
  seats: Seat[],
  updates: any,
  nightCount: number
): Seat[] {
  if (!updates || !updates.type) return seats;
  const { type, targetId, targetIds, reason } = updates;

  switch (type) {
    case "MARK_FOR_DEATH": {
      // 赌徒猜错 / 造谣者声明正确 / 月之子诅咒 → 目标标记死亡
      if (targetId == null) return seats;
      return seats.map((s) =>
        s.id === targetId
          ? {
              ...s,
              markedForDeath: true,
              diedAtNight: nightCount,
              deathSource: reason ?? "state_update",
              statusDetails: [
                ...(s.statusDetails || []),
                `死亡原因：${reason ?? "能力触发"}`,
              ],
            }
          : s
      );
    }
    case "CANCEL_DEATH": {
      // 和平主义者：处决不死亡
      if (targetId == null) return seats;
      return seats.map((s) =>
        s.id === targetId
          ? {
              ...s,
              isDead: false,
              markedForDeath: false,
              isCandidate: false,
              voteCount: undefined,
            }
          : s
      );
    }
    case "ADD_DRUNK":
    case "MARK_ALL_FOR_DRUNK": {
      // 水手致醉（单目标）/ 吟游诗人·吟游歌手使爪牙醉酒（多目标）
      const ids =
        type === "MARK_ALL_FOR_DRUNK"
          ? (targetIds ?? [])
          : targetId != null
            ? [targetId]
            : [];
      if (ids.length === 0) return seats;
      return seats.map((s) => {
        if (!ids.includes(s.id)) return s;
        // 先移除同源的旧醉酒效果，避免跨夜累积
        const baseEffects = (s.statusEffects ?? []).filter(
          (e: any) =>
            !(
              e.type === "drunk" &&
              (e.source === "sailor" ||
                e.source === "minstrel" ||
                e.source === "bard")
            )
        );
        return {
          ...s,
          isDrunk: true,
          statusEffects: [
            ...baseEffects,
            {
              type: "drunk",
              source: type === "ADD_DRUNK" ? "sailor" : "minstrel",
              appliedAtNight: nightCount,
              expiresAtNight: nightCount + 1,
              duration: 1,
            },
          ],
          statuses: [
            ...(s.statuses ?? []).filter(
              (st: any) =>
                !(st.effect === "Drunk" && st.duration === "至下个黄昏")
            ),
            { effect: "Drunk", duration: "至下个黄昏" },
          ],
          statusDetails: [
            ...(s.statusDetails || []).filter(
              (d) => !d.includes("醉酒（至下个黄昏）")
            ),
            "醉酒（至下个黄昏）",
          ],
        };
      });
    }
    default:
      console.warn(`[NightActionHandler] 未知 stateUpdates 类型: ${type}`);
      return seats;
  }
}

// ---------------------------------------------------------------------------
// executeViaNewEngine — 核心桥接函数
// ---------------------------------------------------------------------------

/**
 * 通过新引擎中间件管道执行角色能力（异步）
 *
 * 预览模式（context.preview = true）：
 *   1. 只执行 preCheck + calculate，生成预览信息
 *   2. 弹出 NIGHT_ACTION_CONFIRM 确认窗
 *   3. 用户确认后由确认窗的 onConfirm 回调再次调用本函数（preview=false）
 *
 * 非预览模式：
 *   1. 执行完整 preCheck → calculate → stateUpdate → postProcess
 *   2. 合并状态更新，同步 statusEffects → React Seat 布尔字段
 *   3. 处理 markedForDeath → isDead
 *   4. 推进队列
 */
export async function executeViaNewEngine(
  context: NightActionHandlerContext,
  roleId: string
): Promise<boolean> {
  // 🗣️ 造谣者（P0-4）：上个白天未记录有效声明 ⇒ 直接自由放行跳过，不弹窗不卡夜序
  if (
    roleId === "gossip" &&
    !String((context as any).gossipStatementToday ?? "").trim() &&
    !String(context.actionData?.statement ?? "").trim()
  ) {
    context.continueToNextAction();
    return true;
  }

  const ability = getAbilityForRole(roleId);

  if (!ability) {
    console.warn(
      `[NightActionHandler] 角色 ${roleId} 既无旧 handler 也无新引擎能力，跳过`
    );
    return false;
  }

  const actorId =
    context.nightInfo?.seat?.id ??
    (ability as any).seatId ??
    context.seats.find((s) => s.role?.id === roleId)?.id ??
    findAbilityGrantingSeat(context.seats as any[], roleId)?.id ??
    -1;
  const actorSeat = context.seats.find((s) => s.id === actorId);
  const rawRoleName =
    context.nightInfo?.effectiveRole?.name || actorSeat?.role?.name || roleId;
  const seatPrefix = actorId >= 0 ? `${actorId + 1}号-` : "";
  const roleName = `${seatPrefix}${rawRoleName.replace(/^\d+号[-_]/, "")}`;
  const playerFacingRoleObj =
    context.nightInfo?.playerFacingRole ?? getPlayerFacingRole(actorSeat);
  const playerFacingRoleLabel = playerFacingRoleObj?.name
    ? seatPrefix + String(playerFacingRoleObj.name).replace(/^\d+号[-_]/, "")
    : roleName;

  // ✝️ 驱魔人封锁：当晚被驱魔人选中的恶魔无法因自身能力行动
  const isActorDemon =
    actorSeat != null &&
    (isSeatDemon(actorSeat) ||
      Boolean(actorSeat.isDemonSuccessor) ||
      Boolean((actorSeat as any).isLilMonstaHolder) ||
      Boolean(actorSeat.statusDetails?.includes("is_lil_monsta")));
  if (
    isActorDemon &&
    roleId !== "demon_info" &&
    roleId !== LEGION_MUTUAL_RECOGNITION_ID &&
    isSeatBlockedByExorcist(actorSeat, context.nightCount)
  ) {
    context.addLog(
      `✝️ 驱魔人封锁生效：${actorId + 1}号(${playerFacingRoleLabel}) 今晚被驱魔人封锁，无法行动`
    );
    context.setCurrentModal(null);
    context.continueToNextAction();
    return true;
  }

  // ---------- 构建 MiddlewareContext ----------
  // 双向翻译：将 React Seat 的遗留字段翻译为 statusEffects
  //
  // 「重复执行 = 替换」通用规则（覆盖所有主动技能角色）：
  //   执行某角色的能力前，先清除**该角色本夜先前留下**的状态效果，
  //   避免同一角色同夜二次执行时效果叠加（僧侣两次保护、投毒者两次下毒…）。
  //   只清「同源 + 同夜」的效果，不会误伤昨夜遗留或其他角色施加的效果。
  const isOwnSameNightEffect = (e: any) =>
    !!e &&
    e.source === roleId &&
    (e.appliedAtNight === context.nightCount ||
      (e.appliedAtNight === undefined &&
        e.expiresAtNight === context.nightCount + 1));

  const snapshotSeats: any[] = context.seats.map((s) => {
    const legacyEffects = translateLegacyStatusesToEffects(s);
    const ownEffects = ((s as any).statusEffects || []).filter(
      (e: any) => !isOwnSameNightEffect(e)
    );
    return {
      ...s,
      statusEffects: [...legacyEffects, ...ownEffects],
    };
  });

  const isVortox = Boolean(
    context.vortoxWorld || isVortoxWorldActive(context.seats)
  );

  /**
   * 🌙 当前正在行动的是谁（用于「本夜已唤醒」集合）。
   *   必须在构造 snapshot **之前**算出来：侍女的统计要的是「她之前被唤醒过的人」，
   *   不含她自己。所以顺序是「先取值 → 构造快照 → 再把它自己加进集合」。
   */
  const currentActorId = actorId;

  const gameStateSnapshot: GameStateSnapshot = {
    nightCount: context.nightCount,
    seats: snapshotSeats,
    statusEffects: {},
    gamePhase: context.gamePhase,
    ...(roleId === "exorcist" && (actorSeat as any)?.lastExorcistTarget != null
      ? { lastExorcistTarget: (actorSeat as any).lastExorcistTarget }
      : {}),
    // 🔧 送葬者修复：能力管道快照补传 todayExecutedId。
    //   guide 路径（nightInfoGenerator）用上下文 todayExecutedId 找到被处决者，
    //   但 executeViaNewEngine 构造的快照此前不含该字段，导致送葬者
    //   preCheck 的 executedTodayCheck 找不到被处决者 → aborted → 结算弹窗不展示。
    todayExecutedId: context.todayExecutedId ?? null,
    todayMinionNominated:
      context.todayMinionNominated ?? context.minionNominatedToday ?? false,
    minionNominatedToday:
      context.todayMinionNominated ?? context.minionNominatedToday ?? false,
    todayDemonVoted:
      context.todayDemonVoted ?? context.demonVotedToday ?? false,
    demonVotedToday:
      context.todayDemonVoted ?? context.demonVotedToday ?? false,
    evilTwinPair: (context as any).evilTwinPair ?? null,
    globalEffects: { vortoxWorld: isVortox },
    vortoxWorld: isVortox,
    isVortoxWorld: isVortox,
    // 🗣️ 造谣者：白天声明的内容与真假裁定（能力侧读不到 storytellerInput 时兜底）
    gossipStatementToday: (context as any).gossipStatementToday ?? "",
    gossipTrueTonight: (context as any).gossipTrueTonight ?? false,
    lilMonstaHolder: (context as any).lilMonstaHolder ?? null,
    yaggababblePhrase: (context as any).yaggababblePhrase ?? "",
    yaggababbleSpokenCountToday:
      (context as any).yaggababbleSpokenCountToday ?? 0,
    fangGuHasJumped: Boolean(context.fangGuConverted),
    // 🌙 本夜已唤醒过的座位（侍女据此统计；空数组 = 今夜还没人行动）
    wokenPlayerIds: Array.from(context.wokenThisNight ?? []),
    // ✊ 革命者「被当作其他」：管道 calculate 阶段要据此生成他人感知视图
    //   （utils/revolutionaryDisguise + middlewarePipeline）。不透传则效果空转。
    fabledState: (context as any).fabledState ?? null,
    activeFabled: (context as any).activeFabled ?? null,
    // 🚫 P1-1：当前剧本角色 id 集合（假信息池只能从这里取，绝不混入剧外角色）
    scriptRoleIds: Array.isArray((context as any).selectedScript?.roleIds)
      ? [...(context as any).selectedScript.roleIds]
      : [...(context.roles ?? []).map((r: any) => r.id)],
  };

  // 🎭 能力继承路由（SST：utils/grantedAbilityHelper）
  //   小精灵/哲学家「角色不变、能力叠加」——原角色不在场时由继承者顶上其行动槽。
  //   ⚠️ 2026-09-20：此前这里硬编码 `role.id === "pixie"`，哲学家无法走通。

  const middlewareContext = {
    snapshot: gameStateSnapshot,
    actionNode: {
      seatId: actorId,
      roleId,
      roleName,
      priority: 0,
      isFirstNightOnly: false,
      abilityId: ability.abilityId ?? `${roleId}_ability`,
      wakeMessage: "",
      firstNightPriority: null,
      otherNightPriority: null,
      targetIds: context.selectedTargets ?? [],
      processed: false,
      success: false,
      meta: {},
    },
    targetIds: context.selectedTargets ?? [],
    storytellerInput: context.actionData,
    meta: {},
    aborted: false,
    preview: !!context.preview,
    /**
     * ⭐ 2026-09-22：把**当前剧本的剧本级特殊规则**注入管道
     *   （用于「恶魔不会在夜晚攻击」= 游园惊梦；判据源 `utils/scriptSpecialRules.ts`）。
     */
    scriptSpecialRules: getScriptSpecialRules(
      (context as any).selectedScript ?? null
    ),
  };

  try {
    // 管道会自动处理 preview：preview 模式只走 preCheck+calculate
    const resultContext = await runAbilityPipeline(ability, middlewareContext);

    // 管道中止（死亡/非首夜等）— 无论预览还是真实模式都应自动跳过
    // 注意：在 preview 模式下，如果 preCheck 通过但 calculate 因目标未选而 abort，绝不能跳过，而是继续打开确认窗让玩家选人！
    if (
      resultContext.meta._preCheckAborted ||
      (!context.preview && resultContext.aborted)
    ) {
      context.addLog(
        `[系统] ⚠️ ${roleId} 能力被跳过: ${resultContext.abortReason ?? "管道中止"}`
      );
      /**
       * ⚠️ 2026-10-21 修复 P0（僵怖「白天有人死亡 ⇒ 不攻击」中止后弹窗关不掉）：
       *   现象：能力被管道中止时，只 `continueToNextAction()` 推进了夜序，
       *        **确认窗却留在屏幕上**（说书人看到的是上一条能力的旧弹窗，
       *        而夜序已经走到下一位 ⇒ UI 与状态错位）。
       *   根因：中止分支没有清 `currentModal`（正常结算分支都会 `setCurrentModal(...)` 换掉它）。
       *   修法：中止时显式关掉当前弹窗，再推进夜序。
       */
      context.setCurrentModal(null);
      context.continueToNextAction();
      return true;
    }

    // ============ 预览模式 ============
    if (context.preview) {
      console.log(
        `[executeViaNewEngine] PREVIEW mode for ${roleId}, targets:`,
        context.selectedTargets
      );

      // 从 calculate 阶段提取预览信息
      const displayInfo = resultContext.meta.displayInfo;
      const abilityResult = resultContext.meta.abilityResult;
      const isCorrupted = resultContext.meta.isCorrupted;

      // 构建目标描述
      const targetDescriptions: string[] = (context.selectedTargets || []).map(
        (tid) => `${tid + 1}号`
      );
      if (targetDescriptions.length === 0) {
        targetDescriptions.push("（无目标）");
      }

      // 推断行动描述
      let actionDescription = "行动";
      if (displayInfo?.log) {
        actionDescription = displayInfo.log;
      } else if (resultContext.meta.abilityLog) {
        actionDescription = resultContext.meta.abilityLog;
      } else if (ability) {
        actionDescription = (ability as any).abilityName || "执行能力";
      }

      // 🔧 信息角色一致性修复：preview 模式下 postProcess 不会执行（displayInfo 不存在），
      //   但 calculate 已算出 abilityResult（含中毒/Vortox 干扰的最终结果）。
      //   此前 NIGHT_ACTION_CONFIRM 弹窗只显示 abilityName（如"占卜"），
      //   而结算弹窗 FORTUNE_TELLER_RESULT 显示 result（含假信息），
      //   导致说书人在预览弹窗看到中性文案、结算弹窗看到假信息——两处不一致。
      //   此处当 abilityResult 为 boolean 时，preview 与结算共享同一份结果描述：
      //   "占卜师探查【3号和5号】：没有恶魔"（受中毒干扰）。
      //   后续扩展其他信息角色时只需在 displayInfo 已有角色分支即可（不变）。
      const selectedTargets = context.selectedTargets || [];
      if (typeof abilityResult === "boolean" && selectedTargets.length > 0) {
        const targetLabels = selectedTargets
          .map((id) => `${id + 1}号`)
          .join("和");
        const resultText = abilityResult ? "有恶魔" : "没有恶魔";
        actionDescription = `${playerFacingRoleLabel}探查【${targetLabels}】：${resultText}`;
      }

      // 男爵：纯被动设置角色，不唤醒且不弹窗，直接推进
      if (roleId === "baron") {
        console.log("[executeViaNewEngine] 男爵为被动设置角色，跳过夜间行动");
        context.continueToNextAction();
        return true;
      }

      // 首夜小恶魔：首夜恶魔不杀人，转为恶魔互认（demon_info）步骤
      if (context.gamePhase === "firstNight" && roleId === "imp") {
        const demonInfo = calculateNightInfoViaNewEngine(
          (context as any).selectedScript ?? null,
          context.seats,
          actorId,
          "firstNight",
          null,
          1,
          "demon_info"
        );
        const displayName = `${seatPrefix}恶魔互认`;
        const guideInfo =
          demonInfo?.guide ||
          demonInfo?.guideText ||
          `${displayName}信息已生成`;

        context.setCurrentModal({
          type: "NIGHT_ACTION_CONFIRM",
          data: {
            roleName: displayName,
            actionDescription: "恶魔爪牙互认与伪装角色告知",
            targetDescriptions: ["（首夜信息 - 无目标）"],
            onConfirm: () => {
              context.setCurrentModal({
                type: "INFO_RESULT",
                data: {
                  roleName: displayName,
                  resultText: guideInfo,
                  onNext: () => {
                    context.setCurrentModal(null);
                    context.continueToNextAction();
                  },
                },
              });
            },
            onCancel: () => {
              context.setCurrentModal(null);
            },
          },
        });
        return true;
      }

      /**
       * 😈 卡扎力首夜：不使用普通单选确认窗，改为批量配角面板。
       *   官方「由你决定谁是什么爪牙」⇒ 每名在场爪牙都要指定角色。
       *   提交值写成 `kazaliReplacements`，供 `kazali.ability.ts` 的
       *   `storytellerInput.kazaliReplacements` 消费。
       */
      if (
        roleId === "kazali" &&
        (context.gamePhase === "firstNight" || (context.nightCount ?? 1) === 1)
      ) {
        const minionSeats = context.seats
          .filter((s) => isSeatMinion(s) && isSeatAlive(s))
          .map((s) => ({
            seatId: s.id,
            currentRoleId: s.role?.id ?? "",
          }));
        const minionRoles = (context.roles as any[]).filter(
          (r) => r.type === "minion"
        );
        context.setCurrentModal({
          type: "KAZALI_SETUP",
          data: {
            sourceId: actorId,
            minionSeats,
            minionRoles,
            onConfirm: async (replacements: any[]) => {
              context.setCurrentModal(null);
              const realContext: NightActionHandlerContext = {
                ...context,
                preview: false,
                selectedTargets: [],
                actionData: {
                  ...(context.actionData || {}),
                  kazaliReplacements: replacements,
                },
              };
              await executeViaNewEngine(realContext, roleId);
            },
            onCancel: () => {
              context.setCurrentModal(null);
              context.continueToNextAction();
            },
          },
        } as any);
        return true;
      }

      // 👶 小怪宝：每晚爪牙共同决定照看者（持有人），第2夜起说书人额外决定今夜是否有人死亡
      if (roleId === "lil_monsta") {
        const isFirstNightStep =
          context.gamePhase === "firstNight" || (context.nightCount ?? 1) === 1;
        const prevHolder =
          (context as any).lilMonstaHolder ??
          context.seats.find(
            (s) =>
              (s as any).isLilMonstaHolder === true ||
              s.statusDetails?.includes("is_lil_monsta")
          )?.id ??
          null;
        context.setCurrentModal({
          type: "STORYTELLER_SELECT",
          data: {
            sourceId: actorId >= 0 ? actorId : 0,
            roleId: "lil_monsta",
            roleName: "小怪宝",
            title: "👶 小怪宝 · 指定照看者（是恶魔）",
            description:
              "唤醒除提线木偶外的所有邪恶爪牙，秘密决定今晚由哪位存活玩家照看【小怪宝】并且「是恶魔」：" +
              (prevHolder != null ? `\n（上一夜照看者：${prevHolder + 1}号）` : ""),
            targetCount: 1,
            filterCandidates: (s: Seat) => !s.isDead,
            confirmLabel: isFirstNightStep
              ? "确认指定照看者"
              : "下一步（决定今夜死亡）",
            onConfirm: async (holderIds: number[]) => {
              const chosenHolderId = holderIds[0];
              if (isFirstNightStep) {
                const realContext: NightActionHandlerContext = {
                  ...context,
                  preview: false,
                  selectedTargets: [],
                  actionData: {
                    ...(context.actionData || {}),
                    lilMonstaHolder: chosenHolderId,
                  },
                };
                await executeViaNewEngine(realContext, roleId);
                return;
              }
              context.setCurrentModal({
                type: "NIGHT_ACTION_CONFIRM",
                data: {
                  roleName: playerFacingRoleLabel,
                  roleId: "lil_monsta",
                  actionDescription: `👶 今晚由 ${chosenHolderId + 1} 号照看【小怪宝】。\n请说书人决定今夜是否有 1 名存活玩家死于小怪宝（0=平安夜，1=击杀）：`,
                  targetDescriptions: ["（可选 0~1 名死亡目标）"],
                  targetLimit: { min: 0, max: 1 },
                  actorSeatId: actorId,
                  allowSelf: true,
                  aliveOnly: true,
                  initialSelectedTargets: [],
                  onConfirm: async (killTargets?: number[]) => {
                    const finalKillId = killTargets?.[0] ?? null;
                    const realContext: NightActionHandlerContext = {
                      ...context,
                      preview: false,
                      selectedTargets: finalKillId != null ? [finalKillId] : [],
                      actionData: {
                        ...(context.actionData || {}),
                        lilMonstaHolder: chosenHolderId,
                        killTargetId: finalKillId,
                      },
                    };
                    await executeViaNewEngine(realContext, roleId);
                  },
                  onCancel: () => {
                    context.setSelectedActionTargets([]);
                  },
                },
              });
            },
          },
        } as any);
        return true;
      }

      // 检查是否是系统步骤（如 demon_info, minion_info, good_twin_info）
      const isGoodTwinStep = roleId === "good_twin_info";
      const isSystemStep = [
        "demon_info",
        "minion_info",
        LEGION_MUTUAL_RECOGNITION_ID,
        "good_twin_info",
        EVIL_CONVERTED_NOTICE_ID,
      ].includes(roleId);
      /**
       * 🌀 A2：疯子（lunatic）在确认弹窗里的目标数量必须**照假恶魔**（如沙巴洛斯选 2 人），
       * 而能力注册表里的 targetConfig 是静态的 1/1。因此疯子优先采用
       * nightInfo.targetLimit（由 nightInfoGenerator 按 apparentDemonRole 计算）。
       */
      const isLunaticActor =
        actorSeat?.role?.id === "lunatic" || roleId === "lunatic";
      /**
       * 🐍 珀（po）：官方「你可以选择一名玩家…**如果你上次选择时没有选择任何玩家**，
       *   当晚你要选择三名玩家」。能力注册表里的 `targetConfig` 是静态 `{min:0,max:3}`
       *   ⇒ 说书人每夜都能选 3 人（实测 S12 第 2/3 夜都是「最多3人」）。
       *   蓄力标记现写在恶魔**座位**上（`seat.poCharged`，随座位同步+持久化），
       *   这里按它动态收紧上限：已蓄力 3 名，否则 1 名。
       */
      // 判据复用能力侧（`po.ability.ts::poAllowedTargetCount`），避免两处各写一份
      const poMaxTargets =
        roleId === "po"
          ? poAllowedTargetCount(actorSeat, context.nightCount)
          : null;
      /**
       * 👤 教父（godfather）**首夜只告知「在场外来者」**，不选击杀目标。
       *   官方：「在你的首个夜晚，你会得知有哪些外来者角色在场。」
       *   能力侧 `godfather.ability::calculate` 已在首夜短路成信息分支，
       *   但注册表的 `targetConfig` 是静态 `{min:1,max:1}` ⇒ 说书人仍被逼着选一个人
       *   （选了也不产生击杀，纯干扰）。这里把首夜的上下限收到 0。
       */
      const godfatherFirstNight =
        roleId === "godfather" && context.nightCount === 1;
      const isYaggababbleFirstNight =
        roleId === "yaggababble" &&
        (context.gamePhase === "firstNight" || (context.nightCount ?? 1) === 1);
      const yaggababbleSpokenCount = Number(
        (context as any).yaggababbleSpokenCountToday ?? 0
      );
      const targetConfig = isLunaticActor
        ? (context.nightInfo?.targetLimit ?? (ability as any)?.targetConfig)
        : roleId === "po" && poMaxTargets != null
          ? { ...((ability as any)?.targetConfig ?? {}), max: poMaxTargets }
          : godfatherFirstNight
            ? { ...((ability as any)?.targetConfig ?? {}), min: 0, max: 0 }
            : isYaggababbleFirstNight
              ? { ...((ability as any)?.targetConfig ?? {}), min: 0, max: 0 }
              : roleId === "yaggababble"
                ? {
                    ...((ability as any)?.targetConfig ?? {}),
                    min: 0,
                    max: yaggababbleSpokenCount,
                  }
                : (ability as any)?.targetConfig || context.nightInfo?.targetLimit;
      const minTargets = targetConfig?.min ?? 0;
      const maxTargets = targetConfig?.max ?? 0;
      const allowSelf = targetConfig?.allowSelf ?? true;
      /**
       * ⚠️⚠️ 2026-09-21 修复 P1-13（真实 bug，非报告描述的"两套实现分叉"）：
       *   `aliveOnly` 此前的判据是 `targetConfig?.aliveOnly` —— 但新引擎 `targetConfig` 的
       *   官方字段名是 **`allowDead`**（见 `roles/core/roleAbility.types.ts:134`），
       *   **全部 214 个能力都只定义 `allowDead`，没有任何一个定义 `aliveOnly`**。
       *   ⇒ `targetConfig?.aliveOnly` 恒为 `undefined` ⇒ `?? false` ⇒ **aliveOnly 永远是 false**
       *   ⇒ `NightActionConfirmModal.tsx:521` 的 `isDeadDisabled = seat.isDead && aliveOnly`
       *      **恒为 false** ⇒ **确认弹窗里已死玩家永远可以被点选**！
       *   说书人可误选死者产生非法行动（例如僧侣保护一具尸体），且事后无法撤销。
       *
       *   修法：消费方同时兼容两种命名 —— 显式 `aliveOnly` 优先，否则取 `!allowDead`。
       *   （不改 214 个能力定义，避免大范围回归；`allowDead` 是 SST。）
       */
      const aliveOnly =
        (targetConfig as any)?.aliveOnly ??
        (typeof (targetConfig as any)?.allowDead === "boolean"
          ? !(targetConfig as any).allowDead
          : false);

      if (isSystemStep) {
        if (isGoodTwinStep) {
          // ⚠️ 展示用途：决定"告知哪个座位谁是对立双子"，允许启发式占位，不得判胜。
          const { evilTwinSeat } = resolveEvilTwinPairForDisplay(
            context.seats,
            (context as any).evilTwinPair
          );
          const evilSeatNo = evilTwinSeat
            ? `${evilTwinSeat.id + 1}号`
            : "对立玩家";
          const displayName = `${seatPrefix}${rawRoleName || "善良双子"}(双子告知)`;
          const actionDesc = `告知对立双子：${evilSeatNo}是镜像双子`;
          const guideInfo = `唤醒${actorId + 1}号【${rawRoleName || "对立双子"}】，告知他：${evilSeatNo}是镜像双子。`;

          context.setCurrentModal({
            type: "NIGHT_ACTION_CONFIRM",
            data: {
              roleName: displayName,
              actionDescription: actionDesc,
              targetDescriptions: [`【双子告知】${evilSeatNo}是镜像双子`],
              onConfirm: () => {
                context.setCurrentModal({
                  type: "INFO_RESULT",
                  data: {
                    roleName: displayName,
                    resultText: `【双子告知】${evilSeatNo}是镜像双子`,
                    onNext: () => {
                      context.setCurrentModal(null);
                      context.continueToNextAction();
                    },
                  },
                });
              },
              onCancel: () => {
                context.setCurrentModal(null);
              },
            },
          });
          return true;
        }

        const isLegion =
          roleId === LEGION_MUTUAL_RECOGNITION_ID ||
          (roleId === "demon_info" &&
            context.nightInfo?.seat?.role?.id === "legion");
        const displayName = isLegion
          ? "军团互认"
          : `${seatPrefix}${
              roleId === "minion_info" ? "爪牙互认" : "恶魔互认"
            }`;
        const actionDesc =
          roleId === "minion_info"
            ? "恶魔爪牙互认与信息告知"
            : isLegion
              ? "军团首夜全员统一互认与伪装角色告知"
              : "恶魔爪牙互认与伪装角色告知";
        const guideInfo =
          context.nightInfo?.guide ||
          context.nightInfo?.guideText ||
          `${displayName}信息已生成`;

        const isEvilSystemStep =
          roleId === "demon_info" || roleId === "minion_info" || isLegion;
        const hasAliveWraith = context.seats.some(
          (s) => s.role?.id === "wraith" && !s.isDead
        );
        const systemExtraNote =
          hasAliveWraith && isEvilSystemStep
            ? "⚠️ 场上有存活的亡魂，请将亡魂与邪恶玩家共同唤醒并在场监督。"
            : undefined;

        context.setCurrentModal({
          type: "NIGHT_ACTION_CONFIRM",
          data: {
            roleName: displayName,
            actionDescription: actionDesc,
            targetDescriptions: ["（首夜信息 - 无目标）"],
            extraNote: systemExtraNote,
            onConfirm: () => {
              context.setCurrentModal({
                type: "INFO_RESULT",
                data: {
                  roleName: displayName,
                  resultText: guideInfo,
                  onNext: () => {
                    context.setCurrentModal(null);
                    context.continueToNextAction();
                  },
                },
              });
            },
            onCancel: () => {
              context.setCurrentModal(null);
            },
          },
        });
        return true;
      }

      /**
       * 🌙 军团（Legion）「说书人代操作」名单 —— **SST，必须在两条弹窗分支之前算好**。
       *
       * 官方：军团「每个夜晚*，**可能**有一名玩家死亡」——军团玩家本人**无需操作**，
       * 由**说书人代为决定**今晚谁死。因此该页面向说书人，需给出**完整在场名单**，
       * 并把玩家隐私提示换成「请勿展示给玩家」。
       *
       * ⚠️⚠️ 2026-09-21 修复 P0（真实缺陷，曾被**手搓 data** 的 UI 测试完全掩盖）：
       *   本计算原先只写在下方 `maxTargets === 0` 的「无目标信息角色」分支里，
       *   但 `legion.ability.ts` 的 targetConfig 是 **`{ min: 0, max: 1 }`**（≥1 目标），
       *   ⇒ 军团走的是**主动技能分支**（`maxTargets > 0`），**永远进不了**那个分支
       *   ⇒ `storytellerRoster` / `storytellerFacing` **恒为 undefined**
       *   ⇒ 军团局说书人**看不到完整在场名单**，页面还显示**玩家版隐私提示**
       *     （军团局邪恶方互相知情，无泄漏风险；但说书人缺少代操作所需的关键信息）。
       *
       *   `legion_storyteller_ui.test.tsx` 的 6 条用例**手搓 data** 自传 roster，
       *   因此生产分支写错也照样全绿 —— 本文件即为此而建（`l5_legion_confirm_chain`）。
       *
       * 修法：上移到分支之前，两个 setCurrentModal 都注入。
       * ⚠️ 仅在军团步骤注入 —— 其他角色页绝不显示他人角色（防泄漏）。
       */
      const isLegionActor =
        roleId === "legion" || actorSeat?.role?.id === "legion";
      const legionStorytellerRoster = isLegionActor
        ? context.seats
            .filter((s: any) => !s.isDead)
            .map((s: any) => `${s.id + 1}号【${s.role?.name ?? "未知"}】`)
        : undefined;

      /**
       * 🧠 **哲学家必须排除在本分支之外**（2026-10-23 修复，凶宅魅影 S18/S19 实测）：
       *   哲学家 `targetConfig` 是 `{min:0,max:0}`（选的是**角色**不是座位），
       *   于是掉进这个「无目标信息角色」的简易确认窗
       *   ⇒ 说书人只看到一个「执行」按钮，**永远拿不到角色选择**
       *   ⇒ `storytellerInput.chosenRoleId` 恒为 null
       *   ⇒ `philosopher.ability::calculate` 走「没选角色」分支，能力完全没生效。
       *   上面 1072 行那套 `requiresRoleSelection` 白名单是对的，但根本执行不到。
       *   ⇒ 与 `ojo` / `brewer`（同样选角色、同样 0 目标）一起排除，让它们走主分支。
       */
      /**
       * 🌀 涡流世界确认窗提示（信息类角色）：
       * 官方「涡流存活时，所有镇民获得的信息必定为假」是公开规则，
       * 玩家本就知道本局有涡流 ⇒ 在确认页明示「信息必定错误」不构成泄漏，
       * 反而避免玩家把假信息当真相使用。只对信息类角色注入。
       */
      const vortoxInfoNote =
        (context.vortoxWorld || isVortoxWorldActive(context.seats)) &&
        isInformationRole(
          roleId,
          actorSeat?.role?.type ??
            context.nightInfo?.effectiveRole?.type ??
            "unknown"
        )
          ? "🌀 涡流在场：你获得的信息必定是错误的。"
          : undefined;

      if (
        maxTargets === 0 &&
        roleId !== "ojo" &&
        roleId !== "brewer" &&
        roleId !== "philosopher" &&
        roleId !== "plague_doctor"
      ) {
        // 不需要选择目标的能力（信息角色、间谍魔典、理发师换人等）
        // 💈 理发师：恶魔选择两名玩家交换角色
        if (roleId === "barber") {
          const demon = context.seats.find(
            (s: any) => isSeatDemon(s) && isSeatAlive(s)
          );
          context.setCurrentModal({
            type: "BARBER_SWAP",
            data: { demonId: demon?.id ?? null, firstId: null, secondId: null },
          } as any);
          return true;
        }

        // 间谍特殊：需要弹出对局记录/魔典查看界面
        if (roleId === "spy") {
          context.setCurrentModal({ type: "SPY_RECORDS", data: null });
          return true;
        }

        // ⚠️ 展示用途：仅为确认弹窗拼接"X号是镜像双子"提示，允许启发式占位，不得判胜。
        const { evilTwinSeat, isGoodTwin } = resolveEvilTwinPairForDisplay(
          context.seats,
          (context as any).evilTwinPair
        );
        const isGoodTwinActor =
          (context.gamePhase === "firstNight" || context.nightCount === 1) &&
          evilTwinSeat &&
          isGoodTwin(actorId);

        const yaggaPhrase =
          (context as any).yaggababblePhrase || pickYaggababblePhrase(actorId);
        const yaggaDesc =
          roleId === "yaggababble"
            ? isYaggababbleFirstNight
              ? `🐍 唤醒【牙噶巴卜】，向其秘密展示本局短语：【${yaggaPhrase}】`
              : `🐍 牙噶巴卜今日公开说出短语【${yaggaPhrase}】次数：${yaggababbleSpokenCount} 次（无人因该能力死亡）`
            : null;
        const mergedActionDesc =
          yaggaDesc ??
          (isGoodTwinActor
            ? `【双子告知】${evilTwinSeat.id + 1}号是镜像双子\n${displayInfo?.log || actionDescription}`
            : displayInfo?.log || actionDescription);

        const mergedTargets = isGoodTwinActor
          ? [`【双子告知】${evilTwinSeat.id + 1}号是镜像双子`]
          : ["（信息获取 - 无目标）"];

        const hasAliveWraith = context.seats.some(
          (s) => s.role?.id === "wraith" && !s.isDead
        );
        const isEvilActor =
          actorSeat?.role?.type === "demon" ||
          actorSeat?.role?.type === "minion" ||
          (actorSeat?.role as any)?.team === "evil" ||
          (actorSeat as any)?.isEvilConverted === true ||
          ["demon_info", "minion_info"].includes(roleId);
        const wraithNote =
          hasAliveWraith && isEvilActor
            ? "⚠️ 场上有存活的亡魂，请将亡魂与邪恶玩家共同唤醒并在场监督。"
            : undefined;

        const combinedNotes = [vortoxInfoNote, wraithNote].filter(Boolean);

        // 执行后需要 UI 确认，不要自动跳过
        context.setCurrentModal({
          type: "NIGHT_ACTION_CONFIRM",
          data: {
            roleName: isLegionActor ? roleName : playerFacingRoleLabel,
            actionDescription: mergedActionDesc,
            targetDescriptions: mergedTargets,
            extraNote:
              combinedNotes.length > 0 ? combinedNotes.join("\n") : undefined,
            // 军团名单（在分支前统一算好，见上方 SST 说明）
            storytellerRoster: legionStorytellerRoster,
            storytellerFacing: isLegionActor,
            onConfirm: async () => {
              const realContext: NightActionHandlerContext = {
                ...context,
                preview: false,
                ...(roleId === "yaggababble"
                  ? {
                      actionData: {
                        ...(context.actionData || {}),
                        phrase: yaggaPhrase,
                        curseSpoken: false,
                        spokenCount: yaggababbleSpokenCount,
                      },
                    }
                  : {}),
              };
              await executeViaNewEngine(realContext, roleId);
            },
            onCancel: () => {
              context.setSelectedActionTargets([]);
            },
          },
        });
        return true;
      }

      // 弹窗确认（含弹窗内安全防窥选人交互）
      const safeTargets = [...(context.selectedTargets || [])];

      // ⚠️ 展示用途：判断"行动者是否该先收到双子告知"（弹窗顺序），
      //    允许启发式占位，不得判胜（判胜在 app/gameLogic.ts）。
      const { evilTwinSeat, isGoodTwin } = resolveEvilTwinPairForDisplay(
        context.seats,
        (context as any).evilTwinPair
      );
      const isGoodTwinActiveActor =
        (context.gamePhase === "firstNight" || context.nightCount === 1) &&
        evilTwinSeat &&
        isGoodTwin(actorId);

      const openActiveSkillModal = () => {
        const hasToymaker =
          context.seats.some((s) => s.role?.id === "toymaker") ||
          ((context as any).activeFabled ?? []).some?.((f: any) =>
            typeof f === "string" ? f === "toymaker" : f?.id === "toymaker"
          ) ||
          ((context as any).snapshot as any)?.fabled?.some?.((f: any) =>
            typeof f === "string" ? f === "toymaker" : f?.id === "toymaker"
          );
        const isDemonActor =
          actorSeat?.role?.type === "demon" ||
          [
            "imp",
            "po",
            "zombuul",
            "pukka",
            "shabaloth",
            "fang_gu",
            "vigormortis",
            "vigor_mortis",
            "no_dashii",
            "vortox",
            "ojo",
            "al_hadikhia",
            "legion",
            "kazali",
            "leviathan",
            "riot",
            "lil_monsta",
            "leech",
            "lord_of_typhon",
            "hadesia",
            "lloam",
            "saint_demon",
            "titus",
            "liz",
            "taowu",
            "qiongqi",
            "taotie",
            "zhen",
          ].includes(roleId);
        const effectiveMinTargets =
          hasToymaker && isDemonActor ? 0 : minTargets;

        const hasAliveWraith = context.seats.some(
          (s) => s.role?.id === "wraith" && !s.isDead
        );
        const isEvilActor =
          actorSeat?.role?.type === "demon" ||
          actorSeat?.role?.type === "minion" ||
          (actorSeat?.role as any)?.team === "evil" ||
          (actorSeat as any)?.isEvilConverted === true ||
          ["demon_info", "minion_info"].includes(roleId);
        const wraithNote =
          hasAliveWraith && isEvilActor
            ? "⚠️ 场上有存活的亡魂，请将亡魂与邪恶玩家共同唤醒并在场监督。"
            : undefined;

        const extraNotes: string[] = [];
        if (vortoxInfoNote) {
          extraNotes.push(vortoxInfoNote);
        }
        if (isGoodTwinActiveActor) {
          extraNotes.push(
            `👥【双子告知】已告知该玩家：${evilTwinSeat.id + 1}号是镜像双子`
          );
        }
        // ⚠️ 原本在 isCorrupted（中毒/醉酒/涡流）时向确认弹窗追加
        // 「该角色处于醉酒/中毒状态，能力可能不生效」——已移除：
        // 技能确认页会视情况**交给玩家亲手点击**，「受干扰」属说书人视角信息，不得让玩家看到。
        // 说书人仍可在控制台的「当前的行动」中看到「行动（受干扰）」（GameConsole 保留）。
        if (wraithNote) {
          extraNotes.push(wraithNote);
        }
        if (hasToymaker && isDemonActor) {
          extraNotes.push("🎭 玩具匠在场：恶魔可选择不选目标（空刀）跳过攻击");
        }
        const extraNote =
          extraNotes.length > 0 ? extraNotes.join("\n") : undefined;
        // 🌀 A4：真恶魔（含 legion 等统一行动恶魔）在确认页要看到疯子本夜的选择。
        //    提示内容由 utils/playerView.ts 统一生成（多目标全列、0 目标也有明确文案）。

        // 😈 小恶魔自杀转火：若在进入前已明确选择自杀，且有多名存活爪牙，直接弹出爪牙晋升选择面板
        const isInitialImpSuicide =
          roleId === "imp" && safeTargets[0] === actorId;
        if (isInitialImpSuicide) {
          const aliveMinions = context.seats.filter(
            (s) => s.role?.type === "minion" && !s.isDead && s.id !== actorId
          );
          if (aliveMinions.length > 1) {
            context.setCurrentModal({
              type: "STORYTELLER_SELECT",
              data: {
                sourceId: actorId,
                roleId: "imp",
                roleName: "小恶魔",
                title: "😈 小恶魔自戕转火传位",
                description: `${actorId + 1}号小恶魔选择自杀！场上有 ${aliveMinions.length} 名存活爪牙，请选择由哪位爪牙晋升为新的【小恶魔】：`,
                targetCount: 1,
                filterCandidates: (s: Seat) =>
                  aliveMinions.some((m) => m.id === s.id),
                confirmLabel: "确认晋升为小恶魔",
                onConfirm: async (targetIds: number[]) => {
                  const chosenMinionId = targetIds[0];
                  const realContext: NightActionHandlerContext = {
                    ...context,
                    preview: false,
                    selectedTargets: safeTargets,
                    actionData: { successorSeatId: chosenMinionId },
                  };
                  await executeViaNewEngine(realContext, roleId);
                },
              },
            } as any);
            return;
          } else if (aliveMinions.length === 1) {
            actionDescription = `小恶魔选择自杀，将传位给爪牙【${aliveMinions[0].id + 1}号 ${aliveMinions[0].role?.name}】成为新小恶魔。`;
          }
        }

        // 🧠 洗脑师：被洗脑玩家的独立告知节点 —— 只告知，不执行任何技能。
        //    合成节点（目标自身没有任何夜间信息）走专属页面；
        //    目标自身有夜间技能时把告知挂到他那一步的确认页上（信息不丢）。
        const cerenovusNoticeStep = getCerenovusNoticeFromStep(
          context.nightInfo as any
        );
        const pendingCerenovusNotice =
          cerenovusNoticeStep ??
          getPendingCerenovusNotice(actorSeat as any, context.nightCount);
        if (cerenovusNoticeStep) {
          context.setCurrentModal({
            type: "CERENOVUS_NOTICE",
            data: {
              targetId: cerenovusNoticeStep.targetId,
              roleName: cerenovusNoticeStep.roleName,
              actorSeatId: context.seats.find(
                (s) => s.role?.id === "cerenovus" && !s.isDead
              )?.id,
              actorRoleName: "洗脑师",
            },
          } as any);
          return;
        }

        const yaggaPreviewDesc =
          roleId === "yaggababble" &&
          context.gamePhase !== "firstNight" &&
          (context.nightCount ?? 1) >= 2
            ? `🐍 牙噶巴卜今日已公开说出秘密短语【${(context as any).yaggababblePhrase || pickYaggababblePhrase(actorId)}】 ${Number((context as any).yaggababbleSpokenCountToday ?? 0)} 次（可选 0~${Number((context as any).yaggababbleSpokenCountToday ?? 0)} 名玩家死亡）：`
            : actionDescription;

        context.setCurrentModal({
          type: "NIGHT_ACTION_CONFIRM",
          data: {
            roleName: playerFacingRoleLabel,
            roleId,
            ...(roleId === "gossip"
              ? {
                  gossipStatement: String(
                    (context as any).gossipStatementToday ?? ""
                  ),
                  gossipDefaultTrue: Boolean(
                    (context as any).gossipTrueTonight ??
                      (context as any).snapshot?.gossipTrueTonight
                  ),
                }
              : {}),
            actionDescription: yaggaPreviewDesc,
            targetDescriptions,
            targetLimit: { min: effectiveMinTargets, max: maxTargets },
            actorSeatId: actorId,
            allowSelf,
            aliveOnly,
            initialSelectedTargets: safeTargets,
            // 🧠 该座位当夜有待送达的洗脑告知 → 确认页顶部额外渲染告知卡（玩家面）
            cerenovusNotice: pendingCerenovusNotice ?? undefined,
            /**
             * 🧠 需要「选角色」的角色白名单。
             * ✅ 2026-09-22 加入 `philosopher` —— 官方【哲学家】：
             *   「每局游戏限一次，**在夜晚时**，你可以选择一个善良角色：你获得该角色的能力。」
             *   ⇒ 选角色这一步**必须发生在夜间**（原先只在日间 `useDayActions` 的
             *     `ROLE_SELECT` 弹出，且 legacy 同时写了 `day:` 块 ⇒ 夜/日双入口、
             *     而夜间那条其实给的是**座位**选择，语义都不对）。
             *   本弹窗（`NightActionConfirmModal`）**本就支持选角色**
             *   （`onConfirm(targets, chosenRole)`，与洗脑师/奥乔同一条通路）⇒ 直接复用。
             */
            requiresRoleSelection:
              [
                "cerenovus",
                "ojo",
                "brewer",
                "philosopher",
                "pit_hag",
                "gambler",
                "courtier",
                "plague_doctor",
                "zhen",
              ].includes(roleId) ||
              (roleId === "summoner" &&
                (context.nightCount ?? 1) >= 3 &&
                context.gamePhase !== "firstNight"),
            /**
             * 🧠 哲学家：官方限定**只能选「善良角色」**（镇民 / 外来者）
             * ⇒ 候选角色表按阵营过滤，避免说书人误选爪牙/恶魔。
             * ⚠️ 阵营判定**必须走** `utils/seatAlignment::isTownsfolkOrOutsiderRole`
             *   （项目护栏明令：不许手写 `r.type === "townsfolk" || ...`）。
             */
            /**
             * 🎯 候选角色池收口到 `utils/roleSelectionPool`（可单测）。
             *
             * 🔴 2026-10-22（文案对账批 2）：原先只给哲学家过滤善良角色，
             *   洗脑师拿到的是**全部角色** ⇒ 说书人能把「小恶魔」当成疯狂角色。
             *   官方（officialRoleDocs.json · 洗脑师 · 角色简介）：
             *   「洗脑师会选择让一名玩家"疯狂"地证明自己是**某个镇民或外来者角色**。」
             *   ⇒ 洗脑师与哲学家同属「只能选善良角色」。
             *   麻脸巫婆 / 奥乔 / 酿酒师 仍是任意角色（官方没有善良限定）。
             */
            /**
             * 🩺 瘟疫医生（官方「当你死亡时，说书人会获得一个爪牙能力」）：
             *   候选池 = **不在场的爪牙**；若全部爪牙都在场，则退回全部爪牙角色。
             *   选中值经 onConfirm → actionData.minionRole 传给能力层。
             */
            roleSelectionTitle:
              roleId === "plague_doctor"
                ? "请选择说书人获得的爪牙能力（优先不在场爪牙）"
                : roleId === "zhen"
                  ? "请选择一名镇民角色（若该角色在场则中毒并死亡）"
                  : undefined,
            availableRoles: (() => {
              if (roleId !== "plague_doctor") {
                return availableRolesForRoleSelection(
                  roleId,
                  context.roles as any[]
                );
              }
              const inPlayMinionIds = new Set(
                context.seats
                  .filter((s) => isSeatMinion(s) && !s.isDead)
                  .map((s) => s.role?.id)
              );
              const allMinions = (context.roles as any[]).filter(
                (r) => r.type === "minion"
              );
              const notInPlay = allMinions.filter(
                (r) => !inPlayMinionIds.has(r.id)
              );
              return notInPlay.length > 0 ? notInPlay : allMinions;
            })(),
            selectedScript: (context as any).selectedScript,
            extraNote,
            // 🌀 A4：真恶魔的确认页必须看到「疯子本夜选择了谁」（官方：恶魔知道）。
            lunaticHint: isDemonActor
              ? (getLunaticNightHint(context.seats as Seat[]) ?? undefined)
              : undefined,
            // 🌀 A4（座位高亮版）：同一份数据以**结构化座位 ID** 再传一次，
            // 供选人网格把疯子选中的卡片改成紫色描边 + 紫色色块 + 「🌀 疯子目标」角标。
            lunaticTargetIds: isDemonActor
              ? getLunaticTargetSeatIds(context.seats as Seat[])
              : undefined,
            // 🌙 军团（P0 修复）：主动技能分支也必须注入说书人名单。
            //   军团 targetConfig 是 {min:0,max:1} → 走本分支（不是 maxTargets===0 那个）。
            storytellerRoster: legionStorytellerRoster,
            storytellerFacing: isLegionActor,
            onConfirm: async (
              chosenTargets?: number[],
              chosenRoleIdOrRole?: any
            ) => {
              const finalTargets =
                chosenTargets !== undefined ? chosenTargets : safeTargets;
              console.log(
                `[executeViaNewEngine] onConfirm FIRED for ${roleId}, targets:`,
                finalTargets,
                chosenRoleIdOrRole
              );

              // 🎭 玩具匠跳过攻击判定
              if (finalTargets.length === 0 && hasToymaker && isDemonActor) {
                context.addLog(
                  "🎭 玩具匠在场：恶魔选择跳过攻击，今晚无人被恶魔杀死"
                );
                const realContext: NightActionHandlerContext = {
                  ...context,
                  preview: false,
                  selectedTargets: [],
                };
                await executeViaNewEngine(realContext, roleId);
                return;
              }

              // 🎭 镇长替死技能修正弹窗
              const aliveCount = context.seats.filter((s) => !s.isDead).length;
              const targetedMayor = context.seats.find(
                (s) =>
                  finalTargets.includes(s.id) &&
                  s.role?.id === "mayor" &&
                  !s.isDead &&
                  (isBaristaCleared(s) || !isSeatDisabled(s, context.seats)) &&
                  aliveCount >= 3
              );
              if (
                isDemonActor &&
                targetedMayor &&
                context.actionData?.mayorSubstituteId === undefined
              ) {
                context.setCurrentModal({
                  type: "STORYTELLER_SELECT",
                  data: {
                    sourceId: actorId,
                    roleId: "mayor",
                    roleName: "镇长",
                    title: "🎭 技能修正：镇长替死判定",
                    description: `恶魔攻击了【${targetedMayor.id + 1}号-镇长】！作为说书人，你可以选择由另一名存活玩家替死，或者选择镇长本人正常死亡：`,
                    targetCount: 1,
                    filterCandidates: (s: Seat) => !s.isDead,
                    confirmLabel: "确认替死/击杀目标",
                    onConfirm: async (targetIds: number[]) => {
                      const chosenSubId = targetIds[0];
                      const realContext: NightActionHandlerContext = {
                        ...context,
                        preview: false,
                        selectedTargets: finalTargets,
                        actionData: {
                          ...(context.actionData || {}),
                          mayorSubstituteId: chosenSubId,
                        },
                      };
                      await executeViaNewEngine(realContext, roleId);
                    },
                  },
                } as any);
                return;
              }

              // 😈 小恶魔自杀转火：若有多名存活爪牙，弹出爪牙晋升选择面板
              const isImpSuicide =
                roleId === "imp" && finalTargets[0] === actorId;
              if (isImpSuicide) {
                const aliveMinions = context.seats.filter(
                  (s) =>
                    s.role?.type === "minion" && !s.isDead && s.id !== actorId
                );
                if (aliveMinions.length > 1) {
                  context.setCurrentModal({
                    type: "STORYTELLER_SELECT",
                    data: {
                      sourceId: actorId,
                      roleId: "imp",
                      roleName: "小恶魔",
                      title: "😈 小恶魔自戕转火传位",
                      description: `${actorId + 1}号小恶魔选择自杀！场上有 ${aliveMinions.length} 名存活爪牙，请选择由哪位爪牙晋升为新的【小恶魔】：`,
                      targetCount: 1,
                      filterCandidates: (s: Seat) =>
                        aliveMinions.some((m) => m.id === s.id),
                      confirmLabel: "确认晋升为小恶魔",
                      onConfirm: async (targetIds: number[]) => {
                        const chosenMinionId = targetIds[0];
                        const realContext: NightActionHandlerContext = {
                          ...context,
                          preview: false,
                          selectedTargets: finalTargets,
                          actionData: { successorSeatId: chosenMinionId },
                        };
                        await executeViaNewEngine(realContext, roleId);
                      },
                    },
                  } as any);
                  return;
                }
              }

              /**
               * 🧠 **哲学家**：官方「每局游戏限一次，**在夜晚时**，你可以选择一个善良角色：
               *   你获得该角色的能力。如果这个角色在场，他醉酒。」
               *
               * ✅ 2026-09-22 从「日间」迁到「夜间」（原先唯一可用的入口是日间
               *   `useDayActions` 的 `ROLE_SELECT`，而夜间节点给的是**座位**选择 —— 语义都不对）。
               *   走的是与**洗脑师 / 奥乔完全相同的通路**：确认窗内选角色
               *   ⇒ 把所选角色喂给 `actionData.chosenRoleId`
               *   ⇒ `useNightActionHandler` 把 `context.actionData` 整体作为
               *     `storytellerInput` 传给管道（本文件 `storytellerInput: context.actionData`）
               *   ⇒ `philosopher.ability.ts::calculate` 读 `ctx.storytellerInput?.chosenRoleId` ✓
               *
               * ⚠️ `selectedTargets` 传 `finalTargets`（通常为空 —— 哲学家选的是**角色**不是座位），
               *   但保留原值以免影响「能力本体已按角色运行」之外既有语义。
               */
              /**
               * 🧙 **麻脸巫婆**：官方「选择一名玩家**和一个角色**，如果该角色不在场，
               *   他变成该角色」。选中的角色必须喂给能力侧的 `calculate`
               *   （它读 `storytellerInput.chosenRoleId / newRoleId`）。
               */
              // 🗣️ 造谣者（P0-4）：夜间现场裁定真假 ⇒ 写入 actionData 走标准管道
              if (roleId === "gossip") {
                const gossipTrue =
                  typeof chosenRoleIdOrRole === "object" &&
                  chosenRoleIdOrRole !== null &&
                  "gossipTrue" in (chosenRoleIdOrRole as any)
                    ? Boolean((chosenRoleIdOrRole as any).gossipTrue)
                    : Boolean((context as any).gossipTrueTonight);
                const realContext: NightActionHandlerContext = {
                  ...context,
                  preview: false,
                  selectedTargets: finalTargets,
                  actionData: {
                    ...(context.actionData || {}),
                    statement: String(
                      (context as any).gossipStatementToday ?? ""
                    ),
                    isStatementTrue: gossipTrue,
                  },
                };
                await executeViaNewEngine(realContext, roleId);
                return;
              }

              if (roleId === "pit_hag") {
                const chosenRoleId =
                  typeof chosenRoleIdOrRole === "string"
                    ? chosenRoleIdOrRole
                    : chosenRoleIdOrRole?.id;
                if (!chosenRoleId) {
                  showAlert("麻脸巫婆必须选择一个角色");
                  return;
                }
                const realContext: NightActionHandlerContext = {
                  ...context,
                  preview: false,
                  selectedTargets: finalTargets,
                  actionData: {
                    chosenRoleId,
                    newRoleId: chosenRoleId,
                    roleId: chosenRoleId,
                  },
                };
                await executeViaNewEngine(realContext, roleId);
                return;
              }

              if (roleId === "plague_doctor") {
                const chosenRoleId =
                  typeof chosenRoleIdOrRole === "string"
                    ? chosenRoleIdOrRole
                    : chosenRoleIdOrRole?.id;
                if (!chosenRoleId) {
                  showAlert("瘟疫医生必须选择一个爪牙能力");
                  return;
                }
                const realContext: NightActionHandlerContext = {
                  ...context,
                  preview: false,
                  selectedTargets: finalTargets,
                  actionData: {
                    ...(context.actionData || {}),
                    minionRole: chosenRoleId,
                  },
                };
                await executeViaNewEngine(realContext, roleId);
                return;
              }

              if (roleId === "gambler") {
                if (finalTargets.length !== 1) {
                  showAlert("赌徒必须选择一名目标玩家");
                  return;
                }
                const chosenRoleId =
                  typeof chosenRoleIdOrRole === "string"
                    ? chosenRoleIdOrRole
                    : chosenRoleIdOrRole?.id;
                if (!chosenRoleId) {
                  showAlert("赌徒必须选择一个猜测角色");
                  return;
                }
                const realContext: NightActionHandlerContext = {
                  ...context,
                  preview: false,
                  selectedTargets: finalTargets,
                  actionData: {
                    ...(context.actionData || {}),
                    guessedRole: chosenRoleId,
                  },
                };
                await executeViaNewEngine(realContext, roleId);
                return;
              }

              if (roleId === "courtier") {
                const chosenRoleId =
                  typeof chosenRoleIdOrRole === "string"
                    ? chosenRoleIdOrRole
                    : chosenRoleIdOrRole?.id;
                if (!chosenRoleId) {
                  showAlert("侍臣必须选择一个目标角色");
                  return;
                }
                const realContext: NightActionHandlerContext = {
                  ...context,
                  preview: false,
                  selectedTargets: finalTargets,
                  actionData: {
                    ...(context.actionData || {}),
                    targetRoleId: chosenRoleId,
                    roleId: chosenRoleId,
                  },
                };
                await executeViaNewEngine(realContext, roleId);
                return;
              }

              if (roleId === "zhen") {
                const chosenRoleId =
                  typeof chosenRoleIdOrRole === "string"
                    ? chosenRoleIdOrRole
                    : chosenRoleIdOrRole?.id;
                if (!chosenRoleId) {
                  showAlert("鸩必须选择一个镇民角色");
                  return;
                }
                const realContext: NightActionHandlerContext = {
                  ...context,
                  preview: false,
                  selectedTargets: [],
                  actionData: {
                    ...(context.actionData || {}),
                    roleId: chosenRoleId,
                    targetRoleId: chosenRoleId,
                  },
                };
                await executeViaNewEngine(realContext, roleId);
                return;
              }

              if (roleId === "summoner") {
                const chosenRoleId =
                  typeof chosenRoleIdOrRole === "string"
                    ? chosenRoleIdOrRole
                    : chosenRoleIdOrRole?.id;
                const realContext: NightActionHandlerContext = {
                  ...context,
                  preview: false,
                  selectedTargets: finalTargets,
                  actionData: {
                    ...(context.actionData || {}),
                    ...(chosenRoleId
                      ? { newRoleId: chosenRoleId, chosenRoleId }
                      : {}),
                  },
                };
                await executeViaNewEngine(realContext, roleId);
                return;
              }

              if (roleId === "philosopher") {
                const chosenRoleId =
                  typeof chosenRoleIdOrRole === "string"
                    ? chosenRoleIdOrRole
                    : chosenRoleIdOrRole?.id;
                if (!chosenRoleId) {
                  showAlert("哲学家必须选择一个善良角色");
                  return;
                }
                const selectedRole = context.roles.find(
                  (r) => r.id === chosenRoleId
                );
                const chosenRoleName = selectedRole?.name || chosenRoleId;
                const realContext: NightActionHandlerContext = {
                  ...context,
                  preview: false,
                  selectedTargets: finalTargets,
                  actionData: { roleName: chosenRoleName, chosenRoleId },
                };
                await executeViaNewEngine(realContext, roleId);
                return;
              }

              // 🧠 洗脑师：已在行动确认窗内同时选定目标与角色，无需二级弹窗，直接执行管道
              if (roleId === "cerenovus") {
                if (finalTargets.length !== 1) {
                  showAlert("洗脑师必须选择一名玩家");
                  return;
                }
                const chosenRoleId =
                  typeof chosenRoleIdOrRole === "string"
                    ? chosenRoleIdOrRole
                    : chosenRoleIdOrRole?.id;
                if (!chosenRoleId) {
                  showAlert("洗脑师必须选择一个角色");
                  return;
                }
                const selectedRole = context.roles.find(
                  (r) => r.id === chosenRoleId
                );
                const chosenRoleName = selectedRole?.name || chosenRoleId;
                const realContext: NightActionHandlerContext = {
                  ...context,
                  preview: false,
                  selectedTargets: finalTargets,
                  actionData: { roleName: chosenRoleName, chosenRoleId },
                };
                await executeViaNewEngine(realContext, roleId);
                return;
              }

              // 👁️ 奥乔：选择角色名进行暗杀
              if (roleId === "ojo") {
                const chosenRoleId =
                  typeof chosenRoleIdOrRole === "string"
                    ? chosenRoleIdOrRole
                    : chosenRoleIdOrRole?.id;
                if (!chosenRoleId) {
                  showAlert("奥乔必须选择一个角色");
                  return;
                }
                const selectedRole = context.roles.find(
                  (r) => r.id === chosenRoleId
                );
                const chosenRoleName = selectedRole?.name || chosenRoleId;
                const aliveTargetSeat = context.seats.find(
                  (s) => s.role?.id === chosenRoleId && !s.isDead
                );
                if (!aliveTargetSeat) {
                  context.setCurrentModal({
                    type: "STORYTELLER_SELECT",
                    data: {
                      sourceId: actorId,
                      roleId: "ojo",
                      roleName: "奥乔",
                      title: "👁️ 奥乔空刀替死指派",
                      description: `奥乔选择了角色【${chosenRoleName}】，但该角色当前不在场或已死亡！请说书人指定一名存活玩家死亡：`,
                      targetCount: 1,
                      filterCandidates: (s: Seat) => !s.isDead,
                      confirmLabel: "确认击杀该玩家",
                      onConfirm: async (targetIds: number[]) => {
                        const fallbackTargetId = targetIds[0];
                        const realContext: NightActionHandlerContext = {
                          ...context,
                          preview: false,
                          selectedTargets: [],
                          actionData: {
                            ...(context.actionData || {}),
                            targetRoleId: chosenRoleId,
                            fallbackTargetId,
                          },
                        };
                        await executeViaNewEngine(realContext, roleId);
                      },
                    },
                  } as any);
                  return;
                } else {
                  const realContext: NightActionHandlerContext = {
                    ...context,
                    preview: false,
                    selectedTargets: [aliveTargetSeat.id],
                    actionData: {
                      ...(context.actionData || {}),
                      targetRoleId: chosenRoleId,
                    },
                  };
                  await executeViaNewEngine(realContext, roleId);
                  return;
                }
              }

              // 🍺 酿酒师：选择镇民角色并预设信息
              if (roleId === "brewer") {
                const chosenRoleId =
                  typeof chosenRoleIdOrRole === "string"
                    ? chosenRoleIdOrRole
                    : chosenRoleIdOrRole?.id;
                if (!chosenRoleId) {
                  showAlert("酿酒师必须选择一个镇民角色");
                  return;
                }
                const selectedRole = context.roles.find(
                  (r) => r.id === chosenRoleId
                );
                const chosenRoleName = selectedRole?.name || chosenRoleId;
                const realContext: NightActionHandlerContext = {
                  ...context,
                  preview: false,
                  selectedTargets: [],
                  actionData: {
                    ...(context.actionData || {}),
                    targetRoleId: chosenRoleId,
                    roleId: chosenRoleId,
                    message: `由酿酒师给出的【${chosenRoleName}】预设信息`,
                    info: `由酿酒师给出的【${chosenRoleName}】预设信息`,
                  },
                };
                await executeViaNewEngine(realContext, roleId);
                return;
              }

              // 👥 镜像双子：把对立双子作为 twinId 透传，确保能力侧完成确权绑定
              if (roleId === "evil_twin") {
                const { goodTwinSeat } = resolveEvilTwinPairForDisplay(
                  context.seats,
                  (context as any).evilTwinPair
                );
                const realContext: NightActionHandlerContext = {
                  ...context,
                  preview: false,
                  selectedTargets: finalTargets,
                  actionData: {
                    ...(context.actionData || {}),
                    twinId: goodTwinSeat?.id ?? null,
                  },
                };
                await executeViaNewEngine(realContext, roleId);
                return;
              }

              // 用户确认后，用选中的目标参数执行真实管道
              const realContext: NightActionHandlerContext = {
                ...context,
                preview: false,
                selectedTargets: finalTargets,
                ...(roleId === "yaggababble"
                  ? {
                      actionData: {
                        ...(context.actionData || {}),
                        phrase:
                          (context as any).yaggababblePhrase ||
                          pickYaggababblePhrase(actorId),
                        curseSpoken: yaggababbleSpokenCount > 0,
                        spokenCount: yaggababbleSpokenCount,
                      },
                    }
                  : {}),
              };
              await executeViaNewEngine(realContext, roleId);
            },
            onCancel: () => {
              const alreadyExecuted =
                actorId !== null &&
                actorId !== undefined &&
                context.hasUsedAbility(roleId, actorId);
              console.log(`[executeViaNewEngine] onCancel for ${roleId}`, {
                alreadyExecuted,
              });
              context.setSelectedActionTargets([]);
              // 「撤销本次行动」：只有本夜该角色确实已执行过才回退，
              // 否则会连上一步无关操作一起撤掉。
              if (alreadyExecuted) {
                context.undo?.();
              }
            },
          },
        });
      };

      // 情况 3：主动技能角色，先单独唤醒告知“X号是镜像双子”，再触发技能确认弹窗和技能结果弹窗
      if (isGoodTwinActiveActor) {
        context.setCurrentModal({
          type: "NIGHT_ACTION_CONFIRM",
          data: {
            roleName: `${playerFacingRoleLabel}（双子告知）`,
            actionDescription: `👥【双子告知】请先告知${actorId + 1}号玩家：\n${evilTwinSeat.id + 1}号是镜像双子！`,
            targetDescriptions: [
              `【双子告知】${evilTwinSeat.id + 1}号是镜像双子`,
            ],
            onConfirm: () => {
              openActiveSkillModal();
            },
            onCancel: () => {
              context.setSelectedActionTargets([]);
            },
          },
        });
        return true;
      }

      openActiveSkillModal();
      return true;
    }

    // ============ 非预览模式：执行完整管道 ============
    if (actorId !== undefined && actorId >= 0) {
      context.wokenThisNight?.add(actorId);
    }
    console.log(
      `[executeViaNewEngine] FULL EXECUTION for ${roleId}, targets:`,
      context.selectedTargets
    );

    // 从 snapshot 中提取更新后的座位状态，并同步状态
    let updatedSeats = resultContext.snapshot.seats as Seat[];
    console.log(
      `[executeViaNewEngine] Syncing ${updatedSeats.length} seats from engine snapshot`
    );

    // 提取双子对信息（供后续状态同步与结果展示共用）
    const evilTwinPair = (resultContext as any)?.snapshot?.evilTwinPair;

    // 🔧 消费能力管道的 stateUpdates 指令（赌徒/水手/吟游诗人等角色经此下发状态变更）
    const stateUpdates = resultContext.meta.stateUpdates;
    if (stateUpdates) {
      updatedSeats = applyStateUpdates(
        updatedSeats,
        stateUpdates,
        context.nightCount
      );
      console.log(
        `[executeViaNewEngine] Applied stateUpdates: ${stateUpdates.type}`
      );
    }

    // 同步 updatedSeats 的引擎字段（statusEffects → isPoisoned/isDrunk 等），
    // 确保 computeIsPoisoned 能读取到最新中毒状态
    // 同时同步管家/侍从的主人选择（butlerResult → seat.masterId）
    const butlerRec =
      (resultContext as any)?.actionNode?.meta?.butlerResult ||
      (resultContext as any)?.snapshot?._abilityResults?.butler;
    // 🔧 方古跳变消费（W8.14.14）：引擎 stateUpdate 已把外来者 role 改为 fang_gu、
    //   原方古标记死亡。此处读取 fangGuJump（新方古座位 id），确保：
    //   ① 新方古 role 正确同步到 UI（`...u` 已含 role，此处再兜底防 prev 覆盖）；
    //   ② 跳变当晚原方古死亡标记落地（isDead）→ 后续判胜/队列正确。
    const fangGuJump =
      ((resultContext as any)?.snapshot?.fangGuJump ??
      (resultContext as any)?.meta?.fangGuJump ??
      (resultContext as any)?.snapshot?._abilityResults?.fang_gu?.becomesFangGu)
        ? (resultContext as any)?.snapshot?._abilityResults?.fang_gu?.targetId
        : null;
    const fangGuActorId = (resultContext as any)?.actionNode?.seatId;
    let syncedSeats: Seat[] = updatedSeats
      ? updatedSeats.map((u: any) => {
          const prev = context.seats.find((s) => s.id === u.id);
          if (!prev) return u as Seat;
          const synced = syncStatusEffectsToSeat(prev, u);
          let next = {
            ...prev,
            ...u,
            ...synced,
            id: prev.id,
            statusDetails: Array.from(
              new Set([
                ...(synced.statusDetails || []),
                ...(u.statusDetails || []),
              ])
            ),
          } as Seat;
          // 🔧 管家/侍从：把引擎算出的主人同步到 seat.masterId（否则投票校验读不到主人）
          if (
            butlerRec?.masterSet &&
            (next.role?.id === "butler" || next.role?.id === "qutler")
          ) {
            next = { ...next, masterId: butlerRec.masterId as number };
          }
          // 🔧 方古跳变：新方古（原外来者）role 强制同步为 fang_gu/demon
          if (fangGuJump != null && u.id === fangGuJump) {
            next = {
              ...next,
              role: {
                ...(next.role ?? {}),
                id: "fang_gu",
                name: "方古",
                type: "demon",
              },
              isEvilConverted: true,
              isGoodConverted: false,
            } as Seat;
          }
          // 🔧 方古跳变：原方古（行动者）死亡标记兜底同步
          if (
            fangGuJump != null &&
            u.id === fangGuActorId &&
            next.isDead !== true
          ) {
            next = {
              ...next,
              isDead: true,
              markedForDeath: true,
              deathSource: (next as any).deathSource || "fang_gu_jump",
            } as Seat;
          }
          // 🧠 洗脑师：疯狂角色与状态同步
          if ((u as any).cerenovusMadnessRole || (u as any).isMad) {
            next = {
              ...next,
              isMad: true,
              cerenovusMadnessRole:
                (u as any).cerenovusMadnessRole ||
                (next as any).cerenovusMadnessRole,
            };
          }
          return next;
        })
      : [];

    // 🎭 酒鬼 / 提线木偶：官方明确"这些能力不会产生任何效果"（提线木偶条目：
    //    「认为自己是提线木偶的玩家所抽取到的善良角色对应的能力不会产生任何效果，
    //      但说书人会假装这些效果生效了。这与酒鬼的运作方式相似。」）
    //    因此这里**丢弃管道对座位状态的改动**：不真杀、不真改状态、不影响他人。
    //    玩家页仍会看到"生效了"的结果（由上面的假值校验层给出）。
    syncedSeats = discardDisguisedSideEffects(
      context.seats,
      syncedSeats,
      actorSeat as any
    );
    if (isDisguisedIneffectiveActor(actorSeat as any)) {
      context.addLog(
        `[规则] ${(actorSeat?.id ?? 0) + 1}号 的能力按官方规则不产生任何效果（酒鬼/提线木偶）`
      );
    }

    // 🩸 痢蛭不死守卫：宿主存活且痢蛭自身未醉酒/中毒时，夜杀/自杀之外效果不能杀死痢蛭
    if (syncedSeats.length > 0) {
      syncedSeats = syncedSeats.map((s) => {
        const prev = context.seats.find((p) => p.id === s.id);
        if (!prev || prev.isDead) return s;
        const dyingNow = s.isDead || (s as any).markedForDeath;
        if (
          dyingNow &&
          isProtectedByAliveLeechHost(
            context.seats,
            prev,
            (s as any).deathSource
          )
        ) {
          context.addLog(
            `🩸 ${s.id + 1}号(痢蛭) 宿主仍存活，免疫本次夜间死亡`
          );
          return {
            ...prev,
            isDead: false,
            markedForDeath: false,
          } as Seat;
        }
        return s;
      });
    }

    // 👁️ P1-5：恐惧之灵目标落地（中毒/醉酒/失效时不覆盖）
    if (roleId === "fearmonger") {
      const fearApplied =
        (resultContext.meta as any)?.abilityEffective !== false &&
        (resultContext.meta as any)?.isCorrupted !== true;
      const fearTarget =
        (resultContext.snapshot as any)?.fearTarget ??
        (resultContext.meta as any)?.abilityResult?.targetId ??
        context.selectedTargets?.[0] ??
        null;
      if (fearApplied && typeof fearTarget === "number") {
        context.setFearmongerTargetId?.(fearTarget);
      } else if (!fearApplied) {
        context.setFearmongerTargetId?.(null);
      }
    }

    if (syncedSeats.length > 0) {
      syncedSeats = checkAndUpdatePixieAbility(syncedSeats, context.addLog);
      // 🔧 补调 setDeadThisNight：新引擎管道（imp.ability 等）只设 markedForDeath → isDead，
      //   不调 killPlayer 也不记录 deadThisNight，导致天亮报告永远"平安夜"、
      //   送葬者技能失效。此处比较 prev / new isDead，对新增死亡补记。
      const prevSeats = context.seats;
      const isDemonActor = isSeatDemon(actorSeat as any);
      const newlyDead: number[] = [];
      syncedSeats.forEach((newSeat) => {
        const prevSeat = prevSeats.find((s) => s.id === newSeat.id);
        if (newSeat.isDead && (!prevSeat || !prevSeat.isDead)) {
          if (!newlyDead.includes(newSeat.id)) newlyDead.push(newSeat.id);
        }
      });

      // 👵 祖母连带死亡处理：如果死者是恶魔击杀的孙子，祖母连带暴毙
      if (isDemonActor && newlyDead.length > 0) {
        for (const deadId of [...newlyDead]) {
          const grandmaDeaths = resolveGrandmotherChainDeaths(
            syncedSeats as any,
            deadId,
            true
          );
          for (const gid of grandmaDeaths) {
            if (!newlyDead.includes(gid)) {
              newlyDead.push(gid);
              syncedSeats = syncedSeats.map((s) =>
                s.id === gid
                  ? {
                      ...s,
                      isDead: true,
                      markedForDeath: true,
                      diedAtNight: context.nightCount,
                      killedBy: "grandmother_chain",
                      deathSource: "grandmother_chain",
                      statusDetails: [
                        ...(s.statusDetails ?? []),
                        `孙子${deadId + 1}号被恶魔杀死`,
                      ],
                    }
                  : s
              );
              context.addLog(
                `👵 祖母连带死亡：${gid + 1}号祖母因孙子${deadId + 1}号被恶魔杀死而连带暴毙`
              );
            }
          }
        }
      }

      // 🩸 痢蛭宿主连带死亡：宿主夜间死亡时，对应的痢蛭立即死亡
      if (newlyDead.length > 0) {
        for (const deadId of [...newlyDead]) {
          const leechDeaths = resolveLeechChainDeaths(
            syncedSeats as any,
            deadId
          );
          for (const lid of leechDeaths) {
            if (!newlyDead.includes(lid)) {
              newlyDead.push(lid);
              syncedSeats = syncedSeats.map((s) =>
                s.id === lid
                  ? {
                      ...s,
                      isDead: true,
                      markedForDeath: true,
                      diedAtNight: context.nightCount,
                      killedBy: "leech_host_death",
                      deathSource: "leech_host_death",
                      statusDetails: [
                        ...(s.statusDetails ?? []),
                        `宿主${deadId + 1}号已死亡`,
                      ],
                    }
                  : s
              );
              context.addLog(
                `🩸 痢蛭连带死亡：宿主${deadId + 1}号死亡，${lid + 1}号痢蛭随之立即死亡`
              );
            }
          }
        }
      }

      // 🩸 清理因来源玩家死亡/失去能力而终止的持续中毒（寡妇 / 痢蛭等）
      syncedSeats = cleanupDeadSourcePoisons(syncedSeats);

      // 收集死亡触发唤醒 & 不可变标记 hasAbilityEvenDead / 红唇女郎继承 / 一次性消耗标记
      const deathWakeupsToEnqueue: Array<{ seatId: number; roleId: string }> =
        [];
      const selfDeadTriggerIds = new Set<number>();
      if (newlyDead.length > 0 && context.enqueueDeathTriggeredIfNeeded) {
        for (const id of newlyDead) {
          const deadSeat = syncedSeats.find((s) => s.id === id);
          if (!deadSeat) continue;
          const wakeups = resolveDeathEventWakeups(
            syncedSeats,
            id,
            deadSeat.role?.id
          );
          for (const w of wakeups) {
            if (w.reason === "self") selfDeadTriggerIds.add(w.seatId);
            deathWakeupsToEnqueue.push({ seatId: w.seatId, roleId: w.roleId });
          }
        }
      }

      // 💄 红唇女郎继承恶魔：若恶魔（含小怪宝照看者）死亡且死后存活玩家≥4（排除旅行者），红唇女郎立刻变成恶魔
      const deadDemon = newlyDead.find((id) => {
        const seat = syncedSeats.find((s) => s.id === id);
        return (
          (seat?.role?.type === "demon" ||
            (seat as any)?.isLilMonstaHolder === true ||
            Boolean(seat?.statusDetails?.includes("is_lil_monsta"))) &&
          !seat?.isDemonSuccessor
        );
      });
      let scarletWomanSuccessor: {
        swId: number;
        demonRoleId: string;
        demonRoleName: string;
        fromLilMonstaHolder: boolean;
      } | null = null;
      if (deadDemon != null) {
        const aliveNonTravelers = syncedSeats.filter(
          (s) => isSeatAlive(s) && s.role?.type !== "traveler"
        ).length;
        const swSeat = syncedSeats.find(
          (s) =>
            s.role?.id === "scarlet_woman" &&
            isSeatAlive(s) &&
            (isBaristaCleared(s) || !isSeatDisabled(s, syncedSeats))
        );
        if (aliveNonTravelers >= 4 && swSeat) {
          const deadDemonSeat = syncedSeats.find((s) => s.id === deadDemon);
          const fromLilMonstaHolder = Boolean(
            (deadDemonSeat as any)?.isLilMonstaHolder ||
              deadDemonSeat?.statusDetails?.includes("is_lil_monsta")
          );
          scarletWomanSuccessor = {
            swId: swSeat.id,
            demonRoleId: deadDemonSeat?.role?.id || "imp",
            demonRoleName: deadDemonSeat?.role?.name || "小恶魔",
            fromLilMonstaHolder,
          };
        }
      }

      const exorcistRes =
        roleId === "exorcist"
          ? ((resultContext as any)?.meta?.exorcistResult ||
            (resultContext as any)?.snapshot?._abilityResults?.exorcist)
          : null;
      // 同步 isGoodTwin / 一次性夜间能力消耗 / selfDeadTrigger hasAbilityEvenDead / 驱魔人封锁（全不可变更新后再统一 setSeats）
      const goodTwinSeatIdFromPair =
        evilTwinPair != null
          ? (evilTwinPair.goodSeatId ?? evilTwinPair.goodId)
          : null;
      syncedSeats = syncedSeats.map((s) => {
        let nextSeat: any = s;
        if (exorcistRes && s.id === actorId) {
          if (exorcistRes.targetId != null) {
            nextSeat = {
              ...nextSeat,
              lastExorcistTarget: exorcistRes.targetId,
            };
          }
        }
        if (
          exorcistRes?.blocked === true &&
          exorcistRes.targetId != null &&
          s.id === exorcistRes.targetId
        ) {
          const prevEffects = (nextSeat.statusEffects ?? []).filter(
            (e: any) =>
              !(
                e?.type === "exorcist_blocked" &&
                (e?.appliedAtNight == null ||
                  e.appliedAtNight === context.nightCount)
              )
          );
          nextSeat = {
            ...nextSeat,
            statusEffects: [
              ...prevEffects,
              {
                type: "exorcist_blocked",
                source: "exorcist",
                sourceSeatId: actorId,
                appliedAtNight: context.nightCount,
                expiresAtNight: context.nightCount + 1,
                expiresAtDusk: true,
                duration: "until_dusk",
              },
            ],
          };
        }
        if (selfDeadTriggerIds.has(s.id) && !nextSeat.hasAbilityEvenDead) {
          nextSeat = { ...nextSeat, hasAbilityEvenDead: true };
        }
        if (
          scarletWomanSuccessor?.fromLilMonstaHolder &&
          s.id === deadDemon
        ) {
          nextSeat = {
            ...nextSeat,
            isLilMonstaHolder: false,
            statusDetails: (nextSeat.statusDetails || []).filter(
              (d: any) => d !== "is_lil_monsta" && d !== "照看小怪宝"
            ),
          };
        }
        if (scarletWomanSuccessor && s.id === scarletWomanSuccessor.swId) {
          nextSeat = scarletWomanSuccessor.fromLilMonstaHolder
            ? {
                ...nextSeat,
                isLilMonstaHolder: true,
                isDemonSuccessor: true,
                statusDetails: Array.from(
                  new Set([
                    ...(nextSeat.statusDetails || []),
                    "is_lil_monsta",
                    "照看小怪宝",
                  ])
                ),
              }
            : {
                ...nextSeat,
                role: {
                  ...(nextSeat.role ?? {}),
                  id: scarletWomanSuccessor.demonRoleId,
                  name: scarletWomanSuccessor.demonRoleName,
                  type: "demon",
                },
                roleId: scarletWomanSuccessor.demonRoleId,
                isDemonSuccessor: true,
              };
        }
        if (goodTwinSeatIdFromPair != null) {
          nextSeat = {
            ...nextSeat,
            isGoodTwin: s.id === goodTwinSeatIdFromPair,
          };
        }
        if (actorId !== undefined && actorId >= 0 && s.id === actorId) {
          if (roleId.trim() === "juggler") {
            nextSeat = {
              ...nextSeat,
              jugglerNightSettled: true,
              hasUsedNightAbility: true,
            };
          }
          if (seatHasAcquiredAbility(nextSeat, roleId)) {
            const consumed: string[] = Array.isArray(
              nextSeat.inheritedAbilityConsumed
            )
              ? nextSeat.inheritedAbilityConsumed
              : [];
            nextSeat = {
              ...nextSeat,
              ...(nextSeat.role?.id === "pixie"
                ? { pixieAbilityUsed: true }
                : {}),
              inheritedAbilityConsumed: consumed.includes(roleId)
                ? consumed
                : [...consumed, roleId],
            };
          }
        }
        return nextSeat as Seat;
      });

      context.setSeats(syncedSeats);

      if (newlyDead.length > 0 && context.setDeadThisNight) {
        context.setDeadThisNight((prev: number[]) => {
          const set = new Set(prev);
          for (const id of newlyDead) set.add(id);
          return Array.from(set);
        });
      }
      if (
        deathWakeupsToEnqueue.length > 0 &&
        context.enqueueDeathTriggeredIfNeeded
      ) {
        for (const w of deathWakeupsToEnqueue) {
          context.enqueueDeathTriggeredIfNeeded(w.seatId, w.roleId);
        }
      }

      // 🌺 罂粟种植者夜间死亡处理：当晚恶魔与爪牙互相认识（官方规则）
      const deadPoppy = newlyDead
        .map((id) => syncedSeats.find((s) => s.id === id))
        .find(
          (s) =>
            s?.role?.id === "poppy_grower" &&
            (isBaristaCleared(s) || !isSeatDisabled(s, syncedSeats))
        );
      if (deadPoppy) {
        if ((context as any).setPoppyGrowerDead) {
          (context as any).setPoppyGrowerDead(true);
        }
        context.addLog("🌺 罂粟种植者已死亡！恶魔与爪牙将在当晚互相认识。");
        // 动态唤醒爪牙与恶魔互认
        if (context.insertIntoWakeQueueAfterCurrent) {
          const aliveMinions = syncedSeats.filter(
            (s) => isSeatMinion(s) && isSeatAlive(s)
          );
          const aliveDemon = syncedSeats.find(
            (s) => isSeatDemon(s) && isSeatAlive(s)
          );
          for (const m of aliveMinions) {
            context.insertIntoWakeQueueAfterCurrent(m.id, {
              force: true,
              position: "priority",
              stepOverride: "minion_info",
              reinsertIfProcessed: true,
            });
          }
          if (aliveDemon) {
            context.insertIntoWakeQueueAfterCurrent(aliveDemon.id, {
              force: true,
              position: "priority",
              stepOverride: "demon_info",
              reinsertIfProcessed: true,
            });
          }
        }
      }

      if (deadDemon != null) {
        if (scarletWomanSuccessor) {
          context.addLog(
            `💄 红唇女郎（${scarletWomanSuccessor.swId + 1}号）继承为新的恶魔【${scarletWomanSuccessor.demonRoleName}】，游戏继续！`
          );
        } else if (context.checkGameOver) {
          context.checkGameOver(syncedSeats, deadDemon, false);
          context.addLog(`⚔️ 恶魔 ${deadDemon + 1} 号死亡，触发胜负判定`);
        }
      } else if (newlyDead.length > 0 && context.checkGameOver) {
        const aliveAfterNight = syncedSeats.filter(
          (s: any) => s.role && s.isDead !== true
        ).length;
        if (aliveAfterNight <= 2) {
          context.checkGameOver(syncedSeats, null as any, false);
          context.addLog(
            `⚖️ 夜后仅剩 ${aliveAfterNight} 名存活玩家，触发胜负判定`
          );
        }
      }

      // 🌾 农夫遇害传承：如果死者中有农夫且未中毒/醉酒，弹出选择新农夫面板
      // 判定抽到纯函数里（含「中毒/醉酒农夫不触发」的官方边界），便于单测覆盖
      const deadFarmerId = findFarmerSuccessionTrigger(
        prevSeats as any,
        newlyDead,
        (seat, all) => computeIsPoisoned(seat as any, all as any)
      );
      const aliveGoodCandidates = syncedSeats.filter(
        (s) =>
          !s.isDead &&
          !s.isEvilConverted &&
          s.role?.type !== "demon" &&
          s.role?.type !== "minion" &&
          s.role?.id !== "farmer"
      );

      if (deadFarmerId !== undefined && aliveGoodCandidates.length > 0) {
        context.setCurrentModal({
          type: "STORYTELLER_SELECT",
          data: {
            sourceId: deadFarmerId,
            roleId: "farmer",
            roleName: "农夫",
            title: "🌾 农夫遇害传承",
            description: `${deadFarmerId + 1}号【农夫】在夜间遇害！请为农夫选择一名存活善良玩家成为新【农夫】：`,
            targetCount: 1,
            filterCandidates: (s: Seat) =>
              aliveGoodCandidates.some((c) => c.id === s.id),
            confirmLabel: "确认转变为新农夫",
            onConfirm: (targetIds: number[]) => {
              const targetId = targetIds[0];
              if (targetId === undefined || targetId === null) {
                // 没选到人（理论上弹窗会禁用确认）→ 不改变任何座位，直接继续流程
                context.continueToNextAction();
                return;
              }

              // 1) 身份**整体替换**为新农夫（唯一事实来源：role 对象 + legacy roleId/roleName/roleType + 标记），
              //    这样界面立刻显示为「农夫」，技能也随之按农夫解析。
              const finalSeats = applyFarmerSuccession(
                syncedSeats as any,
                targetId
              ).seats as unknown as Seat[];
              context.setSeats(finalSeats);

              // 2) 让引擎把该玩家当作农夫处理：插入后续唤醒队列并带 roleOverride
              //    （沿用「方古跳变」的既有范式，否则后续步骤仍按旧角色解析）。
              context.insertIntoWakeQueueAfterCurrent?.(targetId, {
                roleOverride: {
                  id: "farmer",
                  name: "农夫",
                  type: "townsfolk",
                } as any,
                logLabel: `🌾 新农夫（${targetId + 1}号 · 身份变更）`,
              });

              context.addLog(
                `🌾 农夫传承完成：${targetId + 1}号玩家转变为新【农夫】`
              );

              // 3) 立即唤醒新农夫并展示结果页。
              //    🌾 2026-09-14 用户实测缺陷修复：本页在传承场景下是**说书人执行指令**，
              //    第一行必须写「唤醒XX号玩家，告知他/她：」（XX = 新农夫座位号），
              //    而不是通用的「农夫获得信息」——后者既没告诉说书人该叫谁，
              //    又暗示"农夫获得了某条信息"，与"角色变更"的语义不符。
              //    ⚠️ XX 必须取 `targetId`（新农夫），绝不能取行动者（已死的旧农夫）。
              context.setCurrentModal({
                type: "INFO_RESULT",
                data: {
                  roleName: "农夫",
                  resultText: buildFarmerSuccessorGuide(targetId),
                  onNext: () => {
                    context.setCurrentModal(null);
                    context.continueToNextAction(finalSeats);
                  },
                },
              } as any);
            },
          },
        } as any);
        return true;
      }

      /**
       * ❌ 不再把新方古插入**本夜**剩余队列（2026-12-11 修复 · S07 实测 P0）
       *
       * 官方【方古·运作方式】：「唤醒被选择的外来者。依次向他展示…用多出的方古标记
       *   替换他的角色标记，且他转为邪恶阵营。**让新方古重新入睡**。」
       *   ⇒ 新方古在**当夜不得再有行动**。
       *
       * 历史实现（W8.14.14）把新方古插入 `currentIndex + 1`，本意是避免后续夜无恶魔；
       * 但后续夜晚由 `startSubsequentNight → nightLogic.startNight(false)` **按当前座位
       * 重建队列**，新方古本来就会自然入选，这次插入纯属多余。
       * 更糟的是：若被转化者的旧槽位恰是下一个唤醒位，UI 会再次弹出
       * 「方古 - 行动确认」，而该座位除自己外无合法目标 ⇒ 「确认选择(0/1)」永远点不下去，
       * 夜间卡死（sects_and_violets 方古用例实测 1/3 复现，整轮 roleScenarios 被它拖红）。
       */
      if (fangGuJump != null) {
        context.setFangGuConverted?.(true);
        context.addLog(
          `🔄 方古跳变：${(fangGuActorId ?? 0) + 1}号死亡，${
            fangGuJump + 1
          }号成为新方古（本夜不再行动）`
        );
      }

      // 🔧 女巫诅咒桥接：新引擎快照 witchCurse → legacy witchCursedId。
      //   女巫能力 stateUpdate 写入 snapshot.witchCurse = { [targetId]: true }，
      //   useDayActions（白天提名触发死亡）只认 legacy witchCursedId state，
      //   此处桥接保证诅咒在白天生效。
      const witchCurse = (resultContext as any)?.snapshot?.witchCurse;
      if (witchCurse && context.setWitchCursedId) {
        const cursedId = Object.keys(witchCurse)
          .map(Number)
          .find((id) => witchCurse[id] === true);
        if (cursedId != null) {
          context.setWitchCursedId(cursedId);
          context.setWitchActive?.(true);
          context.addLog(`🧙 女巫诅咒了 ${cursedId + 1} 号玩家`);
        }
      }

      // 👥 镜像双子桥接：新引擎快照 evilTwinPair → legacy evilTwinPair & isGoodTwin
      // ⚠️ 2026-11-01 P0（处决非善良双子误判）：引擎快照里的 `goodSeatId` 可能是
      //    `null`（说书人尚未指定对立双子时的"无证据"形态）。原判断只排除了
      //    `undefined` ⇒ `null` 被当成有效值写回 ⇒ 清空全部 isGoodTwin 标记，
      //    让权威配对凭空消失。此处必须要求 **非 null 的数值** 才允许写 seats/state；
      //    只同步到 evil 侧（good 缺失）时同样跳过，绝不覆盖旧值。
      if (evilTwinPair) {
        const goodSeatId = evilTwinPair.goodSeatId ?? evilTwinPair.goodId;
        const evilSeatId = evilTwinPair.evilSeatId ?? evilTwinPair.evilId;
        if (goodSeatId != null) {
          if (context.dispatch) {
            context.dispatch({
              type: "UPDATE_STATE",
              updates: {
                evilTwinPair: {
                  evilId: evilSeatId,
                  goodId: goodSeatId,
                  evilSeatId,
                  goodSeatId,
                },
                seats: syncedSeats,
              },
            });
          }
        }
      }

      // 🧠 洗脑师桥接：新引擎快照/meta cerenovusResult → state cerenovusTarget
      const cerenovusRes =
        (resultContext as any)?.meta?.cerenovusResult ||
        (resultContext as any)?.snapshot?._abilityResults?.cerenovus ||
        (resultContext as any)?.snapshot?.cerenovusTarget;
      if (
        cerenovusRes &&
        cerenovusRes.targetId != null &&
        cerenovusRes.roleName
      ) {
        if (context.dispatch) {
          context.dispatch({
            type: "UPDATE_STATE",
            updates: {
              cerenovusTarget: {
                targetId: cerenovusRes.targetId,
                roleName: cerenovusRes.roleName,
                checkedToday: false,
              },
            },
          });
        }
        syncedSeats = syncedSeats.map((s) =>
          s.id === cerenovusRes.targetId
            ? ({ ...s, cerenovusNoticeNight: context.nightCount } as Seat)
            : s
        );
        if (context.setSeats) {
          context.setSeats(syncedSeats);
        }
        // ⭐⭐ 2026-09-24（用户实测复报「洗脑后缺少唤醒被洗脑者的环节」，参考镜像双子流程）：
        //   把被洗脑者作为**独立节点**插进本夜唤醒队列，**紧跟洗脑师当前步骤之后**。
        // 🔴 此前只打 `cerenovusNoticeNight` 标记、从不入队 ⇒ 目标无夜间技能时
        //    `nightInfoAdapter` 的合成告知节点（cerenovus_notice）**没有触发机会**
        //    ⇒ 玩家永远收不到「你需要疯狂证明自己是【X】」。
        //   · `force`：告知是说书人主动发起的系统步骤，目标可能毫无夜间技能
        //     （镇长/农夫/罂粟种植者…）⇒ 必须绕过「有夜间行动才准入」的闸门；
        //   · `position: "next"`：官方要求当场告知（镜像双子的告知节点同样紧随其后，
        //     见 `dynamicQueueGenerator` 第 6 步 `evilTwinIdx + 1`）；
        //   · `stepOverride`：队列只存座位 id ⇒ 不登记系统步骤的话，适配器会按该座位
        //     **真实角色**解析 ⇒ 有夜间技能的座位会再弹一次技能页而非告知页；
        //   · `reinsertIfProcessed`：洗脑师夜序晚于多数镇民 ⇒ 目标往往已经行动过；
        //     仍在剩余队列里的目标照旧去重（他会在自己的步骤里被合并告知，不重复唤醒）。
        context.insertIntoWakeQueueAfterCurrent?.(cerenovusRes.targetId, {
          force: true,
          position: "next",
          stepOverride: CERENOVUS_NOTICE_STEP_ID,
          reinsertIfProcessed: true,
          logLabel: `🧠 洗脑告知（${cerenovusRes.targetId + 1}号）`,
        });
      }

      // 👶 小怪宝 & 🐍 牙噶巴卜状态同步到全局 GameContext
      const nextHolder =
        scarletWomanSuccessor?.fromLilMonstaHolder
          ? scarletWomanSuccessor.swId
          : (resultContext as any)?.snapshot?.lilMonstaHolder;
      const nextYaggaPhrase = (resultContext as any)?.snapshot
        ?.yaggababblePhrase;
      if (
        (nextHolder !== undefined || nextYaggaPhrase) &&
        context.dispatch
      ) {
        context.dispatch({
          type: "UPDATE_STATE",
          updates: {
            ...(nextHolder !== undefined
              ? { lilMonstaHolder: nextHolder }
              : {}),
            ...(nextYaggaPhrase ? { yaggababblePhrase: nextYaggaPhrase } : {}),
          },
        });
      }
    }

    // 记录日志（统一补充行动者座位号前缀，确保魔典与各模块能精准溯源关联）
    const rawAbilityLog =
      resultContext.meta.abilityLog || resultContext.meta.prompt;
    if (rawAbilityLog) {
      const actorSeatNo =
        actorId !== undefined && actorId >= 0 ? actorId + 1 : undefined;
      let formattedLog = rawAbilityLog;
      if (
        actorSeatNo !== undefined &&
        !rawAbilityLog.includes(`${actorSeatNo}号`)
      ) {
        formattedLog = `【${actorSeatNo}号-${roleName}】${rawAbilityLog.replace(new RegExp(`^${roleName}`), "")}`;
      }
      context.addLog({
        message: `[能力] ${formattedLog}`,
        summary: (resultContext.meta.displayInfo as any)?.log || undefined,
      });
    }

    // 清空选中的目标
    context.setSelectedActionTargets([]);

    // 处理弹窗
    const modal = resultContext.meta.modal as ModalType | undefined;
    const displayInfo = resultContext.meta.displayInfo as any;

    // ─── 🎭 受干扰 / 伪装身份（酒鬼·提线木偶）玩家视角假值校验层 ──────────────
    // 用户实测两个 bug：
    //   ① 酒鬼厨师：控制台显示「行动（受干扰）」，结果页却是真值「场上有 2 对…」；
    //   ② 提线木偶伪装赏金猎人：拿到了正确的技能结果页（真值全泄露）。
    // 根因相同：控制台的受干扰标记来自 React Seat 的 isDrunk/isPoisoned，
    // 而结果文案来自能力管道产出的 displayInfo.log；新引擎链路**只打标记、
    // 不做假值替换**（假值替换只存在于 legacy 的 utils/nightLogic.ts）。
    // 于是只要管道算出真值，结果页就会把它直接交给玩家。
    // 这里在"结果文案的唯一出口"强制替换成假值（说书人设定值 > 确定性假值），
    // 绝不保留"没有假值就直接显示真值"这条路径。
    /** 该角色的结果是否属于"信息"（需要假值）——包含赏金猎人/博学者等表外角色。 */
    const producesPlayerInfo =
      classifyCorruptedInfoRole(roleId) !== null ||
      isInformationRole(roleId, actorSeat?.role?.type ?? "unknown");
    /**
     * ⭐ 引擎自治脱敏角色（2026-09-24 用户实测修复）：
     * 这些角色受干扰时，**引擎自己**已产出同形假值 —— pixie.ability 的
     * `pickPixieRole` 在中毒/醉酒/涡流下直接给**不在场**镇民，文案仍是
     * `得知【X】在场`（格式不变，玩家无法察觉被干扰；契约 =
     * `pixie_abnormal_states.test.ts` ②③④⑤）。
     *
     * 🔴 豁免前的事故链：pixie 不在 `INFO_ROLE_KIND` 表 ⇒ 本层兜底 kind="text"
     *    ⇒ `TEXT_FAKE_FALLBACK`「你获得了一条信息（内容由说书人裁定）」把引擎的
     *    同形假值**盖掉** ⇒ 确认页「得知【占卜师】在场」、结果页却是中性兜底文案，
     *    两页不一致且暴露干扰 —— 正是用户实测截图的现场。
     * ⇒ 这类角色本层**不得**二次替换：正常态 log=真值（直接显示），受干扰态
     *    log=引擎同形假值（直接显示），确认页与结果页天然一致。
     */
    /**
     * 🎭 双掩码判定（2026-10-20 类问题修复，判据在 utils/corruptedInfo）：
     *   受干扰时若**引擎已自产假值**（占卜师二次取反会翻回真值、赏金猎人
     *   假目标被当真值二次随机会翻真），本层必须放行原文；
     *   只打标记型（渔夫/气球人…）才由本层替换假值。
     */
    const engineAlreadyMasked = !shouldUiRemaskForCorruption({
      roleId,
      metaIsCorrupted: resultContext.meta.isCorrupted === true,
      playerInfoAlreadyMasked:
        (resultContext.meta as any).playerInfoAlreadyMasked === true,
    });
    const isCorruptedForPlayer =
      producesPlayerInfo &&
      !engineAlreadyMasked &&
      isPlayerInfoCorrupted({
        roleId,
        metaIsCorrupted: resultContext.meta.isCorrupted === true,
        metaAbilityEffective:
          resultContext.meta.abilityEffective === undefined
            ? undefined
            : resultContext.meta.abilityEffective !== false,
        nightInfoIsPoisoned: Boolean(context.nightInfo?.isPoisoned),
        actorSeat: actorSeat as any,
        isVortoxWorld: isVortox,
        roleIsInformation: true,
      });
    /**
     * 生成本次行动的"真值 vs 玩家可见假值"对照。
     * @returns null 表示"无需/不能脱敏"（非信息类 or 未受干扰）
     */
    const maskCorruptedResult = (truthText: string, trueValue?: unknown) => {
      if (!isCorruptedForPlayer || !producesPlayerInfo || !truthText)
        return null;
      const masked = buildCorruptedInfoMask({
        roleId,
        roleName,
        truthText,
        trueValue,
        actorSeatId: actorId,
        nightCount: context.nightCount,
        // 🎯 指控型信息（赏金猎人「X号玩家是邪恶的」）的假目标候选池必须
        //    **结构性排除真邪恶**：这句话为假 ⇔ 指向善良。若池里有邪恶，
        //    随机换座可能翻真（2026-10-20 双掩码事故的第二道防线）。
        candidateSeatIds: context.seats
          .filter((s) => s.id !== actorId)
          .filter((s) => (roleId === "bounty_hunter" ? !isSeatEvil(s) : true))
          .map((s) => s.id),
        targetCount: Array.isArray(trueValue) ? trueValue.length : 1,
        // 厨师的假值上界依赖本局棋盘（邪恶人数 - 1）—— 必须与提示预演 /
        // 引擎结算用同一个上界，否则三处数字对不上（旧缺陷的同类）。
        maxValue:
          roleId === "chef"
            ? chefMaxPlausiblePairs(context.seats as any)
            : undefined,
      });
      const playerText = sanitizePlayerFacingText(
        ensureNotTruth(
          masked.playerText,
          truthText,
          roleId,
          actorId,
          context.nightCount
        )
      );
      return { ...masked, playerText };
    };

    if (modal) {
      // 🎭 受干扰时，走专属 modal 的信息类角色（占卜师/筑梦师/博学者/艺术家…）
      //    同样必须换成假值：这里对 modal.data 里的结果文本字段做统一处理。
      const maskedModal = (() => {
        const data: any = (modal as any).data;
        if (!data || !isCorruptedForPlayer || !producesPlayerInfo) return modal;
        const fieldKeys = ["result", "resultText", "text", "answer", "message"];
        const next = { ...data };
        let changed = false;
        for (const key of fieldKeys) {
          const v = next[key];
          if (typeof v !== "string" || v.length === 0) continue;
          const mask = maskCorruptedResult(v, data.targetId ?? data.answer);
          if (!mask) continue;
          next[key] = mask.playerText;
          next.realResultText = mask.truthText;
          next.isCorruptedResult = true;
          changed = true;
        }
        return changed ? ({ ...modal, data: next } as ModalType) : modal;
      })();
      context.setCurrentModal(maskedModal);
    } else if (
      displayInfo &&
      typeof displayInfo.type === "string" &&
      displayInfo.log
    ) {
      // 🔧 所有角色统一弹结果窗（信息类 + 行动类）
      //   此前仅 displayInfo.type 以 "_info" 结尾的角色才弹窗，
      //   导致僧侣/投毒者/小恶魔等行动类角色无结果展示。
      //   现在改为：只要有 displayInfo.log 就弹出 INFO_RESULT。
      // 🎯 赏金猎人：直接向玩家展示“X号玩家是邪恶的”
      let customResultText: string | null = null;
      /**
       * 🧠 洗脑师：结构化结果（结果页据此渲染专属 UI，不从 resultText 反解）。
       * 结果页玩家视角只允许出现「你需要疯狂证明自己是【X】」+ 副标题，
       * 绝不出现行动者（洗脑师）的座位号或角色名。
       */
      let cerenovusResultData: { targetId: number; roleName: string } | null =
        null;
      if (roleId === "bounty_hunter") {
        const targetId =
          displayInfo?.targetId ??
          resultContext.meta.bountyHunterResult?.targetId ??
          (resultContext as any)?.actionNode?.storytellerInput?.targetSeatId ??
          (resultContext as any)?.actionNode?.storytellerInput?.targetId ??
          context.selectedTargets?.[0];
        if (targetId != null) {
          customResultText = `${targetId + 1}号玩家是邪恶的`;
        }
      }

      // 🧠 洗脑师：立即唤醒被洗脑的人，弹窗告诉他洗脑师的结果，格式为“你需要疯狂证明自己是【xx角色】”
      if (roleId === "cerenovus") {
        const cerenovusRes =
          (resultContext as any)?.meta?.cerenovusResult ||
          (resultContext as any)?.snapshot?._abilityResults?.cerenovus ||
          (resultContext as any)?.snapshot?.cerenovusTarget;
        const targetId =
          cerenovusRes?.targetId ??
          displayInfo?.targetId ??
          context.selectedTargets?.[0];
        const madRoleName =
          cerenovusRes?.roleName ??
          (context.actionData as any)?.roleName ??
          displayInfo?.roleName;
        if (targetId != null && madRoleName) {
          // 🎭 行动者口径修正：玩家看到的**只有**「你需要疯狂证明自己是【X】」，
          //    不再出现"唤醒 N号玩家"这类指向目标/行动者的座位信息；
          //    说书人侧真值（谁洗的、洗了谁）走 cerenovusResultData + 解锁视图。
          customResultText = getCerenovusNoticePlayerText(madRoleName);
          cerenovusResultData = { targetId, roleName: madRoleName };
          // 🧠 被洗脑玩家的独立行动节点（与洗脑师这一步分开）
          //
          // 🔴🔴 2026-10-20 修复（E2E 实测 seed=2026 实锤「首夜唤醒神谕者」）：
          //   此处**曾经还有第二处** `insertIntoWakeQueueAfterCurrent(targetId, {force:true})`
          //   —— 无 `position`（走默认 "priority" 按夜序插队）、无 `stepOverride`
          //   （适配器按座位**真实角色**解析）。后果实测：
          //     · 洗脑目标 = 8号【神谕者】，首夜被追加到队列**末尾**并执行
          //       「邪恶亡灵侦测」——而神谕者 `firstNightPriority: null`，
          //       首夜本不该行动（官方「每个夜晚*」= 首夜除外）；
          //     · 同一座位因此出现**两个**队列节点（告知节点 + 真实角色节点），
          //       `systemStepRoleIds` 下标随之被撑开，后续座位步骤错位。
          //   ✅ 唯一正确的插入点在上方（`position:"next"` + `stepOverride`），
          //     那里已保证「紧跟洗脑师、按告知页渲染、已处理座位可重插」。
          //   🔒 本处只负责**结果文案**（玩家面「你需要疯狂证明自己是【X】」），
          //     绝不再碰队列 —— 队列写入点必须**唯一**。
          //   （反模式第 10 次命中：同一语义双写入点必分叉。）
        }
      }

      // 👥 镜像双子：直接向玩家展示“对立双子是X号XX角色”
      if (roleId === "evil_twin") {
        let goodTwinId =
          displayInfo?.twinId ??
          evilTwinPair?.goodSeatId ??
          evilTwinPair?.goodId ??
          resultContext.meta.evilTwinResult?.twinId ??
          syncedSeats.find((s) => s.isGoodTwin)?.id;
        if (goodTwinId == null) {
          const displayResolved = resolveEvilTwinPairForDisplay(
            syncedSeats,
            evilTwinPair ?? (context as any).evilTwinPair
          );
          goodTwinId = displayResolved.goodTwinSeat?.id;
        }
        const goodTwinSeat = syncedSeats.find((s) => s.id === goodTwinId);
        if (goodTwinSeat) {
          customResultText = `对立双子是${goodTwinSeat.id + 1}号【${goodTwinSeat.role?.name || "未知"}】角色`;
        }
      }

      // 🤹 杂耍艺人：统一展示“得知的数字为X”
      if (roleId === "juggler") {
        const actorSeat =
          syncedSeats.find((s) => s.id === actorId) ||
          context.seats.find((s) => s.id === actorId);
        let count =
          displayInfo?.correctCount ??
          resultContext.meta.jugglerResult?.correctCount ??
          (resultContext as any)?.snapshot?._abilityResults?.juggler
            ?.correctCount ??
          (actorSeat as any)?.dayAbilityResult?.correctCount ??
          0;

        // 若受到涡流或中毒/醉酒影响，且未被替换为假数字
        const isCorrupted =
          resultContext.meta.isCorrupted ||
          resultContext.meta.abilityEffective === false ||
          context.vortoxWorld ||
          syncedSeats.some((s) => s.role?.id === "vortox" && !s.isDead) ||
          actorSeat?.isDrunk ||
          actorSeat?.role?.id === "drunk";

        const realCount = (actorSeat as any)?.dayAbilityResult?.correctCount;
        if (isCorrupted && realCount !== undefined && count === realCount) {
          const fakeCandidates = [0, 1, 2, 3, 4, 5].filter(
            (v) => v !== realCount
          );
          // ⚠️⚠️ 2026-09-20 修复 P0-4：**禁止裸 `Math.random()`**（铁律）。
          //   旧实现每次打开结果页都重新摇号 → 中毒/醉酒杂耍艺人反复查看时
          //   数字乱跳（5→2→4），说书人无法复现、无法记录。
          //   正解：与 `juggler.ability.ts:146` **同一枚种子 + 同一生成函数**，
          //   保证「提示预演」与「结果弹窗」以及**多次重看**都得到同一个数字。
          const jugglerRng = createDeterministicRandom(
            nightInfoSeed("juggler", actorId, context.nightCount ?? 1)
          );
          count =
            fakeCandidates.length > 0
              ? fakeCandidates[Math.floor(jugglerRng() * fakeCandidates.length)]
              : realCount === 0
                ? 1
                : 0;
        }

        customResultText = `得知的数字为${count}`;
      }

      // 👥 对立双子在夜间获知“X号是镜像双子”
      // ⚠️ 展示用途：仅为结果弹窗/日志拼接双子告知文案，允许启发式占位，不得判胜。
      const { evilTwinSeat, isGoodTwin } = resolveEvilTwinPairForDisplay(
        syncedSeats.length > 0 ? syncedSeats : context.seats,
        evilTwinPair || (context as any)?.evilTwinPair
      );
      const isGoodTwinActor =
        (context.gamePhase === "firstNight" || context.nightCount === 1) &&
        evilTwinSeat &&
        isGoodTwin(actorId);
      const effectiveDisplayInfo = displayInfo
        ? { ...displayInfo }
        : displayInfo;
      if (isGoodTwinActor && evilTwinSeat) {
        const twinNotice = `【双子告知】${evilTwinSeat.id + 1}号是镜像双子`;
        if (customResultText) {
          if (!customResultText.includes(twinNotice)) {
            customResultText = `${twinNotice}\n${customResultText}`;
          }
        } else if (effectiveDisplayInfo?.log) {
          if (!effectiveDisplayInfo.log.includes(twinNotice)) {
            effectiveDisplayInfo.log = `${twinNotice}\n${effectiveDisplayInfo.log}`;
          }
        } else {
          customResultText = twinNotice;
        }
      }

      const guideText = context.nightInfo?.guide || "";
      const guideMatch = guideText.match(/告诉他(.+?)[。.]?$/);
      const guideInfo =
        guideMatch?.[1] && !guideText.includes("准备执行技能")
          ? guideMatch[1]
              .trim()
              .replace(/^[:：]\s*/, "")
              .replace(/[）)]+$/, "")
          : "";
      /**
       * 🎭 B1（玩家视角脱敏）：INFO_RESULT 会内联到玩家页，因此：
       *   1. 优先使用引擎显式给出的 displayInfo.playerFacingLog
       *      （如疯子：只显示"你以【假恶魔】身份选择了 X"）；
       *   2. 其余文案一律过一遍 sanitizePlayerFacingText，剥掉
       *      【受干扰】/（虚假信息）/（中毒、醉酒状态，此为假信息）这类说书人标记；
       *   3. 角色名前缀改用 playerFacingRole（疯子 → 其假恶魔名）。
       * 说书人控制台与日志仍使用真实 roleName（见上方 addLog 分支），真相不丢。
       */
      const rawResultText =
        (effectiveDisplayInfo as any).playerFacingLog ||
        customResultText ||
        effectiveDisplayInfo.log ||
        (guideInfo
          ? `${playerFacingRoleLabel}获得信息：${guideInfo}`
          : "技能已执行");

      // 🎭 受干扰 / 酒鬼·提线木偶：玩家可见结果必须替换为假值。
      // ⚠️ 优先用 `abilityResultTrue`（引擎暴露的**真值**）：脱敏层的假值生成器
      //    「排除传入值」，只有传真值才能复现出引擎那一枚确定性假数字；若传
      //    引擎已算好的假值，脱敏层会再排除一次 → **二次随机**，结果页数字
      //    与说书人看到的提示预演对不上（2026-09-13 第4轮 厨师实测）。
      const abilityResultTrue = resultContext.meta.abilityResultTrue;
      const trueValue =
        typeof abilityResultTrue === "number" ||
        typeof abilityResultTrue === "boolean"
          ? abilityResultTrue
          : typeof resultContext.meta.abilityResult === "number" ||
              typeof resultContext.meta.abilityResult === "boolean"
            ? resultContext.meta.abilityResult
            : Array.isArray((effectiveDisplayInfo as any)?.targetIds) &&
                (effectiveDisplayInfo as any).targetIds.length > 0
              ? (effectiveDisplayInfo as any).targetIds
              : (effectiveDisplayInfo as any)?.targetId != null
                ? [(effectiveDisplayInfo as any).targetId]
                : (context.selectedTargets ?? []);
      const corruptedMask = maskCorruptedResult(rawResultText, trueValue);
      const resultText = corruptedMask
        ? corruptedMask.playerText
        : sanitizePlayerFacingText(rawResultText);

      /**
       * 🌙 军团（Legion）特例：**技能确认页与技能结果页都只说书人可见**。
       *
       * 官方：军团「每个夜晚*，**可能**有一名玩家死亡」——由**说书人代为决定**
       * 今晚谁死，军团玩家本人无需任何操作。且军团局"多数玩家为军团"，
       * 邪恶方本就知晓彼此身份，展示真值**不构成信息泄漏**。
       *
       * ⇒ 军团结果页**跳过"玩家视角脱敏"**（sanitizePlayerFacingText /
       *   maskCorruptedResult / playerFacingLog 这套是给玩家看的），
       *   直接展示引擎真值，并置 `storytellerFacing` 让弹窗标注"说书人专用"。
       *
       * ⚠️ 该分支**只对军团**生效，其他角色仍走完整脱敏流程。
       */
      const isLegionResult =
        roleId === "legion" || (actorSeat as any)?.role?.id === "legion";
      const finalResultText = isLegionResult
        ? (effectiveDisplayInfo as any).log || customResultText || "技能已执行"
        : resultText;

      const infoSynced = syncedSeats.length > 0 ? syncedSeats : undefined;
      const watchmanRes =
        roleId === "night_watchman"
          ? ((resultContext as any)?.meta?.watchmanResult ??
            (resultContext as any)?.snapshot?._abilityResults?.night_watchman)
          : null;
      context.setCurrentModal({
        type: "INFO_RESULT",
        data: {
          roleName: isLegionResult ? roleName : playerFacingRoleLabel,
          resultText: finalResultText,
          // 🌙 军团：本页为说书人代操作页，弹窗改显示"说书人专用"提示
          storytellerFacing: isLegionResult || undefined,
          // 🧠 洗脑师专属结果页的结构化数据（玩家页据此渲染"疯狂证明"页，
          //    行动者真值只进说书人解锁视图；缺失时退回通用结果页）
          cerenovusResult: cerenovusResultData ?? undefined,
          // 说书人解锁视图专用真值（玩家侧不读这两个字段）
          cerenovusSeatId: cerenovusResultData ? actorId : undefined,
          cerenovusRoleName: cerenovusResultData ? rawRoleName : undefined,
          // 说书人侧真值对照：只在解锁视图/控制台渲染（玩家页不读）
          realResultText: corruptedMask ? corruptedMask.truthText : undefined,
          isCorruptedResult: Boolean(corruptedMask),
          /**
           * 🎙️ 说书人「技能修正页」（2026-09-14 用户要求）：
           * 结果页是给玩家看的（如恶魔只看「你选择了【1号】」），
           * 但"因僧侣保护 / 士兵免疫 ⇒ 未能造成伤亡"必须让说书人知道。
           * 该字段由引擎在 `displayInfo.storytellerCorrection` 显式给出；
           * 有值时 GameModals 会在结果页「确认」后**紧接着**弹出修正页。
           * ⚠️ 玩家视角永不渲染该字段。
           */
          storytellerCorrection:
            (effectiveDisplayInfo as any).storytellerCorrection ?? undefined,
          onNext: () => {
            if (watchmanRes?.targetNotified && watchmanRes.targetId != null) {
              const targetNo = watchmanRes.targetId + 1;
              const revealedNo =
                (watchmanRes.revealedWatchmanId ?? actorId) + 1;
              context.setCurrentModal({
                type: "INFO_RESULT",
                data: {
                  roleName: `${targetNo}号玩家 - 守夜人告知`,
                  resultText: `🌙 请唤醒 ${targetNo} 号玩家：\n告知其【${revealedNo}号玩家是守夜人】。`,
                  storytellerFacing: true,
                  onNext: () => {
                    context.setCurrentModal(null);
                    context.continueToNextAction(infoSynced);
                  },
                },
              });
              return;
            }
            context.setCurrentModal(null);
            context.continueToNextAction(infoSynced);
          },
        },
      });
    } else {
      // 🔧 修复：使用 syncedSeats 而非 updatedSeats，确保中毒/醉酒等状态已同步到旧系统字段
      context.setCurrentModal(null);
      context.continueToNextAction(
        syncedSeats.length > 0 ? syncedSeats : undefined
      );
    }

    // 标记能力已使用
    if (actorId !== undefined && actorId >= 0) {
      context.markAbilityUsed(roleId, actorId);
    }

    return true;
  } catch (error) {
    console.error(`[NightActionHandler] 角色 ${roleId} 新引擎执行失败:`, error);
    return false;
  }
}

/**
 * 使用角色定义的 handler 处理夜晚行动
 */
export function useNightActionHandler() {
  /**
   * 处理夜晚行动确认
   * 从角色定义中获取 handler 并执行
   * 回退到新引擎能力注册表
   */
  const handleNightAction = useCallback(
    async (context: NightActionHandlerContext): Promise<boolean> => {
      const { nightInfo } = context;

      if (!nightInfo) {
        return false;
      }

      const roleId = nightInfo.effectiveRole.id;
      const roleDef = getRoleDefinition(roleId);

      // 男爵：纯被动设置角色，不唤醒且不弹窗，直接推进
      if (roleId === "baron") {
        console.log("[handleNightAction] 男爵为被动设置角色，跳过夜间行动");
        context.continueToNextAction();
        return true;
      }

      // 🌺 纯被动角色通用兜底（罂粟种植者等）：其"有效角色"没有任何夜间行动
      //    （见 nightInfoGenerator 的 passiveNoAction 标记 / dynamicQueueGenerator
      //    的 roleHasNightAction 准入不变式）。这类角色绝不能跑能力管道，
      //    否则 postProcess 的 displayInfo.log 会弹出「N号-角色名 - 结果」信息窗。
      if ((nightInfo as any).passiveNoAction === true) {
        console.log(
          `[handleNightAction] 🌺 ${roleId} 为纯被动角色（无夜间行动），跳过唤醒与能力派发`
        );
        context.continueToNextAction();
        return true;
      }

      // 首夜小恶魔：首夜恶魔不杀人，转为恶魔互认（demon_info）步骤
      if (context.gamePhase === "firstNight" && roleId === "imp") {
        const actorId = nightInfo.seat?.id ?? -1;
        const seatPrefix = actorId >= 0 ? `${actorId + 1}号-` : "";
        const demonInfo = calculateNightInfoViaNewEngine(
          (context as any).selectedScript ?? null,
          context.seats,
          actorId,
          "firstNight",
          null,
          1,
          "demon_info"
        );
        const displayName = `${seatPrefix}恶魔互认`;
        const guideInfo =
          demonInfo?.guide ||
          demonInfo?.guideText ||
          `${displayName}信息已生成`;

        if (context.preview) {
          context.setCurrentModal({
            type: "NIGHT_ACTION_CONFIRM",
            data: {
              roleName: displayName,
              actionDescription: "恶魔爪牙互认与伪装角色告知",
              targetDescriptions: ["（首夜信息 - 无目标）"],
              onConfirm: () => {
                context.setCurrentModal({
                  type: "INFO_RESULT",
                  data: {
                    roleName: displayName,
                    resultText: guideInfo,
                    onNext: () => {
                      context.setCurrentModal(null);
                      context.continueToNextAction();
                    },
                  },
                });
              },
              onCancel: () => {
                context.setCurrentModal(null);
              },
            },
          });
          return true;
        }

        context.setCurrentModal({
          type: "INFO_RESULT",
          data: {
            roleName: displayName,
            resultText: guideInfo,
            onNext: () => {
              context.setCurrentModal(null);
              context.continueToNextAction();
            },
          },
        });
        return true;
      }

      // ====== 系统信息步骤（爪牙互认 / 恶魔互认 / 军团互认 / 双子告知）：驱动确认与结果展示 ======
      const isGoodTwinStep = roleId === "good_twin_info";
      const isSystemStep =
        roleId === "minion_info" ||
        roleId === "demon_info" ||
        roleId === LEGION_MUTUAL_RECOGNITION_ID ||
        roleId === EVIL_CONVERTED_NOTICE_ID ||
        isGoodTwinStep;

      if (isSystemStep) {
        const actorId = nightInfo.seat?.id ?? -1;
        const seatPrefix = actorId >= 0 ? `${actorId + 1}号-` : "";
        if (isGoodTwinStep) {
          // ⚠️ 展示用途：系统步骤预览/结果页的引导文案，允许启发式占位，不得判胜。
          const { evilTwinSeat } = resolveEvilTwinPairForDisplay(
            context.seats,
            (context as any).evilTwinPair
          );
          const evilSeatNo = evilTwinSeat
            ? `${evilTwinSeat.id + 1}号`
            : "对立玩家";
          /**
           * 🏷️ 2026-09-24 用户要求「弹窗信息尽可能精简准确」：
           * 旧实现用 `nightInfo.effectiveRole?.name`（= **步骤名**「双子告知」）
           * 再拼一个 `(双子告知)` ⇒ 渲染成「2号-双子告知(双子告知)」，自我重复。
           *
           * 改为与**本函数内既有惯例**（赏金猎人 `阵营告知`，见下方
           * `EVIL_CONVERTED_NOTICE_ID` 分支）同构：`<座位>号-<步骤名>`。
           * ⚠️ 刻意**不**取 `seat.role.name`（真实角色名）—— 该系统步骤的目标玩家
           *   可能正处于伪装身份（酒鬼/疯子/提线木偶），显示真名会**泄漏**；
           *   步骤名不含角色信息，故对本条文案零泄漏风险。
           */
          const displayName = `${seatPrefix}双子告知`;
          const actionDesc = `告知对立双子：${evilSeatNo}是镜像双子`;
          const guideInfo = `唤醒${actorId + 1}号【${nightInfo.effectiveRole?.name || "对立双子"}】，告知他：${evilSeatNo}是镜像双子。`;

          if (context.preview) {
            context.setCurrentModal({
              type: "NIGHT_ACTION_CONFIRM",
              data: {
                roleName: displayName,
                actionDescription: actionDesc,
                targetDescriptions: [`【双子告知】${evilSeatNo}是镜像双子`],
                onConfirm: () => {
                  context.setCurrentModal({
                    type: "INFO_RESULT",
                    data: {
                      roleName: displayName,
                      resultText: `【双子告知】${evilSeatNo}是镜像双子`,
                      onNext: () => {
                        context.setCurrentModal(null);
                        context.continueToNextAction();
                      },
                    },
                  });
                },
                onCancel: () => {
                  context.setCurrentModal(null);
                },
              },
            });
            return true;
          }

          context.setCurrentModal({
            type: "INFO_RESULT",
            data: {
              roleName: displayName,
              resultText: `【双子告知】${evilSeatNo}是镜像双子`,
              onNext: () => {
                context.setCurrentModal(null);
                context.continueToNextAction();
              },
            },
          });
          return true;
        }

        // 🏹 赏金猎人「阵营告知」：官方——被转变的玩家从一开始就属于邪恶阵营，
        //    「应该在首个夜晚立即告知他是邪恶的」。行动者 = 被转变的那名镇民。
        if (roleId === EVIL_CONVERTED_NOTICE_ID) {
          const actorId = nightInfo.seat?.id ?? -1;
          const seatPrefix = actorId >= 0 ? `${actorId + 1}号-` : "";
          const displayName = `${seatPrefix}阵营告知`;
          const actionDesc = "告知该玩家：你已经属于邪恶阵营";
          const guideInfo =
            nightInfo.guide ||
            nightInfo.guideText ||
            `${displayName}：告知其已属于邪恶阵营`;

          if (context.preview) {
            context.setCurrentModal({
              type: "NIGHT_ACTION_CONFIRM",
              data: {
                roleName: displayName,
                actionDescription: actionDesc,
                targetDescriptions: ["（首夜信息 - 无目标）"],
                onConfirm: () => {
                  context.setCurrentModal({
                    type: "INFO_RESULT",
                    data: {
                      roleName: displayName,
                      resultText: guideInfo,
                      onNext: () => {
                        context.setCurrentModal(null);
                        context.continueToNextAction();
                      },
                    },
                  });
                },
                onCancel: () => {
                  context.setCurrentModal(null);
                },
              },
            });
            return true;
          }

          context.setCurrentModal({
            type: "INFO_RESULT",
            data: {
              roleName: displayName,
              resultText: guideInfo,
              onNext: () => {
                context.setCurrentModal(null);
                context.continueToNextAction();
              },
            },
          });
          return true;
        }

        const isLegion =
          roleId === LEGION_MUTUAL_RECOGNITION_ID ||
          (roleId === "demon_info" && nightInfo.seat?.role?.id === "legion");
        const baseName =
          roleId === "minion_info"
            ? "爪牙互认"
            : isLegion
              ? "军团互认"
              : "恶魔互认";
        const displayName = isLegion ? "军团互认" : `${seatPrefix}${baseName}`;
        const actionDesc =
          roleId === "minion_info"
            ? "恶魔爪牙互认与信息告知"
            : isLegion
              ? "军团首夜全员统一互认与伪装角色告知"
              : "恶魔爪牙互认与伪装角色告知";
        const guideInfo =
          nightInfo.guide || nightInfo.guideText || `${displayName}信息已生成`;

        if (context.preview) {
          context.setCurrentModal({
            type: "NIGHT_ACTION_CONFIRM",
            data: {
              roleName: displayName,
              actionDescription: actionDesc,
              targetDescriptions: ["（首夜信息 - 无目标）"],
              onConfirm: () => {
                context.setCurrentModal({
                  type: "INFO_RESULT",
                  data: {
                    roleName: displayName,
                    resultText: guideInfo,
                    onNext: () => {
                      context.setCurrentModal(null);
                      context.continueToNextAction();
                    },
                  },
                });
              },
              onCancel: () => {
                context.setCurrentModal(null);
              },
            },
          });
          return true;
        }

        context.setCurrentModal({
          type: "INFO_RESULT",
          data: {
            roleName: displayName,
            resultText: guideInfo,
            onNext: () => {
              context.setCurrentModal(null);
              context.continueToNextAction();
            },
          },
        });
        return true;
      }

      // ====== 新引擎优先：只要有新引擎能力就直接走新引擎 ======
      const abilityMap = getRawAbilityMap();
      const hasNewEngine = Object.values(abilityMap).some(
        (a: any) => a.roleId === roleId
      );
      if (hasNewEngine) {
        return executeViaNewEngine(context, roleId);
      }

      // ====== UI配置层回退（仅限无新引擎能力的角色） ======
      if (!roleDef) {
        console.warn(`[useNightActionHandler] 未找到角色定义: ${roleId}`);
        return false;
      }

      const isFirstNight = context.gamePhase === "firstNight";
      const nightConfig = isFirstNight
        ? roleDef.firstNight || roleDef.night
        : roleDef.night;

      if (!nightConfig || !nightConfig.handler) {
        return false;
      }

      // ====== 旧 handler 路径（仅兼容无双引擎角色） ======
      const { seats, selectedTargets, gamePhase, nightCount } = context;

      const actionContext: NightActionContext = {
        seats,
        targets: selectedTargets,
        selfId: nightInfo.seat.id,
        gamePhase: gamePhase as any,
        nightCount,
        roles: context.roles,
        isConfirmed: context.isConfirmed,
        actionData: context.actionData,
        vortoxWorld: context.vortoxWorld,
        getRegistration: context.getRegistration,
        getMisinformation: context.getMisinformation,
        findNearestAliveNeighbor: context.findNearestAliveNeighbor,
        isActorDisabledByPoisonOrDrunk: (seat: Seat) => {
          const hasVortox =
            Boolean(context.vortoxWorld) ||
            seats.some((s) => s.role?.id === "vortox" && !s.isDead);
          const isTownsfolk =
            seat.role?.type === "townsfolk" ||
            (seat.role?.id === "drunk" &&
              seat.charadeRole?.type === "townsfolk") ||
            (seat.role?.id === "marionette" &&
              seat.charadeRole?.type === "townsfolk");
          if (isTownsfolk && hasVortox) return true;
          return (
            computeIsPoisoned(seat, seats) ||
            seat.isDrunk ||
            seat.role?.id === "drunk" ||
            seat.role?.id === "marionette"
          );
        },
        addLog: context.addLog,
        helpers: {
          setSeats: context.setSeats,
          addLog: context.addLog,
          setCurrentModal: context.setCurrentModal,
          continueToNextAction: context.continueToNextAction,
          markAbilityUsed: context.markAbilityUsed,
          hasUsedAbility: context.hasUsedAbility,
          reviveSeat: context.reviveSeat,
          insertIntoWakeQueueAfterCurrent:
            context.insertIntoWakeQueueAfterCurrent,
        },
      };

      try {
        if (!nightConfig.handler) return false;
        const result = nightConfig.handler(actionContext);
        if (!result) return false;

        let updatedSeats: Seat[] | null = null;
        if (result.updates && result.updates.length > 0) {
          context.setSeats((prevSeats) => {
            updatedSeats = prevSeats.map((seat) => {
              const update = result.updates.find((u) => u.id === seat.id);
              if (update) {
                const { id, ...updates } = update;
                return { ...seat, ...updates };
              }
              return seat;
            });
            return updatedSeats!;
          });
        }

        if (result.logs) {
          if (result.logs.privateLog) {
            context.addLog(result.logs.privateLog);
          }
          if (result.logs.publicLog) {
            context.addLog(result.logs.publicLog);
          }
        }

        context.setSelectedActionTargets([]);

        if (result.modal) {
          context.setCurrentModal(result.modal);
        } else if (!context.preview) {
          context.continueToNextAction(updatedSeats ?? undefined);
        }

        return true;
      } catch (error) {
        console.error(
          `[useNightActionHandler] 处理角色 ${roleId} 的夜晚行动时出错:`,
          error
        );
        return false;
      }
    },
    []
  );

  return {
    handleNightAction,
  };
}
