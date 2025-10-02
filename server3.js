process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

import express from "express";
import axios from "axios";
import https from "https";
import { client as xmppClient, xml } from "@xmpp/client";

const app = express();
app.use(express.json());

// ------------------- Configuration -------------------
const DOMAIN = "chat.phnk.in";
// 🔥 Use correct WebSocket endpoint. If `/ws` fails, switch to `/xmpp-websocket`
const XMPP_WS = "wss://20.84.64.71:5443/ws";
const EJABBERD_API = "https://20.84.64.71:5280/api/register";

// ✅ Admin credentials (use short username + domain separately)
const ADMIN_USER = "admin";
const ADMIN_PASS = "password123";

// ------------------- In-Memory Online User List -------------------
let onlineUsers = new Set();

// ------------------- Helper -------------------
function validateFields(fields) {
  for (const [k, v] of Object.entries(fields)) {
    if (!v) return `Field "${k}" is required`;
  }
  return null;
}

// ------------------- Register User via Admin API -------------------
async function registerUser(user, password) {
  try {
    const res = await axios.post(
      EJABBERD_API,
      { user, host: DOMAIN, password },
      {
        auth: { username: `${ADMIN_USER}@${DOMAIN}`, password: ADMIN_PASS },
        httpsAgent: new https.Agent({ rejectUnauthorized: false }),
      }
    );
    return res.data;
  } catch (err) {
    if (err.response?.data) {
      throw new Error(JSON.stringify(err.response.data));
    } else {
      throw new Error(err.toString());
    }
  }
}

app.post("/register", async (req, res) => {
  const { user, password } = req.body;
  const errMsg = validateFields({ user, password });
  if (errMsg) return res.status(400).json({ error: errMsg });

  try {
    const result = await registerUser(user, password);
    res.json({ success: true, result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ------------------- Presence Tracking Client -------------------
const presenceClient = xmppClient({
  service: XMPP_WS,
  domain: DOMAIN,
  username: ADMIN_USER, // ✅ use just "admin"
  password: ADMIN_PASS,
  tls: { rejectUnauthorized: false }, // ✅ TLS ignore self-signed
});

presenceClient.on("stanza", (stanza) => {
  if (stanza.is("presence")) {
    const from = stanza.attrs.from;
    const type = stanza.attrs.type;
    if (!type) {
      onlineUsers.add(from.split("/")[0]);
    } else if (type === "unavailable") {
      onlineUsers.delete(from.split("/")[0]);
    }
  }
});

presenceClient.on("online", async () => {
  console.log("Presence tracking client online");
  await presenceClient.send(xml("presence"));
});

presenceClient.on("error", (err) => {
  console.error("Presence Client Error:", err.message);
});

presenceClient.start().catch(console.error);

// ------------------- Send Message -------------------
app.post("/send", async (req, res) => {
  const { fromUser, fromPass, toUser, message } = req.body;
  const errMsg = validateFields({ fromUser, fromPass, toUser, message });
  if (errMsg) return res.status(400).json({ error: errMsg });

  try {
    const xmpp = xmppClient({
      service: XMPP_WS,
      domain: DOMAIN,
      username: fromUser,
      password: fromPass,
      tls: { rejectUnauthorized: false }, // ✅ ignore cert issue
    });

    xmpp.on("online", async () => {
      await xmpp.send(xml("presence"));
      const msg = xml(
        "message",
        { to: `${toUser}@${DOMAIN}`, type: "chat" },
        xml("body", {}, message)
      );
      await xmpp.send(msg);
      await xmpp.stop();
      res.json({ success: true, message: `Message sent to ${toUser}` });
    });

    xmpp.on("error", (err) => {
      console.error("XMPP Send Error:", err.message);
      res.status(500).json({ error: err.message });
    });

    xmpp.start().catch((err) => {
      res.status(500).json({ error: err.message });
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ------------------- Real Login & Appear Online -------------------
app.post("/login", async (req, res) => {
  const { user, password } = req.body;
  const errMsg = validateFields({ user, password });
  if (errMsg) return res.status(400).json({ error: errMsg });

  try {
    const xmpp = xmppClient({
      service: XMPP_WS,
      domain: DOMAIN,
      username: user,
      password,
      tls: { rejectUnauthorized: false },
    });

    xmpp.on("online", async (address) => {
      console.log(`${address.toString()} is online`);
      await xmpp.send(xml("presence"));
      onlineUsers.add(`${user}@${DOMAIN}`);
      res.json({ success: true, message: `${user} is now online` });
    });

    xmpp.on("error", (err) => {
      console.error("XMPP Login Error:", err.message);
    });

    xmpp.start().catch((err) => {
      console.error("XMPP Start Error:", err.message);
      res.status(500).json({ error: err.message });
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ------------------- Get Online Users -------------------
app.get("/online-users", (req, res) => {
  res.json({ success: true, users: Array.from(onlineUsers) });
});

// ------------------- Health Check -------------------
app.get("/", (req, res) => res.send("Ejabberd Chat Backend Running!"));

// ------------------- Start Server -------------------nod
const PORT = 4000;
app.listen(PORT, () => console.log(`Server running at http://localhost:${PORT}`));
