export class IllegalMoveError extends Error {
  constructor(message: string = 'Illegal move') {
    super(message);
    this.name = 'IllegalMoveError';
  }
}

export class InvalidPositionError extends Error {
  constructor(message: string = 'Invalid position') {
    super(message);
    this.name = 'InvalidPositionError';
  }
}

export class UnknownVariantError extends Error {
  constructor(variantId: string) {
    super(`Unsupported or unknown rules variant: ${variantId}`);
    this.name = 'UnknownVariantError';
  }
}
