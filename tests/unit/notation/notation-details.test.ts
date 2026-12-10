import { describe, expect, it } from 'vitest';
import {
  formatSquare,
  getCoordinateFormat,
  parseSquareAlgebraic,
  parseSquareNumeric,
} from '../../../src/notation/coordinates.js';
import { ParseError } from '../../../src/notation/errors.js';
import { formatMove, parseMove } from '../../../src/notation/move-notation.js';
import {
  formatGameAsPdn,
  formatPdn,
  gameToPdn,
} from '../../../src/notation/pdn/formatter.js';
import {
  parsePdn,
  replayPdn,
  resolveRulesFromPdn,
} from '../../../src/notation/pdn/parser.js';
import { tokenizePdn } from '../../../src/notation/pdn/tokenizer.js';
import { BoardBuilder } from '../../../src/rules/board-builder.js';
import {
  IllegalMoveError,
  InvalidPositionError,
  UnknownVariantError,
} from '../../../src/rules/errors.js';
import { Game } from '../../../src/rules/game.js';
import { createInitialPosition } from '../../../src/rules/position.js';
import {
  englishRules,
  internationalRules,
  ukrainianRules,
} from '../../../src/rules/variants/index.js';
import { sq } from '../../helpers/sq.js';

describe('Error classes metadata and messages', () => {
  it('constructs rules errors with default and custom messages and accurate names', () => {
    const defIllegal = new IllegalMoveError();
    expect(defIllegal.name).toBe('IllegalMoveError');
    expect(defIllegal.message).toBe('Illegal move');

    const defInvalid = new InvalidPositionError();
    expect(defInvalid.name).toBe('InvalidPositionError');
    expect(defInvalid.message).toBe('Invalid position');

    const unknown = new UnknownVariantError('brazilian');
    expect(unknown.name).toBe('UnknownVariantError');
    expect(unknown.message).toBe(
      'Unsupported or unknown rules variant: brazilian',
    );
  });

  it('formats ParseError with optional line, column, and input', () => {
    const plain = new ParseError('Bad syntax');
    expect(plain.name).toBe('ParseError');
    expect(plain.message).toBe('Bad syntax');
    expect(plain.input).toBe('');
    expect(plain.line).toBeUndefined();
    expect(plain.column).toBeUndefined();

    expect(new ParseError('Bad syntax', 4).message).toBe('Bad syntax');
    expect(new ParseError('Bad syntax', undefined, 9).message).toBe('Bad syntax');

    const full = new ParseError('Bad syntax', 4, 9, 'raw');
    expect(full.message).toBe('Bad syntax (at line 4, column 9)');
    expect(full.input).toBe('raw');
    expect(full.line).toBe(4);
    expect(full.column).toBe(9);
  });
});

describe('Coordinates and move notation diagnostics', () => {
  it('returns the configured coordinate format for each variant', () => {
    expect(getCoordinateFormat(ukrainianRules)).toBe('algebraic');
    expect(getCoordinateFormat(englishRules)).toBe('numeric');
    expect(getCoordinateFormat(internationalRules)).toBe('numeric');
  });

  it('trims surrounding whitespace on standalone coordinate parsers and formats squares', () => {
    expect(parseSquareAlgebraic('  C3  ', 8)).toBe(sq('c3'));
    expect(parseSquareNumeric('  11  ', 8)).toBe(10);
    expect(formatSquare(sq('c3'), ukrainianRules)).toBe('c3');
  });

  it.each<[string, 8 | 10, RegExp]>([
    ['xc3', 8, /Invalid algebraic square coordinate 'xc3'/],
    ['c3x', 8, /Invalid algebraic square coordinate 'c3x'/],
    ['i1', 8, /Square 'i1' is outside 8x8 board/],
    ['a9', 8, /Square 'a9' is outside 8x8 board/],
    ['b1', 8, /Square 'b1' is a light square and not playable/],
  ])('rejects invalid algebraic coordinate %j on %dx%d board', (input, size, pattern) => {
    expect(() => parseSquareAlgebraic(input, size)).toThrow(ParseError);
    expect(() => parseSquareAlgebraic(input, size)).toThrow(pattern);
  });

  it.each<[string, 8 | 10, RegExp]>([
    ['11a', 8, /Invalid numeric square coordinate '11a'/],
    ['a11', 8, /Invalid numeric square coordinate 'a11'/],
    ['0', 8, /Square number 0 is out of range 1..32/],
    ['33', 8, /Square number 33 is out of range 1..32/],
    ['51', 10, /Square number 51 is out of range 1..50/],
  ])('rejects invalid numeric coordinate %j on %dx%d board', (input, size, pattern) => {
    expect(() => parseSquareNumeric(input, size)).toThrow(ParseError);
    expect(() => parseSquareNumeric(input, size)).toThrow(pattern);
  });

  it('trims outer whitespace on parseMove', () => {
    const start = createInitialPosition(ukrainianRules);
    expect(formatMove(parseMove('  c3-d4  ', start), ukrainianRules)).toBe(
      'c3-d4',
    );
  });

  it('distinguishes ambiguous shorthand capture from full explicit path in English rules', () => {
    const diamondPos = new BoardBuilder(englishRules)
      .turn('white')
      .whiteMan(parseSquareNumeric('26', 8))
      .blackMan(
        parseSquareNumeric('22', 8),
        parseSquareNumeric('23', 8),
        parseSquareNumeric('14', 8),
        parseSquareNumeric('15', 8),
      )
      .build();

    expect(() => parseMove('26x10', diamondPos)).toThrow(
      /Shorthand capture '26x10' is ambiguous \(2 possible paths\)/,
    );
    expect(formatMove(parseMove('26x17x10', diamondPos), englishRules)).toBe(
      '26x17x10',
    );
  });
});

