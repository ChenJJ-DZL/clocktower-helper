import type { RoleDefinition } from "../../types/roleDefinition";

/** 守夜人（Night Watchman）：每局限一次，让一名玩家得知自己的身份。 */
export const night_watchman: RoleDefinition = {
  id: "night_watchman",
  name: "守夜人",
  type: "townsfolk",
  detailedDescription:
    "每局游戏限一次，在夜晚，你可以选择一名玩家：他会得知你是守夜人。",
};
