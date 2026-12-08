const express = require("express");
const http = require("http");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { DatabaseSync } = require("node:sqlite");
const multer = require("multer");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: false }, maxHttpBufferSize: 2e6 });
const PORT = Number(process.env.PORT || 3000);
const SECRET = process.env.JWT_SECRET || "dev-only-change-this-secret-before-deploying";
const TENOR_KEY = process.env.TENOR_API_KEY || "";
const ROOT = __dirname, UPLOADS = path.join(ROOT, "uploads");
fs.mkdirSync(UPLOADS, { recursive: true });
const db = new DatabaseSync(path.join(ROOT, "webchat.sqlite"));
db.exec("PRAGMA journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, username TEXT UNIQUE COLLATE NOCASE, name TEXT NOT NULL, password TEXT NOT NULL, avatar TEXT, bio TEXT DEFAULT '', created_at INTEGER);
CREATE TABLE IF NOT EXISTS chats(id TEXT PRIMARY KEY, title TEXT, is_group INTEGER DEFAULT 0, created_by TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS members(chat_id TEXT, user_id TEXT, joined_at INTEGER, PRIMARY KEY(chat_id,user_id));
CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY, chat_id TEXT, sender_id TEXT, type TEXT, text TEXT, file_url TEXT, file_name TEXT, created_at INTEGER, edited_at INTEGER, reply_to TEXT);
CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(chat_id,created_at);
CREATE TABLE IF NOT EXISTS reads(chat_id TEXT, user_id TEXT, last_read INTEGER, PRIMARY KEY(chat_id,user_id));
`);
const q = (sql, ...args) => db.prepare(sql).run(...args);
const one = (sql, ...args) => db.prepare(sql).get(...args);
const all = (sql, ...args) => db.prepare(sql).all(...args);
const uid = () => crypto.randomUUID();
const publicUser = u => u && ({ id:u.id, username:u.username, name:u.name, avatar:u.avatar, bio:u.bio || "" });
function tokenFor(user){ return jwt.sign({id:user.id}, SECRET, {expiresIn:"14d"}); }
function auth(req,res,next){
  const t=(req.headers.authorization||"").replace(/^Bearer\s+/i,"");
  try { req.user=jwt.verify(t,SECRET); next(); } catch { res.status(401).json({error:"Avval tizimga kiring."}); }
}
function isMember(chatId,userId){ return !!one("SELECT 1 FROM members WHERE chat_id=? AND user_id=?",chatId,userId); }
function chatMembers(chatId){ return all("SELECT user_id FROM members WHERE chat_id=?",chatId).map(x=>x.user_id); }
function messageDto(m){ const u=one("SELECT id,username,name,avatar FROM users WHERE id=?",m.sender_id); return {...m, sender:publicUser(u)}; }
app.use(helmet({contentSecurityPolicy:false}));
app.use(express.json({limit:"1mb"}));
app.use("/uploads",express.static(UPLOADS,{fallthrough:false, maxAge:"1d"}));
app.use(express.static(path.join(ROOT,"public")));
app.use("/api/auth",rateLimit({windowMs:15*60*1000,limit:40,standardHeaders:true,legacyHeaders:false}));

app.post("/api/auth/register", async (req,res)=>{
  const {username,name,password}=req.body||{};
  if(!/^[a-zA-Z0-9_]{3,20}$/.test(username||"")) return res.status(400).json({error:"Username 3-20 belgi: lotin harfi, raqam yoki _."});
  if(!name||name.trim().length<2||name.trim().length>40) return res.status(400).json({error:"Ism 2-40 belgidan iborat bo‘lsin."});
  if(typeof password!=="string"||password.length<8) return res.status(400).json({error:"Parol kamida 8 belgidan iborat bo‘lsin."});
  if(one("SELECT id FROM users WHERE username=? COLLATE NOCASE",username)) return res.status(409).json({error:"Bu username band."});
  const user={id:uid(),username:username.toLowerCase(),name:name.trim(),password:await bcrypt.hash(password,12),avatar:null,bio:"",created_at:Date.now()};
  q("INSERT INTO users(id,username,name,password,avatar,bio,created_at) VALUES(?,?,?,?,?,?,?)",user.id,user.username,user.name,user.password,null,"",user.created_at);
  res.json({token:tokenFor(user),user:publicUser(user)});
});
app.post("/api/auth/login",async(req,res)=>{
  const {username,password}=req.body||{};
  const u=one("SELECT * FROM users WHERE username=? COLLATE NOCASE",username||"");
  if(!u||!await bcrypt.compare(password||"",u.password)) return res.status(401).json({error:"Username yoki parol noto‘g‘ri."});
  res.json({token:tokenFor(u),user:publicUser(u)});
});
app.get("/api/me",auth,(req,res)=>res.json({user:publicUser(one("SELECT * FROM users WHERE id=?",req.user.id))}));
app.patch("/api/me",auth,(req,res)=>{
  const {name,bio}=req.body||{};
  if(name!==undefined && (typeof name!=="string"||name.trim().length<2||name.trim().length>40)) return res.status(400).json({error:"Ism 2-40 belgi bo‘lsin."});
  if(bio!==undefined && (typeof bio!=="string"||bio.length>160)) return res.status(400).json({error:"Bio 160 belgidan oshmasin."});
  q("UPDATE users SET name=COALESCE(?,name),bio=COALESCE(?,bio) WHERE id=?",name===undefined?null:name.trim(),bio===undefined?null:bio,req.user.id);
  res.json({user:publicUser(one("SELECT * FROM users WHERE id=?",req.user.id))});
});
app.get("/api/users",auth,(req,res)=>{
  const term=(req.query.q||"").trim().slice(0,40);
  if(term.length<2) return res.json({users:[]});
  const users=all("SELECT id,username,name,avatar,bio FROM users WHERE id<>? AND (username LIKE ? OR name LIKE ?) ORDER BY name LIMIT 30",req.user.id,"%"+term+"%","%"+term+"%");
  res.json({users});
});
app.get("/api/chats",auth,(req,res)=>{
  const chats=all(`SELECT c.*, (SELECT text FROM messages m WHERE m.chat_id=c.id ORDER BY created_at DESC LIMIT 1) last_text,
  (SELECT type FROM messages m WHERE m.chat_id=c.id ORDER BY created_at DESC LIMIT 1) last_type,
  (SELECT created_at FROM messages m WHERE m.chat_id=c.id ORDER BY created_at DESC LIMIT 1) last_time
  FROM chats c JOIN members mm ON mm.chat_id=c.id WHERE mm.user_id=? ORDER BY COALESCE(last_time,c.created_at) DESC`,req.user.id);
  res.json({chats:chats.map(c=>({...c,members:chatMembers(c.id).map(id=>publicUser(one("SELECT * FROM users WHERE id=?",id))),title:c.is_group?c.title:(publicUser(one("SELECT * FROM users WHERE id=?",chatMembers(c.id).find(id=>id!==req.user.id)))||{}).name}))});
});
app.post("/api/chats/direct",auth,(req,res)=>{
  const peer=one("SELECT id FROM users WHERE id=?",req.body.userId);
  if(!peer||peer.id===req.user.id) return res.status(400).json({error:"Foydalanuvchi topilmadi."});
  let chat=all("SELECT c.id FROM chats c JOIN members a ON a.chat_id=c.id AND a.user_id=? JOIN members b ON b.chat_id=c.id AND b.user_id=? WHERE c.is_group=0",req.user.id,peer.id)[0];
  if(!chat){const id=uid();q("INSERT INTO chats(id,title,is_group,created_by,created_at) VALUES(?,NULL,0,?,?)",id,req.user.id,Date.now());q("INSERT INTO members(chat_id,user_id,joined_at) VALUES(?,?,?)",id,req.user.id,Date.now());q("INSERT INTO members(chat_id,user_id,joined_at) VALUES(?,?,?)",id,peer.id,Date.now());chat={id};}
  res.json({chatId:chat.id});
});
app.post("/api/chats/group",auth,(req,res)=>{
  const title=(req.body.title||"").trim(), ids=Array.isArray(req.body.userIds)?[...new Set(req.body.userIds)].filter(x=>typeof x==="string"): [];
  if(title.length<2||title.length>50||ids.length<1||ids.length>49) return res.status(400).json({error:"Guruh nomi va kamida bitta ishtirokchi kerak."});
  const valid=ids.filter(id=>one("SELECT id FROM users WHERE id=?",id));
  if(valid.length!==ids.length)return res.status(400).json({error:"Ishtirokchilardan biri topilmadi."});
  const id=uid(),now=Date.now();q("INSERT INTO chats(id,title,is_group,created_by,created_at) VALUES(?,?,1,?,?)",id,title,req.user.id,now);
  [req.user.id,...valid].forEach(uid=>q("INSERT INTO members(chat_id,user_id,joined_at) VALUES(?,?,?)",id,uid,now));
  res.json({chatId:id});
});
app.get("/api/chats/:id/messages",auth,(req,res)=>{
  const id=req.params.id;if(!isMember(id,req.user.id))return res.status(403).json({error:"Ruxsat yo‘q."});
  const before=Number(req.query.before)||Date.now()+1;
  const rows=all("SELECT * FROM (SELECT * FROM messages WHERE chat_id=? AND created_at<? ORDER BY created_at DESC LIMIT 100) ORDER BY created_at ASC",id,before);
  res.json({messages:rows.map(messageDto)});
});
const storage=multer.diskStorage({destination:(req,file,cb)=>cb(null,UPLOADS),filename:(req,file,cb)=>cb(null,crypto.randomUUID()+path.extname(file.originalname).slice(0,10).toLowerCase())});
const upload=multer({storage,limits:{fileSize:12*1024*1024},fileFilter:(req,file,cb)=>{const ok=/^(image\/(jpeg|png|gif|webp)|audio\/(webm|ogg|mpeg|mp4)|video\/(mp4|webm)|application\/pdf)$/.test(file.mimetype);cb(ok?null:new Error("Bu fayl turi qo‘llab-quvvatlanmaydi."),ok);}});
app.post("/api/upload",auth,upload.single("file"),(req,res)=>{
  const chatId=req.body.chatId;if(!isMember(chatId,req.user.id))return res.status(403).json({error:"Ruxsat yo‘q."});
  if(!req.file)return res.status(400).json({error:"Fayl tanlanmadi."});
  res.json({url:"/uploads/"+req.file.filename,name:req.file.originalname,mime:req.file.mimetype});
});
app.get("/api/gifs",auth,async(req,res)=>{
  const term=(req.query.q||"").trim().slice(0,80);if(!TENOR_KEY)return res.json({gifs:[],configured:false});
  try{const url=`https://tenor.googleapis.com/v2/search?q=${encodeURIComponent(term||"trending")}&key=${encodeURIComponent(TENOR_KEY)}&limit=18&media_filter=tinygif,gif`;const r=await fetch(url);const data=await r.json();res.json({configured:true,gifs:(data.results||[]).map(x=>({url:x.media_formats?.gif?.url||x.media_formats?.tinygif?.url,preview:x.media_formats?.tinygif?.url||x.media_formats?.gif?.url}))});}catch{res.status(502).json({error:"GIF qidiruvi hozir ishlamayapti."});}
});
app.use((err,req,res,next)=>{res.status(400).json({error:err.message||"So‘rov xatosi."});});

