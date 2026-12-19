import { isHttpError } from '../utils/httpError.js';
import { logger } from '../utils/logger.js';
import { isProduction } from '../config/env.js';

export const notFoundHandler = (req, res) => {
  res.status(404).json({
    error: {
      message: `Route not found: ${req.method} ${req.originalUrl}`,
    },
  });
};

// Express error middleware must keep the 4-argument signature.
// eslint-disable-next-line no-unused-vars
export const errorHandler = (err, req, res, next) => {
  const status = isHttpError(err) ? err.status : 500;
  const message = status >= 500 && isProduction
    ? 'Internal server error'
    : err.message || 'Internal server error';

  if (status >= 500) {
    logger.error({ err, path: req.originalUrl, method: req.method }, 'Request failed');
  } else {
    logger.warn({ err: { message: err.message, status, details: err.details }, path: req.originalUrl }, 'Request error');
  }

  const payload = { error: { message } };
  if (isHttpError(err) && err.details) {
    payload.error.details = err.details;
  }

  res.status(status).json(payload);
};
