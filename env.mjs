import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";

try {
  loadEnvFile(fileURLToPath(new URL(".env", import.meta.url)));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

export const localDemo = process.env.RENDER !== "true" && process.env.SAGA_LOCAL_DEMO === "1";
export const offlineDemo = localDemo && process.env.SAGA_OFFLINE === "1";
