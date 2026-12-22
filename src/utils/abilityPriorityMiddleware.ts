/**
 * 能力生效优先级中间件
 * 实现官方规则的优先级判定：咖啡师>酿酒师>涡流>醉酒/中毒>自身能力限制
 */

import type { MiddlewareContext } from "./middlewareTypes";
import {
  computeIsPoisoned,
  getNoDashiiPoisonedPlayers,
  isBaristaCleared,
} from "./gameRules";
import { isVortoxWorldActive } from "./vortoxWorld";

/**
 * 全局优先级计算中间件
 * 应插入到所有技能的 calculate 阶段最前面，统一计算能力最终生效状态
 */
export const abilityPriorityCalculation = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const { snapshot } = context;
  const meta = context.meta || {};
  const seat = snapshot.seats.find((s) => s.id === context.actionNode.seatId);
  if (!seat) return context;

  const effects = seat.statusEffects ?? [];

  // 1. 最高优先级：咖啡师效果（直接让能力必生效/必不生效）
  const baristaEffect = effects.find((e: any) => e.type === "barista");
  if (baristaEffect) {
    return {
      ...context,
      meta: {
        ...meta,
        abilityEffective: baristaEffect.data?.isAbilityEffective ?? true,
        prioritySource: "barista",
      },
    };
  }

  // 2. 第二优先级：酿酒师效果
  const brewmasterEffect = effects.find((e: any) => e.type === "brewmaster");
  if (brewmasterEffect) {
    return {
      ...context,
      meta: {
        ...meta,
        abilityEffective: brewmasterEffect.data?.isAbilityEffective ?? true,
        prioritySource: "brewmaster",
      },
    };
  }

  // 2.5 传教士 / 传教（preacher / missionary）封禁爪牙能力（官方：失去能力直到来源死亡或醉酒/中毒）
  const isPreacherSourceActive = (sourceSeatId: unknown): boolean => {
    if (sourceSeatId == null || !Array.isArray(snapshot?.seats)) return true;
    const src = snapshot.seats.find((s: any) => s.id === sourceSeatId);
    if (!src) return true;
    if (src.isDead) return false;
    if (isBaristaCleared(src)) return true;
    const srcEffects = Array.isArray((src as any).statusEffects)
      ? (src as any).statusEffects
      : [];
    const srcDrunk =
      Boolean((src as any).isDrunk) ||
      src.role?.id === "drunk" ||
      src.role?.id === "marionette" ||
      srcEffects.some((e: any) => e?.type === "drunk");
    if (srcDrunk) return false;
    return !computeIsPoisoned(src as any, snapshot.seats as any[]);
  };
  const blockedEffectActive = effects.some(
    (e: any) => e?.type === "blocked" && isPreacherSourceActive(e?.sourceSeatId)
  );
  const directDisabledActive =
    ((seat as any).preached === true || (seat as any).isAbilityDisabled === true) &&
    isPreacherSourceActive((seat as any).preacherSeatId);
  if (blockedEffectActive || directDisabledActive) {
    return {
      ...context,
      meta: {
        ...meta,
        abilityEffective: false,
        isAbilityDisabled: true,
        prioritySource: "preacher",
      },
    };
  }

  // 3. 第三优先级：涡流世界（所有镇民能力必出错误信息）
  // 提线木偶以为自己镇民 → 应当被反相；酒鬼以为自己是镇民但本身是 outsider → 不应反相
  // （酒鬼的认知覆盖仅是"骗他自己"，他不具有镇民能力；提线木偶则真以为自己获得
  //  了某个镇民能力并由说书人假装执行其流程，因此会被反相。）
  // 非信息获取类镇民：技能效果（如保护、免死、醉酒、处决拦截等）绝不受涡流干扰，100% 正常生效
  const NON_INFO_TOWNSFOLK_ROLES = new Set([
    "monk",
    "slayer",
    "soldier",
    "virgin",
    "mayor",
    "innkeeper",
    "exorcist",
    "courtier",
    "professor",
    "sailor",
    "tea_lady",
    "pacifist",
    "fool",
    "snake_charmer",
    "huntsman",
    "ranger",
    "preacher",
    "poppy_grower",
    "farmer",
    "acrobat",
    "banshee",
    "cult_leader",
    "engineer",
    "golem",
    "nightwatchman",
    "night_watchman",
    "philosopher",
    "gossip",
    "lycanthrope",
    "gambler",
    "alchemist",
    "cannibal",
    "conjurer",
  ]);

  const isDrunkRole = seat.role?.id === "drunk";
  const effectiveType = isDrunkRole
    ? "outsider" // 酒鬼永远按 outsider 处理，不被反相
    : ((seat as any).charadeRole?.type ?? seat.role?.type ?? "");
  const effectiveRoleId = isDrunkRole
    ? "drunk"
    : ((seat as any).charadeRole?.id ?? seat.role?.id ?? "");

  const hasAliveVortoxDemon = isVortoxWorldActive(snapshot.seats);
  const isVortoxWorld = Boolean(
    (snapshot.globalEffects?.vortoxWorld ??
      snapshot.vortoxWorld ??
      snapshot.isVortoxWorld) ||
      hasAliveVortoxDemon
  );

  const drunkFromEffects = effects.some((e: any) => e.type === "drunk");
  const drunkFromLegacy = !!(seat as any).isDrunk;
  const noDashiiPoisoned =
    !seat.isDead &&
    effectiveType === "townsfolk" &&
    Array.isArray(snapshot?.seats) &&
    getNoDashiiPoisonedPlayers(snapshot.seats as any[]).includes(seat.id);
  const isPoisoned =
    computeIsPoisoned(seat as any, snapshot?.seats as any[]) || noDashiiPoisoned;
  const isDrunk = drunkFromEffects || drunkFromLegacy;

  // ☕ 咖啡师「解除并免受醉酒和中毒影响」统一标志
  if (isBaristaCleared(seat)) {
    return {
      ...context,
      meta: {
        ...meta,
        abilityEffective: true,
        isDrunk: false,
        isPoisoned: false,
        prioritySource: "barista",
      },
    };
  }

  // 仅信息获取类镇民在涡流下获得 100% 错误信息；非信息类镇民能力完全正常生效
  if (
    isVortoxWorld &&
    effectiveType === "townsfolk" &&
    !NON_INFO_TOWNSFOLK_ROLES.has(effectiveRoleId)
  ) {
    return {
      ...context,
      meta: {
        ...meta,
        abilityEffective: false,
        vortoxAffected: true,
        isCorrupted: true,
        ...(isDrunk ? { isDrunk: true } : {}),
        ...(isPoisoned ? { isPoisoned: true } : {}),
        prioritySource: "vortox",
      },
    };
  }

  // 4. 第四优先级：醉酒/中毒
  // 🔧 同时检查新引擎 statusEffects 和遗留字段（isPoisoned/isDrunk）作为兜底
  //
  // ⚠️ 2026-09-13 回滚记录（重要，勿再"修"）：
  //   本处曾因「酒鬼/提线木偶伪装态未被判为受干扰」而被改动（加 role.id 判定），
  //   但那是**测试脚手架漏了状态效果**造成的假象，**不是缺陷**：
  //     · drunk.ability.ts / marionette.ability.ts 会在**设置阶段**给自身座位
  //       写入 `statusEffects:[{ type:"drunk", permanent:true }]`（见 drunk.ability.ts:301）
  //     · 生产环境因此走 `drunkFromEffects` 分支 → abilityEffective=false ✅
  //   而 `vortox_ability_passthrough.test.ts` 明确要求：
  //     **酒鬼在涡流局 abilityEffective=true**（官方：酒鬼不具有镇民能力，
  //     不会因涡流而得错误信息）；`marionette_permanent_drunk.test.ts` ③ 亦以
  //     「**裸**木偶座位（尚无 drunk 效果）不得被判失效」作为负向对照。
  //   ⇒ 加上 role.id 判定会同时打破这两条既有契约，故**保持原样**。
  //     正确做法是让夹具带上 permanent drunk 效果，而不是改中间件。
  if (isPoisoned || isDrunk) {
    return {
      ...context,
      meta: {
        ...meta,
        abilityEffective: false,
        isDrunk,
        isPoisoned,
        prioritySource: isDrunk ? "drunk" : "poisoned",
      },
    };
  }

  // 5. 最低优先级：保持原有状态
  return {
    ...context,
    meta: {
      ...meta,
      abilityEffective: meta.abilityEffective ?? true,
      prioritySource: "normal",
    },
  };
};
