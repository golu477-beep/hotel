import mongoose from "mongoose";

const tableSchema = new mongoose.Schema({
  tableNumber: { type: String, required: true, unique: true, trim: true, match: /^T[1-9]\d*$/ },
  qrToken: { type: String, required: true, unique: true, select: false },
  isActive: { type: Boolean, default: true },
  status: { type: String, enum: ["Available", "Occupied"], default: "Available" },
}, { timestamps: true });

export default mongoose.model("Table", tableSchema);
