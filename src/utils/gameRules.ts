import type { Role, RoleType, Seat, StatusEffect } from "../../app/data";
import { isProtectedByDevilsAdvocate } from "./executionProtection";
import type { RegistrationResult } from "../types/registration";
import { interceptInspection } from "./JinxManager";
import { isSeatEvil, isSeatGood } from "./seatAlignment";

// ======================================================================
//  座位位置计算
// ======================================================================

export const getSeatPosition = (
  index: number,
  total: number = 15,
  isPortrait: boolean = false
) => {
  const angle = (index / total) * 2 * Math.PI - Math.PI / 2;
  // 竖屏时使用椭圆形布局（垂直方向更长）
  if (isPortrait) {
    // 计算座位13（index=12）和座位14（index=13）之间的纵向距离作为基准
    const seat13Index = 12; // 座位13（显示编号13，实际index是12）
    const seat14Index = 13; // 座位14（显示编号14，实际index是13）

    const angle13 = (seat13Index / total) * 2 * Math.PI - Math.PI / 2;
    const angle14 = (seat14Index / total) * 2 * Math.PI - Math.PI / 2;

    // 目标纵向距离：座位13和14之间的理想纵向间距（百分比）
    // 这个值可以根据实际显示效果调整，增大=拉长椭圆，减小=压缩椭圆
    const targetVerticalDistance = 3.5; // 目标纵向距离（百分比），可根据需要调整

    // 根据目标距离计算合适的radiusY
    // 公式：distance = radiusY * |sin(angle14) - sin(angle13)|
    // 所以：radiusY = distance / |sin(angle14) - sin(angle13)|
    const sinDiff = Math.abs(Math.sin(angle14) - Math.sin(angle13));
    const calculatedRadiusY =
      sinDiff > 0 ? targetVerticalDistance / sinDiff : 54;

    // 使用计算出的radiusY，但设置合理的范围限制
    const radiusX = 44; // 水平半径保持不变
    const radiusY = Math.max(45, Math.min(65, calculatedRadiusY)); // 限制在45-65之间，避免过大或过小

    const x = 50 + radiusX * Math.cos(angle);
    const y = 50 + radiusY * Math.sin(angle);
    return { x: x.toFixed(2), y: y.toFixed(2) };
  } else {
    // 横屏时使用圆形布局
    const radius = 55; // 增大半径，增加座位间距，避免遮挡
    const x = 50 + radius * Math.cos(angle);
    const y = 50 + radius * Math.sin(angle);
    return { x: x.toFixed(2), y: y.toFixed(2) };
  }
};

// ======================================================================
//  随机工具函数
// ======================================================================

export const getRandom = <T>(arr: T[]): T =>
  arr[Math.floor(Math.random() * arr.length)];

// ======================================================================
//  能力与状态检查
// ======================================================================

/**
 * 检查角色能力是否处于激活状态
 * 规则来源：重要细节.json
 * 1. 死亡玩家立即失去能力（除非有"死亡时触发"或"即使死亡"标记）
 * 2. 醉酒/中毒玩家失去能力（但可能不知道）
 */
export const isAbilityActive = (
  seat: Seat,
  _isFirstNight: boolean = false
): boolean => {
  if (!seat.role) return false;

  // 1. 检查死亡状态
  // 如果角色已死亡，且没有特殊的死后能力标记，则能力失效
  // 注意：部分角色如守鸦人、贤者是在死亡"时"触发，这里视为在触发瞬间是有效的，或者由触发逻辑单独处理。
  // 此函数主要用于持续性效果检查（如“保护”、“中毒”持续效果）。
  if (seat.isDead && !seat.hasAbilityEvenDead) {
    return false;
  }

  // 2. 检查醉酒/中毒
  if (
    computeIsPoisoned(seat) ||
    seat.isDrunk ||
    seat.role.id === "drunk" ||
    seat.role.id === "marionette"
  ) {
    return false;
  }

  return true;
};

/**
 * 检查是否受到因死亡/醉酒/中毒而立即终止的限制
 */
export const validateAbilityUsage = (
  seat: Seat
): { isValid: boolean; reason?: string } => {
  if (seat.isDead && !seat.hasAbilityEvenDead)
    return { isValid: false, reason: "已死亡" };
  if (seat.isDrunk) return { isValid: false, reason: "醉酒" };
  if (computeIsPoisoned(seat)) return { isValid: false, reason: "中毒" };
  return { isValid: true };
};

// ======================================================================
//  注册判定相关（用于查验类技能）
// ======================================================================

// 获取玩家的注册阵营（用于查验类技能）
// 间谍：虽然是爪牙，但可以被注册为"Good"（善良）
// 隐士：虽然是外来者，但可以被注册为"Evil"（邪恶）
// viewingRole: 执行查验的角色，用于判断是否需要应用注册判定
export type RegistrationCacheOptions = {
  cache?: Map<string, RegistrationResult>;
  cacheKey?: string;
};

// 统一的身份注册判定：返回"此刻在查看者眼中"的阵营/类型
// 包含隐士/间谍的干扰效果，并在一次调用内保持一致的随机结果
// 类型 RegistrationResult 已从 ../types/registration 导入

export const buildRegistrationCacheKey = (
  targetPlayer: Seat,
  viewingRole?: Role | null,
  spyDisguiseMode?: "off" | "default" | "on",
  spyDisguiseProbability?: number,
  options?: RegistrationCacheOptions
): string | null => {
  if (!options?.cache || !options.cacheKey) return null;
  const targetRoleId = targetPlayer.role?.id ?? "none";
  const viewerId = viewingRole?.id ?? "none";
  const disguise = spyDisguiseMode ?? "default";
  const probability = spyDisguiseProbability ?? "default";
  const successor = targetPlayer.isDemonSuccessor ? "succ" : "normal";
  return `${options.cacheKey}-t${targetPlayer.id}-${targetRoleId}-v${viewerId}-${disguise}-${probability}-${successor}`;
};

