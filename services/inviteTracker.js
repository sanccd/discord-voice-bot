// หาว่าสมาชิกใหม่เข้ามาด้วยลิงก์เชิญของใคร
//
// Discord ไม่ได้บอกตรงๆ ต้องจำยอดใช้ของทุกลิงก์ไว้ แล้วดูว่ายอดของลิงก์ไหนเพิ่มตอนมีคนเข้า
// ลิงก์ที่จำกัดจำนวนครั้งจะหายไปทันทีที่ใช้ครบ เลยต้องดูลิงก์ที่หายไปด้วย
// ถ้าไม่แน่ใจจะไม่เดา (เช่น เข้าพร้อมกันหลายคนด้วยคนละลิงก์)

const { sleep } = require("../utils/auditLog");

const RETRY_DELAYS_MS = [0, 1500]; // เผื่อยอดใช้อัปเดตช้ากว่า event
const SETTLE_MS = 15 * 1000; // รอให้เหตุการณ์ที่มาติดๆ กันจบก่อน แล้วค่อยจำยอดใหม่

// guildId -> Map(code -> ข้อมูลลิงก์)
const known = new Map();
// guildId -> Promise ล่าสุดในคิว กันหลายคนเข้าพร้อมกันแย่งกันอ่าน/เขียนยอด
const queues = new Map();
const settleTimers = new Map();
// ลิงก์ที่แจ้งไปแล้ว หรือมีอยู่ก่อนบอทเปิด (แยกจาก known เพราะ known อาจเห็นลิงก์ใหม่ก่อนที่ event จะมาถึง)
const announced = new Set();

async function fetchInvites(guild) {
  const invites = await guild.invites.fetch({ cache: false });
  return new Map(
    [...invites.values()].map((invite) => [
      invite.code,
      {
        code: invite.code,
        inviterId: invite.inviterId,
        channelId: invite.channelId,
        uses: invite.uses ?? 0,
        maxUses: invite.maxUses ?? 0, // 0 = ไม่จำกัด
        expiresAt: invite.expiresTimestamp ?? null,
        temporary: Boolean(invite.temporary),
      },
    ]),
  );
}

function enqueue(guildId, task) {
  const run = (queues.get(guildId) ?? Promise.resolve()).catch(() => {}).then(task);
  queues.set(guildId, run);
  return run;
}

async function refresh(guild) {
  try {
    known.set(guild.id, await fetchInvites(guild));
  } catch (error) {
    console.log(`⚠️ อ่านลิงก์เชิญของ ${guild.name} ไม่ได้: ${error.message}`);
  }
}

const initInvites = (guild) =>
  enqueue(guild.id, async () => {
    await refresh(guild);
    for (const code of known.get(guild.id)?.keys() ?? []) announced.add(code);
  });

function refreshSoon(guild) {
  clearTimeout(settleTimers.get(guild.id));
  settleTimers.set(
    guild.id,
    setTimeout(() => enqueue(guild.id, () => refresh(guild)), SETTLE_MS).unref(),
  );
}

// ลิงก์ที่น่าจะเพิ่งถูกใช้ เทียบยอดก่อนหน้ากับตอนนี้
function findUsedInvites(before, now) {
  const used = [];
  for (const [code, current] of now) {
    if (current.uses > (before.get(code)?.uses ?? 0)) used.push(current);
  }
  for (const [code, old] of before) {
    const usedUp =
      !now.has(code) &&
      old.maxUses > 0 &&
      old.uses === old.maxUses - 1 &&
      (!old.expiresAt || old.expiresAt > Date.now());
    if (usedUp) used.push({ ...old, uses: old.maxUses });
  }
  return used;
}

// คืน { invite, candidates, inviterTotal }
// invite = null ถ้าบอกไม่ได้, candidates = ลิงก์ที่เป็นไปได้เมื่อมีมากกว่า 1
function findJoinInvite(guild) {
  return enqueue(guild.id, async () => {
    const before = known.get(guild.id);
    const unknown = { invite: null, candidates: [], inviterTotal: null };
    if (!before) {
      await refresh(guild);
      return unknown;
    }

    let now;
    let used = [];
    for (const delay of RETRY_DELAYS_MS) {
      if (delay) await sleep(delay);
      now = await fetchInvites(guild);
      used = findUsedInvites(before, now);
      if (used.length) break;
    }
    refreshSoon(guild);

    if (used.length !== 1) {
      known.set(guild.id, now);
      return { ...unknown, candidates: used };
    }

    // นับไปทีละ 1 — ถ้ายอดเพิ่ม 2 แปลว่าคนถัดไปในคิวก็เข้าด้วยลิงก์เดียวกัน
    const [invite] = used;
    const counted = (before.get(invite.code)?.uses ?? 0) + 1;
    if (now.has(invite.code)) {
      now.set(invite.code, { ...now.get(invite.code), uses: counted });
    }
    known.set(guild.id, now);

    const others = [...now.values()].filter(
      (i) => i.inviterId === invite.inviterId && i.code !== invite.code,
    );
    return {
      invite: { ...invite, uses: counted },
      candidates: [],
      inviterTotal: others.reduce((sum, i) => sum + i.uses, counted),
    };
  });
}

// มีลิงก์ใหม่ → จำไว้ แล้วคืนข้อมูลลิงก์ (null ถ้าหาไม่เจอหรือเคยแจ้งไปแล้ว)
function registerInvite(guild, code) {
  return enqueue(guild.id, async () => {
    if (announced.has(code)) return null;
    const invite = (await fetchInvites(guild)).get(code);
    if (!invite) return null;
    announced.add(code);
    const before = known.get(guild.id) ?? new Map();
    if (!before.has(code)) {
      known.set(guild.id, new Map(before).set(code, { ...invite, uses: 0 }));
    }
    return invite;
  });
}

module.exports = { initInvites, refreshSoon, findJoinInvite, registerInvite };
