#!/usr/bin/env node
// This Skill runs in a private Agent workspace. A Site build is a separate operation.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";

const home = "https://matestable.com";
const stages = ["matie", "playground", "account", "taste", "runtime", "import", "verify"];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const local = (url) => url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
const digest = (text) => createHash("sha256").update(text).digest("hex");
const read = async (path) => JSON.parse(await readFile(path, "utf8"));
const write = (path, data) => writeFile(path, JSON.stringify(data, null, 2) + "\n", { flag: "wx", mode: 0o600 });

function originOf(value) {
  const url = new URL(value);
  if (url.href !== url.origin + "/" || (url.origin !== home && !local(url)))
    throw Error("Use Mate’s Table or the explicit local test origin.");
  return url.origin;
}
function only(value, fields) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !fields.includes(key))
  )
    throw Error("Keep only the visible answers for this step.");
}
function text(value, length) {
  if (typeof value !== "string" || !value.trim() || value.length > length)
    throw Error("Review the missing or overly long answer in chat.");
  return value.trim();
}
function firstTaste(value) {
  only(value, [
    "evidence",
    "occasions",
    "flavours",
    "craft",
    "cuisinesAndDrinks",
    "limits",
    "exploreNext",
    "boundaries",
  ]);
  for (const [key, answers] of Object.entries(value)) {
    if (key === "boundaries") {
      if (answers !== "") text(answers, 1000);
      continue;
    }
    if (!Array.isArray(answers) || answers.length > (key === "limits" ? 3 : key === "evidence" ? 5 : 4))
      throw Error("Keep the approved First Taste answers within the interview limits.");
    for (const answer of answers) {
      if (key === "cuisinesAndDrinks") {
        only(answer, ["field", "text"]);
        if (!/^cuisines:(cuisines|dishes|coffee|drinks|pairings)$/.test(answer.field))
          throw Error("Choose a cuisine or drink field.");
        text(answer.text, 500);
      } else text(answer, 500);
    }
  }
  return value;
}
export function confirmedProfile(input) {
  only(input, ["format", "runId", "city", "name", "avatar", "choice", "taste"]);
  only(input.choice, ["playground", "custody"]);
  const { playground, custody } = input.choice;
  if (
    !["official", "connected", "self-hosted"].includes(playground) ||
    !["hosted", "independent"].includes(custody) ||
    (playground === "self-hosted" && custody !== "independent")
  )
    throw Error("An independent Playground always keeps its own Taste and skips Mate’s Table sign-in.");
  if (
    input.format !== "matie-agent/1" ||
    !uuid.test(input.runId) ||
    !/^[a-z0-9][a-z0-9-]{1,79}$/.test(text(input.city, 80)) ||
    !/^[a-z0-9-]+\/[a-z0-9-]+$/.test(text(input.avatar, 100))
  )
    throw Error("Use the confirmed Matie, its original run ID, city and full preset ID.");
  return {
    ...input,
    name: text(input.name, 60),
    avatar: input.avatar.trim(),
    city: input.city.trim(),
    taste: firstTaste(input.taste),
  };
}

export function progressUrl(state) {
  const { profile, progress } = state;
  const { sequence, updatedAt, name, preset, destination, chatUrl, cityNumber, existingTaste, custody } = progress;
  const common = { runId: profile.runId, opId: randomUUID(), sequence, updatedAt };
  const url = new URL("/matie/onboard/", state.origin);
  url.searchParams.set("run", profile.runId);
  if (destination) {
    const skipped = progress.stages.filter((row) => row.status === "skipped").map((row) => row.id);
    url.hash = new URLSearchParams({
      ready: JSON.stringify({
        ...common,
        name,
        preset,
        destination,
        chatUrl,
        cityNumber,
        existingTaste,
        custody,
        skipped,
      }),
    }).toString();
  } else {
    const changes = { name, preset, note: progress.note, existingTaste, cityNumber };
    const stages = Object.fromEntries(
      progress.stages.filter((row) => row.status !== "pending").map((row) => [row.id, row.status]),
    );
    url.hash = new URLSearchParams({
      update: JSON.stringify({ ...common, type: "update", base: 0, changes, stages }),
    }).toString();
  }
  return url;
}

