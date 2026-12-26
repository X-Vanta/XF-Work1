export class ApiError extends Error {
  constructor(public code: string, message: string, public statusCode = 400) {
    super(message)
  }
}

export function check(condition: unknown, message: string, code = 'INVALID_INPUT'): asserts condition {
  if (!condition) throw new ApiError(code, message)
}
