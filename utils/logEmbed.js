const { EmbedBuilder } = require("discord.js");

// สีของ log แต่ละประเภท — ทุกกล่องใช้ชุดเดียวกัน
const LOG_COLORS = {
  JOIN: 0x22c55e, // เขียว
  LEAVE: 0xef4444, // แดง
  MOVE: 0xfacc15, // เหลือง
  VOICE_KICK: 0xf97316, // ส้ม
  SERVER_KICK: 0xdc2626, // แดง
  BAN: 0x991b1b, // แดงเข้ม
  UNBAN: 0x22c55e, // เขียว
  DELETE: 0xef4444, // แดง
  EDIT: 0x3b82f6, // ฟ้า
  POKE: 0x8b5cf6, // ม่วง
  INVITE: 0xd4af37, // ทอง
  MEMBER_JOIN: 0x22c55e, // เขียว
};

// "ชื่อเล่น · username" สำหรับบรรทัดบนสุดของกล่อง
function authorName(user, member) {
  if (!user) return "ไม่ทราบ";
  const display = member?.displayName || user.globalName || user.username;
  return display && display !== user.username
    ? `${display} · ${user.username}`
    : user.username;
}

// กล่อง log แบบมาตรฐาน:
// บน = รูปโปรไฟล์เล็ก + ชื่อคน, ขวา = รูปเซิร์ฟ, ล่าง = ชื่อเซิร์ฟ + เวลา
function createLogEmbed({ guild, user, member, color, title }) {
  const guildIcon = guild?.iconURL() ?? null;

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setThumbnail(guildIcon)
    .setFooter({
      text: guild?.name || "Unknown Server",
      iconURL: guildIcon ?? undefined,
    })
    .setTimestamp();

  if (user) {
    embed.setAuthor({
      name: authorName(user, member),
      iconURL: user.displayAvatarURL(),
    });
  }

  return embed;
}

// @mention ถ้ามี user, ไม่งั้นคืนข้อความสำรอง
function mention(user, fallback = "ไม่ทราบ") {
  return user?.id ? `<@${user.id}>` : fallback;
}

// เวลาแบบ "2 ชั่วโมงที่แล้ว"
function relativeTime(timestampMs = Date.now()) {
  return `<t:${Math.floor(timestampMs / 1000)}:R>`;
}

// จำนวนคน (ไม่นับบอท) ในห้อง voice
function humanCount(channel) {
  if (!channel) return 0;
  return channel.members.filter((m) => !m.user.bot).size;
}

// ตัดข้อความให้พอดีช่องของ embed (field รับได้สูงสุด 1024 ตัวอักษร)
function truncate(text, max = 1000) {
  if (!text) return text;
  return text.length > max ? `${text.slice(0, max - 3)}...` : text;
}

module.exports = {
  LOG_COLORS,
  createLogEmbed,
  mention,
  relativeTime,
  humanCount,
  truncate,
};
