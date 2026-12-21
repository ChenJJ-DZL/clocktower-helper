"use client";

import { useEffect, useMemo, useState } from "react";
import {
  roles as defaultRoles,
  type Role,
  type Script,
  type Seat,
} from "../../../app/data";
import { AdaptiveSeatGrid, SEAT_CARD_FONT } from "../common/AdaptiveSeatGrid";
import { AutoFitContent, SKILL_PAGE_AUTOFIT } from "../common/AutoFitContent";
import {
  CERENOVUS_NOTICE_PLAYER_SUBTITLE,
  getCerenovusNoticePlayerText,
} from "../../utils/cerenovusNotice";
import {
  CerenovusConfirmContent,
  CerenovusConfirmFooter,
  getCerenovusConfirmLabel,
} from "./CerenovusConfirmLayout";
import { ModalWrapper } from "./ModalWrapper";

export interface NightActionConfirmData {
  /** 角色中文名，如 "12号-投毒者" */
  roleName: string;
  /** 角色ID，如 "cerenovus" */
  roleId?: string;
  /** 行动描述，如 "选择一名玩家进行下毒" */
  actionDescription: string;
  /** 被选中的目标描述列表，如 ["3号", "5号"] */
  targetDescriptions?: string[];
  /** 附加提示，如中毒/醉酒警告 */
  extraNote?: string;
  /**
   * 🌙 说书人专属「完整在场名单（座位号 + 角色）」。
   *
   * 仅供**由说书人代操作**的步骤使用（当前唯一用例：军团夜杀 —— 军团玩家无需操作）。
   * 官方：军团「每个夜晚*，**可能**有一名玩家死亡」，谁死由说书人独立决定，
   * 因此说书人需要看到全员座位与角色才能判断。
   *
   * ⚠️ 安全约束：本字段**绝不可**出现在玩家自己操作的角色页上
   * （会泄漏其他玩家的身份）。只由 useNightActionHandler 在军团步骤注入，
   * 并配合 `storytellerFacing` 把页面的玩家隐私提示换成说书人提示。
   */
  storytellerRoster?: string[];
  /** 该页是否面向说书人（军团代操作等）；为 true 时不显示"角色已隐蔽"的玩家提示 */
  storytellerFacing?: boolean;
  /**
   * 🌀 A4：真恶魔专属提示 ——「疯子本夜选择了哪些玩家」。
   * 官方原文（json/wiki_crawl/parsed_roles.json「疯子」）：
   *   「真正的恶魔会知道疯子每个夜晚攻击了哪些玩家。」
   * 因此这条不是泄漏：它只出现在**真恶魔自己的行动页**上，且每个夜晚都要出现
   * （未选择时给出"本夜未选择"的明确文案）。由 useNightActionHandler 注入。
   */
  lunaticHint?: string;
  /**
   * 🌀 A4（座位高亮 · 2026-09-14 用户要求）：「疯子本夜选择了哪些座位」。
   *
   * 与 `lunaticHint` 同源、同时注入，但用途不同：
   * `lunaticHint` 是文案兜底，本字段是**结构化座位 ID**，
   * 用于把选人网格里对应座位的卡片改成
   * **紫色描边 + 紫色色块 + 座位号上「🌀 疯子目标」角标**，
   * 让真恶魔一眼看到"疯子选了谁"（旧版仅一行紫字，用户反馈不够明显）。
   *
   * 由 `useNightActionHandler` 经 `getLunaticTargetSeatIds()` 注入，
   * **仅真恶魔分支**有值；玩家自己的角色页永远为 undefined。
   */
  lunaticTargetIds?: number[];
  /** 目标选择配置 */
  targetLimit?: { min: number; max: number };
  /** 当前行动者座位ID（用于自身可选性判断） */
  actorSeatId?: number;
  /** 允许选自己吗（默认 true） */
  allowSelf?: boolean;
  /** 仅存活玩家可选（默认 false） */
  aliveOnly?: boolean;
  /** 初始已选中的目标ID列表 */
  initialSelectedTargets?: number[];
  /** 是否需要同时在当前弹窗中选择角色（洗脑师/奥赫/酿酒师等专属） */
  requiresRoleSelection?: boolean;
  /** 角色选择区域标题，默认为"请选择需要疯狂证明的角色（范围为当前剧本所有角色）" */
  roleSelectionTitle?: string;
  /** 剧本或可选角色列表 */
  availableRoles?: Role[];
  /** 🗣️ 造谣者：上一个白天记录的声明文本（夜间现场裁定真假） */
  gossipStatement?: string;
  /** 🗣️ 造谣者：白天暂选真假（仅作夜间默认值；夜间说书人可改判） */
  gossipDefaultTrue?: boolean;
  /** 剧本配置 */
  selectedScript?: Script | null;
  /** 初始已选中的角色ID */
  initialSelectedRoleId?: string;
  /**
   * 🧠 洗脑师：该座位当夜有待送达的洗脑告知。
   * 存在时确认页顶部额外渲染一张**纯玩家面**告知卡（只含"疯狂证明的对象角色"，
   * 不含洗脑师身份/座位号）。玩家视角的正式节点见 components/modals/CerenovusMadnessModal.tsx。
   */
  cerenovusNotice?: { targetId: number; roleName: string };
  /** 确认回调，接收选中的目标ID列表与选中的角色对象/ID */
  onConfirm: (
    selectedTargetIds?: number[],
    chosenRole?: Role | string | { gossipTrue: boolean }
  ) => void | Promise<void>;
  /** 取消回调 */
  onCancel: () => void;
}

