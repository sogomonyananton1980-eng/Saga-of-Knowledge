import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";

process.env.SAGA_LOCAL_DEMO = "1";
const args = process.argv.slice(2);
if (args.includes("--offline")) process.env.SAGA_OFFLINE = "1";

try {
  const { localDemo, offlineDemo } = await import("../env.mjs");
  if (!localDemo) throw new Error("Запусти локальную демонстрацию в окружении Windows без переменной RENDER.");
  const { dockerContext, gccImage } = await import("../local-compiler.mjs");
  const cli = ["--context", dockerContext];
  const docker = (args, options = {}) => spawnSync("docker", [...cli, ...args], {
    encoding: "utf8", windowsHide: true, timeout: 15_000, ...options
  });
  const engine = docker(["info", "--format", "{{.OSType}}"]);
  if (engine.status !== 0 || engine.stdout.trim() !== "linux") {
    throw new Error(`Открой Docker Desktop в режиме контейнеров Linux и повтори запуск (контекст ${dockerContext}).`);
  }
  if (docker(["image", "inspect", gccImage]).status !== 0) {
    if (offlineDemo) throw new Error("Образ GCC не загружен. Один раз запусти start.bat с интернетом.");
    console.log(`Первая подготовка: загружается ${gccImage} для компиляции без интернета.`);
    const pull = docker(["pull", gccImage], { stdio: "inherit", timeout: 0 });
    if (pull.status !== 0) throw new Error("Не удалось загрузить образ GCC. Проверь доступ к Docker Hub.");
  }

  const { server } = await import("../server.mjs");
  if (!server.listening) await once(server, "listening");
  const url = `http://localhost:${server.address().port}/`;
  console.log(`Открой ${url}. Остановка сервера: Ctrl+C.`);
  if (!args.includes("--no-open")) {
    const browser = spawn("rundll32.exe", ["url.dll,FileProtocolHandler", url], { windowsHide: true, stdio: "ignore" });
    browser.on("error", () => console.log(`Браузер можно открыть вручную по адресу ${url}`));
    browser.on("exit", code => {
      if (code) console.log(`Браузер можно открыть вручную по адресу ${url}`);
    });
    browser.unref();
  }
} catch (error) {
  console.error(error.code === "EADDRINUSE"
    ? "Порт уже занят. Закрой предыдущий сервер Saga или задай свободный PORT в .env."
    : error.message);
  process.exitCode = 1;
}
