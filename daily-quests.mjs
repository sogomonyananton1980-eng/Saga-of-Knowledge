// Через день авторский квест сменяется вопросом из контрольных тестов.
export function curatedQuestOn(day, quests) {
  if (!quests.length) return undefined;
  const days = Date.parse(day) / 86_400_000;
  const cycle = quests.length * 2;
  const position = ((days % cycle) + cycle) % cycle;
  return position % 2 === 1 ? quests[(position - 1) / 2] : undefined;
}
