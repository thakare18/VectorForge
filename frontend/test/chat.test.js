import { test } from "node:test";
import assert from "node:assert/strict";
import { componentHarness } from "./helpers/componentHarness.js";
import { harness } from "./helpers/harness.js";

async function chatPage(chat, ragChat = chat, mode = "general", loading = false) {
  const actions = Object.fromEntries(["addMessage", "setChatLoading", "setChatMode", "clearChat"].map((type) =>
    [type, (payload) => ({ type, payload })]));
  const mocks = {
    "lucide-react": { MessageSquare: "MessageSquare", Trash2: "Trash2" },
    "../services/ai.service": { chat, ragChat },
    "../store/slices/chatSlice": actions,
    ...Object.fromEntries(["common/PageHeader", "common/Card", "common/EmptyState", "chat/ChatMessage", "chat/ChatInput"].map((name) =>
      [`../components/${name}`, { default: name.split("/")[1] }]))
  };
  const h = await componentHarness("Chat", {}, "", {
    reduxState: { chat: { messages: [], mode, loading }, settings: { similarityThreshold: 0.7 } }, mocks
  });
  h.all((node) => node.type === "ChatInput")[0].props.onChange("hello");
  return h;
}
test("chat sends once during a pending request and releases the send guard after completion", async () => {
  let resolve, calls = 0;
  const h = await chatPage(() => { calls++; return new Promise((r) => { resolve = r; }); });
  const input = h.all((n) => n.type === "ChatInput")[0];
  const pending = input.props.onSubmit(); await input.props.onSubmit(); assert.equal(calls, 1);
  resolve({ data: { answer: "Hello" } }); await pending;
  assert.equal(h.actions.filter((a) => a.type === "addMessage").length, 2);
  assert.equal(h.actions.at(-1).payload, false);
});
test("RAG forwards the threshold and errors clear loading with readable recovery feedback", async () => {
  const h = await chatPage(() => { throw new Error("wrong mode"); }, async (text, threshold) => {
    assert.equal(text, "hello"); assert.equal(threshold, 0.7); throw new Error("AI usage limit reached.");
  }, "rag");
  await h.all((n) => n.type === "ChatInput")[0].props.onSubmit();
  assert.match(h.actions.find((a) => a.payload?.content?.startsWith("Error:")).payload.content, /usage limit/);
  assert.equal(h.actions.at(-1).payload, false);
});
test("chat IDs remain unique when several messages are added in the same millisecond", async () => {
  const h = await harness(), { store } = await h.use("store/store.js"), { addMessage } = await h.use("store/slices/chatSlice.js");
  for (let i = 0; i < 50; i++) store.dispatch(addMessage({ content: "message" }));
  const ids = store.getState().chat.messages.map((m) => m.id);
  assert.equal(new Set(ids).size, ids.length);
});