export const getRegistration = (
  targetPlayer: Seat,
  viewingRole?: Role | null,
  spyDisguiseMode?: "off" | "default" | "on",
  spyDisguiseProbability?: number,
  options?: RegistrationCacheOptions
): RegistrationResult => {
  const role = targetPlayer.role;
  if (!role) {
    return {
      alignment: "Good",
      roleType: null,
      registersAsDemon: false,
      registersAsMinion: false,
      registersAsOutsider: false,
      registersAsTownsfolk: false,
      registeredRole: null,
      overrides: [],
    };
  }

  const cacheKey = buildRegistrationCacheKey(
    targetPlayer,
    viewingRole,
    spyDisguiseMode,
    spyDisguiseProbability,
    options
  );
  if (cacheKey && options?.cache?.has(cacheKey)) {
    return options.cache.get(cacheKey)!;
  }

  // Use JinxManager if we can pass allSeats. For getRegistration, the generic fallback is below.
  // We'll calculate the base registration, then apply generic character modifiers.

  // 真实基准
  let registeredRoleType: RoleType | null = targetPlayer.isDemonSuccessor
    ? "demon"
    : role.type;
  // 基准阵营注册（包含红罗刹判定）
  let registeredAlignment: "Good" | "Evil" =
    registeredRoleType === "demon" || registeredRoleType === "minion"
      ? "Evil"
      : "Good";

  // 灵言师等效果转换为邪恶阵营时，保持原角色类型但阵营视为邪恶
  if (targetPlayer.isEvilConverted) {
    registeredAlignment = "Evil";
  }

  // 占卜师红罗刹判定：红罗刹始终注册为恶魔（邪恶）
  // 修正：此判定只对占卜师生效，对共情者/厨师等不生效
  const isRedHerring =
    targetPlayer.isRedHerring || targetPlayer.isFortuneTellerRedHerring;
  if (isRedHerring && viewingRole?.id === "fortune_teller") {
    registeredAlignment = "Evil";
    registeredRoleType = "demon";
  }

  // 间谍：默认造成干扰 -> 伪装注册为善良（镇民/外来者）
  if (role.id === "spy") {
    const isManuallyEvil = (targetPlayer as any).registerAsEvil === true;
    if (isManuallyEvil || spyDisguiseMode === "off") {
      registeredAlignment = "Evil";
      registeredRoleType = "minion";
    } else {
      // 默认干扰：注册为善良镇民/外来者
      registeredAlignment = "Good";
      registeredRoleType =
        (targetPlayer as any).registerAsTownsfolk !== false
          ? "townsfolk"
          : "outsider";
    }
  }

  // 隐士/陌客：默认造成干扰 -> 注册为邪恶（恶魔/爪牙）
  if (role.id === "recluse") {
    const isManuallyGood = (targetPlayer as any).registerAsEvil === false;
    if (isManuallyGood) {
      registeredAlignment = "Good";
      registeredRoleType = "outsider";
    } else {
      // 默认干扰：注册为邪恶恶魔/爪牙
      registeredAlignment = "Evil";
      registeredRoleType =
        (targetPlayer as any).registerAsDemon !== false ? "demon" : "minion";
    }
  }

  // 军团：注册为恶魔，同时也注册为爪牙
  if (role.id === "legion") {
    registeredAlignment = "Evil";
    if (viewingRole?.id === "investigator") {
      registeredRoleType = "minion";
    }
  }

  let result: RegistrationResult = {
    alignment: registeredAlignment,
    roleType: registeredRoleType,
    registersAsDemon:
      registeredRoleType === "demon" ||
      role.id === "legion" ||
      (role.id === "recluse" &&
        (targetPlayer as any).registerAsEvil !== false &&
        (targetPlayer as any).registerAsDemon !== false),
    registersAsMinion:
      registeredRoleType === "minion" ||
      role.id === "legion" ||
      (role.id === "recluse" &&
        (targetPlayer as any).registerAsEvil !== false &&
        (targetPlayer as any).registerAsMinion !== false),
    registersAsOutsider:
      registeredRoleType === "outsider" ||
      (role.id === "spy" && (targetPlayer as any).registerAsGood !== false),
    registersAsTownsfolk:
      registeredRoleType === "townsfolk" ||
      (role.id === "spy" &&
        (targetPlayer as any).registerAsGood !== false &&
        (targetPlayer as any).registerAsTownsfolk !== false),
    registeredRole: null,
    overrides: [],
  };

  // If a viewer is provided, apply JinxManager interception
  // Note: JinxManager needs viewingSeat but we only have viewingRole here in the generic getRegistration.
  // We'll map viewingRole to a dummy seat just to satisfy the type, as most jinxes rely on the role ID.
  if (viewingRole) {
    const dummyViewer = {
      id: -1,
      role: viewingRole,
      isDead: false,
      isDrunk: false,
      isPoisoned: false,
    } as Seat;
    result = interceptInspection(targetPlayer, dummyViewer, result, []);
  }

  if (cacheKey && options?.cache) {
    options.cache.set(cacheKey, result);
  }
  return result;
};

/**
 * 占卜师核心判定逻辑
 * 规则：如果两名目标中至少有一名是恶魔（即便醉酒/中毒），则返回“是”，否则返回“否”。
 * 注意：红罗刹被视为恶魔。
 */
export const isFortuneTellerTarget = (
  targetPlayer: Seat,
  options?: RegistrationCacheOptions
): boolean => {
  // 占卜师查验需要特殊逻辑：只看是否注册为恶魔
  // 注意：占卜师查看爪牙应该返回“否”，除非该爪牙是红罗刹或因为其他规则注册为恶魔
  const reg = getRegistration(
    targetPlayer,
    { id: "fortune_teller" } as Role,
    "default",
    0.8,
    options
  );
  return reg.registersAsDemon;
};

