import type { RoleDefinition } from "../../types/roleDefinition";

/**
 * 女祭司（实验角色 · High Priestess）—— 扩展镇民
 *
 * 与新引擎 `high_priestess.ability`（首夜 77 / 他夜 109）对齐：
 * 每个夜晚，说书人指向一名最应该与其交流的玩家。
 * 与 `priestess` 同一官方角色的不同剧本条目；此处以独立 id 开放。
 */
export const high_priestess: RoleDefinition = {
  id: "high_priestess",
  name: "女祭司（实验角色）",
  type: "townsfolk",
  detailedDescription: `【角色能力】
每个夜晚，你会得知一名说书人认为你最应该与其交流的玩家。
【角色简介】
- 女祭司可以连续几个夜晚得知同一名玩家，也可以在每个夜晚都得知不同的玩家。
- 她得知的玩家可以是存活玩家，也可以是死亡玩家。
- 她得知的玩家可以是善良玩家，也可以是邪恶玩家。
- 说书人通过自己的判断决定给出女祭司的信息内容，以最大化对女祭司与善良阵营的益处。
【运作方式】
每个夜晚，唤醒女祭司。指向一名玩家。随后让女祭司重新入睡。
【提示标记】
无`,
  night: {
    order: 77,
    target: { count: { min: 0, max: 0 } },
    dialog: (playerSeatId: number) => ({
      wake: `唤醒${playerSeatId + 1}号【女祭司（实验角色）】，指向一名说书人认为最应该与其交流的玩家，随后让其入睡。`,
      instruction: "由说书人判断哪名玩家最值得与其交流。",
      close: "",
    }),
  },
};
