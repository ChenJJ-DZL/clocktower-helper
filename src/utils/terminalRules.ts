/**
 * 🏁 终局判据（第二版）：通用四条 + 专属胜利
 * ======================================================================
 * 第一版只认通用四条 ⇒ 真实结果里「圣徒被处决」「涡流平安日」「利维坦」
 * 这类**剧本/角色专属即时胜利**被误判成「终局没有依据」。
 * 实测：9 剧本矩阵 90001（暗流涌动，圣徒被处决）与 90008（游园惊梦，
 * 剧本固定天数自动获胜）双双报红 —— 那是判据太窄，不是游戏错了。
 *
 * 处理方式：专属胜利必须**有可读的胜因文案**（终局 UI「胜利依据」），
 * 且必须命中下列官方判因之一；拿不出胜因 ⇒ 仍然报红。
 */

import {
  type EvilTwinPairLike,
  resolveEvilTwinPair,
} from "./evilTwinHelper";

export interface TerminalSeatLike {
  id: number;
  isDead?: boolean | null;
  role?: { id?: string | null; type?: string | null } | null;
  /** 扁平表示（部分快照只有 roleType） */
  roleType?: string | null;
  /** 僵怖假死与醉毒（假死不算真死；醉毒则失去假死能力） */
  isZombuulTrulyDead?: boolean | null;
  isDrunk?: boolean | null;
  isPoisoned?: boolean | null;
  /** 镜像双子对立善良双子标记 */
  isGoodTwin?: boolean | null;
  /** 异端分子 / 哲学家获得等来源 */
  philosopherGainedRole?: string | null;
  grantedRoleId?: string | null;
}

export interface TerminalCheckInput {
  seats: readonly TerminalSeatLike[];
  /** UI 显示的胜方 */
  winner: "good" | "evil" | null;
  /** 终局 UI「胜利依据」文案（专属胜利必须靠它自证） */
  winReason?: string | null;
  /** 镜像双子显式配对 */
  evilTwinPair?: EvilTwinPairLike | null;
}

export interface TerminalCheckResult {
  ok: boolean;
  /** 按官方四条**独立算出**的胜方；null = 四条不适用（可能是专属胜利） */
  expected: "good" | "evil" | null;
  /** 是否由「剧本/角色专属规则」结算 */
  special: boolean;
  demonAlive: boolean;
  aliveCount: number;
  reason: string;
}

/**
 * 官方「即时胜利/失败」判因（来自 `app/gameLogic.ts` 的全部 reason 字面量）。
 * 这些可以在「恶魔仍存活且存活人数 > 2」时合法终局。
 */
const SPECIAL_WIN_PATTERNS: RegExp[] = [
  /落难少女/, // 爪牙猜中落难少女
  /呆瓜/, // 呆瓜误判
  /圣徒/, // 圣徒被处决
  /地精/, // 地精被处决
  /双子/, // 善良双子被处决
  /涡流/, // 涡流：今日无人被处决
  /利维坦/, // 利维坦：多次善良处决 / 第五个白天
  /恐惧之灵/, // 选定目标被处决
  /无神论者/, // 说书人被处决
  /军团/, // 军团存活阈值
  /所有玩家均已死亡/, // 全灭
  /自动获胜/, // 剧本级固定天数
  /和平获胜/, // 镇长 3 人平安日
  /仅剩三名玩家/, // 镇长三人存活且无人被处决（mayorRule 的胜因字面量）
  /猎手/, // 猎手击杀恶魔
  /主谋/, // 主谋额外一夜一昼
  /全为邪恶/, // 存活玩家全为邪恶（ONLY_EVIL_ALIVE）
  /异端分子/, // 异端分子胜负对调
  /异教领袖/, // 异教领袖入教一致
  /戏法师/, // 戏法师猜中全部邪恶
  /祖母/, // 祖母与利维坦剧本特殊判据
];

const typeOf = (s: TerminalSeatLike): string | null =>
  s.role?.type ?? s.roleType ?? null;

/** 旅行者与传奇不计入「存活人数」阈值（官方括注） */
function countsForThreshold(s: TerminalSeatLike): boolean {
  const t = typeOf(s);
  return t !== "traveler" && t !== "fabled";
}

