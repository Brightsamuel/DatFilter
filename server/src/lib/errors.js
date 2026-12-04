/** An error caused by the request itself; the API answers it with HTTP 400. */
export class BadRequestError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BadRequestError';
    this.status = 400;
  }
}
