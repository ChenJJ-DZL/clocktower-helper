import type {
  ExecutionContext,
  ExecutionResult,
  RoleDefinition,
} from "../../types/roleDefinition";
import { buildDemonFirstNightDialog } from "./demonFirstNightHelper";

/**
 * 僵怖
 * 第一次被处决时假死，保留夜间行动但消耗一次生命
 */
export const zombuul: RoleDefinition = {
  id: "zombuul",
  name: "僵怖",
  type: "demon",
  detailedDescription: `【背景故事】
"我不。明白。你的。方式。人类。同类。向我。指引。泥土。那是。圣地。静卧。安睡。我也。必须。长眠。立刻。"
【角色能力】
每个夜晚*，如果今天白天没有人死亡，你会被唤醒并要选择一名玩家：他死亡。
当你首次死亡后，你仍存活，但会被当作死亡。
【角色信息】
- 英文名：Zombuul
- 所属剧本：黯月初升
- 角色类型：恶魔`,
  clarifications: [
    `相克规则：召唤师：如果召唤师将一名已死亡的玩家变成了僵怖，该玩家会变成"已经死过一次"的僵怖。`,
    `相克规则（与华灯系列角色）：戏子：在戏子存在于剧本中时，僵怖可以在游戏中任意时候向说书人示意自己"想要死亡"。无论僵怖是否触发过"假死"，当晚僵怖会变为死亡状态。戏子（改）：在戏子（改）存在于剧本中时，僵怖可以在游戏中任意时候向说书人示意自己"想要死亡"。无论僵怖是否触发过"假死"，当晚僵怖会变为死亡状态。`,
  ],

  firstNight: {
    order: 0,

    target: {
      count: { min: 0, max: 0 },
    },

    dialog: (playerSeatId: number, _isFirstNight: boolean, context) => {
      return buildDemonFirstNightDialog(playerSeatId, "僵怖", context);
    },
  },

  night: {
    order: 8,

    target: {
      count: {
        min: 0,
        max: 1,
      },
    },

    dialog: (_playerSeatId: number, _isFirstNight: boolean, context) => {
      const { lastDuskExecution } = context;

      if (lastDuskExecution === null) {
        // 白天没有人死亡，僵怖被唤醒
        return {
          wake: "⚰️ 每个夜晚*，如果今天白天没有人死亡，你会被唤醒并要选择一名玩家：他死亡。当你首次死亡后，你仍存活，但会被当作死亡。",
          instruction: '"请选择一名玩家。他死亡。"',
          close: "kill",
        };
      } else {
        // 白天有人死亡，僵怖不应该被唤醒
        return {
          wake: "💤 今天白天有人死亡，你不会被唤醒。",
          instruction: '"今天白天有人死亡，你不会被唤醒。"',
          close: "skip",
        };
      }
    },
  },

  /**
   * 僵怖被处决时的特殊处理
   * 第一次被处决时假死，保留夜间行动
   */
  onExecution: (context: ExecutionContext): ExecutionResult => {
    const { executedSeat } = context;
    const isDisabled =
      executedSeat.isPoisoned ||
      executedSeat.isDrunk ||
      executedSeat.statusEffects?.some(
        (e: any) =>
          e.type === "poison" || e.type === "poisoned" || e.type === "drunk"
      );
    if (isDisabled) {
      return {
        handled: false,
      };
    }

    const zombuulLives = executedSeat.zombuulLives ?? 1;

    // 如果还有生命且是第一次假死
    if (
      zombuulLives > 0 &&
      !executedSeat.isZombuulTrulyDead &&
      !executedSeat.isFirstDeathForZombuul
    ) {
      const details = executedSeat.statusDetails || [];
      const hasFakeDeathTag = details.includes("僵怖假死");

      return {
        handled: true,
        seatUpdates: [
          {
            id: executedSeat.id,
            isDead: false, // 假死，逻辑上仍视为存活
            isFirstDeathForZombuul: true,
            isZombuulTrulyDead: false,
            zombuulLives: Math.max(0, zombuulLives - 1),
            statusDetails: hasFakeDeathTag ? details : [...details, "僵怖假死"],
          },
        ],
        logs: {
          publicLog: `${executedSeat.id + 1}号僵怖被处决（首次假死，游戏继续）`,
        },
        shouldContinueToNight: true, // 继续到下一个夜晚
      };
    }

    // 如果生命耗尽，更新真死标记并交由常规处决流程处理死亡、红唇女郎继任与终局判定
    if (zombuulLives <= 0 || executedSeat.isZombuulTrulyDead) {
      return {
        handled: false,
        seatUpdates: [
          {
            id: executedSeat.id,
            isZombuulTrulyDead: true,
            zombuulLives: 0,
          },
        ],
      };
    }

    // 默认处理
    return {
      handled: false,
    };
  },
};