export function verifyTerminalOutcome(
  input: TerminalCheckInput
): TerminalCheckResult {
  const seats = input.seats ?? [];
  // 僵怖假死：isDead=true 但未真正死亡且未醉/毒时仍占存活名额与恶魔存活
  const isZombuulFakeAlive = (s: TerminalSeatLike) =>
    s.role?.id === "zombuul" &&
    s.isDead === true &&
    s.isZombuulTrulyDead !== true &&
    s.isDrunk !== true &&
    s.isPoisoned !== true;
  const alive = seats.filter((s) => s.isDead !== true || isZombuulFakeAlive(s));
  const aliveCountable = alive.filter(countsForThreshold);
  const demonAlive = alive.some(
    (s) => typeOf(s) === "demon" || s.role?.id === "legion"
  );

  // 异端分子 / 戏子：胜负对调（只要在场即有效，含哲学家/能力获得者）
  const hereticActive = seats.some(
    (s) =>
      s.role?.id === "heretic" ||
      s.philosopherGainedRole === "heretic" ||
      s.grantedRoleId === "heretic"
  );
  const actorActive = seats.some(
    (s) =>
      s.role?.id === "actor" ||
      s.philosopherGainedRole === "actor" ||
      s.grantedRoleId === "actor"
  );

  // 镜像双子 + 善良双子双方存活时，阻断恶魔死后的善良胜利（官方：Good can't win if you both live.）
  const livingEvilTwin = alive.find(
    (s) =>
      s.role?.id === "evil_twin" &&
      s.isPoisoned !== true &&
      s.isDrunk !== true
  );
  let goodBlockedByEvilTwin = false;
  if (livingEvilTwin) {
    const twin = resolveEvilTwinPair(seats as any, input.evilTwinPair);
    const goodTwinLive = twin.goodTwinSeat
      ? seats.find((x) => x.id === twin.goodTwinSeat!.id)
      : undefined;
    if (twin.resolved && goodTwinLive && goodTwinLive.isDead !== true) {
      goodBlockedByEvilTwin = true;
    }
  }

  const goodWouldWin = !demonAlive && !goodBlockedByEvilTwin;
  const evilWouldWin = aliveCountable.length <= 2;

  const why = (input.winReason ?? "").trim();
  const specialHit = SPECIAL_WIN_PATTERNS.find((re) => re.test(why));
  /**
   * 专属胜利**优先于**通用四条，但仍必须校验证据与胜方方向一致（R-09）：
   * 防止「圣徒被处决（无异端/戏子）却判善良胜」等胜负反判被短路放过。
   */
  if (specialHit && input.winner !== null) {
    const inferredSpecialSide = ((): "good" | "evil" | null => {
      if (/所有军团.*彻底消灭/.test(why)) return "good";
      if (
        /落难少女|呆瓜|圣徒|地精|善良双子|涡流|全为邪恶|战胜军团/.test(why) ||
        (/利维坦/.test(why) && /第.*5|善良/.test(why)) ||
        /祖母/.test(why)
      ) {
        return "evil";
      }
      if (/无神论者|猎手/.test(why)) return "good";
      if (/所有玩家均已死亡/.test(why)) return demonAlive ? "evil" : "good";
      if (/和平获胜|仅剩三名玩家/.test(why)) {
        const mayorSeat = seats.find(
          (s) => s.role?.id === "mayor" && s.isDead !== true
        );
        if (mayorSeat) {
          return (mayorSeat as any).isEvilConverted ? "evil" : "good";
        }
      }
      if (/善良(阵营)?获胜/.test(why) && !/反转|对调/.test(why)) return "good";
      if (/邪恶(阵营)?获胜/.test(why) && !/反转|对调/.test(why)) return "evil";
      return null;
    })();

    if (
      inferredSpecialSide !== null &&
      !hereticActive &&
      !actorActive &&
      !/异端分子|戏子|反转|对调/.test(why) &&
      input.winner !== inferredSpecialSide
    ) {
      return {
        ok: false,
        expected: inferredSpecialSide,
        special: true,
        demonAlive,
        aliveCount: aliveCountable.length,
        reason: `专属胜因【${why}】指向 ${inferredSpecialSide}，但 UI 显示为 ${input.winner}`,
      };
    }

    return {
      ok: true,
      expected: null,
      special: true,
      demonAlive,
      aliveCount: aliveCountable.length,
      reason: `由专属规则结算（胜因：${why}）`,
    };
  }

  // ③ 双方同时达成 ⇒ 善良优先
  let expected: "good" | "evil" | null = goodWouldWin
    ? "good"
    : evilWouldWin
      ? "evil"
      : null;
  if (expected && hereticActive) {
    expected = expected === "good" ? "evil" : "good";
  }

  if (expected === null) {
    return {
      ok: false,
      expected: null,
      special: false,
      demonAlive,
      aliveCount: aliveCountable.length,
      reason:
        `终局时通用四条**都不成立**（恶魔${demonAlive ? "仍存活" : "已死"}、` +
        `可计存活 ${aliveCountable.length} 人），且没有可读的专属胜因` +
        `（当前胜因：${why || "空"}）⇒ 这个终局判定没有依据`,
    };
  }

  if (input.winner === null) {
    return {
      ok: false,
      expected,
      special: false,
      demonAlive,
      aliveCount: aliveCountable.length,
      reason: `按官方规则应判 ${expected}，但 UI 没有可读的胜方`,
    };
  }

  if (input.winner !== expected) {
    return {
      ok: false,
      expected,
      special: false,
      demonAlive,
      aliveCount: aliveCountable.length,
      reason:
        `胜方判反：UI 显示 ${input.winner}，按官方应为 ${expected}` +
        `（恶魔${demonAlive ? "存活" : "已死"}、可计存活 ${aliveCountable.length} 人）`,
    };
  }

  return {
    ok: true,
    expected,
    special: false,
    demonAlive,
    aliveCount: aliveCountable.length,
    reason: `与官方四条一致（${expected}）`,
  };
}
