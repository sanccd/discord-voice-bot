const axios = require("axios");
const { EmbedBuilder, escapeMarkdown } = require("discord.js");
const {
  getState,
  setState,
  saveValorantMatch,
  countValorantMatches,
  getRecentValorantResults,
  getValorantMatchesBetween,
} = require("../database");
const { wasPostedInChannel, sameTimestamp } = require("../utils/channelHistory");

// ระบบแจ้งผลแมตช์ Valorant ของบัญชีที่ตั้งไว้ใน .env
// ข้อมูล: HenrikDev API (ไม่เป็นทางการ) — https://docs.henrikdev.xyz
// รูป: valorant-api.com (ฟรี ไม่ต้องใช้ key)

const API_BASE = "https://api.henrikdev.xyz/valorant";
const PLATFORM = "pc";
const LAST_MATCH_KEY = "valorant_last_match_id";
const DAILY_KEY = "valorant_daily_date";
const DAILY_HOUR_TH = 9; // โพสต์สรุปของเมื่อวานตอน 9 โมงเช้า (เวลาไทย)
const DAILY_WINDOW_MINUTES = 30; // ...ภายใน 30 นาทีหลัง 9 โมง ไม่งั้นข้ามวันนั้น
// ครั้งแรกที่เปิดระบบ: โพสต์แมตช์ล่าสุดเฉพาะถ้าเพิ่งจบไม่เกินเท่านี้
const FIRST_RUN_MAX_AGE_MS = 2 * 60 * 60 * 1000;

const RESULT_COLORS = { W: 0x22c55e, L: 0xef4444, D: 0x94a3b8 };

// ===== แรงก์ =====
const TIER_NAMES = {
  3: "Iron 1", 4: "Iron 2", 5: "Iron 3",
  6: "Bronze 1", 7: "Bronze 2", 8: "Bronze 3",
  9: "Silver 1", 10: "Silver 2", 11: "Silver 3",
  12: "Gold 1", 13: "Gold 2", 14: "Gold 3",
  15: "Platinum 1", 16: "Platinum 2", 17: "Platinum 3",
  18: "Diamond 1", 19: "Diamond 2", 20: "Diamond 3",
  21: "Ascendant 1", 22: "Ascendant 2", 23: "Ascendant 3",
  24: "Immortal 1", 25: "Immortal 2", 26: "Immortal 3",
  27: "Radiant",
};

// สีกล่องตามกลุ่มแรงก์
function rankColor(tierId) {
  if (!tierId || tierId < 3) return null;
  if (tierId <= 5) return 0x6b7280; // Iron
  if (tierId <= 8) return 0xb45309; // Bronze
  if (tierId <= 11) return 0xcbd5e1; // Silver
  if (tierId <= 14) return 0xeab308; // Gold
  if (tierId <= 17) return 0x2dd4bf; // Platinum
  if (tierId <= 20) return 0xc084fc; // Diamond
  if (tierId <= 23) return 0x22c55e; // Ascendant
  if (tierId <= 26) return 0xe11d48; // Immortal
  return 0xfde68a; // Radiant
}

// ชุดไอคอนแรงก์ล่าสุดของ valorant-api.com (หน้าตาเหมือนกันทุก episode)
const RANK_ICON_SET = "03621f52-342b-cf4e-4f86-9350a49c6d04";
function rankIcon(tierId) {
  return `https://media.valorant-api.com/competitivetiers/${RANK_ICON_SET}/${tierId}/largeicon.png`;
}
function agentIcon(agentId) {
  return agentId
    ? `https://media.valorant-api.com/agents/${agentId}/displayicon.png`
    : undefined;
}
function mapImage(mapId) {
  return `https://media.valorant-api.com/maps/${mapId}/splash.png`;
}

