/**
 * Shared corruption predicate for legacy night dialogs so Console Guide
 * matches new_engine `abilityPriorityMiddleware` & `isActorDisabledByPoisonOrDrunk`.
 */
export function isDialogInfoCorrupted(
  seats: any[],
  playerSeatId: number,
  context: any
): boolean {
  const selfSeat = seats.find((s) => s?.id === playerSeatId);
  const byPredicate =
    Boolean(selfSeat) &&
    typeof context?.isActorDisabledByPoisonOrDrunk === "function" &&
    Boolean(context.isActorDisabledByPoisonOrDrunk(selfSeat));

  const disguisedAsTownsfolk =
    (selfSeat?.role?.id === "drunk" || selfSeat?.role?.id === "marionette") &&
    selfSeat?.charadeRole?.type === "townsfolk";
  const isTownsfolk =
    selfSeat?.role?.type === "townsfolk" || disguisedAsTownsfolk;
  const hasAliveVortox =
    Boolean(context?.vortoxWorld) ||
    Boolean(context?.isVortoxWorld) ||
    Boolean(context?.vortoxActive) ||
    seats.some((x: any) => x?.role?.id === "vortox" && !x.isDead);

  const selfCorrupted =
    Boolean(selfSeat) &&
    ((isTownsfolk && hasAliveVortox) ||
      Boolean(selfSeat.isDrunk) ||
      selfSeat.role?.id === "marionette" ||
      Boolean(
        (selfSeat.statusEffects ?? []).some((e: any) => e.type === "drunk")
      ) ||
      Boolean(
        (selfSeat.statusEffects ?? []).some((e: any) => e.type === "poisoned")
      ) ||
      Boolean(selfSeat.isPoisoned));

  return byPredicate || selfCorrupted;
}
