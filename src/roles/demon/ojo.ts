import type { RoleDefinition } from "../../types/roleDefinition";

/** 奥乔（Ojo）：按角色名狙杀的官方实验恶魔。新引擎能力见 new_engine/ojo.ability.ts。 */
export const ojo: RoleDefinition = {
  id: "ojo",
  name: "奥乔",
  type: "demon",
  detailedDescription:
    "每个夜晚*，你要选择一个角色：该角色的玩家死亡。如果该角色不在场，由说书人选择谁死亡。",
};