export const getRegisteredAlignment = (
  targetPlayer: Seat,
  viewingRole?: Role | null,
  spyDisguiseMode?: "off" | "default" | "on",
  spyDisguiseProbability?: number,
  options?: RegistrationCacheOptions
): "Good" | "Evil" => {
  const registration = getRegistration(
    targetPlayer,
    viewingRole,
    spyDisguiseMode,
    spyDisguiseProbability,
    options
  );
  return registration.alignment;
};

// ======================================================================
//  中毒判定相关
// ======================================================================

const SOURCE_DEPENDENT_POISON_SOURCES = new Set(["widow", "leech", "xaan"]);

function isSourceDependentPoisonEffect(effect: any): boolean {
  return Boolean(
    effect &&
      (effect.type === "poisoned" || effect.type === "poison") &&
      (SOURCE_DEPENDENT_POISON_SOURCES.has(effect.source) ||
        effect.duration === "until_source_dead")
  );
}

function isPoisonSourceSeatDisabled(
  sourceSeat: Seat,
  allSeats: Seat[],
  visitedSeatIds: Set<number>
): boolean {
  if (isBaristaCleared(sourceSeat)) return false;
  if (
    sourceSeat.isDrunk ||
    sourceSeat.role?.id === "drunk" ||
    sourceSeat.role?.id === "marionette"
  ) {
    return true;
  }
  const sourceEffects = Array.isArray((sourceSeat as any).statusEffects)
    ? (sourceSeat as any).statusEffects
    : [];
  if (sourceEffects.some((e: any) => e?.type === "drunk")) {
    return true;
  }
  const srcInfo = getPoisonSources(sourceSeat, allSeats, visitedSeatIds);
  const directPoison =
    srcInfo.permanent ||
    srcInfo.vigormortis ||
    srcInfo.pukka ||
    srcInfo.dayPoison ||
    srcInfo.noDashiiMark ||
    srcInfo.cannibal ||
    srcInfo.snakeCharmer ||
    srcInfo.statusPoison ||
    srcInfo.direct ||
    srcInfo.anyMark;
  if (directPoison) return true;
  if (sourceSeat.role?.type === "townsfolk" && !sourceSeat.isDead) {
    return getNoDashiiPoisonedPlayers(allSeats).includes(sourceSeat.id);
  }
  return false;
}

/**
 * 判断一条 statusEffects 中毒记录在当前全盘状态下是否仍处于激活状态。
 * - widow / leech / duration==="until_source_dead" 的持续毒：当源头座位存活、未失去能力
 *   且自身未醉酒/中毒时才生效；若源头已死、失去能力或正在醉酒/中毒，则该毒暂停/解除。
 */
export function isPoisonEffectCurrentlyActive(
  effect: any,
  allSeats?: Seat[],
  visitedSeatIds: Set<number> = new Set()
): boolean {
  if (!effect || (effect.type !== "poisoned" && effect.type !== "poison")) {
    return false;
  }
  if (
    !isSourceDependentPoisonEffect(effect) ||
    !Array.isArray(allSeats) ||
    effect.sourceSeatId == null
  ) {
    return true;
  }
  const sourceSeat = allSeats.find((s) => s.id === effect.sourceSeatId);
  if (!sourceSeat) {
    return true;
  }
  if (sourceSeat.isDead || (sourceSeat as any).leechLostAbility) {
    return false;
  }
  if (visitedSeatIds.has(sourceSeat.id)) {
    return false;
  }
  const nextVisited = new Set(visitedSeatIds);
  nextVisited.add(sourceSeat.id);
  return !isPoisonSourceSeatDisabled(sourceSeat, allSeats, nextVisited);
}

// 统一计算中毒来源（永久、亡骨魔、普卡、日毒、状态标记）
export const getPoisonSources = (
  seat: Seat,
  allSeats?: Seat[],
  visitedSeatIds?: Set<number>
) => {
  // ⚠️ 防御性归一化（2026-09-14）：`statusDetails` 历史上可能混入非字符串
  //   （随机压测/旧存档/第三方写入），直接 `.includes()` 会抛
  //   `d.includes is not a function`。统一入口后该方法被更多路径调用，
  //   必须对脏数据免疫 —— 只接受字符串，其余静默丢弃。
  const details = (seat.statusDetails || [])
    .filter((d: unknown): d is string => typeof d === "string");
  const statuses = seat.statuses || [];
  // 🔧 新引擎 statusEffects[] 兜底：投毒者/普卡/诺-达等引擎结算直接写
  //   statusEffects（type:"poisoned"），若 legacy 翻译（syncStatusEffectsToSeat）
  //   未执行或遗漏，computeIsPoisoned 也必须识别——"行动当下检查角色状态"
  //   的系统性保障（实测：仅 statusEffects 时洗衣妇信息仍为真，P0）。
  const effects = Array.isArray((seat as any).statusEffects)
    ? (seat as any).statusEffects
    : [];
  const poisonEffects = effects.filter(
    (e: any) => e?.type === "poisoned" || e?.type === "poison"
  );
  const hasEnginePoison = poisonEffects.some((e: any) =>
    isPoisonEffectCurrentlyActive(e, allSeats, visitedSeatIds)
  );
  const hasSourceBoundPoison = poisonEffects.some((e: any) =>
    isSourceDependentPoisonEffect(e)
  );
  const suppressStaleMirrors = hasSourceBoundPoison && !hasEnginePoison;
  const hasSyncedEnginePoisonDetail = details.some((d) =>
    d.includes("新引擎中毒")
  );
  // 检查所有带清除时间的中毒标记
  const poisonPatterns = [
    /永久中毒/,
    /亡骨魔中毒（.*清除）/,
    /普卡中毒（.*清除）/,
    /投毒（.*清除）/,
    /诺-达中毒（.*清除）/,
    /食人族中毒（.*清除）/,
    /舞蛇人中毒（.*清除）/,
  ];
  const hasAnyPoisonMark =
    poisonPatterns.some((pattern) => details.some((d) => pattern.test(d))) ||
    hasEnginePoison;
  const statusPoisonActive =
    (suppressStaleMirrors && hasSyncedEnginePoisonDetail
      ? false
      : statuses.some(
          (st: any) => st?.effect === "Poison" && st?.duration !== "expired"
        )) || hasEnginePoison;
  const directActive = suppressStaleMirrors ? false : seat.isPoisoned;
  return {
    permanent: details.some((d) => d.includes("永久中毒")),
    vigormortis: details.some((d) => d.includes("亡骨魔中毒")),
    pukka: details.some((d) => d.includes("普卡中毒")),
    dayPoison: details.some((d) => d.includes("投毒") && d.includes("清除")),
    noDashiiMark: details.some((d) => d.includes("诺-达中毒")), // 这里的 noDashiiMark 指的是手动或遗留的标记
    cannibal: details.some((d) => d.includes("食人族中毒")),
    snakeCharmer: details.some((d) => d.includes("舞蛇人中毒")),
    statusPoison: statusPoisonActive,
    direct: directActive,
    anyMark: hasAnyPoisonMark,
  };
};

