import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: {
	config: { type: "string", default: "wrangler.json" },
	secrets: { type: "string" },
	"dry-run": { type: "boolean", default: false },
} });
const sitePath = resolve(values.config);
const site = JSON.parse(readFileSync(sitePath, "utf8"));
const bucket = site.r2_buckets?.find(binding => binding.binding === "BUCKET");
const database = site.d1_databases?.find(binding => binding.binding === "DB");
if (!database?.database_id) throw new Error("Bind the personal site's D1 database before provisioning chat.");
if (!values["dry-run"] && (site.name === "matie-personal-site" || database.database_id === "00000000-0000-4000-8000-000000000000"))
	throw new Error("Set this instance's Worker name and D1 database ID in its Wrangler configuration.");

const name = `${site.name}-chat`;
const queue = `${site.name}-chat`;
const directory = mkdtempSync(join(tmpdir(), "matie-chat-"));
const workerPath = join(directory, "wrangler.json");
const cli = resolve("node_modules/wrangler/bin/wrangler.js");

function wrangler(args, quiet = false) {
	const result = spawnSync(process.execPath, [cli, ...args, "--config", workerPath], { encoding: "utf8", stdio: quiet ? ["ignore", "pipe", "pipe"] : "inherit" });
	if (result.error) throw result.error;
	return result;
}

try {
	writeFileSync(workerPath, JSON.stringify({
		name, main: resolve("worker/chat.ts"), account_id: site.account_id,
		compatibility_date: site.compatibility_date, compatibility_flags: site.compatibility_flags,
		workers_dev: false, preview_urls: false,
		...(bucket?.bucket_name ? { r2_buckets: [bucket] } : {}),
		d1_databases: [{ binding: "DB", database_id: database.database_id, database_name: database.database_name }],
		durable_objects: { bindings: [{ name: "CHAT_CONVERSATIONS", class_name: "PersonalChatConversation" }] },
		migrations: [{ tag: "v1", new_sqlite_classes: ["PersonalChatConversation"] }],
		queues: {
			producers: [{ binding: "CHAT_JOBS", queue }],
			consumers: [{ queue, max_batch_size: 1, max_batch_timeout: 0, max_retries: 100, retry_delay: 15 }],
		},
		triggers: { crons: ["* * * * *"] },
	}, null, 2));
	if (!values["dry-run"]) {
		const info = wrangler(["queues", "info", queue], true);
		if (info.status !== 0) {
			if (!/queue[^\n]*(?:not found|does not exist|could not find)/i.test(info.stderr + info.stdout))
				throw new Error(`Could not inspect queue ${queue}. Check the authenticated Cloudflare account.`);
			if (wrangler(["queues", "create", queue]).status !== 0) throw new Error(`Could not provision queue ${queue}.`);
		}
	}
	const deploy = ["deploy", "--no-autoconfig"];
	if (values["dry-run"]) deploy.push("--dry-run");
	else if (values.secrets) deploy.push("--secrets-file", resolve(values.secrets));
	if (wrangler(deploy).status !== 0) throw new Error("Personal chat Worker deployment failed.");
	if (!values["dry-run"]) {
		const services = (site.services ?? []).filter(binding => binding.binding !== "MATIE_CHAT_WORKER");
		writeFileSync(sitePath, JSON.stringify({ ...site, services: [...services, { binding: "MATIE_CHAT_WORKER", service: name }] }, null, 2) + "\n");
	}
} finally {
	rmSync(directory, { recursive: true, force: true });
}
