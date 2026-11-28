const { saveJoinSession, saveLeaveSession } = require("../database");
const { findVoiceKickAuditEntry } = require("../services/voiceKickDetector");
const { formatDurationThai, formatMemberName } = require("../utils/format");
const {
  LOG_COLORS,
  createLogEmbed,
  mention,
  relativeTime,
  humanCount,
} = require("../utils/logEmbed");

// ระบบ Log ห้อง Voice: เข้า / ออก / ย้ายห้อง / ถูกเตะ
module.exports = (client, CONFIG) => {
  client.on("voiceStateUpdate", async (oldState, newState) => {
    const userId = newState.id || oldState.id;
    const guildId = newState.guild?.id || oldState.guild?.id;

    console.log("VOICE EVENT:", {
      user: newState.member?.user?.username,
      old: oldState.channelId,
      new: newState.channelId,
    });

    // ❌ กัน bot
    if (newState.member?.user?.bot) return;

    // 🟢 เข้า voice
    if (!oldState.channelId && newState.channelId) {
      console.log("🔥 JOIN");

      await saveJoinSession(userId, guildId, Date.now());
      await sendJoinLog(client, CONFIG, newState);
    }

    // 🔴 ออก voice (อาจเป็นออกเอง หรือถูกเตะ)
    else if (oldState.channelId && !newState.channelId) {
      console.log("🔴 LEAVE");

      const durationSeconds = await saveLeaveSession(userId, Date.now());

      const kickEntry = CONFIG.LOG_VOICE_KICK_CHANNEL_ID
        ? await findVoiceKickAuditEntry(oldState.guild)
        : null;

      if (kickEntry) {
        console.log("🔊 VOICE KICK");
        await sendVoiceKickLog(client, CONFIG, oldState, kickEntry);
      } else {
        await sendLeaveLog(client, CONFIG, oldState, durationSeconds);
      }
    }

    // 🔁 ย้ายห้อง
    else if (
      oldState.channelId &&
      newState.channelId &&
      oldState.channelId !== newState.channelId
    ) {
      console.log("🔁 MOVE");

      await saveLeaveSession(userId, Date.now());
      await saveJoinSession(userId, guildId, Date.now());
      await sendMoveLog(client, CONFIG, oldState, newState);
    }
  });
};

async function fetchLogChannel(client, channelId, label) {
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel) console.log(`⚠️ ${label} log channel not found`);
  return channel;
}

function channelLabel(channel) {
  return `🔊 **${channel?.name || "Unknown"}**`;
}

async function sendJoinLog(client, CONFIG, state) {
  const logChannel = await fetchLogChannel(
    client,
    CONFIG.LOG_JOIN_CHANNEL_ID,
    "Join",
  );
  if (!logChannel) return;

  const user = state.member?.user;

  const embed = createLogEmbed({
    guild: state.guild,
    user,
    member: state.member,
    color: LOG_COLORS.JOIN,
    title: "เข้าห้องเสียง",
  })
    .setDescription(`${mention(user)} เข้าห้อง ${channelLabel(state.channel)}`)
    .addFields(
      {
        name: "ในห้องตอนนี้",
        value: `${humanCount(state.channel)} คน`,
        inline: true,
      },
      { name: "เวลา", value: relativeTime(), inline: true },
    );

  await logChannel.send({
    content: `🔍 ${formatMemberName(state.member)}`,
    embeds: [embed],
  });
}

async function sendLeaveLog(client, CONFIG, state, durationSeconds) {
  const logChannel = await fetchLogChannel(
    client,
    CONFIG.LOG_CHANNEL_ID,
    "Leave",
  );
  if (!logChannel) return;

  const user = state.member?.user;

  const embed = createLogEmbed({
    guild: state.guild,
    user,
    member: state.member,
    color: LOG_COLORS.LEAVE,
    title: "ออกจากห้องเสียง",
  })
    .setDescription(`${mention(user)} ออกจาก ${channelLabel(state.channel)}`)
    .addFields(
      {
        name: "อยู่ในห้อง",
        // null = ไม่รู้ว่าเข้ามาตอนไหน
        value:
          durationSeconds == null
            ? "ไม่ทราบ"
            : formatDurationThai(durationSeconds),
        inline: true,
      },
      {
        name: "เหลือในห้อง",
        value: `${humanCount(state.channel)} คน`,
        inline: true,
      },
    );

  await logChannel.send({
    content: `🔍 ${formatMemberName(state.member)}`,
    embeds: [embed],
  });
}

async function sendMoveLog(client, CONFIG, oldState, newState) {
  const logChannel = await fetchLogChannel(
    client,
    CONFIG.LOG_MOVE_CHANNEL_ID,
    "Move",
  );
  if (!logChannel) return;

  const user = newState.member?.user;

  const embed = createLogEmbed({
    guild: newState.guild,
    user,
    member: newState.member,
    color: LOG_COLORS.MOVE,
    title: "ย้ายห้องเสียง",
  })
    .setDescription(
      `${mention(user)} ย้ายจาก ${channelLabel(oldState.channel)} → ${channelLabel(newState.channel)}`,
    )
    .addFields(
      {
        name: "ในห้องใหม่",
        value: `${humanCount(newState.channel)} คน`,
        inline: true,
      },
      { name: "เวลา", value: relativeTime(), inline: true },
    );

  await logChannel.send({
    content: `🔍 ${formatMemberName(newState.member)}`,
    embeds: [embed],
  });
}

async function sendVoiceKickLog(client, CONFIG, oldState, kickEntry) {
  const logChannel = await fetchLogChannel(
    client,
    CONFIG.LOG_VOICE_KICK_CHANNEL_ID,
    "Voice kick",
  );
  if (!logChannel) return;

  const user = oldState.member?.user;
  const executor = kickEntry.executor;

  const embed = createLogEmbed({
    guild: oldState.guild,
    user,
    member: oldState.member,
    color: LOG_COLORS.VOICE_KICK,
    title: "โดนเตะออกจากห้องเสียง",
  })
    .setDescription(
      `${mention(user)} ถูกเตะออกจาก ${channelLabel(oldState.channel)} โดย ${mention(executor)}`,
    )
    .addFields(
      { name: "เหตุผล", value: kickEntry.reason || "ไม่ระบุ", inline: true },
      { name: "เวลา", value: relativeTime(), inline: true },
    );

  await logChannel.send({
    content: `🔍 ${formatMemberName(oldState.member, "ไม่ทราบ")}`,
    embeds: [embed],
  });
}
