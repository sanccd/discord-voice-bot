// ระยะเวลาแบบภาษาไทย เช่น "2 วัน 1 ชม. 24 นาที 5 วินาที"
function formatDurationThai(seconds) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;

  const parts = [];
  if (days > 0) parts.push(`${days} วัน`);
  if (hours > 0) parts.push(`${hours} ชม.`);
  if (minutes > 0) parts.push(`${minutes} นาที`);
  if (secs > 0 || parts.length === 0) parts.push(`${secs} วินาที`);
  return parts.join(" ");
}

// "ชื่อเล่น (username)" ถ้าชื่อเล่นต่างจาก username, ไม่งั้นใช้ username อย่างเดียว
function formatMemberName(member, fallback = "Unknown") {
  const nickname = member?.displayName;
  const usernameRaw = member?.user?.username;

  return nickname && nickname !== usernameRaw
    ? `${nickname} (${usernameRaw})`
    : usernameRaw || fallback;
}

module.exports = { formatDurationThai, formatMemberName };
