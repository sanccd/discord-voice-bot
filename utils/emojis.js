// ไอคอน 3D / ไอคอนแรงก์ ที่อัปโหลดเป็น Application Emoji ของบอท (scripts/upload-emojis.js)
// ใช้ได้ทุกเซิร์ฟที่บอทอยู่ ไม่ต้องมี Nitro — ถ้าหาไม่เจอจะใช้ emoji ปกติแทน

const emojiCache = new Map(); // name -> "<:name:id>"

async function loadEmojis(client) {
  if (emojiCache.size) return;
  try {
    const emojis = await client.application.emojis.fetch();
    for (const e of emojis.values()) {
      // ตัวที่ขยับได้ต้องขึ้นต้นด้วย <a: ไม่งั้น Discord แสดงเป็นภาพนิ่ง
      emojiCache.set(e.name, `<${e.animated ? "a" : ""}:${e.name}:${e.id}>`);
    }
  } catch (error) {
    console.log("⚠️ โหลดไอคอนของบอทไม่ได้ ใช้ emoji ปกติแทน:", error.message);
  }
}

// ไอคอนของบอท ถ้าไม่มีใช้ emoji ปกติแทน
const E = (name, fallback = "") => emojiCache.get(name) ?? fallback;

module.exports = { loadEmojis, E };
