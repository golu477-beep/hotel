import { Router } from "express";
import { z } from "zod";
import Order from "../models/Order.js";
import Table from "../models/Table.js";
import { requireAuth, requireKitchen } from "../middleware/auth.js";
import { asyncHandler, parseBody } from "../utils/validate.js";

const router = Router();
router.use(requireAuth, requireKitchen);

router.get("/orders", asyncHandler(async (req, res) => {
  const orders = await Order.find({
    source: "table",
    status: { $nin: ["Served", "Rejected"] },
    $or: [{ paymentMethod: "cod" }, { paymentStatus: "paid" }],
  })
    .sort({ createdAt: 1 }).limit(200).lean();
  res.json({ orders });
}));

router.patch("/orders/:id/status", asyncHandler(async (req, res) => {
  const { status } = parseBody(z.object({ status: z.enum(["Confirmed", "Preparing", "Ready", "Served", "Rejected"]) }), req.body);
  const order = await Order.findOne({ _id: req.params.id, source: "table" });
  if (!order) return res.status(404).json({ message: "Table order not found." });
  if (order.paymentMethod === "razorpay" && order.paymentStatus !== "paid") {
    return res.status(409).json({ message: "This order cannot be prepared until its Razorpay payment is verified." });
  }
  const transitions = {
    Pending: ["Confirmed", "Rejected"],
    Confirmed: ["Preparing", "Rejected"],
    Preparing: ["Ready"],
    Ready: ["Served"],
    Served: [],
    Rejected: [],
  };
  if (!transitions[order.status]?.includes(status)) {
    return res.status(409).json({ message: `An order cannot move from ${order.status} to ${status}.` });
  }
  order.status = status;
  if (status === "Served" && order.paymentMethod === "cod") order.paymentStatus = "paid";
  await order.save();
  if (status === "Served" || status === "Rejected") {
    const hasOpenOrders = await Order.exists({
      table: order.table,
      _id: { $ne: order._id },
      status: { $nin: ["Served", "Rejected"] },
    });
    if (!hasOpenOrders) await Table.updateOne({ _id: order.table }, { $set: { status: "Available" } });
  }
  res.json({ order });
}));

export default router;
