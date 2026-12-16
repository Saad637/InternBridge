// An error that knows which HTTP status to send. Throw it anywhere; the
// error handler turns it into { error: { code, message, details } }.
class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static badRequest(message = 'Invalid request.', details) {
    return new ApiError(400, 'BAD_REQUEST', message, details);
  }

  static unauthorized(message = 'Please log in.') {
    return new ApiError(401, 'UNAUTHENTICATED', message);
  }

  static forbidden(message = 'You do not have permission to do this.', code = 'FORBIDDEN') {
    return new ApiError(403, code, message);
  }

  static notFound(message = 'Not found.') {
    return new ApiError(404, 'NOT_FOUND', message);
  }

  // 410 Gone: the thing existed but is no longer usable (an expired or used site link).
  static gone(message = 'This link is no longer valid.') {
    return new ApiError(410, 'GONE', message);
  }

  static conflict(message = 'This already exists.', code = 'CONFLICT') {
    return new ApiError(409, code, message);
  }
}

module.exports = ApiError;
