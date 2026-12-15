import type { RoleDefinition } from "../../types/roleDefinition";

/**
 * 牙噶巴卜（Yaggababble）：首夜得知秘密短语，白天每公开说出一次便可能在之后杀死一名玩家的官方实验恶魔。
 */
export const yaggababble: RoleDefinition = {
  id: "yaggababble",
  name: "牙噶巴卜",
  type: "demon",
  detailedDescription:
    "在你的首个夜晚，你会得知一段秘密短语。每次你在白天公开说出这段短语，当天便可能会有一名玩家在这之后死亡。",
};