/**
 * 获取场上所有因诺-达（No-Dashii）能力而中毒的玩家ID
 */
export const getNoDashiiPoisonedPlayers = (allSeats: Seat[]): number[] => {
  const poisonedIds: number[] = [];
  const total = allSeats.length;
  if (total <= 1) return poisonedIds;

  // 1. 找到所有活着的、未失能的诺-达
  const activeNoDashis = allSeats.filter(
    (s) =>
      s.role?.id === "no_dashii" &&
      !s.isDead &&
      (isBaristaCleared(s) || !isActorDisabledByPoisonOrDrunk(s))
  );

  for (const noDashii of activeNoDashis) {
    const originIndex = allSeats.findIndex((s) => s.id === noDashii.id);

    // 2. 顺时针（向右）寻找第一个存活镇民
    for (let i = 1; i < total; i++) {
      const idx = (originIndex + i) % total;
      const s = allSeats[idx];
      if (s.isDead) continue;
      if (s.role?.type === "townsfolk") {
        poisonedIds.push(s.id);
        break;
      }
    }

    // 3. 逆时针（向左）寻找第一个存活镇民
    for (let i = 1; i < total; i++) {
      const idx = (originIndex - i + total) % total;
      const s = allSeats[idx];
      if (s.isDead) continue;
      if (s.role?.type === "townsfolk") {
        if (!poisonedIds.includes(s.id)) {
          poisonedIds.push(s.id);
        }
        break;
      }
    }
  }

  return poisonedIds;
};

/**
 * ☕ 咖啡师（traveler）：该座位是否处于「解除并**免受**醉酒和中毒影响」状态。
 *
 * 官方原文：「每个夜晚，直至下个黄昏，由说书人二选一：1）一名玩家解除并免受
 *   醉酒和中毒影响，且会得知正确信息；……」
 *
 * ⭐ 这是「免疫」的**唯一判据**（不再只是"清一次状态"）：
 *   `computeIsPoisoned`（信息正确）与 `isActorDisabledByPoisonOrDrunk`
 *   （能力不受毒醉影响）两个权威判据都读它。
 *   标记由 `GameContext::SET_BARISTA_EFFECT("clear")` 写入，
 *   由 `CLEAR_BARISTA_EFFECT`（下个暮色）撤销。
 */
export function isBaristaCleared(seat: any): boolean {
  return seat?.baristaCleared === true;
}

export const computeIsPoisoned = (seat: Seat, allSeats?: Seat[]) => {
  // ☕ 咖啡师：「解除并免受醉酒和中毒影响，且会得知正确信息」
  if (isBaristaCleared(seat)) return false;
  const src = getPoisonSources(seat, allSeats);
  let poisoned =
    src.permanent ||
    src.vigormortis ||
    src.pukka ||
    src.dayPoison ||
    src.noDashiiMark ||
    src.cannibal ||
    src.snakeCharmer ||
    src.statusPoison ||
    src.direct ||
    src.anyMark;

  // 诺-达动态中毒逻辑：如果当前玩家是镇民且活着，且没有其他中毒来源，检查诺-达
  if (
    !poisoned &&
    allSeats &&
    seat.role?.type === "townsfolk" &&
    !seat.isDead
  ) {
    const noDashiiPoisonedIds = getNoDashiiPoisonedPlayers(allSeats);
    if (noDashiiPoisonedIds.includes(seat.id)) {
      poisoned = true;
    }
  }

  return poisoned;
};

/**
 * 清理因来源玩家死亡（或永久失去能力，如痢蛭×主谋）而终止的持续中毒标记。
 * 保留仍由其他有效来源导致的中毒。
 */
