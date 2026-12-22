import { playgroundRelease } from "@matestable/matie-server-sdk/sites/release";
import client from "@matestable/matie-client-sdk/package.json";
import server from "@matestable/matie-server-sdk/package.json";
import contracts from "@matestable/matie-contracts/package.json";

export const GET = () => playgroundRelease({ client: client.version, server: server.version, contracts: contracts.version });
