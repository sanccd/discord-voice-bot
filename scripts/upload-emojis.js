// อัปโหลดไอคอนเป็น "Application Emoji" ของบอท (ใช้ได้ทุกเซิร์ฟที่บอทอยู่ ไม่ต้องมี Nitro)
// รันครั้งเดียว: node scripts/upload-emojis.js — ตัวที่มีอยู่แล้วจะข้าม
//
// ไอคอน 3D: Microsoft Fluent Emoji (MIT License) — github.com/microsoft/fluentui-emoji
// ไอคอนแรงก์: valorant-api.com

require("dotenv").config();
const { Client, GatewayIntentBits } = require("discord.js");

const FLUENT = "https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets";
const RANK_SET = "03621f52-342b-cf4e-4f86-9350a49c6d04";

const EMOJIS = {
  val_crown: `${FLUENT}/Crown/3D/crown_3d.png`,
  val_star: `${FLUENT}/Glowing%20star/3D/glowing_star_3d.png`,
  val_blood: `${FLUENT}/Drop%20of%20blood/3D/drop_of_blood_3d.png`,
  val_fire: `${FLUENT}/Fire/3D/fire_3d.png`,
  val_ice: `${FLUENT}/Ice/3D/ice_3d.png`,
  val_ace: `${FLUENT}/Collision/3D/collision_3d.png`,
  val_swords: `${FLUENT}/Crossed%20swords/3D/crossed_swords_3d.png`,
  val_clock: `${FLUENT}/Stopwatch/3D/stopwatch_3d.png`,
  val_rankup: `${FLUENT}/Rocket/3D/rocket_3d.png`,
  val_rankdown: `${FLUENT}/Chart%20decreasing/3D/chart_decreasing_3d.png`,
  val_chart: `${FLUENT}/Bar%20chart/3D/bar_chart_3d.png`,
  val_trophy: `${FLUENT}/Trophy/3D/trophy_3d.png`,
};
for (let tier = 3; tier <= 27; tier++) {
  EMOJIS[`val_r${tier}`] =
    `https://media.valorant-api.com/competitivetiers/${RANK_SET}/${tier}/smallicon.png`;
}

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once("clientReady", async () => {
  const existing = await client.application.emojis.fetch();
  const names = new Set(existing.map((e) => e.name));
  let created = 0;

  for (const [name, url] of Object.entries(EMOJIS)) {
    if (names.has(name)) continue;
    try {
      await client.application.emojis.create({ attachment: url, name });
      created++;
      console.log(`✅ ${name}`);
    } catch (error) {
      console.log(`❌ ${name}: ${error.message}`);
    }
  }

  console.log(`เสร็จแล้ว: สร้างใหม่ ${created} · มีอยู่แล้ว ${names.size}`);
  process.exit(0);
});

client.login(process.env.TOKEN);