describe('PDN tokenizer precision', () => {
  it('tokenizes directives, comments, attached move numbers, and exact line/column offsets', () => {
    const tokens = tokenizePdn(
      '% header directive\n; line comment\n[Event "A"]\t\r\n1.c3-d4 12...b6-a5 {  note  } *',
    );
    expect(tokens).toEqual([
      { kind: 'COMMENT', value: 'line comment', line: 2, column: 1 },
      { kind: 'TAG_OPEN', value: '[', line: 3, column: 1 },
      { kind: 'WORD', value: 'Event', line: 3, column: 2 },
      { kind: 'STRING', value: 'A', line: 3, column: 8 },
      { kind: 'TAG_CLOSE', value: ']', line: 3, column: 11 },
      { kind: 'MOVE_NUMBER', value: '1.', line: 4, column: 1 },
      { kind: 'WORD', value: 'c3-d4', line: 4, column: 3 },
      { kind: 'MOVE_NUMBER', value: '12...', line: 4, column: 9 },
      { kind: 'WORD', value: 'b6-a5', line: 4, column: 14 },
      { kind: 'COMMENT', value: 'note', line: 4, column: 20 },
      { kind: 'RESULT', value: '*', line: 4, column: 31 },
    ]);
  });

  it('handles EOF-terminated directive and semicolon comments', () => {
    expect(tokenizePdn('% trailing eof directive')).toEqual([]);
    expect(tokenizePdn('; trailing eof comment')).toEqual([
      { kind: 'COMMENT', value: 'trailing eof comment', line: 1, column: 1 },
    ]);
  });

  it.each<[string, string, RegExp, number, number]>([
    ['opening paren', '(c3-d4)', /Nested variations \('\('\) are not supported in PDN/, 1, 1],
    ['closing paren', 'c3-d4)', /Nested variations \('\)'\) are not supported in PDN/, 1, 6],
    ['stray closing brace', 'c3-d4 }', /Unexpected closing brace '\}' outside of comment in PDN/, 1, 7],
    ['unterminated escape', '[Event "abc\\', /Unterminated escape sequence in PDN string/, 1, 8],
    ['CR inside header string', '[Event "abc\r"]', /Unterminated string literal in PDN header/, 1, 8],
    ['unterminated string EOF', '[Event "abc', /Unterminated string literal in PDN/, 1, 8],
    ['nested brace comment', '{outer {inner}}', /Nested comments are not allowed in PDN/, 1, 8],
    ['unterminated brace comment', '{unterminated', /Unterminated comment block in PDN/, 1, 1],
    ['error column after leading spaces', '   )', /Nested variations \('\)'\)/, 1, 4],
    ['error column after escaped header string', '[Event "a\\"b"] )', /Nested variations \('\)'\)/, 1, 16],
    ['error column after brace comment on same line', '{note} )', /Nested variations \('\)'\)/, 1, 8],
    ['error column after word token', 'c3-d4 )', /Nested variations \('\)'\)/, 1, 7],
  ])('rejects malformed tokenizer input (%s) with exact message and location', (_label, input, pattern, line, column) => {
    expect(() => tokenizePdn(input)).toThrow(
      expect.objectContaining({
        name: 'ParseError',
        line,
        column,
      }),
    );
    expect(() => tokenizePdn(input)).toThrow(pattern);
  });
});

