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

    const lineOnly = new ParseError('Bad syntax', 4);
    expect(lineOnly.message).toBe('Bad syntax');

    const colOnly = new ParseError('Bad syntax', undefined, 9);
    expect(colOnly.message).toBe('Bad syntax');

    const full = new ParseError('Bad syntax', 4, 9, 'raw');
    expect(full.message).toBe('Bad syntax (at line 4, column 9)');
    expect(full.input).toBe('raw');
    expect(full.line).toBe(4);
    expect(full.column).toBe(9);
  });
});

describe('Coordinates and move notation error diagnostics', () => {
  it('verifies coordinate styles, trimming, boundaries, and error messages', () => {
    expect(getCoordinateFormat(ukrainianRules)).toBe('algebraic');
    expect(getCoordinateFormat(englishRules)).toBe('numeric');
    expect(getCoordinateFormat(internationalRules)).toBe('numeric');

    expect(parseSquareAlgebraic('  C3  ', 8)).toBe(sq('c3'));
    expect(parseSquareNumeric('  11  ', 8)).toBe(10);
    expect(formatSquare(sq('c3'), ukrainianRules)).toBe('c3');

    expect(() => parseSquareAlgebraic('xc3', 8)).toThrow(
      /Invalid algebraic square coordinate 'xc3'/,
    );
    expect(() => parseSquareAlgebraic('c3x', 8)).toThrow(
      /Invalid algebraic square coordinate 'c3x'/,
    );
    expect(() => parseSquareAlgebraic('i1', 8)).toThrow(
      /Square 'i1' is outside 8x8 board/,
    );
    expect(() => parseSquareAlgebraic('a9', 8)).toThrow(
      /Square 'a9' is outside 8x8 board/,
    );
    expect(() => parseSquareAlgebraic('b1', 8)).toThrow(
      /Square 'b1' is a light square and not playable/,
    );

    expect(() => parseSquareNumeric('11a', 8)).toThrow(
      /Invalid numeric square coordinate '11a'/,
    );
    expect(() => parseSquareNumeric('a11', 8)).toThrow(
      /Invalid numeric square coordinate 'a11'/,
    );
    expect(() => parseSquareNumeric('0', 8)).toThrow(
      /Square number 0 is out of range 1..32/,
    );
    expect(() => parseSquareNumeric('33', 8)).toThrow(
      /Square number 33 is out of range 1..32/,
    );
    expect(() => parseSquareNumeric('51', 10)).toThrow(
      /Square number 51 is out of range 1..50/,
    );
  });

  it('verifies move notation trimming, separator errors, and ambiguous shorthand capture message', () => {
    const start = createInitialPosition(ukrainianRules);
    expect(formatMove(parseMove('  c3-d4  ', start), ukrainianRules)).toBe(
      'c3-d4',
    );
    expect(() => parseMove('   ', start)).toThrow(/Empty move string/);
    expect(() => parseMove('c3d4', start)).toThrow(
      /Missing move separator \('-' or ':'\) in 'c3d4'/,
    );
    expect(() => parseMove('c3-d4:f6', start)).toThrow(
      /Mixed move separators in 'c3-d4:f6'/,
    );
    expect(() => parseMove('c3:e5', start)).toThrow(
      /Capture move 'c3:e5' is not legal in the current position/,
    );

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

describe('PDN tokenizer, parser, and formatter precision', () => {
  it('tokenizes directives, comments, columns, attached move numbers, and rejects malformed inputs with exact messages', () => {
    const tokens = tokenizePdn(
      '% header directive\n; line comment\n[Event "A"]\t\r\n1.c3-d4 12...b6-a5 {  note  } *',
    );
    expect(tokens[0]).toEqual({ kind: 'COMMENT', value: 'line comment', line: 2, column: 1 });
    expect(tokens[1]).toEqual({ kind: 'TAG_OPEN', value: '[', line: 3, column: 1 });
    expect(tokens[2]).toEqual({ kind: 'WORD', value: 'Event', line: 3, column: 2 });
    expect(tokens[3]).toEqual({ kind: 'STRING', value: 'A', line: 3, column: 8 });
    expect(tokens[4]).toEqual({ kind: 'TAG_CLOSE', value: ']', line: 3, column: 11 });
    expect(tokens[5]).toEqual({ kind: 'MOVE_NUMBER', value: '1.', line: 4, column: 1 });
    expect(tokens[6]).toEqual({ kind: 'WORD', value: 'c3-d4', line: 4, column: 3 });
    expect(tokens[7]).toEqual({ kind: 'MOVE_NUMBER', value: '12...', line: 4, column: 9 });
    expect(tokens[8]).toEqual({ kind: 'WORD', value: 'b6-a5', line: 4, column: 14 });
    expect(tokens[9]).toEqual({ kind: 'COMMENT', value: 'note', line: 4, column: 20 });
    expect(tokens[10]).toEqual({ kind: 'RESULT', value: '*', line: 4, column: 31 });

    expect(tokenizePdn('% trailing eof directive')).toEqual([]);
    expect(tokenizePdn('; trailing eof comment')).toEqual([
      { kind: 'COMMENT', value: 'trailing eof comment', line: 1, column: 1 },
    ]);

    expect(() => tokenizePdn('(c3-d4)')).toThrow(
      /Nested variations \('\('\) are not supported in PDN/,
    );
    expect(() => tokenizePdn('c3-d4)')).toThrow(
      /Nested variations \('\)'\) are not supported in PDN/,
    );
    expect(() => tokenizePdn('c3-d4 }')).toThrow(
      /Unexpected closing brace '\}' outside of comment in PDN/,
    );
    expect(() => tokenizePdn('[Event "abc\\')).toThrow(
      /Unterminated escape sequence in PDN string/,
    );
    expect(() => tokenizePdn('[Event "abc\r"]')).toThrow(
      /Unterminated string literal in PDN header/,
    );
    expect(() => tokenizePdn('[Event "abc')).toThrow(
      /Unterminated string literal in PDN/,
    );
    expect(() => tokenizePdn('{outer {inner}}')).toThrow(
      /Nested comments are not allowed in PDN/,
    );
    expect(() => tokenizePdn('{unterminated')).toThrow(
      /Unterminated comment block in PDN/,
    );
  });

  it('parses headers, variants, defaults, and rejects every malformed PDN construct with exact messages', () => {
    expect(() => parsePdn('   ')).toThrow(/Empty PDN input/);
    expect(() => parsePdn('[')).toThrow(/Expected header tag name after "\["/);
    expect(() => parsePdn('["val"]')).toThrow(
      /Expected header tag name after "\["/,
    );
    expect(() => parsePdn('[1Bad "val"]')).toThrow(
      /Invalid PDN tag name '1Bad'/,
    );
    expect(() => parsePdn('[Bad! "val"]')).toThrow(
      /Invalid PDN tag name 'Bad!'/,
    );
    expect(() => parsePdn('[Event')).toThrow(
      /Expected quoted string value for tag 'Event'/,
    );
    expect(() => parsePdn('[Event bare]')).toThrow(
      /Expected quoted string value for tag 'Event'/,
    );
    expect(() => parsePdn('[Event "A"')).toThrow(
      /Expected closing "\]" for tag 'Event'/,
    );
    expect(() => parsePdn('[Event "A" extra]')).toThrow(
      /Expected closing "\]" for tag 'Event'/,
    );
    expect(() => parsePdn('1. c3-d4 1-0 2.')).toThrow(
      /Unexpected move number '2\.' after game result/,
    );
    expect(() => parsePdn('1. c3-d4 1-0 0-1')).toThrow(
      /Duplicate game result token '0-1'/,
    );
    expect(() => parsePdn('1. c3-d4 [Site "X"]')).toThrow(
      /Unexpected header token '\[' in move section/,
    );
    expect(() => parsePdn('1. c3-d4 ]')).toThrow(
      /Unexpected header token '\]' in move section/,
    );
    expect(() => parsePdn('1. c3-d4 "str"')).toThrow(
      /Unexpected header token 'str' in move section/,
    );
    expect(() => parsePdn('1. c3-d4 1-0 b6-a5')).toThrow(
      /Unexpected move 'b6-a5' after game result '1-0'/,
    );

    const noResultPdn = parsePdn('{intro} [Site "Kyiv"] 1. c3-d4 b6-a5');
    expect(noResultPdn.result).toBe('*');
    expect(noResultPdn.headers.Site).toBe('Kyiv');

    expect(
      resolveRulesFromPdn(parsePdn('[GameType " 25,W,8,8,A1,0 "] *')).id,
    ).toBe('ukrainian');
    expect(
      resolveRulesFromPdn(parsePdn('[GameType "21,B,8,8,N1,0"] *')).id,
    ).toBe('english');
    expect(
      resolveRulesFromPdn(parsePdn('[GameType "20,W,10,10,N1,0"] *')).id,
    ).toBe('international');
    expect(resolveRulesFromPdn(parsePdn('1. c3-d4 *')).id).toBe('ukrainian');
    expect(resolveRulesFromPdn(parsePdn('1. 11-15 *')).id).toBe('english');
    expect(resolveRulesFromPdn(parsePdn('[Site "X"] *')).id).toBe('ukrainian');
    expect(() =>
      resolveRulesFromPdn(parsePdn('[GameType "99"] *')),
    ).toThrow(/Unknown or unsupported rules variant '99' in PDN/);

    const replayedFromObj = replayPdn(noResultPdn, ukrainianRules);
    expect(replayedFromObj.steps).toHaveLength(2);
    expect(replayedFromObj.steps[0].plyIndex).toBe(1);
    expect(replayedFromObj.steps[1].plyIndex).toBe(2);
    expect(replayedFromObj.steps[0].moveText).toBe('c3-d4');
  });

  it('formats PDN with canonical header order, escaping, wrapping, defaults, and rejects invalid headers or comments', () => {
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

    const headerless = formatPdn({
      headers: {},
      moves: [{ text: 'c3-d4' }],
      result: '*',
    });
    expect(headerless).toBe('1. c3-d4 *\n');

    const manyMoves = Array.from({ length: 24 }, (_, idx) => ({
      text: idx % 2 === 0 ? 'c3-d4' : 'b6-a5',
    }));
    const wrapped = formatPdn({
      headers: {},
      moves: manyMoves,
      result: '*',
    });
    const wrappedLines = wrapped.trim().split('\n');
    expect(wrappedLines.length).toBeGreaterThanOrEqual(2);
    expect(wrappedLines.every((l) => l.length <= 80)).toBe(true);

    expect(() =>
      formatPdn({
        headers: { 'Bad Key': 'x' },
        moves: [],
        result: '*',
      }),
    ).toThrow(/Invalid PDN header name 'Bad Key'/);
    expect(() =>
      formatPdn({
        headers: { Event: 'line1\nline2' },
        moves: [],
        result: '*',
      }),
    ).toThrow(/PDN header value for 'Event' cannot contain line breaks/);
    expect(() =>
      formatPdn({
        headers: {},
        moves: [{ text: 'c3-d4', comment: 'bad {brace' }],
        result: '*',
      }),
    ).toThrow(/PDN comment cannot contain brace characters/);
    expect(() =>
      formatPdn({
        headers: {},
        moves: [{ text: 'c3-d4', comment: 'bad }brace' }],
        result: '*',
      }),
    ).toThrow(/PDN comment cannot contain brace characters/);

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
