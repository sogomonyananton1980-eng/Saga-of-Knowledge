import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";

export const gccImage = "gcc:14-bookworm";
export const dockerContext = process.env.SAGA_DOCKER_CONTEXT || (process.platform === "win32" ? "desktop-linux" : "default");
const docker = promisify(execFile);
const outputLimit = 64 * 1024;
const unavailable = "Локальный компилятор недоступен. Проверь Docker Desktop (контейнеры Linux) и запусти start.bat.";

// Сценарий постоянный. Исходник и ввод поступают только через stdin, без файлов хоста.
const script = `
export LC_ALL=C.UTF-8 TMPDIR=/work
head -c "$1" > main.cpp && cat > input.txt || exit 23
timeout -k 1s 6s g++ -std=c++17 -fdiagnostics-color=never \
  -fsanitize=integer-divide-by-zero -fno-sanitize-recover=integer-divide-by-zero \
  main.cpp -o program >&2
case $? in
  0) ;;
  124|137) exit 24 ;;
  *) exit 20 ;;
esac
# Отдельный лимит адресного пространства позволяет программе получить ошибку выделения памяти.
(ulimit -v 229376 && exec timeout -k 1s 3s ./program) < input.txt
case $? in
  0) exit 0 ;;
  124|137) exit 21 ;;
  *) exit 22 ;;
esac
`;

const isolation = [
  "--rm", "--interactive", "--pull=never", "--network=none", "--log-driver=none",
  "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges",
  "--user=65534:65534", "--pids-limit=32", "--cpus=1",
  "--memory=256m", "--memory-swap=256m", "--shm-size=8m",
  "--ulimit=core=0:0", "--ulimit=fsize=8388608:8388608", "--ulimit=nofile=64:64",
  "--tmpfs=/work:rw,exec,nosuid,nodev,size=48m,mode=1777", "--workdir=/work"
];

export async function runLocal(code, input, requestSignal) {
  requestSignal.throwIfAborted();
  const name = "saga-gcc-" + randomUUID();
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(17_000)]);
  const source = Buffer.from(code);
  const args = ["--context", dockerContext, "run", "--name", name, ...isolation, gccImage,
    "/usr/bin/timeout", "-k", "1s", "12s", "/bin/sh", "-c", script, "saga", String(source.length)];
  const child = spawn("docker", args, { windowsHide: true });
  const stdout = [], stderr = [];
  let bytes = 0;
  let overflow = false;
  let spawnFailed = false;
  const collect = (target) => (chunk) => {
    if (overflow) return;
    const remaining = outputLimit - bytes;
    target.push(chunk.subarray(0, remaining));
    bytes += chunk.length;
    if (bytes > outputLimit) {
      overflow = true;
      child.kill();
    }
  };
  child.stdout.on("data", collect(stdout));
  child.stderr.on("data", collect(stderr));
  child.stdin.on("error", () => { /* Закрытие контейнера может опередить отправку stdin. */ });
  child.once("error", () => { spawnFailed = true; });
  const stop = () => child.kill();
  signal.addEventListener("abort", stop, { once: true });
  child.stdin.end(Buffer.concat([source, Buffer.from(input)]));
  const exit = await new Promise(resolve => child.once("close", resolve));
  signal.removeEventListener("abort", stop);
  if (!spawnFailed && (signal.aborted || overflow || exit === null)) {
    // Завершение CLI само по себе не останавливает контейнер.
    await docker("docker", ["--context", dockerContext, "rm", "-f", name], { timeout: 3000, windowsHide: true }).catch(() => {});
  }
  requestSignal.throwIfAborted();
  if (spawnFailed || signal.aborted || exit === null && !overflow || [23, 125, 126, 127].includes(exit)) {
    throw Object.assign(new Error(unavailable), { status: 503 });
  }
  const output = Buffer.concat(stdout).toString("utf8");
  const errors = Buffer.concat(stderr).toString("utf8");
  if (overflow) return ["runtime_error", output, errors, "Превышен лимит вывода (64 КиБ)."];
  if (exit === 0) return ["ok", output, errors, ""];
  if (exit === 20) return ["compile_error", "", "", errors];
  if (exit === 24) return ["time_limit", "", errors, "Компиляция превысила лимит 6 секунд."];
  if ([21, 124].includes(exit)) return ["time_limit", output, errors, "Превышен лимит времени."];
  return ["runtime_error", output, errors, exit === 137 ? "Контейнер остановлен, возможно превышен лимит памяти." : "Программа аварийно завершилась."];
}