describe('PDN parser variant rules and replay', () => {
  it.each<[string, string, RegExp]>([
    ['empty whitespace', '   ', /Empty PDN input/],
    ['dangling open bracket', '[', /Expected header tag name after "\["/],
    ['string after open bracket', '["val"]', /Expected header tag name after "\["/],
    ['digit-leading tag name', '[1Bad "val"]', /Invalid PDN tag name '1Bad'/],
    ['symbol in tag name', '[Bad! "val"]', /Invalid PDN tag name 'Bad!'/],
    ['missing header value EOF', '[Event', /Expected quoted string value for tag 'Event'/],
    ['unquoted header value', '[Event bare]', /Expected quoted string value for tag 'Event'/],
    ['missing closing bracket EOF', '[Event "A"', /Expected closing "\]" for tag 'Event'/],
    ['extra token before closing bracket', '[Event "A" extra]', /Expected closing "\]" for tag 'Event'/],
    ['move number after result', '1. c3-d4 1-0 2.', /Unexpected move number '2\.' after game result/],
    ['duplicate result token', '1. c3-d4 1-0 0-1', /Duplicate game result token '0-1'/],
    ['open bracket in move section', '1. c3-d4 [Site "X"]', /Unexpected header token '\[' in move section/],
    ['close bracket in move section', '1. c3-d4 ]', /Unexpected header token '\]' in move section/],
    ['quoted string in move section', '1. c3-d4 "str"', /Unexpected header token 'str' in move section/],
    ['move after result', '1. c3-d4 1-0 b6-a5', /Unexpected move 'b6-a5' after game result '1-0'/],
  ])('rejects malformed PDN construct (%s) with exact message', (_label, input, pattern) => {
    expect(() => parsePdn(input)).toThrow(ParseError);
    expect(() => parsePdn(input)).toThrow(pattern);
  });

  it('defaults result to * when omitted and preserves leading headers after intro comments', () => {
    const noResultPdn = parsePdn('{intro} [Site "Kyiv"] 1. c3-d4 b6-a5');
    expect(noResultPdn.result).toBe('*');
    expect(noResultPdn.headers.Site).toBe('Kyiv');

    const replayedFromObj = replayPdn(noResultPdn, ukrainianRules);
    expect(replayedFromObj.steps).toHaveLength(2);
    expect(replayedFromObj.steps[0].plyIndex).toBe(1);
    expect(replayedFromObj.steps[1].plyIndex).toBe(2);
    expect(replayedFromObj.steps[0].moveText).toBe('c3-d4');
  });

  it.each<[string, string]>([
    ['[GameType " 25,W,8,8,A1,0 "] *', 'ukrainian'],
    ['[GameType "21,B,8,8,N1,0"] *', 'english'],
    ['[GameType "20,W,10,10,N1,0"] *', 'international'],
    ['1. c3-d4 *', 'ukrainian'],
    ['1. 11-15 *', 'english'],
    ['[Site "X"] *', 'ukrainian'],
  ])('resolves PDN variant from %j to %s', (input, expectedId) => {
    expect(resolveRulesFromPdn(parsePdn(input)).id).toBe(expectedId);
  });
});