// ===== ไอคอน (Application Emoji ของบอท — อัปโหลดด้วย scripts/upload-emojis.js) =====
const emojiCache = new Map(); // name -> "<:name:id>"
async function loadEmojis(client) {
  if (emojiCache.size) return;
  try {
    const emojis = await client.application.emojis.fetch();
    for (const e of emojis.values()) emojiCache.set(e.name, `<:${e.name}:${e.id}>`);
  } catch (error) {
    console.log("⚠️ Valorant: โหลดไอคอนไม่ได้ ใช้ emoji ปกติแทน:", error.message);
  }
}
// ไอคอนของบอท ถ้าไม่มีใช้ emoji ปกติแทน
const E = (name, fallback) => emojiCache.get(name) ?? fallback;
const rankEmoji = (tierId) => (tierId > 2 ? E(`val_r${tierId}`, "") : "");

// แถบ RR 10 ช่อง เช่น ▰▰▰▱▱▱▱▱▱▱
function rrBar(rr) {
  const filled = Math.max(0, Math.min(10, Math.floor(rr / 10)));
  return "▰".repeat(filled) + "▱".repeat(10 - filled);
}

// ===== API =====
function getConfig() {
  return {
    apiKey: process.env.VALORANT_API_KEY?.trim(),
    channelId: process.env.VALORANT_LOG_CHANNEL_ID?.trim(),
    name: process.env.VALORANT_PLAYER_NAME?.trim(),
    tag: process.env.VALORANT_PLAYER_TAG?.trim(),
    region: (process.env.VALORANT_REGION?.trim() || "ap").toLowerCase(),
  };
}

function isValorantEnabled() {
  const c = getConfig();
  return Boolean(c.apiKey && c.channelId && c.name && c.tag);
}

async function apiGet(path, params) {
  const c = getConfig();
  const response = await axios.get(`${API_BASE}${path}`, {
    headers: { Authorization: c.apiKey },
    params,
    timeout: 15000,
  });
  return response.data.data;
}

function accountPath() {
  const c = getConfig();
  return `${c.region}/${PLATFORM}/${encodeURIComponent(c.name)}/${encodeURIComponent(c.tag)}`;
}

const fetchMatches = (size) =>
  apiGet(`/v4/matches/${accountPath()}`, { size });
const fetchMmr = () => apiGet(`/v3/mmr/${accountPath()}`);
const fetchMmrHistory = () => apiGet(`/v2/mmr-history/${accountPath()}`);

const sameText = (a, b) =>
  a?.normalize("NFC").toLowerCase() === b?.normalize("NFC").toLowerCase();

function findMe(match) {
  const c = getConfig();
  return match.players.find(
    (p) => sameText(p.name, c.name) && sameText(p.tag, c.tag),
  );
}

// ===== วิเคราะห์แมตช์ =====
function analyzeMatch(match) {
  const meta = match.metadata;
  const me = findMe(match);
  if (!me) return null;

  const myTeam = match.teams?.find((t) => t.team_id === me.team_id);
  const otherTeam = match.teams?.find((t) => t.team_id !== me.team_id);

  let result = null; // null = โหมดที่ไม่มีแพ้ชนะ (เช่น Deathmatch)
  if (myTeam && otherTeam) {
    result = myTeam.won ? "W" : otherTeam.won ? "L" : "D";
  }

  const s = me.stats;
  const rounds = match.rounds?.length || 0;
  const shots = s.headshots + s.bodyshots + s.legshots;
  const teammates = match.players
    .filter((p) => p.team_id === me.team_id)
    .sort((a, b) => b.stats.score - a.stats.score);

  // ฆ่าหลายคนในรอบเดียว + First Blood (คนแรกที่ฆ่าในรอบ)
  const killsPerRound = new Map();
  const firstKillPerRound = new Map();
  for (const k of match.kills || []) {
    if (k.killer?.puuid === me.puuid) {
      killsPerRound.set(k.round, (killsPerRound.get(k.round) || 0) + 1);
    }
    const first = firstKillPerRound.get(k.round);
    if (!first || k.time_in_round_in_ms < first.time_in_round_in_ms) {
      firstKillPerRound.set(k.round, k);
    }
  }
  const multiKills = { 3: 0, 4: 0, 5: 0 };
  for (const n of killsPerRound.values()) {
    if (n >= 5) multiKills[5]++;
    else if (n >= 3) multiKills[n]++;
  }
  const firstBloods = [...firstKillPerRound.values()].filter(
    (k) => k.killer?.puuid === me.puuid,
  ).length;

  const startedAt = new Date(meta.started_at).getTime();

  return {
    match,
    me,
    myTeam,
    teammates,
    result,
    rounds,
    startedAt,
    endedAt: startedAt + meta.game_length_in_ms,
    acs: rounds ? Math.round(s.score / rounds) : s.score,
    adr: rounds ? Math.round((s.damage?.dealt ?? 0) / rounds) : 0,
    kd: s.deaths ? (s.kills / s.deaths).toFixed(2) : `${s.kills}.00`,
    hs: shots ? Math.round((s.headshots / shots) * 100) : 0,
    teamRank: teammates.findIndex((p) => p.puuid === me.puuid) + 1,
    isMatchMvp: meta.mvp?.puuid === me.puuid,
    isTeamMvp: myTeam?.mvp?.puuid === me.puuid,
    multiKills,
    firstBloods,
    isCompetitive: meta.queue?.id === "competitive",
  };
}

