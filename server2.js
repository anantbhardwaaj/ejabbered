// // file: server.js
// import express from "express";
// import axios from "axios";
// import https from "https";
// import { client as xmppClient, xml } from "@xmpp/client";

// const app = express();
// app.use(express.json());

// // ------------------- Configuration -------------------
// const DOMAIN = "chat.phnk.in";
// const XMPP_WS = "wss://20.84.64.71:5443/ws"; // ejabberd WebSocket
// const EJABBERD_API = "https://20.84.64.71:5280/api/register"; // admin API
// const ADMIN_USER = "admin"; // ejabberd admin username
// const ADMIN_PASS = "password123"; // ejabberd admin password

// // ------------------- Helper -------------------
// function validateFields(fields) {
//   for (const [k, v] of Object.entries(fields)) {
//     if (!v) return `Field "${k}" is required`;
//   }
//   return null;
// }

// // ------------------- Register User via Admin API -------------------
// async function registerUser(user, password) {
//   try {
//     const res = await axios.post(
//       EJABBERD_API,
//       { user, host: DOMAIN, password },
//       {
//         auth: { username: ADMIN_USER, password: ADMIN_PASS },
//         httpsAgent: new https.Agent({ rejectUnauthorized: false }) // Ignore self-signed
//       }
//     );
//     return res.data;
//   } catch (err) {
//     if (err.response?.data) {
//       throw new Error(JSON.stringify(err.response.data)); // Proper JSON for PowerShell
//     } else {
//       throw new Error(err.toString());
//     }
//   }
// }

// app.post("/register", async (req, res) => {
//   const { user, password } = req.body;
//   const errMsg = validateFields({ user, password });
//   if (errMsg) return res.status(400).json({ error: errMsg });

//   try {
//     const result = await registerUser(user, password);
//     res.json({ success: true, result });
//   } catch (err) {
//     res.status(500).json({ error: err.message });
//   }
// });

// // ------------------- Send Message via XMPP -------------------
// async function sendMessage(fromUser, fromPass, toUser, message) {
//   return new Promise((resolve, reject) => {
//     const xmpp = xmppClient({
//       service: XMPP_WS,
//       domain: DOMAIN,
//       username: fromUser,
//       password: fromPass
//     });

//     let recipientOnline = false;
//     let finished = false;

//     xmpp.on("stanza", (stanza) => {
//       if (stanza.is("presence")) {
//         const from = stanza.attrs.from || "";
//         if (
//           from.toLowerCase().startsWith(`${toUser}@${DOMAIN}`.toLowerCase()) &&
//           stanza.attrs.type !== "unavailable"
//         ) {
//           recipientOnline = true;
//         }
//       }
//     });

//     xmpp.on("online", async () => {
//       await xmpp.send(xml("presence")); // announce presence

//       setTimeout(async () => {
//         if (!recipientOnline) {
//           finished = true;
//           await xmpp.stop().catch(() => {});
//           return reject(new Error(`${toUser} is offline`));
//         }

//         const msg = xml(
//           "message",
//           { to: `${toUser}@${DOMAIN}`, type: "chat" },
//           xml("body", {}, message)
//         );

//         try {
//           await xmpp.send(msg);
//           finished = true;
//           await xmpp.stop().catch(() => {});
//           resolve(`Message sent to ${toUser}`);
//         } catch (err) {
//           finished = true;
//           await xmpp.stop().catch(() => {});
//           reject(err);
//         }
//       }, 3000); // wait 3s for presence
//     });

//     xmpp.on("error", async (err) => {
//       if (!finished) {
//         finished = true;
//         await xmpp.stop().catch(() => {});
//         reject(err);
//       }
//     });

//     xmpp.start().catch((err) => reject(err));
//   });
// }

// // ------------------- Get Online Users -------------------
// app.get("/online-users", async (req, res) => {
//   try {
//     const response = await axios.post(
//       "https://20.84.64.71:5280/api/connected_users_vhost",
//       { host: DOMAIN },
//       {
//         auth: { username: ADMIN_USER, password: ADMIN_PASS },
//         httpsAgent: new https.Agent({ rejectUnauthorized: false }), // ignore self-signed SSL
//       }
//     );

//     res.json({ success: true, users: response.data.users });
//   } catch (err) {
//     if (err.response?.data) {
//       res.status(500).json({ error: err.response.data });
//     } else {
//       res.status(500).json({ error: err.message });
//     }
//   }
// });


// app.post("/send", async (req, res) => {
//   const { fromUser, fromPass, toUser, message } = req.body;
//   const errMsg = validateFields({ fromUser, fromPass, toUser, message });
//   if (errMsg) return res.status(400).json({ error: errMsg });

