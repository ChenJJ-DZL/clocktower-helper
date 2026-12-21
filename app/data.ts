// by 拜甘教成员-大长老
// app/data.ts - 血染钟楼 角色数据与类型定义

export type RoleType =
  | "townsfolk"
  | "outsider"
  | "minion"
  | "demon"
  | "traveler"
  | "fabled";

export type GamePhase =
  | "scriptSelection"
  | "setup"
  | "check"
  /**
   * 暮色（官方 Dusk）—— **入夜之前**旅行者（及传奇角色）行动的时刻。
   *
   * ⚠️ 与 `dusk` **不是一回事**：本仓库的 `dusk` 是「白天提名/处决阶段」，
   *    官方的 Dusk 在**夜晚开始时**。为避免撞名，新增独立阶段 `twilight`。
   * 见 `src/utils/travelerDusk.ts`（暮色步骤唯一事实源）。
   */
  | "twilight"
  | "firstNight"
  | "day"
  | "dusk"
  | "night"
  | "dawnReport"
  | "gameOver";

export type WinResult = "good" | "evil" | null;

export type NightActionType =
  | "poison" // 投毒
  | "kill" // 杀人
  | "protect" // 保护
  | "mark" // 标记 (管家)
  | "inspect" // 查验 (占卜师)
  | "inspect_death" // 验尸 (守鸦人)
  | "spy_info" // 间谍信息
  | "kill_or_skip" // 杀人或跳过 (珀)
  | "none"; // 无动作

// NIGHT META: What happens when they wake up?
export interface NightActionMeta {
  script: string; // e.g. "Poisoner, open your eyes..."
  instruction: string; // e.g. "Choose a player to poison."
  targetType: "player" | "character" | "none";
  amount: number; // How many targets? (0, 1, 2...)
  required: boolean; // Must they choose?
  canSelectSelf: boolean;
  canSelectDead: boolean;
  effectType?: "add_status" | "kill" | "protect" | "info" | "none"; // Generic effect tag
  effectValue?: string; // e.g. 'poisoned', 'protected'
  wakesIfDead?: boolean; // NEW: For Zombuul/Bone Collector - allows dead players to wake up
}

// SETUP META: What happens before the game starts?
export interface SetupMeta {
  modifiesBag?: boolean; // e.g. Baron adds Outsiders
  isDrunk?: boolean; // e.g. Drunk (needs a Townsfolk mask)
  isLunatic?: boolean; // e.g. Lunatic (needs a fake Demon mask)
  maskRole?: string; // Optional explicit mask role id (for advanced setups)
}

// DAY META: Active abilities used during the day
export interface DayActionMeta {
  abilityName: string; // e.g. "Slayer Shot"
  usesCount: number | "infinity";
  targetType: "player" | "character" | "none"; // 'character' for choosing a role (e.g. Philosopher)
  effectType: "kill" | "info" | "slayer_check" | "transform_ability"; // 'transform_ability' for Philosopher
  publicActivation?: boolean; // 是否需要公开声明使用能力（所有玩家可见）
}

// PASSIVE META: Triggers that happen automatically
export interface TriggerMeta {
  onNominated?: boolean; // e.g. Virgin (checked during nomination)
  onNightDeath?: boolean; // e.g. Soldier, Monk-protected (checked before applying kill)
  onDayDeath?: boolean; // e.g. Mayor (if execution fails)
  onDeath?: boolean; // e.g. Ravenkeeper (general death trigger)
  onExecution?: boolean; // e.g. Saint (if executed, team loses)
}

/**
 * 角色基础数据接口
 * 重构后：只保留基础定义，所有逻辑行为从 src/roles/ 下的 RoleDefinition 读取
 */
export interface Role {
  id: string;
  name: string;
  type: RoleType; // townsfolk, outsider, minion, demon, traveler

  /**
   * UI隐藏标记：true时不在列表/分配中出现，但可留存于角色库
   */
  hidden?: boolean;

  /**
   * 规则要点摘要（供前端展示简化版说明）
   */
  ruleNotes?: string;

  /**
   * 长文档引用（如官方维基或本地文档路径）
   */
  docRef?: string;

  // 基础信息（用于显示和描述）
  ability?: string;
  image?: string;
  fullDescription?: string; // 完整的角色说明
  // 剧本标记：例如 '暗流涌动'，用于区分不同剧本下的角色集合
  script?: string;

  // 兼容性字段：衔接 legacy 逻辑与 RoleDefinition
  firstNightOrder?: number;
  otherNightOrder?: number;
  firstNight?: any;
  otherNight?: any;
  nightActionType?: string;

  // 以下字段可能仍在使用，暂时保留
  setupMeta?: SetupMeta;
  dayMeta?: DayActionMeta;
  triggerMeta?: TriggerMeta;
}

export interface StatusEffect {
  effect: string;
  duration?: string;
  sourceId?: number | null;
  // 用于需要跨日递减的状态（例如侍臣 3 天 3 夜醉酒）
  remainingDays?: number;
}

/**
 * 说书人提醒标记（Reminder Token）
 * 官方 BotC 的圆形标记，放置在玩家座位上提醒说书人关键状态。
 * 例如："受保护"、"中毒"、"已用能力"、"假身份"、"是恶魔"等。
 */
export interface ReminderToken {
  /** 唯一标识 */
  id: string;
  /** 标记图标（emoji 或文本） */
  icon: string;
  /** 标记名称（显示用） */
  label: string;
  /** 标记颜色类型 */
  color: "red" | "green" | "yellow" | "blue" | "gray";
  /** 可选：来源角色 ID */
  sourceRoleId?: string;
  /** 可选：过期时机（如"至天亮"、"至黄昏"、"永久"） */
  expiresAt?: "dawn" | "dusk" | "permanent";
  /** 创建时间戳 */
  createdAt?: number;
}

/** 预设提醒标记模板 */
export const REMINDER_PRESETS: Omit<ReminderToken, "id" | "createdAt">[] = [
  { icon: "🛡️", label: "受保护", color: "green", expiresAt: "dawn" },
  { icon: "☠️", label: "中毒", color: "red", expiresAt: "dusk" },
  { icon: "🍺", label: "醉酒（临时·至下个黄昏）", color: "yellow", expiresAt: "dusk" },
  { icon: "🥴", label: "醉酒（永久·酒鬼/木偶）", color: "red", expiresAt: "permanent" },
  { icon: "💀", label: "死亡标记", color: "red", expiresAt: "permanent" },
  { icon: "🎭", label: "假身份", color: "blue" },
  { icon: "👁️", label: "是恶魔", color: "red" },
  { icon: "🐺", label: "是爪牙", color: "red" },
  { icon: "✅", label: "已用能力", color: "gray", expiresAt: "permanent" },
  { icon: "❌", label: "能力失效", color: "red" },
  { icon: "🔒", label: "不能投票", color: "yellow" },
  { icon: "📝", label: "自定义", color: "blue" },
];

export interface Seat {
  id: number;
  playerName?: string; // 玩家名字（可选）
  role: Role | null; // REAL logic role (e.g. Drunk)
  /**
   * RESOLVED role used for logic (charadeRole if Drunk, else role).
   */
  effectiveRole?: Role | null;
  /**
   * MASKED role shown to the player (e.g. Soldier when actually Drunk).
   * If undefined, UI should fall back to `role` or legacy `charadeRole`.
   */
  displayRole?: Role | null;
  /**
   * 流放死标记（Round 10b）：true = 该座位死于流放（Exile）而非处决/夜间击杀。
   * ⚠️ 送葬者只认处决死（executedToday），流放死**不得**被送葬者得知
   *    （官方：「对旅行者的流放，不算在内」）。判据：src/utils/exile.ts。
   */
  exiled?: boolean;
  /**
   * Legacy field for Drunk mask before `displayRole` was introduced.
   * Kept for backward compatibility with existing logic.
   */
  charadeRole: Role | null;
  /**
   * 疯子以为自己是哪种恶魔（如 imp, zombuul, pukka, po 等）。
   * 仅当 role.id === "lunatic" 时有值。
   * 疯子会按照此恶魔的夜间行动时序被唤醒，但其击杀不会造成真实死亡。
   */
  apparentDemonRole?: Role | null;
  isDead: boolean;
  /** 死亡日期标注：夜杀写 nightCount（判据 diedAtNight===nightCount）；
   *  处决死走 diedOnDay + executedToday；流放死只写 diedOnDay（不写 executedToday） */
  diedAtNight?: number;
  diedOnDay?: number;
  /**
   * 🌅 本座位**最近一次复活的夜晚号**（nightCount）。
   *
   * 唯一用途：黎明播报「宣布哪些玩家复活了」（官方沙巴洛斯 / 哈迪寂亚）。
   * 写入方：教授 / 沙巴洛斯反刍 / 哈迪寂亚「生」。
   * 判据：`utils/dawnAnnouncement::collectRevivedThisNight`（只认本夜戳，
   * **不能**用永久性的 `statusEffects.resurrected`，否则上一夜的复活会被重复播报）。
   */
  revivedAtNight?: number;
  hasGhostVote?: boolean; // 死者票是否可用
  isEvilConverted?: boolean; // 通过灵言师等效果被转为邪恶
  isGoodConverted?: boolean; // 特殊效果被转为善良（如舞蛇人命中恶魔）
  isDrunk: boolean;
  isPoisoned: boolean;
  isProtected: boolean;
  protectedBy: number | null; // 记录保护者的ID
  isRedHerring: boolean;
  isFortuneTellerRedHerring: boolean; // 占卜师的红罗刹：一名镇民玩家始终被占卜师视为邪恶
  isGoodTwin?: boolean; // 镜像双子的对立善良双子标记（参考红罗刹逻辑，可由说书人指定）
  isSentenced: boolean;
  masterId: number | null;
  hasUsedSlayerAbility: boolean; // Legacy field, kept for backward compatibility
  hasUsedDayAbility?: boolean; // Track usage of dayMeta abilities (e.g. Slayer shot)
  dayAbilityResult?: any; // 保存白天技能执行结果（如博学者两条信息/猎手射击记录等）
  hasUsedVirginAbility: boolean;
  hasBeenNominated?: boolean; // 处女是否已被提名过（无论是否触发处决）
  isDemonSuccessor: boolean;
  hasAbilityEvenDead: boolean; // 亡骨魔杀死的爪牙：死亡但保留能力
  isMad?: boolean; // 新增：是否处于疯狂状态（例如洗脑师、鹰身女妖效果）
  cerenovusMadnessRole?: string; // 洗脑师要求疯狂扮演的角色名称
  /**
   * 今日是否已完成「畸形秀演员疯狂仲裁」（说书人独立裁定）。
   * 与 cerenovusTarget.checkedToday 同构，用于白天→黄昏门禁
   * （见 `src/utils/mutantGate.ts`）；每日推进时复位（useGameFlow.enterDayPhase）。
   */
  mutantMadnessCheckedToday?: boolean;
  statusDetails: string[];
  statuses?: StatusEffect[];
  statusEffects?: any[]; // 新引擎状态效果数组（poisoned/protected/drunk 等，与 statuses 互补）
  voteCount?: number;
  isCandidate?: boolean;
  grandchildId: number | null; // 记录哪个玩家是"祖母的孙子"（仅当该玩家是祖母时使用）
  isGrandchild: boolean; // 标记该玩家是否是"祖母的孙子"
  isFirstDeathForZombuul?: boolean; // 僵怖首次死亡标记（首次死亡后仍可发动技能，第二次被处决才真正死亡）
  isZombuulTrulyDead?: boolean; // 僵怖真正死亡标记（第二次被处决后）
  zombuulLives?: number; // 僵怖剩余可“假死”次数（默认1）
  /**
   * 今日是否死于处决（供送葬者/其他依赖处决信息的角色读取）。
   * 由处决流程在 killPlayer(source="execution") 时设置，次日黎明重置。
   */
  executedToday?: boolean;
  /**
   * 处决时刻的角色名快照（处决后角色可能因红唇女郎等发生变化，
   * 送葬者应得知处决当时的角色而非当前角色）。
   */
  executedRoleSnapshot?: string;
}

export interface LogEntry {
  day: number;
  phase: string;
  message: string;
  /** 供间谍魔典等展示层使用的结构化摘要（与控制台显示的完整描述保持一致） */
  summary?: string;
  /** 复盘排序用的时间戳（可选，旧日志没有该字段时按 phase 分组） */
  ts?: number;
  /** 复盘排序用的全局序号（可选，保证同毫秒内日志顺序稳定） */
  seq?: number;
}

