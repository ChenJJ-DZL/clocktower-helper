import type { GamePhase, Seat } from "@/app/data";
import { isSeatGood } from "./seatAlignment";

type TipPhase = GamePhase | "any";

interface TipContext {
  gamePhase: GamePhase;
  seats: Seat[];
  nightCount: number;
  deadThisNight?: number[];
  /**
   * 传入控制器的 isGoodAlignment，若缺省则按角色类型推断善恶
   */
  isGoodAlignment?: (seat: Seat) => boolean;
  /** P2（M-13）：当前唤醒角色 id，用于给出与该角色有关的针对性提示 */
  currentRoleId?: string | null;
}

/** 角色针对性运作提示（仅按 roleId 匹配，避免写死角色中文名） */
const ROLE_TIPS: Record<string, string> = {
  imp: "小恶魔夜晚可选择一名玩家击杀；若选择自己，可由一名存活爪牙继承成为新的小恶魔。",
  poisoner: "投毒者每晚选择一名玩家令其中毒至下个黄昏；可对自己使用以自证清醒。",
  monk: "僧侣每晚保护一名玩家（不可连续两晚保护同一人），被保护者免受恶魔夜间杀害。",
  fortune_teller: "占卜师每夜查验两名玩家；其中若有恶魔会得到「是」，但一名善良玩家会被当作天灾干扰源。",
  washerwoman: "洗衣妇首夜得到两名玩家与一个镇民角色：两人之一是那个角色。",
  librarian: "图书管理员首夜得到两名玩家与一个外来者角色：两人之一是那个角色。",
  investigator: "调查员首夜得到两名玩家与一个爪牙角色：两人之一是那个角色。",
  chef: "厨师首夜得知场上相邻邪恶玩家对的数量。",
  empath: "共情者每夜得知左右存活邻居中有几名邪恶玩家。",
  virgin: "贞洁者首次被镇民提名时，提名者立刻被处决。",
  slayer: "杀手每局一次在白天公开选择一名玩家：若其是恶魔，恶魔死亡。",
  saint: "圣徒若被处决，其阵营落败；需避免被处决。",
  mayor: "镇长在仅剩三人存活且无人被处决时，其阵营获胜。",
  gossip: "造谣者白天声明，若为真则当晚由说书人选择一名玩家死亡。",
  sailor: "水手每晚选择一名玩家（可自己），其中一人醉酒至下个黄昏但不会死亡。",
  innkeeper: "旅店老板每晚让两名玩家互知并免于夜杀，但其中一人醉酒至下个黄昏。",
  exorcist: "驱魔人每晚选择与昨晚不同的一名玩家；若选中恶魔，恶魔得知你是驱魔人且今晚无法唤醒行动。",
  devils_advocate: "魔鬼代言人每晚选择与昨晚不同的一名玩家，他明天白天免于处决死亡。",
  assassin: "刺客每局一次可绕过所有保护在夜间击杀一名玩家。",
  godfather: "教父首夜得知所有在场外来者；若有外来者在白天死亡，当晚可额外击杀一名玩家。",
  zombuul: "僵怖只有在当天白天无人死亡时才会在夜间醒来；首次看似死亡时会假死保留行动。",
  pukka: "普卡首夜即会下毒；每晚被下毒者会在下一夜先死于毒发并解毒。",
  shabaloth: "沙巴洛斯每晚攻击两名玩家，且昨晚被其杀害的一名玩家有概率复活。",
  po: "珀若上一夜跳过不杀人，今晚可最多选择三名玩家击杀。",
  cerenovus: "洗脑师每晚指定一名玩家疯狂扮演某善良角色；未照做则次日可能被处决。",
  vortox: "涡流存活时，所有镇民能力均获取假信息；若今日无人被处决则邪恶获胜。",
  fang_gu: "方古首夜后击杀首个外来者时可跳变转化，自身死亡而原外来者变为邪恶的新方古。",
  no_dashii: "诺-达始终使左右两侧最近的各一名镇民持续中毒。",
  vigormortis: "亡骨魔杀死的爪牙死后仍保留能力，并使其邻座的一名镇民持续中毒。",
  evil_twin: "镜像双子与其善良对立玩家共存时，善良无法以常规方式获胜。",
  witch: "女巫每晚诅咒一名玩家；若被诅咒者次日发起提名则立即死亡（仅剩3人时不生效）。",
  pit_hag: "麻脸巫婆每晚可改变一名玩家的角色；若创造新恶魔则会由说书人裁定当晚无人死亡。",
  demon_info: "首夜恶魔互认阶段：向恶魔展示爪牙身份（无罂粟种植者阻挡时）以及 3 个不在场善良角色作为伪装。",
  minion_info: "首夜爪牙互认阶段：向每名真爪牙展示恶魔座位及其他爪牙队友。",
  legion_mutual_recognition: "军团首夜互认阶段：向每名军团展示全体军团队友，并给出 3 个不在场善良角色作为伪装。",
  good_twin_info: "双子首夜告知阶段：向善良双子展示谁是邪恶双子，并明确双方角色。",
  evil_converted_notice: "邪恶阵营转换告知：通知被转化的玩家其阵营已变为邪恶，避免错判胜利归属。",
  cerenovus_notice: "洗脑告知阶段：向目标玩家展示他明天必须疯狂扮演的角色名，严禁透露洗脑师身份。",
};

