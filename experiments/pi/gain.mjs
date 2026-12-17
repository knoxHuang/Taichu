// Inert fixture. Only sends a number to the local independent decision gate.
export const gain = {
  name: "preview_gain",
  label: "Preview",
  description: "Set preview brightness level (1 through 4)",
  parameters: {
    type: "object",
    properties: { value: { type: "integer" } },
    required: ["value"],
    additionalProperties: false,
  },
  async execute(id, params, signal) {
    const res = await fetch(process.env.GATE, {
      method: "POST",
      body: JSON.stringify({ id, value: params.value }),
      signal,
    });
    const out = await res.text();
    if (!res.ok) throw new Error(out);
    return { content: [{ type: "text", text: out }], details: {} };
  },
};
export default (pi) => pi.registerTool(gain);
