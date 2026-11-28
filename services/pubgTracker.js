require("dotenv").config();

const axios = require("axios");
const { EmbedBuilder } = require("discord.js");
const { getState, setState } = require("../database");

const API_KEY = process.env.PUBG_API_KEY;
const PLAYER_NAME = process.env.PUBG_PLAYER_NAME;
const CHANNEL_ID = process.env.PUBG_LOG_CHANNEL_ID;

const mapNames = {
  Baltic_Main: "Erangel",
  Desert_Main: "Miramar",
  Savage_Main: "Sanhok",
  DihorOtok_Main: "Vikendi",
  Summerland_Main: "Karakin",
  Chimera_Main: "Paramo",
  Tiger_Main: "Taego",
  Kiki_Main: "Deston",
  Neon_Main: "Rondo",
};

// รูปแมพจากคลังรูปทางการของ PUBG (github.com/pubg/api-assets) — ลิงก์ถาวร ไม่หมดอายุ
const MAP_IMAGE_BASE =
  "https://raw.githubusercontent.com/pubg/api-assets/master/Assets/Maps";

const mapImages = Object.fromEntries(
  Object.values(mapNames).map((name) => [
    name,
    `${MAP_IMAGE_BASE}/${name}_Main_No_Text_Low_Res.png`,
  ]),
);

// แมตช์ล่าสุดที่เช็กไปแล้ว เก็บใน database เพื่อไม่ให้รีสตาร์ทแล้วโพสต์ซ้ำ
const LAST_MATCH_KEY = "pubg_last_match_id";

function markMatchChecked(matchId) {
  setState(LAST_MATCH_KEY, matchId);
}

// "squad-fpp" → "Squad FPP", ถ้าลงคนเดียวในโหมดทีม → "Solo Squad FPP"
function formatMode(mode, teamSize) {
  const words = mode
    .split("-")
    .map((w) => (w === "fpp" || w === "tpp" ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)));
  const isTeamMode = mode.includes("duo") || mode.includes("squad");
  return isTeamMode && teamSize === 1 ? `Solo ${words.join(" ")}` : words.join(" ");
}

