import fs from "node:fs";
export default (pi) => {
  pi.on("before_agent_start", () => {
    if (fs.existsSync("revoked")) pi.setActiveTools([]);
  });
  pi.on("input", (event) => {
    if (event.input?.text === "consume-quiet" || event.text === "consume-quiet")
      return { action: "handled" };
  });
};
