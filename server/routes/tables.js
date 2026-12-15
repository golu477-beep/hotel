import { Router } from "express";
import jwt from "jsonwebtoken";
import Table from "../models/Table.js";
import { asyncHandler } from "../utils/validate.js";

const router = Router();

router.get("/resolve/:qrToken", asyncHandler(async (req, res) => {
  const table = await Table.findOne({ qrToken: req.params.qrToken, isActive: true }).select("+qrToken");
  if (!table) return res.status(404).json({ message: "This table QR code is invalid or inactive. Please ask restaurant staff for help." });
  const sessionToken = jwt.sign(
    { type: "table", tableId: table._id.toString() },
    process.env.JWT_SECRET,
    { expiresIn: "12h" },
  );
  res.set("Cache-Control", "no-store");
  res.json({ table: { id: table._id, tableNumber: table.tableNumber }, sessionToken });
}));

export default router;
