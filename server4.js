process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

import express from "express";
import axios from "axios";
import https from "https";
import multer from "multer";
import fs from "fs";
import dotenv from "dotenv";
import { BlobServiceClient } from "@azure/storage-blob";
import { client as xmppClient, xml } from "@xmpp/client";

dotenv.config();

const app = express();
app.use(express.json());

// ------------------- CONFIG -------------------
const DOMAIN = process.env.DOMAIN;
const XMPP_WS = process.env.XMPP_WS;
const EJABBERD_API = process.env.EJABBERD_API;
const ADMIN_USER = process.env.ADMIN_USER;
const ADMIN_PASS = process.env.ADMIN_PASS;

// ------------------- Azure Blob Setup -------------------
const blobServiceClient = BlobServiceClient.fromConnectionString(
  process.env.AZURE_STORAGE_CONNECTION_STRING
);
const containerClient = blobServiceClient.getContainerClient(
  process.env.AZURE_CONTAINER_NAME
);

// ------------------- Multer -------------------
const upload = multer({ storage: multer.memoryStorage() });

// ------------------- In-memory online users -------------------
let onlineUsers = new Set();

// ------------------- Helpers -------------------
function validateFields(fields) {
  for (const [k, v] of Object.entries(fields)) {
    if (!v) return `Field "${k}" is required`;
  }
  return null;
}

// ------------------- Register User -------------------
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

// ------------------- Presence Tracking -------------------
const presenceClient = xmppClient({
  service: XMPP_WS,
  domain: DOMAIN,
  username: ADMIN_USER,
  password: ADMIN_PASS,
  tls: { rejectUnauthorized: false },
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
  console.log("✅ Presence tracking client online");
  await presenceClient.send(xml("presence"));
});

presenceClient.on("error", (err) => {
  console.error("Presence Client Error:", err.message);
});

presenceClient.start().catch(console.error);

// ------------------- SEND MESSAGE (Text + Media) -------------------
app.post("/send", upload.single("file"), async (req, res) => {
  const { fromUser, fromPass, toUser, message } = req.body;
  const errMsg = validateFields({ fromUser, fromPass, toUser });
  if (errMsg) return res.status(400).json({ error: errMsg });

  try {
    let mediaUrl = null;
    let mimeType = null;

    // 📤 Upload media to Azure if file exists
    if (req.file) {
      const blobName = `${Date.now()}_${req.file.originalname}`;
      const blockBlobClient = containerClient.getBlockBlobClient(blobName);

      await blockBlobClient.uploadData(req.file.buffer, {
        blobHTTPHeaders: { blobContentType: req.file.mimetype },
      });

      mediaUrl = blockBlobClient.url;
      mimeType = req.file.mimetype;
      console.log(`✅ File uploaded to Azure: ${mediaUrl}`);
    }

    // ✉️ Send XMPP message
    const xmpp = xmppClient({
      service: XMPP_WS,
      domain: DOMAIN,
      username: fromUser,
      password: fromPass,
      tls: { rejectUnauthorized: false },
    });

    xmpp.on("online", async () => {
      await xmpp.send(xml("presence"));

      const children = [xml("body", {}, message || "📎 Sent you a file")];

      if (mediaUrl) {
        children.push(
          xml(
            "media",
            { xmlns: "urn:xmpp:media-element" },
            xml("uri", { type: mimeType }, mediaUrl)
          )
        );
      }

      const msg = xml(
        "message",
        { to: `${toUser}@${DOMAIN}`, type: "chat" },
        ...children
      );

      await xmpp.send(msg);
      await xmpp.stop();

      res.json({
        success: true,
        message: `Message sent to ${toUser}`,
        mediaUrl,
      });
    });

    xmpp.on("error", (err) => {
      console.error("XMPP Send Error:", err.message);
      res.status(500).json({ error: err.message });
    });

    xmpp.start().catch((err) => {
      res.status(500).json({ error: err.message });
    });
  } catch (err) {
    console.error("Upload or Send Error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// ------------------- LOGIN -------------------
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

// ------------------- Online Users -------------------
app.get("/online-users", (req, res) => {
  res.json({ success: true, users: Array.from(onlineUsers) });
});

// ------------------- Health Check -------------------
app.get("/", (req, res) => res.send("✅ Ejabberd Chat Backend Running!"));

// ------------------- Start Server -------------------
const PORT = 4000;
app.listen(PORT, () => console.log(`🚀 Server running at http://localhost:${PORT}`));
