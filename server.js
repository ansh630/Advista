const http = require("http");
const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");

const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "data");
const SUBMISSIONS_FILE = path.join(DATA_DIR, "submissions.jsonl");
const SUBMISSIONS_CSV_FILE = path.join(DATA_DIR, "submissions.csv");
const CSV_COLUMNS = ["createdAt", "name", "email", "message", "source", "id"];

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

function cleanText(value, maxLength) {
  return String(value || "").trim().slice(0, maxLength);
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function escapeCsvValue(value) {
  const text = String(value || "");
  return `"${text.replace(/"/g, '""')}"`;
}

async function appendSubmissionCsv(submission) {
  let shouldWriteHeader = false;

  try {
    const stats = await fs.stat(SUBMISSIONS_CSV_FILE);
    shouldWriteHeader = stats.size === 0;
  } catch {
    shouldWriteHeader = true;
  }

  const rows = [];
  if (shouldWriteHeader) {
    rows.push(CSV_COLUMNS.join(","));
  }
  rows.push(CSV_COLUMNS.map((column) => escapeCsvValue(submission[column])).join(","));

  await fs.appendFile(SUBMISSIONS_CSV_FILE, `${rows.join("\n")}\n`, "utf8");
}

async function readBody(req) {
  const chunks = [];
  let size = 0;

  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 32) {
      throw new Error("Payload too large");
    }
    chunks.push(chunk);
  }

  return Buffer.concat(chunks).toString("utf8");
}

async function handleContact(req, res) {
  try {
    const rawBody = await readBody(req);
    const payload = JSON.parse(rawBody || "{}");

    const submission = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      name: cleanText(payload.name, 120),
      email: cleanText(payload.email, 200).toLowerCase(),
      message: cleanText(payload.message, 3000),
      source: "advista-contact-form"
    };

    if (!submission.name || !isValidEmail(submission.email) || !submission.message) {
      return sendJson(res, 400, {
        ok: false,
        message: "Please enter your name, a valid email, and your message."
      });
    }

    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.appendFile(SUBMISSIONS_FILE, `${JSON.stringify(submission)}\n`, "utf8");
    await appendSubmissionCsv(submission);

    return sendJson(res, 201, {
      ok: true,
      message: "Thanks. We received your message."
    });
  } catch (error) {
    if (error.message === "Payload too large") {
      return sendJson(res, 413, {
        ok: false,
        message: "Message is too large."
      });
    }

    return sendJson(res, 500, {
      ok: false,
      message: "Something went wrong. Please try again."
    });
  }
}

async function handleCsvDownload(req, res) {
  const requestUrl = new URL(req.url, `http://${req.headers.host}`);
  const adminToken = process.env.ADMIN_TOKEN;

  if (!adminToken) {
    return sendJson(res, 503, {
      ok: false,
      message: "CSV download is not configured. Set ADMIN_TOKEN in your hosting environment."
    });
  }

  if (requestUrl.searchParams.get("token") !== adminToken) {
    return sendJson(res, 401, {
      ok: false,
      message: "Invalid token."
    });
  }

  try {
    const file = await fs.readFile(SUBMISSIONS_CSV_FILE);
    res.writeHead(200, {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="advista-submissions.csv"',
      "Content-Length": file.length
    });
    res.end(file);
  } catch (error) {
    if (error.code === "ENOENT") {
      const emptyCsv = `${CSV_COLUMNS.join(",")}\n`;
      res.writeHead(200, {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="advista-submissions.csv"',
        "Content-Length": Buffer.byteLength(emptyCsv)
      });
      return res.end(emptyCsv);
    }

    return sendJson(res, 500, {
      ok: false,
      message: "Could not read submissions."
    });
  }
}

async function serveStatic(req, res) {
  const requestUrl = new URL(req.url, `http://${req.headers.host}`);
  const pathname = decodeURIComponent(requestUrl.pathname);
  const requestedPath = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.normalize(path.join(ROOT, requestedPath));

  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }

  try {
    const file = await fs.readFile(filePath);
    const type = contentTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": type });
    res.end(file);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
  }
}

const server = http.createServer((req, res) => {
  if (req.method === "POST" && req.url === "/api/contact") {
    handleContact(req, res);
    return;
  }

  if (req.method === "GET" && req.url.startsWith("/api/submissions.csv")) {
    handleCsvDownload(req, res);
    return;
  }

  if (req.method === "GET" || req.method === "HEAD") {
    serveStatic(req, res);
    return;
  }

  res.writeHead(405, { Allow: "GET, HEAD, POST" });
  res.end("Method not allowed");
});

server.listen(PORT, () => {
  console.log(`Advista website running at http://localhost:${PORT}`);
});
