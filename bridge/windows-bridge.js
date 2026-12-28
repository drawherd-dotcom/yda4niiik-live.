// Windows-only companion. Run on the PC where the game is running.
import "dotenv/config";
import { io } from "socket.io-client";
import { execFile } from "node:child_process";

const url = process.env.YDA4NIIIK_URL;
const token = process.env.YDA4NIIIK_TOKEN;
if (!url || !token) {
  console.error("Заполни YDA4NIIIK_URL и YDA4NIIIK_TOKEN в bridge/.env");
  process.exit(1);
}
const map = {
  SPACE:"{SPACE}", ENTER:"{ENTER}", TAB:"{TAB}", ESC:"{ESC}", ESCAPE:"{ESC}",
  UP:"{UP}", DOWN:"{DOWN}", LEFT:"{LEFT}", RIGHT:"{RIGHT}",
  BACKSPACE:"{BACKSPACE}", DELETE:"{DELETE}", SHIFT:"+", CTRL:"^", ALT:"%",
  F1:"{F1}",F2:"{F2}",F3:"{F3}",F4:"{F4}",F5:"{F5}",F6:"{F6}",
  F7:"{F7}",F8:"{F8}",F9:"{F9}",F10:"{F10}",F11:"{F11}",F12:"{F12}"
};
function sendKeys(input) {
  const parts = String(input).toUpperCase().split(",").map(x=>x.trim()).filter(Boolean);
  const sequence = parts.map(part => {
    const chord = part.split("+").map(x=>x.trim()).filter(Boolean);
    let mods = "";
    let key = "";
    for (const k of chord) {
      if (k==="CTRL"||k==="ALT"||k==="SHIFT") mods += map[k];
      else if (map[k]) key += map[k];
      else if (/^[A-Z0-9]$/.test(k)) key += k;
      else throw new Error(`Недопустимая клавиша: ${k}`);
    }
    if (!key) throw new Error("Не указана клавиша");
    return mods + key;
  }).join("");
  const ps = `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${sequence.replace(/'/g,"''")}')`;
  execFile("powershell.exe", ["-NoProfile","-NonInteractive","-Command",ps], err => {
    if (err) console.error("Ошибка отправки клавиш:", err.message);
  });
}
const socket = io(url, { auth:{token}, transports:["websocket","polling"] });
socket.on("connect",()=>{console.log("YDA4NIIIK LIVE bridge подключён");socket.emit("bridge:register")});
socket.on("connect_error",e=>console.error("Ошибка соединения:",e.message));
socket.on("game:command", async data=>{
  try {
    const delay=Math.max(0,Math.min(10000,Number(data.delay||0)));
    if(delay) await new Promise(r=>setTimeout(r,delay));
    sendKeys(data.keys);
    console.log("Команда:",data.keys);
  } catch(e) { console.error(e.message); }
});
socket.on("disconnect",()=>console.log("Связь с сервером потеряна"));
