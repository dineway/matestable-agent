import { installMatieAssets } from "@matestable/matie-client-sdk/assets";
import { fileURLToPath } from "node:url";

await installMatieAssets(fileURLToPath(new URL("../public/", import.meta.url)));
