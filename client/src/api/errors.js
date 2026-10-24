const STATUS_MESSAGES = {
  401: "Your session has ended. Please sign in again.",
  403: "You don't have permission to do that. Contact the owner if you need access.",
  404: "We couldn't find that record. It may have been removed or is no longer available.",
  409: "This change conflicts with the current record. Refresh the page and try again.",
  422: "Please check the information and correct the highlighted fields.",
  429: "There are too many requests right now. Wait a moment and try again.",
};

const TECHNICAL_DETAILS = /\b(?:ER_[A-Z_]+|SQLSTATE|ValidationError|TypeError|ReferenceError|SyntaxError|ECONN[A-Z_]+|ETIMEDOUT|mysql|database|deadlock|lock wait timeout|unknown column|foreign key constraint)\b|\b(?:SELECT|INSERT|UPDATE|DELETE)\s+.+\s+FROM\b|stack trace| at [\w.$<>-]+\s*\(|node_modules|\.js:\d+:\d+|[A-Z]:\\[^\s]+|failed to load resource|request failed with status code|internal server error|unexpected token in json/i;

const KNOWN_MESSAGES = [
  [/insufficient stock|not enough stock|available quantity is/i, "There isn't enough stock in the selected warehouse. Check the available quantity or choose another warehouse."],
  [/payment (?:amount )?exceed(?:s|ed|ing)? .*balance|greater than the remaining balance/i, "The payment is greater than the remaining balance. Enter an amount that does not exceed the balance."],
  [/already exists|duplicate entry|record with this value already exists/i, "This record already exists. Check the details and try again."],
  [/permission|not authorized|unauthorized|forbidden/i, STATUS_MESSAGES[403]],
  [/not found|does not exist/i, STATUS_MESSAGES[404]],
];

function readMessage(payload) {
  if (typeof payload === "string") return payload;
  if (typeof payload?.message === "string") return payload.message;
  if (typeof payload?.error === "string") return payload.error;
  return "";
}

export function mapApiError({ status, payload, path = "", invalidResponse = false } = {}) {
  if (invalidResponse) {
    return "We couldn't read the system response. Refresh the page and try again.";
  }
  const serverMessage = readMessage(payload).trim();
  const code = String(payload?.code || "").toUpperCase();

  if (code === "INSUFFICIENT_STOCK") return KNOWN_MESSAGES[0][1];
  if (code === "PAYMENT_EXCEEDS_BALANCE") return KNOWN_MESSAGES[1][1];
  if (code === "DUPLICATE_RECORD") return KNOWN_MESSAGES[2][1];
  if (status === 401 && path === "/auth/login") {
    return "The username or password is incorrect. Check your details and try again.";
  }
  if (status >= 500) {
    return "We couldn't complete this action. Please try again. If the problem continues, contact the system administrator.";
  }

  if (serverMessage && !TECHNICAL_DETAILS.test(serverMessage)) {
    const normalized = serverMessage.toLowerCase();
    for (const [pattern, friendlyMessage] of KNOWN_MESSAGES) {
      if (pattern.test(normalized)) return friendlyMessage;
    }
    return serverMessage;
  }

  return STATUS_MESSAGES[status] || "We couldn't complete this action. Check the information and try again.";
}

export function getUserFriendlyError(error) {
  if (error?.name === "AbortError") return "This request was cancelled.";
  if (error?.status) return mapApiError({ status: error.status, payload: { message: error.message, code: error.code } });

  const message = typeof error === "string" ? error : error?.message;
  if (error instanceof TypeError || /network|fetch|connection/i.test(message || "")) {
    return "We couldn't connect to the system. Check your internet connection and try again.";
  }
  if (message && !TECHNICAL_DETAILS.test(message)) return message;
  return "We couldn't complete this action. Please try again. If the problem continues, contact the system administrator.";
}
