const { escapeMarkdown } = require("discord.js");
const {
  LOG_COLORS,
  createLogEmbed,
  mention,
  relativeTime,
  truncate,
} = require("../utils/logEmbed");
const { findMessageDeleter } = require("../services/messageDeleteDetector");
const { createAttachmentBackup } = require("../services/attachmentBackup");
const { E } = require("../utils/emojis");

const MB = 1024 * 1024;
const MAX_UPLOAD_BYTES = 20 * MB; // ต่อ 1 ข้อความ ถ้าไฟล์รวมกันเกินนี้จะแบ่งส่งหลายข้อความ

const formatSize = (bytes) =>
  bytes >= MB ? `${(bytes / MB).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

// แบ่งไฟล์เป็นชุดๆ ไม่ให้ใหญ่เกินที่ Discord รับต่อ 1 ข้อความ
function splitIntoBatches(files) {
  const batches = [];
  let size = 0;
  for (const file of files) {
    if (!batches.length || size + file.size > MAX_UPLOAD_BYTES) {
      batches.push([]);
      size = 0;
    }
    batches[batches.length - 1].push({ attachment: file.path, name: file.name });
    size += file.size;
  }
  return batches;
}

// รายชื่อไฟล์ในกล่อง log พร้อมบอกว่าไฟล์ไหนเก็บสำเนาไม่ได้
function describeFiles(files) {
  return files
    .map((file) => {
      const note = file.saved
        ? ""
        : file.tooBig
          ? " — ใหญ่เกิน 10 MB เก็บสำเนาไม่ได้"
          : " — เก็บสำเนาไม่ได้";
      return `📎 ${escapeMarkdown(file.name)} (${formatSize(file.size)})${note}`;
    })
    .join("\n");
}

module.exports = (client, CONFIG, attachments = createAttachmentBackup()) => {
  // สำรองไฟล์ตั้งแต่ตอนส่ง เพราะหลังลบแล้ว Discord ไม่ให้โหลด
  client.on("messageCreate", (message) => {
    if (!message.guild || message.author.bot || !CONFIG.LOG_DELETE_CHANNEL_ID) return;
    attachments.backup(message);
  });

  client.on("messageDelete", async (message) => {
    let backup = null;
    try {
      if (!message.guild || !message.author || message.author.bot) return;

      backup = await attachments.take(message.id);

      const logChannel = await client.channels
        .fetch(CONFIG.LOG_DELETE_CHANNEL_ID)
        .catch(() => null);

      // null = เจ้าของข้อความลบเอง
      const deleter = await findMessageDeleter(message);

      if (!logChannel) {
        console.log("⚠️ Delete log channel not found");
        return;
      }

      // ไม่มีสำเนาเลย (เช่น ถูกทิ้งไปเพราะพื้นที่เต็ม) ก็ยังบอกชื่อไฟล์ได้
      const files = backup.files.length
        ? backup.files
        : [...(message.attachments?.values() ?? [])].map((a) => ({
            name: a.name || "file",
            size: a.size,
            saved: false,
          }));

      const content =
        message.content ||
        (files.length ? "📎 เป็นไฟล์/รูปภาพ" : "❌ ไม่สามารถดึงข้อความได้");

      const who = deleter
        ? `ถูกลบโดย ${mention(deleter)}`
        : "ถูกลบโดยเจ้าของเอง";

      const embed = createLogEmbed({
        guild: message.guild,
        user: message.author,
        member: message.member,
        color: LOG_COLORS.DELETE,
        title: "ลบข้อความ",
      })
        .setDescription(
          `${E("log_delete", "🗑️")} ข้อความของ ${mention(message.author)} ใน <#${message.channel.id}> ${who}`,
        )
        .addFields(
          { name: "ข้อความ", value: truncate(content) },
          {
            name: "ส่งเมื่อ",
            value: relativeTime(message.createdTimestamp),
            inline: true,
          },
          { name: "ลบเมื่อ", value: relativeTime(), inline: true },
        );

      if (files.length) {
        embed.addFields({ name: "ไฟล์แนบ", value: truncate(describeFiles(files)) });
      }

      // ส่งกล่อง log ก่อน แล้วตอบกลับด้วยไฟล์ — ถ้าอัปโหลดไฟล์ไม่ผ่าน log ก็ยังอยู่
      const log = await logChannel.send({
        content: `🔍 ${message.author?.tag || "Unknown"}`,
        embeds: [embed],
      });

      for (const batch of splitIntoBatches(files.filter((file) => file.saved))) {
        try {
          await log.reply({ files: batch });
        } catch (error) {
          console.error("⚠️ อัปโหลดสำเนาไฟล์ไม่ได้:", error.message);
          await log.reply("⚠️ อัปโหลดสำเนาไฟล์บางส่วนไม่สำเร็จ").catch(() => {});
        }
      }
    } catch (err) {
      console.error("Delete log error:", err);
    } finally {
      await backup?.release();
    }
  });
};
