const { SlashCommandBuilder } = require("discord.js");
const {
  isValorantEnabled,
  buildRankEmbed,
  logApiError,
} = require("../services/valorantTracker");
const { isPokeOwner } = require("../services/pokePermissions");

// /val rank — ดูแรงก์ Valorant ปัจจุบันของบัญชีที่ตั้งไว้
const data = new SlashCommandBuilder()
  .setName("val")
  .setDescription("ข้อมูล Valorant")
  .addSubcommand((sub) =>
    sub.setName("rank").setDescription("ดูแรงก์ Valorant ตอนนี้"),
  );

async function execute(interaction) {
  // ใช้ได้เฉพาะเจ้าของบอท (ID เดียวกับ Poke Owner ใน .env)
  if (!isPokeOwner(interaction.user.id)) {
    return interaction.reply({
      content: "❌ คำสั่งนี้ใช้ได้เฉพาะเจ้าของบอท",
      ephemeral: true,
    });
  }

  if (!isValorantEnabled()) {
    return interaction.reply({
      content: "❌ ยังไม่ได้ตั้งค่า Valorant ใน .env",
      ephemeral: true,
    });
  }

  await interaction.deferReply();
  try {
    const embed = await buildRankEmbed(interaction.client);
    return interaction.editReply({ embeds: [embed] });
  } catch (error) {
    logApiError(error);
    return interaction.editReply("❌ ดึงข้อมูลแรงก์ไม่สำเร็จ ลองใหม่อีกครั้ง");
  }
}

module.exports = { data, execute };
