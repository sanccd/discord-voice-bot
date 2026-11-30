// เช็กว่าบอทเคยโพสต์กล่องนี้ในห้องไปแล้วหรือยัง
//
// ใช้ตอนบอทเพิ่งเปิดแล้ว database ว่าง (Render ฟรีล้าง database ทุกครั้งที่ deploy/รีสตาร์ท)
// ข้อความในห้อง Discord ไม่หาย เลยใช้เป็นตัวจำแทนได้
//
// matcher(embed) => true ถ้าเป็นกล่องเดียวกัน
async function wasPostedInChannel(channel, matcher, limit = 20) {
  if (!channel?.messages) return false;
  try {
    const messages = await channel.messages.fetch({ limit });
    const botId = channel.client.user.id;
    return messages.some(
      (m) => m.author.id === botId && m.embeds.some((e) => matcher(e)),
    );
  } catch (error) {
    console.log("⚠️ อ่านประวัติห้องไม่ได้:", error.message);
    return false;
  }
}

// เทียบเวลาใน embed (Discord ส่งกลับมาเป็นรูปแบบต่างจากที่ส่งไป เลยเทียบเป็นตัวเลข)
function sameTimestamp(embed, ms) {
  return embed.timestamp != null && Date.parse(embed.timestamp) === ms;
}

module.exports = { wasPostedInChannel, sameTimestamp };
