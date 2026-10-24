export function notFound(req, res) {
  res.status(404).json({
    code: "NOT_FOUND",
    message: "We couldn't find that record. It may have been removed or is no longer available.",
  });
}

export function errorHandler(error, req, res, next) {
  void next;
  if (process.env.NODE_ENV !== "production") {
    console.error(error);
  }

  if (error.code === "ER_DUP_ENTRY") {
    return res.status(409).json({
      code: "DUPLICATE_RECORD",
      message: "This record already exists. Check the details and try again.",
    });
  }

  if (error.code === "ER_NO_REFERENCED_ROW_2") {
    return res.status(400).json({
      code: "INVALID_REFERENCE",
      message: "A selected item is no longer available. Refresh the page and try again.",
    });
  }

  if (error.statusCode) {
    const status = Number.isInteger(error.statusCode) && error.statusCode >= 400 && error.statusCode <= 599
      ? error.statusCode
      : 400;
    const technicalDetails = /\b(?:ER_[A-Z_]+|SQLSTATE|ValidationError|TypeError|ReferenceError|SyntaxError|ECONN[A-Z_]+|mysql|database|deadlock|lock wait timeout|unknown column|foreign key constraint)\b|stack trace|node_modules|\.js:\d+:\d+|[A-Z]:\\[^\s]+|\b(?:SELECT|INSERT|UPDATE|DELETE)\s+.+\s+FROM\b/i;
    const message = status >= 500 || technicalDetails.test(error.message || "")
      ? "We couldn't complete this action. Please try again. If the problem continues, contact the system administrator."
      : error.message;
    return res.status(status).json({
      code: status >= 500 ? "INTERNAL_ERROR" : error.stockError ? "INSUFFICIENT_STOCK" : "REQUEST_NOT_COMPLETED",
      message,
    });
  }

  return res.status(500).json({
    code: "INTERNAL_ERROR",
    message: "We couldn't complete this action. Please try again. If the problem continues, contact the system administrator.",
  });
}
