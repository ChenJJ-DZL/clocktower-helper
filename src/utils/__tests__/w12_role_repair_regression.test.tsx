// @vitest-environment jsdom
/**
 * W12 全剧本全状态缺陷修复回归契约（L1–L3）
 *
 * 锁定本轮跨层修复的所有不变量，防止回退：
 *   1. 首夜/查验信息 Guide === Pipeline Result（含酒鬼/提线木偶伪装同源种子 + 0号位不丢 displayInfo）；
 *   2. 涡流存活下 Grandmother / Pilgrim / Priestess / Noble 100% 受干扰（且 Philosopher 不再被吞）；
 *   3. hasAbilityEvenDead 复活玩家在队列生成器与 commonPreCheckAlive 双端均放行；
 *   4. Gambler 首夜中止 + 玩家面不泄漏目标真实角色；Seamstress 语法无「否同一阵营」；
 *      Philosopher / Pit-Hag 产物均为中文角色名；Cannibal / Zombuul 字段兼容双命名；
 *   5. Shaman（灵言师）正式注册（FN=43）、确定性关键词与 Guide 一致且不出现「请执行行动」；
 *   6. Poisoner / Spy 单爪牙开局不再出现「，爪牙 。」且排除了提线木偶；
 *      Sage / Bounty Hunter / Balloonist / Evil Twin 引导语及结果契约正确；
 *   7. GameConsole 日间入口包含 Amnesiac 与 Engineer，且 Engineer 用后切为「已使用」；
 *   8. 扩展角色（Villager / Conjurer / Summoner / Widow / Lord of Typhon / Kazali /
 *      Missionary / Tinker / Riot）行为与死亡/中毒门控一致。
 */
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { roles, scripts } from "../../../app/data";
import { ConjurerGuessModal } from "../../components/modals/ConjurerGuessModal";
import { GameConsole } from "../../components/game/console/GameConsole";
import { ENGINE_CONFIG } from "../../hooks/useNightEngine";
import { getRoleDefinition } from "../../roles";
import {
  balloonistAbility,
  bounty_hunterAbility,
  cannibalAbility,
  conjurerAbility,
  evil_twinAbility,
  gamblerAbility,
  grandmotherAbility,
  initializeAbilityRegistry,
  investigatorAbility,
  kazaliAbility,
  knightAbility,
  lord_of_typhonAbility,
  missionaryAbility,
  nobleAbility,
  philosopherAbility,
  pilgrimAbility,
  pit_hagAbility,
  pixieAbility,
  priestessAbility,
  riotAbility,
  seamstressAbility,
  shamanAbility,
  stewardAbility,
  summonerAbility,
  tinkerAbility,
  villagerAbility,
  washerwomanAbility,
  widowAbility,
  zombuulAbility,
} from "../../roles/new_engine/abilityRegistry";
import { generateDynamicNightQueue } from "../dynamicQueueGenerator";
import { buildInfoMessage } from "../infoMessageBuilder";
import { isInformationRole } from "../informationRoles";
import { buildContextForNode } from "../invariantTesting/simulator";
import { runFullAbilityPipeline } from "../middlewarePipeline";
import { generateNightInfo } from "../nightInfoGenerator";

const r = (id: string) => {
  const found = roles.find((x) => x.id === id);
  if (!found) throw new Error(`Missing role in app/data: ${id}`);
  return found;
};

function mkSeat(
  id: number,
  roleId: string,
  extra: Record<string, any> = {}
): any {
  return {
    id,
    playerName: `${id + 1}号玩家`,
    role: r(roleId),
    charadeRole: null,
    isDead: false,
    isDrunk: false,
    isPoisoned: false,
    isProtected: false,
    statusEffects: [],
    statusDetails: [],
    ...extra,
  };
}

const pipe = (a: any) => ({
  preCheck: a.preCheck,
  calculate: a.calculate,
  stateUpdate: a.stateUpdate,
  postProcess: a.postProcess,
});

