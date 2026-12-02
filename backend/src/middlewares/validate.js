export function validateBody(schema) {
  return function validateMiddleware(req, _res, next) {
    try {
      req.body = schema.parse(req.body ?? {});
      return next();
    } catch (error) {
      return next(error);
    }
  };
}
