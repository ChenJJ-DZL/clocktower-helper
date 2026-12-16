import type { Seat } from "../../types/game";
import type { RoleDefinition } from "../../types/roleDefinition";

/**
 * 痢蛭 (Lleech / leech)
 * 首夜选择一名存活玩家作为宿主（他中毒，只有宿主死亡时痢蛭才死亡）；
 * 除首夜外的每个夜晚选择一名玩家使其死亡。
 */
export const leech: RoleDefinition = {
  id: "leech",
  name: "痢蛭",
  type: "demon",
  detailedDescription:
    "每个夜晚*，你要选择一名玩家：他死亡。在你的首个夜晚，你要选择一名存活的玩家：他中毒，只有当他处于死亡状态时你才会立即死亡。",
  firstNight: {
    order: 27,
    target: {
      count: { min: 1, max: 1 },
      canSelect: (target: Seat, self: Seat) =>
        !target.isDead && target.id !== self.id,
    },
    dialog: (playerSeatId: number) => ({
      wake: `唤醒${playerSeatId + 1}号【痢蛭】：在你的首个夜晚，选择一名存活玩家作为宿主（他中毒，只有宿主处于死亡状态时你才会死亡）。`,
      instruction: "请选择一名存活的非自身玩家作为宿主。",
      close: "",
    }),
  },
  night: {
    order: 57,
    target: {
      count: { min: 1, max: 1 },
      canSelect: (target: Seat, self: Seat) =>
        !target.isDead && target.id !== self.id,
    },
    dialog: (playerSeatId: number, isFirstNight: boolean) => {
      if (isFirstNight) {
        return {
          wake: `唤醒${playerSeatId + 1}号【痢蛭】：在你的首个夜晚，选择一名存活玩家作为宿主（他中毒，只有宿主处于死亡状态时你才会死亡）。`,
          instruction: "请选择一名存活的非自身玩家作为宿主。",
          close: "",
        };
      }
      return {
        wake: `唤醒${playerSeatId + 1}号【痢蛭】：每个夜晚*，你要选择一名玩家：他死亡。`,
        instruction: "请选择一名玩家作为今晚的击杀目标。",
        close: "",
      };
    },
  },
};