async function execAbility(
  ability: any,
  seats: any[],
  actorId: number,
  opts: {
    nightCount?: number;
    gamePhase?: "firstNight" | "night" | "day" | "dusk";
    targetIds?: number[];
    storytellerInput?: Record<string, any>;
    snapshotExtra?: Record<string, any>;
  } = {}
) {
  const nightCount = opts.nightCount ?? 1;
  const gamePhase =
    opts.gamePhase ?? (nightCount === 1 ? "firstNight" : "night");
  const snapshot: any = {
    seats,
    nightCount,
    gamePhase,
    statusEffects: {},
    reminders: [],
    log: [],
    ...(opts.snapshotExtra ?? {}),
  };
  const node: any = {
    seatId: actorId,
    roleId: ability.roleId,
    roleName: r(ability.roleId)?.name ?? ability.roleId,
    priority: 1,
    isFirstNightOnly: false,
    abilityId: ability.abilityId,
    wakeMessage: "",
    firstNightPriority: ability.firstNightPriority ?? null,
    otherNightPriority: ability.otherNightPriority ?? null,
    targetIds: opts.targetIds ?? [],
    processed: false,
    success: false,
    meta: {},
  };
  const ctx = buildContextForNode(snapshot, node, opts.targetIds ?? []);
  if (opts.storytellerInput) {
    ctx.storytellerInput = { ...opts.storytellerInput };
  }
  return runFullAbilityPipeline(pipe(ability), ctx);
}

beforeAll(() => {
  (globalThis as any).ResizeObserver =
    (globalThis as any).ResizeObserver ||
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  initializeAbilityRegistry();
});

afterEach(() => {
  cleanup();
});

