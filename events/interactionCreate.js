const { MessageFlags } = require("discord.js");
const statsCommand = require("../commands/stats");
const userinfoCommand = require("../commands/userinfo");
const valCommand = require("../commands/val");
const {
  handlePokeInteraction,
  handlePokeSlashCommand,
  handlePokeManagementCommand,
} = require("../services/pokeService");
const { handleServerUnbanButton } = require("./serverModeration");

// slash command ทั่วไป: ชื่อ -> handler
const slashCommands = {
  [statsCommand.data.name]: statsCommand.execute,
  [userinfoCommand.data.name]: userinfoCommand.execute,
  [valCommand.data.name]: valCommand.execute,
};

// หาว่า interaction นี้เป็นของระบบไหน (คืน handler หรือ null)
function routeInteraction(interaction) {
  // 🔔 Poke: เมนูคลิกขวา / ฟอร์ม / ปุ่ม
  if (
    interaction.isUserContextMenuCommand() &&
    interaction.commandName === "🔔 Poke"
  ) {
    return handlePokeInteraction;
  }
  if (
    interaction.isModalSubmit() &&
    interaction.customId.startsWith("poke:modal:")
  ) {
    return handlePokeInteraction;
  }
  if (interaction.isButton() && interaction.customId.startsWith("poke:send:")) {
    return handlePokeInteraction;
  }

  // 🔓 ปุ่ม Unban ใน Ban log
  if (
    interaction.isButton() &&
    interaction.customId.startsWith("server_unban:")
  ) {
    return handleServerUnbanButton;
  }

  if (!interaction.isChatInputCommand()) return null;

  if (interaction.commandName === "poke") {
    return interaction.options.getSubcommand() === "send"
      ? handlePokeSlashCommand
      : handlePokeManagementCommand;
  }

  return slashCommands[interaction.commandName] ?? null;
}

// ชื่อไว้ใส่ใน log ตอนพัง เช่น "/val" หรือ "button poke:send:..."
function describe(interaction) {
  if (interaction.isChatInputCommand?.()) return `/${interaction.commandName}`;
  if (interaction.isContextMenuCommand?.()) return `menu ${interaction.commandName}`;
  return `${interaction.isButton?.() ? "button" : "interaction"} ${interaction.customId ?? ""}`;
}

// ตอบผู้ใช้ว่าเกิดข้อผิดพลาด (เห็นคนเดียว) แทนที่จะให้ขึ้น "This interaction failed"
async function replyWithError(interaction) {
  const content = "❌ เกิดข้อผิดพลาด ลองใหม่อีกครั้ง";
  try {
    if (interaction.deferred) {
      await interaction.editReply({ content, embeds: [], components: [] });
    } else if (interaction.replied) {
      await interaction.followUp({ content, flags: MessageFlags.Ephemeral });
    } else if (interaction.isRepliable()) {
      await interaction.reply({ content, flags: MessageFlags.Ephemeral });
    }
  } catch {
    // ตอบไม่ได้แล้ว (เช่น หมดเวลา 15 นาที) — มี log อยู่แล้ว
  }
}

// ตัวกระจาย interaction ไปยังระบบที่รับผิดชอบ + ดัก error ทุกคำสั่ง
module.exports = (client) => {
  client.on("interactionCreate", async (interaction) => {
    const handler = routeInteraction(interaction);
    if (!handler) return;

    try {
      await handler(interaction);
    } catch (error) {
      console.error(`❌ Error in ${describe(interaction)}:`, error);
      await replyWithError(interaction);
    }
  });
};
