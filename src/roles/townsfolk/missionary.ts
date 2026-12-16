import type { Seat } from "../../types/game";
import type { RoleDefinition } from "../../types/roleDefinition";

/**
 * 传教士 (Missionary)
 * 每个夜晚，你要选择一名玩家：如果你选择了一名爪牙，他会得知他被传教士选中，且其能力被封禁。
 */
export const missionary: RoleDefinition = {
  id: "missionary",
  name: "传教士",
  type: "townsfolk",
  detailedDescription:
    "每个夜晚，你要选择一名玩家：如果你选择了一名爪牙，他会得知他被传教士选中。被选中的爪牙会失去能力。",
  firstNight: {
    order: 25,
    target: {
      count: { min: 1, max: 1 },
      canSelect: (target: Seat, self: Seat) =>
        !target.isDead && target.id !== self.id,
    },
    dialog: (playerSeatId: number) => ({
      wake: `唤醒${playerSeatId + 1}号【传教士】：每个夜晚，你要选择一名玩家：如果你选择了一名爪牙，他会得知他被传教士选中且能力被封禁。`,
      instruction: "请选择一名存活的非自身玩家。",
      close: "",
    }),
  },
  night: {
    order: 10,
    target: {
      count: { min: 1, max: 1 },
      canSelect: (target: Seat, self: Seat) =>
        !target.isDead && target.id !== self.id,
    },
    dialog: (playerSeatId: number) => ({
      wake: `唤醒${playerSeatId + 1}号【传教士】：每个夜晚，你要选择一名玩家：如果你选择了一名爪牙，他会得知他被传教士选中且能力被封禁。`,
      instruction: "请选择一名存活的非自身玩家。",
      close: "",
    }),
  },
};
