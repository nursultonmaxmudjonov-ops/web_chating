// Vercel serverless kirish nuqtasi.
// WebSocket (socket.io) Vercel da ishlamaydi, shu sababli chat REST + polling orqali ishlaydi.
const core = require("../lib/core");
module.exports = core.app;