// 工具函数
export const formatTime = (date: Date) => {
  return date
    .toLocaleString("zh-CN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })
    .replace(/\//g, "-");
};

// 动态计算圆桌坐标
export function getSeatPosition(index: number, total: number) {
  const angle = (index / total) * 2 * Math.PI - Math.PI / 2;
  const radius = 38;
  const x = 50 + radius * Math.cos(angle);
  const y = 50 + radius * Math.sin(angle);
  return { x: x.toFixed(2), y: y.toFixed(2) };
}

// ======================================================================
//  剧本数据结构
// ======================================================================
export interface Script {
  id: string;
  name: string;
  difficulty: string;
  description: string;
  recommendedPlayers?: string; // 官方建议人数，如 "7-15人" 或 "5-8人"
  minPlayers?: number; // 剧本支持/建议最少人数
  maxPlayers?: number; // 剧本支持/建议最大人数与默认座位数
  isCustom?: boolean; // 是否是自定义/导入的剧本
  roleIds?: string[]; // 剧本包含的角色 ID 列表
  /**
   * ⭐ 2026-09-22 新增：**剧本级特殊规则**（原先数据模型没有承载位，
   *   导致部分剧本在简介里承诺的机制**无处声明、从未实现**）。
   *   判据唯一事实源：`src/utils/scriptSpecialRules.ts`（禁止在调用点硬编码）。
   */
  specialRules?: {
    /** 恶魔不会在夜晚攻击（其夜间能力不造成死亡；非死亡效果照常） */
    demonCannotKill?: boolean;
    /** 进入第 (N+1) 个夜晚时（= 第 N 个白天结束）若恶魔存活 ⇒ 邪恶自动获胜 */
    evilAutoWinOnEnteringNight?: number;
  };
  /**
   * ⭐ 2026-10-12 缺口补齐 G1：本局生效的**传奇角色（fabled）** id 列表。
   *   官方设计：fabled 不占座位、作为全局规则生效、不计入邪恶获胜阈值。
   *   修复前 CustomScriptBuilderModal 勾选后**三个调用点均未传出**
   *   （onSave/onStartDirectly 只收 name+roleIds）⇒ 勾选静默丢失。
   *   契约由 fabled_ids_persistence.test.ts 锁定。
   */
  fabledIds?: string[];
}

// 剧本列表
export const scripts: Script[] = [
  {
    id: "trouble_brewing",
    name: "暗流涌动",
    difficulty: "初学者",
    recommendedPlayers: "7-15人",
    minPlayers: 7,
    maxPlayers: 15,
    description:
      "在《暗流涌动》中，每种要素都会略有涉及。一些角色会被动地获取信息，一些角色则需要通过行动来得知谁是谁，而一些角色则单纯只是想诱使恶魔攻击他们。善良与邪恶双方都可以适时做出牺牲以占据上风。 《暗流涌动》是一场对恶魔长驱直入的狩猎，然而邪恶方也有一连串混淆信息的卑鄙把戏。所以如果善良玩家想要求得生存，最好先质疑自己原本的认知。 难度：初学者。推荐给那些初学《染》和这类社交推理游戏的玩家及说书人。 当你",
    roleIds: [
      "washerwoman",
      "librarian",
      "investigator",
      "chef",
      "empath",
      "fortune_teller",
      "undertaker",
      "monk",
      "ravenkeeper",
      "virgin",
      "slayer",
      "soldier",
      "mayor",
      "butler",
      "drunk",
      "recluse",
      "saint",
      "poisoner",
      "spy",
      "scarlet_woman",
      "baron",
      "imp",
    ],
  },
  {
    id: "bad_moon_rising",
    name: "黯月初升",
    difficulty: "中等",
    recommendedPlayers: "7-15人",
    minPlayers: 7,
    maxPlayers: 15,
    description: "",
    roleIds: [
      "grandmother",
      "sailor",
      "chambermaid",
      "exorcist",
      "innkeeper",
      "gambler",
      "gossip",
      "courtier",
      "professor",
      "minstrel",
      "tea_lady",
      "pacifist",
      "fool",
      "tinker",
      "moonchild",
      "goon",
      "lunatic",
      "godfather",
      "devils_advocate",
      "assassin",
      "mastermind",
      "zombuul",
      "pukka",
      "shabaloth",
      "po",
    ],
  },
  {
    id: "sects_and_violets",
    name: "梦殒春宵",
    difficulty: "中等",
    recommendedPlayers: "7-15人",
    minPlayers: 7,
    maxPlayers: 15,
    description: "",
    roleIds: [
      "clockmaker",
      "dreamer",
      "snake_charmer",
      "mathematician",
      "flowergirl",
      "town_crier",
      "oracle",
      "savant",
      "seamstress",
      "philosopher",
      "artist",
      "juggler",
      "sage",
      "mutant",
      "sweetheart",
      "barber",
      "klutz",
      "evil_twin",
      "witch",
      "cerenovus",
      "pit_hag",
      "fang_gu",
      "vigormortis",
      "no_dashii",
      "vortox",
    ],
  },
  {
    id: "whispering_secrets",
    name: "窃窃私语",
    difficulty: "中等",
    recommendedPlayers: "7-10人",
    minPlayers: 7,
    maxPlayers: 10,
    description:
      "窃窃私语是汀西维尔模式的中型剧本，适合7-10人游戏。这个剧本以信息传播、谣言和秘密为核心主题，大量角色的能力都与信息交换、秘密获取、谣言验证相关。善良阵营能够通过各种方式获得信息，但这些信息可能经过了多次传递，存在被篡改的可能。邪恶阵营则可以通过散布虚假信息来误导善良阵营。这个剧本非常考验玩家的沟通能力和信息辨别能力，需要玩家通过多个信息源的交叉验证来判断真相。适合有一定游戏经验的玩家体验。",
    roleIds: [
      "chambermaid",
      "gossip",
      "oracle",
      "mathematician",
      "artist",
      "flowergirl",
      "innkeeper",
      "fool",
      "saint",
      "recluse",
      "politician",
      "spy",
      "witch",
      "assassin",
      "devils_advocate",
      "vortox",
      "po",
      "zombuul",
      "plague_doctor",
    ],
  },
  {
    id: "tomb_of_the_unknown",
    name: "无名之墓",
    difficulty: "中等偏难",
    recommendedPlayers: "7-12人",
    minPlayers: 7,
    maxPlayers: 12,
    description:
      "无名之墓是一个围绕死亡和亡灵主题设计的官方剧本，包含大量与死亡信息、身份伪装、死后能力相关的角色。这个剧本的核心乐趣在于信息的不确定性，许多角色的能力都会干扰或伪造死亡信息，使得善良阵营很难通过常规的死亡信息来判断角色身份。恶魔和爪牙拥有强大的伪装和误导能力，而善良阵营则需要通过缜密的逻辑推理和信息整合来辨别真相。适合有一定游戏经验、熟悉基础规则的玩家体验。",
    roleIds: [
      "undertaker",
      "gambler",
      "savant",
      "gossip",
      "artist",
      "juggler",
      "clockmaker",
      "oracle",
      "sailor",
      "farmer",
      "fool",
      "scapegoat",
      "drunk",
      "mutant",
      "baron",
      "poisoner",
      "assassin",
      "shabaloth",
      "zombuul",
    ],
  },
  {
    id: "high_pleasure",
    name: "无上愉悦",
    difficulty: "简单",
    recommendedPlayers: "5-8人",
    minPlayers: 5,
    maxPlayers: 8,
    description:
      "无上愉悦是汀西维尔模式的小型剧本，专为5-8人的小规模游戏设计。2026-12-10 W0-4 起收敛为官方《No Greater Joy》11 角色 Teensyville 精简短局：钟表匠、调查员、共情者、侍女、艺术家、贤者、酒鬼、呆瓜、红唇女郎、男爵、小恶魔。角色能力直观，没有过于复杂的机制和误导性信息，非常适合新手玩家入门。",
    roleIds: [
      "clockmaker",
      "investigator",
      "empath",
      "chambermaid",
      "artist",
      "sage",
      "drunk",
      "klutz",
      "scarlet_woman",
      "baron",
      "imp",
    ],
  },
  {
    id: "haunted_manor",
    name: "凶宅魅影",
    difficulty: "困难",
    recommendedPlayers: "7-15人",
    minPlayers: 7,
    maxPlayers: 15,
    description:
      "凶宅魅影是官方剧本中难度最高的剧本之一，以幻觉、记忆篡改、信息迷惑为核心主题。几乎所有角色的能力都带有欺骗性或误导性，善良阵营获得的大部分信息都可能是错误的或被篡改的。恶魔拥有极为强大的干扰能力，能够伪造各种信息，甚至改变游戏规则。这个剧本极度考验玩家的逻辑推理能力和心理素质，需要玩家在大量虚假信息中找到唯一的真相。仅推荐经验非常丰富的玩家群体体验。",
    roleIds: [
      "balloonist",
      "mathematician",
      "clockmaker",
      "seamstress",
      "juggler",
      "philosopher",
      "artist",
      "town_crier",
      "courtier",
      "choir_boy",
      "mutant",
      "barber",
      "fool",
      "saint",
      "witch",
      "godfather",
      "assassin",
      "devils_advocate",
      "no_dashii",
      "fang_gu",
      "pukka",
    ],
  },
  {
    id: "garden_of_dreams",
    name: "游园惊梦",
    difficulty: "中等",
    recommendedPlayers: "7-12人",
    minPlayers: 7,
    maxPlayers: 12,
    description:
      "《游园惊梦》将是对纯粹的逻辑思维的一场巨大挑战。每个善良角色，甚至是外来者，都会获得一些信息。恶魔不会在夜晚攻击，但是会在固定的天数后自动获胜。悠闲的节奏给了玩家足够的时间来拼凑线索的拼图，但诡异的逻辑和违反直觉的信息意味着，善良玩家必须合作起来思考，否则等待他们的只有灭亡。适合头脑冷静的逻辑型玩家。",
    roleIds: [
      "clockmaker",
      "dreamer",
      "mathematician",
      "flowergirl",
      "oracle",
      "savant",
      "seamstress",
      "artist",
      "sage",
      "mutant",
      "sweetheart",
      "barber",
      "klutz",
      "witch",
      "cerenovus",
      "pit_hag",
      "fang_gu",
      "vigormortis",
      "no_dashii",
      "vortox",
    ],
    /**
     * ⭐ 剧本级特殊规则（2026-09-22 新增，此前数据模型无承载位 ⇒ 从未实现）
     *
     * 官方中文 wiki（`json/play/游园惊梦.json` 的 `url`，页面 oldid=3175）
     *   简介逐字：「……**恶魔不会在夜晚攻击，但是会在固定的天数后自动获胜**。……」
     *
     * ⚠️ 该 wiki 页面**只有简介，没有规则细节** —— 「固定的天数」官方未给数字。
     * ⇒ **天数与判定时点由用户裁定（2026-09-22）**：
     *    · 天数 **可配置**，默认 **3**；
     *    · 判定时点 = **第 3 个黄昏结束 / 进入第 4 个夜晚时**，若恶魔仍存活 ⇒ 邪恶获胜。
     * ⇒ 改天数只需改这里的数字（判据唯一事实源：`src/utils/scriptSpecialRules.ts`，
     *    测试用注入值，不写死）。
     */
    specialRules: {
      demonCannotKill: true,
      evilAutoWinOnEnteringNight: 3,
    },
  },
  {
    id: "poppyganda",
    name: "罂粟花开",
    difficulty: "非官方",
    recommendedPlayers: "7-15人",
    minPlayers: 7,
    maxPlayers: 15,
    isCustom: true,
    description:
      "《罂粟花开》(Poppyganda) 是由 Dan 创作的经典热门非官方剧本。以罂粟种植者带来的爪牙与恶魔互不相识机制为核心，融合洗脑师的疯狂、提线木偶的邻座欺瞒、军团的全员投票与镜像双子的对立博弈。善良与邪恶双方都需要在真假难辨的混乱中精准推理破局。适合熟悉高阶机制的进阶玩家与说书人。",
    roleIds: [
      // 镇民 (13)
      "librarian",
      "chef",
      "bounty_hunter",
      "pixie",
      "fortune_teller",
      "monk",
      "oracle",
      "town_crier",
      "juggler",
      "savant",
      "farmer",
      "mayor",
      "poppy_grower",
      // 外来者 (4)
      "drunk",
      "lunatic",
      "mutant",
      "snitch",
      // 爪牙 (4)
      "cerenovus",
      "evil_twin",
      "baron",
      "marionette",
      // 恶魔 (3)
      "imp",
      "vortox",
      "legion",
    ],
  },
];

// ======================================================================
//  角色数据 - 22个角色 (Trouble Brewing)
// 数据驱动元数据：见 src/data/rolesData.json
// 下方仍保留完整描述与旧字段，后续可逐步迁移。
// ======================================================================
export const roles: Role[] = [
  // ========== 镇民 (Townsfolk) - 13个 ==========
  {
    id: "washerwoman",
    name: "洗衣妇",
    type: "townsfolk",
    ability: "首夜得知一名村民的具体身份。",
    fullDescription:
      "在你的首个夜晚,你会得知两名玩家和一个角色:这两名玩家之一是该角色。",
    script: "暗流涌动", // 暗流涌动角色
  },
  {
    id: "librarian",
    name: "图书管理员",
    type: "townsfolk",
    ability: "首夜得知一名外来者的具体身份。",
    fullDescription:
      "在你的首个夜晚,你会得知两名玩家和一个外来者角色:这两名玩家之一是该角色(或者你会得知没有外来者在场)。",
    script: "暗流涌动", // 暗流涌动角色
  },
  {
    id: "investigator",
    name: "调查员",
    type: "townsfolk",
    ability: "首夜得知一名爪牙的具体身份。",
    fullDescription:
      "在你的首个夜晚,你会得知两名玩家和一个爪牙角色:这两名玩家之一是该角色(或者你会得知没有爪牙在场)。",
    script: "暗流涌动", // 暗流涌动角色
  },
  {
    id: "chef",
    name: "厨师",
    type: "townsfolk",
    ability: "首夜得知有多少对邪恶玩家相邻。",
    fullDescription: "在你的首个夜晚,你会得知场上相邻的邪恶玩家有多少对。",
    script: "暗流涌动", // 暗流涌动角色
  },
  {
    id: "empath",
    name: "共情者",
    type: "townsfolk",
    ability: "每晚得知存活邻居中邪恶玩家的数量。",
    fullDescription:
      "每个夜晚,你会得知与你邻近的两名存活的玩家中邪恶玩家的数量。",
    script: "暗流涌动", // 暗流涌动角色
  },
  {
    id: "fortune_teller",
    name: "占卜师",
    type: "townsfolk",
    ability: "每晚选择2名玩家，得知其中是否有恶魔（天敌干扰项会被视为恶魔）。",
    fullDescription:
      "每个夜晚,你要选择两名玩家:你会得知他们之中是否有恶魔,会有一名镇民玩家始终被你的能力视为邪恶。",
    script: "暗流涌动", // 暗流涌动角色
  },
  {
    id: "undertaker",
    name: "送葬者",
    type: "townsfolk",
    ability: "非首夜得知今天被处决并死亡的玩家角色。",
    fullDescription: "每个夜晚,你会得知今天白天死于处决的玩家角色。",
    script: "暗流涌动", // 暗流涌动角色
  },
  {
    id: "monk",
    name: "僧侣",
    type: "townsfolk",
    ability: "非首夜保护一名玩家，防止恶魔杀害。",
    fullDescription: "每个夜晚,你要选择除你以外一名玩家:恶魔的能力对他们无效。",
    script: "暗流涌动", // 暗流涌动角色
  },
  {
    id: "ravenkeeper",
    name: "守鸦人",
    type: "townsfolk",
    ability: "夜晚死亡时唤醒，选择一名玩家，得知其真实角色。",
    fullDescription:
      "如果你在夜晚死亡,你会被唤醒,之后你要选择一名玩家:你会得知他的角色。",
    script: "暗流涌动", // 暗流涌动角色
  },
  {
    id: "virgin",
    name: "贞洁者",
    type: "townsfolk",
    ability: "首次被镇民提名的瞬间，提名者被处决。（无夜晚行动）",
    fullDescription: "当你首次被提名时,如果提名你的玩家是镇民,他立刻被处决。",
    script: "暗流涌动", // 暗流涌动角色
  },
  {
    id: "slayer",
    name: "猎手",
    type: "townsfolk",
    ability: "白天可指定一名玩家，若为恶魔，恶魔死。",
    fullDescription:
      "每局游戏一次,你可以在白天公开选择一名玩家:如果他是恶魔,他死亡。",
    script: "暗流涌动", // 暗流涌动角色
  },
  {
    id: "soldier",
    name: "士兵",
    type: "townsfolk",
    ability: "被恶魔攻击时不会死亡。（无夜晚行动）",
    fullDescription: "恶魔的负面能力对你无效。",
    script: "暗流涌动", // 暗流涌动角色
  },
  {
    id: "mayor",
    name: "镇长",
    type: "townsfolk",
    ability: "若仅剩3人且无人被处决，好人获胜。（无夜晚行动）",
    fullDescription:
      "如果只有三名玩家存活且白天没有人能被处决,你会被选为镇长. 如果你在夜晚即将死亡,可能会有一名其他玩家代替你死亡。",
    script: "暗流涌动", // 暗流涌动角色
  },
  {
    id: "astrologer",
    name: "星象师",
    type: "townsfolk",

    ability:
      "【扩展镇民】每个夜晚*，你要选择一名玩家：你会得知一个其所没有的善良角色。每局游戏限一次，你可以选择不使用能力。",
    fullDescription:
      "每个夜晚*,你要选择一名玩家:你会得知一个其所没有的善良角色。每局游戏限一次,你可以选择不使用能力。",
    script: "暗流涌动",
    docRef: "blood_clocktower_所有镇民.json#星象师",
  },
  {
    id: "saint_townsfolk",
    name: "圣徒",
    type: "townsfolk",

    ability: "【扩展镇民】如果你因被提名而死亡，游戏结束且善良阵营获胜。",
    fullDescription: "如果你因被提名而死亡,游戏结束且善良阵营获胜。",
    script: "暗流涌动",
    docRef: "blood_clocktower_所有镇民.json#圣徒",
  },
  {
    id: "bard",
    name: "吟游诗人",
    type: "townsfolk",

    ability:
      "【扩展镇民】你的能力只有在没有吟游诗人在场时才能生效。每个夜晚*，你的一名存活的邻座玩家不会死亡。",
    fullDescription:
      "你的能力只有在没有吟游诗人在场时才能生效。每个夜晚*,你的一名存活的邻座玩家不会死亡。",
    script: "暗流涌动",
    docRef: "blood_clocktower_所有镇民.json#吟游诗人",
  },
  {
    id: "miner",
    name: "矿工",
    type: "townsfolk",

    ability:
      "【扩展镇民】每个夜晚*，你要选择一名玩家：你会被唤醒并得知他的角色，如果他是酒鬼、投毒者或恶魔，你也会醉酒。",
    fullDescription:
      "每个夜晚*,你要选择一名玩家:你会被唤醒并得知他的角色,如果他是酒鬼、投毒者或恶魔,你也会醉酒。",
    script: "暗流涌动",
    docRef: "blood_clocktower_所有镇民.json#矿工",
  },
  {
    id: "professor_female",
    name: "教授（女）",
    type: "townsfolk",

    ability:
      "【扩展镇民】每局游戏限一次，你可以在夜晚选择一名已死亡的善良玩家：他立刻复活。",
    fullDescription:
      "每局游戏限一次,你可以在夜晚选择一名已死亡的善良玩家:他立刻复活。",
    script: "暗流涌动",
    docRef: "blood_clocktower_所有镇民.json#教授（女）",
  },
  {
    id: "monk_female",
    name: "僧侣（女）",
    type: "townsfolk",

    ability:
      "【扩展镇民】每个夜晚*，你要选择除你以外的一名玩家：当晚恶魔的负面能力对他无效。",
    fullDescription:
      "每个夜晚*,你要选择除你以外的一名玩家:当晚恶魔的负面能力对他无效。",
    script: "暗流涌动",
    docRef: "blood_clocktower_所有镇民.json#僧侣（女）",
  },
  // ========== 外来者 (Outsider) - 4个 ==========
  {
    id: "butler",
    name: "管家",
    type: "outsider",
    ability: "每晚选择一名主人，必须投票给主人。",
    fullDescription:
      "每个夜晚,你要选择除你以外的一名玩家:白天,只有他投票时你才能投票。",
    script: "暗流涌动", // 暗流涌动角色
  },
  {
    id: "qutler",
    name: "Q宝",
    type: "outsider",
    ability: "每晚选择一名主人，白天主人投票时你才能投票。",
    fullDescription:
      "每个夜晚,你要选择除你以外的一名玩家:明天白天,只有他投票时你才能投票。",
    script: "暗流涌动", // 官方角色（按牛涌动/暗流涌动卡牌版）
  },
  {
    id: "drunk",
    name: "酒鬼",
    type: "outsider",
    ability: "误以为自己是镇民，实际是酒鬼。（首夜与其他夜晚行动）",
    fullDescription: "你不知道你是酒鬼,你以为你是一个镇民角色,但其实你不是。",
    script: "暗流涌动", // 暗流涌动角色
  },
  {
    id: "recluse",
    name: "陌客",
    type: "outsider",
    ability: "判定阵营时可能被视为邪恶/爪牙/恶魔。（无夜晚行动）",
    fullDescription:
      "你可能会被当作邪恶阵营、爪牙角色或恶魔角色,即使你已死亡。",
    script: "暗流涌动", // 暗流涌动角色
  },
  {
    id: "saint",
    name: "圣徒",
    type: "outsider",
    ability: "若死于处决，邪恶方立即获胜。（无夜晚行动）",
    fullDescription: "如果你死于处决,你的阵营立即失败。",
    script: "暗流涌动", // 暗流涌动角色
  },
  {
    id: "scapegoat",
    name: "替罪羊",
    type: "outsider",
    ability:
      "被处决时，说书人可以选择另一名玩家代替替罪羊死亡；替罪羊本身不死亡。（官方剧本：无名之墓）",
    fullDescription:
      "当替罪羊被处决时,说书人可以选择另一名玩家代替替罪羊死亡。替罪羊本身不会死亡。",
    script: "无名之墓", // 官方剧本角色（新引擎已实现 scapegoat.ability.ts）
  },
  // ========== 爪牙 (Minion) - 4个 ==========
  {
    id: "poisoner",
    name: "投毒者",
    type: "minion",
    ability: "每晚选一名玩家中毒，中毒者获得错误信息。",
    fullDescription: "每个夜晚, 你要选择一名玩家, 他在当晚和明天白天中毒。",
    script: "暗流涌动", // 暗流涌动角色
  },
  {
    id: "spy",
    name: "间谍",
    type: "minion",
    ability: "每晚查看魔典（所有真实身份）和完整行动日志。",
    fullDescription:
      "每个夜晚, 你能查看剧本. 你可能会被当作其他阵营、镇民角色或外来者角色, 即使你已死亡。",
    script: "暗流涌动", // 暗流涌动角色
  },
  {
    id: "scarlet_woman",
    name: "红唇女郎",
    type: "minion",
    ability: "若恶魔死时活人>=5，她变恶魔。（无夜晚行动）",
    fullDescription:
      "如果大于等于五名玩家存活时(说书人不计算在内)恶魔死亡, 你变成新的恶魔。",
    script: "暗流涌动", // 暗流涌动角色
  },
  {
    id: "baron",
    name: "男爵",
    type: "minion",
    ability: "Setup阶段增加2个外来者替换镇民。（仅首夜行动）",
    fullDescription: "场上有额外的外来者在场. [+2 外来者]",
    script: "暗流涌动", // 暗流涌动角色
  },
  // ========== 恶魔 (Demon) - 1个 ==========
  {
    id: "imp",
    name: "小恶魔",
    type: "demon",
    ability: "首夜得知爪牙，非首夜选人杀害。",
    fullDescription:
      "每个夜晚, 你要选择一名玩家:他死亡。如果你以这种方式自杀死一名爪牙会变成小恶魔。",
    script: "暗流涌动", // 暗流涌动角色
  },
  // ======================================================================
  //  角色数据 - 黯月初升 (Bad Moon Rising)
  // ======================================================================

  // ========== 镇民 (Townsfolk) - 12个 ==========
  {
    id: "grandmother",
    name: "祖母",
    type: "townsfolk",
    ability: "首夜得知一名善良玩家和他的角色。若恶魔杀死了他，你也会死亡。",
    fullDescription:
      "在你的首个夜晚,你会得知一名善良玩家和他的角色。如果恶魔杀死了他,你也会死亡。",
    script: "黯月初升",
  },
  {
    id: "sailor",
    name: "水手",
    type: "townsfolk",
    ability:
      "每晚选择一名存活的玩家：你或他之一会醉酒直到下个黄昏。你不会死亡。",
    fullDescription:
      "每个夜晚,你要选择一名存活的玩家:你或他之一会醉酒直到下个黄昏。你不会死亡。",
    script: "黯月初升",
  },
  {
    id: "chambermaid",
    name: "侍女",
    type: "townsfolk",
    ability:
      "每晚选择除你以外的两名存活的玩家：你会得知他们中有几人在当晚因其自身能力而被唤醒。",
    fullDescription:
      "每个夜晚,你要选择除你以外的两名存活的玩家:你会得知他们中有几人在当晚因其自身能力而被唤醒。",
    script: "黯月初升",
  },
  {
    id: "exorcist",
    name: "驱魔人",
    type: "townsfolk",
    ability:
      "每晚选择一名玩家(与上个夜晚不同)：如果你选中了恶魔，他会得知你是驱魔人，但他当晚不会因其自身能力而被唤醒。",
    fullDescription:
      "每个夜晚*,你要选择一名玩家(与上个夜晚不同):如果你选中了恶魔,他会得知你是驱魔人,但他当晚不会因其自身能力而被唤醒。",
    script: "黯月初升",
  },
  {
    id: "innkeeper",
    name: "旅店老板",
    type: "townsfolk",
    ability: "每晚选择两名玩家：他们当晚不会死亡，但其中一人会醉酒到下个黄昏。",
    fullDescription:
      "每个夜晚*,你要选择两名玩家:他们当晚不会死亡,但其中一人会醉酒到下个黄昏。",
    script: "黯月初升",
  },
  {
    id: "gambler",
    name: "赌徒",
    type: "townsfolk",
    ability: "每晚选择一名玩家并猜测他的角色：如果你猜错了，你会死亡。",
    fullDescription:
      "每个夜晚*,你要选择一名玩家并猜测他的角色:如果你猜错了,你会死亡。",
    script: "黯月初升",
  },
  {
    id: "gossip",
    name: "造谣者",
    type: "townsfolk",
    ability:
      "每个白天，你可以公开发表一个声明。如果该声明正确，在当晚会有一名玩家死亡。（无夜晚行动）",
    fullDescription:
      "每个白天,你可以公开发表一个声明。如果该声明正确,在当晚会有一名玩家死亡。",
    script: "黯月初升",
  },
  {
    id: "courtier",
    name: "侍臣",
    type: "townsfolk",
    ability:
      "每局游戏限一次，在夜晚时，你可以选择一个角色：如果该角色在场，该角色之一从当晚开始醉酒三天三夜。",
    fullDescription:
      "每局游戏限一次,在夜晚时,你可以选择一个角色:如果该角色在场,该角色之一从当晚开始醉酒三天三夜。",
    script: "黯月初升",
  },
  {
    id: "professor",
    name: "教授",
    type: "townsfolk",
    ability:
      "每局游戏限一次，在夜晚时，你可以选择一名死亡的玩家；如果他是镇民，你会将他起死回生。",
    fullDescription:
      "每局游戏限一次,在夜晚时*,你可以选择一名死亡的玩家;如果他是镇民,你会将他起死回生。",
    script: "黯月初升",
  },
  {
    id: "minstrel",
    name: "吟游诗人",
    type: "townsfolk",
    ability:
      "当一名爪牙死于处决时，除了你和旅行者以外的所有其他玩家醉酒直到明天黄昏。（无夜晚行动）",
    fullDescription:
      "当一名爪牙死于处决时,除了你和旅行者以外的所有其他玩家醉酒直到明天黄昏。",
    script: "黯月初升",
  },
  {
    id: "tea_lady",
    name: "茶艺师",
    type: "townsfolk",
    ability: "如果与你邻近的两名存活的玩家是善良的，他们不会死亡。",
    fullDescription: "如果与你邻近的两名存活的玩家是善良的，他们不会死亡。",
    script: "黯月初升",
  },
  {
    id: "pacifist",
    name: "和平主义者",
    type: "townsfolk",
    ability: "被处决的善良玩家可能不会死亡。",
    fullDescription: "被处决的善良玩家可能不会死亡。",
    script: "黯月初升",
  },
  {
    id: "fool",
    name: "弄臣",
    type: "townsfolk",
    ability: "当你首次将要死亡时，你不会死亡。",
    fullDescription: "当你首次将要死亡时,你不会死亡。",
    script: "黯月初升",
  },
  // ========== 外来者 (Outsider) - 4个 ==========
  {
    id: "tinker",
    name: "修补匠",
    type: "outsider",
    ability: "你可能会在任何时候死亡，即使没有玩家选择你。",
    fullDescription: "你可能会在任何时候死亡,即使没有玩家选择你。",
    script: "黯月初升",
  },
  {
    id: "moonchild",
    name: "月之子",
    type: "outsider",
    ability:
      "当你得知你死亡时，你要公开选择一名存活的玩家。如果他是善良的，在当晚他会死亡。",
    fullDescription:
      "当你得知你死亡时,你要公开选择一名存活的玩家。如果他是善良的,在当晚他会死亡。",
    script: "黯月初升",
  },
  {
    id: "goon",
    name: "莽夫",
    type: "outsider",
    ability:
      "每个夜晚，首个使用其自身能力选择了你的玩家会醉酒直到下个黄昏。你会转变为他的阵营。",
    fullDescription:
      "每个夜晚,首个使用其自身能力选择了你的玩家会醉酒直到下个黄昏。你会转变为他的阵营。",
    script: "黯月初升",
  },
  {
    id: "lunatic",
    name: "疯子",
    type: "outsider",
    ability:
      "你以为你是一个恶魔，但其实你不是。恶魔知道你是疯子以及你在每个夜晚选择了哪些玩家。",
    fullDescription:
      "你以为你是一个恶魔,但其实你不是。恶魔知道你是疯子以及你在每个夜晚选择了哪些玩家。",
    script: "黯月初升",
  },
  // ========== 爪牙 (Minion) - 4个 ==========
  {
    id: "godfather",
    name: "教父",
    type: "minion",
    ability:
      "首夜得知有哪些外来者角色在场。如果有外来者在白天死亡，你会在当晚被唤醒并且你要选择一名玩家：他死亡。[-1或+1外来者]",
    fullDescription:
      "在你的首个夜晚,你会得知有哪些外来者角色在场。如果有外来者在白天死亡,你会在当晚被唤醒并且你要选择一名玩家:他死亡。[-1或+1外来者]",
    script: "黯月初升",
  },
  {
    id: "devils_advocate",
    name: "魔鬼代言人",
    type: "minion",
    ability:
      "每晚选择一名存活的玩家(与上个夜晚不同)：如果明天白天他被处决，他不会死亡。",
    fullDescription:
      "每个夜晚,你要选择一名存活的玩家(与上个夜晚不同);如果明天白天他被处决,他不会死亡。",
    script: "黯月初升",
  },
  {
    id: "assassin",
    name: "刺客",
    type: "minion",
    ability:
      "每局游戏限一次，在夜晚时，你可以选择一名玩家：他死亡，即使因为任何原因让他不会死亡。",
    fullDescription:
      "每局游戏限一次,在夜晚时*,你可以选择一名玩家:他死亡,即使因为任何原因让他不会死亡。",
    script: "黯月初升",
  },
  {
    id: "mastermind",
    name: "主谋",
    type: "minion",
    ability:
      "如果恶魔死于处决而因此导致游戏结束时，再额外进行一个夜晚和一个白天。在那个白天如果有玩家被处决，他的阵营落败。",
    fullDescription:
      "如果恶魔死于处决而因此导致游戏结束时,再额外进行一个夜晚和一个白天。在那个白天如果有玩家被处决,他的阵营落败。",
    script: "黯月初升",
  },
  // ========== 恶魔 (Demon) - 4个 ==========
  {
    id: "zombuul",
    name: "僵怖",
    type: "demon",
    ability:
      "每晚如果今天白天没有人死亡，你会被唤醒并要选择一名玩家：他死亡。当你首次死亡后，你仍存活，但会被当作死亡。",
    fullDescription:
      "每个夜晚*,如果今天白天没有人死亡,你会被唤醒并要选择一名玩家:他死亡。当你首次死亡后,你仍存活,但会被当作死亡。",
    script: "黯月初升",
  },
  {
    id: "pukka",
    name: "普卡",
    type: "demon",
    ability:
      "每晚选择一名玩家：他中毒。上个因你的能力中毒的玩家会死亡并恢复健康。",
    fullDescription:
      "每个夜晚,你要选择一名玩家:他中毒。上个因你的能力中毒的玩家会死亡并恢复健康。",
    script: "黯月初升",
  },
  {
    id: "shabaloth",
    name: "沙巴洛斯",
    type: "demon",
    ability:
      "每晚选择两名玩家：他们死亡。你的上个夜晚选择过的且当前死亡的玩家可能会被你反刍。",
    fullDescription:
      "每个夜晚*,你要选择两名玩家:他们死亡。你的上个夜晚选择过的且当前死亡的玩家可能会被你反刍。",
    script: "黯月初升",
  },
  {
    id: "po",
    name: "珀",
    type: "demon",
    ability:
      "每晚你可以选择一名玩家：他死亡。如果你上次选择时没有选择任何玩家，当晚你要选择三名玩家：他们死亡。",
    fullDescription:
      "每个夜晚*,你可以选择一名玩家:他死亡。如果你上次选择时没有选择任何玩家,当晚你要选择三名玩家:他们死亡。",
    script: "黯月初升",
  },
  // ========== 黯月初升 - 实验性角色（卡牌版扩展，不在前台露出） ==========
  {
    id: "missionary",
    name: "传教士",
    type: "townsfolk",

    // 官方能力原文（outputs/rule_conformance/official_spec.json 传教士/Priest）：
    // 「每个夜晚，你要选择一名玩家：如果你选中了爪牙，他会得知被传教士选中。
    //   所有被你选中的爪牙失去能力。」
    ability:
      "【实验性角色】每个夜晚，你要选择一名玩家：如果你选中了爪牙，他会得知被传教士选中。所有被你选中的爪牙失去能力。",
    fullDescription:
      "每个夜晚,你要选择一名玩家:如果你选中了爪牙,他会得知被传教士选中。所有被你选中的爪牙失去能力。",
    script: "黯月初升",
    docRef:
      "https://clocktower-wiki.gstonegames.com/index.php?title=%E4%BC%A0%E6%95%99%E5%A3%AB",
  },
  {
    id: "alchemist",
    name: "炼金术士",
    type: "townsfolk",

    ability:
      "你拥有一个爪牙角色的能力。当你使用能力时，说书人可能会要求你更换选择。",
    fullDescription:
      "你拥有一个爪牙角色的能力。当你使用能力时，说书人可能会要求你更换选择。",
    script: "黯月初升",
    docRef:
      "https://clocktower-wiki.gstonegames.com/index.php?title=%E7%82%BC%E9%87%91%E6%9C%AF%E5%A3%AB",
  },
  {
    id: "magician",
    name: "魔术师",
    type: "townsfolk",

    ability: "恶魔会以为你是爪牙。爪牙会以为你是恶魔。",
    fullDescription: "恶魔会以为你是爪牙。爪牙会以为你是恶魔。",
    script: "黯月初升",
    docRef:
      "https://clocktower-wiki.gstonegames.com/index.php?title=%E9%AD%94%E6%9C%AF%E5%B8%88",
  },
  {
    id: "acrobat",
    name: "杂技演员",
    type: "outsider",
    ability: "每个夜晚*，你要选择一名玩家：如果当晚他醉酒或中毒，你死亡。",
    fullDescription:
      "每个夜晚*，你要选择一名玩家：如果当晚他醉酒或中毒，你死亡。",
    script: "黯月初升",
    docRef:
      "https://clocktower-wiki.gstonegames.com/index.php?title=%E6%9D%82%E6%8A%80%E6%BC%94%E5%91%98",
  },
  {
    id: "widow",
    name: "寡妇",
    type: "minion",

    ability:
      "在你的首个夜晚，你能查看魔典并选择一名玩家：他中毒。随后，始终会有一名善良玩家知道寡妇在场。",
    fullDescription:
      "在你的首个夜晚，你能查看魔典并选择一名玩家：他中毒。随后，始终会有一名善良玩家知道寡妇在场。",
    script: "黯月初升",
    docRef:
      "https://clocktower-wiki.gstonegames.com/index.php?title=%E5%AF%A1%E5%A6%87",
  },
  {
    id: "organ_grinder",
    name: "街头风琴手",
    type: "minion",

    ability:
      "【实验性角色】所有玩家投票闭眼，票数秘密统计；每晚可选择自己是否醉酒到下个黄昏（醉酒则投票恢复公开）。",
    fullDescription: "",
    script: "实验性角色",
    docRef:
      "https://clocktower-wiki.gstonegames.com/index.php?title=%E8%A1%97%E5%A4%B4%E9%A3%8E%E7%90%B4%E6%89%8B",
  },
  {
    id: "boffin",
    name: "科学怪人",
    type: "minion",

    ability:
      "【实验性角色】恶魔拥有一个不在场善良角色的能力（即使恶魔醉酒/中毒）；你与恶魔都知道获得了什么能力。",
    fullDescription: "",
    script: "实验性角色",
    docRef:
      "https://clocktower-wiki.gstonegames.com/index.php?title=%E7%A7%91%E5%AD%A6%E6%80%AA%E4%BA%BA",
  },
  {
    id: "fearmonger",
    name: "恐惧之灵",
    type: "minion",

    ability:
      "【实验性角色】每晚选择一名玩家；若你提名他且他被处决，则该玩家阵营落败（首次/更换目标会广播）。",
    fullDescription: "",
    script: "实验性角色",
    docRef:
      "https://clocktower-wiki.gstonegames.com/index.php?title=%E6%81%90%E6%83%A7%E4%B9%8B%E7%81%B5",
  },
  {
    id: "wizard",
    name: "巫师",
    type: "minion",

    ability:
      "【实验性角色】每局限一次：向说书人许愿；愿望可能实现并伴随代价和线索。",
    fullDescription: "",
    script: "实验性角色",
    docRef:
      "https://clocktower-wiki.gstonegames.com/index.php?title=%E5%B7%AB%E5%B8%88",
  },
  {
    id: "xaan",
    name: "限",
    type: "minion",

    ability:
      "【实验性角色】在等同于初始外来者数量的夜晚，所有镇民中毒直到下个黄昏；且外来者数量可被调整。",
    fullDescription: "",
    script: "实验性角色",
    docRef: "https://clocktower-wiki.gstonegames.com/index.php?title=%E9%99%90",
  },
  {
    id: "leech",
    name: "痢蛭",
    type: "demon",

    ability:
      "每个夜晚*，你要选择一名玩家：他死亡。在你的首个夜晚，你要选择一名存活的玩家：他中毒，只有当他处于死亡状态时你才会立即死亡。",
    fullDescription:
      "每个夜晚*，你要选择一名玩家：他死亡。在你的首个夜晚，你要选择一名存活的玩家：他中毒，只有当他处于死亡状态时你才会立即死亡。",
    script: "黯月初升",
    docRef:
      "https://clocktower-wiki.gstonegames.com/index.php?title=%E7%97%A2%E8%9B%AD",
  },
  // ======================================================================
  //  角色数据 - 梦陨春宵 (Sects & Violets)
  // ======================================================================

  // ========== 镇民 (Townsfolk) - 13个 ==========
  {
    id: "clockmaker",
    name: "钟表匠",
    type: "townsfolk",
    ability: "首夜得知恶魔与爪牙之间最近的距离。",
    fullDescription:
      "在你的首个夜晚,你会得知恶魔与爪牙之间最近的距离。(邻座的玩家距离为1)",
    script: "梦陨春宵",
  },
  {
    id: "dreamer",
    name: "筑梦师",
    type: "townsfolk",
    ability:
      "每晚选择一名玩家，得知一个善良角色和一个邪恶角色，该玩家是其中一个角色。",
    fullDescription:
      "每个夜晚,你要选择除你及旅行者以外的一名玩家:你会得知一个善良角色和一个邪恶角色,该玩家是其中一个角色。",
    script: "梦陨春宵",
  },
  {
    id: "snake_charmer",
    name: "舞蛇人",
    type: "townsfolk",
    ability:
      "每晚选择一名玩家，如果选中了恶魔，你和他交换角色和阵营，然后他中毒。",
    fullDescription:
      "每个夜晚,你要选择一名存活的玩家:如果你选中了恶魔,你和他交换角色和阵营,然后他中毒。",
    script: "梦陨春宵",
  },
  {
    id: "mathematician",
    name: "数学家",
    type: "townsfolk",
    ability: "每晚得知有多少名玩家的能力因为其他角色的能力而未正常生效。",
    fullDescription:
      "每个夜晚,你会得知有多少名玩家的能力因为其他角色的能力而未正常生效。(从上个黎明到你被唤醒时)",
    script: "梦陨春宵",
  },
  {
    id: "flowergirl",
    name: "卖花女孩",
    type: "townsfolk",
    ability: "每晚得知在今天白天时是否有恶魔投过票。",
    fullDescription: "每个夜晚*,你会得知在今天白天时是否有恶魔投过票。",
    script: "梦陨春宵",
  },
  {
    id: "town_crier",
    name: "城镇公告员",
    type: "townsfolk",
    ability: "每晚得知在今天白天时是否有爪牙发起过提名。",
    fullDescription: "每个夜晚*,你会得知在今天白天时是否有爪牙发起过提名。",
    script: "梦陨春宵",
  },
  {
    id: "oracle",
    name: "神谕者",
    type: "townsfolk",
    ability: "每晚得知有多少名死亡的玩家是邪恶的。",
    fullDescription: "每个夜晚*,你会得知有多少名死亡的玩家是邪恶的。",
    script: "梦陨春宵",
  },
  {
    id: "savant",
    name: "博学者",
    type: "townsfolk",
    ability:
      "每个白天，你可以私下询问说书人以得知两条信息：一个是正确的，一个是错误的。",
    fullDescription:
      "每个白天,你可以私下询问说书人以得知两条信息:一个是正确的,一个是错误的。",
    script: "梦陨春宵",
  },
  {
    id: "seamstress",
    name: "女裁缝",
    type: "townsfolk",
    ability:
      "每局游戏限一次，在夜晚时，你可以选择除你以外的两名玩家：你会得知他们是否为同一阵营。",
    fullDescription:
      "每局游戏限一次,在夜晚时,你可以选择除你以外的两名玩家:你会得知他们是否为同一阵营。",
    script: "梦陨春宵",
  },
  {
    id: "philosopher",
    name: "哲学家",
    type: "townsfolk",
    ability:
      "每局游戏限一次，在夜晚时，你可以选择一个善良角色：你获得该角色的能力。如果这个角色在场，他醉酒。",
    fullDescription:
      "每局游戏限一次,在夜晚时,你可以选择一个善良角色:你获得该角色的能力。如果这个角色在场,他醉酒。",
    script: "梦陨春宵",
  },
  {
    id: "artist",
    name: "艺术家",
    type: "townsfolk",
    ability:
      "每局游戏限一次，在白天时，你可以私下询问说书人一个是非问题，你会得知该问题的答案。",
    fullDescription:
      "每局游戏限一次,在白天时,你可以私下询问说书人一个是非问题,你会得知该问题的答案。",
    script: "梦陨春宵",
  },
  {
    id: "juggler",
    name: "杂耍艺人",
    type: "townsfolk",
    ability:
      "在你的首个白天，你可以公开猜测任意玩家的角色最多五次，在当晚，你会得知猜测正确的角色数。",
    fullDescription:
      "在你的首个白天,你可以公开猜测任意玩家的角色最多五次,在当晚,你会得知猜测正确的角色数。",
    script: "梦陨春宵",
  },
  {
    id: "sage",
    name: "贤者",
    type: "townsfolk",
    ability:
      "如果恶魔杀死了你，在当晚你会被唤醒并得知两名玩家，其中一名是杀死你的那个恶魔。",
    fullDescription:
      "如果恶魔杀死了你,在当晚你会被唤醒并得知两名玩家,其中一名是杀死你的那个恶魔。",
    script: "梦陨春宵",
  },

  // ======================================================================
  //  镇民扩展（隐藏，不在前台露出；仅用于角色库占位，避免影响现有判定）
  //  来源：json/blood_clocktower_所有镇民.json
  // ======================================================================
  {
    id: "half_ogre",
    name: "半兽人",
    type: "townsfolk",

    ability: "每个夜晚*，你要选择一名存活玩家：如果他是善良的，他死亡，并且当晚恶魔不会造成死亡。",
    fullDescription: "会有一名善良玩家始终被当作邪恶阵营。",
    script: "扩展",
    docRef:
      "https://clocktower-wiki.gstonegames.com/index.php?title=%E5%8D%8A%E5%85%BD%E4%BA%BA",
  },
  {
    id: "banshee",
    name: "报丧女妖",
    type: "townsfolk",

    ability: "如果恶魔杀死了你，所有玩家都会得知此事。从现在开始，你每天可以发起两次提名，每次投票时可以投两票。",
    fullDescription: "报丧女妖被恶魔杀死后，所有玩家得知此事，且其每天可发起两次提名、每次投票投两票。",
    script: "扩展",
    docRef:
      "https://clocktower-wiki.gstonegames.com/index.php?title=%E6%8A%A5%E4%B8%A7%E5%A5%B3%E5%A6%96",
  },
  {
    id: "villager",
    name: "村夫",
    type: "townsfolk",

    ability: "每个夜晚，你要选择一名玩家：你会得知他的阵营。[+0~2村夫，复数村夫中有一人醉酒]",
    fullDescription: "村夫复数的场合其中一人会醉酒；每个夜晚选择一名玩家得知其阵营。",
    script: "扩展",
    docRef:
      "https://clocktower-wiki.gstonegames.com/index.php?title=%E6%9D%91%E5%A4%AB",
  },
  {
    id: "princess",
    name: "公主",
    type: "townsfolk",

    ability: "在你的首个白天，如果你提名并处决了一名玩家，当晚恶魔不会造成死亡。",
    fullDescription: "首个白天公主提名并处决了一名玩家时，当晚恶魔不会造成死亡。",
    script: "扩展",
    docRef:
      "https://clocktower-wiki.gstonegames.com/index.php?title=%E5%85%AC%E4%B8%BB",
  },
  {
    id: "priestess",
    name: "女祭司",
    type: "townsfolk",

    ability: "每个夜晚，你会得知一名说书人认为你最应该与其交流的玩家。",
    fullDescription: "女祭司每夜得知一名说书人认为最值得交流的玩家。",
    script: "扩展",
    docRef:
      "https://clocktower-wiki.gstonegames.com/index.php?title=%E5%A5%B3%E7%A5%AD%E5%8F%B8",
  },
  {
    id: "high_priestess",
    name: "女祭司（实验角色）",
    type: "townsfolk",

    ability: "每个夜晚，你会得知一名说书人认为你最应该与其交流的玩家。",
    fullDescription: "女祭司（实验角色）每夜得知一名说书人认为最值得交流的玩家。",
    script: "扩展",
    docRef:
      "https://clocktower-wiki.gstonegames.com/index.php?title=%E5%A5%B3%E7%A5%AD%E5%8F%B8",
  },
  {
    id: "knight",
    name: "骑士",
    type: "townsfolk",

    ability: "在你的首个夜晚，你会得知两名非恶魔玩家。",
    fullDescription: "骑士首夜得知两名非恶魔玩家。",
    script: "扩展",
    docRef:
      "https://clocktower-wiki.gstonegames.com/index.php?title=%E9%AA%91%E5%A3%AB",
  },
  {
    id: "steward",
    name: "事务官",
    type: "townsfolk",

    ability: "在你的首个夜晚，你会得知一名善良玩家。",
    fullDescription: "事务官首夜得知一名善良玩家。",
    script: "扩展",
    docRef:
      "https://clocktower-wiki.gstonegames.com/index.php?title=%E4%BA%8B%E5%8A%A1%E5%AE%98",
  },
  {
    id: "conjurer",
    name: "戏法师",
    type: "townsfolk",

    ability: "每个白天，你可以公开进行一次谁是爪牙，谁是恶魔的猜测。如果你猜对，善良阵营获胜。",
    fullDescription: "戏法师每个白天可公开猜测全部恶魔与爪牙；一次性全部猜中则善良阵营获胜。",
    script: "扩展",
    docRef:
      "https://clocktower-wiki.gstonegames.com/index.php?title=%E6%88%8F%E6%B3%95%E5%B8%88",
  },
  {
    id: "pilgrim",
    name: "修行者",
    type: "townsfolk",

    ability: "在你的首个夜晚，你会得知距离最近的邪恶玩家位于你的顺时针还是逆时针方向。如果两侧的邪恶玩家与你距离相等，你得知的信息由说书人决定。",
    fullDescription: "修行者首夜得知最近邪恶玩家位于顺时针还是逆时针方向；两侧距离相等时由说书人决定。",
    script: "扩展",
    docRef:
      "https://clocktower-wiki.gstonegames.com/index.php?title=%E4%BF%AE%E8%A1%8C%E8%80%85",
  },
  // ========== 外来者 (Outsider) - 4个 ==========
  {
    id: "mutant",
    name: "畸形秀演员",
    type: "outsider",
    ability: '如果你"疯狂"地证明自己是外来者，你可能被处决。',
    fullDescription: '如果你"疯狂"地证明自己是外来者,你可能被处决。',
    script: "梦陨春宵",
  },
  {
    id: "sweetheart",
    name: "心上人",
    type: "outsider",
    ability: "当你死亡时，会有一名玩家开始醉酒。",
    fullDescription: "当你死亡时,会有一名玩家开始醉酒。",
    script: "梦陨春宵",
  },
  {
    id: "barber",
    name: "理发师",
    type: "outsider",
    ability:
      "如果你死亡，在当晚恶魔可以选择两名玩家(不能选择其他恶魔)交换角色。",
    fullDescription:
      "如果你死亡,在当晚恶魔可以选择两名玩家(不能选择其他恶魔)交换角色。",
    script: "梦陨春宵",
  },
  {
    id: "klutz",
    name: "呆瓜",
    type: "outsider",
    ability:
      "当你得知你死亡时，你要公开选择一名存活的玩家：如果他是邪恶的，你的阵营落败。",
    fullDescription:
      "当你得知你死亡时,你要公开选择一名存活的玩家:如果他是邪恶的,你的阵营落败。",
    script: "梦陨春宵",
  },
  // ========== 爪牙 (Minion) - 4个 ==========
  {
    id: "evil_twin",
    name: "镜像双子",
    type: "minion",
    ability:
      "你与一名对立阵营的玩家互相知道对方是什么角色。如果其中善良玩家被处决，邪恶阵营获胜。如果你们都存活，善良阵营无法获胜。",
    fullDescription:
      "你与一名对立阵营的玩家互相知道对方是什么角色。如果其中善良玩家被处决,邪恶阵营获胜。如果你们都存活,善良阵营无法获胜。",
    script: "梦陨春宵",
  },
  {
    id: "witch",
    name: "女巫",
    type: "minion",
    ability:
      "每晚选择一名玩家，如果他明天白天发起提名，他死亡。如果只有三名存活的玩家，你失去此能力。",
    fullDescription:
      "每个夜晚,你要选择一名玩家;如果他明天白天发起提名,他死亡。如果只有三名存活的玩家,你失去此能力。",
    script: "梦陨春宵",
  },
  {
    id: "cerenovus",
    name: "洗脑师",
    type: "minion",
    ability:
      '每晚选择一名玩家和一个善良角色，他明天白天和夜晚需要"疯狂"地证明自己是这个角色，不然他可能被处决。',
    fullDescription:
      '每个夜晚,你要选择一名玩家和一个善良角色,他明天白天和夜晚需要"疯狂"地证明自己是这个角色,不然他可能被处决。',
    script: "梦陨春宵",
  },
  {
    id: "pit_hag",
    name: "麻脸巫婆",
    type: "minion",
    ability:
      "每晚选择一名玩家和一个角色，如果该角色不在场，他变成该角色。如果因此创造了一个恶魔，当晚的死亡由说书人决定。",
    fullDescription:
      "每个夜晚*,你要选择一名玩家和一个角色,如果该角色不在场,他变成该角色。如果因此创造了一个恶魔,当晚的死亡由说书人决定。",
    script: "梦陨春宵",
  },
  // 实验性爪牙（默认隐藏）
  {
    id: "marionette",
    name: "提线木偶",
    type: "minion",
    ability: "你看起来像镇民/外来者，但实际是爪牙；恶魔知道你是谁。",
    fullDescription: "你看起来像镇民/外来者，但实际是爪牙；恶魔知道你是谁。",

    script: "实验性",
    docRef: "blood_clocktower_所有爪牙.json#提线木偶",
  },
  {
    id: "wraith",
    name: "亡魂",
    type: "minion",
    ability: "你可以在夜晚睁眼。当其他邪恶玩家被唤醒时，你也会被唤醒。",
    fullDescription:
      "你可以在夜晚睁眼。当其他邪恶玩家被唤醒时，你也会被唤醒。",

    script: "实验性",
    docRef: "blood_clocktower_所有爪牙.json#亡魂",
  },
  {
    id: "vizier",
    name: "维齐尔",
    type: "minion",
    ability:
      "所有玩家都知道你是维齐尔。你在白天时不会死亡。如果一次提名中有善良玩家投票，你可以让被提名者立即被处决。",
    fullDescription:
      "所有玩家都知道你是维齐尔。你在白天时不会死亡。如果一次提名中有善良玩家投票，你可以让被提名者立即被处决。",

    script: "实验性",
    docRef: "blood_clocktower_所有爪牙.json#维齐尔",
  },
  {
    id: "boomdandy",
    name: "炸弹人",
    type: "minion",
    ability:
      "如果你被处决，除三名玩家以外的其他所有玩家均会死亡。倒数十声后，被最多玩家手指指着的玩家死亡。",
    fullDescription:
      "如果你被处决，除三名玩家以外的其他所有玩家均会死亡。倒数十声后，被最多玩家手指指着的玩家死亡。",

    script: "实验性",
    docRef: "blood_clocktower_所有爪牙.json#炸弹人",
  },
  {
    id: "summoner",
    name: "召唤师",
    type: "minion",
    ability:
      "在首个夜晚，你会得知三个伪装。在第三个夜晚，你要选择一名玩家：他变成由你选择的邪恶恶魔。[无恶魔在场]",
    fullDescription:
      "在首个夜晚，你会得知三个伪装。在第三个夜晚，你要选择一名玩家：他变成由你选择的邪恶恶魔。[无恶魔在场]",

    script: "实验性",
    docRef: "blood_clocktower_所有爪牙.json#召唤师",
  },
  {
    id: "harpy",
    name: "鹰身女妖",
    type: "minion",
    ability:
      "每个夜晚，你要选择两名玩家：明天第一名玩家需要“疯狂”地证明第二名玩家是邪恶的，否则他们之中可能会有人死亡。",
    fullDescription:
      "每个夜晚，你要选择两名玩家：明天第一名玩家需要“疯狂”地证明第二名玩家是邪恶的，否则他们之中可能会有人死亡。",

    script: "实验性",
    docRef: "blood_clocktower_所有爪牙.json#鹰身女妖",
  },
  // ========== 恶魔 (Demon) - 4个 ==========
  {
    id: "fang_gu",
    name: "方古",
    type: "demon",
    ability:
      "每晚选择一名玩家：他死亡。被该能力杀死的外来者改为变成邪恶的方古且你代替他死亡，但每局游戏仅能成功转化一次。",
    fullDescription:
      "每个夜晚*,你要选择一名玩家:他死亡。被该能力杀死的外来者改为变成邪恶的方古且你代替他死亡,但每局游戏仅能成功转化一次。[+1外来者]",
    script: "梦陨春宵",
  },
  {
    id: "vigormortis",
    name: "亡骨魔",
    type: "demon",
    ability:
      "每晚选择一名玩家：他死亡。被你杀死的爪牙保留他的能力，且与他邻近的两名镇民之一中毒。",
    fullDescription:
      "每个夜晚*,你要选择一名玩家:他死亡。被你杀死的爪牙保留他的能力,且与他邻近的两名镇民之一中毒。[-1外来者]",
    script: "梦陨春宵",
  },
  {
    id: "no_dashii",
    name: "诺-达鲺",
    type: "demon",
    ability: "每晚选择一名玩家：他死亡。与你邻近的两名镇民中毒。",
    fullDescription:
      "每个夜晚*,你要选择一名玩家:他死亡。与你邻近的两名镇民中毒。",
    script: "梦陨春宵",
  },
  {
    id: "vortox",
    name: "涡流",
    type: "demon",
    ability:
      "每晚选择一名玩家：他死亡。镇民玩家的能力都会产生错误信息，如果白天没人被处决，邪恶阵营获胜。",
    fullDescription:
      "每个夜晚*,你要选择一名玩家:他死亡。镇民玩家的能力都会产生错误信息,如果白天没人被处决,邪恶阵营获胜。",
    script: "梦陨春宵",
  },
  // ======================================================================
  //  角色数据 - 夜半狂欢 (Midnight Revelry)
  // ======================================================================

  // ========== 镇民 (Townsfolk) - 13个 ==========

  {
    id: "noble",
    name: "贵族",
    type: "townsfolk",
    ability: "首夜得知三名玩家，其中恰好有一名是邪恶的。",
    fullDescription:
      "在你的首个夜晚,你会得知三名玩家。其中恰好有一名是邪恶的。",
    script: "夜半狂欢",
  },
  {
    id: "balloonist",
    name: "气球驾驶员",
    type: "townsfolk",
    ability: "每晚得知一名不同角色类型的玩家，直到你得知了场上所有角色类型。",
    fullDescription:
      "每个夜晚,你会得知一名不同角色类型的玩家,直到你得知了场上所有角色类型。[+1外来者]",
    script: "夜半狂欢",
  },
  {
    id: "amnesiac",
    name: "失忆者",
    type: "townsfolk",
    ability:
      "你不知道你的能力是什么。每个白天你可以询问说书人一次猜测，你会得知你的猜测有多准确。",
    fullDescription:
      "你不知道你的能力是什么。每个白天你可以询问说书人一次猜测,你会得知你的猜测有多准确。",
    script: "夜半狂欢",
  },
  {
    id: "engineer",
    name: "工程师",
    type: "townsfolk",
    ability:
      "每局游戏一次，在夜晚时，你可以选择让恶魔变成你选择的一个恶魔角色，或让所有爪牙变成你选择的爪牙角色。",
    fullDescription:
      "每局游戏一次,在夜晚时*,你可以选择让恶魔变成你选择的一个恶魔角色,或让所有爪牙变成你选择的爪牙角色。",
    script: "夜半狂欢",
  },
  {
    id: "fisherman",
    name: "渔夫",
    type: "townsfolk",
    ability:
      "每局游戏一次，在白天时，你可以询问说书人一些建议来帮助你的团队获胜。",
    fullDescription:
      "每局游戏一次,在白天时,你可以询问说书人一些建议来帮助你的团队获胜。",
    script: "夜半狂欢",
  },
  {
    id: "ranger",
    name: "巡山人",
    type: "townsfolk",
    ability:
      "每局游戏一次，在夜晚时，可以选择一名存活的玩家；如果选中了落难少女，她会变成一个不在场的镇民角色。",
    fullDescription:
      "每局游戏一次,在夜晚时*,你可以选择一名存活的玩家;如果选中了落难少女,她会变成一个不在场的镇民角色。[+落难少女]",
    script: "夜半狂欢",
  },
  {
    id: "farmer",
    name: "农夫",
    type: "townsfolk",
    ability: "如果你在夜晚死亡，一名存活的善良玩家会变成农夫。",
    fullDescription: "如果你在夜晚死亡,一名存活的善良玩家会变成农夫。",
    script: "夜半狂欢",
  },
  {
    id: "poppy_grower",
    name: "罂粟种植者",
    type: "townsfolk",
    ability: "爪牙和恶魔不知道彼此。如果你死亡，他们会在当晚得知彼此。",
    fullDescription: "爪牙和恶魔不知道彼此。如果你死亡,他们会在当晚得知彼此。",
    script: "夜半狂欢",
  },
  {
    id: "bounty_hunter",
    name: "赏金猎人",
    type: "townsfolk",
    ability:
      "在你的首个夜晚，你会得知一名邪恶玩家。每当你得知的玩家死亡，你会在当晚得知另一名邪恶玩家。[会有一名镇民转变为邪恶阵营]",
    fullDescription:
      "在你的首个夜晚，你会得知一名邪恶玩家。每当你得知的玩家死亡，你会在当晚得知另一名邪恶玩家。[会有一名镇民转变为邪恶阵营]",
    script: "罂粟花开",
  },
  {
    id: "pixie",
    name: "小精灵",
    type: "townsfolk",
    ability:
      "在你的首个夜晚，你会得知一个在场的镇民角色。如果你“疯狂”地证明你是该角色，当他死亡时你获得该角色的能力。",
    fullDescription:
      "在你的首个夜晚，你会得知一个在场的镇民角色。如果你“疯狂”地证明你是该角色，当他死亡时你获得该角色的能力。",
    script: "罂粟花开",
  },
  {
    id: "atheist",
    name: "无神论者",
    type: "townsfolk",
    ability:
      "说书人可以打破游戏规则。如果说书人被处决，好人阵营获胜，即使你已死亡。",
    fullDescription:
      "说书人可以打破游戏规则。如果说书人被处决,好人阵营获胜,即使你已死亡。[场上没有邪恶角色]",
    script: "夜半狂欢",
  },
  {
    id: "cannibal",
    name: "食人族",
    type: "townsfolk",
    ability:
      "你拥有最后被处决的玩家的能力。如果该玩家是邪恶的，你会中毒直到下一个善良玩家被处决。",
    fullDescription:
      "你拥有最后被处决的玩家的能力。如果该玩家是邪恶的,你会中毒直到下一个善良玩家被处决。",
    script: "夜半狂欢",
  },
  {
    id: "choir_boy",
    name: "唱诗男孩",
    type: "townsfolk",
    ability: "如果国王死亡，你会得知谁是恶魔。",
    fullDescription:
      "如果国王死亡，你会得知谁是恶魔。说书人可以直接告知恶魔身份，或提供模糊线索。",
    script: "实验性角色",
  },
  {
    // ⚠️ 2026-09-21 注册（P1-15）：`king` 此前**不在 roles 表**（`king.ability.ts` 已存在并注册到
    //   abilityRegistry，但 `app/data.ts` 无此条目）⇒ `r("king")` 为 undefined ⇒
    //   生产牌局 seats 里永不出现 king 座位 ⇒ 唱诗男孩（订阅 king）与
    //   `expansionMechanics::checkChoirboyTrigger` **双双不可达**。
    //   本条目按**官方**文本填写（注意：官方 King 语义 = 每夜条件性存活角色信息，
    //   叠加「恶魔知道你是国王」，见 king.ability.ts 顶部注释）。
    id: "king",
    name: "国王",
    type: "townsfolk",
    ability:
      "每个夜晚，如果死亡的玩家数量大于或等于存活的玩家数量，你会得知一个存活的角色。恶魔知道你是国王。",
    fullDescription:
      "每个夜晚，如果死亡的玩家数量大于或等于存活的玩家数量，你会得知一个存活的角色。恶魔知道你是国王。（官方标记 [+国王]：若唱诗男孩在场而国王不在场，设置阶段国王会被加入并替换掉一名其他镇民。）",
    script: "实验性角色",
  },
  // ========== 外来者 (Outsider) - 暗流涌动 + 黯月初升 + 梦殒春宵 + 实验性角色 ==========
  {
    id: "damsel",
    name: "落难少女",
    type: "outsider",
    ability:
      "所有爪牙都知道落难少女在场。每局游戏限一次，任意爪牙可以公开猜测你是落难少女，如果猜对了，你的阵营落败。",
    fullDescription:
      "所有爪牙都知道落难少女在场。每局游戏限一次,任何爪牙可以公开猜测你是落难少女。如果他们猜对了,你的阵营落败。",
    script: "梦殒春宵",
  },
  // 落难少女 (MR版 - 实际与S&V相同，为了菜单显示复制一份)
  {
    id: "golem",
    name: "魔像",
    type: "outsider",
    ability:
      "每局游戏你只能发起提名一次。当你发起提名时，如果被你提名的玩家不是恶魔，他死亡。",
    fullDescription:
      "每局游戏你只能发起提名一次。当你发起提名时,如果被你提名的玩家不是恶魔,他死亡。",
    script: "夜半狂欢",
  },
  // 梦殒春宵 - 酒鬼和理发师变体
  // ========== 镇民 (Townsfolk) - 夜半狂欢 ==========
  // ========== 爪牙 (Minion) - 4个 ==========
  {
    id: "psychopath",
    name: "精神病患者",
    type: "minion",
    ability:
      "每个白天，在提名开始前，你可以公开选择一名玩家：他死亡。如果你被处决，提名你的玩家必须和你玩石头剪刀布；只有你输了才会死亡。",
    fullDescription:
      "每个白天,在提名开始前,你可以公开选择一名玩家:他死亡。如果你被处决,提名你的玩家必须和你玩石头剪刀布;只有你输了才会死亡。",
    script: "夜半狂欢",
  },
  {
    id: "shaman",
    name: "灵言师",
    type: "minion",
    ability:
      "首夜得知一个关键词。第一个公开说出这个关键词的善良玩家会在当晚变成邪恶。",
    fullDescription:
      "在你的首个夜晚,你会得知一个关键词。第一个公开说出这个关键词的善良玩家会在当晚变成邪恶。",
    script: "夜半狂欢",
  },
  // ========== 恶魔 (Demon) - 2个 ==========
  {
    id: "hadesia",
    name: "哈迪寂亚",
    type: "demon",
    ability:
      "每晚选择三名玩家（所有玩家都会得知你选择了谁）：他们秘密决定自己的命运，如果他们全部存活，他们全部死亡。",
    fullDescription:
      "每个夜晚*,你要选择三名玩家(所有玩家都会得知你选择了谁):他们秘密决定自己的命运,如果他们全部存活,他们全部死亡。",
    script: "夜半狂欢",
  },
  // ========== 传奇角色 (Legendary) ==========
  // ⚠️ 2026-12-10 W0-1：删除 `sentinel` / `spirit_of_ivory` 的 hidden 双宿主字面量。
  //   唯一正牌定义在下方 `FABLED_ROLES`（type: "fabled"、不占座位），
  //   此处重复声明会让 `roles` 出现同 id 两条记录。契约由
  //   fabled_traveler_data.test.ts 锁定为「每项严格出现 1 次、hidden === false」。
  {
    id: "legion",
    name: "军团",
    type: "demon",

    ability:
      "【实验性角色】多数玩家为军团，提名只有邪恶投票则记 0 票，夜晚可能有 1 人死亡。",
    fullDescription: "",
    script: "实验性角色",
    docRef: "blood_clocktower_所有恶魔.json#军团",
  },
  {
    id: "riot",
    name: "暴乱",
    type: "demon",

    ability: "【实验性角色】第三天提名链式强制处决。",
    fullDescription: "",
    script: "实验性角色",
    docRef: "blood_clocktower_所有恶魔.json#暴乱",
  },
  {
    id: "lord_of_typhon",
    name: "堤丰之首",
    type: "demon",

    ability: "【实验性角色】邪恶玩家连座，+1爪牙，外来者可变。",
    fullDescription: "",
    script: "实验性角色",
    docRef: "blood_clocktower_所有恶魔.json#堤丰之首",
  },
  {
    id: "kazali",
    name: "卡扎力",
    type: "demon",

    ability: "【实验性角色】首夜自定义分配爪牙，可调整外来者。",
    fullDescription: "",
    script: "实验性角色",
    docRef: "blood_clocktower_所有恶魔.json#卡扎力",
  },
  {
    id: "lloam",
    name: "罗姆",
    type: "demon",

    ability: "【实验性角色】夜晚中毒玩家死亡。",
    fullDescription: "",
    script: "实验性角色",
    docRef: "blood_clocktower_所有恶魔.json#罗姆",
  },
  {
    id: "saint_demon",
    name: "圣徒",
    type: "demon",

    ability: "【实验性角色】白天首次被处决，所有玩家都死亡。",
    fullDescription: "",
    script: "实验性角色",
    docRef: "blood_clocktower_所有恶魔.json#圣徒",
  },
  {
    id: "titus",
    name: "提图斯",
    type: "demon",

    ability: "【实验性角色】恶魔处决，获得邪恶玩家阵营。",
    fullDescription: "",
    script: "实验性角色",
    docRef: "blood_clocktower_所有恶魔.json#提图斯",
  },
  {
    id: "leviathan",
    name: "利维坦",
    type: "demon",

    ability: "【实验性角色】每晚说出非恶魔角色，该角色死亡。",
    fullDescription: "",
    script: "实验性角色",
    docRef: "blood_clocktower_所有恶魔.json#利维坦",
  },
  {
    id: "liz",
    name: "利兹",
    type: "demon",

    ability:
      "【实验性角色】夜晚可选择是否死亡，选择死亡后，一个爪牙成为利兹，活到最后即胜利。",
    fullDescription: "",
    script: "实验性角色",
    docRef: "blood_clocktower_所有恶魔.json#利兹",
  },
];

// ======================================================================
//  2026-12-10 W0-5：P3 官方实验角色正式接入前台花名册
//  （此前只在 abilityRegistry / nightOrder 中存在，app/data 无定义）
// ======================================================================
roles.push(
  {
    id: "ojo",
    name: "奥乔",
    type: "demon",
    ability:
      "每个夜晚*，你要选择一个角色：该角色的玩家死亡。如果该角色不在场，由说书人选择谁死亡。",
    fullDescription:
      "奥乔按角色名狙杀，而不是按玩家选择；目标角色不在场时由说书人指定替代死亡者。",
    script: "实验性角色",
    otherNightOrder: 54,
  },
  {
    id: "lil_monsta",
    name: "小怪宝",
    type: "demon",
    ability:
      "每个夜晚，所有爪牙要秘密决定由哪名玩家来照看小怪宝并且“是恶魔”。每个夜晚*，可能会有一名玩家死亡。[+1爪牙]",
    fullDescription:
      "小怪宝由爪牙共同照看；持有小怪宝的玩家被视为恶魔，若照看者被处决且场上无其他存活恶魔时善良阵营获胜。",
    script: "实验性角色",
    setupMeta: { modifiesBag: true },
  },
  {
    id: "goblin",
    name: "哥布林",
    type: "minion",
    ability:
      "如果你在被提名后公开声明自己是哥布林，且在那个白天被处决，你的阵营获胜。",
    fullDescription:
      "哥布林必须在被提名后、投票开始前公开宣称；未宣称即被处决则游戏照常继续。",
    script: "实验性角色",
  },
  {
    id: "night_watchman",
    name: "守夜人",
    type: "townsfolk",
    ability: "每局游戏限一次，在夜晚，你可以选择一名玩家：他会得知你是守夜人。",
    fullDescription:
      "守夜人每局只能使用一次；被选择的玩家会被唤醒并得知守夜人的座位。",
    script: "实验性角色",
    firstNightOrder: 73,
    otherNightOrder: 106,
  },
  {
    id: "general",
    name: "将军",
    type: "townsfolk",
    ability: "每个夜晚，你会得知当前哪一方阵营占优。",
    fullDescription:
      "将军获得的是局势信息（善良占优 / 邪恶占优 / 势均力敌），不是具体玩家。",
    script: "实验性角色",
    firstNightOrder: 80,
    otherNightOrder: 110,
  },
  {
    id: "cult_leader",
    name: "异教领袖",
    type: "townsfolk",
    ability:
      "每个夜晚，你会转变为与你邻近的一名存活玩家的阵营。每个白天，你可以提议所有玩家加入你的教派；如果所有善良玩家同意，你的阵营获胜。",
    fullDescription:
      "异教领袖会随邻座阵营改变；白天全善良同意入教时按其当前阵营判胜。",
    script: "实验性角色",
    firstNightOrder: 74,
    otherNightOrder: 107,
  },
  {
    id: "yaggababble",
    name: "牙噶巴卜",
    type: "demon",
    ability:
      "在你的首个夜晚，你会得知一段秘密短语。每次你在白天公开说出这段短语，当天便可能会有一名玩家在这之后死亡。",
    fullDescription:
      "牙噶巴卜在首个夜晚获得秘密短语；白天每公开说出一次该短语，当晚便可能会有一名玩家死亡。未说出则无人因该能力死亡。",
    script: "实验性角色",
    firstNightOrder: 46,
    otherNightOrder: 59,
  }
);

// ======================================================================
//  隐藏占位：实验性外来者角色（默认不在前台展示/分配）
//  仅保留规则要点/引用，等待未来启用
// ======================================================================
roles.push(
  // 实验性外来者角色（默认不在前台展示/分配）
  {
    id: "snitch",
    name: "告密者",
    type: "outsider",
    ability: "爪牙会在其首个夜晚得知三个伪装。",
    fullDescription:
      "告密者使得爪牙能够在游戏的首个夜晚得知三个不在场的角色,如同恶魔一样。",
    script: "实验性角色、暗流涌动卡牌版",
    hidden: true,

    ruleNotes: "爪牙得知的三个不在场角色可能与恶魔得知的相同,也可能不同。",
    docRef: "blood_clocktower所有外来者.json#告密者",
  },
  {
    id: "puzzlemaster",
    name: "解谜大师",
    type: "outsider",
    ability:
      '一名玩家醉酒,即使你已死亡。每局游戏限一次,你可以猜测谁是那个醉酒的玩家,如果猜对了,你会得知谁是恶魔,但如果猜错了,你会得知错误的"谁是恶魔"信息。',
    fullDescription:
      '一名玩家醉酒,即使你已死亡。每局游戏限一次,你可以猜测谁是那个醉酒的玩家,如果猜对了,你会得知谁是恶魔,但如果猜错了,你会得知错误的"谁是恶魔"信息。',
    script: "实验性角色、梦殒春宵卡牌版",

    ruleNotes:
      "会有一名玩家因为解谜大师的能力在整局游戏中醉酒。解谜大师不会得知自己的猜测正确与否。",
    docRef: "blood_clocktower_所有外来者.json#解谜大师",
  },
  {
    id: "zealot",
    name: "狂热者",
    type: "outsider",
    ability: "如果有大于等于五名玩家存活,你必须在所有提名中投票。",
    fullDescription: "如果有大于等于五名玩家存活,你必须在所有提名中投票。",
    script: "实验性角色",

    ruleNotes:
      "如果存活玩家数量为五人或更多,狂热者必须在所有提名中投票。如果只有四名或更少的玩家存活,狂热者可以自由选择是否参与投票。",
    docRef: "blood_clocktower_所有外来者.json#狂热者",
  },
  {
    id: "hatter",
    name: "帽匠",
    type: "outsider",
    ability: "如果你死亡,当晚爪牙和恶魔玩家可以选择变成新的爪牙和恶魔角色。",
    fullDescription:
      "如果你死亡,当晚爪牙和恶魔玩家可以选择变成新的爪牙和恶魔角色。",
    script: "实验性角色、无何有之乡（快速上手剧本）",

    ruleNotes:
      "帽匠的能力使得所有邪恶角色的玩家可以选择变成与自己原本角色类型相同的角色。这些玩家可以选择不改变自己的角色。",
    docRef: "blood_clocktower_所有外来者.json#帽匠",
  },
  {
    id: "ogre",
    name: "食人魔",
    type: "outsider",
    ability:
      "在你的首个夜晚,你要选择除你以外的一名玩家：你转变为他的阵营,即使你已醉酒或中毒,但你不知道你转变后的阵营。",
    fullDescription:
      "在你的首个夜晚,你要选择除你以外的一名玩家:你转变为他的阵营,即使你已醉酒或中毒,但你不知道你转变后的阵营。",
    script: "实验性角色",

    ruleNotes:
      "食人魔选定了玩家之后,他的目标就不会发生变化。食人魔会在他的首个夜晚选择玩家后立即转变为那名玩家的阵营,但说书人不会告知食人魔转变后的阵营。",
    docRef: "blood_clocktower_所有外来者.json#食人魔",
  },
  {
    id: "plague_doctor",
    name: "瘟疫医生",
    type: "outsider",
    ability: "当你死亡时,说书人会获得一个爪牙能力。",
    fullDescription: "当你死亡时,说书人会获得一个爪牙能力。",
    script: "实验性角色、无何有之乡（快速上手剧本）",

    ruleNotes:
      "由说书人来选择获得哪一个爪牙的能力。瘟疫医生的能力效果会在剩余的游戏时间里持续生效。如果瘟疫医生在死亡时醉酒中毒,说书人不会获得爪牙能力。",
    docRef: "blood_clocktower_所有外来者.json#瘟疫医生",
  },
  {
    id: "heretic",
    name: "异端分子",
    type: "outsider",
    ability: "对调胜负结果,即使你已死亡。",
    fullDescription: "对调胜负结果,即使你已死亡。",
    script: "实验性角色、梦殒春宵卡牌版",

    ruleNotes:
      "如果一局游戏会使得善良阵营获胜,异端分子会导致所有善良玩家落败,且邪恶玩家获胜。反之亦然。异端分子的能力在他死亡时仍然正常生效,但在他醉酒中毒时不会生效。",
    docRef: "blood_clocktower_所有外来者.json#异端分子",
  },
  {
    id: "hermit",
    name: "隐士",
    type: "outsider",
    ability: "你拥有所有外来者能力。[-0~1外来者]",
    fullDescription: "你拥有所有外来者能力。[-0~1外来者]",
    script: "实验性角色",

    ruleNotes:
      "隐士同时拥有角色列表中所有其他外来者的能力。他不会拥有不存在于角色列表中的外来者能力。由于隐士的设置调整,在初始设置需要移除一名外来者角色时,你可以移除隐士。",
    docRef: "blood_clocktower_所有外来者.json#隐士",
  },
  {
    id: "politician",
    name: "政客",
    type: "outsider",
    ability:
      "如果你是对你的阵营落败负最大责任的人,你转变阵营并获胜,即使你已死亡。",
    fullDescription:
      "如果你是对你的阵营落败负最大责任的人,你转变阵营并获胜,即使你已死亡。",
    script: "实验性角色、梦殒春宵卡牌版",

    ruleNotes:
      "当游戏结束时,如果政客是善良阵营落败负最大责任的人,政客会加入邪恶阵营并一起获胜。政客也可以和其他角色一样,以善良阵营获胜。中毒或醉酒的政客不能转变阵营。",
    docRef: "blood_clocktower_所有外来者.json#政客",
  }
);

export const groupedRoles = roles.reduce(
  (acc, role) => {
    if (!acc[role.type]) acc[role.type] = [];
    acc[role.type].push(role);
    return acc;
  },
  {} as Record<string, Role[]>
);

export const typeLabels: Record<string, string> = {
  townsfolk: "🔵 镇民",
  outsider: "🟣 外来者",
  minion: "🟠 爪牙",
  demon: "🔴 恶魔",
  traveler: "🟡 旅行者",
  fabled: "⭐ 寓言",
};

export const typeColors: Record<string, string> = {
  townsfolk: "border-blue-500 text-blue-400",
  outsider: "border-purple-500 text-purple-400",
  minion: "border-orange-500 text-orange-500",
  demon: "border-red-600 text-red-600",
  traveler: "border-yellow-500 text-yellow-400",
  fabled: "border-amber-400 text-amber-300",
};

export const typeBgColors: Record<string, string> = {
  townsfolk: "bg-blue-900/50 hover:bg-blue-800",
  outsider: "bg-purple-900/50 hover:bg-purple-800",
  minion: "bg-orange-900/50 hover:bg-orange-800",
  demon: "bg-red-900/50 hover:bg-red-800",
  traveler: "bg-yellow-900/50 hover:bg-yellow-800",
  fabled: "bg-amber-900/50 hover:bg-amber-800",
};

// ======================================================================
//  寓言角色（Fabled）- 说书人配置的全局规则角色
//  不占座位，作为全局对局配置生效
// ======================================================================
export const FABLED_ROLES: Role[] = [
  {
    id: "spirit_of_ivory",
    name: "圣洁之魂",
    type: "fabled",
    ability: "游戏过程中邪恶玩家的总数最多能比初始设置多一名。",
    fullDescription:
      "圣洁之魂限制邪恶阵营额外生成上限为1名。当已有1名额外邪恶玩家被转化时，阻止后续转化。",
    ruleNotes:
      "当通过角色能力将善良玩家转变为邪恶阵营时，如果已经有一名额外邪恶角色在场，则阻止转变。",
    hidden: false,
  },
  {
    id: "sentinel",
    name: "哨兵",
    type: "fabled",
    ability: "在初始设置时，可能会额外增加或减少一个外来者。",
    fullDescription:
      "哨兵使你剧本中外来者的在场数量保持神秘。说书人可以选择增加或减少一个外来者。",
    ruleNotes: "设置游戏时，外来者数量可±1，让邪恶阵营无法确定外来者数量。",
    hidden: false,
  },
  {
    id: "revolutionary",
    name: "革命家",
    type: "fabled",
    ability: "一对邻座玩家始终属于同一阵营。",
    fullDescription:
      "革命家绑定一对邻座玩家为同一阵营。他们互相知道对方的角色，且每局限一次说书人可使其一人的角色/阵营被当作不同。",
    ruleNotes: "公开声明一对邻座玩家本局游戏一直保持同一阵营。",
    hidden: false,
  },
  {
    id: "doomsayer",
    name: "末日使者",
    type: "fabled",
    ability:
      "如果大于等于四名玩家存活，每名当前存活的玩家可以公开要求你杀死一名与他阵营相同的玩家。",
    fullDescription: "末日使者允许玩家牺牲他们的盟友以获取信息，缩短游戏时长。",
    ruleNotes:
      "每名玩家每局限使用一次。说书人必须杀死一名与使用者同阵营的存活玩家。",
    hidden: false,
  },
  {
    id: "fibbin",
    name: "佛吉",
    type: "fabled",
    ability: "每局游戏限一次，一名善良玩家可能会得知有问题的信息。",
    fullDescription: "佛吉为说书人提供一次给善良玩家错误信息的机会。",
    ruleNotes: "仅影响夜晚由说书人展示信息的能力，不影响被动能力。",
    hidden: false,
  },
  {
    id: "hells_librarian",
    name: "地狱图书管理员",
    type: "fabled",
    ability: "当说书人宣布安静时，仍在说话的玩家可能会遭遇一些不好的事情。",
    fullDescription: "地狱图书管理员帮助说书人维持游戏秩序。",
    ruleNotes: "说书人可在白天对不守秩序的玩家施加惩罚（中毒/醉酒/死亡）。",
    hidden: false,
  },
  {
    id: "buddhist",
    name: "佛教徒",
    type: "fabled",
    ability: "每个白天的前两分钟老玩家不能发言。",
    fullDescription: "佛教徒帮助新手玩家在有老玩家的游戏中获得更多发言机会。",
    ruleNotes: "受佛教徒影响的玩家在每个白天前两分钟不能发言。",
    hidden: false,
  },
  {
    id: "angel",
    name: "天使",
    type: "fabled",
    ability: "对新玩家的死亡负最大责任的人，可能会遭遇一些不好的事情。",
    fullDescription: "天使保护新手玩家，让他们在游戏中获得更好的体验。",
    ruleNotes: "被保护玩家死亡时，对其死负主要责任的人会受到惩罚。",
    hidden: false,
  },
  {
    id: "deus_ex_fiasco",
    name: "失败的上帝",
    type: "fabled",
    ability:
      "每局游戏至少一次，说书人将会出现失误，但会纠正并公开承认自己曾处理有误。",
    fullDescription:
      "失败的上帝给说书人一个台阶：允许说书人犯错并公开纠正，缓解说书人压力。",
    ruleNotes:
      "每局至少一次。说书人犯错后必须纠正并公开承认（2026-10-16 补登记：能力文件已存在，结算尚未接线）。",
    hidden: false,
  },
  {
    id: "ferryman",
    name: "摆渡人",
    type: "fabled",
    ability: "在游戏的最后一天，所有已死亡玩家会重新获得投票标记。",
    fullDescription: "摆渡人让死者在最后一天重新发声，避免终局只剩活人决策。",
    ruleNotes:
      "仅游戏最后一天生效；死亡玩家重获投票标记（2026-10-16 已接线：FabledPanel → FERRYMAN_LAST_DAY，真实重置死者幽灵票）。",
    hidden: false,
  },
  {
    id: "toymaker",
    name: "玩具匠",
    type: "fabled",
    ability:
      "恶魔可以在夜晚选择放弃攻击（每局游戏至少一次）。邪恶玩家照常获取初始信息。",
    fullDescription: "玩具匠给恶魔一个「手下留情」的选项，让对局节奏更可控。",
    ruleNotes:
      "恶魔放弃攻击（每局至少一次）；邪恶玩家照常获取初始信息（2026-10-16 补登记：能力文件早已存在，结算入口见 FabledPanel）。",
    hidden: false,
  },
  {
    id: "fiddler",
    name: "小提琴手",
    type: "fabled",
    ability:
      "每局游戏限一次，恶魔可以秘密选择一名对立阵营的玩家，所有玩家要表决：这两名玩家中谁的阵营获胜。（平局邪恶阵营获胜）",
    fullDescription: "小提琴手把终局交给一次公开表决，平局时邪恶阵营获胜。",
    ruleNotes:
      "每局限一次；表决由说书人主持，平局邪恶胜（2026-10-16 新增：PASSIVE 声明 + FabledPanel 入口）。",
    hidden: false,
  },
  {
    id: "duchess",
    name: "公爵夫人",
    type: "fabled",
    ability:
      "每个白天，三名玩家可以一起拜访你。当晚*，他们会得知他们之中有几个是邪恶的，但其中一人的信息是错的。",
    fullDescription: "公爵夫人为三人小组提供一次「有瑕疵」的邪恶统计信息。",
    ruleNotes:
      "三名玩家一起拜访；当晚他们得知组内邪恶数，但其中一人信息错误（2026-10-16 新增：PASSIVE 声明 + FabledPanel 入口）。",
    hidden: false,
  },
  {
    id: "djinn",
    name: "灯神",
    type: "fabled",
    ability: "使用灯神的相克规则。所有玩家都会知道其内容。",
    fullDescription:
      "灯神启用「相克规则」：一组针对本局角色的特殊互动规则，并向所有玩家公示。",
    ruleNotes:
      "启用相克规则并公示（2026-10-16 新增：PASSIVE 声明；对局内复用既有相克规则开关，不另起第二套）。",
    hidden: false,
  },
];

// 把寓言角色推入角色池
roles.push(...FABLED_ROLES);

// 官方旅行者（15 个，三套剧本各 5；数据源 json/wiki_crawl/parsed_roles.json）
export const TRAVELER_ROLES: Role[] = [
  {
    id: "bureaucrat",
    name: "官员",
    type: "traveler",
    ability:
      "每个夜晚，你要选择除你以外的一名玩家：明天白天，他的投票算作三票。",
    fullDescription: "官员可以给一名玩家的选择提供更多的票数。",
    script: "暗流涌动",
    docRef: "json/wiki_crawl/parsed_roles.json#官员",
  },
  {
    id: "beggar",
    name: "乞丐",
    type: "traveler",
    ability:
      "你只能使用投票标记才能投票。\n\n死亡的玩家可以将他的投票标记给你，如果他这么做，你会得知他的阵营。\n\n你不会中毒和醉酒。",
    fullDescription: "乞丐不能投票，除非有人给乞丐投票标记。",
    script: "暗流涌动",
    docRef: "json/wiki_crawl/parsed_roles.json#乞丐",
  },
  {
    id: "gunslinger",
    name: "枪手",
    type: "traveler",
    ability:
      "每个白天，当首次投票被统计后，你可以选择一名刚投过票的玩家：他死亡。",
    fullDescription: "枪手会杀死投票的玩家。",
    script: "暗流涌动",
    docRef: "json/wiki_crawl/parsed_roles.json#枪手",
  },
  {
    id: "thief",
    name: "窃贼",
    type: "traveler",
    ability:
      "每个夜晚，你要选择除你以外的一名玩家：明天白天他的投票会被算作负数。",
    fullDescription: "窃贼会从一名玩家那儿偷取投票权，使得他的投票以负数计算。",
    script: "暗流涌动",
    docRef: "json/wiki_crawl/parsed_roles.json#窃贼",
  },
  {
    // ⚠️ 2026-10-12 id 后缀锁宿主（元教训「同名 type 先锁宿主」）：
    //   官方 Scapegoat **只有 traveler 一版**（wiki_crawl roles_index：
    //   outsider 24 个无替罪羊）。data.ts 另有一条 id="scapegoat" 的
    //   outsider 条目（script「无名之墓」，约 865 行），系历史误植
    //   （官方无名之墓角色列表无替罪羊）⇒ traveler 正身改用
    //   scapegoat_traveler，与误植条目隔离；误植条目的删除留待
    //   独立批次（涉 scapegoat.ability.ts / 无名之墓 roleIds 连锁）。
    //   项目先例：saint_townsfolk（扩展镇民版后缀）。
    id: "scapegoat_traveler",
    name: "替罪羊",
    type: "traveler",
    ability: "如果你的阵营的一名玩家被处决，你可能会代替他被处决。",
    fullDescription: "替罪羊会代替一名盟友被处决。",
    script: "暗流涌动",
    docRef: "json/wiki_crawl/parsed_roles.json#替罪羊",
  },
  {
    id: "butcher",
    name: "屠夫",
    type: "traveler",
    ability: "每个白天，首次处决后，你可以再次发起提名。",
    fullDescription: "屠夫会允许每天发生第二次处决。",
    script: "梦殒春宵",
    docRef: "json/wiki_crawl/parsed_roles.json#屠夫",
  },
  {
    id: "bone_collector",
    name: "集骨者",
    type: "traveler",
    ability:
      "每局游戏限一次，在夜晚时*，你可以选择一名死亡的玩家：他重新获得能力直到下个黄昏。",
    fullDescription: "集骨者会给已死亡的玩家提供重新获得自身能力的机会。",
    script: "梦殒春宵",
    docRef: "json/wiki_crawl/parsed_roles.json#集骨者",
  },
  {
    id: "harlot",
    name: "流莺",
    type: "traveler",
    ability:
      "每个夜晚*，你要选择一名存活的玩家：如果他同意，你会得知他的角色，但是你们两个可能同时死亡。",
    fullDescription:
      "流莺会得知愿意揭露其角色的玩家角色，但他们都要为此冒巨大风险。",
    script: "梦殒春宵",
    docRef: "json/wiki_crawl/parsed_roles.json#流莺",
  },
  {
    id: "barista",
    name: "咖啡师",
    type: "traveler",
    ability:
      "每个夜晚，直至下个黄昏，由说书人二选一：1）一名玩家解除并免受醉酒和中毒影响，且会得知正确信息；2）一名玩家的能力可以生效两次。该玩家会得知是哪个效果。",
    fullDescription: "咖啡师要么使得玩家变得清醒且健康，要么允许他们行动两次。",
    script: "梦殒春宵",
    docRef: "json/wiki_crawl/parsed_roles.json#咖啡师",
  },
  {
    id: "deviant",
    name: "怪咖",
    type: "traveler",
    ability: "如果你表现得很有趣，当天你不能被流放。",
    fullDescription: "怪咖可以避免被流放，只要他能够在今天带来一些欢乐。",
    script: "梦殒春宵",
    docRef: "json/wiki_crawl/parsed_roles.json#怪咖",
  },
  {
    id: "apprentice",
    name: "学徒",
    type: "traveler",
    ability:
      "在你的首个夜晚，如果你是善良的，你会获得一个镇民角色的能力；如果你是邪恶的，你会获得一个爪牙角色的能力。",
    fullDescription: "学徒拥有一个镇民或者是爪牙的能力。",
    script: "黯月初升",
    docRef: "json/wiki_crawl/parsed_roles.json#学徒",
  },
  {
    id: "matron",
    name: "女舍监",
    type: "traveler",
    ability:
      "每个白天，你可以选择至多三对玩家交换座位。\n\n玩家不能离开座位私聊。",
    fullDescription: "女舍监能够选择让玩家应该坐在哪个座位。",
    script: "黯月初升",
    docRef: "json/wiki_crawl/parsed_roles.json#女舍监",
  },
  {
    id: "voudon",
    name: "巫毒师",
    type: "traveler",
    ability:
      "只有你和死亡的玩家可以投票，且投票不需要使用投票标记。忽略票数需要过半的要求。",
    fullDescription:
      "巫毒师能让已死亡的玩家像活着一样进行投票，但让存活的玩家不能投票。",
    script: "黯月初升",
    docRef: "json/wiki_crawl/parsed_roles.json#巫毒师",
  },
  {
    id: "judge",
    name: "法官",
    type: "traveler",
    ability:
      "每局游戏限一次，如果其他玩家发起了提名，你可以选择让本次提名直接执行处决或让投票无效。",
    fullDescription: "法官能够决定一次处决投票是否成功，无论谁投了多少票。",
    script: "黯月初升",
    docRef: "json/wiki_crawl/parsed_roles.json#法官",
  },
  {
    id: "bishop",
    name: "主教",
    type: "traveler",
    ability:
      "只有说书人可以发起提名。每个白天说书人至少要提名一名你对立阵营的玩家。",
    fullDescription:
      "主教使得所有玩家无法进行提名。取而代之的是由说书人来进行所有的提名。",
    script: "黯月初升",
    docRef: "json/wiki_crawl/parsed_roles.json#主教",
  },
  // ── 2026-12-10 W0-5：官方实验旅行者 3 个（不属 TB/BMR/SNV 三基础剧本）──
  {
    id: "gangster",
    name: "黑帮",
    type: "traveler",
    ability:
      "每个白天限一次，你可以杀死与你邻近的两名存活玩家中的一名，但需要另一边那个存活玩家同意。",
    fullDescription:
      "黑帮宣布使用能力并征求两名邻近存活玩家的意见；无论结果如何，当日不可再次使用。死亡邻近玩家跳过，分别取顺时针/逆时针最近存活玩家。",
    script: "实验性角色",
  },
  {
    id: "cacklejack",
    name: "笑匠",
    type: "traveler",
    ability: "每个白天，你要选择一名玩家：一名其他玩家会在当晚改变角色。",
    fullDescription:
      "笑匠选中的玩家获得“不是我”标记，当晚不会被换角；除首夜外，每个夜晚说书人选择另一名玩家替换为任意角色。",
    script: "实验性角色",
  },
  {
    id: "gnome",
    name: "侏儒",
    type: "traveler",
    ability:
      "当你加入游戏时，所有玩家会得知一名与你阵营相同的玩家。每当他被提名时，你可以杀死提名者。",
    fullDescription:
      "侏儒加入时指定一名同阵营同伴并公开；同伴每次被玩家提名时，侏儒可声明杀死提名者，提名与投票流程照常继续。流放旅行者不触发。",
    script: "实验性角色",
  },
];

// 把官方旅行者并入角色池（图鉴可查；不占剧本配比）
roles.push(...TRAVELER_ROLES);
