import assert from "node:assert/strict";
import { test } from "node:test";
import { createInbox } from "./local-inbox.mjs";

test("local inbox captures/deduplicates mail and isolates HTML previews", async () => {
  const inbox = createInbox();
  await new Promise(resolve => inbox.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${inbox.address().port}`;
  const headers = { "content-type": "application/json", "idempotency-key": "form/test" };
  const message = { to: ["test@example.invalid"], subject: "Test", text: "Reset link", html: '<h1>Test</h1><img src="https://projects.associazionesportivaama.org/assets/email-logo-ama-bianco.png">' };
  const post = () => fetch(`${base}/api/messages`, { method: "POST", headers, body: JSON.stringify(message) });
  try {
    const first = await (await post()).json();
    assert.match(first.id, /^local-/);
    assert.deepEqual(await (await post()).json(), first);
    const list = await fetch(`${base}/api/messages`, { headers });
    const messages = await list.json();
    assert.equal(messages.length, 1);
    assert.equal(messages[0].text, message.text);
    assert.equal(messages[0].html, message.html);
    const preview = await fetch(`${base}/messages/${first.id}/html`, { headers });
    const html = await preview.text();
    assert.match(html, /src="data:image\/png;base64,/);
    assert.ok(!html.includes("https://projects.associazionesportivaama.org/assets/"));
    assert.match(preview.headers.get("content-security-policy"), /^sandbox;/);
    assert.equal(preview.headers.get("cache-control"), "no-store");
    const blocked = await fetch(`${base}/api/messages`, { headers: { ...headers, origin: "https://unrelated.example" } });
    assert.equal(blocked.status, 403);
    const bad = await fetch(`${base}/api/messages`, { method: "POST", headers, body: "{}" });
    assert.equal(bad.status, 400);
  } finally { await new Promise(resolve => inbox.close(resolve)); }
});
