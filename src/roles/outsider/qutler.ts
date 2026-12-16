import type { Seat } from "../../types/game";
import type { RoleDefinition } from "../../types/roleDefinition";

/**
 * Q宝 (Qutler) - 管家变体外来者
 * 每个夜晚，你要选择除你以外的一名玩家：明天白天，只有他投票时你才能投票。
 */
export const qutler: RoleDefinition = {
  id: "qutler",
  name: "Q宝",
  type: "outsider",
  detailedDescription:
    "每个夜晚，你要选择除你以外的一名玩家：明天白天，只有他投票时你才能投票。",
  firstNight: {
    order: 38,
    target: {
      count: { min: 1, max: 1 },
      canSelect: (target: Seat, self: Seat) =>
        !target.isDead && target.id !== self.id,
    },
    dialog: (playerSeatId: number) => ({
      wake: `唤醒${playerSeatId + 1}号【Q宝】：每个夜晚，选择除你以外的一名玩家作为主人；明天白天，只有他投票时你才能投票。`,
      instruction: "请选择除Q宝以外的一名存活玩家作为主人。",
      close: "",
    }),
  },
  night: {
    order: 55,
    target: {
      count: { min: 1, max: 1 },
      canSelect: (target: Seat, self: Seat) =>
        !target.isDead && target.id !== self.id,
    },
    dialog: (playerSeatId: number) => ({
      wake: `唤醒${playerSeatId + 1}号【Q宝】：每个夜晚，选择除你以外的一名玩家作为主人；明天白天，只有他投票时你才能投票。`,
      instruction: "请选择除Q宝以外的一名存活玩家作为主人。",
      close: "",
    }),
  },
};
