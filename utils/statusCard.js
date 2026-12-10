const { EmbedBuilder } = require("discord.js");

// หน้าตาร่วมของการ์ดทุกใบใน #bot-status

// อังกฤษบรรทัดบน ไทยในวงเล็บบรรทัดล่าง
const bilingual = (en, th) => `${en}\n(${th})`;

function formatDurationEnglish(seconds) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return (
    [days && `${days}d`, hours && `${hours}h`, minutes && `${minutes}m`]
      .filter(Boolean)
      .join(" ") || `${seconds}s`
  );
}

function createStatusCard(client, { section, title, color, footer, at = Date.now() }) {
  return new EmbedBuilder()
    .setColor(color)
    .setAuthor({
      name: `SENTINEL  •  ${section}`,
      iconURL: client.user.displayAvatarURL(),
    })
    .setTitle(title)
    .setThumbnail(client.user.displayAvatarURL({ size: 256 }))
    .setFooter({ text: footer })
    .setTimestamp(at);
}

module.exports = { bilingual, formatDurationEnglish, createStatusCard };