function progress(state, steps, note) {
  const record = state.progress;
  for (const row of record.stages) if (steps[row.id]) row.status = steps[row.id];
  record.sequence++;
  record.updatedAt = new Date().toISOString();
  record.note = note;
}

async function api(origin, path, { key, body, requestId, localSession } = {}) {
  const headers = { Accept: "application/json", "Matie-API-Version": "1" };
  if (localSession && local(new URL(origin)) && path === "/mcp") headers.Cookie = localSession;
  if (key) headers.Authorization = "Bearer " + key;
  if (body !== undefined) {
    if (!uuid.test(requestId)) throw Error("Reuse the UUID of this owner action on retry.");
    headers.Origin = origin;
    headers["Matie-Owner-Request"] = requestId;
    headers["Content-Type"] = "application/json";
  }
  const response = await fetch(origin + path, {
    method: body === undefined ? "GET" : "POST",
    headers,
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(25000),
  });
  const data = await response.json();
  if (!response.ok)
    throw Error(
      `Matie request failed (${response.status}, ${data.error ?? "unknown"}). Check the saved run before retrying.`,
    );
  return data;
}

function markVerified(state, result) {
  const url = new URL(result.destination);
  if (
    !result.ready ||
    !result.name ||
    !result.preset ||
    result.playground !== state.choice.playground ||
    result.custody !== state.choice.custody ||
    (!local(url) && url.protocol !== "https:") ||
    url.username ||
    url.password ||
    url.hash ||
    !["?playground=1", "?playground=1&owner=1"].includes(url.search)
  )
    throw Error("Check the selected Playground and saved Taste location before opening it.");
  if (
    state.choice.playground !== "self-hosted" &&
    (url.origin !== state.origin || new URL(result.chatUrl).origin !== state.origin || !result.cityNumber)
  )
    throw Error("Check the official owner link and city number.");
  state.tasteAccountId = result.tasteAccountId;
  state.city = result.city ?? state.city;
  Object.assign(state.progress, {
    name: result.name,
    preset: result.preset,
    destination: url.href,
    chatUrl: result.chatUrl,
    custody: result.custody,
    cityNumber: result.cityNumber,
    existingTaste: result.existingTaste || undefined,
  });
  progress(state, { runtime: "complete", import: "complete", verify: "complete" }, "ready");
}

// Use a fresh session from the starter’s loopback-only dev sign-in. Never read the owner’s browser session.
async function localTools(state, site) {
  const base = new URL(site);
  if (!local(base) || base.href !== base.origin + "/" || state.choice.playground !== "self-hosted")
    throw Error("Use the owner-private Site connection for a hosted deployment.");
  const signIn = await fetch(new URL("/signin-with-chatgpt", base), {
    redirect: "manual",
    signal: AbortSignal.timeout(8000),
  });
  const localSession = signIn.headers
    .getSetCookie()
    .find((value) => value.startsWith("__sites_local_auth="))
    ?.split(";")[0];
  if (signIn.status !== 302 || !localSession) throw Error("The local Site development login is unavailable.");
  const rpc = async (name, args = {}) => {
    const result = await api(base.origin, "/mcp", {
      localSession,
      requestId: state.id,
      body: {
        jsonrpc: "2.0",
        id: randomUUID(),
        method: "tools/call",
        params: { name, arguments: args },
      },
    });
    if (!result.result || result.result.isError)
      throw Error("The private Playground did not confirm " + name + ". Resume this run.");
    return result.result.structuredContent;
  };
  return rpc;
}

