export function notFound(req, res) {
  res.status(404).json({ message: `Route not found: ${req.method} ${req.path}` });
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error.name === "ValidationError") {
    return res.status(400).json({ message: Object.values(error.errors).map((entry) => entry.message).join(", ") });
  }
  if (error.code === 11000) return res.status(409).json({ message: "A record with that value already exists." });
  if (error.name === "CastError") return res.status(400).json({ message: "The requested record is invalid." });
  if (error.name === "MulterError") return res.status(400).json({ message: error.message });
  console.error(error);
  res.status(error.status || 500).json({ message: error.status ? error.message : "Something went wrong on our end." });
}
