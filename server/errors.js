export class AppError extends Error {
  constructor(message, status = 422) {
    super(message);
    this.name = 'AppError';
    this.status = status;
  }
}
export function requireCondition(condition, message, status = 403) {
  if (!condition) throw new AppError(message, status);
}