describe("W12 修复回归 · 引导与结果同源 + 酒鬼/提线木偶对齐", () => {
  it("washerwoman / investigator / pixie 在常态与酒鬼伪装下 guide 与管道结果同源", async () => {
    const wwSeats = [
      mkSeat(0, "washerwoman"),
      mkSeat(1, "chef"),
      mkSeat(2, "empath"),
      mkSeat(3, "butler"),
      mkSeat(4, "imp"),
    ];
    const wwGuide =
      generateNightInfo(null, wwSeats, 0, "firstNight", null, 1)?.guide ?? "";
    const wwRes = await execAbility(washerwomanAbility, wwSeats, 0, {
      nightCount: 1,
    });
    const wr = wwRes.meta.abilityResult;
    expect(wwGuide).toContain(`${wr.seat1 + 1}号`);
    expect(wwGuide).toContain(`${wr.seat2 + 1}号`);
    expect(wwGuide).toContain(wr.roleName);

    // 酒鬼伪装成调查员（必须使用 effectiveRole.id = investigator 播种）
    const invDrunkSeats = [
      mkSeat(0, "drunk", {
        charadeRole: r("investigator"),
        isDrunk: true,
        statusEffects: [{ type: "drunk", permanent: true }],
      }),
      mkSeat(1, "poisoner"),
      mkSeat(2, "chef"),
      mkSeat(3, "butler"),
      mkSeat(4, "imp"),
    ];
    const invGuide =
      generateNightInfo(null, invDrunkSeats, 0, "firstNight", null, 1)?.guide ??
      "";
    const invRes = await execAbility(investigatorAbility, invDrunkSeats, 0, {
      nightCount: 1,
    });
    const ir = invRes.meta.abilityResult;
    expect(invGuide).toContain(`${ir.seat1 + 1}号`);
    expect(invGuide).toContain(`${ir.seat2 + 1}号`);
    expect(invGuide).toContain(ir.roleName);

    // 小精灵正常状态引导语与结果角色一致
    const pxSeats = [
      mkSeat(0, "pixie"),
      mkSeat(1, "chef"),
      mkSeat(2, "monk"),
      mkSeat(3, "imp"),
      mkSeat(4, "poisoner"),
    ];
    const pxGuide =
      generateNightInfo(null, pxSeats, 0, "firstNight", null, 1)?.guide ?? "";
    const pxRes = await execAbility(pixieAbility, pxSeats, 0, {
      nightCount: 1,
    });
    expect(pxGuide).toContain(pxRes.meta.abilityResult.roleName);
  });

  it("noble / knight / steward / bounty_hunter / shaman 引导语给出与结算一致的具体目标与关键词", async () => {
    // 贵族：即使 seat 0 被选进 3 人名单也不得因 !0 falsy 丢 displayInfo
    const nobleSeats = [
      mkSeat(0, "recluse"), // 故意放 0 号测试 falsy-0
      mkSeat(1, "noble"),
      mkSeat(2, "chef"),
      mkSeat(3, "empath"),
      mkSeat(4, "imp"),
    ];
    const nobleGuide =
      generateNightInfo(null, nobleSeats, 1, "firstNight", null, 1)?.guide ??
      "";
    const nobleRes = await execAbility(nobleAbility, nobleSeats, 1, {
      nightCount: 1,
    });
    const nr = nobleRes.meta.abilityResult;
    expect(nobleRes.meta.displayInfo?.log).toBeTruthy();
    expect(nobleGuide).toContain(`${nr.seat1 + 1}号`);
    expect(nobleGuide).toContain(`${nr.seat2 + 1}号`);
    expect(nobleGuide).toContain(`${nr.seat3 + 1}号`);

    // 骑士 & 事务官：引导语必须含与结算完全一致的座位号
    const ksSeats = [
      mkSeat(0, "knight"),
      mkSeat(1, "steward"),
      mkSeat(2, "chef"),
      mkSeat(3, "butler"),
      mkSeat(4, "imp"),
    ];
    const knightGuide =
      generateNightInfo(null, ksSeats, 0, "firstNight", null, 1)?.guide ?? "";
    const knightRes = await execAbility(knightAbility, ksSeats, 0, {
      nightCount: 1,
    });
    expect(knightGuide).toContain(
      `${knightRes.meta.abilityResult.seat1 + 1}号`
    );
    expect(knightGuide).toContain(
      `${knightRes.meta.abilityResult.seat2 + 1}号`
    );

    const stewardGuide =
      generateNightInfo(null, ksSeats, 1, "firstNight", null, 1)?.guide ?? "";
    const stewardRes = await execAbility(stewardAbility, ksSeats, 1, {
      nightCount: 1,
    });
    expect(stewardGuide).toContain(
      `${stewardRes.meta.abilityResult.targetId + 1}号`
    );
    expect(stewardRes.meta.displayInfo?.log).toContain(
      `${stewardRes.meta.abilityResult.targetId + 1}号`
    );

    // 赏金猎人：引导语指向玩家与管道一致
    const bhSeats = [
      mkSeat(0, "bounty_hunter"),
      mkSeat(1, "chef"),
      mkSeat(2, "poisoner"),
      mkSeat(3, "baron"),
      mkSeat(4, "imp"),
    ];
    const bhGuide =
      generateNightInfo(null, bhSeats, 0, "firstNight", null, 1)?.guide ?? "";
    const bhRes = await execAbility(bounty_hunterAbility, bhSeats, 0, {
      nightCount: 1,
    });
    expect(bhGuide).toContain(`${bhRes.meta.abilityResult.targetId + 1}号`);

    // 灵言师（shaman）：getRoleDefinition 可达、非 placeholder、与关键词结果一致
    expect(getRoleDefinition("shaman")).toBeDefined();
    const shSeats = [
      mkSeat(0, "shaman"),
      mkSeat(1, "chef"),
      mkSeat(2, "empath"),
      mkSeat(3, "butler"),
      mkSeat(4, "imp"),
    ];
    const shGuide =
      generateNightInfo(null, shSeats, 0, "firstNight", null, 1)?.guide ?? "";
    const shRes = await execAbility(shamanAbility, shSeats, 0, {
      nightCount: 1,
    });
    expect(shGuide).not.toContain("请执行行动");
    expect(shGuide).not.toContain("undefined");
    expect(shGuide).toContain(shRes.meta.abilityResult.keyword);
  });
});

