const SENSITIVE_KEYS = new Set([
  "password",
  "oldPassword",
  "newPassword",
  "confirmPassword",
  "confirm_password",
  "token",
  "accessToken",
  "refreshToken",
  "idToken",
  "credential",
  "secret",
]);

export const sanitizePayload = (payload) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return payload;
  }
  const safe = {};
  for (const [key, value] of Object.entries(payload)) {
    safe[key] = SENSITIVE_KEYS.has(key) ? "[REDACTED]" : value;
  }
  return safe;
};

export const errorHandler = (err, req, res, next) => {
  const statusCode = err.statusCode || 500;
  const message = err.message || "Internal server error";
  const isProduction = process.env.NODE_ENV === "production";
  const timestamp = new Date().toISOString();

  if (res.locals) {
    res.locals.errorLogged = true;
  }

  const meta = {
    timestamp,
    statusCode,
    method: req.method,
    url: req.originalUrl,
    userId: req.user?.id || null,
    ip: req.ip,
    errorName: err.name,
    message,
  };

  if (req.query && Object.keys(req.query).length > 0) {
    meta.query = req.query;
  }
  if (req.body && Object.keys(req.body).length > 0) {
    meta.body = sanitizePayload(req.body);
  }

  console.error(`[API ERROR] ${statusCode} ${req.method} ${req.originalUrl} | ${message}`, JSON.stringify(meta));

  // Chi tiết lỗi từ Sequelize Database (luôn ghi vào server log để debug)
  if (err.name && err.name.includes("Sequelize")) {
    console.error(`[DB ERROR] type=${err.name} code=${err.original?.code || err.original?.errno || "N/A"} sqlMessage=${err.original?.sqlMessage || err.original?.message || "N/A"}`);
    if (err.sql) {
      console.error(`[DB SQL] ${err.sql}`);
    }
    if (err.errors && Array.isArray(err.errors)) {
      err.errors.forEach((e) => {
        console.error(`[DB VALIDATION] ${e.path}: ${e.message}`);
      });
    }
  }

  // Luôn ghi stack trace ra server log (docker logs), chỉ ẩn khỏi HTTP response ở production
  if (err.stack) {
    console.error(err.stack);
  }

  res.status(statusCode).json({
    message: isProduction && statusCode >= 500 ? "Đã có lỗi xảy ra trên hệ thống." : message,
    errorType: !isProduction ? err.name : undefined,
    sqlMessage: !isProduction && err.original ? (err.original.sqlMessage || err.original.message) : undefined,
    failedSql: !isProduction && err.sql ? err.sql : undefined,
    stack: !isProduction ? err.stack : undefined,
  });
};
