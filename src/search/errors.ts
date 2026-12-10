export class NoLegalMoveError extends Error {
  constructor(message: string = 'No legal moves available') {
    super(message);
    this.name = 'NoLegalMoveError';
  }
}