describe("W12 修复回归 · 涡流 / 哲学家 / 死后保留能力", () => {
  it("grandmother / pilgrim / priestess / steward 在涡流存活时 100% 标为受干扰", async () => {
    const seats = [
      mkSeat(0, "grandmother", { grandmotherTargetId: 1 }),
      mkSeat(1, "chef"),
      mkSeat(2, "pilgrim"),
      mkSeat(3, "priestess"),
      mkSeat(4, "steward"),
      mkSeat(5, "vortox"),
      mkSeat(6, "noble"),
    ];
    for (const [ability, idx] of [
      [grandmotherAbility, 0],
      [pilgrimAbility, 2],
      [priestessAbility, 3],
      [stewardAbility, 4],
      [nobleAbility, 6],
    ] as const) {
      const res = await execAbility(ability, seats, idx, { nightCount: 1 });
      expect(
        res.meta.isCorrupted,
        `${ability.roleId} 涡流下必须标记 isCorrupted`
      ).toBe(true);
    }
  });

  it("philosopher 不再被当作纯信息角色替换，产物使用中文角色名", async () => {
    expect(isInformationRole("philosopher")).toBe(false);
    const seats = [
      mkSeat(0, "philosopher"),
      mkSeat(1, "chef"),
      mkSeat(2, "empath"),
      mkSeat(3, "vortox"),
      mkSeat(4, "poisoner"),
    ];
    const res = await execAbility(philosopherAbility, seats, 0, {
      nightCount: 1,
      storytellerInput: { chosenRoleId: "dreamer" },
    });
    expect(res.aborted).toBe(false);
    expect(res.meta.displayInfo?.log).toContain("筑梦师");
    expect(res.meta.displayInfo?.log).not.toContain("dreamer");
  });

  it("hasAbilityEvenDead（集骨者归来）同时放行夜序入队与 commonPreCheckAlive", async () => {
    const seats = [
      mkSeat(0, "empath", { isDead: true, hasAbilityEvenDead: true }),
      mkSeat(1, "chef", { isDead: true, hasAbilityEvenDead: false }),
      mkSeat(2, "imp"),
      mkSeat(3, "poisoner"),
    ];
    const q = generateDynamicNightQueue(
      ENGINE_CONFIG.fullNightOrder,
      {
        seats,
        nightCount: 2,
        gamePhase: "night",
        hasCompletedFirstNight: true,
        todayExecutedId: null,
        deadThisNight: [],
      } as any,
      { isFirstNight: false }
    );
    expect(q.some((n) => n.seatId === 0)).toBe(true);
    expect(q.some((n) => n.seatId === 1)).toBe(false);

    const resAlive = await execAbility(
      missionaryAbility,
      [
        mkSeat(0, "missionary", { isDead: true, hasAbilityEvenDead: true }),
        mkSeat(1, "imp"),
      ],
      0,
      { nightCount: 2, targetIds: [1] }
    );
    expect(resAlive.aborted).toBe(false);
  });
});

