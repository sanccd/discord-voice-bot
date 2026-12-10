const statsCommand = require("../commands/stats");
const userinfoCommand = require("../commands/userinfo");
const {
  command: pokeCommand,
  managementCommand: pokeManagementCommand,
} = require("../commands/poke");
const { initVoiceKickBaseline } = require("../services/voiceKickDetector");
const testPUBG = require("../services/pubgTracker");
const { resyncVoiceSessions } = require("../database");
const {
  checkValorant,
  checkDailySummary,
  isValorantEnabled,
} = require("../services/valorantTracker");
const valCommand = require("../commands/val");
const { loadEmojis } = require("../utils/emojis");
const { announceStartup } = require("../services/botStatus");
const { replaceMissedAlerts } = require("../services/uptimeAlerts");
const {
  initMessageDeleteBaseline,
} = require("../services/messageDeleteDetector");

// คำสั่งทั้งหมดของบอท — เพิ่มคำสั่งใหม่ที่นี่
const ALL_COMMANDS = [
  statsCommand.data,
  userinfoCommand.data,
  valCommand.data,
  pokeCommand,
  pokeManagementCommand,
];

module.exports = (client) => {
  client.once("clientReady", async () => {
    console.log("✅ Bot is online");

    // 🎨 โหลดไอคอน 3D ของบอทก่อน ให้กล่อง log ทุกอันใช้ได้
    await loadEmojis(client);

    // 📡 #bot-status: เปลี่ยนแจ้งเตือนที่พลาดไปตอนล่มเป็นการ์ดก่อน แล้วค่อยแจ้งว่าบอทเริ่มทำงาน
    replaceMissedAlerts(client).then(() => announceStartup(client));

    const guilds = client.guilds.cache;

    console.log("Guilds connected:");
    guilds.forEach((guild) => {
      console.log(`- ${guild.name} (${guild.id})`);
    });

    // ลงทะเบียนคำสั่งแบบแทนที่ทั้งชุด: คำสั่งที่ไม่อยู่ในรายการ (เช่น dice, leaderboard เดิม) จะถูกลบออกจาก Discord ด้วย
    const commandData = ALL_COMMANDS.map((command) => command.toJSON());

    guilds.forEach(async (guild) => {
      try {
        await guild.commands.set(commandData);
        console.log(`✅ Commands registered in ${guild.name}`);
      } catch (error) {
        console.error(
          `❌ Failed to register commands in ${guild.name}:`,
          error.message,
        );
      }
    });

    // ⏱️ เริ่มนับเวลาใหม่ให้คนที่อยู่ในห้อง voice ตอนบอทเปิด (คนที่เข้ามาตอนบอทปิดอยู่จะได้มี log ตอนออก)
    const inVoice = [];
    guilds.forEach((guild) => {
      guild.voiceStates.cache.forEach((state) => {
        if (state.channelId && !state.member?.user?.bot) {
          inVoice.push({ userId: state.id, guildId: guild.id });
        }
      });
    });
    const abandoned = resyncVoiceSessions(inVoice);
    console.log(
      `⏱️ Voice sessions resynced: ${inVoice.length} in voice, ${abandoned} stale closed`,
    );

    // 🔊 ตั้ง baseline ของ MEMBER_DISCONNECT audit log ก่อนเริ่มตรวจจับ Voice Kick
    guilds.forEach((guild) => {
      initVoiceKickBaseline(guild);
      initMessageDeleteBaseline(guild); // 🗑️ เหมือนกัน สำหรับดูว่าใครลบข้อความ
    });

    // 🎯 Valorant Tracker (ทำงานเมื่อใส่ VALORANT_API_KEY ใน .env แล้ว)
    if (isValorantEnabled()) {
      // เช็กแมตช์ใหม่ก่อน แล้วค่อยเช็กสรุปประจำวัน (สรุปใช้ผลแมตช์ที่บันทึกไว้)
      // เช็กทุก 30 วิ (แคชของ HenrikDev อยู่ 5 นาที เช็กถี่กว่านี้ไม่ได้ข้อมูลเร็วขึ้น)
      let valorantRunning = false; // กันรอบใหม่เริ่มก่อนรอบเก่าจบ (ถ้า API ช้า) แล้วโพสต์ซ้ำ
      const runValorant = async () => {
        if (valorantRunning) return;
        valorantRunning = true;
        try {
          await checkValorant(client);
          await checkDailySummary(client);
        } finally {
          valorantRunning = false;
        }
      };
      setInterval(runValorant, 30 * 1000);
      runValorant();
    } else {
      console.log("ℹ️ Valorant Tracker ปิดอยู่ (ยังไม่ได้ตั้งค่าใน .env)");
    }

    // 🔥 PUBG Tracker
    setInterval(() => {
      testPUBG(client);
    }, 60000);

    testPUBG(client);
  });
};
