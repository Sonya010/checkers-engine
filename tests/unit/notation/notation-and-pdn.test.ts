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
import { BoardBuilder } from '../../../src/rules/board-builder.js';
import { createInitialPosition } from '../../../src/rules/position.js';
import {
  englishRules,
  internationalRules,
  ukrainianRules,
} from '../../../src/rules/variants/index.js';
import { findLegalMove, sq, sqEn, sqInt } from '../../helpers/sq.js';

describe('Coordinates, Move Notation, and PDN', () => {
  it('converts dark squares to and from 8x8 algebraic coordinates', () => {
    expect(formatSquareAlgebraic(sq('b8'), 8)).toBe('b8');
    expect(formatSquareAlgebraic(sq('c3'), 8)).toBe('c3');
    expect(formatSquareAlgebraic(sq('a1'), 8)).toBe('a1');
    expect(formatSquare(sq('c3'), ukrainianRules)).toBe('c3');
    expect(parseSquare('c3', ukrainianRules)).toBe(sq('c3'));
  });

  it('converts dark squares to and from numeric coordinates (1-32 and 1-50)', () => {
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

  it('throws RangeError when formatting out-of-range squares and ParseError on bad coordinate strings', () => {
    expect(() => formatSquareAlgebraic(-1, 8)).toThrow(RangeError);
    expect(() => formatSquareAlgebraic(32, 8)).toThrow(RangeError);
    expect(() => formatSquareNumeric(-1, 8)).toThrow(RangeError);
    expect(() => formatSquareNumeric(50, 10)).toThrow(RangeError);

    expect(() => parseSquareAlgebraic('a2', 8)).toThrow(ParseError);
    expect(() => parseSquareAlgebraic('z9', 8)).toThrow(ParseError);
    expect(() => parseSquareAlgebraic('i5', 8)).toThrow(ParseError);
    expect(() => parseSquareAlgebraic('a9', 8)).toThrow(ParseError);
    expect(() => parseSquareNumeric('0', 8)).toThrow(ParseError);
    expect(() => parseSquareNumeric('33', 8)).toThrow(ParseError);
    expect(() => parseSquareNumeric('51', 10)).toThrow(ParseError);
    expect(() => parseSquareNumeric('abc', 8)).toThrow(ParseError);
  });

  it('formats quiet moves for Ukrainian, English, and International rules', () => {
    const uaInitial = createInitialPosition(ukrainianRules);
    const uaMove = findLegalMove(uaInitial, sq('c3'), sq('d4'));
    expect(formatMove(uaMove, ukrainianRules)).toBe('c3-d4');

    const enInitial = createInitialPosition(englishRules);
    const enMove = findLegalMove(enInitial, sqEn(11), sqEn(15));
    expect(formatMove(enMove, englishRules)).toBe('11-15');

    const intInitial = createInitialPosition(internationalRules);
    const intMove = findLegalMove(intInitial, sqInt(32), sqInt(28));
    expect(formatMove(intMove, internationalRules)).toBe('32-28');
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

  it('rejects a quiet move written with the capture separator and reports exact location (S16)', () => {
    const initial = createInitialPosition(ukrainianRules);
    expect(() => parseMove('c3:d4', initial)).toThrow(ParseError);
    expect(() => parseMove('c3:d4', initial, 4, 10)).toThrow(
      expect.objectContaining({
        name: 'ParseError',
        line: 4,
        column: 10,
      }),
    );
  });

  it.each([
    ['empty string', ''],
    ['missing separator', 'c3d4'],
    ['mixed separators', 'c3-d4:e5'],
    ['wrong capture separator for Ukrainian', 'c3xe5'],
    ['numeric coordinates in Ukrainian', '22-18'],
    ['empty segment', 'c3-'],
    ['quiet move with 3 squares', 'c3-d4-e5'],
    ['illegal quiet destination', 'c3-c5'],
    ['illegal capture move', 'c3:e5'],
  ])('rejects invalid Ukrainian move (%s): %s', (_label, badMove) => {
    const initial = createInitialPosition(ukrainianRules);
    expect(() => parseMove(badMove, initial)).toThrow(ParseError);
  });

  it('rejects algebraic coordinates and colon capture separator in English rules', () => {
    const enInitial = createInitialPosition(englishRules);
    expect(() => parseMove('b6-a5', enInitial)).toThrow(ParseError);
    expect(() => parseMove('11:15', enInitial)).toThrow(ParseError);
  });

  it('rejects ambiguous shorthand captures when two legal paths share start and end squares', () => {
    const pos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c3'))
      .blackMan(sq('d4'), sq('f4'), sq('f2'), sq('d2'))
      .build();

    expect(() => parseMove('c3:c3', pos)).toThrow(ParseError);
  });

  it('rejects a stray closing brace with a ParseError instead of looping forever (H1)', () => {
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

  it('rejects an unclosed comment at the end of the PDN text (S17)', () => {
    expect(() => parsePdn('1. c3-d4 {an unclosed comment')).toThrow(ParseError);
  });

  it('reports exact line and column of an error following a multi-line comment (S10)', () => {
    const pdnText = ['1. c3-d4 {a comment', 'over two lines}', '2. zz *'].join(
      '\n',
    );

    expect(() => parsePdn(pdnText)).toThrow(
      "Invalid move token 'zz' in PDN (at line 3, column 4)",
    );
  });

  it.each([
    ['empty input', '   \n\t '],
    ['stray closing brace', '1. c3-d4 } *'],
    ['nested comment', '1. c3-d4 {outer {inner}} *'],
    ['opening variation paren', '1. c3-d4 (b6-a5) *'],
    ['closing variation paren', '1. c3-d4 ) *'],
    ['unterminated string at EOF', '[Event "unclosed'],
    ['newline in string literal', '[Event "line1\nline2"]\n*'],
    ['unterminated escape in string', '[Event "abc\\'],
    ['missing header tag name', '[ "val"]\n*'],
    ['invalid header tag name', '[123 "val"]\n*'],
    ['missing quoted string value', '[Event 123]\n*'],
    ['missing closing bracket', '[Event "ok"\n1. c3-d4 *'],
    ['header token inside moves', '1. c3-d4 [Event "late"] *'],
    ['duplicate game result', '1. c3-d4 1-0 0-1'],
    ['move after game result', '1. c3-d4 1-0 b6-a5'],
    ['move number after game result', '1. c3-d4 1-0 2.'],
    ['invalid move token', '1. not-a-move *'],
  ])('rejects malformed PDN (%s)', (_label, badPdn) => {
    expect(() => parsePdn(badPdn)).toThrow(ParseError);
  });

  it('parses PDN headers, escaped strings, comments, attached move numbers, and result fallback', () => {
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

    const attachedResult = parsePdn('1.1-0');
    expect(attachedResult.result).toBe('1-0');
  });

  it('formats PDN with comments, custom headers, and line wrapping and rejects unrepresentable values', () => {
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

    expect(() =>
      formatPdn({
        headers: { Event: 'line1\nline2' },
        moves: [],
        result: '*',
      }),
    ).toThrow(ParseError);

    expect(() =>
      formatPdn({
        headers: { '123bad': 'val' },
        moves: [],
        result: '*',
      }),
    ).toThrow(ParseError);

    expect(() =>
      formatPdn({
        headers: {},
        moves: [{ text: 'c3-d4', comment: 'see {note}' }],
        result: '*',
      }),
    ).toThrow(ParseError);

    expect(statusToPdnResult({ kind: 'win', winner: 'white' })).toBe('1-0');
    expect(statusToPdnResult({ kind: 'win', winner: 'black' })).toBe('0-1');
    expect(statusToPdnResult({ kind: 'draw', reason: 'repetition' })).toBe('1/2-1/2');
    expect(statusToPdnResult({ kind: 'ongoing' })).toBe('*');
  });

  it('resolves Ukrainian, English, and International rules from PDN and rejects unknown variants', () => {
    expect(resolveRulesFromPdn(parsePdn('[GameType "25"]\n*'))).toBe(ukrainianRules);
    expect(resolveRulesFromPdn(parsePdn('[GameType "21"]\n*'))).toBe(englishRules);
    expect(resolveRulesFromPdn(parsePdn('[GameType "20"]\n*'))).toBe(internationalRules);
    expect(resolveRulesFromPdn(parsePdn('1. 11-15 *'))).toBe(englishRules);
    expect(resolveRulesFromPdn(parsePdn('1. 32-28 19-23 *'))).toBe(englishRules);
    expect(resolveRulesFromPdn(parsePdn('1. 35-30 20-25 *'))).toBe(internationalRules);
    expect(() => resolveRulesFromPdn(parsePdn('[Rules "russian"]\n*'))).toThrow(ParseError);
    expect(() => resolveRulesFromPdn(parsePdn('[GameType "99"]\n*'))).toThrow(ParseError);
  });

  it('replays valid PDN games and throws ParseError with exact source coordinates on illegal moves', () => {
    const validPdn = [
      '[Event "Test Match"]',
      '[Rules "ukrainian"]',
      '',
      '1. c3-d4 b6-a5 2. d4-c5 d6:b4 3. a3:c5 *',
    ].join('\n');

    const replayed = replayPdn(validPdn);
    expect(replayed.appliedMoves).toHaveLength(5);
    expect(replayed.finalStatus).toEqual({ kind: 'ongoing' });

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
});