//   try {
//     const result = await sendMessage(fromUser, fromPass, toUser, message);
//     res.json({ success: true, message: result });
//   } catch (err) {
//     res.status(500).json({ error: err.message });
//   }
// });

// // ------------------- Health Check -------------------
// app.get("/", (req, res) => res.send("Ejabberd Chat Backend Running!"));

// // ------------------- Start Server -------------------
// const PORT = 4000;
// app.listen(PORT, () => console.log(`Server running at http://localhost:${PORT}`));






// 2222




process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";


import express from "express";
import axios from "axios";
import https from "https";
import { client as xmppClient, xml } from "@xmpp/client";

const app = express();
app.use(express.json());

// ------------------- Configuration -------------------
const DOMAIN = "chat.phnk.in";
const XMPP_WS = "wss://20.84.64.71:5443/ws";
const EJABBERD_API = "https://20.84.64.71:5280/api/register";
const ADMIN_USER = "admin@chat.phnk.in";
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
        auth: { username: ADMIN_USER, password: ADMIN_PASS },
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
  username: ADMIN_USER.split("@")[0],
  password: ADMIN_PASS,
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

  // Subscribe to all users' presence
  await presenceClient.send(
    xml(
      "presence",
      { type: "subscribe" },
      xml("status", {}, "Subscribe to all users presence")
    )
  );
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
    });

    xmpp.on("online", async (address) => {
      console.log(`${address.toString()} is online`);
      await xmpp.send(xml("presence"));

      // Track in local set (same format as presenceClient does)
      onlineUsers.add(`${user}@${DOMAIN}`);

      res.json({ success: true, message: `${user} is now online` });
    });

    xmpp.on("error", (err) => {
      console.error("XMPP Error:", err.message);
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

// ------------------- Start Server -------------------
const PORT = 4000;
app.listen(PORT, () => console.log(`Server running at http://localhost:${PORT}`));






// 33333




// process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

// import express from "express";
// import axios from "axios";
// import https from "https";

// const app = express();
// app.use(express.json());

// // ------------------- Configuration -------------------
// const DOMAIN = "chat.phnk.in";
// const XMPP_WS = "wss://20.84.64.71:5443/ws";
// const EJABBERD_API_REGISTER = "https://20.84.64.71:5280/api/register";
// const EJABBERD_CONNECTED_USERS_API = "https://20.84.64.71:5280/api/connected_users_vhost";

// const ADMIN_USER = "admin@chat.phnk.in";
// const ADMIN_PASS = "password123";

// // ------------------- Helper -------------------
// function validateFields(fields) {
//   for (const [k, v] of Object.entries(fields)) {
//     if (!v) return `Field "${k}" is required`;
//   }
//   return null;
// }

// // ------------------- Register User -------------------
// async function registerUser(user, password) {
//   try {
//     const res = await axios.post(
//       EJABBERD_API_REGISTER,
//       { user, host: DOMAIN, password },
//       {
//         auth: { username: ADMIN_USER, password: ADMIN_PASS },
//         httpsAgent: new https.Agent({ rejectUnauthorized: false }),
//       }
//     );
//     return res.data;
//   } catch (err) {
//     if (err.response?.data) {
//       throw new Error(JSON.stringify(err.response.data));
//     } else {
//       throw new Error(err.toString());
//     }
//   }
// }

// app.post("/register", async (req, res) => {
//   const { user, password } = req.body;
//   const errMsg = validateFields({ user, password });
//   if (errMsg) return res.status(400).json({ error: errMsg });

//   try {
//     const result = await registerUser(user, password);
//     res.json({ success: true, result });
//   } catch (err) {
//     res.status(500).json({ error: err.message });
//   }
// });

// // ------------------- Get Online Users -------------------
// app.get("/online-users", async (req, res) => {
//   try {
//     const response = await axios.post(
//       EJABBERD_CONNECTED_USERS_API,
//       { host: DOMAIN },
//       {
//         auth: { username: ADMIN_USER, password: ADMIN_PASS },
//         httpsAgent: new https.Agent({ rejectUnauthorized: false }),
//       }
//     );

//     // Format user list removing domain/resource
//     const users = response.data.users.map(jid => jid.split("@")[0]);
//     res.json({ success: true, onlineUsers: Array.from(new Set(users)) });
//   } catch (err) {
//     console.error("Error fetching online users:", err.message);
//     res.status(500).json({ success: false, error: err.message });
//   }
// });

// // ------------------- Health Check -------------------
// app.get("/", (req, res) => res.send("Ejabberd Chat Backend Running!"));

// // ------------------- Start Server -------------------
// const PORT = 4000;
// app.listen(PORT, () => console.log(`Server running at http://localhost:${PORT}`));
