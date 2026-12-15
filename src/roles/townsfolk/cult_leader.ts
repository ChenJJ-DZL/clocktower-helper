import type { RoleDefinition } from "../../types/roleDefinition";

/**
 * 异教领袖（Cult Leader）：夜晚随邻座阵营改变；白天可提议全善良入教。
 * 夜间信息能力见 new_engine/cult_leader.ability.ts。
 */
export const cult_leader: RoleDefinition = {
  id: "cult_leader",
  name: "异教领袖",
  type: "townsfolk",
  detailedDescription:
    "每个夜晚，你会转变为与你邻近的一名存活玩家的阵营。每个白天，你可以提议所有玩家加入你的教派；如果所有善良玩家同意，你的阵营获胜。",
  day: {
    name: "提议全体入教",
    maxUses: 1,
    target: { min: 0, max: 0 },
    handler: (context) => ({
      updates: [],
      logs: {
        privateLog: `${context.selfId + 1}号(异教领袖) 白天提议所有玩家加入教派`,
      },
    }),
  },
};