function toDbRow(a) {
  const meta = a.match.metadata;
  return {
    matchId: meta.match_id,
    endedAt: a.endedAt,
    queue: meta.queue?.id ?? null,
    result: a.result,
    map: meta.map?.name ?? null,
    agent: a.me.agent?.name ?? null,
    kills: a.me.stats.kills,
    deaths: a.me.stats.deaths,
    assists: a.me.stats.assists,
    acs: a.acs,
  };
}

// ชนะ/แพ้ติดกันกี่เกม (นับจากผลล่าสุด)
function currentStreak() {
  const results = getRecentValorantResults(30);
  if (!results.length || results[0] === "D") return null;
  let count = 0;
  for (const r of results) {
    if (r !== results[0]) break;
    count++;
  }
  return count >= 2 ? { type: results[0], count } : null;
}

// แรงก์ขึ้น/ลงในแมตช์นี้ไหม (ดูจาก RR ก่อนแมตช์ = RR ตอนนี้ - RR ที่ได้)
function rankChange(mmr, matchId) {
  const cur = mmr?.current;
  if (!cur?.tier?.id || mmr.latest_update?.match_id !== matchId) return null;
  if (cur.tier.id >= 24) return null; // Immortal ขึ้นไป RR เกิน 100 ได้ คำนวณแบบนี้ไม่ได้
  const before = cur.rr - cur.last_change;
  if (before < 0) return { up: true, fromId: cur.tier.id - 1, toId: cur.tier.id };
  if (before >= 100) return { up: false, fromId: cur.tier.id + 1, toId: cur.tier.id };
  return null;
}

