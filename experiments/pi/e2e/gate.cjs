// Appended only to the private copy of m0-reconnect/lab/core.cjs.
// Reuse its writer, attempt log, cancel path and command receipts for one view.
const manifest = JSON.parse(fs.readFileSync("parts/glow.json"));
function decode(raw) {
  try {
    return JSON.parse(raw.trim().replace(/^```json\s*|\s*```$/g, ""));
  } catch {
    return null;
  }
}
function transition(x) {
  if (x.op === "cancel") {
    if (x.view !== db.state.attempts.at(-1)?.view) return { error: "stale" };
    const receipt = changed(x);
    if (receipt.error || receipt.replayed) return receipt;
    const state = db.state;
    const restore =
      state.attempts.find((a) => a.attempt === state.published?.attempt)
        ?.proposal.value ?? 1;
    return { ...receipt, restore };
  }
  if (x.op === "permit") {
    const a = db.state.attempts.at(-1);
    return {
      permit:
        a.status === "running" &&
        a.phase === "inflight" &&
        a.attempt === x.attempt &&
        a.view === x.view &&
        a.digest === x.digest &&
        hash(fs.readFileSync("source")) === a.source,
    };
  }
  const { id, ...args } = x;
  const fingerprint = hash(JSON.stringify(args));
  const prev = db.commands[id];
  if (prev)
    return prev.fingerprint === fingerprint
      ? { replayed: true }
      : { error: "id-mismatch" };
  const d = structuredClone(db),
    state = d.state;
  let a = state.attempts.at(-1);
  if (x.op === "start") {
    if (x.from !== state.attempts.length || a?.status === "running")
      return { error: "wrong-base" };
    a = {
      attempt: x.from + 1,
      goal: x.goal,
      view: x.view,
      source: d.source,
      status: "running",
      phase: "proposal",
    };
    state.attempts.push(a);
  } else {
    if (a.attempt !== x.attempt || x.view !== a.view) return { error: "stale" };
    if (x.op === "feedback") return { ignored: "feedback-only" };
    if (a.status !== "running") return { error: "terminal" };
    const deny = (reason) => {
      a.status = "rejected";
      a.reason = reason;
    };
    if (x.op === "propose" && a.phase === "proposal") {
      const p = decode(x.raw);
      if (a.goal !== "brightness") deny("missing");
      else if (
        !p ||
        Object.keys(p).sort().join() !== "action,type,value" ||
        p.action !== manifest.action ||
        p.type !== "slider" ||
        !Number.isInteger(p.value) ||
        p.value < manifest.min ||
        p.value > manifest.max
      )
        deny("invalid");
      else {
        a.proposal = p;
        a.digest = hash(JSON.stringify([a.attempt, a.view, a.source, p]));
        a.phase = "review";
      }
    } else if (x.op === "approve" && a.phase === "review") {
      if (!x.grant || x.digest !== a.digest) deny("denied");
      else a.phase = "accepted";
    } else if (x.op === "dispatch" && a.phase === "accepted") {
      if (x.digest !== a.digest || hash(fs.readFileSync("source")) !== a.source)
        deny("changed");
      else a.phase = "inflight";
    } else if (x.op === "observe" && a.phase === "inflight") {
      if (x.red !== a.proposal.value * 50 || x.digest !== a.digest)
        deny("mismatch");
      else {
        a.status = "success";
        a.phase = "published";
        state.published = { attempt: a.attempt, red: x.red, sha: x.sha };
      }
    } else return { error: "phase" };
  }
  const receipt = {
    attempt: a.attempt,
    status: a.status,
    phase: a.phase,
    reason: a.reason,
    digest: a.digest,
  };
  if (x.op === "dispatch" && a.phase === "inflight") receipt.run = a.proposal;
  d.commands[id] = { fingerprint, receipt };
  commit(d, "preview/" + id);
  return receipt;
}
process.on("message", (x) =>
  notify({ kind: "preview", reply: transition(x), w: db.w }),
);