interface NightActionConfirmModalProps {
  data: NightActionConfirmData | null;
  seats?: Seat[];
  availableRoles?: Role[];
  selectedScript?: Script | null;
  onConfirm: (
    selectedTargetIds?: number[],
    chosenRole?: Role | string | { gossipTrue: boolean }
  ) => void;
  onCancel: () => void;
}

const typeLabels: Record<string, string> = {
  townsfolk: "镇民",
  outsider: "外来者",
  minion: "爪牙",
  demon: "恶魔",
};

const typeColors: Record<string, string> = {
  townsfolk:
    "border-blue-500/50 text-blue-300 hover:border-blue-400 bg-blue-950/20 hover:bg-blue-900/40",
  outsider:
    "border-teal-500/50 text-teal-300 hover:border-teal-400 bg-teal-950/20 hover:bg-teal-900/40",
  minion:
    "border-orange-500/50 text-orange-300 hover:border-orange-400 bg-orange-950/20 hover:bg-orange-900/40",
  demon:
    "border-red-500/50 text-red-300 hover:border-red-400 bg-red-950/20 hover:bg-red-900/40",
};

const typeDotColors: Record<string, string> = {
  townsfolk: "bg-blue-400",
  outsider: "bg-teal-400",
  minion: "bg-orange-400",
  demon: "bg-red-400",
};

