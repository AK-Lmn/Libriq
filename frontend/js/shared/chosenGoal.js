// Every account starts with a stored goal of 12. It counts only once the reader has chosen it:
// by saving a goal, or by having a different number from before that was recorded.
const DEFAULT_YEARLY = 12;

export function chosenGoal(goals, onboarding) {
  const chosen = Boolean(onboarding?.goalSet) || (goals?.yearly || 0) !== DEFAULT_YEARLY;
  return chosen ? goals : { ...goals, yearly: 0 };
}
