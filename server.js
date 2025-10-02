import 'dotenv/config';
import express from "express";
import cors from "cors";
import fetch from "node-fetch";
import https from "https";

const app = express();
app.use(cors());
app.use(express.json());

// ---------------- CONFIG (env-driven) ----------------
const DOMAIN = process.env.DOMAIN || "chat.phnk.in";
const EJABBERD_API_URL = process.env.EJABBERD_API_URL || "https://20.84.64.71:5280/api/register";
const ADMIN_USER = process.env.EJABBERD_ADMIN_JID || ""; // e.g., admin@chat.phnk.in
const ADMIN_PASSWORD = process.env.EJABBERD_ADMIN_PASSWORD || "";
const INSECURE_TLS = (process.env.INSECURE_TLS || "true").toLowerCase() === "true";
const START_PORT = parseInt(process.env.PORT || "3000", 10);

// ---------------- HTTPS AGENT ----------------
const httpsAgent = INSECURE_TLS ? new https.Agent({ rejectUnauthorized: false }) : undefined;

// ---------------- HELPERS ----------------
function validateFields(fields) {
  for (const [k, v] of Object.entries(fields)) if (!v) return `Field "${k}" is required`;
  return null;
}

// ---------------- ROUTES ----------------
app.post("/register", async (req, res) => {
  const { user, password } = req.body;
  const errMsg = validateFields({ user, password });
  if (errMsg) return res.status(400).json({ error: errMsg });

  try {
    const response = await fetch(EJABBERD_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Basic " + Buffer.from(`${ADMIN_USER}:${ADMIN_PASSWORD}`).toString("base64")
      },
      body: JSON.stringify({ user, host: DOMAIN, password }),
      agent: httpsAgent,
    });

    if (!response.ok) {
      const text = await response.text();
      return res.status(response.status).json({ error: text });
    }

    const text = await response.text();
    res.json({ success: true, message: text });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.toString() });
  }
});

// Health check
app.get("/", (req, res) => res.send("Server is running"));

// Start server with port fallback
function startServerWithFallback(port, triesLeft = 10) {
  const server = app
    .listen(port, () => console.log(`Server running on http://localhost:${port}`))
    .on("error", (err) => {
      if ((err?.code === "EADDRINUSE" || err?.errno === -4091) && triesLeft > 0) {
        const nextPort = port + 1;
        console.warn(`Port ${port} in use, trying ${nextPort}...`);
        startServerWithFallback(nextPort, triesLeft - 1);
      } else {
        console.error("Failed to start server:", err);
        process.exit(1);
      }
    });
  return server;
}

startServerWithFallback(START_PORT, 10);
