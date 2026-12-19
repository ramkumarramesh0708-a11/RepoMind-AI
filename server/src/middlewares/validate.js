import { ZodError } from 'zod';
import { HttpError } from '../utils/httpError.js';

const formatZodError = (error) =>
  error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));

export const validateBody = (schema) => (req, _res, next) => {
  try {
    req.body = schema.parse(req.body);
    next();
  } catch (error) {
    if (error instanceof ZodError) {
      next(new HttpError(400, 'Invalid request body', formatZodError(error)));
      return;
    }
    next(error);
  }
};
