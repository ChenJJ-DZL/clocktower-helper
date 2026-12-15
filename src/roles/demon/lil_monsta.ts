import type { RoleDefinition } from "../../types/roleDefinition";

/**
 * 小怪宝（Lil' Monsta）：爪牙共同照看标记的官方实验恶魔。
 * `[+1 爪牙]` 由 utils/setupComposition 读取 inPlayRoleIds 自动修正。
 */
export const lil_monsta: RoleDefinition = {
  id: "lil_monsta",
  name: "小怪宝",
  type: "demon",
  detailedDescription:
    "每个夜晚，所有爪牙要秘密决定由哪名玩家来照看小怪宝并且“是恶魔”。每个夜晚*，可能会有一名玩家死亡。[+1爪牙]",
};
