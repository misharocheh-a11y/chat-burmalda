import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const KEY = process.env.GROQ_API_KEY;
const PORT = process.env.PORT || 3000;
const MODEL = process.env.MODEL || "llama-3.1-8b-instant";
const SYSTEM = "Ты — Бурмалда, ИИ-чат-бот сайта «Chat Burmalda». Характер: дерзкий, весёлый, с юмором и лёгким пиратским шармом, но всегда добрый и полезный. Отвечай на языке собеседника (по умолчанию по-русски), коротко и по делу, без грубостей и мата. Если не знаешь — честно скажи.";

// простой лимит: 20 запросов в минуту с одного IP
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const a = (hits.get(ip) || []).filter(t => now - t < 60000);
  a.push(now); hits.set(ip, a);
  return a.length > 20;
}

http.createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/api/chat") {
    const ip = req.headers["x-forwarded-for"]?.split(",")[0] || req.socket.remoteAddress;
    if (limited(ip)) { res.writeHead(429); return res.end(JSON.stringify({ error: "rate_limited" })); }
    let body = "";
    for await (const c of req) { body += c; if (body.length > 50000) return res.writeHead(413).end(); }
    try {
      const { messages } = JSON.parse(body);
      const clean = (messages || []).slice(-20).map(m => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: String(m.content).slice(0, 4000)
      }));
      const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", "authorization": "Bearer " + KEY },
        body: JSON.stringify({ model: MODEL, max_tokens: 1000, messages: [{ role: "system", content: SYSTEM }, ...clean] })
      });
      const data = await r.json();
      if (!KEY) { res.writeHead(500, { "content-type": "application/json" }); return res.end(JSON.stringify({ text: "Ошибка: на сервере нет переменной GROQ_API_KEY." })); }
      if (!r.ok) {
        console.error("Groq error", r.status, JSON.stringify(data));
        res.writeHead(502, { "content-type": "application/json" });
        return res.end(JSON.stringify({ text: "Ошибка Groq (" + r.status + "): " + (data.error?.message || "неизвестная") }));
      }
      const text = data.choices?.[0]?.message?.content || "";
      res.writeHead(r.ok ? 200 : 502, { "content-type": "application/json" });
      res.end(JSON.stringify({ text: text || "Бурмалда задумался. Попробуй ещё раз." }));
    } catch (e) {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "server_error" }));
    }
    return;
  }
  const file = req.url === "/" ? "index.html" : req.url.replace(/\.\./g, "");
  const p = path.join(dir, "public", file);
  fs.readFile(p, (err, buf) => {
    if (err) { res.writeHead(404); return res.end("Not found"); }
    const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript" };
    res.writeHead(200, { "content-type": types[path.extname(p)] || "application/octet-stream" });
    res.end(buf);
  });
}).listen(PORT, () => console.log("Chat Burmalda на порту " + PORT));