describe("W12 修复回归 · 赌徒 / 女裁缝 / 麻脸巫婆 / 食人族 / 僵怖 / 投毒 / 间谍 / 贤者 / 气球", () => {
  it("gambler 首夜中止，且次夜 displayInfo 不泄漏目标真实角色", async () => {
    const seats = [
      mkSeat(0, "gambler"),
      mkSeat(1, "chef"),
      mkSeat(2, "imp"),
      mkSeat(3, "butler"),
    ];
    const fnRes = await execAbility(gamblerAbility, seats, 0, {
      nightCount: 1,
      gamePhase: "firstNight",
      targetIds: [1],
      storytellerInput: { guessedRole: "empath" },
    });
    expect(fnRes.aborted).toBe(true);

    const onRes = await execAbility(gamblerAbility, seats, 0, {
      nightCount: 2,
      gamePhase: "night",
      targetIds: [1],
      storytellerInput: { guessedRole: "empath" },
    });
    expect(onRes.aborted).toBe(false);
    expect(onRes.meta.displayInfo?.log).not.toContain("厨师");
    expect(onRes.meta.abilityLog).toContain("厨师");
  });

  it("seamstress 无错别字、pit_hag 含中文目标角色与 displayInfo、cannibal/zombuul 双字段兼容", async () => {
    const seamSeats = [
      mkSeat(0, "seamstress"),
      mkSeat(1, "chef"),
      mkSeat(2, "empath"),
      mkSeat(3, "imp"),
    ];
    const seamRes = await execAbility(seamstressAbility, seamSeats, 0, {
      nightCount: 1,
      targetIds: [1, 3],
    });
    expect(seamRes.meta.displayInfo?.log).toContain("不是同一阵营");
    expect(seamRes.meta.displayInfo?.log).not.toContain("否同一阵营");

    const pitSeats = [
      mkSeat(0, "pit_hag"),
      mkSeat(1, "chef"),
      mkSeat(2, "imp"),
    ];
    const pitRes = await execAbility(pit_hagAbility, pitSeats, 0, {
      nightCount: 2,
      targetIds: [1],
      storytellerInput: { newRoleId: "oracle" },
    });
    expect(pitRes.meta.displayInfo?.log).toContain("神谕者");

    const canRes = await execAbility(
      cannibalAbility,
      [
        mkSeat(0, "cannibal"),
        mkSeat(1, "chef", { isDead: true }),
        mkSeat(2, "imp"),
      ],
      0,
      { nightCount: 2, snapshotExtra: { todayExecutedId: 1 } }
    );
    expect(canRes.meta.abilityResult.lastExecutedPlayerId).toBe(1);
    expect(canRes.meta.abilityResult.gainedRoleId).toBe("chef");

    const zbRes = await execAbility(
      zombuulAbility,
      [
        mkSeat(0, "zombuul", { isDead: true, isZombuulTrulyDead: true }),
        mkSeat(1, "chef"),
        mkSeat(2, "empath"),
      ],
      0,
      { nightCount: 2, targetIds: [1] }
    );
    expect(zbRes.aborted).toBe(true);
  });

  it("poisoner / spy 单爪牙无「，爪牙 。」尾缀，且不泄漏提线木偶", () => {
    const seats = [
      mkSeat(0, "poisoner"),
      mkSeat(1, "marionette", { charadeRole: r("chef") }),
      mkSeat(2, "imp"),
      mkSeat(3, "empath"),
    ];
    const pGuide =
      generateNightInfo(null, seats, 0, "firstNight", null, 1)?.guide ?? "";
    expect(pGuide).not.toContain("爪牙 。");
    expect(pGuide).not.toContain("2号");

    const spySeats = [
      mkSeat(0, "spy"),
      mkSeat(1, "marionette", { charadeRole: r("chef") }),
      mkSeat(2, "imp"),
      mkSeat(3, "empath"),
    ];
    const sGuide =
      generateNightInfo(null, spySeats, 0, "firstNight", null, 1)?.guide ?? "";
    expect(sGuide).not.toContain("爪牙 。");
    expect(sGuide).not.toContain("2号");
  });

  it("sage 给出两名玩家（含恶魔）而非「没有恶魔死亡」，balloonist 产出完整 displayInfo.log", async () => {
    const seats = [
      mkSeat(0, "sage"),
      mkSeat(1, "chef"),
      mkSeat(2, "empath"),
      mkSeat(3, "imp"),
    ];
    const sageMsg =
      buildInfoMessage("sage", { seats, selfId: 0, nightCount: 2 }) ?? "";
    expect(sageMsg).not.toContain("没有恶魔死亡");
    expect(sageMsg).toContain("4号");

    const balRes = await execAbility(
      balloonistAbility,
      [mkSeat(0, "balloonist"), mkSeat(1, "chef"), mkSeat(2, "imp")],
      0,
      { nightCount: 1 }
    );
    expect(balRes.meta.displayInfo?.log).toContain("号");
    expect(balRes.meta.displayInfo?.playerFacingLog).toContain("号");
  });

  it("evil_twin 在第2夜直调时应中止", async () => {
    const res = await execAbility(
      evil_twinAbility,
      [mkSeat(0, "evil_twin"), mkSeat(1, "chef"), mkSeat(2, "imp")],
      0,
      { nightCount: 2, gamePhase: "night" }
    );
    expect(res.aborted).toBe(true);
  });
});

