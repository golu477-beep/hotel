import Food from "../models/Food.js";

export async function createPricedItems(lines) {
  const requested = new Map();
  for (const line of lines) requested.set(line.food, (requested.get(line.food) || 0) + line.quantity);
  if ([...requested.values()].some((quantity) => quantity > 50)) {
    const error = new Error("A maximum of 50 of each menu item can be ordered.");
    error.status = 400;
    throw error;
  }
  const foods = await Food.find({ _id: { $in: [...requested.keys()] }, isAvailable: true });
  if (foods.length !== requested.size) {
    const error = new Error("One or more selected dishes are no longer available.");
    error.status = 400;
    throw error;
  }
  const items = foods.map((food) => ({
    food: food._id,
    name: food.name,
    image: food.image,
    price: food.price,
    quantity: requested.get(food._id.toString()),
  }));
  return { items, subtotal: items.reduce((sum, item) => sum + item.price * item.quantity, 0) };
}
