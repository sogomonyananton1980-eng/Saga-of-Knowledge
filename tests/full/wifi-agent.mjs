import https from "node:https";
import tls from "node:tls";
import { spawn } from "node:child_process";
import { Duplex } from "node:stream";
import { syncBuiltinESMExports } from "node:module";
import { fileURLToPath } from "node:url";

const relayScript = fileURLToPath(new URL("wifi-relay.ps1", import.meta.url));
const endpoints = new Map([["ngw.devices.sberbank.ru", 9443], ["api.giga.chat", 443]]);
const agent = new https.Agent({ keepAlive: true });

agent.createConnection = options => {
  const { host, port } = options;
  const relay = spawn("powershell.exe", ["-NoProfile", "-File", relayScript, host, String(port),
    process.env.SAGA_QA_WIFI_INDEX || "0"], { windowsHide: true, stdio: ["pipe", "pipe", "inherit"] });
  const transport = Duplex.from({ readable: relay.stdout, writable: relay.stdin });
  relay.on("error", error => transport.destroy(error));
  relay.on("exit", code => { if (code) transport.destroy(new Error("Прямое соединение Wi-Fi завершилось с ошибкой.")); });
  transport.on("close", () => { if (relay.exitCode === null) relay.kill(); });
  // Node.js по-прежнему проверяет TLS, имя сервера и цепочку сертификатов GigaChat.
  return tls.connect({ ...options, socket: transport, servername: host });
};

const request = https.request;
https.request = (url, options, response) => {
  if (typeof url === "string" || url instanceof URL) {
    const destination = new URL(url);
    if (endpoints.get(destination.hostname) === Number(destination.port || 443)) {
      if (process.env.SAGA_QA_PROVIDER_FAILURE === "1") {
        throw Object.assign(new Error("Тестовая потеря внешнего подключения"), { code: "ENETUNREACH" });
      }
      return request(url, { ...options, agent }, response);
    }
  }
  return request(url, options, response);
};
syncBuiltinESMExports();
