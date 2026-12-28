import "dotenv/config";
import express from "express";
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import cors from "cors";
import bcrypt from "bcryptjs";
import multer from "multer";
import jwt from "jsonwebtoken";
import { Server } from "socket.io";
import { db } from "./db.js";
import { requireAuth, signToken } from "./auth.js";
import { connectTikTok, disconnectTikTok } from "./tiktok.js";

if (!process.env.JWT_SECRET) {
  console.error("Set JWT_SECRET in .env before starting the service.");
  process.exit(1);
}
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true, credentials: true } });
const PORT = Number(process.env.PORT || 3000);
const uploadDir = path.resolve(process.env.UPLOAD_DIR || "./uploads");
fs.mkdirSync(uploadDir, { recursive: true });

app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use("/uploads", express.static(path.resolve(uploadDir)));
app.use(express.static(path.resolve("public")));

io.use((socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (!token) throw new Error("missing token");
    socket.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch { next(new Error("unauthorized")); }
});
io.on("connection", socket => {
  socket.join(`user:${socket.user.sub}`);
  socket.on("bridge:register", () => socket.join(`bridge:user:${socket.user.sub}`));
  socket.on("game:command", payload => {
    const keys = String(payload?.keys || "").slice(0,80);
    if (!keys || !/^[A-Z0-9 +_,.-]+$/i.test(keys)) return;
    io.to(`bridge:user:${socket.user.sub}`).emit("game:command", {
      keys, delay: Math.max(0, Math.min(10000, Number(payload?.delay || 0))),
      event: payload?.event || {}
    });
  });
});

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = [".mp3", ".wav", ".ogg", ".m4a"].includes(path.extname(file.originalname).toLowerCase());
    cb(ok ? null : new Error("Разрешены MP3, WAV, OGG и M4A"), ok);
  }
});

app.get("/api/health", (_req, res) => res.json({ ok: true, service: "YDA4NIIIK LIVE", version: "0.3.0" }));

