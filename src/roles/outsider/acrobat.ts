import type { Seat } from "../../types/game";
import type { RoleDefinition } from "../../types/roleDefinition";

/**
 * 杂技演员 (Acrobat)
 * 每个夜晚*，你要选择一名玩家：如果当晚他醉酒或中毒，你死亡。
 */
export const acrobat: RoleDefinition = {
  id: "acrobat",
  name: "杂技演员",
  type: "outsider",
  detailedDescription:
    "每个夜晚*，你要选择一名玩家：如果当晚他醉酒或中毒，你死亡。",
  firstNight: {
    order: 0,
    target: {
      count: { min: 0, max: 0 },
    },
    dialog: () => ({
      wake: "",
      instruction: "",
      close: "skip",
    }),
  },
  night: {
    order: 22,
    target: {
      count: { min: 1, max: 1 },
      canSelect: (target: Seat) => !target.isDead,
    },
    dialog: (playerSeatId: number) => ({
      wake: `唤醒${playerSeatId + 1}号【杂技演员】：每个夜晚*，你要选择一名玩家：如果当晚他醉酒或中毒，你死亡。`,
      instruction: "请选择一名玩家进行检测（可以选择自己）。",
      close: "",
    }),
  },
};