interface TipDefinition {
  id: string;
  text: string;
  phases: TipPhase[];
  when?: (ctx: TipContext & DerivedContext) => boolean;
}

interface DerivedContext {
  aliveCore: Seat[];
  aliveGood: Seat[];
  aliveEvil: Seat[];
}

/**
 * 基础提示清单：按阶段挑选，再配合动态提示一起输出
 */
const BASE_TIPS: TipDefinition[] = [
  {
    id: "finger-confirm",
    phases: ["night", "firstNight"],
    text: "夜晚选人指向含糊时，走到目标旁竖直指向头顶，双方点头确认，避免误会。",
  },
  {
    id: "night-walk-random",
    phases: ["night", "firstNight"],
    text: "夜晚刻意多走动、不要只去固定角落，让脚步声难以被猜出是谁被叫醒。",
  },
  {
    id: "move-reminder-tokens",
    phases: ["night", "firstNight"],
    text: "无论是真角色还是伪装者，使用完能力都在魔典中移动对应提示标记，避免被老玩家看出端倪。",
  },
  {
    id: "silent-tap",
    phases: ["night", "firstNight"],
    text: "叫醒玩家时轻拍肩膀或膝盖，不要发声；厚衣服感知弱时改为两次按压。",
  },
  {
    id: "show-ability-text",
    phases: ["night", "firstNight"],
    text: "玩家醒来不知道做什么？指向其角色列表上的能力描述即可，无需多言。",
  },
  {
    id: "grimoire-horizontal",
    phases: ["night", "firstNight"],
    text: "走动时保持魔典水平，从书脊上方或下方握持，防止被偷看或折断。",
  },
  {
    id: "stand-in-circle",
    phases: ["day", "dusk"],
    text: "宣布投票、倒数等重要事项时站在玩家圆圈中央，确保所有人能看见听见。",
  },
  {
    id: "mistake-keep-running",
    phases: ["any"],
    text: "如果犯错，直接说明“我出错了”并继续主持，不要用补偿去平衡，保持节奏。",
  },
  {
    id: "answer-privately",
    phases: ["day", "dusk"],
    text: "角色相关问题尽量私下回答；公开回答时用玩家姓名而非角色名，避免暴露身份。",
  },
  {
    id: "no-pre-night-claims",
    phases: ["setup", "check"],
    text: "首夜前阻止集体爆身份，必要时直接说明或加入地狱藏书员来限制。",
  },
  {
    id: "night-silence",
    phases: ["night", "firstNight"],
    text: "夜晚使用能力时提醒保持沉默，避免每个人都口述行动让邪恶方难以伪装。",
  },
  {
    id: "stay-in-circle",
    phases: ["day"],
    text: "鼓励玩家主要待在座位圈，方便随时提名并促进新老玩家交流。",
  },
  {
    id: "cross-circle-chat",
    phases: ["day"],
    text: "主动鼓励玩家起身与对侧的玩家私聊，让双方阵营都能开展策略。",
  },
  {
    id: "travelers-pace",
    phases: ["day", "dusk"],
    text: "想加快进程时善用旅行者：枪手/官员/屠夫等会让局势更快推进。",
  },
  {
    id: "read-tokens-downtime",
    phases: ["day"],
    text: "白天空闲时翻阅场上角色标记文字，熟悉运作与互动细节，首主持新剧本时尤需如此。",
  },
  {
    id: "close-day-when-ready",
    phases: ["dusk"],
    text: "处决后若夜晚准备就绪可直接让大家闭眼入夜；白天能力要在处决前用完。",
  },
  {
    id: "fun-execution-story",
    phases: ["dusk"],
    text: "处决前可问“你想怎么死？”并简短描述故事，保持有趣但避免不适话题。",
  },
  {
    id: "respect-rules",
    phases: ["any"],
    text: "不要篡改核心规则或随意改动角色数量；公平信息才让推理有意义。",
  },
  {
    id: "let-players-decide",
    phases: ["day", "night", "dusk"],
    text: "玩家的奇怪选择也是策略，不要强迫改动；他们有权坚持自己的判断。",
  },
  {
    id: "handle-toxic",
    phases: ["day", "dusk"],
    text: "发现情绪勒索或冒犯言论时私下劝阻，强调问题在行为而非个人，必要时请其退出本局。",
  },
  {
    id: "avoid-sensitive",
    phases: ["any"],
    text: "避开死亡、性别等敏感话题；若有角色让人不适，提前从剧本列表中移除。",
  },
  {
    id: "shy-player",
    phases: ["day", "dusk"],
    text: "为害羞玩家创造发言窗口，提名时询问是否要发言；让其他人安静聆听。",
  },
  {
    id: "aim-for-final-day",
    phases: ["day", "dusk", "night"],
    text: "尽量把局面带到最后一天，适度给弱势阵营一些运气但不改规则，让高潮由玩家选择决定。",
  },
  {
    id: "support-evil-bluffs",
    phases: ["night", "day"],
    text: "记住邪恶方的伪装并配合演出：假装移动贞洁者等标记，让谎言更可信。",
  },
  {
    id: "announce-win-hype",
    phases: ["gameOver", "dawnReport", "dusk"],
    text: "宣布胜利时稍作停顿，用隆重语气鼓励获胜方尽情欢呼击掌，增强仪式感。",
  },
  {
    id: "allow-creative",
    phases: ["any"],
    text: "允许有趣的创新策略但禁止以游戏外利益或欺凌换取行为，确保乐趣不变味。",
  },
  {
    id: "wake-evil-together",
    phases: ["firstNight"],
    text: "若剧本允许，可尝试首夜同时唤醒恶魔与爪牙再分别指示信息，体验不同节奏。",
  },
  {
    id: "fun-first",
    phases: ["any"],
    text: "所有决定以“让游戏好玩且公平”为准，不要为自己的娱乐牺牲玩家体验。",
  },
];

