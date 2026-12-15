import { Router } from "express";
import { z } from "zod";
import User from "../models/User.js";
import { requireAuth } from "../middleware/auth.js";
import { asyncHandler, parseBody, signToken } from "../utils/validate.js";

const router = Router();
const emailSchema = z.string().email().max(254).transform((value) => value.toLowerCase().trim());
const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: emailSchema,
  password: z.string().min(8).max(72),
});
const loginSchema = z.object({ email: emailSchema, password: z.string().min(1).max(72) });

router.post("/register", asyncHandler(async (req, res) => {
  const data = parseBody(registerSchema, req.body);
  const user = await User.create({ ...data, role: "customer" });
  res.status(201).json({ token: signToken(user), user: { _id: user._id, name: user.name, email: user.email, role: user.role } });
}));

router.post("/login", asyncHandler(async (req, res) => {
  const data = parseBody(loginSchema, req.body);
  const user = await User.findOne({ email: data.email }).select("+password");
  if (!user || !(await user.comparePassword(data.password))) {
    return res.status(401).json({ message: "Email or password is incorrect." });
  }
  res.json({ token: signToken(user), user: { _id: user._id, name: user.name, email: user.email, role: user.role } });
}));

router.get("/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});

export default router;
