import mongoose from "mongoose";

const foodSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
  category: { type: String, required: true, trim: true, maxlength: 60 },
  description: { type: String, required: true, trim: true, maxlength: 500 },
  price: { type: Number, required: true, min: 1, max: 100000 },
  rating: { type: Number, default: 4.8, min: 0, max: 5 },
  image: { type: String, default: "" },
  tag: { type: String, default: "", maxlength: 40 },
  isAvailable: { type: Boolean, default: true },
}, { timestamps: true });

foodSchema.index({ category: 1, isAvailable: 1 });

export default mongoose.model("Food", foodSchema);