// ===== กล่องผลแมตช์ =====
function buildMatchEmbed(a, mmr, streak) {
  const meta = a.match.metadata;
  const s = a.me.stats;
  const unix = (ms) => Math.floor(ms / 1000);

  const tierId = mmr?.current?.tier?.id ?? a.me.tier?.id;
  const color =
    rankColor(a.isCompetitive ? tierId : null) ??
    RESULT_COLORS[a.result] ??
    RESULT_COLORS.D;

  const score = a.myTeam ? `${a.myTeam.rounds.won} – ${a.myTeam.rounds.lost}` : "";
  const title =
    a.result === "W"
      ? `Victory  ${score}`
      : a.result === "L"
        ? `Defeat  ${score}`
        : a.result === "D"
          ? `Draw  ${score}`
          : "Match Complete";

  const lines = [
    `**${a.me.agent?.name || "?"}** · ${meta.map?.name || "?"} · ${meta.queue?.name || meta.queue?.id || "?"}`,
    `${E("val_clock", "🕒")} <t:${unix(a.startedAt)}:t> – <t:${unix(a.endedAt)}:t> · ${Math.round(meta.game_length_in_ms / 60000)} นาที · <t:${unix(a.endedAt)}:R>`,
  ];
  const change = rankChange(mmr, meta.match_id);
  if (change) {
    lines.push(
      "",
      change.up
        ? `${E("val_rankup", "⬆️")} **RANK UP**  ${rankEmoji(change.fromId)} ${TIER_NAMES[change.fromId]} → ${rankEmoji(change.toId)} **${TIER_NAMES[change.toId]}**`
        : `${E("val_rankdown", "⬇️")} **RANK DOWN**  ${rankEmoji(change.fromId)} ${TIER_NAMES[change.fromId]} → ${rankEmoji(change.toId)} **${TIER_NAMES[change.toId]}**`,
    );
  }

  const embed = new EmbedBuilder()
    .setColor(color)
    .setAuthor({
      name: `VALORANT · ${a.me.name}#${a.me.tag}`,
      iconURL: agentIcon(a.me.agent?.id),
    })
    .setTitle(title)
    // กดหัวข้อแล้วไปหน้าแมตช์ใน tracker.gg (และใช้ match id นี้กันโพสต์ซ้ำตอนรีสตาร์ท)
    .setURL(`https://tracker.gg/valorant/match/${meta.match_id}`)
    .setDescription(lines.join("\n"))
    .addFields(
      { name: "K / D / A", value: `${s.kills} / ${s.deaths} / ${s.assists}`, inline: true },
      { name: "ACS", value: `${a.acs} · #${a.teamRank} ทีม`, inline: true },
      { name: "K/D", value: a.kd, inline: true },
      { name: "ADR", value: `${a.adr}`, inline: true },
      { name: "HS%", value: `${a.hs}%`, inline: true },
      { name: "ดาเมจ", value: `${s.damage?.dealt ?? 0}`, inline: true },
      rrField(a, mmr),
    );

  // ไฮไลต์
  const badges = [];
  if (a.isMatchMvp) badges.push(`${E("val_crown", "👑")} Match MVP`);
  else if (a.isTeamMvp) badges.push(`${E("val_star", "⭐")} Team MVP`);
  if (a.multiKills[5]) badges.push(`${E("val_ace", "💥")} ACE${a.multiKills[5] > 1 ? ` ×${a.multiKills[5]}` : ""}`);
  if (a.multiKills[4]) badges.push(`${E("val_swords", "⚔️")} 4K${a.multiKills[4] > 1 ? ` ×${a.multiKills[4]}` : ""}`);
  if (a.multiKills[3]) badges.push(`${E("val_swords", "⚔️")} 3K${a.multiKills[3] > 1 ? ` ×${a.multiKills[3]}` : ""}`);
  if (a.firstBloods) badges.push(`${E("val_blood", "🩸")} First Blood ×${a.firstBloods}`);
  if (streak) {
    badges.push(
      streak.type === "W"
        ? `${E("val_fire", "🔥")} ชนะติดกัน ${streak.count}`
        : `${E("val_ice", "🧊")} แพ้ติดกัน ${streak.count}`,
    );
  }
  if (badges.length) embed.addFields({ name: "ไฮไลต์", value: badges.join("　") });

  // ทีมเรา เรียงตามคะแนน
  if (a.myTeam) {
    const teamText = a.teammates
      .map((p) => {
        const pAcs = a.rounds ? Math.round(p.stats.score / a.rounds) : p.stats.score;
        const line = `${p.agent?.name || "?"} · ${p.stats.kills}/${p.stats.deaths}/${p.stats.assists} · ${pAcs}`;
        const name = escapeMarkdown(p.name); // ชื่อที่มี * _ ~ จะได้ไม่กลายเป็นตัวเอียง/ขีดฆ่า
        return p.puuid === a.me.puuid ? `▸ **${name}** — ${line}` : `▫️ ${name} — ${line}`;
      })
      .join("\n");
    embed.addFields({ name: "ทีม  ·  Agent · K/D/A · ACS", value: teamText });
  }

  if (meta.map?.id) embed.setImage(mapImage(meta.map.id));
  if (tierId > 2) embed.setThumbnail(rankIcon(tierId));

  const season = mmr?.seasonal?.[mmr.seasonal.length - 1];
  embed
    .setFooter({
      text: season
        ? `Valorant Tracker · ซีซัน ${season.season?.short ?? ""} ชนะ ${season.wins}/${season.games}`
        : "Valorant Tracker",
    })
    .setTimestamp(a.endedAt);

  return embed;
}