export function NightActionConfirmModal({
  data,
  seats = [],
  availableRoles,
  selectedScript,
  onConfirm,
  onCancel,
}: NightActionConfirmModalProps) {
  const [selectedTargets, setSelectedTargets] = useState<number[]>([]);
  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [gossipTrue, setGossipTrue] = useState<boolean>(
    data?.gossipDefaultTrue ?? false
  );

  /**
   * 🔴🔴 2026-10-22 修复（麻脸巫婆「选完角色确认按钮消失」的真因）
   *
   * 原实现：`useEffect(..., [data])` —— 依赖**整个 data 对象引用**。
   *   而这个弹窗的 data 由上层（`NIGHT_ACTION_CONFIRM`）在每次选座位 / 重渲染时
   *   重新构造 ⇒ `data` 引用变 ⇒ effect 重跑 ⇒ `setSelectedRoleId(null)`。
   *
   * 症状（两处一致）：
   *   · E2E：点角色胶囊后再点座位，已选角色被清空 ⇒ 「确认选择【X】」永远不会出现；
   *   · 手工：点完胶囊瞬间 UI 显示「已选角色:【钟表匠】」，但下一次渲染后回到「未选择」
   *     ⇒ 之前误判成「驱动器限制」，其实是**产品的状态被自己重置**。
   *
   * 修法：依赖收敛到「**弹窗身份**」三个字段（角色 + 座位 + 是否需选角色）。
   *   `data` 引用变化但身份不变时**不重置**，从而保住用户已选的角色。
   *   ⚠️ 不要改用 `useRef` 记 identity —— 本组件在每次开窗时都会卸载重挂，
   *      ref 本身就会重置；直接收敛依赖更直白。
   */
  const modalIdentity = [
    data?.roleId ?? "",
    // roleName 形如「11号-麻脸巫婆」⇒ 天然带座位号，能区分「同一角色不同座位」
    data?.roleName ?? "",
    String(data?.requiresRoleSelection ?? ""),
    // 造谣者：同座位不同夜晚的声明不同 ⇒ 纳入身份，切换声明时重置默认真假
    data?.gossipStatement ?? "",
  ].join("|");

  useEffect(() => {
    setIsSubmitting(false);
    if (data?.initialSelectedTargets) {
      setSelectedTargets(data.initialSelectedTargets);
    } else {
      setSelectedTargets([]);
    }
    if (data?.initialSelectedRoleId) {
      setSelectedRoleId(data.initialSelectedRoleId);
    } else {
      setSelectedRoleId(null);
    }
    setGossipTrue(data?.gossipDefaultTrue ?? false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalIdentity]);

  // 筛选已分配角色的座位，按座位号升序展示
  const seatedPlayers = useMemo(() => {
    return seats
      .filter((s) => s.role !== null && s.role !== undefined)
      .sort((a, b) => a.id - b.id);
  }, [seats]);


  const isRoleSelectorActive =
    data?.roleId === "cerenovus" ||
    data?.roleId === "ojo" ||
    data?.roleId === "brewer" ||
    data?.requiresRoleSelection === true;
  const isCerenovus = data?.roleId === "cerenovus";

  // 提取剧本内的所有角色列表（镇民、外来者、爪牙、恶魔，无论是否在场）
  const scriptRoles = useMemo(() => {
    if (!isRoleSelectorActive) return [];
    const sourceRoles =
      data?.availableRoles && data.availableRoles.length > 0
        ? data.availableRoles
        : availableRoles && availableRoles.length > 0
          ? availableRoles
          : defaultRoles;

    const script = data?.selectedScript || selectedScript;
    if (!script) return sourceRoles;

    const filtered = sourceRoles.filter((r: Role) => {
      return (
        r.script === script.name ||
        (script as any).roleIds?.includes(r.id) ||
        (script as any).roles?.some((sr: any) =>
          typeof sr === "string" ? sr === r.id : sr.id === r.id
        )
      );
    });

    return filtered.length > 0 ? filtered : sourceRoles;
  }, [
    isRoleSelectorActive,
    isCerenovus,
    data?.availableRoles,
    data?.selectedScript,
    availableRoles,
    selectedScript,
  ]);

  const rolesByType = useMemo(() => {
    const groups: Record<string, Role[]> = {
      townsfolk: [],
      outsider: [],
      minion: [],
      demon: [],
    };
    scriptRoles.forEach((r) => {
      if (groups[r.type]) {
        groups[r.type].push(r);
      } else {
        if (!groups[r.type]) groups[r.type] = [];
        groups[r.type].push(r);
      }
    });
    return groups;
  }, [scriptRoles]);

  const actorSeatIdForCount = data?.actorSeatId;
  const allowSelfForCount = data?.allowSelf ?? true;
  const aliveOnlyForCount = data?.aliveOnly ?? false;
  /**
   * 🛟 可选座位数：与下面 renderItem 的 `isDisabled` 判据**必须同源**
   *   （自己不允许 ⇒ 禁；aliveOnly 且已死 ⇒ 禁）。
   *   用途：min ≥ 1 但一个都选不了时，允许「无合法目标 ⇒ 跳过」，否则夜序死锁。
   *   ⚠️ Hooks 必须在条件早返回 `if (!data) return null` 之前无条件调用。
   */
  const selectableCount = useMemo(
    () =>
      seatedPlayers.filter(
        (s) =>
          !(
            (s.id === actorSeatIdForCount && allowSelfForCount === false) ||
            (s.isDead && aliveOnlyForCount === true)
          )
      ).length,
    [seatedPlayers, actorSeatIdForCount, allowSelfForCount, aliveOnlyForCount]
  );

  if (!data) return null;

  const {
    roleName,
    actionDescription,
    targetDescriptions = [],
    extraNote,
    storytellerRoster,
    storytellerFacing,
    lunaticHint,
    lunaticTargetIds,
    targetLimit,
    actorSeatId,
    allowSelf = true,
    aliveOnly = false,
  } = data;

  const min = targetLimit?.min ?? 0;
  const max = targetLimit?.max ?? 0;
  const needsTargetSelection = max > 0;
  /** 需要选目标、但场上没有任何合法目标 ⇒ 必须放行「跳过」 */
  const noLegalTarget =
    needsTargetSelection && min >= 1 && selectableCount === 0;

  /** 🌀 A4：疯子本夜选择的目标座位集合（O(1) 查询）。空集合时不做任何高亮。 */
  const lunaticTargetSet = new Set<number>(lunaticTargetIds ?? []);

  const handleToggleTarget = (seatId: number) => {
    setSelectedTargets((prev) => {
      if (prev.includes(seatId)) {
        return prev.filter((id) => id !== seatId);
      }
      if (max === 1) {
        return [seatId];
      }
      if (prev.length < max) {
        return [...prev, seatId];
      }
      // 若已达上限且 max > 1，移除首个并加入新选的
      return [...prev.slice(1), seatId];
    });
  };

  const isConfirmDisabled = isCerenovus
    ? selectedTargets.length !== 1 || !selectedRoleId
    : isRoleSelectorActive && !needsTargetSelection
      ? !selectedRoleId
      : (needsTargetSelection && selectedTargets.length < min && !noLegalTarget) ||
        (isRoleSelectorActive && !selectedRoleId);

  const rawTargetText = needsTargetSelection
    ? selectedTargets.length > 0
      ? `${selectedTargets.map((id) => `${id + 1}号`).join("、")}`
      : ""
    : targetDescriptions.length > 0
      ? targetDescriptions.join("、")
      : "";

  // 严格过滤占位符文本（如 "（信息获取 - 无目标）"、"（首夜信息 - 无目标）"、"无目标" 等）
  const isPlaceholderTarget =
    !rawTargetText ||
    rawTargetText.includes("无目标") ||
    rawTargetText.includes("信息获取") ||
    rawTargetText.includes("首夜信息");

  const targetText = isPlaceholderTarget ? "" : rawTargetText.trim();

  const chosenRoleObj = scriptRoles.find((r) => r.id === selectedRoleId);

  const handleConfirm = async () => {
    if (isSubmitting || isConfirmDisabled) return;
    setIsSubmitting(true);
    try {
      if (data?.roleId === "gossip") {
        await onConfirm(
          needsTargetSelection ? selectedTargets : undefined,
          { gossipTrue }
        );
      } else if (isRoleSelectorActive) {
        await onConfirm(
          needsTargetSelection ? selectedTargets : undefined,
          chosenRoleObj || selectedRoleId || undefined
        );
      } else {
        await onConfirm(needsTargetSelection ? selectedTargets : undefined);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ModalWrapper
      title={`🌙 ${roleName} - 行动确认`}
      widthRatio={0.98}
      maxWidthPx={1560}
      autoHeight
      onClose={onCancel}
      size="fullscreen90"
      className="w-[90vw] h-[90vh]"
      footer={
        /* 🧠 洗脑师：专属两态主按钮（未选全 → 灰显提示；选全 → 确认文案） */
        isCerenovus ? (
          <CerenovusConfirmFooter
            canConfirm={!isConfirmDisabled}
            isSubmitting={isSubmitting}
            label={getCerenovusConfirmLabel(
              selectedTargets,
              chosenRoleObj?.name || selectedRoleId
            )}
            onCancel={onCancel}
            onConfirm={handleConfirm}
          />
        ) : (
        <div className="flex flex-col gap-1.5 w-full">
          {/* 撤销提示：放在按钮正上方，避免再说一遍"本夜已执行"这类废话 */}
          <div className="text-center text-[20px] font-medium text-amber-300/90">
            {noLegalTarget
              ? "🛟 场上没有可选目标 —— 直接确认即视为「无人受影响」"
              : "⚠️ 撤销后可重新发动"}
          </div>
          <div className="flex gap-4 w-full">
            <button
              type="button"
              onClick={onCancel}
              className="flex-1 py-3 sm:py-4 rounded-xl bg-slate-700 hover:bg-slate-600 text-white font-bold transition text-base sm:text-lg shadow-md cursor-pointer"
            >
              撤销本次行动
            </button>
            <button
              type="button"
              disabled={isConfirmDisabled || isSubmitting}
              onClick={handleConfirm}
              className={`flex-1 py-3 sm:py-4 rounded-xl font-black transition text-base sm:text-lg shadow-lg ${
                isConfirmDisabled || isSubmitting
                  ? "bg-slate-800 text-slate-500 border border-slate-700/60 cursor-not-allowed opacity-60"
                  : "bg-blue-600 hover:bg-blue-500 text-white shadow-blue-600/40 ring-2 ring-blue-400 active:scale-[0.98] cursor-pointer"
              }`}
            >
              {isSubmitting
                ? "处理中..."
                : isRoleSelectorActive
                  ? !selectedRoleId
                    ? "请选择角色"
                    : `确认选择【${chosenRoleObj?.name || selectedRoleId}】`
                  : needsTargetSelection
                    ? selectedTargets.length === 0 && min === 0
                      ? "确认（不选目标）"
                      : `确认选择 (${selectedTargets.length}/${max})`
                    : "确认执行"}
            </button>
          </div>
        </div>
        )
      }
    >
      {data?.roleId === "gossip" ? (
        <div
          data-testid="gossip-judge-panel"
          className="mb-3 rounded-2xl border border-cyan-500/40 bg-cyan-950/30 p-4 text-white space-y-2"
        >
          <div className="text-sm font-bold text-cyan-200">
            🗣️ 造谣者夜间裁定 · 上个白天记录声明
          </div>
          <div className="text-base sm:text-lg font-semibold text-white break-words">
            「{data.gossipStatement || "（本白天未记录声明）"}」
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              data-testid="gossip-verdict-true"
              aria-pressed={gossipTrue === true}
              onClick={() => setGossipTrue(true)}
              className={`px-4 py-2 rounded-xl font-bold border text-sm cursor-pointer transition ${
                gossipTrue === true
                  ? "bg-emerald-600 border-emerald-400 text-white"
                  : "bg-slate-800 border-slate-600 text-slate-300 hover:bg-slate-700"
              }`}
            >
              声明为真（选 0–1 名玩家死亡）
            </button>
            <button
              type="button"
              data-testid="gossip-verdict-false"
              aria-pressed={gossipTrue === false}
              onClick={() => setGossipTrue(false)}
              className={`px-4 py-2 rounded-xl font-bold border text-sm cursor-pointer transition ${
                gossipTrue === false
                  ? "bg-rose-600 border-rose-400 text-white"
                  : "bg-slate-800 border-slate-600 text-slate-300 hover:bg-slate-700"
              }`}
            >
              声明为假（无事发生）
            </button>
          </div>
        </div>
      ) : null}
      {data?.cerenovusNotice ? (
        /* 🧠 被洗脑玩家当夜另有自身技能时的告知卡（合并显示，信息不丢）。
           纯玩家面：只有"疯狂证明的对象角色"，零行动者信息。 */
        <div
          data-testid="madness-notice-player"
          className="rounded-2xl border border-amber-500/40 bg-amber-950/30 p-6 text-center space-y-3 text-white"
        >
          <p className="text-xs font-bold tracking-widest text-slate-400">
            技能告知
          </p>
          <div className="text-5xl select-none">🧠</div>
          <h2
            data-testid="madness-notice-player-text"
            className="text-3xl font-black text-amber-100 leading-snug"
          >
            {getCerenovusNoticePlayerText(data.cerenovusNotice.roleName)}
          </h2>
          <p className="text-lg font-medium text-slate-300">
            {CERENOVUS_NOTICE_PLAYER_SUBTITLE}
          </p>
        </div>
      ) : null}

      {isCerenovus ? (
        /* 🧠 洗脑师专属紧凑布局：8 列（窄屏 5 列）目标网格 + 6 列角色胶囊网格。
           通用 AdaptiveSeatGrid 会把 15 个目标排成 3~5 列的大方块，
           洗脑师只需要"点一个座位 + 点一个角色"，不需要那么大的点击面。 */
        <div className="w-full flex flex-col gap-3">
          <p className="text-center text-base font-bold text-slate-300 px-2">
            💡 选 1 名目标 + 1 个疯狂角色：他明日白天必须疯狂扮演该角色，否则可能被处决。
          </p>
          <CerenovusConfirmContent
            seats={seatedPlayers}
            scriptRoles={scriptRoles}
            selectedTargets={selectedTargets}
            selectedRoleId={selectedRoleId}
            actorSeatId={data?.actorSeatId}
            onToggleTarget={handleToggleTarget}
            onSelectRole={setSelectedRoleId}
          />
        </div>
      ) : needsTargetSelection || isRoleSelectorActive ? (
        /* 有目标选择或角色选择交互时的布局 */
        <div className="space-y-4 text-white w-full flex flex-col h-full">
          {/* 顶部行动指引 */}
          <div className="text-center space-y-1.5 max-w-full">
            {isRoleSelectorActive ? (
              <div className="text-lg sm:text-xl md:text-2xl font-bold text-slate-100 break-words leading-relaxed px-2">
                确认为
                <span className="text-indigo-300 font-black">
                  【{roleName}】
                </span>
                选择角色：
                {selectedRoleId ? (
                  <span className="text-emerald-400 font-black">
                    【{chosenRoleObj?.name || selectedRoleId}】
                  </span>
                ) : (
                  <span className="text-slate-400 font-normal">
                    【请点选下方角色】
                  </span>
                )}
                吗？
              </div>
            ) : (
              <div className="text-lg sm:text-xl md:text-2xl font-bold text-slate-100 break-words leading-relaxed px-2">
                确认为
                {targetText && (
                  <span className="text-amber-400 font-black">
                    【{targetText}】
                  </span>
                )}
                <span className="text-indigo-300 font-black">
                  【{roleName}】
                </span>
                执行
                <span className="text-indigo-200"> "{actionDescription}"</span>
                吗？
              </div>
            )}
            {/* B1：这里原本写着「说书人可直接将本页面展示给该玩家…」——本页面会直接
                交给玩家点击，任何"说书人专属说明"都不应出现，故改为纯玩家提示。
                🌙 例外：军团夜杀等**说书人代操作**步骤（storytellerFacing）本就面向
                说书人，此时改为提示"请勿展示给玩家"，避免自相矛盾。 */}
            <p className="text-xs sm:text-sm text-slate-400">
              {storytellerFacing
                ? "🎙️ 本页面为说书人代操作步骤，含全部角色信息 —— 请勿展示给玩家。"
                : "💡 本页面只显示座位号，其他玩家的角色信息已完全隐蔽。"}
            </p>
          </div>

          {/* 选人交互网格 */}
          {needsTargetSelection && (
            <div className="pt-2 border-t border-slate-700/60 flex flex-col shrink-0">
              <div className="flex items-center justify-between mb-2 px-1 text-xs sm:text-sm">
                <span className="font-bold text-emerald-400 flex items-center gap-1.5">
                  <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                  请选择目标玩家（最少 {min} 人，最多 {max} 人）
                </span>
                <span className="text-slate-400 font-medium">
                  已选:{" "}
                  <b className="text-amber-400 text-sm sm:text-base font-black">
                    {selectedTargets.length}
                  </b>{" "}
                  / {max}
                </span>
              </div>

              {/* 按在场人数自适应列数 / 卡片尺寸 / 字号（与举手表决页同一套规则） */}
              {/* 🌀 pt-1：给首行「疯子目标」角标留出绝对定位的溢出空间 */}
              <AdaptiveSeatGrid
                count={seatedPlayers.length}
                gap={0.5}
                className="pt-1.5"
                renderItem={(index) => {
                  const seat = seatedPlayers[index];
                  const isSelected = selectedTargets.includes(seat.id);
                  const isSelf = seat.id === actorSeatId;
                  const isSelfDisabled = isSelf && allowSelf === false;
                  const isDeadDisabled = seat.isDead && aliveOnly === true;
                  const isDisabled = isSelfDisabled || isDeadDisabled;
                  // 🌀 A4：该座位是否为「疯子本夜选择的目标」——真恶魔专属高亮。
                  const isLunaticTarget = lunaticTargetSet.has(seat.id);

                  return (
                    <button
                      type="button"
                      disabled={isDisabled}
                      onClick={() => handleToggleTarget(seat.id)}
                      data-lunatic-target={isLunaticTarget ? "true" : undefined}
                      className={`relative w-full h-full px-1 rounded-2xl text-center border-2 font-bold transition-all flex flex-col items-center justify-center gap-0.5 select-none cursor-pointer active:scale-95 shadow-sm ${
                        isSelected
                          ? "bg-blue-600 border-blue-400 text-white shadow-lg shadow-blue-500/40 ring-2 ring-blue-400 scale-[1.02]"
                          : isDisabled
                            ? "bg-slate-900/40 border-slate-800 text-slate-600 opacity-40 cursor-not-allowed"
                            : isLunaticTarget
                              ? // 🌀 疯子目标：紫色描边 + 紫色色块（官方：真恶魔知道疯子攻击了谁）
                                "bg-fuchsia-700/80 border-fuchsia-400 text-fuchsia-50 shadow-lg shadow-fuchsia-500/40 ring-2 ring-fuchsia-400/70 hover:bg-fuchsia-600/80 hover:border-fuchsia-300"
                              : seat.isDead
                                ? "bg-slate-800/70 border-slate-700 text-slate-300 hover:bg-slate-700/80 hover:border-slate-600"
                                : "bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700 hover:border-slate-500"
                      }`}
                    >
                      {isLunaticTarget && (
                        <span
                          className="absolute -top-2 left-1/2 -translate-x-1/2 z-10 whitespace-nowrap rounded-full bg-fuchsia-500 text-white font-black px-1.5 shadow-md shadow-fuchsia-900/50 leading-tight"
                          style={{ fontSize: SEAT_CARD_FONT.tertiary }}
                        >
                          🌀 疯子目标
                        </span>
                      )}
                      <span
                        className="font-black whitespace-nowrap leading-none"
                        style={{ fontSize: SEAT_CARD_FONT.primary }}
                      >
                        {seat.id + 1}号
                      </span>
                      {isLunaticTarget ? (
                        <span
                          className="whitespace-nowrap leading-none text-fuchsia-200 font-bold"
                          style={{ fontSize: SEAT_CARD_FONT.tertiary }}
                        >
                          (疯子选中)
                        </span>
                      ) : seat.isDead ? (
                          <span
                            className="whitespace-nowrap leading-none text-red-400 font-normal"
                            style={{ fontSize: SEAT_CARD_FONT.tertiary }}
                          >
                            (已死亡)
                          </span>
                        ) : isSelf ? (
                          <span
                            className="whitespace-nowrap leading-none text-slate-300 font-normal"
                            style={{ fontSize: SEAT_CARD_FONT.tertiary }}
                          >
                            (自己)
                          </span>
                        ) : null /* 普通座位不显示任何角色信息：本弹窗会直接拿给玩家选人，必须隐蔽身份 */
                      }
                    </button>
                  );
                }}
              />
            </div>
          )}

          {/* 完整的剧本角色列表选择区域（洗脑师/奥赫/酿酒师专属） */}
          {isRoleSelectorActive && (
            <div className="pt-2 border-t border-slate-700/60 flex flex-col flex-1 min-h-0">
              <div className="flex items-center justify-between mb-2 px-1 text-xs sm:text-sm shrink-0">
                <span className="font-bold text-amber-400 flex items-center gap-1.5">
                  <span className="inline-block w-2 h-2 rounded-full bg-amber-400 animate-pulse"></span>
                  {data?.roleSelectionTitle ||
                    (isCerenovus
                      ? "请选择需要疯狂证明的角色（范围为当前剧本所有角色）"
                      : data?.roleId === "ojo"
                        ? "请选择想要击杀的角色（范围为当前剧本所有角色）"
                        : "请选择目标角色（范围为当前剧本所有角色）")}
                </span>
                <span className="text-slate-400 font-medium">
                  已选角色:{" "}
                  {selectedRoleId ? (
                    <b className="text-emerald-400 text-sm sm:text-base font-black">
                      【{chosenRoleObj?.name || selectedRoleId}】
                    </b>
                  ) : (
                    <span className="text-slate-500 font-normal">未选择</span>
                  )}
                </span>
              </div>

              <div className="overflow-y-auto flex-1 space-y-2.5 pr-1 max-h-[38vh]">
                {Object.entries(rolesByType).map(([type, rolesOfType]) => {
                  if (rolesOfType.length === 0) return null;
                  return (
                    <div key={type} className="space-y-1">
                      <div className="text-xs font-bold text-slate-400 flex items-center gap-1.5 px-0.5">
                        <span
                          className={`w-2 h-2 rounded-full ${typeDotColors[type] || "bg-slate-400"}`}
                        />
                        <span>{typeLabels[type] || type}</span>
                        <span className="text-slate-500 text-[11px]">
                          ({rolesOfType.length})
                        </span>
                      </div>
                      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2">
                        {rolesOfType.map((role) => {
                          const isRoleSelected = selectedRoleId === role.id;
                          return (
                            <button
                              key={role.id}
                              type="button"
                              /**
                               * ⭐ 2026-09-22 加稳定定位：供 E2E 在「必须选角色」的角色
                               *   （洗脑师 / 奥乔 / 酿酒师 / **哲学家**）上自动点选一个角色。
                               *   ⚠️ 不选角色的后果是「确认选择」按钮 **disabled**
                               *   ⇒ E2E 盲点"下一步"会**永远卡死**在此弹窗。
                               */
                              data-role-id={role.id}
                              onClick={() => setSelectedRoleId(role.id)}
                              className={`h-11 sm:h-12 px-2 rounded-xl text-center border font-bold transition-all text-xs sm:text-sm flex items-center justify-center cursor-pointer select-none active:scale-95 shadow-sm ${
                                isRoleSelected
                                  ? "bg-amber-600 border-amber-400 text-white shadow-lg shadow-amber-500/40 ring-2 ring-amber-400 scale-[1.03]"
                                  : `${typeColors[role.type] || "border-slate-700 text-slate-200 bg-slate-800"}`
                              }`}
                            >
                              <span className="truncate">{role.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {lunaticHint && (
            <div className="text-sm sm:text-base font-black text-fuchsia-100 bg-fuchsia-900/50 rounded-xl p-3 border-2 border-fuchsia-400/70 shadow-lg shadow-fuchsia-900/40 whitespace-pre-line">
              {lunaticHint}
            </div>
          )}

            {/* 🌙 说书人专属：完整在场名单（座位号 + 角色）。
                与下方「只显示座位号」的玩家提示互斥 —— 本块只在
                storytellerFacing 的代操作步骤（军团）出现。 */}
            {storytellerRoster && storytellerRoster.length > 0 ? (
              <div className="text-sm sm:text-base bg-slate-900/70 rounded-xl p-3 border border-amber-500/50">
                <div className="text-amber-300 font-bold mb-1.5">
                  🎙️ 说书人视角 · 完整在场名单（仅说书人可见，请勿展示给玩家）
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-0.5 text-slate-100">
                  {storytellerRoster.map((line, idx) => (
                    <div key={idx} className="truncate">
                      {line}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {extraNote && (
              <div className="text-xs sm:text-sm text-yellow-300 bg-yellow-950/40 rounded-xl p-3 border border-yellow-600/40">
                ⚠️ {extraNote}
            </div>
          )}
        </div>
      ) : (
        /* 无需选人时的信息角色确认布局（自适应大字号等比缩放） */
        <AutoFitContent
          {...SKILL_PAGE_AUTOFIT}
          className="p-2 sm:p-4 text-white"
        >
          <div className="flex flex-col items-center justify-center text-center space-y-6 w-max max-w-none px-6 py-4 my-auto">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-3xl bg-indigo-950/80 border-2 border-indigo-500/40 flex items-center justify-center text-3xl sm:text-4xl shadow-xl shadow-indigo-900/30 select-none">
              🌙
            </div>

            <div className="space-y-4">
              <div className="text-3xl sm:text-4xl md:text-5xl font-black text-slate-100 break-words leading-snug">
                确认为 <span className="text-indigo-300">【{roleName}】</span>{" "}
                执行行动
              </div>
              <div className="text-xl sm:text-2xl md:text-3xl font-bold text-amber-300 bg-slate-800/80 border border-slate-700/80 rounded-2xl py-3 px-6 shadow-inner break-words inline-block">
                "{actionDescription}"
              </div>
            </div>

            {/* ⚠️ P0 隐私（2026-09-13 用户指出）：本页会**直接给玩家看**，
                因此**不得**出现任何规则叙述 / 说书人操作指引。
                原先这里有一段
                  「💡 该角色能力为「夜间信息获取 / 自动结算」，无需由玩家点选目标。
                    点击下方【确认执行】后将计算并展示告知结果。」
                属于说书人侧说明，已删除；同类内容一律放 GameConsole 的「说书人Tips」。 */}

            {lunaticHint && (
              <div className="text-base sm:text-lg font-black text-fuchsia-100 bg-fuchsia-900/50 rounded-xl p-3 border-2 border-fuchsia-400/70 shadow-lg shadow-fuchsia-900/40 whitespace-pre-line w-max max-w-none break-words">
                {lunaticHint}
              </div>
            )}

            {extraNote && (
              <div className="text-sm sm:text-base text-yellow-300 bg-yellow-950/40 rounded-xl p-3 border border-yellow-600/40 w-max max-w-none break-words">
                ⚠️ {extraNote}
              </div>
            )}
          </div>
        </AutoFitContent>
      )}
    </ModalWrapper>
  );
}
