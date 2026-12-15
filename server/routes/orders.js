import { Router } from "express";
import crypto from "node:crypto";
import Razorpay from "razorpay";
import { z } from "zod";
import Food from "../models/Food.js";
import Order from "../models/Order.js";
import { requireAuth } from "../middleware/auth.js";
import { asyncHandler, parseBody } from "../utils/validate.js";
import { createPricedItems } from "../utils/createPricedItems.js";

const router = Router();
const deliveryFee = 39;
const orderSchema = z.object({
  customer: z.object({
    name: z.string().trim().min(2).max(80),
    mobile: z.string().trim().regex(/^[0-9+() -]{8,18}$/),
    email: z.string().email().max(254).transform((value) => value.toLowerCase().trim()),
  }),
  address: z.string().trim().min(10).max(500),
  items: z.array(z.object({
    food: z.string().regex(/^[a-f\d]{24}$/i),
    quantity: z.coerce.number().int().min(1).max(50),
  })).min(1).max(30),
  paymentMethod: z.enum(["cod", "razorpay"]),
});
const paymentSchema = z.object({
  razorpay_order_id: z.string().min(1).max(100),
  razorpay_payment_id: z.string().min(1).max(100),
  razorpay_signature: z.string().regex(/^[a-f\d]{64}$/i),
});

router.post("/", requireAuth, asyncHandler(async (req, res) => {
  const data = parseBody(orderSchema, req.body);
  const { items, subtotal } = await createPricedItems(data.items);
  const total = subtotal + deliveryFee;
  const orderData = {
    user: req.user._id,
    customer: data.customer,
    address: data.address,
    items,
    subtotal,
    deliveryFee,
    total,
    paymentMethod: data.paymentMethod,
  };
  if (data.paymentMethod === "cod") {
    const order = await Order.create(orderData);
    return res.status(201).json({ order });
  }
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    return res.status(503).json({ message: "Online payment is not configured. Please choose Cash on Delivery." });
  }
  const razorpay = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
  const paymentOrder = await razorpay.orders.create({
    amount: total * 100,
    currency: "INR",
    receipt: `ss_${Date.now()}`,
    notes: { customerId: req.user._id.toString() },
  });
  const order = await Order.create({ ...orderData, razorpayOrderId: paymentOrder.id });
  res.status(201).json({
    order,
    payment: { keyId: process.env.RAZORPAY_KEY_ID, razorpayOrderId: paymentOrder.id, amount: paymentOrder.amount, currency: paymentOrder.currency },
  });
}));

router.get("/mine", requireAuth, asyncHandler(async (req, res) => {
  const orders = await Order.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(50).lean();
  res.json({ orders });
}));

router.post("/:id/verify-payment", requireAuth, asyncHandler(async (req, res) => {
  const data = parseBody(paymentSchema, req.body);
  const order = await Order.findOne({ _id: req.params.id, user: req.user._id });
  if (!order) return res.status(404).json({ message: "Order not found." });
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
  res.json({ order });
}));

export default router;