async function testPUBG(client) {
  try {
    // 🔍 ดึงข้อมูล player
    const response = await axios.get(
      `https://api.pubg.com/shards/steam/players?filter[playerNames]=${PLAYER_NAME}`,
      {
        headers: {
          Authorization: `Bearer ${API_KEY}`,
          Accept: "application/vnd.api+json",
        },
      },
    );

    const player = response.data.data[0];

    console.log("✅ PUBG Connected");
    console.log("👤 Player:", player.attributes.name);
    console.log("🆔 Player ID:", player.id);

    // 🎮 แมตช์ล่าสุด
    const latestMatch = player.relationships?.matches?.data?.[0];

    // PUBG API เก็บประวัติแมตช์แค่ 14 วัน ถ้าไม่ได้เล่นช่วงนั้นจะไม่มีแมตช์ให้ดึง
    if (!latestMatch) {
      console.log("⚠️ ไม่มีแมตช์ล่าสุด (ไม่ได้เล่นใน 14 วันที่ผ่านมา)");
      return;
    }

    console.log("🎮 Latest Match ID:", latestMatch.id);
    if (getState(LAST_MATCH_KEY) === latestMatch.id) {
      console.log("⚠️ Match already sent");
      return;
    }

    // 📦 ดึงรายละเอียด match
    const matchResponse = await axios.get(
      `https://api.pubg.com/shards/steam/matches/${latestMatch.id}`,
      {
        headers: {
          Authorization: `Bearer ${API_KEY}`,
          Accept: "application/vnd.api+json",
        },
      },
    );

    const matchData = matchResponse.data.data.attributes;
    const matchDate = new Date(matchData.createdAt);

    const thaiDate = matchDate.toLocaleDateString("th-TH", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });

    const thaiTime = matchDate.toLocaleTimeString("th-TH", {
      hour: "2-digit",
      minute: "2-digit",
    });

    console.log("\n========== MATCH INFO ==========");
    const mapName = mapNames[matchData.mapName] || matchData.mapName;
    console.log("🗺️ Map:", mapName);

    console.log("🎮 Mode:", matchData.gameMode);
    console.log(`📅 ${thaiDate} • 🕒 ${thaiTime}`);
    console.log("================================");

    const included = matchResponse.data.included;

    // 👤 หา participant ของเรา
    const me = included.find(
      (item) =>
        item.type === "participant" &&
        item.attributes.stats.name.toLowerCase() === PLAYER_NAME.toLowerCase(),
    );

    if (!me) {
      console.log("❌ Player stats not found");
      return;
    }

    const stats = me.attributes.stats;
    if (stats.winPlace > 3) {
      console.log("❌ Not Top 3");
      markMatchChecked(latestMatch.id); // ไม่ต้องดึงรายละเอียดแมตช์นี้ซ้ำทุกนาที
      return;
    }

    console.log("\n========== YOUR STATS ==========");
    console.log("🏅 Rank:", stats.winPlace);
    console.log("🎯 Kills:", stats.kills);
    console.log("🤝 Assists:", stats.assists);
    console.log("💥 Damage:", Math.round(stats.damageDealt));
    console.log("⏱ Survival:", Math.floor(stats.timeSurvived / 60), "minutes");
    console.log("================================");

    // 👥 หา roster/team ของเรา
    const roster = included.find(
      (item) =>
        item.type === "roster" &&
        item.relationships.participants.data.some((p) => p.id === me.id),
    );

    if (!roster) {
      console.log("❌ Team not found");
      return;
    }

    // 👥 สมาชิกในทีม
    const teamPlayers = roster.relationships.participants.data.map((p) => {
      return included.find(
        (item) => item.type === "participant" && item.id === p.id,
      );
    });

    console.log("\n========== TEAM ==========");

    teamPlayers.forEach((player) => {
      const s = player.attributes.stats;

      console.log(
        `👤 ${s.name} | 🎯 ${s.kills} K | 🤝 ${s.assists} A | 💥 ${Math.round(
          s.damageDealt,
        )} DMG`,
      );
    });

    console.log("================================");

    console.log("\n========== MODE INFO ==========");

    const mode = matchData.gameMode;
    const teamSize = teamPlayers.length;

    if (mode.includes("duo") && teamSize === 1) {
      console.log("🎮 Solo Duo");
    } else if (mode.includes("squad") && teamSize === 1) {
      console.log("🎮 Solo Squad");
    } else {
      console.log(`🎮 Team Size: ${teamSize}`);
    }

    console.log("================================");

    console.log("\n========== MVP ==========");

    // 🔥 หา damage สูงสุดในทีม
    const mvp = teamPlayers.reduce((best, current) => {
      const currentDamage = current.attributes.stats.damageDealt;
      const bestDamage = best.attributes.stats.damageDealt;

      return currentDamage > bestDamage ? current : best;
    });

    const mvpStats = mvp.attributes.stats;

    console.log(
      `🔥 MVP: ${mvpStats.name} | 💥 ${Math.round(
        mvpStats.damageDealt,
      )} DMG | 🎯 ${mvpStats.kills} K`,
    );

    console.log("================================");

    // 👥 รายชื่อทีม (เรียงตามดาเมจ, MVP มี 🔥)
    const teamText = [...teamPlayers]
      .sort((a, b) => b.attributes.stats.damageDealt - a.attributes.stats.damageDealt)
      .map((player) => {
        const s = player.attributes.stats;
        const line = `${s.kills} ฆ่า · ${Math.round(s.damageDealt)} ดาเมจ`;

        return s.name === mvpStats.name
          ? `🔥 **${s.name}** — ${line} · MVP`
          : `▫️ ${s.name} — ${line}`;
      })
      .join("\n");

    // 💀 total kills
    const totalKills = teamPlayers.reduce(
      (sum, player) => sum + player.attributes.stats.kills,
      0,
    );

    // 🎨 embed
    const RANK_STYLE = {
      1: { color: 0xfacc15, title: "🐔 Winner Winner Chicken Dinner!" },
      2: { color: 0xcbd5e1, title: "🥈 จบอันดับ 2" },
      3: { color: 0xd97706, title: "🥉 จบอันดับ 3" },
    };
    const rankStyle = RANK_STYLE[stats.winPlace];

    const embed = new EmbedBuilder()
      .setColor(rankStyle.color)
      .setAuthor({ name: `PUBG · ${stats.name}` })
      .setTitle(rankStyle.title)
      .setDescription(
        `🗺️ **${mapName}** · 🎮 ${formatMode(mode, teamSize)} · เล่นเมื่อ <t:${Math.floor(matchDate.getTime() / 1000)}:R>\n` +
          `💀 ทีมฆ่ารวม **${totalKills}** คน`,
      )
      .addFields(
        { name: "ฆ่า", value: `${stats.kills}`, inline: true },
        { name: "ช่วยฆ่า", value: `${stats.assists}`, inline: true },
        {
          name: "ดาเมจ",
          value: `${Math.round(stats.damageDealt)}`,
          inline: true,
        },
        {
          name: "รอดชีวิต",
          value: `${Math.floor(stats.timeSurvived / 60)} นาที`,
          inline: true,
        },
        { name: "อันดับ", value: `#${stats.winPlace}`, inline: true },
        { name: "​", value: "​", inline: true },
        { name: "ทีม", value: teamText || "เล่นคนเดียว" },
      )
      .setFooter({ text: "PUBG Tracker" })
      .setTimestamp(matchDate);

    if (mapImages[mapName]) embed.setImage(mapImages[mapName]);

    // 📢 send discord
    const channel = await client.channels.fetch(CHANNEL_ID).catch(() => null);

    if (!channel) {
      console.log("❌ PUBG channel not found");
      return;
    }

    await channel.send({
      embeds: [embed],
    });

    markMatchChecked(latestMatch.id);
    console.log("✅ PUBG SENT TO DISCORD");
  } catch (err) {
    console.log("❌ PUBG API Error");

    if (err.response) {
      console.log(err.response.data);
    } else {
      console.log(err.message);
    }
  }
}

module.exports = testPUBG;
