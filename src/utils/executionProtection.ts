import type { Seat } from "../../app/data";

/**
 * 判定魔鬼代言人处决免死（无额外工具依赖，供 gameRules / bmrMechanics 共同复用而无循环依赖）
 */
export function isProtectedByDevilsAdvocate(
  seat: Seat | undefined | null
): boolean {
  if (!seat) return false;
  if ((seat as any).isExecutionProtected === true) return true;
  const effects = seat.statusEffects ?? [];
  return effects.some(
    (e: any) =>
      e.type === "execution_protected" || e.source === "devils_advocate"
  );
}