app.post("/api/auth/register", async (req, res) => {
  const { email, password, displayName } = req.body || {};
  if (!email || !/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: "Укажи корректную почту." });
  if (!password || password.length < 8) return res.status(400).json({ error: "Пароль должен быть не короче 8 символов." });
  try {
    const hash = await bcrypt.hash(password, 12);
    const info = db.prepare("INSERT INTO users(email,password_hash,display_name) VALUES(?,?,?)")
      .run(email.toLowerCase(), hash, String(displayName || email.split("@")[0]).slice(0,40));
    const user = { id: Number(info.lastInsertRowid), email: email.toLowerCase() };
    res.json({ token: signToken(user), user: { id: user.id, email: user.email } });
  } catch (e) {
    res.status(409).json({ error: e.code === "SQLITE_CONSTRAINT_UNIQUE" ? "Аккаунт с такой почтой уже существует." : "Не удалось создать аккаунт." });
  }
});
app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body || {};
  const user = db.prepare("SELECT * FROM users WHERE email=?").get(String(email || "").toLowerCase());
  if (!user || !(await bcrypt.compare(password || "", user.password_hash))) return res.status(401).json({ error: "Неверная почта или пароль." });
  res.json({ token: signToken(user), user: { id: user.id, email: user.email, displayName: user.display_name } });
});
app.get("/api/me", requireAuth, (req,res) => {
  const user = db.prepare("SELECT id,email,display_name,created_at FROM users WHERE id=?").get(req.user.sub);
  if (!user) return res.status(404).json({ error: "Аккаунт не найден." });
  res.json({ user });
});
app.get("/api/rules", requireAuth, (req,res) => {
  res.json({ rules: db.prepare("SELECT * FROM event_rules WHERE user_id=? ORDER BY id DESC").all(req.user.sub) });
});
app.post("/api/rules", requireAuth, (req,res) => {
  const b = req.body || {};
  const events = ["gift","likes","follow","subscribe","member","chat","team"];
  const actions = ["sound","speak","game"];
  if (!events.includes(b.eventType) || !actions.includes(b.actionType)) return res.status(400).json({error:"Проверь тип события и действия."});
  if (b.actionType === "sound" && !b.soundFile) return res.status(400).json({error:"Для звукового действия нужен файл."});
  const sound = b.soundFile ? path.basename(String(b.soundFile)) : "";
  if (sound && !fs.existsSync(path.join(uploadDir, sound))) return res.status(400).json({error:"Звуковой файл не найден."});
  const info = db.prepare(`INSERT INTO event_rules(user_id,event_type,event_value,viewer_filter,action_type,sound_file,volume,repeat_count,speak_template,custom_speak,game_keys,game_delay)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(req.user.sub,b.eventType,String(b.eventValue||"").slice(0,100),String(b.viewerFilter||"").slice(0,50),b.actionType,sound,
    Math.max(0,Math.min(1,Number(b.volume??1))),Math.max(1,Math.min(5,Number(b.repeatCount||1))),String(b.speakTemplate||"chat"),String(b.customSpeak||"").slice(0,250),String(b.gameKeys||"").slice(0,100),Math.max(0,Math.min(10000,Number(b.gameDelay||0))));
  res.json({ok:true,id:Number(info.lastInsertRowid)});
});
app.delete("/api/rules/:id", requireAuth, (req,res) => {
  db.prepare("DELETE FROM event_rules WHERE id=? AND user_id=?").run(Number(req.params.id),req.user.sub);
  res.json({ok:true});
});
app.get("/api/mappings", requireAuth, (req,res) => {
  res.json({ mappings: db.prepare("SELECT * FROM sound_mappings WHERE user_id=? ORDER BY id DESC").all(req.user.sub) });
});
app.post("/api/mappings", requireAuth, (req,res) => {
  const { giftKey, giftName, soundFile, volume = 1, repeatCount = 1 } = req.body || {};
  if (!giftKey || !giftName || !soundFile) return res.status(400).json({ error: "Нужны подарок и звуковой файл." });
  const sound = path.basename(soundFile);
  const exists = fs.existsSync(path.join(uploadDir, sound));
  if (!exists) return res.status(400).json({ error: "Звуковой файл не найден на сервере." });
  db.prepare(`INSERT INTO sound_mappings(user_id,gift_key,gift_name,sound_file,volume,repeat_count)
    VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,gift_key) DO UPDATE SET
    gift_name=excluded.gift_name,sound_file=excluded.sound_file,volume=excluded.volume,repeat_count=excluded.repeat_count`)
    .run(req.user.sub, String(giftKey), String(giftName).slice(0,80), sound,
      Math.max(0,Math.min(1,Number(volume))), Math.max(1,Math.min(5,Number(repeatCount))));
  res.json({ ok: true });
});
app.delete("/api/mappings/:id", requireAuth, (req,res) => {
  db.prepare("DELETE FROM sound_mappings WHERE id=? AND user_id=?").run(Number(req.params.id), req.user.sub);
  res.json({ ok: true });
});
app.post("/api/upload", requireAuth, upload.single("audio"), (req,res) => {
  if (!req.file) return res.status(400).json({ error: "Выбери аудиофайл." });
  res.json({ file: req.file.filename, originalName: req.file.originalname, url: `/uploads/${req.file.filename}` });
});
app.post("/api/tiktok/connect", requireAuth, async (req,res) => {
  const username = String(req.body?.username || "").trim();
  if (!/^[\w.]{2,24}$/.test(username.replace(/^@/, ""))) return res.status(400).json({ error: "Проверь TikTok @ник." });
  try {
    await connectTikTok(io, req.user.sub, username);
    res.json({ ok: true, username: username.replace(/^@/, "") });
  } catch (e) {
    res.status(502).json({ error: e?.message || "Не удалось подключиться к эфиру." });
  }
});
app.post("/api/tiktok/disconnect", requireAuth, (req,res) => {
  disconnectTikTok(req.user.sub);
  res.json({ ok: true });
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(400).json({ error: err.message || "Ошибка запроса." });
});

server.listen(PORT, "0.0.0.0", () => console.log(`YDA4NIIIK LIVE listening on port ${PORT}`));
