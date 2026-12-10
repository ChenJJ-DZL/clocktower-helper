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
    "每个夜晚，除小怪宝外的所有邪恶玩家共同选择谁获得小怪宝标记。每个夜晚*，一名玩家死亡。如果持有者被处决，邪恶获胜。[+1爪牙]",
};