describe("W12 修复回归 · 控制台日间入口 + 扩展角色门控与结算", () => {
  it("GameConsole 在白天展示 amnesiac 与 engineer 按钮，且 engineer 用后显示已使用", () => {
    const seats = [
      mkSeat(0, "amnesiac"),
      mkSeat(1, "engineer"),
      mkSeat(2, "chef"),
      mkSeat(3, "imp"),
    ];
    render(
      <GameConsole
        gamePhase={"day" as any}
        nightCount={1}
        seats={seats as any}
        handleDayAbility={() => {}}
      />
    );
    const btns = Array.from(
      document.querySelectorAll('[data-testid="start-day-ability-button"]')
    ).map((b) => (b.textContent ?? "").trim());
    expect(btns).toContain("使用 失忆者");
    expect(btns).toContain("使用 工程师");

    cleanup();
    const usedSeats = [
      mkSeat(1, "engineer", { statusDetails: ["engineer 一次性能力已用"] }),
      mkSeat(2, "chef"),
      mkSeat(3, "imp"),
    ];
    render(
      <GameConsole
        gamePhase={"day" as any}
        nightCount={1}
        seats={usedSeats as any}
        handleDayAbility={() => {}}
      />
    );
    const usedBtns = document.querySelectorAll(
      '[data-testid="view-day-ability-result-button"]'
    );
    expect(usedBtns.length).toBe(1);
  });

  it("missionary / tinker / riot 在施法者已死亡时均应中止", async () => {
    for (const ability of [missionaryAbility, tinkerAbility, riotAbility]) {
      const deadSeats = [
        mkSeat(0, ability.roleId, { isDead: true }),
        mkSeat(1, "chef"),
        mkSeat(2, "imp"),
      ];
      const res = await execAbility(ability, deadSeats, 0, {
        nightCount: 2,
        targetIds: [1],
      });
      expect(res.aborted, `${ability.roleId} 死后必须中止`).toBe(true);
    }
  });

  it("villager / summoner / widow / lord_of_typhon / kazali / conjurer 按官方语义执行与门控", async () => {
    // 村夫正确统计 s.role?.id 并产中文 displayInfo
    const vilSeats = [
      mkSeat(0, "villager"),
      mkSeat(1, "villager", { statusDetails: ["villager_drunk"] }),
      mkSeat(2, "imp"),
    ];
    const vilRes = await execAbility(villagerAbility, vilSeats, 0, {
      nightCount: 1,
      storytellerInput: { targetSeatId: 2 },
    });
    expect(vilRes.meta.abilityResult.isEvil).toBe(true);
    expect(vilRes.meta.displayInfo?.log).toContain("3号");

    // 召唤师：第1夜给伪装，第2夜中止，第3夜可指定非 imp 恶魔并落 seats
    const sumSeats = [
      mkSeat(0, "summoner"),
      mkSeat(1, "chef"),
      mkSeat(2, "empath"),
    ];
    const s1 = await execAbility(
      sumSeats ? summonerAbility : summonerAbility,
      sumSeats,
      0,
      {
        nightCount: 1,
        gamePhase: "firstNight",
      }
    );
    expect(s1.aborted).toBe(false);
    expect(s1.meta.abilityResult.isFirstNightBluffs).toBe(true);
    const s2 = await execAbility(summonerAbility, sumSeats, 0, {
      nightCount: 2,
      gamePhase: "night",
      targetIds: [1],
    });
    expect(s2.aborted).toBe(true);
    const s3 = await execAbility(summonerAbility, sumSeats, 0, {
      nightCount: 3,
      gamePhase: "night",
      targetIds: [1],
      storytellerInput: { newRoleId: "fang_gu" },
    });
    expect(s3.aborted).toBe(false);
    expect(s3.snapshot.seats[1].role.id).toBe("fang_gu");

    // 寡妇：读取 s.role、产魔典、令目标真实中毒、通知善良玩家
    const wSeats = [
      mkSeat(0, "widow"),
      mkSeat(1, "chef"),
      mkSeat(2, "empath"),
      mkSeat(3, "imp"),
    ];
    const wRes = await execAbility(widowAbility, wSeats, 0, {
      nightCount: 1,
      targetIds: [1],
    });
    expect(wRes.meta.abilityResult.goodRoles.length).toBe(2);
    expect(wRes.snapshot.seats[1].isPoisoned).toBe(true);
    expect(wRes.snapshot.widowNotifiedGoodSeatId).not.toBeNull();

    // 堤丰之首 & 卡扎力：第2夜真杀，中毒时不杀
    const lotSeats = [
      mkSeat(0, "lord_of_typhon"),
      mkSeat(1, "chef"),
      mkSeat(2, "poisoner"),
    ];
    const lotRes = await execAbility(lord_of_typhonAbility, lotSeats, 0, {
      nightCount: 2,
      targetIds: [1],
    });
    expect(lotRes.snapshot.seats[1].isDead).toBe(true);

    const kzSeats = [
      mkSeat(0, "kazali"),
      mkSeat(1, "chef"),
      mkSeat(2, "poisoner"),
    ];
    const kzPoisoned = kzSeats.map((s, i) =>
      i === 0
        ? { ...s, isPoisoned: true, statusEffects: [{ type: "poisoned" }] }
        : s
    );
    const kzRes = await execAbility(kazaliAbility, kzPoisoned, 0, {
      nightCount: 2,
      targetIds: [1],
    });
    expect(kzRes.snapshot.seats[1].isDead).toBe(false);

    // 戏法师（Alsaahir）：全中全部邪恶触发善良获胜
    const conjSeats = [
      mkSeat(0, "conjurer"),
      mkSeat(1, "chef"),
      mkSeat(2, "poisoner"),
      mkSeat(3, "imp"),
    ];
    const conjRes = await execAbility(conjurerAbility, conjSeats, 0, {
      nightCount: 2,
      gamePhase: "day",
      storytellerInput: { guessedDemonIds: [3], guessedMinionIds: [2] },
    });
    expect(conjRes.meta.abilityResult.goodWinTriggered).toBe(true);
    expect(conjRes.snapshot.goodWins).toBe(true);
  });

  it("GameConsole 展示 cult_leader 白天按钮、lil_monsta 照看者及 yaggababble 短语/说出次数卡片", () => {
    const seats = [
      mkSeat(0, "cult_leader"),
      mkSeat(1, "yaggababble"),
      mkSeat(2, "lil_monsta"),
      mkSeat(3, "poisoner", { isLilMonstaHolder: true }),
    ];
    let spoken = 0;
    render(
      <GameConsole
        gamePhase={"day" as any}
        nightCount={2}
        seats={seats as any}
        lilMonstaHolder={3}
        yaggababblePhrase="秘密短语测试"
        yaggababbleSpokenCountToday={spoken}
        onUpdateYaggababbleSpokenCount={(delta) => {
          if (delta === 1) spoken += 1;
        }}
        handleDayAbility={() => {}}
      />
    );
    const bodyText = document.body.textContent ?? "";
    expect(bodyText).toContain("小怪宝当前照看者：【4号】");
    expect(bodyText).toContain("牙噶巴卜秘密短语：【秘密短语测试】");
    const btns = Array.from(
      document.querySelectorAll('[data-testid="start-day-ability-button"]')
    ).map((b) => (b.textContent ?? "").trim());
    expect(btns).toContain("使用 异教领袖");

    const incBtn = document.querySelector(
      '[data-testid="yaggababble-spoken-inc"]'
    ) as HTMLButtonElement | null;
    expect(incBtn).not.toBeNull();
    incBtn?.click();
    expect(spoken).toBe(1);
  });

  it("戏法师白天入口：控制台渲染「使用 戏法师」，猜测面板收集恶魔/爪牙分类", () => {
    const seats = [
      mkSeat(0, "conjurer"),
      mkSeat(1, "chef"),
      mkSeat(2, "poisoner"),
      mkSeat(3, "imp"),
    ];
    render(
      <GameConsole
        gamePhase={"day" as any}
        nightCount={2}
        seats={seats as any}
        handleDayAbility={() => {}}
      />
    );
    const btns = Array.from(
      document.querySelectorAll('[data-testid="start-day-ability-button"]')
    ).map((b) => (b.textContent ?? "").trim());
    expect(btns).toContain("使用 戏法师");

    cleanup();
    let got: { demon: number[]; minion: number[] } | null = null;
    render(
      <ConjurerGuessModal
        seatId={0}
        seats={seats as any}
        onConfirm={(demon, minion) => {
          got = { demon, minion };
        }}
        onCancel={() => {}}
      />
    );
    fireEvent.click(
      document.querySelector(
        '[data-testid="conjurer-demon-3"]'
      ) as HTMLButtonElement
    );
    fireEvent.click(
      document.querySelector(
        '[data-testid="conjurer-minion-2"]'
      ) as HTMLButtonElement
    );
    fireEvent.click(
      document.querySelector(
        '[data-testid="conjurer-guess-confirm"]'
      ) as HTMLButtonElement
    );
    expect(got).toEqual({ demon: [3], minion: [2] });
  });
});
