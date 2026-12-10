import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  formatSquare,
  formatSquareAlgebraic,
  formatSquareNumeric,
  parseSquare,
  parseSquareAlgebraic,
  parseSquareNumeric,
} from '../../../src/notation/coordinates.js';
import { ParseError } from '../../../src/notation/errors.js';
import { formatMove, parseMove } from '../../../src/notation/move-notation.js';
import { formatPdn, statusToPdnResult } from '../../../src/notation/pdn/formatter.js';
import {
  parsePdn,
  replayPdn,
  resolveRulesFromPdn,
} from '../../../src/notation/pdn/parser.js';
import { PdnMoveEntry, PdnResult } from '../../../src/notation/types.js';
import { BoardBuilder } from '../../../src/rules/board-builder.js';
import { createInitialPosition } from '../../../src/rules/position.js';
import {
  englishRules,
  internationalRules,
  ukrainianRules,
} from '../../../src/rules/variants/index.js';
import { findLegalMove, sq, sqEn, sqInt } from '../../helpers/sq.js';

describe('Coordinates and move notation', () => {
  it('converts dark squares to and from 8x8 algebraic coordinates', () => {
    expect(formatSquareAlgebraic(sq('b8'), 8)).toBe('b8');
    expect(formatSquareAlgebraic(sq('c3'), 8)).toBe('c3');
    expect(formatSquareAlgebraic(sq('a1'), 8)).toBe('a1');
    expect(formatSquare(sq('c3'), ukrainianRules)).toBe('c3');
    expect(parseSquare('c3', ukrainianRules)).toBe(sq('c3'));
  });

  it('converts dark squares to and from numeric coordinates for 8x8 and 10x10', () => {
    expect(formatSquareNumeric(sqEn(1), 8)).toBe('1');
    expect(formatSquareNumeric(sqEn(22), 8)).toBe('22');
    expect(formatSquareNumeric(sqEn(32), 8)).toBe('32');
    expect(formatSquare(sqEn(22), englishRules)).toBe('22');
    expect(parseSquare('22', englishRules)).toBe(sqEn(22));

    expect(formatSquareNumeric(sqInt(1), 10)).toBe('1');
    expect(formatSquareNumeric(sqInt(50), 10)).toBe('50');
    expect(formatSquare(sqInt(50), internationalRules)).toBe('50');
    expect(parseSquare('50', internationalRules)).toBe(sqInt(50));
  });

  it.each<[string, () => unknown, RegExp]>([
    ['negative algebraic square', () => formatSquareAlgebraic(-1, 8), /out of range/],
    ['overflow algebraic square', () => formatSquareAlgebraic(32, 8), /out of range/],
    ['negative numeric square', () => formatSquareNumeric(-1, 8), /out of range/],
    ['overflow 10x10 numeric square', () => formatSquareNumeric(50, 10), /out of range/],
  ])('throws RangeError when formatting %s', (_label, action, pattern) => {
    expect(action).toThrow(RangeError);
    expect(action).toThrow(pattern);
  });

  it('formats quiet moves for Ukrainian, English, and International rules', () => {
    const uaInitial = createInitialPosition(ukrainianRules);
    expect(formatMove(findLegalMove(uaInitial, sq('c3'), sq('d4')), ukrainianRules)).toBe('c3-d4');

    const enInitial = createInitialPosition(englishRules);
    expect(formatMove(findLegalMove(enInitial, sqEn(11), sqEn(15)), englishRules)).toBe('11-15');

    const intInitial = createInitialPosition(internationalRules);
    expect(formatMove(findLegalMove(intInitial, sqInt(32), sqInt(28)), internationalRules)).toBe('32-28');
  });

  it('formats multi-jump capture sequences with intermediate landing squares', () => {
    const pos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('a3'))
      .blackMan(sq('b4'), sq('d6'))
      .build();

    const moves = pos.legalMoves();
    expect(moves).toHaveLength(1);
    expect(formatMove(moves[0], ukrainianRules)).toBe('a3:c5:e7');
    expect(formatMove(moves[0], englishRules)).toBe('21x14x7');
  });

  it('parses quiet moves into matching Move objects', () => {
    const uaPos = createInitialPosition(ukrainianRules);
    const parsedQuiet = parseMove('c3-d4', uaPos);
    expect(parsedQuiet.from).toBe(sq('c3'));
    expect(parsedQuiet.path).toEqual([sq('d4')]);
    expect(parsedQuiet.captured).toEqual([]);
  });

  it('parses full and shorthand multi-jump capture notation', () => {
    const capPos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('a3'))
      .blackMan(sq('b4'), sq('d6'))
      .build();

    const parsedFullCapture = parseMove('a3:c5:e7', capPos);
    expect(parsedFullCapture.captured).toHaveLength(2);

    const parsedShortCapture = parseMove('a3:e7', capPos);
    expect(parsedShortCapture).toEqual(parsedFullCapture);
  });

  it('accepts canonical lowercase English capture notation', () => {
    const pos = new BoardBuilder(englishRules)
      .turn('white')
      .whiteMan(sqEn(22))
      .blackMan(sqEn(18))
      .build();
    expect(formatMove(parseMove('22x15', pos), englishRules)).toBe('22x15');
  });

  it('rejects a quiet move written with the capture separator and reports exact source location', () => {
    const initial = createInitialPosition(ukrainianRules);
    expect(() => parseMove('c3:d4', initial, 4, 10)).toThrow(
      expect.objectContaining({
        name: 'ParseError',
        line: 4,
        column: 10,
      }),
    );
    expect(() => parseMove('c3:d4', initial)).toThrow(
      /Capture move 'c3:d4' is not legal in the current position/,
    );
  });

  it.each<[string, string, RegExp]>([
    ['empty string', '', /Empty move string/],
    ['missing separator', 'c3d4', /Missing move separator/],
    ['mixed separators', 'c3-d4:e5', /Mixed move separators/],
    ['wrong capture separator for Ukrainian', 'c3xe5', /must use ':' separator for ukrainian rules/],
    ['uppercase capture separator for Ukrainian', 'c3Xe5', /must use ':' separator for ukrainian rules/],
    ['numeric coordinates in Ukrainian', '22-18', /Invalid algebraic square coordinate '22'/],
    ['empty segment', 'c3-', /Malformed move 'c3-' with empty square segment/],
    ['quiet move with 3 squares', 'c3-d4-e5', /Quiet move 'c3-d4-e5' must have exactly 2 squares/],
    ['uppercase algebraic letters', 'C3-D4', /Invalid algebraic square coordinate 'C3'/],
    ['spaces around Ukrainian separator', 'c3 - d4', /cannot contain internal whitespace/],
    ['illegal quiet destination', 'c3-c5', /Quiet move 'c3-c5' is not legal/],
    ['illegal capture move', 'c3:e5', /Capture move 'c3:e5' is not legal/],
  ])('rejects invalid Ukrainian move (%s): %j', (_label, badMove, pattern) => {
    const initial = createInitialPosition(ukrainianRules);
    expect(() => parseMove(badMove, initial)).toThrow(ParseError);
    expect(() => parseMove(badMove, initial)).toThrow(pattern);
  });

  it.each<[string, string, RegExp]>([
    ['uppercase X capture separator', '22X15', /must use 'x' separator for english rules/],
    ['multiplication sign capture separator', '22×15', /must use 'x' separator for english rules/],
    ['spaces around capture separator', '22 x 15', /cannot contain internal whitespace/],
    ['colon capture separator in English', '22:15', /must use 'x' separator for english rules/],
    ['algebraic coordinates in English', 'b6-a5', /Invalid numeric square coordinate 'b6'/],
  ])('rejects invalid English move (%s): %j', (_label, badMove, pattern) => {
    const pos = new BoardBuilder(englishRules)
      .turn('white')
      .whiteMan(sqEn(22))
      .blackMan(sqEn(18))
      .build();
    expect(() => parseMove(badMove, pos)).toThrow(ParseError);
    expect(() => parseMove(badMove, pos)).toThrow(pattern);
  });

  it('rejects colon capture separator on a 10x10 International board', () => {
    const pos = new BoardBuilder(internationalRules)
      .whiteMan(sqInt(33))
      .blackMan(sqInt(28))
      .turn('white')
      .build();

    expect(() => parseMove('33:22', pos)).toThrow(ParseError);
    expect(() => parseMove('33:22', pos)).toThrow(
      /must use 'x' separator for international rules/,
    );
  });

  it('rejects ambiguous shorthand captures when two legal paths share start and end squares', () => {
    const pos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c3'))
      .blackMan(sq('d4'), sq('f4'), sq('f2'), sq('d2'))
      .build();

    expect(() => parseMove('c3:c3', pos)).toThrow(ParseError);
    expect(() => parseMove('c3:c3', pos)).toThrow(
      /Shorthand capture 'c3:c3' is ambiguous/,
    );
  });
});