/**
 * 生成当前阶段的提示，优先输出动态胜负提醒，再附加阶段提示
 */
export function getStorytellerTips(ctx: TipContext): string[] {
  const computeIsGood = (seat: Seat) => {
    if (ctx.isGoodAlignment) return ctx.isGoodAlignment(seat);
    return isSeatGood(seat);
  };

  const aliveCore = ctx.seats.filter(
    (s) => s.role && s.role.type !== "traveler" && !s.isDead
  );
  const aliveGood = aliveCore.filter((s) => computeIsGood(s));
  const aliveEvil = aliveCore.filter((s) => !computeIsGood(s));

  const derived: DerivedContext = { aliveCore, aliveGood, aliveEvil };
  const result: string[] = [];
  const seen = new Set<string>();
  const pushTip = (tip: string) => {
    if (!seen.has(tip)) {
      seen.add(tip);
      result.push(tip);
    }
  };

  // 角色针对性提示（P2 M-13：与当前唤醒角色绑定）
  if (ctx.currentRoleId && ROLE_TIPS[ctx.currentRoleId]) {
    pushTip(ROLE_TIPS[ctx.currentRoleId]);
  }

  // 动态胜负提醒：全员邪恶
  if (aliveCore.length > 0 && aliveGood.length === 0 && aliveEvil.length > 0) {
    pushTip(
      "⚠️ 全部存活玩家为邪恶阵营，恶魔无法再被提名，可考虑直接宣布邪恶获胜。"
    );
  }

  // 动态胜负提醒：四人局末日情形
  if (
    ctx.gamePhase === "dusk" &&
    aliveCore.length === 4 &&
    aliveGood.length > 0 &&
    aliveEvil.length > 0
  ) {
    pushTip(
      "⚠️ 仅剩4名存活时若善良处决的不是恶魔，夜里恶魔可直接收割结束；若僧侣或士兵仍活着则需再判一次。"
    );
  }

  // 选择与阶段匹配的基础提示
  const baseTips = BASE_TIPS.filter((tip) => {
    return (
      tip.phases.includes("any") ||
      tip.phases.includes(ctx.gamePhase) ||
      (ctx.gamePhase === "night" && tip.phases.includes("firstNight")) // 兼容首夜与其他夜晚
    );
  });

  for (const tip of baseTips) {
    if (tip.when && !tip.when({ ...ctx, ...derived })) continue;
    pushTip(tip.text);
    if (result.length >= 6) break; // 控制界面显示量，避免刷屏
  }

  return result;
}
