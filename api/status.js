// GET /api/status -> how many runs are left today
const { status, fail } = require("./_lib");

module.exports = async (req, res) => {
  try { res.setHeader("Cache-Control", "no-store"); res.status(200).json(await status()); }
  catch (e) { fail(res, 500, "upstream_error", e.message); }
};
