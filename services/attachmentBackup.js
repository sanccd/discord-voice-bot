const fs = require("fs");
const os = require("os");
const path = require("path");
const { Readable } = require("stream");
const { pipeline } = require("stream/promises");

// สำรองไฟล์แนบไว้ชั่วคราวตอนมีคนส่ง เพื่อแนบลง log ถ้าข้อความถูกลบ
//
// ต้องเก็บตั้งแต่ตอนส่ง เพราะ Discord ลบไฟล์ทันทีที่ข้อความถูกลบ (ทดสอบแล้ว ได้ 404 ทันที)
// เก็บในโฟลเดอร์ชั่วคราวแบบจำกัดพื้นที่ เต็มแล้วทิ้งของเก่าสุดก่อน และหายเมื่อบอทรีสตาร์ท

const MB = 1024 * 1024;
const MAX_FILE_BYTES = 10 * MB; // ขนาดที่บอทอัปโหลดกลับได้ (เซิร์ฟไม่มี Boost)
const DOWNLOAD_TIMEOUT_MS = 60 * 1000;

function createAttachmentBackup({
  dir = path.join(os.tmpdir(), "sentinel-attachments"),
  maxTotalBytes = 200 * MB,
} = {}) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });

  // messageId -> { files, bytes, ready } เรียงจากเก่าไปใหม่
  const entries = new Map();
  let totalBytes = 0;

  function drop(messageId) {
    const entry = entries.get(messageId);
    if (!entry) return;
    entries.delete(messageId);
    totalBytes -= entry.bytes;
    removeFiles(entry);
  }

  async function removeFiles(entry) {
    await entry.ready; // รอโหลดให้จบก่อน ไม่งั้นไฟล์จะโผล่มาทีหลัง
    for (const file of entry.files) {
      await fs.promises.rm(file.path, { force: true }).catch(() => {});
    }
  }

  async function download(file) {
    try {
      const response = await fetch(file.url, {
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(file.path));
      file.saved = true;
    } catch (error) {
      console.log(`⚠️ สำรองไฟล์ ${file.name} ไม่ได้: ${error.message}`);
    }
  }

  // เรียกตอนมีข้อความใหม่
  function backup(message) {
    if (!message.attachments?.size || entries.has(message.id)) return;

    const files = [...message.attachments.values()].map((a, index) => ({
      name: a.name || `file-${index + 1}`,
      size: a.size,
      url: a.url,
      path: path.join(dir, `${message.id}-${index}`),
      tooBig: a.size > MAX_FILE_BYTES,
      saved: false,
    }));
    const wanted = files.filter((file) => !file.tooBig);
    const bytes = wanted.reduce((sum, file) => sum + file.size, 0);

    while (entries.size && totalBytes + bytes > maxTotalBytes) {
      drop(entries.keys().next().value);
    }
    totalBytes += bytes;
    entries.set(message.id, {
      files,
      bytes,
      ready: Promise.all(wanted.map(download)),
    });
  }

  // เรียกตอนข้อความถูกลบ → { files, release } (release = ลบไฟล์ชั่วคราวหลังอัปโหลดเสร็จ)
  async function take(messageId) {
    const entry = entries.get(messageId);
    if (!entry) return { files: [], release: () => {} };
    entries.delete(messageId); // เอาออกจากคิว จะได้ไม่โดนทิ้งระหว่างกำลังอัปโหลด
    await entry.ready;
    return {
      files: entry.files,
      release: () => {
        totalBytes -= entry.bytes;
        return removeFiles(entry);
      },
    };
  }

  return { backup, take, stats: () => ({ messages: entries.size, totalBytes }) };
}

module.exports = { createAttachmentBackup };