const online=new Map();
io.use((socket,next)=>{try{socket.user=jwt.verify(socket.handshake.auth?.token||"",SECRET);next();}catch{next(new Error("AUTH_REQUIRED"));}});
io.on("connection",socket=>{
  const userId=socket.user.id;
  if(!one("SELECT id FROM users WHERE id=?",userId)){socket.disconnect();return;}
  const sockets=online.get(userId)||new Set();sockets.add(socket.id);online.set(userId,sockets);
  socket.join("user:"+userId);
  const myChats=all("SELECT chat_id FROM members WHERE user_id=?",userId);myChats.forEach(c=>socket.join("chat:"+c.chat_id));
  socket.broadcast.emit("presence",{userId,online:true});
  socket.on("chat:join",({chatId}={})=>{if(isMember(String(chatId||""),userId))socket.join("chat:"+chatId)});
  socket.on("message:send",payload=>{
    const chatId=String(payload?.chatId||"");if(!isMember(chatId,userId))return;
    const type=["text","image","gif","audio","file","sticker"].includes(payload?.type)?payload.type:"text";
    const text=String(payload?.text||"").slice(0,5000),fileUrl=String(payload?.fileUrl||"").slice(0,500),fileName=String(payload?.fileName||"").slice(0,180);
    if(type==="text"&&!text.trim())return;
    if(["image","gif","audio","file"].includes(type)&&!fileUrl.startsWith("/uploads/")&&!/^https:\/\/.+/i.test(fileUrl))return;
    const m={id:uid(),chat_id:chatId,sender_id:userId,type,text,file_url:fileUrl,file_name:fileName,created_at:Date.now(),edited_at:null,reply_to:payload?.replyTo||null};
    q("INSERT INTO messages(id,chat_id,sender_id,type,text,file_url,file_name,created_at,reply_to) VALUES(?,?,?,?,?,?,?,?,?)",m.id,m.chat_id,m.sender_id,m.type,m.text,m.file_url,m.file_name,m.created_at,m.reply_to);
    io.to("chat:"+chatId).emit("message:new",messageDto(m));
    io.to("chat:"+chatId).emit("chat:preview",{chatId,lastText:text||({image:"📷 Rasm",gif:"GIF",audio:"🎤 Ovozli xabar",file:"📎 Fayl",sticker:"Stiker"}[type]||"Xabar"),createdAt:m.created_at});
  });
  socket.on("typing",({chatId,active})=>{if(isMember(chatId,userId))socket.to("chat:"+chatId).emit("typing",{chatId,userId,active:!!active});});
  socket.on("message:read",({chatId,lastRead})=>{if(!isMember(chatId,userId))return;const n=Number(lastRead)||Date.now();q("INSERT INTO reads(chat_id,user_id,last_read) VALUES(?,?,?) ON CONFLICT(chat_id,user_id) DO UPDATE SET last_read=excluded.last_read",chatId,userId,n);socket.to("chat:"+chatId).emit("message:read",{chatId,userId,lastRead:n});});
  socket.on("call:signal",({to,signal,callId})=>{if(!to||!signal)return;socket.to("user:"+to).emit("call:signal",{from:userId,signal,callId});});
  socket.on("call:decline",({to,callId})=>socket.to("user:"+to).emit("call:decline",{from:userId,callId}));
  socket.on("disconnect",()=>{const set=online.get(userId);if(set){set.delete(socket.id);if(!set.size){online.delete(userId);socket.broadcast.emit("presence",{userId,online:false});}}});
});
app.get("/api/health",(req,res)=>res.json({ok:true,service:"WEB CHAT"}));
server.listen(PORT,()=>console.log(`WEB CHAT running: http://localhost:${PORT}`));