function verifyPlayground(state, site, { receipt, owner, pet, game, recall } = {}) {
  const { profile } = state;
  if (
    receipt?.playgroundReady !== true ||
    receipt.runId !== state.id ||
    receipt.name !== profile.name ||
    receipt.city !== profile.city ||
    receipt.avatar !== profile.avatar ||
    owner?.writable !== true ||
    owner.name !== profile.name ||
    pet?.name !== profile.name ||
    pet.origin !== site ||
    pet.mcpUrl !== site + "/mcp" ||
    pet.avatar?.src !== "/images/matie/avatar/" + profile.avatar + "/spritesheet.webp" ||
    game?.config?.city !== profile.city ||
    game.config.showcase !== false
  )
    throw Error("The deployed profile does not match this run. Keep the current owner's changes.");

  const expected = Object.entries(profile.taste).flatMap(([key, answers]) => {
    if (key === "evidence") return [];
    if (key === "boundaries") return answers.trim() ? [answers.trim()] : [];
    if (key === "cuisinesAndDrinks")
      return [...new Map(answers.map(({ field, text }) => [field + "\n" + text.trim(), text.trim()])).values()];
    return [...new Set(answers.map((answer) => answer.trim()))];
  });
  const saved = recall?.memories?.filter((row) => row.source?.reference === "owner:guided-onboarding");
  if (
    !Number.isInteger(owner.revision) ||
    recall?.revision !== owner.revision ||
    receipt.memoryCount !== expected.length ||
    recall.total !== expected.length ||
    !saved ||
    !isDeepStrictEqual(saved.map((row) => row.text).sort(), expected.sort())
  )
    throw Error("Read back the approved food preferences from the same Playground before marking it ready.");
  const result = {
    ready: true,
    name: owner.name,
    preset: receipt.avatar,
    destination: site + "/?playground=1",
    ...state.choice,
  };
  markVerified(state, result);
  return { ...result, memoryCount: receipt.memoryCount, modelKeyAvailable: owner.modelKeyAvailable };
}

