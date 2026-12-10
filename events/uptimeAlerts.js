const { handleUptimeMessage } = require("../services/uptimeAlerts");

// เปลี่ยนข้อความของ UptimeRobot ใน #bot-status เป็นการ์ดของ Sentinel
module.exports = (client) => {
  client.on("messageCreate", handleUptimeMessage);
};
