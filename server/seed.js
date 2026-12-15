import "dotenv/config";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import User from "./models/User.js";
import Food from "./models/Food.js";
import Category from "./models/Category.js";
import Table from "./models/Table.js";

const categories = ["Pizza", "Burgers", "Indian", "Chinese", "South Indian", "Drinks", "Desserts"];
const dishes = [
  ["Garden Margherita", "Pizza", "San Marzano tomato, creamy mozzarella, basil.", 349, "https://images.unsplash.com/photo-1579751626657-72bc17010498?auto=format&fit=crop&w=900&q=85", "BESTSELLER"],
  ["Truffle Smash Burger", "Burgers", "Double smashed patty, aged cheddar, truffle aioli.", 429, "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=900&q=85", "CHEF'S PICK"],
  ["Royal Veg Thali", "Indian", "Seasonal sabzi, dal makhani, rice, breads & pickle.", 389, "https://images.unsplash.com/photo-1546833999-b9f581a1996d?auto=format&fit=crop&w=900&q=85", "COMFORT FOOD"],
  ["Chilli Garlic Noodles", "Chinese", "Wok-tossed noodles, crisp vegetables, house chilli oil.", 299, "https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=900&q=85", ""],
  ["Masala Paper Dosa", "South Indian", "Golden, ghee-roasted dosa with spiced potato & chutneys.", 249, "https://images.unsplash.com/photo-1668236543090-82eba5ee5976?auto=format&fit=crop&w=900&q=85", "GUEST FAVOURITE"],
  ["Mint Lime Cooler", "Drinks", "Fresh lime, muddled mint, a little sparkle.", 149, "https://images.unsplash.com/photo-1513558161293-cdaf765edfd7?auto=format&fit=crop&w=900&q=85", "REFRESHING"],
  ["House Tiramisu", "Desserts", "Espresso-soaked sponge, mascarpone, cocoa dust.", 229, "https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?auto=format&fit=crop&w=900&q=85", "MADE IN-HOUSE"],
  ["Smoked Pepperoni Pizza", "Pizza", "Wood-fired crust, smoked pepperoni, mozzarella.", 449, "https://images.unsplash.com/photo-1628840042765-356cda07504e?auto=format&fit=crop&w=900&q=85", "NEW"],
];

try {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI must be configured.");
  await mongoose.connect(process.env.MONGODB_URI);
  const email = process.env.ADMIN_EMAIL?.toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password || password.length < 12) {
    throw new Error("Set ADMIN_EMAIL and an ADMIN_PASSWORD of at least 12 characters in .env.");
  }
  await User.updateOne(
    { email },
    { $setOnInsert: { name: process.env.ADMIN_NAME || "Hotel Admin", email, password: await bcrypt.hash(password, 12), role: "admin" } },
    { upsert: true },
  );
  await Category.bulkWrite(categories.map((name) => ({
    updateOne: { filter: { name }, update: { $setOnInsert: { name } }, upsert: true },
  })));
  if (await Table.countDocuments() === 0) {
    await Table.insertMany(Array.from({ length: 5 }, (_, index) => ({
      tableNumber: `T${index + 1}`,
      qrToken: randomBytes(32).toString("hex"),
    })));
  }
  if (process.env.KITCHEN_EMAIL && process.env.KITCHEN_PASSWORD) {
    if (process.env.KITCHEN_PASSWORD.length < 12) throw new Error("KITCHEN_PASSWORD must be at least 12 characters.");
    const kitchenEmail = process.env.KITCHEN_EMAIL.toLowerCase();
    await User.updateOne(
      { email: kitchenEmail },
      { $setOnInsert: { name: "Kitchen Team", email: kitchenEmail, password: await bcrypt.hash(process.env.KITCHEN_PASSWORD, 12), role: "kitchen" } },
      { upsert: true },
    );
  }
  const existing = await Food.countDocuments();
  if (!existing) {
    await Food.insertMany(dishes.map(([name, category, description, price, image, tag]) => ({
      name, category, description, price, image, tag, rating: 4.8, isAvailable: true,
    })));
  }
  console.log("Seed complete. Admin user, starter menu, categories and table QR identities are ready.");
} catch (error) {
  console.error("Seed failed:", error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
