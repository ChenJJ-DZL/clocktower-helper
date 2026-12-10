import type { RoleDefinition } from "../../types/roleDefinition";

/**
 * 牙噶巴卜（Yaggababble）：首夜获得秘密短语，白天公开说出后按字数杀人的官方实验恶魔。
 */
export const yaggababble: RoleDefinition = {
  id: "yaggababble",
  name: "牙噶巴卜",
  type: "demon",
  detailedDescription:
    "每个夜晚*，你要选择一个短语。每当你公开说出该短语，当晚会有等同短语字数的玩家死亡。",
};
