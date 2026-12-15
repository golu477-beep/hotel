import { Router } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { z } from "zod";
import Category from "../models/Category.js";
import Food from "../models/Food.js";
import Order from "../models/Order.js";
import User from "../models/User.js";
import Table from "../models/Table.js";
import { requireAdmin, requireAuth } from "../middleware/auth.js";
import { asyncHandler, parseBody } from "../utils/validate.js";

const router = Router();
const uploadDirectory = path.resolve("server/uploads");
fs.mkdirSync(uploadDirectory, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDirectory,
    filename: (req, file, callback) => callback(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, callback) => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)) {
      const error = new Error("Please upload a JPEG, PNG or WebP image.");
      error.status = 400;
      return callback(error);
    }
    callback(null, true);
  },
});

router.use(requireAuth, requireAdmin);

router.get("/dashboard", asyncHandler(async (req, res) => {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const settledOrderFilter = { $or: [{ paymentStatus: "paid" }, { status: "Delivered", paymentMethod: "cod" }, { status: "Served", paymentMethod: "cod" }] };
  const [todayOrders, todaySales, customerCount, menuCount, tableCount, totalOrders, totalSales, daily, weekly, monthly] = await Promise.all([
    Order.countDocuments({ createdAt: { $gte: startOfDay } }),
    Order.aggregate([
      { $match: { createdAt: { $gte: startOfDay }, $or: [{ paymentStatus: "paid" }, { status: "Delivered", paymentMethod: "cod" }] } },
      { $group: { _id: null, total: { $sum: "$total" } } },
    ]),
    User.countDocuments({ role: "customer" }),
    Food.countDocuments(),
    Table.countDocuments({ isActive: true }),
    Order.countDocuments(),
    Order.aggregate([
      { $match: settledOrderFilter },
      { $group: { _id: null, total: { $sum: "$total" } } },
    ]),
    salesSeries(7, "%Y-%m-%d", 24 * 60 * 60 * 1000),
    salesSeries(8, "%G-W%V", 7 * 24 * 60 * 60 * 1000),
    salesByMonth(),
  ]);
  res.json({
    todayOrders,
    todayRevenue: todaySales[0]?.total || 0,
    totalOrders,
    totalRevenue: totalSales[0]?.total || 0,
    customerCount,
    menuCount,
    tableCount,
    reports: { daily, weekly, monthly },
  });
}));

async function salesSeries(count, dateFormat, step) {
  const start = new Date(Date.now() - count * step);
  const values = await Order.aggregate([
    { $match: { createdAt: { $gte: start }, $or: [{ paymentStatus: "paid" }, { status: "Delivered", paymentMethod: "cod" }] } },
    { $group: {
      _id: { $dateToString: { format: dateFormat, date: "$createdAt", timezone: "Asia/Kolkata" } },
      revenue: { $sum: "$total" },
      orders: { $sum: 1 },
    } },
    { $sort: { _id: 1 } },
  ]);
  return values;
}

async function salesByMonth() {
  return Order.aggregate([
    { $match: { createdAt: { $gte: new Date(Date.now() - 365 * 24 * 60 * 60 * 1000) }, $or: [{ paymentStatus: "paid" }, { status: "Delivered", paymentMethod: "cod" }] } },
    { $group: {
      _id: { $dateToString: { format: "%Y-%m", date: "$createdAt", timezone: "Asia/Kolkata" } },
      revenue: { $sum: "$total" },
      orders: { $sum: 1 },
    } },
    { $sort: { _id: 1 } },
  ]);
}

router.get("/reports", asyncHandler(async (req, res) => {
  const period = z.enum(["day", "week", "month"]).safeParse(req.query.period);
  if (!period.success) return res.status(400).json({ message: "Choose day, week or month." });
  const reports = await salesSeries(
    period.data === "day" ? 7 : period.data === "week" ? 8 : 12,
    period.data === "day" ? "%Y-%m-%d" : period.data === "week" ? "%G-W%V" : "%Y-%m",
    period.data === "day" ? 24 * 60 * 60 * 1000 : period.data === "week" ? 7 * 24 * 60 * 60 * 1000 : 30 * 24 * 60 * 60 * 1000,
  );
  res.json({ period: period.data, reports });
}));