export function cleanupDeadSourcePoisons<T extends Seat>(seats: T[]): T[] {
  if (!Array.isArray(seats) || seats.length === 0) return seats;
  const endedSourceIds = new Set(
    seats
      .filter((s) => s.isDead || (s as any).leechLostAbility)
      .map((s) => s.id)
  );
  if (endedSourceIds.size === 0) return seats;

  const hasDeadLinkedPoison = seats.some((s) => {
    const effects = Array.isArray((s as any).statusEffects)
      ? (s as any).statusEffects
      : [];
    return effects.some(
      (e: any) =>
        isSourceDependentPoisonEffect(e) &&
        e.sourceSeatId != null &&
        endedSourceIds.has(e.sourceSeatId)
    );
  });
  if (!hasDeadLinkedPoison) return seats;

  return seats.map((s) => {
    const effects: any[] = Array.isArray((s as any).statusEffects)
      ? (s as any).statusEffects
      : [];
    const nextEffects = effects.filter(
      (e: any) =>
        !(
          isSourceDependentPoisonEffect(e) &&
          e.sourceSeatId != null &&
          endedSourceIds.has(e.sourceSeatId)
        )
    );
    if (nextEffects.length === effects.length) return s;

    // 必须在剥离 nextEffects 之前结合 endedSourceIds 语义计算是否仍有其他毒源
    const stillPoisoned = computeIsPoisoned(s, seats);
    if (stillPoisoned) {
      return {
        ...s,
        statusEffects: nextEffects,
        isPoisoned: true,
      } as T;
    }

    const nextStatuses = Array.isArray(s.statuses)
      ? s.statuses.filter((st: any) => st?.effect !== "Poison")
      : s.statuses;
    const nextDetails = Array.isArray(s.statusDetails)
      ? s.statusDetails.filter(
          (d: string) =>
            !(
              typeof d === "string" &&
              (d.includes("新引擎中毒") || d.includes("痢蛭宿主（中毒）"))
            )
        )
      : s.statusDetails;

    return {
      ...s,
      statusEffects: nextEffects,
      isPoisoned: false,
      statuses: nextStatuses,
      statusDetails: nextDetails,
    } as T;
  });
}

// 统一添加中毒标记（带清除时间）
export const addPoisonMark = (
  seat: Seat,
  poisonType:
    | "permanent"
    | "vigormortis"
    | "pukka"
    | "poisoner"
    | "poisoner_mr"
    | "no_dashii"
    | "cannibal"
    | "snake_charmer"
    | "widow",
  clearTime: string
): { statusDetails: string[]; statuses: StatusEffect[] } => {
  // 🔴 2026-10-21：与 `getPoisonSources` 同因 —— `statusDetails` 可能混入对象
  //   （新引擎普卡等直接写 `{type:"poisoned"}`），下面的 `.includes()` 会抛
  //   `includes is not a function`。先按字符串归一化再过滤。
  const details = (seat.statusDetails || []).filter(
    (d: unknown): d is string => typeof d === "string"
  );
  const statuses = seat.statuses || [];

  let markText = "";
  switch (poisonType) {
    case "permanent":
      markText = "永久中毒";
      break;
    case "vigormortis":
      markText = `亡骨魔中毒（${clearTime}清除）`;
      break;
    case "pukka":
      markText = `普卡中毒（${clearTime}清除）`;
      break;
    case "poisoner":
      markText = `投毒（${clearTime}清除）`;
      break;
    case "poisoner_mr":
      markText = `投毒（${clearTime}清除）`;
      break;
    case "no_dashii":
      markText = `诺-达中毒（${clearTime}清除）`;
      break;
    case "cannibal":
      markText = `食人族中毒（${clearTime}清除）`;
      break;
    case "snake_charmer":
      markText = "舞蛇人中毒（永久）";
      break;
    case "widow":
      markText = `寡妇中毒（${clearTime}清除）`;
      break;
  }

  // 移除同类型的旧标记，添加新标记
  const filteredDetails = details.filter((d) => {
    if (poisonType === "permanent" || poisonType === "snake_charmer") {
      return !d.includes("永久中毒") && !d.includes("舞蛇人中毒");
    } else if (poisonType === "vigormortis") {
      return !d.includes("亡骨魔中毒");
    } else if (poisonType === "pukka") {
      return !d.includes("普卡中毒");
    } else if (poisonType === "poisoner" || poisonType === "poisoner_mr") {
      return !d.includes("投毒");
    } else if (poisonType === "no_dashii") {
      return !d.includes("诺-达中毒");
    } else if (poisonType === "cannibal") {
      return !d.includes("食人族中毒");
    } else if (poisonType === "widow") {
      return !d.includes("寡妇中毒");
    }
    return true;
  });

  const newDetails = [...filteredDetails, markText];
  const newStatuses = [...statuses, { effect: "Poison", duration: clearTime }];

  return { statusDetails: newDetails, statuses: newStatuses };
};

// ======================================================================
//  阵营判定
//  ⭐ 2026-09-14 统一：权威实现已收敛到 `utils/seatAlignment.ts`。
//  本文件只做转出（re-export），保留旧名以免破坏调用点。
//  背景：收敛前 gameRules / snvMechanics / bmrMechanics 各有一套，
//  实测对同一座位给出相反答案（`alignment="evil"` 的镇民：这里判善良、
//  那里判邪恶）→ 信息类角色结果不确定。详见 seatAlignment.ts 文件头。
// ======================================================================

/** @deprecated 用 `isSeatEvil`（`utils/seatAlignment`），此处仅为兼容旧调用点 */
export const isEvil = (seat: Seat): boolean => isSeatEvil(seat);

/** @deprecated 用 `isSeatGood`（`utils/seatAlignment`），此处仅为兼容旧调用点 */
export const isGoodAlignment = (seat: Seat): boolean => isSeatGood(seat);

/**
 * 检查红唇女郎是否触发变身。
 *
 * 官方（`officialRoleDocs.json` · 红唇女郎）：
 *   「如果大于等于五名玩家存活时（**旅行者不计算在内**）恶魔死亡，你变成那个恶魔。」
 *   「如果在恶魔**死前**有五名或更多的玩家存活；或者说，如果在恶魔**死后**有
 *     **四名**或更多的玩家存活，那么红唇女郎会立刻变成恶魔。」
 *   范例：「有五名玩家存活：小恶魔，红唇女郎，男爵，两名镇民。小恶魔被处决。
 *          红唇女郎变成了小恶魔，且游戏继续。」→ 死前 5 = 死后 4
 *   「（前提是，红唇女郎此时能力正常生效）」
 *
 * ⚠️ 本函数是**在恶魔已死亡之后**调用（否则 `hasAliveDemon` 会直接拦掉），
 *    因此阈值必须用**死后口径 = 4**。
 *    旧实现写 `>= 5` —— 那等于要求"死前 >= 6"，阈值偏严 1 人：
 *    上例（死前 5 / 死后 4）会被误判为"不触发"→ **善良直接获胜，改判胜负**。
 *    （生产真正生效的路径是 `app/gameLogic.ts` 的 `aliveCount >= 4`，口径正确；
 *      本函数此前无调用点，属未使用的导出，但阈值错误会误导后续调用者。）
 */
