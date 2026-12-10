const { AuditLogEvent } = require("discord.js");
const {
  initInvites,
  refreshSoon,
  findJoinInvite,
  registerInvite,
} = require("../services/inviteTracker");
const { findMatchingAuditEntry } = require("../utils/auditLog");
const {
  LOG_COLORS,
  createLogEmbed,
  mention,
  relativeTime,
} = require("../utils/logEmbed");
const { E } = require("../utils/emojis");

const NEW_ACCOUNT_MS = 7 * 24 * 60 * 60 * 1000; // บัญชีอายุไม่ถึง 7 วัน = ขึ้นเตือน

const link = (invite) => `\`discord.gg/${invite.code}\``;
const byId = (id) => mention(id ? { id } : null);

// ระบบ Log ลิงก์เชิญ: ใครสร้างลิงก์ / ใครเข้าเซิร์ฟ / ใครเชิญมา
module.exports = (client, CONFIG) => {
  if (!CONFIG.LOG_INVITE_CHANNEL_ID) return;

  const run = (label, task) => async (...args) => {
    try {
      await task(...args);
    } catch (error) {
      console.error(`⚠️ Invite log (${label}):`, error.message);
    }
  };

  async function send(content, embed) {
    const channel = await client.channels.fetch(CONFIG.LOG_INVITE_CHANNEL_ID);
    await channel.send({ content: `🔍 ${content}`, embeds: [embed] });
  }

  client.once("clientReady", () => {
    client.guilds.cache.forEach((guild) => initInvites(guild));
  });
  client.on("guildCreate", (guild) => initInvites(guild));
  client.on("inviteDelete", (invite) => {
    if (invite.guild) refreshSoon(invite.guild);
  });

  // Discord แจ้งลิงก์ใหม่ได้ 2 ทาง ขึ้นกับสิทธิ์ของบอทในแต่ละเซิร์ฟ ฟังทั้งคู่
  // (registerInvite คืนค่าให้แค่ครั้งแรกของแต่ละลิงก์ จึงไม่แจ้งซ้ำ)
  const onInvite = run("create", async (guild, code) => {
    const invite = guild && code && (await registerInvite(guild, code));
    if (!invite) return;

    const user = invite.inviterId
      ? await client.users.fetch(invite.inviterId).catch(() => null)
      : null;
    const embed = createLogEmbed({
      guild,
      user,
      color: LOG_COLORS.INVITE,
      title: "สร้างลิงก์เชิญ",
    })
      .setDescription(
        `${E("log_invite", "🔗")} ${mention(user)} สร้างลิงก์เชิญเข้า **${guild.name}**`,
      )
      .addFields(
        { name: "ลิงก์", value: link(invite), inline: true },
        {
          name: "ห้อง",
          value: invite.channelId ? `<#${invite.channelId}>` : "ไม่ทราบ",
          inline: true,
        },
        {
          name: "หมดอายุ",
          value: invite.expiresAt ? relativeTime(invite.expiresAt) : "ไม่หมดอายุ",
          inline: true,
        },
        {
          name: "ใช้ได้",
          value: invite.maxUses ? `${invite.maxUses} ครั้ง` : "ไม่จำกัด",
          inline: true,
        },
      );
    if (invite.temporary) {
      embed.addFields({
        name: "สมาชิกชั่วคราว",
        value: "หลุดจากเซิร์ฟเองเมื่อออฟไลน์",
        inline: true,
      });
    }
    await send(user?.username ?? "ไม่ทราบ", embed);
  });

  client.on("inviteCreate", (invite) => onInvite(invite.guild, invite.code));
  client.on("guildAuditLogEntryCreate", (entry, guild) => {
    if (entry.action !== AuditLogEvent.InviteCreate) return;
    onInvite(guild, entry.changes.find((change) => change.key === "code")?.new);
  });

  client.on(
    "guildMemberAdd",
    run("join", async (member) => {
      const { guild, user } = member;
      const embed = createLogEmbed({
        guild,
        user,
        member,
        color: LOG_COLORS.MEMBER_JOIN,
        title: user.bot ? "เพิ่มบอทเข้าเซิร์ฟ" : "เข้าเซิร์ฟเวอร์",
      });
      const welcome = E("log_member", "👋");

      if (user.bot) {
        // บอทไม่ได้เข้าด้วยลิงก์เชิญ ดูคนเพิ่มจาก audit log แทน
        const entry = await findMatchingAuditEntry(guild, AuditLogEvent.BotAdd, user.id);
        embed.setDescription(
          `${welcome} บอท ${mention(user)} ถูกเพิ่มเข้า **${guild.name}** โดย ${mention(entry?.executor)}`,
        );
        return send(user.username, embed);
      }

      // หาลิงก์ไม่ได้ ก็ยังต้องมี log ว่าใครเข้า
      const { invite, candidates, inviterTotal } = await findJoinInvite(guild).catch(
        (error) => {
          console.error("⚠️ Invite log (lookup):", error.message);
          return { invite: null, candidates: [] };
        },
      );

      embed.setDescription(
        `${welcome} ${mention(user)} เข้า **${guild.name}**` +
          (invite ? ` เชิญโดย ${byId(invite.inviterId)}` : ""),
      );

      if (invite) {
        embed.addFields(
          { name: "เชิญโดย", value: byId(invite.inviterId), inline: true },
          {
            name: "ลิงก์ที่ใช้",
            value: `${link(invite)}\nใช้ไปแล้ว ${invite.uses} ครั้ง`,
            inline: true,
          },
          {
            name: "เชิญมาแล้ว",
            value: `${inviterTotal} คน\n(นับจากลิงก์ที่ยังใช้ได้)`,
            inline: true,
          },
        );
      } else {
        embed.addFields({
          name: "เชิญโดย",
          value: candidates.length
            ? `ไม่แน่ใจ อาจเป็น ${[...new Set(candidates.map((i) => byId(i.inviterId)))].slice(0, 5).join(" หรือ ")}`
            : "ไม่ทราบ",
        });
      }

      const isNew = Date.now() - user.createdTimestamp < NEW_ACCOUNT_MS;
      embed.addFields(
        {
          name: "สร้างบัญชี",
          value: `${relativeTime(user.createdTimestamp)}${isNew ? "\n⚠️ บัญชีใหม่มาก" : ""}`,
          inline: true,
        },
        { name: "สมาชิกทั้งหมด", value: `${guild.memberCount} คน`, inline: true },
      );
      await send(user.username, embed);
    }),
  );
};
