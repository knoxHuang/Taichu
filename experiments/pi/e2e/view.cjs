// Test-only Electron driver. Never evaluate model output in the renderer.
const { app } = require("electron"),
  { spawn } = require("node:child_process");
const { once } = require("node:events"),
  readline = require("node:readline");
const { createHash } = require("node:crypto"),
  fs = require("node:fs");
const { add, run } = require("./route.cjs");
app.dock?.hide();
app.setPath("userData", process.cwd() + "/profile");
app.commandLine.appendSwitch("disable-background-networking");
const send = (o) => console.log("OBS " + JSON.stringify(o));
let core;
async function main() {
  await app.whenReady();
  const h = await add("glow.json");
  // The port can be ready before the first draw. Wait for the fixture's tick, not a color.
  const firstFrame = await h.w.webContents.executeJavaScript(`
    new Promise((resolve, reject) => {
      const deadline = performance.now() + 3000;
      function check() {
        if (ticks > 0) resolve(ticks);
        else if (performance.now() > deadline) reject(Error("first draw timeout"));
        else setTimeout(check, 10);
      }
      check();
    })
  `);
  core = spawn(process.env.NODE, ["core.cjs"], {
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
  const [ready] = await once(core, "message");
  if (ready.kind !== "ready") throw Error("not ready");
  const output = new Map(),
    held = new Map();
  let draws = 0,
    restores = 0;
  async function sample() {
    const b = Buffer.from(
      await h.w.webContents.executeJavaScript(
        'Array.from(document.querySelector("canvas").getContext("2d").getImageData(0,0,16,16).data)',
      ),
    );
    if (b.length !== 1024 || b.some((v, i) => v !== [b[0], 0, 0, 255][i % 4]))
      throw Error("uneven canvas");
    const sha = createHash("sha256").update(b).digest("hex");
    if (!fs.existsSync(sha + ".rgba")) fs.writeFileSync(sha + ".rgba", b);
    return { sha, red: b[0] };
  }
  async function command(x) {
    core.send(x);
    for (;;) {
      const [r] = await once(core, "message");
      if (r.kind === "preview") return r;
    }
  }
  send({
    ready,
    portTicks: h.ready.ticks,
    firstFrame,
    view: h.epoch,
    electron: process.versions.electron,
    renderer: h.w.webContents.getOSProcessId(),
    ...(await sample()),
  });
  for await (const line of readline.createInterface({ input: process.stdin })) {
    const x = JSON.parse(line);
    if (x.op === "observe") Object.assign(x, output.get(x.attempt));
    const r = await command(x);
    if (r.reply.run && x.hold) held.set(x.attempt, r.reply);
    const job = x.op === "permit" ? held.get(x.attempt) : r.reply;
    if (job?.run && !x.hold) {
      const permission =
        x.op === "permit" ? r : await command({ ...x, op: "permit" });
      if (!permission.reply.permit) {
        send({ x, ...r, draws, restores, ...(await sample()) });
        continue;
      }
      const obs = await run(job.run, h.epoch, true);
      draws++;
      const pixel = await sample();
      if (pixel.red !== obs.red) throw Error("receipt differs from pixels");
      output.set(x.attempt, pixel);
    }
    if (
      x.op === "cancel" &&
      !r.reply.error &&
      !r.reply.replayed &&
      output.has(x.attempt)
    ) {
      // Restore the last published preview, not an uncommitted cancelled frame.
      const value = r.reply.restore;
      await run({ action: "gain", value, type: "slider" }, h.epoch, true);
      restores++;
    }
    send({ x, ...r, draws, restores, ...(await sample()) });
  }
  const exited = once(core, "exit");
  core.disconnect();
  await exited;
}
main()
  .then(() => app.exit(0))
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