export async function runStep(action, options, input) {
  if (!options.directory || !isAbsolute(options.directory)) throw Error("Choose an absolute private workspace.");
  const directory = resolve(options.directory);
  const filename = join(directory, "preparation.json");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  let state = await read(filename).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (state && state.format !== "matie-agent-session/1")
    throw Error("Keep the existing preparation and use its registered tools.");
  const commit = async () => {
    const tmp = join(directory, randomUUID() + ".tmp");
    try {
      await write(tmp, state);
      await rename(tmp, filename);
    } finally {
      await rm(tmp, { force: true });
    }
  };
  if (action === "save") {
    const profile = confirmedProfile(input);
    if (state && !isDeepStrictEqual(profile, state.profile))
      throw Error("A different Matie is saved here. Resume the saved run.");
    if (!state) {
      const { runId, name, avatar, city, choice, taste } = profile;
      const personal = choice.playground === "self-hosted";
      if (!personal && Object.keys(taste).length) throw Error("Check the verified account before First Taste.");
      state = {
        format: "matie-agent-session/1",
        id: runId,
        city,
        choice,
        profile,
        origin: originOf(options.origin ?? home),
        progress: {
          version: 1,
          runId,
          name,
          preset: avatar,
          sequence: 0,
          stages: stages.map((id) => ({ id, status: "pending" })),
        },
      };
      progress(
        state,
        {
          matie: "complete",
          playground: "complete",
          account: personal ? "skipped" : "waiting",
          taste: personal ? (Object.keys(taste).length ? "complete" : "skipped") : "pending",
          runtime: personal ? "waiting" : "pending",
        },
        personal ? "connection-required" : "owner-choice",
      );
      try {
        await write(filename, state);
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
        const saved = await read(filename);
        if (!isDeepStrictEqual(profile, saved.profile)) throw Error("A different Matie is already saved here.");
        state = saved;
      }
    }
  }
  if (!state) throw Error("Save the confirmed Matie in this conversation first.");
  const { profile, choice } = state;
  const origin = originOf(state.origin);
  if (options.origin && originOf(options.origin) !== origin) throw Error("Keep the saved account origin.");
  const status = () => ({
    name: state.progress.name,
    city: state.city,
    avatar: state.progress.preset,
    choice,
    saved: true,
    playgroundReady: Boolean(state.progress.destination),
    destination: state.progress.destination,
    chatUrl: state.progress.chatUrl,
    progressUrl: progressUrl(state),
  });
  if (action === "save" || action === "status") return status();
  if (action === "local-playground" || action === "verify-playground") {
    const localTest = action === "local-playground";
    const url = new URL(localTest ? originOf(options.site) : options.site);
    const site = url.origin;
    if (
      choice.playground !== "self-hosted" ||
      url.href !== site + "/" ||
      (localTest ? !local(url) : url.protocol !== "https:") ||
      (state.site && state.site !== site)
    )
      throw Error("Choose the saved independent Site.");
    if (state.progress.destination) return status();
    if (localTest) {
      state.site = site;
      await commit();
      const rpc = await localTools(state, site);
      if (!state.receipt) {
        state.receipt = await rpc("matie_connect_playground", profile);
        await commit();
      }
      const [owner, pet, game, recall] = await Promise.all([
        rpc("matie_status"), rpc("matie_pet"), rpc("matie_game_state"), rpc("matie_recall", { query: "", limit: 30 }),
      ]);
      input = { receipt: state.receipt, owner, pet, game, recall };
    }
    const ready = verifyPlayground(state, site, input);
    state.site = site;
    delete state.receipt;
    await commit();
    return { ...status(), ...ready };
  }
  if (choice.playground === "self-hosted") {
    if (action === "taste-context" && state.site && local(new URL(state.site)) && state.progress.destination && options.output) {
      const rpc = await localTools(state, state.site);
      const { memories } = await rpc("matie_recall", { query: "", limit: 20 });
      await write(options.output, { name: state.progress.name, city: state.city, memories });
      return { resultPath: options.output };
    }
    throw Error("Use this Playground’s own private tools. It has no Mate account.");
  }
  const requestId = options["request-id"];
  const account = async (path, body) => {
    if (!state.connection?.key) throw Error("Connect the requested account first.");
    return api(origin, path, { key: state.connection.key, body, requestId });
  };
  const remote = (path, body) => account("/api/matie/agent/" + path, body);
  if (action === "connect" || action === "change-account") {
    only(input, input?.method === "x" ? ["method"] : ["method", "email"]);
    if (!["email", "x"].includes(input.method) || (input.method === "email" && !text(input.email, 254).includes("@")))
      throw Error("Choose X or sign in by email.");
    if (!uuid.test(requestId) || state.progress.destination)
      throw Error("Use a new owner action for an unfinished connection.");
    if (action === "change-account" && state.connection && state.connection.requestId !== requestId) {
      await remote("connect", { action: "disconnect" });
      delete state.connection;
      delete state.review;
      delete state.portrait;
      delete state.selection;
      delete state.progress.existingTaste;
      profile.taste = {};
      progress(state, { account: "waiting", taste: "pending" }, "owner-choice");
    }
    if (!state.connection) {
      state.connection = { ...input, requestId, key: randomBytes(32).toString("base64url") };
      await commit();
    }
    const auth = state.connection;
    if (auth.email !== input.email || auth.method !== input.method)
      throw Error("Select a new account explicitly before changing sign-in.");
    if (auth.pending && requestId === auth.requestId) return auth.pending;
    const link = await api(origin, "/api/matie/agent/connect", {
      body: { preparationId: state.id, keyDigest: digest(auth.key), city: profile.city, ...input },
      requestId,
    });
    if (link.verified) return { verified: true };
    if (link.approvalExpired) throw Error("Start a fresh connection with change-account and keep this Matie.");
    auth.id = link.id;
    auth.requestId = requestId;
    if (auth.method === "email") {
      const result = await account("/api/auth/mate/onboarding/agent-code", { email: auth.email });
      if (!result.status || !result.browserTicket) throw Error("Check the current email request.");
      progress(state, { account: "waiting" }, "email-verification");
      const url = new URL(progressUrl(state));
      url.hash += "&pair=" + encodeURIComponent(result.browserTicket);
      auth.pending = { privateBrowserUrl: url.href, emailSent: true };
    } else {
      const result = await api(origin, "/api/matie/agent/connect?method=x", {
        requestId,
        body: { provider: "twitter", callbackURL: link.callbackPath, disableRedirect: true, requestSignUp: true },
      });
      const url = new URL(result.url);
      if (
        url.origin !== origin ||
        url.pathname !== "/matie/onboard/x/" ||
        url.searchParams.get("connection") !== auth.id
      )
        throw Error("Restart X sign-in from the current connection.");
      progress(state, { account: "waiting" }, "connection-required");
      url.hash = new URL(progressUrl(state)).hash;
      auth.pending = { authorizationUrl: url.href };
    }
    await commit();
    return auth.pending;
  }
  if (action === "verify-code" || action === "account-status") {
    if (state.progress.destination) return { ...status(), verified: (await remote("connect")).verified };
    if (action === "verify-code") {
      only(input, ["code"]);
      if (state.connection?.method !== "email" || !/^\d{6}$/.test(input.code))
        throw Error("Use the email code only for email sign-in.");
      await account("/api/auth/mate/onboarding/agent-verify", { email: state.connection.email, code: input.code });
    }
    const current = await remote("connect");
    if (!current.verified) return { verified: false };
    if (current.preparationId !== state.id) throw Error("This account belongs to a different setup.");
    delete state.connection.pending;
    const identity = await remote("identity");
    const { pets } = identity.signup.stage === "complete" ? await remote("onboard/pets") : { pets: [] };
    const active = pets.find((pet) => pet.active);
    if (identity.importState === "active" && state.selection) {
      return { verified: true, ...(await runStep("finish", options)) };
    }
    const reuse = identity.hasAccountTaste || identity.existingMatie;
    state.review = { stage: identity.signup.stage, reuse, active: active?.id ?? null };
    state.progress.existingTaste = identity.hasAccountTaste || undefined;
    progress(state, { account: "complete", taste: reuse ? "complete" : "waiting" }, "owner-choice");
    await commit();
    return {
      verified: true,
      ...state.review,
      current: active && { name: active.name, city: active.city, number: active.number },
    };
  }
  if (!state.review) throw Error("Verify the account and check its current Matie before continuing.");
  if (action === "profile") {
    only(input, ["title", "avatarUploadId", "useMatiePortrait"]);
    if (state.review.stage === "complete") return { complete: true };
    const { title, useMatiePortrait, avatarUploadId } = input;
    let portrait = avatarUploadId;
    if (useMatiePortrait === true && state.review.stage !== "choices") {
      if (portrait || !uuid.test(requestId)) throw Error("Choose one approved public portrait for this request.");
      if (!state.portrait) {
        const image = await fetch(new URL("/images/matie/avatar/" + profile.avatar + "/avatar.webp", origin), {
          redirect: "error",
          signal: AbortSignal.timeout(12000),
        });
        if (!image.ok || !image.headers.get("content-type")?.startsWith("image/webp"))
          throw Error("Could not read the confirmed public Matie portrait.");
        const blob = await image.blob();
        if (!blob.size || blob.size > 120000) throw Error("The preset portrait is unavailable.");
        const form = new FormData();
        form.set("image", blob, "matie.webp");
        form.set("alt", text(title, 120) + " portrait");
        const saved = await fetch(origin + "/api/matie/agent/media", {
          method: "POST",
          body: form,
          redirect: "error",
          signal: AbortSignal.timeout(45000),
          headers: {
            Authorization: "Bearer " + state.connection.key,
            Origin: origin,
            "Matie-API-Version": "1",
            "Matie-Owner-Request": requestId,
          },
        });
        const result = await saved.json();
        if (!saved.ok || !result.uploadId) throw Error("The public profile portrait could not be saved.");
        state.portrait = result.uploadId;
        await commit();
      }
      portrait = state.portrait;
    }
    await remote("profile", {
      ...(state.review.stage === "choices"
        ? {}
        : { profile: { title, avatarUploadId: portrait, city_slug: profile.city } }),
      finish: true,
    });
    return runStep("account-status", options);
  }
  if (action === "confirm") {
    if (state.progress.destination) return status();
    if (choice.custody !== "hosted" || state.review.stage !== "complete")
      throw Error("Finish the selected profile and Taste connection first.");
    only(input, ["action", "taste"]);
    const create = input.action === "create";
    if (!create && (input.action !== "use" || !state.review.active))
      throw Error("Choose the draft or the reviewed active Matie.");
    if (state.review.reuse && input.taste !== undefined)
      throw Error("Reuse this account’s Taste without another interview.");
    const selected = {
      ...(create
        ? { action: "create", name: profile.name, avatar: profile.avatar }
        : { action: "use", petId: state.review.active }),
      expectedActive: state.review.active,
      playground: choice.playground,
      ...(!state.review.reuse && create ? { firstTaste: firstTaste(input.taste) } : {}),
    };
    if (!uuid.test(requestId)) throw Error("Keep a request UUID for this confirmed choice.");
    if (state.selection && !isDeepStrictEqual(selected, state.selection))
      throw Error("Check the saved selection before retrying.");
    state.selection = selected;
    await commit();
    await remote("onboard/pets", selected);
    progress(
      state,
      {
        taste: state.review.reuse || Object.keys(selected.firstTaste ?? {}).length ? "complete" : "skipped",
        import: "complete",
        runtime: "running",
      },
      "working",
    );
    await commit();
    return runStep("finish", options);
  }
  if (action === "finish") {
    if (state.progress.destination) return status();
    const result = await remote("onboard/status");
    if (!result.ready) {
      if (result.stage === "runtime" && state.selection) {
        progress(
          state,
          {
            account: "complete",
            taste: state.review.reuse || Object.keys(state.selection.firstTaste ?? {}).length ? "complete" : "skipped",
            import: "complete",
            runtime: "waiting",
          },
          "connection-required",
        );
        await commit();
      }
      return { ...status(), waiting: result.stage, reason: result.reason };
    }
    if (
      state.selection &&
      state.selection.action === "create" &&
      (result.name !== state.selection.name || result.preset !== state.selection.avatar || result.city !== profile.city)
    )
      throw Error("The saved character changed. Check the current Matie in this conversation.");
    progress(
      state,
      {
        account: "complete",
        taste: state.review.reuse || Object.keys(state.selection?.firstTaste ?? {}).length ? "complete" : "skipped",
      },
      "working",
    );
    markVerified(state, result);
    await commit();
    return status();
  }
  if (action === "remote" || action === "taste-context" || action === "first-meal") {
    const path =
      action === "taste-context" ? "matie/memories" : action === "first-meal" ? "onboard/first-meal" : options.path;
    if (!/^(?:matie|playground|travel|onboard)\/[a-z0-9][a-z0-9/_-]*(?:\?[a-zA-Z0-9%&=_-]+)?$/.test(path))
      throw Error("Choose a documented Matie Agent operation.");
    if (action !== "first-meal" && !options.output) throw Error("Choose a new private output file.");
    const result = await remote(path, action === "taste-context" ? undefined : input);
    if (action === "first-meal") return { drafted: true };
    await write(
      options.output,
      action === "taste-context" ? { name: state.progress.name, city: state.city, memories: result } : result,
    );
    return { resultPath: options.output };
  }
  throw Error("Choose a documented Skill action.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(await realpath(resolve(process.argv[1]))).href) {
  try {
    const { positionals, values } = parseArgs({
      allowPositionals: true,
      options: Object.fromEntries(
        ["directory", "input", "output", "origin", "request-id", "site", "path"].map((key) => [
          key,
          { type: "string" },
        ]),
      ),
    });
    if (positionals.length !== 1) throw Error("Choose one Skill action.");
    console.log(
      JSON.stringify(await runStep(positionals[0], values, values.input ? await read(values.input) : undefined)),
    );
  } catch (error) {
    console.error(error instanceof SyntaxError ? "Review the saved response and retry this step." : error.message);
    process.exitCode = 1;
  }
}
