import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

// Who can read which key: the parser service reads untrusted PDF files, so it mounts a volume that holds only its
// own token. The app faces the browser, so its volume has no database superuser password
// (docker-compose.yml, docker/secrets.sh).

const ROOT = path.resolve(__dirname, "..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8").replace(/\r\n/g, "\n");

/** The named volumes a service of docker-compose.yml mounts. */
function volumesOf(service: string): string[] {
  const block = new RegExp(`\\n  ${service}:\\n([\\s\\S]*?)(?=\\n  [a-z]+:\\n|\\nvolumes:\\n)`).exec(read("docker-compose.yml"));
  if (!block) throw new Error(`no service ${service}`);
  return [...block[1].matchAll(/^ {6}- ([a-z_-]+):\/\S+/gm)].map((m) => m[1]);
}

const hasSh = spawnSync("sh", ["-c", "exit 0"]).status === 0;
const dirs: string[] = [];

function makeDirs() {
  const root = mkdtempSync(path.join(tmpdir(), "secrets-"));
  dirs.push(root);
  const main = path.join(root, "main");
  const parser = path.join(root, "parser");
  const app = path.join(root, "app");
  const db = path.join(root, "db");
  const migrate = path.join(root, "migrate");
  for (const d of [main, parser, app, db, migrate]) mkdirSync(d);
  return { main, parser, app, db, migrate };
}

function run(main: string, parser: string, app: string, db = path.join(main, "../db"), migrate = path.join(main, "../migrate")) {
  const posix = (p: string) => p.replace(/\\/g, "/");
  const res = spawnSync("sh", [posix(path.join(ROOT, "docker/secrets.sh"))], {
    env: { ...process.env, SECRETS_DIR: posix(main), PARSER_SECRETS_DIR: posix(parser), APP_SECRETS_DIR: posix(app), DB_SECRETS_DIR: posix(db), MIGRATE_SECRETS_DIR: posix(migrate) },
    encoding: "utf8",
  });
  expect(res.status, res.stderr).toBe(0);
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("secrets per service", () => {
  it("the parser mounts only its own volume", () => {
    expect(volumesOf("parser")).toEqual(["parser_secrets"]);
    expect(read("docker-compose.yml")).toContain("cat /run/parser/parser_token");
  });

  it("the app mounts only its own volume", () => {
    expect(volumesOf("app")).toEqual(["app_secrets"]);
  });

  it("the database and the migration step mount their own key volumes", () => {
    expect(volumesOf("db")).toEqual(["data", "db_secrets"]);
    expect(volumesOf("migrate")).toEqual(["migrate_secrets"]);
  });

  it.skipIf(!hasSh)("a new installation gets a parser volume with the parser token and nothing else", () => {
    const { main, parser, app } = makeDirs();
    run(main, parser, app);
    expect(readdirSync(parser)).toEqual(["parser_token"]);
    expect(readFileSync(path.join(parser, "parser_token"), "utf8")).toBe(readFileSync(path.join(main, "parser_token"), "utf8"));
    expect(readdirSync(app).sort()).toEqual(["app_db_password", "jwt_secret", "parser_token"]);
    expect(readdirSync(path.join(main, "../db")).sort()).toEqual(["app_db_password", "postgres_password"]);
    expect(readdirSync(path.join(main, "../migrate"))).toEqual(["postgres_password"]);
    for (const name of readdirSync(app)) expect(readFileSync(path.join(app, name), "utf8")).toBe(readFileSync(path.join(main, name), "utf8"));
  });

  it.skipIf(!hasSh)("an installation from before the split keeps every key, also when the script runs again", () => {
    const { main, parser, app } = makeDirs();
    const old = ["postgres_password", "app_db_password", "jwt_secret", "parser_token"];
    for (const name of old) writeFileSync(path.join(main, name), `old-${name}`);
    run(main, parser, app);
    run(main, parser, app);
    for (const name of old) expect(readFileSync(path.join(main, name), "utf8")).toBe(`old-${name}`);
    expect(readdirSync(parser)).toEqual(["parser_token"]);
    expect(readFileSync(path.join(parser, "parser_token"), "utf8")).toBe("old-parser_token");
    expect(readdirSync(app).sort()).toEqual(["app_db_password", "jwt_secret", "parser_token"]);
    expect(readFileSync(path.join(app, "jwt_secret"), "utf8")).toBe("old-jwt_secret");
  });
});