router.get("/orders", asyncHandler(async (req, res) => {
  const orders = await Order.find().sort({ createdAt: -1 }).limit(100).lean();
  res.json({ orders });
}));

router.patch("/orders/:id/status", asyncHandler(async (req, res) => {
  const data = parseBody(z.object({
    status: z.enum(["Pending", "Confirmed", "Preparing", "Ready", "Served", "Out for Delivery", "Delivered", "Rejected"]),
  }), req.body);
  const order = await Order.findById(req.params.id);
  if (!order) return res.status(404).json({ message: "Order not found." });
  if (order.paymentMethod === "razorpay" && order.paymentStatus !== "paid" && data.status !== "Rejected") {
    return res.status(409).json({ message: "This order cannot be advanced until its Razorpay payment is verified." });
  }
  const allowed = order.source === "table" ? {
    Pending: ["Confirmed", "Rejected"],
    Confirmed: ["Preparing", "Rejected"],
    Preparing: ["Ready"],
    Ready: ["Served"],
    Served: [],
    Rejected: [],
  } : {
    Pending: ["Confirmed", "Rejected"],
    Confirmed: ["Preparing", "Rejected"],
    Preparing: ["Out for Delivery"],
    "Out for Delivery": ["Delivered"],
    Delivered: [],
    Rejected: [],
  };
  if (order.status !== data.status && !allowed[order.status].includes(data.status)) {
    return res.status(409).json({ message: `An order cannot move from ${order.status} to ${data.status}.` });
  }
  order.status = data.status;
  if (["Delivered", "Served"].includes(data.status) && order.paymentMethod === "cod") order.paymentStatus = "paid";
  await order.save();
  if (order.source === "table" && ["Served", "Rejected"].includes(data.status)) {
    const hasOpenOrders = await Order.exists({
      table: order.table,
      _id: { $ne: order._id },
      status: { $nin: ["Served", "Rejected"] },
    });
    if (!hasOpenOrders) await Table.updateOne({ _id: order.table }, { $set: { status: "Available" } });
  }
  res.json({ order });
}));

router.get("/customers", asyncHandler(async (req, res) => {
  const customers = await User.find({ role: "customer" }).select("name email createdAt").sort({ createdAt: -1 }).limit(200).lean();
  const customerIds = customers.map((customer) => customer._id);
  const orderSummaries = await Order.aggregate([
    { $match: { user: { $in: customerIds } } },
    { $sort: { createdAt: -1 } },
    { $group: {
      _id: "$user",
      orderCount: { $sum: 1 },
      totalSpent: { $sum: "$total" },
      lastOrderAt: { $first: "$createdAt" },
      lastMobile: { $first: "$customer.mobile" },
      lastAddress: { $first: "$address" },
    } },
  ]);
  const summaries = new Map(orderSummaries.map((summary) => [String(summary._id), summary]));
  res.json({
    customers: customers.map((customer) => ({
      ...customer,
      orderCount: summaries.get(String(customer._id))?.orderCount || 0,
      totalSpent: summaries.get(String(customer._id))?.totalSpent || 0,
      lastOrderAt: summaries.get(String(customer._id))?.lastOrderAt || null,
      mobile: summaries.get(String(customer._id))?.lastMobile || "",
      address: summaries.get(String(customer._id))?.lastAddress || "",
    })),
  });
}));

router.get("/customers/:id", asyncHandler(async (req, res) => {
  const customer = await User.findOne({ _id: req.params.id, role: "customer" }).select("name email createdAt").lean();
  if (!customer) return res.status(404).json({ message: "Customer not found." });
  const orders = await Order.find({ user: customer._id }).sort({ createdAt: -1 }).limit(100).lean();
  res.json({
    customer: {
      ...customer,
      mobile: orders[0]?.customer?.mobile || "",
      address: orders[0]?.address || "",
      orderCount: orders.length,
      totalSpent: orders.reduce((total, order) => total + order.total, 0),
    },
    orders,
  });
}));

