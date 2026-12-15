import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const envPath = path.join(root, ".env");
const examplePath = path.join(root, ".env.example");

if (fs.existsSync(envPath)) {
  console.log(".env already exists. It was left unchanged.");
  process.exit(0);
}

const adminPassword = randomBytes(24).toString("hex");
const jwtSecret = randomBytes(48).toString("hex");
const contents = fs.readFileSync(examplePath, "utf8")
  .replace("replace-with-a-long-random-secret", jwtSecret)
  .replace("change-this-before-deploying", adminPassword);
fs.writeFileSync(envPath, contents, { flag: "wx" });

console.log("Created .env with a fresh JWT secret and admin password.");
console.log(`Admin email: admin@example.com`);
console.log(`Generated admin password (save it now): ${adminPassword}`);
console.log("The .env file is git-ignored. Start MongoDB, then run: npm run seed");
