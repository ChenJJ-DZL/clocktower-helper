import type { RoleDefinition } from "../../types/roleDefinition";

/** 将军（General）：每夜得知当前占优阵营。 */
export const general: RoleDefinition = {
  id: "general",
  name: "将军",
  type: "townsfolk",
  detailedDescription: "每个夜晚，你会得知当前哪一方阵营占优。",
};
