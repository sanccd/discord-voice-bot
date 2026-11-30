const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags,
} = require("discord.js");
const {
  isPokeOwner,
  isPokeAuthorized,
  addPokeUser,
  removePokeUser,
  getPokeUsers,
} = require("./pokePermissions");
const {
  LOG_COLORS,
  createLogEmbed,
  mention,
  relativeTime,
} = require("../utils/logEmbed");
const { E } = require("../utils/emojis");

const POKE_REPEAT_DELAY_MS = 1000;
const OWNER_COOLDOWN_MS = 1000;
const AUTHORIZED_COOLDOWN_MS = 5000;
const PENDING_POKE_TTL_MS = 5 * 60 * 1000;

const pokeCooldowns = new Map();
const pokeInFlight = new Set();
const pendingPokes = new Map();

function truncateEmbedField(value, maxLength = 1024) {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength - 3)}...`;
}

async function sendPokeLog({ interaction, target, messageText, count }) {
  const logChannelId = process.env.POKE_LOG_CHANNEL_ID?.trim();
  if (!logChannelId) return;

  try {
    const logChannel = await interaction.client.channels.fetch(logChannelId);
    if (!logChannel?.isTextBased() || typeof logChannel.send !== "function") {
      console.warn(`⚠️ Poke log channel is not text-based: ${logChannelId}`);
      return;
    }

    const embed = createLogEmbed({
      guild: interaction.guild,
      user: interaction.user,
      member: interaction.member,
      color: LOG_COLORS.POKE,
      title: "ส่ง Poke",
    })
      .setDescription(
        `${E("log_poke", "🔔")} ${mention(interaction.user)} สะกิด ${mention(target)} **×${count}**`,
      )
      .addFields(
        { name: "ข้อความ", value: truncateEmbedField(messageText) },
        { name: "เวลา", value: relativeTime(), inline: true },
      );

    await logChannel.send({
      content: `🔍 ${interaction.user.username} → ${target.username}`,
      embeds: [embed],
    });
  } catch (error) {
    console.error("⚠️ Cannot send Poke log:", error.message);
  }
}

function getPermission(interaction) {
  const isOwner = isPokeOwner(interaction.user.id);

  if (isOwner) {
    return { allowed: true, isOwner: true, cooldownMs: OWNER_COOLDOWN_MS };
  }

  if (isPokeAuthorized(interaction.user.id)) {
    return {
      allowed: true,
      isOwner: false,
      cooldownMs: AUTHORIZED_COOLDOWN_MS,
    };
  }

  return { allowed: false, isOwner: false, cooldownMs: 0 };
}

function permissionReply(interaction) {
  return interaction.reply({
    content: "❌ คุณไม่มีสิทธิ์ใช้ Poke",
    flags: MessageFlags.Ephemeral,
  });
}

function buildCountButtons(targetId, isOwner) {
  const counts = isOwner ? [1, 5, 10] : [1];
  return new ActionRowBuilder().addComponents(
    counts.map((count) =>
      new ButtonBuilder()
        .setCustomId(`poke:send:${targetId}:${count}`)
        .setLabel(`Poke x${count}`)
        .setEmoji("🔔")
        .setStyle(ButtonStyle.Primary),
    ),
  );
}

async function showPokeModal(interaction) {
  const permission = getPermission(interaction);
  if (!permission.allowed) return permissionReply(interaction);

  const target = interaction.targetUser;
  if (!target) {
    return interaction.reply({
      content: "❌ ไม่พบ User เป้าหมาย",
      flags: MessageFlags.Ephemeral,
    });
  }

  const modal = new ModalBuilder()
    .setCustomId(`poke:modal:${target.id}`)
    .setTitle(`🔔 Poke ${target.username}`.slice(0, 45));

  const messageInput = new TextInputBuilder()
    .setCustomId("message")
    .setLabel("Message")
    .setPlaceholder("กรอกข้อความที่จะส่ง (เว้นว่างได้)")
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(false)
    .setMaxLength(1000);

  modal.addComponents(new ActionRowBuilder().addComponents(messageInput));
  return interaction.showModal(modal);
}

async function handlePokeModal(interaction) {
  const permission = getPermission(interaction);
  if (!permission.allowed) return permissionReply(interaction);

  const [, , targetId] = interaction.customId.split(":");
  if (!/^\d{17,20}$/.test(targetId)) {
    return interaction.reply({
      content: "❌ Poke นี้ไม่ถูกต้อง",
      flags: MessageFlags.Ephemeral,
    });
  }

  const message = interaction.fields.getTextInputValue("message").trim();
  pendingPokes.set(`${interaction.user.id}:${targetId}`, {
    message,
    createdAt: Date.now(),
  });

  return interaction.reply({
    content: `🔔 เลือกจำนวน Poke ให้ <@${targetId}>`,
    components: [buildCountButtons(targetId, permission.isOwner)],
    flags: MessageFlags.Ephemeral,
  });
}

// กล่อง DM ที่คนโดน Poke ได้รับ
function buildPokeDmEmbed(interaction, messageText, index, count) {
  const sender = interaction.user;
  const senderName = interaction.member?.displayName || sender.globalName || sender.username;
  const guild = interaction.guild;

  const embed = new EmbedBuilder()
    .setColor(LOG_COLORS.POKE)
    .setAuthor({
      name: senderName !== sender.username ? `${senderName} · ${sender.username}` : sender.username,
      iconURL: sender.displayAvatarURL(),
    })
    .setTitle("🔔 มีคนสะกิดคุณ!")
    .setDescription(
      messageText === "ไม่มีข้อความ" ? "*ไม่มีข้อความ*" : `>>> ${messageText}`,
    )
    .setThumbnail(guild?.iconURL() ?? null)
    .setFooter({
      text: [guild?.name || "Poke", count > 1 ? `ครั้งที่ ${index}/${count}` : null]
        .filter(Boolean)
        .join(" · "),
      iconURL: guild?.iconURL() ?? undefined,
    })
    .setTimestamp();

  return embed;
}

function getRemainingCooldown(userId, cooldownMs) {
  const lastPokeAt = pokeCooldowns.get(userId);
  if (!lastPokeAt) return 0;
  return Math.max(0, cooldownMs - (Date.now() - lastPokeAt));
}

async function sendPoke(interaction, targetId, message, count) {
  const permission = getPermission(interaction);
  if (!permission.allowed) return permissionReply(interaction);

  if (!/^\d{17,20}$/.test(targetId) || ![1, 5, 10].includes(count)) {
    return interaction.reply({
      content: "❌ Poke นี้ไม่ถูกต้อง",
      flags: MessageFlags.Ephemeral,
    });
  }

  if (!permission.isOwner && count !== 1) {
    return interaction.reply({
      content: "❌ คุณสามารถใช้ Poke ได้แค่ x1",
      flags: MessageFlags.Ephemeral,
    });
  }

  const remainingCooldown = getRemainingCooldown(
    interaction.user.id,
    permission.cooldownMs,
  );
  if (remainingCooldown > 0) {
    return interaction.reply({
      content: `⏳ กรุณารอ ${Math.ceil(remainingCooldown / 1000)} วินาที`,
      flags: MessageFlags.Ephemeral,
    });
  }

  if (pokeInFlight.has(interaction.user.id)) {
    return interaction.reply({
      content: "⏳ Poke กำลังทำงานอยู่ กรุณารอสักครู่",
      flags: MessageFlags.Ephemeral,
    });
  }

  pokeInFlight.add(interaction.user.id);
  pokeCooldowns.set(interaction.user.id, Date.now());

  try {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const target = await interaction.client.users.fetch(targetId);
    const messageText = truncateEmbedField(message || "ไม่มีข้อความ");

    for (let index = 0; index < count; index++) {
      await target.send({
        embeds: [buildPokeDmEmbed(interaction, messageText, index + 1, count)],
      });

      if (index < count - 1) {
        await new Promise((resolve) =>
          setTimeout(resolve, POKE_REPEAT_DELAY_MS),
        );
      }
    }

    await sendPokeLog({
      interaction,
      target,
      messageText,
      count,
    });

    return interaction.editReply(
      `✅ ส่ง Poke ให้ ${target.username} แล้ว ×${count}`,
    );
  } catch (error) {
    console.error("⚠️ Error sending Poke DM:", error.message);
    return interaction
      .editReply("❌ ไม่สามารถส่ง Poke ให้ User คนนี้ได้")
      .catch((replyError) =>
        console.error(
          "⚠️ Cannot respond to Poke interaction:",
          replyError.message,
        ),
      );
  } finally {
    pokeInFlight.delete(interaction.user.id);
  }
}

async function handlePokeSend(interaction) {
  const permission = getPermission(interaction);
  if (!permission.allowed) return permissionReply(interaction);

  const [, , targetId, countText] = interaction.customId.split(":");
  const count = Number(countText);
  const pendingKey = `${interaction.user.id}:${targetId}`;
  const pending = pendingPokes.get(pendingKey);

  if (!pending || Date.now() - pending.createdAt > PENDING_POKE_TTL_MS) {
    pendingPokes.delete(pendingKey);
    return interaction.reply({
      content: "❌ Poke หมดอายุแล้ว กรุณาเปิด Poke ใหม่",
      flags: MessageFlags.Ephemeral,
    });
  }

  pendingPokes.delete(pendingKey);
  return sendPoke(interaction, targetId, pending.message, count);
}

async function handlePokeSlashCommand(interaction) {
  const permission = getPermission(interaction);
  if (!permission.allowed) return permissionReply(interaction);

  const target = interaction.options.getUser("user", true);
  const message = interaction.options.getString("message", true).trim();
  const count = interaction.options.getInteger("count", true);

  return sendPoke(interaction, target.id, message, count);
}

async function handlePokeInteraction(interaction) {
  if (interaction.isUserContextMenuCommand()) return showPokeModal(interaction);
  if (interaction.isModalSubmit()) return handlePokeModal(interaction);
  if (interaction.isButton()) return handlePokeSend(interaction);
}

async function handlePokeManagementCommand(interaction) {
  if (!isPokeOwner(interaction.user.id)) {
    return interaction.reply({
      content: "❌ เฉพาะ Poke Owner เท่านั้นที่จัดการ Access List ได้",
      flags: MessageFlags.Ephemeral,
    });
  }

  const subcommand = interaction.options.getSubcommand();

  if (subcommand === "send") {
    return handlePokeSlashCommand(interaction);
  }

  if (subcommand === "allow" || subcommand === "revoke") {
    const user = interaction.options.getUser("user", true);
    const changed =
      subcommand === "allow" ? addPokeUser(user.id) : removePokeUser(user.id);

    if (!changed) {
      return interaction.reply({
        content:
          subcommand === "allow"
            ? `⚠️ ${user} ได้รับสิทธิ์อยู่แล้ว`
            : `⚠️ ${user} ไม่มีสิทธิ์อยู่ใน Access List`,
        flags: MessageFlags.Ephemeral,
      });
    }

    return interaction.reply({
      content:
        subcommand === "allow"
          ? `✅ เพิ่ม ${user} เข้า Poke Access List แล้ว`
          : `✅ ลบ ${user} ออกจาก Poke Access List แล้ว`,
      flags: MessageFlags.Ephemeral,
    });
  }

  const users = getPokeUsers();
  if (users.length === 0) {
    return interaction.reply({
      content: "📋 Poke Access List ว่าง",
      flags: MessageFlags.Ephemeral,
    });
  }

  const header = `📋 Poke Access List (${users.length} คน)\n`;
  const lines = users.map(
    (userId, index) => `${index + 1}. <@${userId}> (${userId})`,
  );
  const chunks = [];
  let current = header;

  for (const line of lines) {
    if (current.length + line.length + 1 > 1900) {
      chunks.push(current);
      current = "";
    }
    current += `${line}\n`;
  }

  if (current) chunks.push(current);
  await interaction.reply({ content: chunks.shift(), flags: MessageFlags.Ephemeral });
  for (const chunk of chunks) {
    await interaction.followUp({ content: chunk, flags: MessageFlags.Ephemeral });
  }
}

module.exports = {
  handlePokeInteraction,
  handlePokeSlashCommand,
  handlePokeManagementCommand,
};
