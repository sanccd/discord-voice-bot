const CONFIG = require("./config");
const { Client, GatewayIntentBits } = require("discord.js");
const { initDatabase } = require("./database");

if (!CONFIG.TOKEN) {
  console.error("❌ TOKEN ไม่มี!");
  process.exit(1);
}

// HTTP server เล็กๆ ให้โฮสต์เช็กว่าบอทยังทำงานอยู่
require("http")
  .createServer((req, res) => res.end("OK"))
  .listen(process.env.PORT || 3000);

process.on("uncaughtException", console.error);
process.on("unhandledRejection", console.error);

initDatabase();

// สร้าง Client พร้อม Intents
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildInvites,
    GatewayIntentBits.GuildModeration, // 🔨 จำเป็นสำหรับ guildBanAdd
    GatewayIntentBits.MessageContent,
  ],
});

// ลงทะเบียนระบบต่างๆ (แต่ละไฟล์ใน events/ ดูแลหนึ่งระบบ)
require("./events/ready")(client);
require("./events/interactionCreate")(client);
require("./events/voiceStateUpdate")(client, CONFIG);
require("./events/serverModeration")(client, CONFIG);
require("./events/Delete-log")(client, CONFIG);
require("./events/messageUpdate")(client, CONFIG);
require("./events/uptimeAlerts")(client);
require("./events/inviteLog")(client, CONFIG);

// สถานะการเชื่อมต่อ (discord.js v14 เชื่อมต่อใหม่ให้เองอยู่แล้ว)
client.on("shardDisconnect", (event) => {
  console.log(`⚠️ Disconnected (code ${event.code})`);
});
client.on("shardReconnecting", () => console.log("🔄 Reconnecting..."));
client.on("shardResume", () => console.log("✅ Reconnected"));
client.on("error", console.error);

// เริ่มต้นบอท
// ไม่ตั้งเวลาตัดเอง: ถ้าตัดที่ 10 วินาทีแล้วสั่ง login ใหม่ ทั้งที่รอบแรกยังไม่จบ จะได้การเชื่อมต่อซ้อนกัน
async function startBot() {
  try {
    console.log("🚀 START LOGIN...");
    await client.login(CONFIG.TOKEN);
    console.log("🔥 LOGIN SUCCESS");
  } catch (error) {
    console.error("❌ LOGIN ERROR:", error.message);

    // Token ผิด ลองใหม่ก็ไม่ผ่าน
    if (error.code === "TokenInvalid") process.exit(1);

    // อย่างอื่น (เช่น เน็ตหลุด) — login รอบนี้จบแล้ว ลองใหม่ได้อย่างปลอดภัย
    setTimeout(() => {
      console.log("🔁 RETRY LOGIN...");
      startBot();
    }, 5000);
  }
}

startBot();
