import { ParseError } from '../errors.js';
import { PdnResult } from '../types.js';

export type PdnToken =
  | { readonly kind: 'TAG_OPEN'; readonly value: '['; readonly line: number; readonly column: number }
  | { readonly kind: 'TAG_CLOSE'; readonly value: ']'; readonly line: number; readonly column: number }
  | { readonly kind: 'STRING'; readonly value: string; readonly line: number; readonly column: number }
  | { readonly kind: 'COMMENT'; readonly value: string; readonly line: number; readonly column: number }
  | { readonly kind: 'MOVE_NUMBER'; readonly value: string; readonly line: number; readonly column: number }
  | { readonly kind: 'RESULT'; readonly value: PdnResult; readonly line: number; readonly column: number }
  | { readonly kind: 'WORD'; readonly value: string; readonly line: number; readonly column: number };

type CharClass =
  | 'space'
  | 'newline'
  | 'percent'
  | 'semicolon'
  | 'tag_open'
  | 'tag_close'
  | 'variation'
  | 'quote'
  | 'brace_open'
  | 'brace_close'
  | 'word';

function classifyChar(ch: string): CharClass {
  switch (ch) {
    case ' ':
    case '\t':
    case '\r':
      return 'space';
    case '\n':
      return 'newline';
    case '%':
      return 'percent';
    case ';':
      return 'semicolon';
    case '[':
      return 'tag_open';
    case ']':
      return 'tag_close';
    case '(':
    case ')':
      return 'variation';
    case '"':
      return 'quote';
    case '{':
      return 'brace_open';
    case '}':
      return 'brace_close';
    default:
      return 'word';
  }
}

export function isPdnResult(value: string): value is PdnResult {
  return (
    value === '1-0' ||
    value === '0-1' ||
    value === '1/2-1/2' ||
    value === '*'
  );
}

export function tokenizePdn(input: string): PdnToken[] {
  const tokens: PdnToken[] = [];
  let pos = input.startsWith('\uFEFF') ? 1 : 0;
  let line = 1;
  let column = 1;
  const len = input.length;

  while (pos < len) {
    const ch = input[pos];
    const kind = classifyChar(ch);

    switch (kind) {
      case 'space':
        pos++;
        column++;
        break;

      case 'newline':
        pos++;
        line++;
        column = 1;
        break;

      case 'percent':
        while (pos < len && input[pos] !== '\n') {
          pos++;
          column++;
        }
        break;

      case 'semicolon': {
        const startLine = line;
        const startCol = column;
        pos++;
        column++;
        let commentText = '';
        while (pos < len && input[pos] !== '\n') {
          commentText += input[pos];
          pos++;
          column++;
        }
        tokens.push({
          kind: 'COMMENT',
          value: commentText.trim(),
          line: startLine,
          column: startCol,
        });
        break;
      }

      case 'tag_open':
        tokens.push({ kind: 'TAG_OPEN', value: '[', line, column });
        pos++;
        column++;
        break;

      case 'tag_close':
        tokens.push({ kind: 'TAG_CLOSE', value: ']', line, column });
        pos++;
        column++;
        break;

      case 'variation':
        throw new ParseError(
          `Nested variations ('${ch}') are not supported in PDN`,
          line,
          column,
          input,
        );

      case 'brace_close':
        throw new ParseError(
          "Unexpected closing brace '}' outside of comment in PDN",
          line,
          column,
          input,
        );

      case 'quote': {
        const startLine = line;
        const startCol = column;
        pos++;
        column++;
        let strVal = '';
        let closed = false;

        while (pos < len) {
          const c = input[pos];
          if (c === '\\') {
            pos++;
            column++;
            if (pos >= len) {
              throw new ParseError(
                'Unterminated escape sequence in PDN string',
                startLine,
                startCol,
                input,
              );
            }
            strVal += input[pos];
            pos++;
            column++;
          } else if (c === '"') {
            pos++;
            column++;
            closed = true;
            break;
          } else if (c === '\n' || c === '\r') {
            throw new ParseError(
              'Unterminated string literal in PDN header',
              startLine,
              startCol,
              input,
            );
          } else {
            strVal += c;
            pos++;
            column++;
          }
        }

        if (!closed) {
          throw new ParseError(
            'Unterminated string literal in PDN',
            startLine,
            startCol,
            input,
          );
        }

        tokens.push({
          kind: 'STRING',
          value: strVal,
          line: startLine,
          column: startCol,
        });
        break;
      }

      case 'brace_open': {
        const startLine = line;
        const startCol = column;
        pos++;
        column++;
        let commentVal = '';
        let closed = false;

        while (pos < len) {
          const c = input[pos];
          if (c === '{') {
            throw new ParseError(
              'Nested comments are not allowed in PDN',
              line,
              column,
              input,
            );
          }
          if (c === '}') {
            pos++;
            column++;
            closed = true;
            break;
          }
          if (c === '\n') {
            commentVal += c;
            pos++;
            line++;
            column = 1;
          } else {
            commentVal += c;
            pos++;
            column++;
          }
        }

        if (!closed) {
          throw new ParseError(
            'Unterminated comment block in PDN',
            startLine,
            startCol,
            input,
          );
        }

        tokens.push({
          kind: 'COMMENT',
          value: commentVal.trim(),
          line: startLine,
          column: startCol,
        });
        break;
      }

      case 'word': {
        const startLine = line;
        const startCol = column;
        let word = '';

        while (pos < len && classifyChar(input[pos]) === 'word') {
          word += input[pos];
          pos++;
          column++;
        }

        if (isPdnResult(word)) {
          tokens.push({
            kind: 'RESULT',
            value: word,
            line: startLine,
            column: startCol,
          });
        } else if (/^\d+\.+$/.test(word)) {
          tokens.push({
            kind: 'MOVE_NUMBER',
            value: word,
            line: startLine,
            column: startCol,
          });
        } else {
          const attachedMoveMatch = /^(\d+\.+)(.+)$/.exec(word);
          if (attachedMoveMatch) {
            tokens.push({
              kind: 'MOVE_NUMBER',
              value: attachedMoveMatch[1],
              line: startLine,
              column: startCol,
            });
            const rest = attachedMoveMatch[2];
            const restCol = startCol + attachedMoveMatch[1].length;
            if (isPdnResult(rest)) {
              tokens.push({
                kind: 'RESULT',
                value: rest,
                line: startLine,
                column: restCol,
              });
            } else {
              tokens.push({
                kind: 'WORD',
                value: rest,
                line: startLine,
                column: restCol,
              });
            }
          } else {
            tokens.push({
              kind: 'WORD',
              value: word,
              line: startLine,
              column: startCol,
            });
          }
        }
        break;
      }

      default: {
        const exhaustiveCheck: never = kind;
        throw new ParseError(
          `Unexpected character class '${String(exhaustiveCheck)}' in PDN`,
          line,
          column,
          input,
        );
      }
    }
  }

  return tokens;
}
