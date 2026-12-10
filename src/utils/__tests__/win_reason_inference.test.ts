import { describe, expect, it } from "vitest";
import { inferWinnerFromReason } from "../winReasonInference";

describe("winReasonInference · 终局胜方兜底", () => {
  it.each([
    ["恶魔已被彻底消灭", "good"],
    ["所有恶魔已被消灭，善良阵营获胜", "good"],
    ["存活人数仅剩 2 人", "evil"],
    ["存活玩家全为邪恶阵营，善良无法提名恶魔", "evil"],
    ["善良阵营存活人数不足以战胜军团，邪恶阵营获胜", "evil"],
  ])("%s ⇒ %s", (reason, expected) => {
    expect(inferWinnerFromReason(reason)).toBe(expected);
  });

  it("未知/空文案返回 null，不猜胜方", () => {
    expect(inferWinnerFromReason(null)).toBeNull();
    expect(inferWinnerFromReason("")).toBeNull();
    expect(inferWinnerFromReason("对局结束")).toBeNull();
  });
});
