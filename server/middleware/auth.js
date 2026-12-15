import jwt from "jsonwebtoken";
import User from "../models/User.js";
import Table from "../models/Table.js";

export async function requireAuth(req, res, next) {
  try {
    const [scheme, token] = (req.headers.authorization || "").split(" ");
    if (scheme !== "Bearer" || !token) return res.status(401).json({ message: "Please sign in to continue." });
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(payload.sub).select("name email role");
    if (!user) return res.status(401).json({ message: "This account is no longer available." });
    req.user = user;
    next();
  } catch (error) {
    if (error.name === "TokenExpiredError" || error.name === "JsonWebTokenError") {
      return res.status(401).json({ message: "Your session has expired. Please sign in again." });
    }
    next(error);
  }
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== "admin") return res.status(403).json({ message: "Admin access is required." });
  next();
}

export function requireKitchen(req, res, next) {
  if (!["admin", "kitchen"].includes(req.user?.role)) return res.status(403).json({ message: "Kitchen access is required." });
  next();
}

export async function requireTableSession(req, res, next) {
  try {
    const token = req.get("x-table-session");
    if (!token) return res.status(401).json({ message: "Scan an active table QR code to place an order." });
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    if (payload.type !== "table" || !payload.tableId) {
      return res.status(401).json({ message: "The table session is invalid. Scan the table QR code again." });
    }
    const table = await Table.findOne({ _id: payload.tableId, isActive: true });
    if (!table) return res.status(403).json({ message: "This table is inactive. Please contact restaurant staff." });
    req.table = table;
    next();
  } catch (error) {
    if (error.name === "TokenExpiredError" || error.name === "JsonWebTokenError") {
      return res.status(401).json({ message: "The table session has expired. Scan the table QR code again." });
    }
    next(error);
  }
}