// แถวแรงก์เต็มความกว้าง (ช่องแคบทำให้แถบ RR ตกบรรทัด)
function rrField(a, mmr) {
  const cur = mmr?.current;
  if (!a.isCompetitive || !cur?.tier?.name) {
    const tier = a.me.tier;
    return {
      name: "แรงก์",
      value: `${rankEmoji(tier?.id)} ${tier?.name || "Unrated"}`.trim(),
    };
  }
  let value = `${rankEmoji(cur.tier.id)} **${cur.tier.name}** · ${cur.rr} RR`;
  if (mmr.latest_update?.match_id === a.match.metadata.match_id && cur.last_change != null) {
    value += ` (${cur.last_change >= 0 ? "+" : ""}${cur.last_change})`;
  }
  if (cur.tier.id < 24) value += `\n\`${rrBar(cur.rr)}\` ${cur.rr}/100`;
  return { name: "แรงก์", value };
}

// ===== ตัวหลัก: เช็กแมตช์ใหม่ =====
async function checkValorant(client) {
  if (!isValorantEnabled()) return;
  const c = getConfig();
  await loadEmojis(client);

  try {
    // ครั้งแรก: เก็บประวัติ 10 แมตช์ไว้ก่อน เพื่อนับชนะ/แพ้ติดกันได้ทันที
    const backfill = countValorantMatches() === 0;
    const matches = (await fetchMatches(backfill ? 10 : 5)) || [];

    const analyzed = matches
      .filter((m) => m.metadata?.is_completed)
      .map(analyzeMatch)
      .filter(Boolean);
    for (const a of analyzed) saveValorantMatch(toDbRow(a));

    const latest = analyzed[0];
    if (!latest) return;

    const matchId = latest.match.metadata.match_id;
    const lastChecked = getState(LAST_MATCH_KEY);
    if (lastChecked === matchId) return;

    const channel = await client.channels.fetch(c.channelId).catch(() => null);
    if (!channel) {
      console.log("⚠️ Valorant: ไม่เจอห้อง VALORANT_LOG_CHANNEL_ID");
      return;
    }

    // database ว่าง (บอทเพิ่งเปิด / Render เพิ่ง deploy): อย่าโพสต์ซ้ำ
    if (!lastChecked) {
      const posted = await wasPostedInChannel(
        channel,
        (e) => e.url?.includes(matchId) || sameTimestamp(e, latest.endedAt),
      );
      if (posted || Date.now() - latest.endedAt > FIRST_RUN_MAX_AGE_MS) {
        setState(LAST_MATCH_KEY, matchId);
        console.log("🎯 Valorant: จำแมตช์ล่าสุดไว้แล้ว รอแมตช์ใหม่");
        return;
      }
    }

    const mmr = latest.isCompetitive ? await fetchMmr().catch(() => null) : null;
    const embed = buildMatchEmbed(latest, mmr, currentStreak());

    await channel.send({ embeds: [embed] });
    setState(LAST_MATCH_KEY, matchId);
    console.log(`🎯 Valorant: โพสต์ผลแมตช์ ${matchId}`);
  } catch (error) {
    logApiError(error);
  }
}

// ===== สรุปประจำวัน =====
const TH_OFFSET_MS = 7 * 60 * 60 * 1000;
const thDateKey = (ms) => new Date(ms + TH_OFFSET_MS).toISOString().slice(0, 10);

