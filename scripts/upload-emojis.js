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

  // กล่อง Log
  log_join: `${FLUENT}/Speaker%20high%20volume/3D/speaker_high_volume_3d.png`,
  log_leave: `${FLUENT}/Muted%20speaker/3D/muted_speaker_3d.png`,
  log_move: `${FLUENT}/Shuffle%20tracks%20button/3D/shuffle_tracks_button_3d.png`,
  log_vkick: `${FLUENT}/Hiking%20boot/3D/hiking_boot_3d.png`,
  log_kick: `${FLUENT}/Door/3D/door_3d.png`,
  log_ban: `${FLUENT}/Hammer/3D/hammer_3d.png`,
  log_unban: `${FLUENT}/Unlocked/3D/unlocked_3d.png`,
  log_delete: `${FLUENT}/Wastebasket/3D/wastebasket_3d.png`,
  log_edit: `${FLUENT}/Pencil/3D/pencil_3d.png`,
  log_poke: `${FLUENT}/Bell/3D/bell_3d.png`,

  // PUBG
  pubg_chicken: `${FLUENT}/Poultry%20leg/3D/poultry_leg_3d.png`,
  pubg_gold: `${FLUENT}/1st%20place%20medal/3D/1st_place_medal_3d.png`,
  pubg_silver: `${FLUENT}/2nd%20place%20medal/3D/2nd_place_medal_3d.png`,
  pubg_bronze: `${FLUENT}/3rd%20place%20medal/3D/3rd_place_medal_3d.png`,
  pubg_target: `${FLUENT}/Bullseye/3D/bullseye_3d.png`,
  pubg_skull: `${FLUENT}/Skull/3D/skull_3d.png`,
  pubg_revive: `${FLUENT}/Adhesive%20bandage/3D/adhesive_bandage_3d.png`,
  pubg_walk: `${FLUENT}/Footprints/3D/footprints_3d.png`,
  pubg_heal: `${FLUENT}/Pill/3D/pill_3d.png`,
  pubg_map: `${FLUENT}/World%20map/3D/world_map_3d.png`,
};
for (let tier = 3; tier <= 27; tier++) {
  EMOJIS[`val_r${tier}`] =
    `https://media.valorant-api.com/competitivetiers/${RANK_SET}/${tier}/smallicon.png`;
}

// ไฟล์ใน assets/emojis/<ชื่อ>.webp ใช้แทนลิงก์ด้านบน (ชุดหรู: 3dicons Premium + Noto Animated)
// ดูที่มาและสัญญาอนุญาตใน assets/emojis/CREDITS.md
const fs = require("fs");
const path = require("path");
const ASSET_DIR = path.join(__dirname, "..", "assets", "emojis");
if (fs.existsSync(ASSET_DIR)) {
  for (const file of fs.readdirSync(ASSET_DIR)) {
    const match = file.match(/^(\w+)\.(webp|png|gif)$/);
    if (match) EMOJIS[match[1]] = path.join(ASSET_DIR, file);
  }
}

// node scripts/upload-emojis.js            → อัปโหลดเฉพาะตัวที่ยังไม่มี
// node scripts/upload-emojis.js --replace  → ลบตัวที่ชื่อซ้ำกับไฟล์ใน assets/emojis แล้วอัปโหลดใหม่
//   (หลังแทนที่ ต้องรีสตาร์ทบอท เพราะ ID ของ emoji เปลี่ยน)
const REPLACE = process.argv.includes("--replace");

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once("clientReady", async () => {
  const existing = await client.application.emojis.fetch();
  const byName = new Map(existing.map((e) => [e.name, e]));
  let created = 0;
  let replaced = 0;

  for (const [name, source] of Object.entries(EMOJIS)) {
    const old = byName.get(name);
    const isLocalFile = !source.startsWith("http");
    if (old && !(REPLACE && isLocalFile)) continue;

    try {
      if (old) {
        await old.delete();
        replaced++;
      }
      await client.application.emojis.create({ attachment: source, name });
      if (!old) created++;
      console.log(`✅ ${name}${old ? " (แทนที่)" : ""}`);
    } catch (error) {
      console.log(`❌ ${name}: ${error.message}`);
    }
  }

  console.log(`เสร็จแล้ว: สร้างใหม่ ${created} · แทนที่ ${replaced} · มีอยู่แล้ว ${byName.size}`);
  process.exit(0);
});

client.login(process.env.TOKEN);
