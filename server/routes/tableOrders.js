import { Router } from "express";
import crypto from "node:crypto";
import Razorpay from "razorpay";
import { z } from "zod";
import Order from "../models/Order.js";
import Table from "../models/Table.js";
import { requireTableSession } from "../middleware/auth.js";
import { asyncHandler, parseBody } from "../utils/validate.js";
import { createPricedItems } from "../utils/createPricedItems.js";

const router = Router();
const tableOrderSchema = z.object({
  items: z.array(z.object({
    food: z.string().regex(/^[a-f\d]{24}$/i),
    quantity: z.coerce.number().int().min(1).max(50),
  })).min(1).max(30),
  customer: z.object({
    name: z.string().trim().min(2).max(80).optional(),
    mobile: z.string().trim().regex(/^[0-9+() -]{8,18}$/).optional().or(z.literal("")),
  }).optional().default({}),
  specialInstructions: z.string().trim().max(1000).optional().default(""),
  paymentMethod: z.enum(["cod", "razorpay"]),
});
const paymentSchema = z.object({
  razorpay_order_id: z.string().min(1).max(100),
  razorpay_payment_id: z.string().min(1).max(100),
  razorpay_signature: z.string().regex(/^[a-f\d]{64}$/i),
});

router.get("/", requireTableSession, asyncHandler(async (req, res) => {
  const orders = await Order.find({ source: "table", table: req.table._id })
    .sort({ createdAt: -1 }).limit(50).lean();
  res.json({ orders });
}));

router.post("/", requireTableSession, asyncHandler(async (req, res) => {
  const data = parseBody(tableOrderSchema, req.body);
  const { items, subtotal } = await createPricedItems(data.items);
  const orderData = {
    source: "table",
    table: req.table._id,
    tableNumber: req.table.tableNumber,
    customer: { name: data.customer.name || "Table guest", mobile: data.customer.mobile || "", email: "" },
    specialInstructions: data.specialInstructions,
    items,
    subtotal,
    deliveryFee: 0,
    total: subtotal,
    paymentMethod: data.paymentMethod,
  };
  let order;
  let payment;
  if (data.paymentMethod === "razorpay") {
    if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
      return res.status(503).json({ message: "Online payment is not configured. Please choose Cash at the table." });
    }
    const razorpay = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
    const paymentOrder = await razorpay.orders.create({
      amount: subtotal * 100,
      currency: "INR",
      receipt: `table_${Date.now()}`,
      notes: { tableId: req.table._id.toString(), tableNumber: req.table.tableNumber },
    });
    order = await Order.create({ ...orderData, razorpayOrderId: paymentOrder.id });
    payment = { keyId: process.env.RAZORPAY_KEY_ID, razorpayOrderId: paymentOrder.id, amount: paymentOrder.amount, currency: paymentOrder.currency };
  } else {
    order = await Order.create(orderData);
  }
  if (data.paymentMethod === "cod") {
    await Table.updateOne({ _id: req.table._id }, { $set: { status: "Occupied" } });
  }
  res.status(201).json({ order, ...(payment ? { payment } : {}) });
}));

router.get("/:id", requireTableSession, asyncHandler(async (req, res) => {
  const order = await Order.findOne({ _id: req.params.id, source: "table", table: req.table._id }).lean();
  if (!order) return res.status(404).json({ message: "Order not found for this table." });
  res.json({ order });
}));

router.post("/:id/verify-payment", requireTableSession, asyncHandler(async (req, res) => {
  const data = parseBody(paymentSchema, req.body);
  const order = await Order.findOne({ _id: req.params.id, source: "table", table: req.table._id });
  if (!order) return res.status(404).json({ message: "Order not found for this table." });
  if (order.paymentMethod !== "razorpay" || !order.razorpayOrderId || data.razorpay_order_id !== order.razorpayOrderId) {
    return res.status(400).json({ message: "Payment does not match this order." });
  }
  if (order.paymentStatus === "paid") return res.json({ order });
  if (!process.env.RAZORPAY_KEY_SECRET) return res.status(503).json({ message: "Payment verification is unavailable." });
  const expected = crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
    .update(`${order.razorpayOrderId}|${data.razorpay_payment_id}`)
    .digest("hex");
  const expectedBuffer = Buffer.from(expected, "hex");
  const receivedBuffer = Buffer.from(data.razorpay_signature, "hex");
  if (expectedBuffer.length !== receivedBuffer.length || !crypto.timingSafeEqual(expectedBuffer, receivedBuffer)) {
    return res.status(400).json({ message: "Payment signature is invalid. The order has not been confirmed." });
  }
  order.razorpayPaymentId = data.razorpay_payment_id;
  order.paymentStatus = "paid";
  order.status = "Confirmed";
  await order.save();
  await Table.updateOne({ _id: req.table._id }, { $set: { status: "Occupied" } });
  res.json({ order });
}));

export default router;