async function checkDailySummary(client) {
  if (!isValorantEnabled()) return;
  await loadEmojis(client);

  const now = Date.now();
  const thNow = new Date(now + TH_OFFSET_MS);
  const today = thDateKey(now);
  if (thNow.getUTCHours() < DAILY_HOUR_TH || getState(DAILY_KEY) === today) return;

  // โพสต์เฉพาะช่วง 9:00-9:30 — Render ฟรีล้าง database ตอนรีสตาร์ท
  // ถ้าไม่จำกัดช่วง บอทที่รีสตาร์ทตอนบ่ายจะลืมว่าโพสต์ไปแล้วและโพสต์ซ้ำ
  const minutesSinceDailyHour =
    (thNow.getUTCHours() - DAILY_HOUR_TH) * 60 + thNow.getUTCMinutes();
  if (minutesSinceDailyHour > DAILY_WINDOW_MINUTES) {
    setState(DAILY_KEY, today); // เลยช่วงแล้ว ข้ามวันนี้
    return;
  }

  try {
    // ช่วงเวลา "เมื่อวาน" ตามเวลาไทย
    const todayStartTh = Date.parse(`${today}T00:00:00Z`) - TH_OFFSET_MS;
    const yesterdayStartTh = todayStartTh - 24 * 60 * 60 * 1000;
    const channel = await client.channels.fetch(getConfig().channelId).catch(() => null);
    if (!channel) return;

    // บอทรีสตาร์ทกลางช่วง 9:00-9:30 หลังโพสต์ไปแล้ว (database ถูกล้าง) → เช็กในห้องก่อน
    const alreadyPosted = await wasPostedInChannel(
      channel,
      (e) =>
        e.title?.startsWith("สรุปเมื่อวาน") &&
        Date.parse(e.timestamp) >= todayStartTh,
    );
    if (alreadyPosted) {
      setState(DAILY_KEY, today);
      return;
    }

    const embed = await buildDailyEmbed(yesterdayStartTh, todayStartTh);
    if (embed) {
      await channel.send({ embeds: [embed] });
      console.log("🎯 Valorant: โพสต์สรุปประจำวันแล้ว");
    }
    setState(DAILY_KEY, today); // ไม่มีเกมเมื่อวานก็ถือว่าทำแล้ว
  } catch (error) {
    logApiError(error);
  }
}

