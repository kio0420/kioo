import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sanitizeBundleJsonText } from "../src/lib/model.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const webRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(webRoot, "..");
const sourcePath = path.join(repoRoot, "data", "site", "commanders_bundle.json");
const targetDir = path.join(webRoot, "public", "data");
const targetPath = path.join(targetDir, "commanders_bundle.json");

if (!fs.existsSync(sourcePath)) {
  console.error(`[sync-data] 找不到來源資料：${sourcePath}`);
  process.exit(1);
}

const rawText = fs.readFileSync(sourcePath, "utf-8");
const sanitizedText = sanitizeBundleJsonText(rawText);
// Verify valid strict JSON after sanitization
const parsed = JSON.parse(sanitizedText);

fs.mkdirSync(targetDir, { recursive: true });
fs.writeFileSync(targetPath, sanitizedText, "utf-8");

console.log(
  `[sync-data] 已同步 ${parsed.commanders?.length ?? 0} 位將領資料至 ${path.relative(webRoot, targetPath)}`
);
