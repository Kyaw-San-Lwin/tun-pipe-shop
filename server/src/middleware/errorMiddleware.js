export function notFound(req, res) {
  res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
}

export function errorHandler(error, req, res, next) {
  void next;
  if (process.env.NODE_ENV !== "production") {
    console.error(error);
  }

  if (error.code === "ER_DUP_ENTRY") {
    return res.status(409).json({ message: "A record with this value already exists." });
  }

  if (error.code === "ER_NO_REFERENCED_ROW_2") {
    return res.status(400).json({ message: "A referenced record does not exist." });
  }

  if (error.statusCode) {
    return res.status(error.statusCode).json({ message: error.message });
  }

  return res.status(500).json({ message: "An unexpected server error occurred." });
}