router.post("/menu", asyncHandler(async (req, res) => {
  const data = parseBody(z.object({
    name: z.string().trim().min(2).max(100),
    category: z.string().trim().min(2).max(60),
    description: z.string().trim().min(2).max(500),
    price: z.coerce.number().int().min(1).max(100000),
    rating: z.coerce.number().min(0).max(5).optional(),
    image: z.string().max(1000).optional().default(""),
    tag: z.string().max(40).optional().default(""),
    isAvailable: z.boolean().optional().default(true),
  }), req.body);
  const item = await Food.create(data);
  res.status(201).json({ item });
}));

router.patch("/menu/:id", asyncHandler(async (req, res) => {
  const schema = z.object({
    name: z.string().trim().min(2).max(100).optional(),
    category: z.string().trim().min(2).max(60).optional(),
    description: z.string().trim().min(2).max(500).optional(),
    price: z.coerce.number().int().min(1).max(100000).optional(),
    image: z.string().max(1000).optional(),
    tag: z.string().max(40).optional(),
    isAvailable: z.boolean().optional(),
  });
  const data = parseBody(schema, req.body);
  const item = await Food.findByIdAndUpdate(req.params.id, data, { new: true, runValidators: true });
  if (!item) return res.status(404).json({ message: "Menu item not found." });
  res.json({ item });
}));

router.delete("/menu/:id", asyncHandler(async (req, res) => {
  const item = await Food.findByIdAndDelete(req.params.id);
  if (!item) return res.status(404).json({ message: "Menu item not found." });
  res.json({ message: "Menu item deleted." });
}));

router.post("/upload", upload.single("image"), (req, res) => {
  if (!req.file) return res.status(400).json({ message: "Choose an image to upload." });
  res.status(201).json({ image: `/uploads/${req.file.filename}` });
});

router.get("/categories", asyncHandler(async (req, res) => {
  const categories = await Category.find().sort({ name: 1 }).lean();
  res.json({ categories });
}));

router.post("/categories", asyncHandler(async (req, res) => {
  const { name } = parseBody(z.object({ name: z.string().trim().min(2).max(60) }), req.body);
  const category = await Category.create({ name });
  res.status(201).json({ category });
}));

router.delete("/categories/:id", asyncHandler(async (req, res) => {
  const category = await Category.findById(req.params.id);
  if (!category) return res.status(404).json({ message: "Category not found." });
  if (await Food.exists({ category: category.name })) {
    return res.status(409).json({ message: "Move or remove menu items in this category before deleting it." });
  }
  await category.deleteOne();
  res.json({ message: "Category deleted." });
}));

router.get("/tables", asyncHandler(async (req, res) => {
  const tables = await Table.find().select("+qrToken").sort({ tableNumber: 1 }).lean();
  res.json({ tables });
}));

router.post("/tables", asyncHandler(async (req, res) => {
  const existing = await Table.find().select("tableNumber").lean();
  const nextNumber = existing.reduce((max, table) => {
    const parsed = Number(table.tableNumber.slice(1));
    return Number.isInteger(parsed) ? Math.max(max, parsed) : max;
  }, 0) + 1;
  const table = await Table.create({
    tableNumber: `T${nextNumber}`,
    qrToken: crypto.randomBytes(32).toString("hex"),
  });
  res.status(201).json({ table });
}));

router.patch("/tables/:id", asyncHandler(async (req, res) => {
  const data = parseBody(z.object({
    tableNumber: z.string().regex(/^T[1-9]\d*$/).optional(),
    isActive: z.boolean().optional(),
    status: z.enum(["Available", "Occupied"]).optional(),
  }).refine((value) => Object.keys(value).length > 0, "Provide at least one table change."), req.body);
  const table = await Table.findByIdAndUpdate(req.params.id, data, { new: true, runValidators: true }).select("+qrToken");
  if (!table) return res.status(404).json({ message: "Table not found." });
  res.json({ table });
}));

router.get("/tables/:id/orders", asyncHandler(async (req, res) => {
  const table = await Table.findById(req.params.id);
  if (!table) return res.status(404).json({ message: "Table not found." });
  const orders = await Order.find({ table: table._id }).sort({ createdAt: -1 }).limit(200).lean();
  res.json({ table: { id: table._id, tableNumber: table.tableNumber }, orders });
}));

export default router;
