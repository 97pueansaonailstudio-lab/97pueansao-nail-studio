// Run: node line-webhook.test.mjs (Node 23.6+ strips TypeScript types). Stubs Deno and LINE, sends nothing.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

let handler;
const env = { LINE_CHANNEL_SECRET: "test-secret", LINE_CHANNEL_ACCESS_TOKEN: "test-token" };
globalThis.Deno = { env: { get: (name) => env[name] }, serve: (fn) => { handler = fn; } };
const replies = [];
globalThis.fetch = async (url, options) => {
  replies.push({ url, headers: options.headers, body: JSON.parse(options.body) });
  return new Response("{}");
};
console.error = () => {};
await import("./supabase/functions/line-webhook/index.ts");

const send = (payload, signature) => {
  const body = JSON.stringify(payload);
  return handler(new Request("https://example.test", {
    method: "POST",
    body,
    headers: { "x-line-signature": signature ?? createHmac("sha256", env.LINE_CHANNEL_SECRET).update(body).digest("base64") }
  }));
};
const group = { type: "group", groupId: "Cgroup123", userId: "Uuser" };

assert.equal((await send({ events: [] })).status, 200, "LINE verify request");
assert.equal((await send({ events: [{ type: "join", replyToken: "r1", source: group }] }, "AAAA")).status, 401, "bad signature");
assert.equal((await send({ events: [] }, "not base64!")).status, 401, "garbage signature");
assert.equal(replies.length, 0);

await send({ events: [{ type: "join", replyToken: "r1", source: group }] });
assert.equal(replies.length, 1);
assert.equal(replies[0].url, "https://api.line.me/v2/bot/message/reply");
assert.equal(replies[0].headers.Authorization, "Bearer test-token");
assert.equal(replies[0].body.replyToken, "r1");
assert.match(replies[0].body.messages[0].text, /Cgroup123/);

await send({ events: [
  { type: "message", replyToken: "r2", source: group, message: { type: "text", text: " GroupID " } },
  { type: "message", replyToken: "r3", source: group, message: { type: "text", text: "สวัสดี" } },
  { type: "message", replyToken: "r4", source: { type: "user", userId: "Uuser" }, message: { type: "text", text: "groupid" } }
] });
assert.deepEqual(replies.map((reply) => reply.body.replyToken), ["r1", "r2"], "only groupid in a group gets a reply");
console.log("line-webhook tests passed");
