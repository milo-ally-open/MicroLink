export function moveSkillPickerIndex(current: number, optionCount: number, direction: "up" | "down"): number {
  if (optionCount <= 0) return 0;
  if (direction === "down") return (current + 1 + optionCount) % optionCount;
  return (current - 1 + optionCount) % optionCount;
}