describe('PDN formatter canonical output and validation', () => {
  it('writes standard headers in canonical order with escaping and comments', () => {
    const formatted = formatPdn({
      headers: {
        Custom: 'val',
        Rules: 'ukrainian',
        GameType: '25',
        Result: '*',
        Black: 'Bob "B"',
        White: 'Alice \\ A',
        Round: '1',
        Date: '2026.11.29',
        Site: 'Kyiv',
        Event: 'Cup',
      },
      moves: [
        { text: 'c3-d4', comment: '  opening  ' },
        { text: 'b6-a5', comment: '   ' },
        { text: 'd4-c5' },
        { text: 'd6:b4' },
      ],
      result: '*',
    });

    const lines = formatted.split('\n');
    expect(formatted.endsWith('\n')).toBe(true);
    expect(lines.slice(0, 11)).toEqual([
      '[Event "Cup"]',
      '[Site "Kyiv"]',
      '[Date "2026.11.29"]',
      '[Round "1"]',
      '[White "Alice \\\\ A"]',
      '[Black "Bob \\"B\\""]',
      '[Result "*"]',
      '[GameType "25"]',
      '[Rules "ukrainian"]',
      '[Custom "val"]',
      '',
    ]);
    expect(lines[11]).toBe('1. c3-d4 {opening} b6-a5 2. d4-c5 d6:b4 *');
  });

  it('omits blank header separator line when headers are empty and wraps long movetext within 80 chars', () => {
    expect(
      formatPdn({ headers: {}, moves: [{ text: 'c3-d4' }], result: '*' }),
    ).toBe('1. c3-d4 *\n');

    const manyMoves = Array.from({ length: 24 }, (_, idx) => ({
      text: idx % 2 === 0 ? 'c3-d4' : 'b6-a5',
    }));
    const wrapped = formatPdn({ headers: {}, moves: manyMoves, result: '*' });
    const wrappedLines = wrapped.trim().split('\n');
    expect(wrappedLines.length).toBeGreaterThanOrEqual(2);
    expect(wrappedLines.every((l) => l.length <= 80)).toBe(true);

    const exact80Moves = [
      { text: 'c3-d4', comment: 'a' },
      { text: 'b6-a5' },
      { text: 'd4-c5' },
      { text: 'd6:b4' },
      { text: 'a3:c5' },
      { text: 'a5-b4' },
      { text: 'c5-d6' },
      { text: 'b4-a3' },
      { text: 'd6-c7' },
      { text: 'a3-b2' },
    ];
    const exact80Text = formatPdn({ headers: {}, moves: exact80Moves, result: '*' });
    const exact80Lines = exact80Text.slice(0, -1).split('\n');
    expect(exact80Lines).toHaveLength(1);
    expect(exact80Lines[0].length).toBe(80);
    expect(exact80Text.endsWith('*\n')).toBe(true);
  });

  it.each<[string, () => string, RegExp]>([
    [
      'header name containing space',
      () => formatPdn({ headers: { 'Bad Key': 'x' }, moves: [], result: '*' }),
      /Invalid PDN header name 'Bad Key'/,
    ],
    [
      'header value containing newline',
      () => formatPdn({ headers: { Event: 'line1\nline2' }, moves: [], result: '*' }),
      /PDN header value for 'Event' cannot contain line breaks/,
    ],
    [
      'comment containing opening brace',
      () => formatPdn({ headers: {}, moves: [{ text: 'c3-d4', comment: 'bad {brace' }], result: '*' }),
      /PDN comment cannot contain brace characters/,
    ],
    [
      'comment containing closing brace',
      () => formatPdn({ headers: {}, moves: [{ text: 'c3-d4', comment: 'bad }brace' }], result: '*' }),
      /PDN comment cannot contain brace characters/,
    ],
  ])('rejects invalid PDN output data (%s)', (_label, action, pattern) => {
    expect(action).toThrow(ParseError);
    expect(action).toThrow(pattern);
  });

  it('converts a played Game to PdnGame and formatted PDN text with default headers', () => {
    const game = new Game(ukrainianRules);
    game.play(parseMove('c3-d4', game.position));
    game.play(parseMove('b6-a5', game.position));
    game.play(parseMove('d4-c5', game.position));

    const pdnObj = gameToPdn(game);
    expect(pdnObj.moves[0].moveNumber).toBe(1);
    expect(pdnObj.moves[1].moveNumber).toBeUndefined();
    expect(pdnObj.moves[2].moveNumber).toBe(2);

    const defaultGamePdn = formatGameAsPdn(game);
    expect(defaultGamePdn).toContain('[Event "Checkers Game"]');
    expect(defaultGamePdn).toContain('[White "White"]');
    expect(defaultGamePdn).toContain('[Black "Black"]');
    expect(defaultGamePdn).toContain('1. c3-d4 b6-a5 2. d4-c5 *');
  });
});
