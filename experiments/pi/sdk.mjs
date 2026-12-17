// This driver exposes only test operations to the harness. Not a product adapter.
import {
  createAgentSession,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  DefaultResourceLoader,
} from "@earendil-works/pi-coding-agent";
import { gain } from "./gain.mjs";
import { createInterface } from "node:readline";
const cwd = process.cwd(),
  agentDir = process.env.PI_CODING_AGENT_DIR;
const settingsManager = SettingsManager.inMemory({
  retry: { enabled: false },
  compaction: { enabled: false },
});
const resourceLoader = new DefaultResourceLoader({
  cwd,
  agentDir,
  settingsManager,
  noExtensions: true,
  noThemes: true,
  noSkills: true,
  noPromptTemplates: true,
  noContextFiles: true,
  systemPrompt: "Return a single JSON object.",
});
await resourceLoader.reload();
const modelRuntime = await ModelRuntime.create({
  authPath: agentDir + "/auth.json",
  modelsPath: agentDir + "/models.json",
  allowModelNetwork: false,
});
const model = modelRuntime.getModel("lab", "local");
if (!model) throw Error("Local model not found");
const native = process.argv[2] === "tool";
const { session } = await createAgentSession({
  cwd,
  agentDir,
  settingsManager,
  resourceLoader,
  modelRuntime,
  model,
  thinkingLevel: "off",
  sessionManager: SessionManager.inMemory(cwd),
  tools: native ? ["preview_gain"] : [],
  customTools: native ? [gain] : [],
});
const send = (o) => process.stdout.write(JSON.stringify(o) + "\n");
session.subscribe(send);
const input = createInterface({ input: process.stdin });
input.on("line", async (line) => {
  const { type, id, message } = JSON.parse(line);
  try {
    let data;
    if (type === "get_state")
      data = {
        active: session.getActiveToolNames(),
        streaming: session.isStreaming,
      };
    else if (type === "prompt") await session.prompt(message);
    else if (type === "follow_up")
      data = { disposition: await session.followUp(message) };
    else if (type === "clear_queue") data = session.clearQueue();
    else if (type === "abort") await session.abort();
    else if (type === "disable") session.setActiveToolsByName([]);
    else throw Error("unsupported");
    send({ type: "response", id, command: type, success: true, data });
  } catch (e) {
    send({
      type: "response",
      id,
      command: type,
      success: false,
      error: e.message,
    });
  }
});
input.on("close", () => {
  session.dispose();
  process.exitCode = 0;
});