export const shouldScarletWomanTransform = (
  allSeats: Seat[],
  _deadPlayerId?: number
): Seat | null => {
  // 官方：旅行者不计算在内
  const alivePlayers = allSeats.filter(
    (s) => !s.isDead && (s.role?.type as string | undefined) !== "traveler"
  );
  // 恶魔死后口径：>= 4（等价于死前 >= 5）
  if (alivePlayers.length < 4) return null;

  // 仍有存活的恶魔 → 不需要继任
  const hasAliveDemon = allSeats.some(
    (s) =>
      !s.isDead &&
      (s.role?.type === "demon" || s.isDemonSuccessor) &&
      (s.role?.type as string | undefined) !== "traveler"
  );
  if (hasAliveDemon) return null;

  // 官方前提：红唇女郎此时能力正常生效（醉酒/中毒则不触发）
  const sw = allSeats.find(
    (s) =>
      !s.isDead &&
      s.role?.id === "scarlet_woman" &&
      !s.isDemonSuccessor &&
      !s.isDrunk &&
      !s.isPoisoned &&
      !(s.statusEffects ?? []).some(
        (e: any) => e?.type === "drunk" || e?.type === "poisoned"
      )
  );

  return sw || null;
};

export type WinResult = { side: "good" | "evil"; reason: string } | null;

// ======================================================================
//  邻居相关
// ======================================================================

/**
 * 获取玩家的存活邻居（跳过死者）
 * 在血染钟楼中，大部分角色的“邻居”定义为物理位置上最近的存活玩家
 */
export const getAliveNeighbors = (
  allSeats: Seat[],
  targetId: number
): Seat[] => {
  const total = allSeats.length;
  if (total <= 1) return [];

  const originIndex = allSeats.findIndex((s) => s.id === targetId);
  if (originIndex === -1) return [];

  const neighbors: Seat[] = [];

  // 找左边的第一个活人
  for (let i = 1; i < total; i++) {
    const idx = (originIndex - i + total) % total;
    const s = allSeats[idx];
    if (!s.isDead) {
      neighbors.push(s);
      break;
    }
  }

  // 找右边的第一个活人
  for (let i = 1; i < total; i++) {
    const idx = (originIndex + i) % total;
    const s = allSeats[idx];
    if (!s.isDead) {
      // 避免在人数极少时重复添加同一个邻居
      if (!neighbors.some((n) => n.id === s.id)) {
        neighbors.push(s);
      }
      break;
    }
  }

  return neighbors;
};

/**
 * 清除角色状态（用于黄昏/夜晚结算等时机）
 * 处理中毒、醉酒、受保护等状态的自然失效
 */
export const clearRoleStatus = (seat: Seat, time: string): Seat => {
  const nextSeat = { ...seat };

  // 1. 清理 statusDetails 中带当前清除标记的内容
  if (nextSeat.statusDetails) {
    const pattern = new RegExp(`（${time}清除）`);
    nextSeat.statusDetails = nextSeat.statusDetails.filter(
      (d) => !pattern.test(d)
    );
  }

  // 2. 清理 statuses 数组中已到期的状态
  if (nextSeat.statuses) {
    nextSeat.statuses = nextSeat.statuses.filter(
      (st) => st.duration !== time && st.duration !== "expired"
    );
  }

  // 3. 处理手动标记位 (isPoisoned/isDrunk 如果是由带清除标记的详情触发的，需要联动)
  // 注意：这里逻辑需要谨慎，通常由 computeIsPoisoned 实时计算更好
  // 但为了兼容现有 UI 状态显示，这里做一下基础重置
  if (time === "黄昏" || time === "夜晚结算") {
    nextSeat.isProtected = false;
    nextSeat.protectedBy = null;
  }

  return nextSeat;
};

/**
 * 查找镇长死亡时的弹射目标
 * 规则：如果镇长在夜晚被杀且未中毒/醉酒，说书人可以选择一名其他玩家代替其死亡。
 */
export const getMayorRedirectTarget = (
  allSeats: Seat[],
  mayorId: number
): Seat | null => {
  const mayor = allSeats.find((s) => s.id === mayorId);
  if (!mayor || isActorDisabledByPoisonOrDrunk(mayor)) return null;

  const otherAlivePlayers = allSeats.filter(
    (s) => !s.isDead && s.id !== mayorId
  );
  if (otherAlivePlayers.length === 0) return null;

  // 随机选择一个作为建议（实际由说书人决定）
  return getRandom(otherAlivePlayers);
};

/**
 * 判断是否应触发男爵的阵容调整
 * 规则：男爵在场时，减少2个镇民，增加2个外来者
 */
export const canApplyBaronSetup = (allSeats: Seat[]): boolean => {
  return allSeats.some((s) => s.role?.id === "baron");
};

// ======================================================================
//  假信息判定和生成
// ======================================================================

