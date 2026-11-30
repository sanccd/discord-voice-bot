require("dotenv").config();

const axios = require("axios");
const { EmbedBuilder, escapeMarkdown } = require("discord.js");
const { getState, setState } = require("../database");
const { wasPostedInChannel, sameTimestamp } = require("../utils/channelHistory");
const { loadEmojis, E } = require("../utils/emojis");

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
const FIRST_RUN_MAX_AGE_MS = 3 * 60 * 60 * 1000;
let noMatchWarned = false; // แจ้ง "ไม่มีแมตช์" แค่ครั้งเดียว ไม่ใช่ทุกนาที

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
    await loadEmojis(client);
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

    // 🎮 แมตช์ล่าสุด
    const latestMatch = player.relationships?.matches?.data?.[0];

    // PUBG API เก็บประวัติแมตช์แค่ 14 วัน ถ้าไม่ได้เล่นช่วงนั้นจะไม่มีแมตช์ให้ดึง
    if (!latestMatch) {
      if (!noMatchWarned) {
        console.log("ℹ️ PUBG: ไม่มีแมตช์ใน 14 วันที่ผ่านมา (จะแจ้งอีกทีเมื่อมีแมตช์ใหม่)");
        noMatchWarned = true;
      }
      return;
    }
    noMatchWarned = false;

    // เช็กแล้ว = ไม่มีอะไรใหม่ (ไม่เขียน log ทุกนาที)
    const lastChecked = getState(LAST_MATCH_KEY);
    if (lastChecked === latestMatch.id) return;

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
    const mapName = mapNames[matchData.mapName] || matchData.mapName;
    const included = matchResponse.data.included;

    // database ว่าง (บอทเพิ่งเปิด): แมตช์ที่เริ่มนานเกิน 3 ชม. ถือว่าเก่า แค่จำไว้ ไม่โพสต์ย้อนหลัง
    if (!lastChecked && Date.now() - matchDate.getTime() > FIRST_RUN_MAX_AGE_MS) {
      markMatchChecked(latestMatch.id);
      return;
    }

    // 👤 หา participant ของเรา
    const me = included.find(
      (item) =>
        item.type === "participant" &&
        item.attributes.stats.name.toLowerCase() === PLAYER_NAME.toLowerCase(),
    );

    if (!me) {
      console.log("⚠️ PUBG: ไม่เจอผู้เล่นในแมตช์ (เช็ก PUBG_PLAYER_NAME)");
      markMatchChecked(latestMatch.id);
      return;
    }

    const stats = me.attributes.stats;
    if (stats.winPlace > 3) {
      console.log(`🎮 PUBG: แมตช์ใหม่ ${mapName} อันดับ #${stats.winPlace} (ไม่ติดท็อป 3 ไม่โพสต์)`);
      markMatchChecked(latestMatch.id); // ไม่ต้องดึงรายละเอียดแมตช์นี้ซ้ำทุกนาที
      return;
    }

    // 👥 หา roster/team ของเรา
    const roster = included.find(
      (item) =>
        item.type === "roster" &&
        item.relationships.participants.data.some((p) => p.id === me.id),
    );

    if (!roster) {
      console.log("⚠️ PUBG: ไม่เจอทีมในแมตช์");
      markMatchChecked(latestMatch.id);
      return;
    }

    // 👥 สมาชิกในทีม
    const teamPlayers = roster.relationships.participants.data.map((p) =>
      included.find((item) => item.type === "participant" && item.id === p.id),
    );

    const mode = matchData.gameMode;
    const teamSize = teamPlayers.length;

    // 🔥 MVP = ดาเมจสูงสุดในทีม
    const mvpStats = teamPlayers.reduce((best, current) =>
      current.attributes.stats.damageDealt > best.attributes.stats.damageDealt
        ? current
        : best,
    ).attributes.stats;

    // 👥 รายชื่อทีม (เรียงตามดาเมจ, MVP มี 🔥)
    const teamText = [...teamPlayers]
      .sort((a, b) => b.attributes.stats.damageDealt - a.attributes.stats.damageDealt)
      .map((player) => {
        const s = player.attributes.stats;
        const line = `${s.kills} ฆ่า · ${Math.round(s.damageDealt)} ดาเมจ`;

        return s.name === mvpStats.name
          ? `🔥 **${escapeMarkdown(s.name)}** — ${line} · MVP`
          : `▫️ ${escapeMarkdown(s.name)} — ${line}`;
      })
      .join("\n");

    // 💀 total kills
    const totalKills = teamPlayers.reduce(
      (sum, player) => sum + player.attributes.stats.kills,
      0,
    );

    // 🎨 embed
    const RANK_STYLE = {
      1: { color: 0xfacc15, title: "Winner Winner Chicken Dinner!", icon: E("pubg_chicken", "🐔") },
      2: { color: 0xcbd5e1, title: "จบอันดับ 2", icon: E("pubg_silver", "🥈") },
      3: { color: 0xd97706, title: "จบอันดับ 3", icon: E("pubg_bronze", "🥉") },
    };
    const rankStyle = RANK_STYLE[stats.winPlace];
    const distanceKm = ((stats.walkDistance || 0) + (stats.rideDistance || 0) + (stats.swimDistance || 0)) / 1000;

    // ไฮไลต์จากสถิติที่ PUBG ส่งมา
    const highlights = [];
    if (mvpStats.name === stats.name && teamSize > 1) highlights.push(`${E("val_crown", "👑")} MVP ทีม`);
    if (stats.longestKill >= 50) highlights.push(`${E("pubg_target", "🎯")} ยิงไกลสุด ${Math.round(stats.longestKill)} ม.`);
    if (stats.headshotKills) highlights.push(`${E("pubg_skull", "💀")} Headshot ×${stats.headshotKills}`);
    if (stats.revives) highlights.push(`${E("pubg_revive", "🩹")} ชุบเพื่อน ×${stats.revives}`);
    if (stats.heals + stats.boosts) highlights.push(`${E("pubg_heal", "💊")} ใช้ยา ×${stats.heals + stats.boosts}`);

    const embed = new EmbedBuilder()
      .setColor(rankStyle.color)
      .setAuthor({ name: `PUBG · ${stats.name}` })
      .setTitle(rankStyle.title)
      .setDescription(
        `${rankStyle.icon} ${E("pubg_map", "🗺️")} **${mapName}** · ${formatMode(mode, teamSize)} · เล่นเมื่อ <t:${Math.floor(matchDate.getTime() / 1000)}:R>
` +
          `${E("pubg_skull", "💀")} ทีมฆ่ารวม **${totalKills}** คน`,
      )
      .addFields(
        { name: "ฆ่า", value: `${stats.kills}`, inline: true },
        { name: "ช่วยฆ่า", value: `${stats.assists}`, inline: true },
        { name: "ดาเมจ", value: `${Math.round(stats.damageDealt)}`, inline: true },
        { name: "ล้มศัตรู", value: `${stats.DBNOs ?? 0}`, inline: true },
        { name: "รอดชีวิต", value: `${Math.floor(stats.timeSurvived / 60)} นาที`, inline: true },
        { name: "ระยะทาง", value: `${E("pubg_walk", "")} ${distanceKm.toFixed(1)} กม.`.trim(), inline: true },
      );

    if (highlights.length) embed.addFields({ name: "ไฮไลต์", value: highlights.join("　") });
    embed
      .addFields({ name: "ทีม  ·  ฆ่า · ดาเมจ", value: teamText || "เล่นคนเดียว" })
      .setFooter({ text: "PUBG Tracker" })
      .setTimestamp(matchDate);

    if (mapImages[mapName]) embed.setImage(mapImages[mapName]);

    // 📢 send discord
    const channel = await client.channels.fetch(CHANNEL_ID).catch(() => null);

    if (!channel) {
      console.log("⚠️ PUBG: ไม่เจอห้อง PUBG_LOG_CHANNEL_ID");
      return;
    }

    // database ว่าง (บอทเพิ่งเปิด / Render เพิ่ง deploy): ถ้าเคยโพสต์แมตช์นี้แล้ว อย่าโพสต์ซ้ำ
    if (
      !lastChecked &&
      (await wasPostedInChannel(channel, (e) => sameTimestamp(e, matchDate.getTime())))
    ) {
      markMatchChecked(latestMatch.id);
      return;
    }

    await channel.send({
      embeds: [embed],
    });

    markMatchChecked(latestMatch.id);
    console.log(`🏆 PUBG: โพสต์ผลแมตช์ ${mapName} อันดับ #${stats.winPlace}`);
  } catch (err) {
    const status = err.response?.status;
    console.log(
      `⚠️ PUBG API error${status ? ` ${status}` : ""}:`,
      err.response?.data?.errors?.[0]?.detail || err.message,
    );
  }
}

module.exports = testPUBG;
