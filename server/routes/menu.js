import { Router } from "express";
import { z } from "zod";
import Food from "../models/Food.js";
import Category from "../models/Category.js";
import { requireAdmin, requireAuth } from "../middleware/auth.js";
import { asyncHandler, parseBody } from "../utils/validate.js";

const router = Router();
const foodSchema = z.object({
  name: z.string().trim().min(2).max(100),
  category: z.string().trim().min(2).max(60),
  description: z.string().trim().min(2).max(500),
  price: z.coerce.number().int().min(1).max(100000),
  rating: z.coerce.number().min(0).max(5).optional(),
  image: z.string().max(1000).optional().default(""),
  tag: z.string().max(40).optional().default(""),
  isAvailable: z.boolean().optional().default(true),
});

router.get("/", asyncHandler(async (req, res) => {
  const [items, categories] = await Promise.all([
    Food.find({ isAvailable: true }).sort({ createdAt: -1 }).lean(),
    Category.find().sort({ name: 1 }).lean(),
  ]);
  res.json({ items, categories });
}));

router.post("/", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const data = parseBody(foodSchema, req.body);
  const item = await Food.create(data);
  res.status(201).json({ item });
}));

router.patch("/:id", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const data = parseBody(foodSchema.partial(), req.body);
  const item = await Food.findByIdAndUpdate(req.params.id, data, { new: true, runValidators: true });
  if (!item) return res.status(404).json({ message: "Menu item not found." });
  res.json({ item });
}));

router.delete("/:id", requireAuth, requireAdmin, asyncHandler(async (req, res) => {
  const item = await Food.findByIdAndDelete(req.params.id);
  if (!item) return res.status(404).json({ message: "Menu item not found." });
  res.json({ message: "Menu item deleted." });
}));

export default router;