// 判断是否应该显示假信息（根据中毒/酒鬼状态和概率）
// 返回true表示应该显示假信息，false表示显示真信息
// 规则调整：
// - 酒鬼的「单次」夜晚信息（只在首夜或只在某一夜触发）必定为假
// - 酒鬼的「每晚」信息：第一次必定为假，之后每次有 50% 概率为假
export const shouldShowFakeInfo = (
  targetSeat: Seat,
  drunkFirstInfoMap: Map<number, boolean>,
  forceFake: boolean = false
): { showFake: boolean; isFirstTime: boolean } => {
  if (forceFake) {
    return { showFake: true, isFirstTime: false };
  }

  // 实时检测中毒和酒鬼状态
  const isDrunk = targetSeat.isDrunk || targetSeat.role?.id === "drunk";
  const isPoisoned = computeIsPoisoned(targetSeat);

  // 先处理中毒：与酒鬼并存时，仍优先按中毒概率处理
  if (isPoisoned && !isDrunk) {
    // 中毒状态：95%假，5%真
    return { showFake: Math.random() < 0.95, isFirstTime: false };
  } else if (isPoisoned && isDrunk) {
    // 同时中毒和酒鬼：优先按中毒处理（95%假，5%真）
    return { showFake: Math.random() < 0.95, isFirstTime: false };
  }

  // 仅酒鬼、不中毒时：根据伪装角色/自身角色的夜晚行动频率来决定
  if (isDrunk) {
    const effectiveRole =
      targetSeat.role?.id === "drunk"
        ? targetSeat.charadeRole
        : targetSeat.role;

    // 如果没有可用的有效角色信息，退化为：第一次必假，之后 50% 假
    if (!effectiveRole) {
      const isFirstTimeFallback = !drunkFirstInfoMap.has(targetSeat.id);
      if (isFirstTimeFallback) {
        drunkFirstInfoMap.set(targetSeat.id, true);
        return { showFake: true, isFirstTime: true };
      }
      return { showFake: Math.random() < 0.5, isFirstTime: false };
    }

    const isSingleUseInfo =
      !!effectiveRole.firstNight && !effectiveRole.otherNight;
    const isEveryNightInfo = !!effectiveRole.otherNight;

    if (isSingleUseInfo) {
      // 单次信息：酒鬼时该次信息必定为假
      return { showFake: true, isFirstTime: true };
    }

    if (isEveryNightInfo) {
      // 每晚信息：第一次必定为假，之后 50% 概率为假
      const isFirstTime = !drunkFirstInfoMap.has(targetSeat.id);
      if (isFirstTime) {
        drunkFirstInfoMap.set(targetSeat.id, true);
        return { showFake: true, isFirstTime: true };
      }
      return { showFake: Math.random() < 0.5, isFirstTime: false };
    }

    // 其他未分类情况：退化为「第一次必假，之后 50% 假」
    const isFirstTimeDefault = !drunkFirstInfoMap.has(targetSeat.id);
    if (isFirstTimeDefault) {
      drunkFirstInfoMap.set(targetSeat.id, true);
      return { showFake: true, isFirstTime: true };
    }
    return { showFake: Math.random() < 0.5, isFirstTime: false };
  }

  // 健康状态：显示真信息
  return { showFake: false, isFirstTime: false };
};

// 生成误导性错误信息（用于中毒/酒鬼状态）
// 根据真实结果生成合理的错误信息，而不是简单的随机值
export const getMisinformation = {
  // 占卜师：根据真实结果生成误导性假信息
  // 如果真实是"否"（查的是好人），有概率返回"是"（误导为恶魔）
  // 如果真实是"是"（查的是恶魔），也可能返回"否"（误导为好人）
  fortuneTeller: (realResult: boolean): string => {
    if (realResult) {
      // 真实结果是"是"（有恶魔），中毒时70%概率返回"否"（误导），30%概率返回"是"（正确但可能是巧合）
      return Math.random() < 0.7 ? "❌ 否" : "✅ 是";
    } else {
      // 真实结果是"否"（无恶魔，查的是好人），中毒时80%概率返回"是"（误导为有恶魔），20%概率返回"否"（正确但可能是巧合）
      return Math.random() < 0.8 ? "✅ 是" : "❌ 否";
    }
  },

  // 共情者：根据真实数字生成错误的数字
  // 确保返回一个合理的错误值（0、1或2），而不是返回0或null
  empath: (realCount: number): number => {
    // 真实数字是0、1或2，生成一个不同的错误数字
    const possibleValues = [0, 1, 2].filter((v) => v !== realCount);
    if (possibleValues.length === 0) {
      // 理论上不会发生，但作为保险
      return realCount === 0 ? 1 : 0;
    }
    // 从可能的错误值中随机选择一个
    return getRandom(possibleValues);
  },
};

// ======================================================================
//  查茶女保护判定
// ======================================================================

/**
 * 查找最近的存活邻居（跳过所有死亡玩家和自己）
 */
export const findNearestAliveNeighbor = (
  originId: number,
  direction: 1 | -1,
  seats: Seat[]
): Seat | null => {
  const originIndex = seats.findIndex((s) => s.id === originId);
  if (originIndex === -1 || seats.length <= 1) return null;
  for (let step = 1; step < seats.length; step++) {
    const seat =
      seats[(originIndex + direction * step + seats.length) % seats.length];
    if (!seat.isDead && seat.id !== originId) {
      return seat;
    }
  }
  return null;
};

/**
 * 获取查验视角下的伪装角色（处理间谍/隐士的影响）
 */
export const getPerceivedRoleForViewer = (
  target: Seat,
  viewer: Role,
  expectedType?: RoleType,
  options?: RegistrationCacheOptions
): { perceivedRole: Role | null; perceivedType: RoleType | null } => {
  if (!target.role) return { perceivedRole: null, perceivedType: null };

  const reg = getRegistration(target, viewer, "default", 0.8, options);
  const regType = reg.roleType ?? target.role.type;

  if (expectedType && regType !== expectedType) {
    return { perceivedRole: null, perceivedType: regType };
  }

  // Normal roles: show real role token.
  if (target.role.id !== "spy" && target.role.id !== "recluse") {
    return { perceivedRole: target.role, perceivedType: target.role.type };
  }

  // Spy/Recluse special handling - logic moved to a helper if needed or kept simple here
  // For now, let's just return the registered type's pool
  const perceivedType = expectedType ?? regType;

  // Note: For a truly robust implementation, we'd need the full roles list to pick a random one.
  // But since RoleDefinitions are modular, maybe we should pass the role pool?
  // Let's assume for now the handler/dialog has access to roles via context.
  return { perceivedRole: null, perceivedType };
};

