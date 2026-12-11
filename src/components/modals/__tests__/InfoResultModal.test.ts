import { describe, expect, test } from "vitest";
import { parseInfoResult } from "../../../utils/infoResultParser";

describe("parseInfoResult - 技能结果告知格式化", () => {
  test("守鸦人死亡前夜得知 - 说明在上方无冒号，下方大字显示完整结果", () => {
    const raw = "守鸦人在死亡前夜得知: 玩家 15(15号) 的角色是 【小恶魔】";
    const res = parseInfoResult(raw, "守鸦人");
    expect(res.prefix).toBe("守鸦人在死亡前夜得知");
    expect(res.result).toBe("15号的角色是【小恶魔】");
  });

  test("守鸦人受干扰告知", () => {
    const raw = "守鸦人【受干扰】在死亡前夜得知：玩家 3(3号) 的角色是【男爵】";
    const res = parseInfoResult(raw, "守鸦人");
    expect(res.prefix).toBe("守鸦人【受干扰】在死亡前夜得知");
    expect(res.result).toBe("3号的角色是【男爵】");
  });

  test("洗衣妇信息 - 第二行完整大字显示且省略冒号", () => {
    const raw = "5号-洗衣妇获得信息：6号和9号其中一位是【占卜师】";
    const res = parseInfoResult(raw, "5号-洗衣妇");
    expect(res.prefix).toBe("5号-洗衣妇获得信息");
    expect(res.result).toBe("6号和9号其中一位是【占卜师】");
  });

  test("洗衣妇信息（带内部冒号自动清除）", () => {
    const raw = "洗衣妇获得信息：7号和2号之中有一名是：【调查员】";
    const res = parseInfoResult(raw, "洗衣妇");
    expect(res.prefix).toBe("洗衣妇获得信息");
    expect(res.result).toBe("7号和2号之中有一名是【调查员】");
  });

  test("图书管理员信息 - 第二行完整大字显示", () => {
    const raw = "图书管理员获得信息：3号和5号之中有一名是【陌客】";
    const res = parseInfoResult(raw, "图书管理员");
    expect(res.prefix).toBe("图书管理员获得信息");
    expect(res.result).toBe("3号和5号之中有一名是【陌客】");
  });

  test("图书管理员无外来者", () => {
    const raw = "图书管理员获得信息：本局没有外来者";
    const res = parseInfoResult(raw, "图书管理员");
    expect(res.prefix).toBe("图书管理员获得信息");
    expect(res.result).toBe("【本局没有外来者】");
  });

  test("厨师纯数字", () => {
    const raw = "厨师获得信息：0";
    const res = parseInfoResult(raw, "厨师");
    expect(res.prefix).toBe("厨师获得信息");
    expect(res.result).toBe("【0】");
  });

  test("共情者纯数字", () => {
    const raw = "1";
    const res = parseInfoResult(raw, "共情者");
    expect(res.prefix).toBe("共情者获得信息");
    expect(res.result).toBe("【1】");
  });

  test("占卜师纯结果", () => {
    const res1 = parseInfoResult("有", "占卜师");
    expect(res1.prefix).toBe("占卜师获得信息");
    expect(res1.result).toBe("【有】");

    const res2 = parseInfoResult("没有", "占卜师");
    expect(res2.prefix).toBe("占卜师获得信息");
    expect(res2.result).toBe("【没有】");
  });

  test("送葬者处决信息", () => {
    const rawWithBracket = "送葬者得知：今天被处决的 4号 的角色是【贞洁者】";
    const res1 = parseInfoResult(rawWithBracket, "送葬者");
    expect(res1.prefix).toBe("送葬者得知");
    expect(res1.result).toBe("今天被处决的 4号的角色是【贞洁者】");

    const rawWithoutBracket = "送葬者获得信息：上一个白天被处决的玩家是镇长";
    const res2 = parseInfoResult(rawWithoutBracket, "送葬者");
    expect(res2.prefix).toBe("送葬者获得信息");
    expect(res2.result).toBe("上一个白天被处决的玩家是镇长");
  });

  test("带座位号角色名 - 自动将 prefix 升级为 X号-角色名且无冒号", () => {
    const raw = "厨师获得信息：0";
    const res = parseInfoResult(raw, "4号-厨师");
    expect(res.prefix).toBe("4号-厨师获得信息");
    expect(res.result).toBe("【0】");
  });

  test("带座位号角色名 - 纯数字结果", () => {
    const res = parseInfoResult("0", "4号-厨师");
    expect(res.prefix).toBe("4号-厨师获得信息");
    expect(res.result).toBe("【0】");
  });

  test("系统步骤 - 爪牙互认与恶魔互认（第一行小字角色步骤名，后几行大字纯座位号）", () => {
    const minionRaw = "恶魔是: 15号\n爪牙队友: 13号、14号";
    const res1 = parseInfoResult(minionRaw, "12号-爪牙互认");
    expect(res1.prefix).toBe("12号-爪牙互认");
    expect(res1.result).toBe("恶魔是: 15号\n爪牙队友: 13号、14号");

    const demonRaw =
      "爪牙是: 12号、13号、14号\n不在场伪装: 【占卜师】、【圣徒】、【管家】";
    const res2 = parseInfoResult(demonRaw, "15号-恶魔互认");
    expect(res2.prefix).toBe("15号-恶魔互认");
    expect(res2.result).toBe(
      "爪牙是: 12号、13号、14号\n不在场伪装: 【占卜师】、【圣徒】、【管家】"
    );
  });

  test("贵族信息 - 第二行完整大字显示且省略冒号", () => {
    const raw = "唤醒4号【贵族】，告知1号、2号、3号中含一名邪恶。";
    const res = parseInfoResult(raw, "4号-贵族");
    expect(res.prefix).toBe("4号-贵族获得信息");
    expect(res.result).toBe("1号、2号、3号中含一名邪恶");
  });

  test("筑梦师信息 - 第二行完整大字显示且省略冒号", () => {
    const raw = "唤醒9号【筑梦师】，告诉他3号的角色是【小恶魔】或【士兵】";
    const res = parseInfoResult(raw, "9号-筑梦师");
    expect(res.prefix).toBe("9号-筑梦师获得信息");
    expect(res.result).toBe("3号的角色是【小恶魔】或【士兵】");
  });

  test("骑士信息 - 第二行完整大字显示且省略冒号", () => {
    const raw = "唤醒8号【骑士】，告知2号和3号不是恶魔。";
    const res = parseInfoResult(raw, "8号-骑士");
    expect(res.prefix).toBe("8号-骑士获得信息");
    expect(res.result).toBe("2号和3号不是恶魔");
  });

  test("祖母信息 - 第二行完整大字显示且省略冒号", () => {
    const raw = "唤醒1号【祖母】，告诉他6号是你的孙子，角色是【僧侣】";
    const res = parseInfoResult(raw, "1号-祖母");
    expect(res.prefix).toBe("1号-祖母获得信息");
    expect(res.result).toBe("6号是你的孙子，角色是【僧侣】");
  });

  test("钟表匠信息 - 第二行完整大字显示", () => {
    const raw = "钟表匠获得信息：恶魔与爪牙之间的最近距离是 2";
    const res = parseInfoResult(raw, "12号-钟表匠");
    expect(res.prefix).toBe("12号-钟表匠获得信息");
    expect(res.result).toBe("恶魔与爪牙之间的最近距离是 2");
  });

  test("管家选择主人信息 - 单行简洁大字显示", () => {
    const raw1 = "管家（9号）选择【玩家 7(7号)】作为主人";
    const res1 = parseInfoResult(raw1, "9号-管家");
    expect(res1.prefix).toBe("9号-管家获得信息");
    expect(res1.result).toBe("选择【7号】作为主人");

    const raw2 = "选择【7号】作为主人";
    const res2 = parseInfoResult(raw2, "9号-管家");
    expect(res2.prefix).toBe("9号-管家获得信息");
    expect(res2.result).toBe("选择【7号】作为主人");
  });

  test("赏金猎人信息 - 直接完整显示【X号玩家是邪恶的】且无悬挂括号", () => {
    const raw1 = "2号玩家是邪恶的";
    const res1 = parseInfoResult(raw1, "5号-赏金猎人");
    expect(res1.prefix).toBe("5号-赏金猎人获得信息");
    expect(res1.result).toBe("2号玩家是邪恶的");

    const raw2 =
      "唤醒5号【赏金猎人】，指向2号玩家【罂粟种植者】（告诉他2号玩家是邪恶的）。";
    const res2 = parseInfoResult(raw2, "5号-赏金猎人");
    expect(res2.prefix).toBe("5号-赏金猎人获得信息");
    expect(res2.result).toBe("2号玩家是邪恶的");

    // 防御测试：去除意外的悬挂右括号
    const raw3 = "该玩家是邪恶阵营)";
    const res3 = parseInfoResult(raw3, "5号-赏金猎人");
    expect(res3.result).toBe("该玩家是邪恶阵营");
  });

  test("杂耍艺人信息 - 完整大字显示【得知的数字为X】", () => {
    const raw = "得知的数字为3";
    const res = parseInfoResult(raw, "6号-杂耍艺人");
    expect(res.prefix).toBe("6号-杂耍艺人获得信息");
    expect(res.result).toBe("得知的数字为3");

    const raw0 = "得知的数字为0";
    const res0 = parseInfoResult(raw0, "6号-杂耍艺人");
    expect(res0.prefix).toBe("6号-杂耍艺人获得信息");
    expect(res0.result).toBe("得知的数字为0");
  });

  test("图书管理员与调查员 0 外来者/0 爪牙 - 严格显示为（数字0）且括号闭合完整单行", () => {
    // 包含（手势 0）的标准引导文案
    const raw1 = "唤醒6号【图书管理员】，告诉他场上没有外来者在场（手势 0）。";
    const res1 = parseInfoResult(raw1, "6号-图书管理员");
    expect(res1.prefix).toBe("6号-图书管理员获得信息");
    expect(res1.result).toBe("场上没有外来者在场（数字0）");

    // 缺少右括号或手势无括号的异常文案
    const raw2 = "场上没有外来者在场（手势 0";
    const res2 = parseInfoResult(raw2, "6号-图书管理员");
    expect(res2.result).toBe("场上没有外来者在场（数字0）");

    // 调查员无爪牙文案
    const raw3 = "唤醒2号【调查员】，告诉他场上没有爪牙在场（手势 0）。";
    const res3 = parseInfoResult(raw3, "2号-调查员");
    expect(res3.prefix).toBe("2号-调查员获得信息");
    expect(res3.result).toBe("场上没有爪牙在场（数字0）");

    // 已经规范化的（数字0）文案保持不变，不得破坏
    const raw4 = "唤醒6号【图书管理员】，告诉他场上没有外来者在场（数字0）。";
    const res4 = parseInfoResult(raw4, "6号-图书管理员");
    expect(res4.prefix).toBe("6号-图书管理员获得信息");
    expect(res4.result).toBe("场上没有外来者在场（数字0）");

    // 🏹 赏金猎人阵营告知文案（官方首夜：告知其已属于邪恶阵营）
    const raw5 = "唤醒12号【侍女】，告知他：你已经属于邪恶阵营。";
    const res5 = parseInfoResult(raw5, "12号-阵营告知");
    expect(res5.prefix).toBe("12号-阵营告知获得信息");
    expect(res5.result).toBe("你已经属于邪恶阵营");
  });

  test("⭐ 行首系统标签 - 不得出现悬挂右括号（【双子告知】11号是镜像双子）", () => {
    // 🔴 现场（2026-09-24 用户实测 · 涡流+镜像双子 首夜结果页）：
    //   文本 `【双子告知】11号是镜像双子` 走过通用切分正则时，备选词里的 `告知`
    //   被非贪婪 `.*?` 在**标签内部**命中 ⇒ head=`【双子告知` / rest=`】11号是镜像双子`
    //   ⇒ 左括号被吞、右括号悬挂在结果行首，玩家看到「】11号是镜像双子」。
    const raw = "【双子告知】11号是镜像双子";
    const res = parseInfoResult(raw, "2号-双子告知");
    expect(res.prefix).toBe("2号-双子告知获得信息");
    expect(res.result).toBe("11号是镜像双子");
    // 双向断言：结果既不悬挂右括号，prefix 也不悬挂左括号
    expect(res.result.startsWith("】")).toBe(false);
    expect(res.prefix.endsWith("【")).toBe(false);
    // 🧹 且必须比旧实现更精简（旧 prefix 是「2号-双子告知(双子告知)获得信息」）
    expect(res.prefix).not.toContain("(双子告知)(双子告知)");
  });

  test("⭐ 双子告知 + 自身技能结果共存时，座位前缀不得被洗掉（筑梦师案例）", () => {
    // 🔴 现场（S09 首夜）：筑梦师恰好是对立双子 ⇒ 结果文本是两行
    //    「【双子告知】1号是镜像双子」+「筑梦师选择了7号位，得知：镜像双子 或 舞蛇人」。
    //    旧实现会把第二行开头连座位号一起洗掉，玩家侧看不到「看的是几号」。
    const raw =
      "【双子告知】1号是镜像双子\n筑梦师选择了7号位，得知：镜像双子 或 舞蛇人";
    const res = parseInfoResult(raw, "筑梦师");
    expect(res.prefix).toBe("");
    expect(res.result).toContain("【双子告知】1号是镜像双子");
    expect(res.result).toContain("筑梦师选择了7号位，得知：镜像双子 或 舞蛇人");
  });

  test("⭐ 反向对照：标签内**无**结果动词时不得接管（保留原冒号分割行为）", () => {
    // 涡流警示语：标签内无「告知/得知/获得信息/告诉」⇒ **不得**被行首标签分支接管，
    // 仍应走通用「冒号分割」⇒ 标签完整保留在 prefix、正文进 result。
    const raw = "【涡流全局扭曲中】：所有存活镇民获取的信息必须为假！";
    const res = parseInfoResult(raw, "涡流");
    expect(res.prefix).toContain("【涡流全局扭曲中】");
    expect(res.result).toBe("所有存活镇民获取的信息必须为假！");
    expect(res.result.startsWith("】")).toBe(false);
    expect(res.prefix.endsWith("【")).toBe(false);
  });

  test("⭐ 守卫：任何输入都不得产出「悬挂右括号」结果", () => {
    // 泛化守卫 —— 覆盖本次新增分支的爆炸半径：模拟多种带标签的系统文案。
    const cases = [
      "【双子告知】11号是镜像双子",
      "【阵营告知】你已经属于邪恶阵营",
      "【爪牙互认】恶魔是: 15号",
      "【恶魔互认】爪牙是: 12号、13号",
    ];
    for (const raw of cases) {
      const res = parseInfoResult(raw, "5号-测试");
      expect(res.result.startsWith("】"), `「${raw}」产出了悬挂右括号`).toBe(
        false
      );
      expect(res.prefix.endsWith("【"), `「${raw}」产出了悬挂左括号`).toBe(
        false
      );
    }
  });

  test("⭐ 对立双子与原本信息平等展示：字号一致，删除多余的「厨师获得信息：」", () => {
    const raw = "【双子告知】5号是镜像双子\n厨师获得信息：场上有 3 对相邻的邪恶玩家";
    const res = parseInfoResult(raw, "1号-厨师");
    // prefix 为空，不显示单独的小字
    expect(res.prefix).toBe("");
    // 多余的「厨师获得信息：」已被彻底清除
    expect(res.result).not.toContain("厨师获得信息");
    // 包含两行同等重要的正文内容
    expect(res.result).toBe("【双子告知】5号是镜像双子\n场上有 3 对相邻的邪恶玩家");
  });
});
