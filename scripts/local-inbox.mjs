import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

const LOGOS = ["email-logo-trasformazioni.png", "email-logo-ama-bianco.png", "email-logo-csen.png"];
const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8">
<title>AMA local inbox</title><h1>Local inbox — nothing is sent</h1>
<p>Last 100 messages, in memory only. Restarting clears the inbox.
Form recipient, CC, text and HTML are captured; password reset links work locally.
HTML previews embed local project logos; captured payloads retain production URLs.</p>
<button id="refresh">Refresh</button><main></main>
<script>
async function refresh() {
  const response = await fetch('/api/messages');
  if (!response.ok) throw new Error('Inbox unavailable');
  const messages = await response.json();
  document.querySelector('main').replaceChildren(...messages.map(message => {
    const article = document.createElement('article');
    const heading = document.createElement('h2');
    heading.textContent = message.subject;
    const details = document.createElement('pre');
    details.textContent = JSON.stringify({to:message.to,cc:message.cc,reply_to:message.reply_to},null,2);
    const text = document.createElement('pre');
    text.style.whiteSpace = 'pre-wrap';
    text.textContent = message.text;
    article.append(heading, details, text);
    if (message.html) {
      const link = document.createElement('a');
      link.href = '/messages/' + message.id + '/html';
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = 'Preview HTML (scripts and forms disabled)';
      article.append(link);
    }
    return article;
  }));
}
document.querySelector('button').onclick = () => refresh().catch(error => alert(error.message));
refresh().catch(error => { document.querySelector('main').textContent = error.message; });
</script></html>`;

export function createInbox() {
  const messages = [];
  return createServer(async (req, res) => {
    const origin = `http://127.0.0.1:${req.socket.localPort}`;
    const reply = (status, body, type = "application/json") => {
      res.writeHead(status, {
        "content-type": `${type}; charset=utf-8`,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy": type === "text/html" && req.url !== "/"
          ? "sandbox; default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:"
          : "default-src 'self'; script-src 'unsafe-inline'; frame-ancestors 'none'",
      });
      res.end(type === "application/json" ? JSON.stringify(body) : body);
    };
    if (req.headers.host !== new URL(origin).host ||
        (req.headers.origin && req.headers.origin !== origin)) {
      reply(403, { error: "Local inbox origin required" });
      return;
    }
    if (req.method === "GET" && req.url === "/") {
      reply(200, PAGE, "text/html");
    } else if (req.method === "GET" && req.url === "/api/messages") {
      reply(200, messages);
    } else if (req.method === "GET" && /^\/messages\/[\w-]+\/html$/.test(req.url)) {
      const message = messages.find(({ id }) => req.url === `/messages/${id}/html`);
      let html = message?.html;
      try {
        for (const logo of LOGOS) {
          const url = `https://projects.associazionesportivaama.org/assets/${logo}`;
          if (html?.includes(url)) {
            const image = readFileSync(new URL(`../project/public/assets/${logo}`, import.meta.url));
            html = html.replaceAll(url, `data:image/png;base64,${image.toString("base64")}`);
          }
        }
      } catch {
        console.error("[local inbox] Could not load local project logos for HTML preview");
        reply(503, { error: "Could not load local project logos" });
        return;
      }
      reply(html ? 200 : 404, html ?? "Not found", "text/html");
    } else if (req.method === "POST" && req.url === "/api/messages") {
      if (req.headers["content-type"] !== "application/json") {
        reply(415, { error: "JSON required" });
        return;
      }
      try {
        const parts = [];
        let size = 0;
        for await (const part of req) {
          size += part.length;
          if (size > 128 * 1024) {
            reply(413, { error: "Message too large" });
            return;
          }
          parts.push(part);
        }
        const message = JSON.parse(Buffer.concat(parts).toString("utf8"));
        if (!message || typeof message !== "object" || !Array.isArray(message.to) ||
            !message.to.every(value => typeof value === "string") ||
            typeof message.subject !== "string" || typeof message.text !== "string" ||
            (message.html !== undefined && typeof message.html !== "string")) {
          reply(400, { error: "Invalid email payload" });
          return;
        }
        const key = req.headers["idempotency-key"];
        const existing = key && messages.find(message => message.key === key);
        if (existing) {
          reply(200, { id: existing.id });
          return;
        }
        const id = `local-${randomUUID()}`;
        messages.unshift({ ...message, id, key, captured_at: new Date().toISOString() });
        messages.splice(100);
        reply(200, { id });
      } catch {
        console.error("[local inbox] Invalid or interrupted message");
        reply(400, { error: "Invalid or interrupted JSON message" });
      }
    } else {
      reply(404, { error: "Not found" });
    }
  });
}
