import { TikTokLiveConnection, WebcastEvent } from "tiktok-live-connector";
const active = new Map();
const eventName = (key, fallback) => WebcastEvent?.[key] || fallback;
const person = d => ({
  uniqueId: d?.user?.uniqueId || d?.user?.displayId || d?.uniqueId || "",
  nickname: d?.user?.nickname || d?.nickname || d?.user?.displayId || ""
});
export async function connectTikTok(io, userId, username) {
  disconnectTikTok(userId);
  const c = new TikTokLiveConnection(username.replace(/^@/, ""), {
    processInitialData: false,
    enableExtendedGiftInfo: true
  });
  const emit = (name, data) => io.to(`user:${userId}`).emit(`tiktok:${name}`, data);
  c.on(eventName("GIFT","gift"), d => {
    const gd=d?.giftDetails||{};
    emit("gift",{...person(d),giftId:String(d?.giftId??gd?.id??""),giftName:gd?.giftName||gd?.name||d?.giftName||`Подарок ${d?.giftId??""}`.trim(),repeatCount:Number(d?.repeatCount||1),repeatEnd:d?.repeatEnd!==false});
  });
  c.on(eventName("CHAT","chat"), d => emit("chat",{...person(d),comment:String(d?.comment??d?.content??"")}));
  c.on(eventName("LIKE","like"), d => emit("likes",{...person(d),likeCount:Number(d?.likeCount||d?.count||0),totalLikes:Number(d?.totalLikeCount||d?.totalLikes||d?.total||0)}));
  c.on(eventName("MEMBER","member"), d => emit("member",{...person(d),memberCount:Number(d?.memberCount||0),actionId:d?.actionId??0}));
  c.on(eventName("FOLLOW","follow"), d => emit("follow",person(d)));
  c.on(eventName("SUB_NOTIFY","subNotify"), d => emit("subscribe",{...person(d),months:Number(d?.subMonth||0),isGifted:!!d?.isSend}));
  c.on(eventName("SUPER_FAN_JOIN","superFanJoin"), d => emit("team",person(d)));
  c.on("connected", state => emit("status",{connected:true,roomId:state?.roomId}));
  c.on("disconnected", () => emit("status",{connected:false}));
  c.on("error", err => emit("error",{message:err?.message||"Ошибка подключения TikTok"}));
  active.set(userId,c);
  try { return await c.connect(); }
  catch(e) { active.delete(userId); try{c.disconnect()}catch{} throw e; }
}
export function disconnectTikTok(userId) {
  const c=active.get(userId);
  if(c){try{c.disconnect()}catch{} active.delete(userId);}
}
