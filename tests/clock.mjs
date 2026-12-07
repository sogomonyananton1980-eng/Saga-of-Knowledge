const today = Math.floor(Date.now() / 86_400_000);
export const cycleStart = today - today % 8;

// Фиксируем московский день для воспроизводимой проверки ротации квестов.
export function clockAt(day = cycleStart) {
  const timestamp = day * 86_400_000 + 12 * 3_600_000;
  return "--import=data:text/javascript," + encodeURIComponent(`Date.now=()=>${timestamp}`);
}