describe('PDN parsing, formatting, variant resolution, and replay', () => {
  it('rejects a stray closing brace with a ParseError instead of looping forever', () => {
    const tsxLoader = pathToFileURL(
      createRequire(import.meta.url).resolve('tsx/esm'),
    ).href;
    const tokenizerUrl = new URL(
      '../../../src/notation/pdn/tokenizer.ts',
      import.meta.url,
    ).href;
    const script = [
      `import { tokenizePdn } from ${JSON.stringify(tokenizerUrl)};`,
      "try { tokenizePdn('1. c3-d4 } b6-a5 *'); console.log('no error'); }",
      'catch (e) { console.log(e.name); }',
    ].join('\n');

    const child = spawnSync(
      process.execPath,
      ['--import', tsxLoader, '--input-type=module', '-e', script],
      {
        encoding: 'utf8',
        timeout: 10000,
        env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=256' },
      },
    );

    expect(child.stdout.trim()).toBe('ParseError');
  });

  it('rejects an unclosed comment at the end of PDN text', () => {
    expect(() => parsePdn('1. c3-d4 {an unclosed comment')).toThrow(
      /Unterminated comment block in PDN/,
    );
  });

  it('reports exact line and column of an error following a multi-line comment', () => {
    const pdnText = ['1. c3-d4 {a comment', 'over two lines}', '2. zz *'].join(
      '\n',
    );

    expect(() => parsePdn(pdnText)).toThrow(
      "Invalid move token 'zz' in PDN (at line 3, column 4)",
    );
  });

  it('parses PDN input starting with a UTF-8 BOM and safely preserves a __proto__ header', () => {
    const parsed = parsePdn('\uFEFF[__proto__ "safe"]\n[Rules "ukrainian"]\n\n1. c3-d4 *');
    expect(parsed.headers.Rules).toBe('ukrainian');
    expect(Object.prototype.hasOwnProperty.call(parsed.headers, '__proto__')).toBe(true);
    expect(parsed.moves.map((m) => m.text)).toEqual(['c3-d4']);
  });

  it.each<[string, string, RegExp]>([
    ['empty input', '   \n\t ', /Empty PDN input/],
    ['stray closing brace', '1. c3-d4 } *', /Unexpected closing brace '\}'/],
    ['nested comment', '1. c3-d4 {outer {inner}} *', /Nested comments are not allowed/],
    ['opening variation paren', '1. c3-d4 (b6-a5) *', /Nested variations \('\('\)/],
    ['closing variation paren', '1. c3-d4 ) *', /Nested variations \('\)'\)/],
    ['unterminated string at EOF', '[Event "unclosed', /Unterminated string literal in PDN/],
    ['newline in string literal', '[Event "line1\nline2"]\n*', /Unterminated string literal in PDN header/],
    ['unterminated escape in string', '[Event "abc\\', /Unterminated escape sequence in PDN string/],
    ['missing header tag name', '[ "val"]\n*', /Expected header tag name after "\["/],
    ['invalid header tag name', '[123 "val"]\n*', /Invalid PDN tag name '123'/],
    ['missing quoted string value', '[Event 123]\n*', /Expected quoted string value for tag 'Event'/],
    ['missing closing bracket', '[Event "ok"\n1. c3-d4 *', /Expected closing "\]" for tag 'Event'/],
    ['header token inside moves', '1. c3-d4 [Event "late"] *', /Unexpected header token '\[' in move section/],
    ['duplicate game result', '1. c3-d4 1-0 0-1', /Duplicate game result token '0-1'/],
    ['move after game result', '1. c3-d4 1-0 b6-a5', /Unexpected move 'b6-a5' after game result '1-0'/],
    ['move number after game result', '1. c3-d4 1-0 2.', /Unexpected move number '2\.' after game result/],
    ['invalid move token', '1. not-a-move *', /Invalid move token 'not-a-move' in PDN/],
  ])('rejects malformed PDN (%s) with exact error reason', (_label, badPdn, pattern) => {
    expect(() => parsePdn(badPdn)).toThrow(ParseError);
    expect(() => parsePdn(badPdn)).toThrow(pattern);
  });

  it('parses PDN headers, escaped strings, comments, attached move numbers, and header result fallback', () => {
    const pdnText = [
      '% file comment line',
      '{leading comment}',
      '[Event "Cup \\"2026\\""]',
      '[White "Player A"]',
      '[Black "Player B"]',
      '[Rules "ukrainian"]',
      '[Result "1-0"]',
      '[CustomTag "extra"]',
      '',
      '1.c3-d4 {good opening} ; inline note',
      'b6-a5 2. d4-c5 d6:b4 3. a3:c5',
    ].join('\n');

    const parsed = parsePdn(pdnText);
    expect(parsed.headers.Event).toBe('Cup "2026"');
    expect(parsed.headers.CustomTag).toBe('extra');
    expect(parsed.result).toBe('1-0');
    expect(parsed.moves.map((m) => m.text)).toEqual([
      'c3-d4',
      'b6-a5',
      'd4-c5',
      'd6:b4',
      'a3:c5',
    ]);
    expect(parsed.moves[0].comment).toBe('good opening inline note');
    expect(parsePdn('1.1-0').result).toBe('1-0');
  });

  it('round-trips formatted PDN with comments, custom headers, and line wrapping', () => {
    const longMoves = Array.from({ length: 18 }, (_, i) => ({
      text: i % 2 === 0 ? 'c3-d4' : 'b6-a5',
      comment: i === 0 ? 'opening move' : undefined,
    }));

    const formatted = formatPdn({
      headers: { Custom: 'val', Event: 'Wrap Test', White: 'W', Black: 'B' },
      moves: longMoves,
      result: '1/2-1/2',
    });

    expect(formatted).toContain('[Event "Wrap Test"]');
    expect(formatted).toContain('[Custom "val"]');
    expect(formatted).toContain('{opening move}');
    expect(formatted.split('\n').length).toBeGreaterThan(6);

    const reparsed = parsePdn(formatted);
    expect(reparsed.moves.map((m) => m.text)).toEqual(
      longMoves.map((m) => m.text),
    );
    expect(reparsed.moves[0].comment).toBe('opening move');
  });

  it('maps every GameStatus variant to its canonical PDN result token', () => {
    expect(statusToPdnResult({ kind: 'win', winner: 'white' })).toBe('1-0');
    expect(statusToPdnResult({ kind: 'win', winner: 'black' })).toBe('0-1');
    expect(statusToPdnResult({ kind: 'draw', reason: 'repetition' })).toBe('1/2-1/2');
    expect(statusToPdnResult({ kind: 'ongoing' })).toBe('*');
  });

  it.each<[string, PdnMoveEntry, RegExp]>([
    ['move text equal to a result token', { text: '1-0' }, /Invalid PDN move text '1-0'/],
    ['move text containing internal whitespace', { text: '11 -15' }, /Invalid PDN move text '11 -15'/],
    ['empty move text', { text: '' }, /Invalid PDN move text ''/],
    ['move number NaN', { text: '11-15', moveNumber: Number.NaN }, /Invalid PDN move number 'NaN'/],
    ['non-integer move number', { text: '11-15', moveNumber: 1.5 }, /Invalid PDN move number '1.5'/],
    ['non-positive move number', { text: '11-15', moveNumber: 0 }, /Invalid PDN move number '0'/],
  ])('rejects unroundtrippable PdnMoveEntry in formatPdn (%s)', (_label, entry, pattern) => {
    expect(() =>
      formatPdn({ headers: {}, moves: [entry], result: '*' }),
    ).toThrow(ParseError);
    expect(() =>
      formatPdn({ headers: {}, moves: [entry], result: '*' }),
    ).toThrow(pattern);
  });

  it('rejects unsupported PDN result tokens in formatPdn', () => {
    expect(() =>
      formatPdn({
        headers: {},
        moves: [{ text: '11-15' }],
        result: '2-0' as PdnResult,
      }),
    ).toThrow(/Invalid PDN result token '2-0'/);
  });

  it.each<[string, string, typeof ukrainianRules]>([
    ['GameType 25', '[GameType "25"]\n*', ukrainianRules],
    ['GameType 21', '[GameType "21"]\n*', englishRules],
    ['GameType 20', '[GameType "20"]\n*', internationalRules],
    ['Rules takes precedence over GameType', '[Rules "english"]\n[GameType "20"]\n\n1. 11-15 *', englishRules],
    ['numeric move under 32 without headers', '1. 11-15 *', englishRules],
    ['numeric moves up to 32 without headers', '1. 32-28 19-23 *', englishRules],
    ['numeric move above 32 on first move without headers', '1. 35-30 20-25 *', internationalRules],
    ['numeric move above 32 on later move without headers', '1. 32-28 19-23 2. 33-29 *', internationalRules],
  ])('resolves rules from PDN (%s)', (_label, text, expected) => {
    expect(resolveRulesFromPdn(parsePdn(text))).toBe(expected);
  });

  it.each<[string, string]>([
    ['unknown Rules header', '[Rules "russian"]\n*'],
    ['unknown GameType header', '[GameType "99"]\n*'],
  ])('rejects %s in resolveRulesFromPdn', (_label, text) => {
    expect(() => resolveRulesFromPdn(parsePdn(text))).toThrow(ParseError);
    expect(() => resolveRulesFromPdn(parsePdn(text))).toThrow(
      /Unknown or unsupported rules variant/,
    );
  });

  it('replays a valid PDN game to the expected final status', () => {
    const validPdn = [
      '[Event "Test Match"]',
      '[Rules "ukrainian"]',
      '',
      '1. c3-d4 b6-a5 2. d4-c5 d6:b4 3. a3:c5 *',
    ].join('\n');

    const replayed = replayPdn(validPdn);
    expect(replayed.appliedMoves).toHaveLength(5);
    expect(replayed.finalStatus).toEqual({ kind: 'ongoing' });
  });

  it('throws ParseError with exact line and column when replayPdn encounters an illegal move', () => {
    const invalidPdn = [
      '[Rules "ukrainian"]',
      '',
      '1. c3-d4 b6-a5',
      '2. d4-f6 *',
    ].join('\n');

    expect(() => replayPdn(invalidPdn)).toThrow(
      expect.objectContaining({
        name: 'ParseError',
        line: 4,
        column: 4,
      }),
    );
  });

  it('throws ParseError with source location when replayPdn sees a move after a threefold repetition draw', () => {
    const gameEndingInRepetition = [
      '[Rules "english"]',
      '',
      '1. 12-16 23-19 2. 16x23 26x19 3. 11-16 19x12 4. 9-13 24-20 5. 7-11 22-17 6. 13x22 25x18 7. 10-15 30-25',
      '8. 15x22 25x18 9. 2-7 28-24 10. 5-9 18-15 11. 11x18 29-25 12. 7-11 27-23 13. 18x27 32x23 14. 11-15 20-16',
      '15. 15-18 23x14x5 16. 6-10 24-20 17. 3-7 12x3 18. 1-6 3-8 19. 4x11 16-12 20. 10-14 21-17 21. 14x21x30 31-26',
      '22. 30x23 12-8 23. 23-27 8-3 24. 27-32 3x10x1 25. 32-27 20-16 26. 11x20 1-6 27. 27-24 6-1 28. 24-27 1-6',
      '29. 27-31 6-1 30. 31-27 1-6',
    ].join('\n');

    expect(() => replayPdn(gameEndingInRepetition)).toThrow(
      expect.objectContaining({
        name: 'ParseError',
        line: 7,
        column: 25,
      }),
    );
    expect(() => replayPdn(gameEndingInRepetition)).toThrow(
      /appears after game already ended \(draw\)/,
    );
  });
});
