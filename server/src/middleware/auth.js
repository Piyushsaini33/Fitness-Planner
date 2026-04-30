const jwt = require("jsonwebtoken");
const User = require("../models/User");
const getJwtSecret = require("../config/jwt");

async function protect(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;

  if (!token) {
    return res.status(401).json({ error: "Authentication required" });
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    const user = await User.findById(decoded.id).select("_id name email profile");

    if (!user) {
      return res.status(401).json({ error: "User no longer exists" });
    }

    req.user = user;
    next();
  } catch (_error) {
    res.status(401).json({ error: "Invalid or expired token" });
  }
}

module.exports = protect;
