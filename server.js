// WEB CHAT — lokal ishga tushirish uchun asosiy server (socket.io bilan).
// Vercel uchun api/index.js ga qarang.
const http = require("http");
const { Server } = require("socket.io");
const core = require("./lib/core");
const { app, q, one, all, uid, publicUser, isMember, messageDto, setBroadcast } = core;

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: false }, maxHttpBufferSize: 2e6 });

// REST orqali yuborilgan xabarlarni ham socket ichida tarqatish
setBroadcast((event, data, room) => { io.to(room).emit(event, data); });

const PORT = Number(process.env.PORT || 3000);

const online = new Map();
io.use((socket, next) => { try { socket.user = require("jsonwebtoken").verify(socket.handshake.auth?.token || "", core.SECRET); next(); } catch { next(new Error("AUTH_REQUIRED")); } });
io.on("connection", socket => {
  const userId = socket.user.id;
  if (!one("SELECT id FROM users WHERE id=?", userId)) { socket.disconnect(); return; }
  const sockets = online.get(userId) || new Set(); sockets.add(socket.id); online.set(userId, sockets);
  socket.join("user:" + userId);
  const myChats = all("SELECT chat_id FROM members WHERE user_id=?", userId); myChats.forEach(c => socket.join("chat:" + c.chat_id));
  socket.broadcast.emit("presence", { userId, online: true });
  socket.on("chat:join", ({ chatId } = {}) => { if (isMember(String(chatId || ""), userId)) socket.join("chat:" + chatId) });
  socket.on("message:send", payload => {
    const chatId = String(payload?.chatId || ""); if (!isMember(chatId, userId)) return;
    const type = ["text", "image", "gif", "audio", "file", "sticker"].includes(payload?.type) ? payload.type : "text";
    const text = String(payload?.text || "").slice(0, 5000), fileUrl = String(payload?.fileUrl || "").slice(0, 500), fileName = String(payload?.fileName || "").slice(0, 180);
    if (type === "text" && !text.trim()) return;
    if (["image", "gif", "audio", "file"].includes(type) && !fileUrl.startsWith("/uploads/") && !/^https:\/\/.+/i.test(fileUrl)) return;
    const m = { id: uid(), chat_id: chatId, sender_id: userId, type, text, file_url: fileUrl, file_name: fileName, created_at: Date.now(), edited_at: null, reply_to: payload?.replyTo || null };
    q("INSERT INTO messages(id,chat_id,sender_id,type,text,file_url,file_name,created_at,reply_to) VALUES(?,?,?,?,?,?,?,?,?)", m.id, m.chat_id, m.sender_id, m.type, m.text, m.file_url, m.file_name, m.created_at, m.reply_to);
    io.to("chat:" + chatId).emit("message:new", messageDto(m));
    io.to("chat:" + chatId).emit("chat:preview", { chatId, lastText: text || ({ image: "📷 Rasm", gif: "GIF", audio: "🎤 Ovozli xabar", file: "📎 Fayl", sticker: "Stiker" }[type] || "Xabar"), createdAt: m.created_at });
  });
  socket.on("typing", ({ chatId, active }) => { if (isMember(chatId, userId)) socket.to("chat:" + chatId).emit("typing", { chatId, userId, active: !!active }); });
  socket.on("message:read", ({ chatId, lastRead }) => { if (!isMember(chatId, userId)) return; const n = Number(lastRead) || Date.now(); q("INSERT INTO reads(chat_id,user_id,last_read) VALUES(?,?,?) ON CONFLICT(chat_id,user_id) DO UPDATE SET last_read=excluded.last_read", chatId, userId, n); socket.to("chat:" + chatId).emit("message:read", { chatId, userId, lastRead: n }); });
  socket.on("call:signal", ({ to, signal, callId }) => { if (!to || !signal) return; socket.to("user:" + to).emit("call:signal", { from: userId, signal, callId }); });
  socket.on("call:decline", ({ to, callId }) => socket.to("user:" + to).emit("call:decline", { from: userId, callId }));
  socket.on("disconnect", () => { const set = online.get(userId); if (set) { set.delete(socket.id); if (!set.size) { online.delete(userId); socket.broadcast.emit("presence", { userId, online: false }); } } });
});

server.listen(PORT, () => console.log(`WEB CHAT running: http://localhost:${PORT}`));
