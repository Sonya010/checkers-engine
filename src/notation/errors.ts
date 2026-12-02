export class ParseError extends Error {
  readonly line?: number;
  readonly column?: number;
  readonly input: string;

  constructor(
    message: string,
    line?: number,
    column?: number,
    input: string = '',
  ) {
    const location =
      line !== undefined && column !== undefined
        ? ` (at line ${line}, column ${column})`
        : '';
    super(`${message}${location}`);
    this.name = 'ParseError';
    this.line = line;
    this.column = column;
    this.input = input;
  }
}