/**
 * 检查玩家是否受到查茶女保护
 * 规则：如果查茶女的两名存活邻居都是善良阵营，则查茶女及其邻居都不会死亡。
 *
 * @param targetSeat 目标玩家的座位对象
 * @param seats 所有座位的数组
 * @returns 如果目标玩家受到查茶女保护则返回 true，否则返回 false
 */
export function hasTeaLadyProtection(targetSeat: Seat, seats: Seat[]): boolean {
  if (!targetSeat || !targetSeat.role) return false;

  // 查找所有查茶女
  const teaLadies = seats.filter(
    (s) =>
      s.role?.id === "tea_lady" &&
      !s.isDead &&
      isGoodAlignment(s) &&
      !isActorDisabledByPoisonOrDrunk(s)
  );

  // 对每个查茶女检查其邻居
  for (const teaLady of teaLadies) {
    const neighbors = getAliveNeighbors(seats, teaLady.id);

    // 查茶女必须有两个存活邻居
    if (neighbors.length < 2) continue;

    // 检查两个邻居是否都是善良阵营
    const bothNeighborsGood = neighbors.every((neighbor) =>
      isGoodAlignment(neighbor)
    );

    if (bothNeighborsGood) {
      // 如果目标玩家是查茶女或其邻居，则受到保护
      if (
        targetSeat.id === teaLady.id ||
        neighbors.some((n) => n.id === targetSeat.id)
      ) {
        return true;
      }
    }
  }

  return false;
}

// ======================================================================
//  行动与失效判定
// ======================================================================

/**
 * 判断行为人是否因为中毒或醉酒而致其能力失效
 * @param seat 目标玩家座位
 * @param knownByNightAction 是否已知中毒（可选）
 */
export function isActorDisabledByPoisonOrDrunk(
  seat: Seat | undefined,
  knownByNightAction?: boolean,
  allSeats?: Seat[],
  vortoxWorld?: boolean
): boolean {
  if (!seat) return false;
  // ☕ 咖啡师（traveler）：「解除并免受醉酒和中毒影响」⇒ 其能力不受毒/醉影响。
  //   与本文件 computeIsPoisoned 同源（同一个判据函数，两个权威读点各读一次）。
  if (isBaristaCleared(seat)) return false;
  const isTownsfolk =
    seat.role?.type === "townsfolk" ||
    (seat.role?.id === "drunk" && seat.charadeRole?.type === "townsfolk") ||
    (seat.role?.id === "marionette" && seat.charadeRole?.type === "townsfolk");
  const hasAliveVortox =
    Boolean(vortoxWorld) ||
    Boolean(allSeats?.some((s) => s.role?.id === "vortox" && !s.isDead));
  if (isTownsfolk && hasAliveVortox) {
    return true;
  }
  return (
    !!knownByNightAction ||
    computeIsPoisoned(seat, allSeats) ||
    seat.isDrunk ||
    seat.role?.id === "drunk" ||
    seat.role?.id === "marionette"
  );
}

/**
 * 判断角色是否具有夜晚主动能力（需要手动确认生效的操作）
 */
export function isActionAbility(role?: Role | null): boolean {
  if (!role) return false;
  // 按照游戏规则，大部分这些角色在夜晚被唤醒是有主动选择/确认操作的
  // 简化版：只要不是空且有夜晚描述
  return !!(role.firstNight || role.otherNight);
}

/**
 * 检查玩家是否有处决保护
 *
 * 隐性规则2：不能最大
 * 禁止性规则优先于允许性规则。例如：
 * - 弄臣等能力会造成免死效果
 * - 刺客的能力会让"保护某人不会死亡"的能力无法产生效果
 * - 因此刺客的攻击能够杀死具有保护效果的玩家
 *
 * 注意：刺客等角色的攻击会覆盖保护效果，需要在调用此函数前检查攻击者角色
 */
export const hasExecutionProof = (
  seat?: Seat | null,
  attackerRoleId?: string
): boolean => {
  if (!seat) return false;

  // 隐性规则2：刺客等角色的能力会让保护无效
  // 如果攻击者是刺客，保护无效
  if (attackerRoleId === "assassin") {
    return false;
  }

  // Check statuses array for ExecutionProof effect (e.g. Monk, Potion Master, Innkeeper)
  // Note: Monk gives 'Safe' usually, but generic 'Protection' might be reused.
  // We check generic 'Protected' or specific 'ExecutionProof'
  if (
    (seat.statuses || []).some(
      (status) =>
        status.effect === "ExecutionProof" || status.effect === "Protected"
    )
  ) {
    return true;
  }
  // Check Devil's Advocate / execution protection fields (isExecutionProtected / statusEffects)
  if (isProtectedByDevilsAdvocate(seat)) {
    return true;
  }
  // Check statusDetails for execution_protected marker (from Devil's Advocate, etc.)
  if (
    (seat.statusDetails || []).some(
      (detail) =>
        detail.includes("execution_protected") || detail.includes("处决保护")
    )
  ) {
    return true;
  }
  return false;
};

/**
 * 开局（配置 -> 核对 -> 首夜）的最低阵营闸门：
 * 常规剧本要求至少一名恶魔或军团；当无神论者（atheist）在场时，官方允许零恶魔/零邪恶开局。
 */
export const hasOpeningDemonOrAtheist = (
  seats: ReadonlyArray<{ role?: { id?: string; type?: string } | null }>
): boolean =>
  seats.some(
    (s) =>
      s.role?.type === "demon" ||
      s.role?.id === "legion" ||
      s.role?.id === "atheist"
  );