async function buildDailyEmbed(startMs, endMs) {
  const games = getValorantMatchesBetween(startMs, endMs);
  if (!games.length) return null;

  const wins = games.filter((g) => g.result === "W").length;
  const losses = games.filter((g) => g.result === "L").length;
  const draws = games.filter((g) => g.result === "D").length;
  const kills = games.reduce((n, g) => n + g.kills, 0);
  const deaths = games.reduce((n, g) => n + g.deaths, 0);
  const avgAcs = Math.round(games.reduce((n, g) => n + g.acs, 0) / games.length);
  const best = games.reduce((b, g) => (g.acs > b.acs ? g : b));

  const agentCount = {};
  for (const g of games) agentCount[g.agent] = (agentCount[g.agent] || 0) + 1;
  const topAgent = Object.entries(agentCount).sort((x, y) => y[1] - x[1])[0];

  // RR รวมของเมื่อวาน (จากประวัติแรงก์)
  let rrNet = null;
  let mmr = null;
  try {
    const history = await fetchMmrHistory();
    const ids = new Set(games.map((g) => g.match_id));
    const entries = (history?.history || []).filter((h) => ids.has(h.match_id));
    if (entries.length) rrNet = entries.reduce((n, h) => n + (h.last_change || 0), 0);
    mmr = await fetchMmr();
  } catch {
    // ไม่มีข้อมูลแรงก์ก็สรุปส่วนอื่นได้
  }

  const c = getConfig();
  const tierId = mmr?.current?.tier?.id;
  const dateText = new Date(startMs + TH_OFFSET_MS).toLocaleDateString("th-TH", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  const embed = new EmbedBuilder()
    .setColor(rankColor(tierId) ?? 0x8b5cf6)
    .setAuthor({ name: `VALORANT · ${c.name}#${c.tag}` })
    .setTitle(`สรุปเมื่อวาน · ${dateText}`)
    .addFields(
      { name: "เกม", value: `${games.length}`, inline: true },
      { name: "ชนะ / แพ้", value: `${wins} / ${losses}${draws ? ` (เสมอ ${draws})` : ""}`, inline: true },
      {
        name: "RR รวม",
        value: rrNet == null ? "-" : `${rrNet >= 0 ? E("val_rankup", "📈") : E("val_rankdown", "📉")} ${rrNet >= 0 ? "+" : ""}${rrNet}`,
        inline: true,
      },
      { name: "K/D รวม", value: deaths ? (kills / deaths).toFixed(2) : `${kills}`, inline: true },
      { name: "ACS เฉลี่ย", value: `${avgAcs}`, inline: true },
      { name: "Agent ที่เล่นบ่อย", value: topAgent ? `${topAgent[0]} (${topAgent[1]})` : "-", inline: true },
      {
        name: "เกมที่ดีที่สุด",
        value: `${E("val_trophy", "🏆")} ${best.agent} · ${best.map} · ${best.kills}/${best.deaths}/${best.assists} · ACS ${best.acs}`,
      },
    )
    .setFooter({ text: "Valorant Tracker · สรุปประจำวัน" })
    .setTimestamp();

  if (mmr?.current?.tier?.name) {
    embed.setDescription(`${E("val_chart", "📊")} แรงก์ตอนนี้ ${rankEmoji(tierId)} **${mmr.current.tier.name}** · ${mmr.current.rr} RR`);
    if (tierId > 2) embed.setThumbnail(rankIcon(tierId));
  }
  return embed;
}

// ===== /val rank =====
async function buildRankEmbed(client) {
  if (client) await loadEmojis(client);
  const mmr = await fetchMmr();
  const c = getConfig();
  const cur = mmr?.current;
  const tierId = cur?.tier?.id;

  const embed = new EmbedBuilder()
    .setColor(rankColor(tierId) ?? 0x8b5cf6)
    .setAuthor({ name: `VALORANT · ${c.name}#${c.tag}` })
    .setTitle(cur?.tier?.name || "Unrated")
    .setFooter({ text: "Valorant Tracker" })
    .setTimestamp();

  if (cur?.tier?.name && tierId > 2) {
    const change =
      cur.last_change != null
        ? ` · เกมล่าสุด ${cur.last_change >= 0 ? "+" : ""}${cur.last_change}`
        : "";
    embed
      .setDescription(`${rankEmoji(tierId)} **${cur.rr} RR**${change}${tierId < 24 ? `\n${rrBar(cur.rr)}` : ""}`)
      .setThumbnail(rankIcon(tierId));
  }

  const season = mmr?.seasonal?.[mmr.seasonal.length - 1];
  if (season) {
    const rate = season.games ? Math.round((season.wins / season.games) * 100) : 0;
    embed.addFields({
      name: `ซีซัน ${season.season?.short ?? ""}`,
      value: `ชนะ ${season.wins} / ${season.games} เกม (${rate}%)`,
      inline: true,
    });
  }
  if (mmr?.peak?.tier?.name) {
    embed.addFields({
      name: "แรงก์สูงสุด",
      value: `${mmr.peak.tier.name}${mmr.peak.season?.short ? ` (${mmr.peak.season.short})` : ""}`,
      inline: true,
    });
  }

  const streak = currentStreak();
  if (streak) {
    embed.addFields({
      name: "ฟอร์มล่าสุด",
      value: streak.type === "W" ? `${E("val_fire", "🔥")} ชนะติดกัน ${streak.count}` : `${E("val_ice", "🧊")} แพ้ติดกัน ${streak.count}`,
      inline: true,
    });
  }
  return embed;
}

function logApiError(error) {
  const status = error.response?.status;
  const apiError = error.response?.data?.errors?.[0];
  if (status === 429) {
    console.log("⚠️ Valorant: เรียก API ถี่เกิน (rate limit) จะลองใหม่รอบถัดไป");
  } else if (apiError) {
    console.log(`⚠️ Valorant API ${status}: ${apiError.message} (code ${apiError.code})`);
  } else {
    console.log("⚠️ Valorant error:", error.message);
  }
}

module.exports = {
  isValorantEnabled,
  checkValorant,
  checkDailySummary,
  buildRankEmbed,
  // สำหรับทดสอบ
  analyzeMatch,
  buildMatchEmbed,
  buildDailyEmbed,
  currentStreak,
  fetchMatches,
  fetchMmr,
  logApiError,
  loadEmojis,
};
