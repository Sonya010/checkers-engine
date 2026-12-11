# Рушій шашок (Draughts Engine)

**Виконала:** Козаченко Софія Олександрівна, ІМ-43  
**Мова:** TypeScript

---

## Зміст

1. [Опис проєкту](#1-опис-проєкту)
2. [Специфікації та еталони](#2-специфікації-та-еталони)
3. [Правила, які реалізуються](#3-правила-які-реалізуються)
   - [3.1. Відмінності між варіантами](#31-відмінності-між-варіантами)
   - [3.2. Спільні нетривіальні правила](#32-спільні-нетривіальні-правила)
4. [Архітектура](#4-архітектура)
   - [4.1. Шари](#41-шари)
   - [4.2. Основні рішення та контракти](#42-основні-рішення-та-контракти)
5. [Публічне API](#5-публічне-api)
   - [5.1. Шар rules](#51-шар-rules)
   - [5.2. Шар search](#52-шар-search)
   - [5.3. Шар notation](#53-шар-notation)
   - [5.4. Помилки](#54-помилки)
6. [Ключові алгоритми](#6-ключові-алгоритми)
   - [6.1. Генератор ходів](#61-генератор-ходів)
   - [6.2. Пошук](#62-пошук)
7. [Нотація та CLI](#7-нотація-та-cli)
8. [Стратегія тестування](#8-стратегія-тестування)
   - [8.1. Unit-тести](#81-unit-тести)
   - [8.2. Property-based (fast-check)](#82-property-based-fast-check)
   - [8.3. Differential-тестування](#83-differential-тестування)
   - [8.4. Тести бота](#84-тести-бота)
   - [8.5. E2E](#85-e2e)
   - [8.6. Fuzz](#86-fuzz)
   - [8.7. Coverage та mutation testing](#87-coverage-та-mutation-testing)
   - [8.8. Performance-тести](#88-performance-тести)
9. [Етапи реалізації](#9-етапи-реалізації)
10. [Стек](#10-стек)

---

## 1. Опис проєкту

Бібліотека без UI, яка реалізує правила шашок і вміє грати. Вона складається з трьох частин:
- **Правила:** три варіанти (українські 8×8, англійські 8×8, міжнародні 10×10), що задаються конфігурацією: стан партії, генератор легальних ходів, застосування ходу, визначення перемоги та нічиї, а також публічний конструктор позицій (`BoardBuilder`).
- **Нотація:** запис і читання ходів та партій у форматі PDN.
- **Бот і турнірний рушій:** програмні гравці, які за поточною позицією обирають хід, і турнірний режим для проведення серій матчів між конфігураціями ботів.

Зверху є CLI для гри в консолі, гри бот проти бота та відтворення партій.

Є три типи ботів: випадковий (потрібен для генерації партій у тестах і як слабкий суперник), бот на основі minimax з alpha-beta відсіканням (`MinimaxBot`) та бот з ітеративним поглибленням за лімітом часу (`IterativeBot`). Пошук підтримує розширену позиційну оцінку, quiescence search (догравання форсованих обмінів у листі дерева для усунення ефекту горизонту), упорядкування ходів і внутрішню таблицю транспозицій із Zobrist-ключами. Бот працює лише через публічний інтерфейс правил і нічого не знає про внутрішнє зберігання дошки. Якість бота перевіряється тестами: він завжди повертає легальний хід, alpha-beta дає ту саму оцінку, що й звичайний minimax на тій самій глибині, а сильніша конфігурація виграє у слабшої в серії матчів.

**Що не входить у проєкт:** графічний інтерфейс, мережева гра, нейромережі та машинно-навчальні оцінки позиції.

**Ядро проєкту:** правила (включно з публічним `BoardBuilder`), нотація (включно з PDN) та пошук (оцінка, боти, quiescence search, таблиця транспозицій, турнірний рушій). До ядра не належать CLI, кореневий файл реекспортів `src/index.ts`, тести й тестові оракули (`plainMinimaxSearch`, наївний генератор, допоміжні утиліти). Рядки рахуються інструментом `cloc` по модулях `src/rules`, `src/notation`, `src/search`.

---

## 2. Специфікації та еталони

- **Правила українських шашок:** *Правила спортивних змагань з шашок*, затверджені Міністерством молоді та спорту України (редакція 2024 року; розділ VI щодо умов нічиєї).
- **Правила англійських шашок:** *WCDF Rules of Draughts (Checkers)*, World Checkers/Draughts Federation (`wcdf.net`, редакція станом на листопад 2026 року; зокрема п. 1.32.2 щодо правила 40 ходів).
- **Правила міжнародних шашок:** *FMJD Official Rules of the Game (Annex 1)* (редакція 2023 року, World Draughts Federation; зокрема ст. 6.2–6.4 та 7.2).
- **Формат PDN:** специфікація *PDN 3.0*.

Правила є специфікацією для unit-тестів, а наївна реалізація генератора ходів у тестовому коді є еталоном для differential-тестування.

---

## 3. Правила, які реалізуються

### 3.1. Відмінності між варіантами

| Властивість | Українські | Англійські | Міжнародні |
| :--- | :--- | :--- | :--- |
| **Дошка** | 8×8 | 8×8 | 10×10 |
| **Шашок у гравця** | 12 | 12 | 20 |
| **Перший хід** | білі | чорні | білі |
| **Проста шашка б'є назад** | так | ні | так |
| **Дамка** | летюча | крок на 1 клітинку | летюча |
| **Взяття обов'язкове** | так | так | так |
| **Вибір серії** | будь-яка, але до кінця | будь-яка, але до кінця | та, де з'їдено найбільше шашок |
| **Проста шашка досягла останнього ряду посеред серії** | стає дамкою й продовжує бити як дамка | стає дамкою, хід закінчується | не стає дамкою, якщо серія йде далі |
| **Нотація клітинок (`coordinateFormat`)** | `algebraic` (`a1–h8`, `:`) | `numeric` (`1–32`, `x`) | `numeric` (`1–50`, `x`) |

### 3.2. Спільні нетривіальні правила

- **Серія взяття:** Після стрибка гравець зобов'язаний продовжити, якщо з нової клітинки є взяття.
- **Заборона повторного стрибка:** Одну шашку суперника не можна перестрибнути двічі за хід. Збиті шашки знімаються з дошки лише після завершення серії, тому до кінця ходу вони блокують шлях (правило «турецького удару»).
- **Летюча дамка:** Після стрибка вона може стати на будь-яку вільну клітинку за збитою шашкою. Якщо з деяких із цих клітинок можливе продовження серії, обирати треба серед них.
- **Нічия:** усі числові ліміти у таблиці нижче та в конфігурації `DrawRules` задаються у **повних ходах кожної сторони** (1 хід кожної сторони = 2 півходи, тобто ліміт 15 ходів відповідає 30 півходам, а 5 ходів — 10 півходам).

| Умова | Українські (ФШУ / Мінмолодьспорту 2024) | Англійські (WCDF) | Міжнародні (FMJD Annex 1) |
| :--- | :--- | :--- | :--- |
| **Повторення позиції** | втретє, з тією самою стороною на ході | втретє, з тією самою стороною на ході | втретє, з тією самою стороною на ході |
| **Ходи дамками без взяття та без ходів простих шашок** | 15 ходів кожного (30 півходів) | 40 ходів кожного (80 півходів, п. 1.32.2) | 25 ходів кожного (50 півходів, ст. 6.2) |
| **Одна дамка проти кількох шашок** | 15 ходів **тільки для 3 дамок проти 1 дамки** (розд. VI, п. 4; `threeLimitRequiresThreeKings: true`); 5 ходів для 2 дамок, 1 дамки й 1 шашки або 1 дамки проти 1 дамки (розд. VI, п. 8). Змішані комбінації `2K+1M` і `1K+2M` проти `1K` не мають 15-ходового ліміту | відсутнє (`endgame` не задається), діє правило 40 ходів | 16 ходів для 3 фігур (із дамкою: `3K`, `2K+1M`, `1K+2M`) проти 1 дамки (ст. 6.3); 5 ходів для 2 або менше фігур (із дамкою) проти 1 дамки (ст. 6.4) |

- **Взяття всередині ендшпільного ліміту (FMJD Annex 1, ст. 6.3–6.4):** у міжнародних шашках (`capturesContinueLimit: true`) взяття під час 16-ходового або 5-ходового ендшпілю **не скидає** чинний ліміт — залишок півходів зберігається й обмежується лімітом нового матеріального класу (`nextRemaining = min(prevRemaining, nextLimit)`). В українських шашках (`capturesContinueLimit: false`) взяття скидає `endgameHalfMoves` у `0`. Перетворення простої шашки на дамку (`promotes === true`) скидає `endgameHalfMoves` у `0`.
- **Пріоритет перемоги над нічиєю на одному півході:** у всіх трьох варіантах, якщо зроблений хід побив останню фігуру суперника або повністю заблокував його фігури (0 легальних ходів у суперника), зараховується **перемога**, навіть якщо на цьому самому півході досягнуто ліміту лічильника нічиєї (`kingMoveHalfMoves` або `endgameHalfMoves`). Для міжнародних шашок це обов'язкова вимога FMJD Art. 6.3, а для українських та англійських зафіксовано як єдине узгоджене правило рушія.

*Межа скоупу правил нічиєї:* спеціальні суддівські правила ФШУ щодо 30/60 ходів для складних дамочних закінчень та 5-ходове правило володіння великою дорогою (`a1–h8`) не входять до автоматичних умов нічиєї цього рушія.

---

## 4. Архітектура

### 4.1. Шари

| Шар | Відповідальність | Залежить від |
| :--- | :--- | :--- |
| `cli` | команди, парсинг аргументів, введення/виведення | `search`, `notation`, `rules` |
| `search` | боти, оцінка, quiescence search, alpha-beta, TT, турнірний режим | лише публічний інтерфейс `rules` |
| `notation` | клітинки, ходи, PDN | лише публічний інтерфейс `rules` |
| `rules` | конфігурація, дошка, генератор ходів, статус гри, `BoardBuilder`, історія партії (`Game`) | нічого |

**Ключове обмеження:** Шари `search` та `notation` не залежать від внутрішнього способу зберігання дошки в `rules`. Поза `rules` використовується лише його публічний API (`Position`, `Game`, `createInitialPosition`, `createCustomPosition`, `BoardBuilder`, об'єкти правил, `movesEqual` та запити координат `getSquareCoords`, `getBoardSquares`, `squareFromCoords`). Формат відображення координат (`rules.coordinateFormat`) зберігається безпосередньо в `Rules`, тому `notation` і `cli` не розгалужуються за `rules.id`.

**Контракт нумерації `Square` для тестових оракулів:** внутрішні індекси `0 .. squareCount - 1` пронумеровані по темних клітинках `(row + col) % 2 === 1` зліва направо, зверху вниз (row-major від верхнього краю дошки). Незалежні тестові оракули (`naive-generator.ts`, `symmetry.ts`) спираються на цей контракт, тоді як виробничий код поза `rules` працює виключно через публічні функції координат.

```mermaid
flowchart TD
  CLI["cli\nplay, botmatch, replay"]
  SEARCH["search\nботи, оцінка, quiescence,\nalpha-beta, TT, tournament"]
  NOTATION["notation\nклітинки, ходи, PDN"]
  RULES["rules\nRules, Position, BoardBuilder,\nMoveGenerator, Game, Zobrist"]

  CLI --> SEARCH
  CLI --> NOTATION
  CLI --> RULES
  SEARCH --> RULES
  NOTATION --> RULES
```

### 4.2. Основні рішення та контракти

- **Параметризований генератор:** Правила варіанта описує об'єкт `Rules`, а генератор не містить жорстко прописаних правил конкретного варіанта.
- **Дошка:** Масив клітинок лише по темних клітинках, із передрахованими таблицями сусідів (`Square | null`) і діагональних променів для `BoardSize = 8 | 10`. Методи координат (`squareFromCoords`, `Position.pieceAt`) приймають лише цілі індекси й повертають `null` для нецілих або позамежових значень.
- **Повна незмінність та інкапсуляція:** Усі публічні структури даних (`Piece`, `Move`, `GameStatus`, `Rules`, `DrawRules`, `EndgameDrawConfig`, `Position`, `SearchResult`, `SearchStats`, `GameHistoryEntry`, `PdnGame`, `ReplayedPdnGame`, `TournamentResult`, `EvaluationWeights`) є `readonly` та глибоко замороженими (`Object.freeze`). Реалізація `PositionImpl` інкапсулює внутрішній стан і кеші у справжніх JS-приватних полях (`#pieces`, `#cachedLegalMoves`, `#cachedStatus` тощо) та викликає `Object.freeze(this)` у конструкторі. Передані вручну об'єкти `Rules` валідуються й глибоко клонуються в заморожену копію (`validateAndFreezeRules`), тому подальша мутація зовнішнього об'єкта не змінює створені позиції. Головний файл `src/index.ts` експортує явний контрольований список публічних символів (внутрішні класи `PositionImpl`, `MoveGenerator`, `TranspositionTable`, `defaultZobristTable` не експортуються).
- **Розділення ключів позиції (`repetitionKey`, `searchKey` та `searchKeyWithCap`):**
  - `Position` зберігає поточний стан дошки та два лічильники півходів нічиєї (`kingMoveHalfMoves`, `endgameHalfMoves`), але не зберігає історії ходів.
  - `repetitionKey` хешує лише фігури та чергу ходу і використовується в `Game` для фіксації 3-кратного повторення позиції.
  - `searchKey` додає відстань кожного лічильника нічиєї до його порогу, обмежену стандартним кепом `SEARCH_CLOCK_CAP = 20` (із виділеним ключем для відсутності ліміту `null`).
  - **Рішення для глибин ≥ 20 (`searchKeyWithCap`):** обрано динамічний кеп `Math.max(SEARCH_CLOCK_CAP, depth + 1 + (useQuiescence ? quiescenceMaxDepth : 0))`. Усі пошуки зі стандартним бюджетом `<= 20` використовують єдиний кеп `20` (миттєве читання `position.searchKey` та перевикористання записів ТТ між викликами різної глибини), а при переходах на глибини `>= 20` бот піднімає активний кеп `#activeClockCap` (очищаючи ТТ при зростанні кепу), що повністю усуває колізії лічильників нічиєї та забезпечує точну відповідність plain minimax на довільній глибині.
- **Прив'язка бота до одних правил:** Екземпляр `MinimaxBot` або `IterativeBot` фіксує канонічну конфігурацію `Rules` свого першого виклику `search()`. Подальший виклик `search()` для позиції з іншими правилами кидає `InvalidPositionError` (копія тих самих правил допускається).
- **Контракт `Position.apply(move)` та `legalMoves()`:** `apply()` вимагає точного збігу переданого ходу з одним із ходів `legalMoves()` за всіма полями (`from`, `path`, `captured`, `promotes`), інакше кидає `IllegalMoveError`. Порядок елементів у `legalMoves()` не є частиною публічного контракту; оцінка `MinimaxBot` інваріантна відносно порядку `legalMoves()`.
- **Контракт `TranspositionTable`:** Пошук перевіряє `position.status()` до звернення до таблиці. Повернення оцінки або звуження вікна відбувається лише при точному збігу залишкової глибини (`ttEntry.depth === depth`), а `bestMove` із записів іншої глибини використовується лише для впорядкування ходів. Це гарантує 100% рівність оцінки `MinimaxBot` та `IterativeBot` зі звичайним minimax на тій самій глибині.
- **Валідація довільних позицій (`createCustomPosition` та `BoardBuilder`):** фабрики допускають довільну кількість фігур від `0` до `squareCount` (включно з порожньою дошкою, де перемагає сторона не на ході) та довільні невід'ємні цілі значення лічильників нічиєї (включно зі значеннями на порозі або вище порогу — для аналізу й тестів), але суворо відхиляють структурні помилки (`InvalidPositionError`): нецілі чи позамежові клітинки, невідповідну довжину масиву, просту шашку на дамочному ряду, некоректний колір/тип фігури, невалідні `Rules`, від'ємні чи нецілі лічильники.
- **Єдина валідація числових параметрів:** усі числові опції ботів, оцінки, `playBotGame`, `generateOpeningPosition` і `runTournament` валідуються на вході без тихого обрізання: `NaN`, `±Infinity`, дробові або позамежові значення кидають `RangeError` із назвою параметра.
- **Контракти нотації та PDN:**
  - `parseMove` приймає лише канонічний нижній регістр і розділювач поточного варіанта правил (`a1–h8` і `:` для `algebraic`; `1–32`/`1–50` і `x` для `numeric`), обрізаючи пробіли лише на краях рядка та суворо відхиляючи великі літери (`C3-D4`, `22X15`), символ `×` і внутрішні пробіли (`c3 - d4`, `22 x 15`).
  - `formatPdn` валідує заголовки, коментарі, `result`, `moveNumber` та `entry.text` і виконує фінальну перевірку зворотним `parsePdn(output)`, гарантуючи round-trip заголовків, канонічних текстів ходів і результату (опційна нумерація відповіді чорних `1...` при форматуванні нормалізується до стандартного формату).
  - У `parsePdn` підтримуються токени результату `1-0`, `0-1`, `1/2-1/2`, `*`; явний кінцевий токен результату в тексті ходів має пріоритет над заголовком `[Result]` (який використовується як fallback за відсутності кінцевого токена); дублікат заголовка зберігає останнє значення; тег `__proto__` зберігається як безпечна власна властивість; початковий UTF-8 BOM (`\uFEFF`) ігнорується.
  - У `resolveRulesFromPdn` пріоритет заголовків: `[Rules]` → `[Variant]` → `[GameType]` (де код `25` відображається на українські правила 8×8, `21` — на англійські, `20` — на міжнародні); без заголовків перевіряються **всі** ходи на номери `> 32` для розрізнення 10×10 та 8×8; невідомі варіанти кидають `ParseError`.
  - `replayPdn` перевіряє `game.status().kind !== 'ongoing'` перед кожним ходом і звітує про хід після завершення партії (включно з 3-кратним повторенням) як `ParseError` із `line` та `column`.

---

## 5. Публічне API

Усі наведені нижче символи відповідають 1:1 явним експортам [src/index.ts](./src/index.ts).

### 5.1. Шар rules

```typescript
type Color = 'white' | 'black';
type BoardSize = 8 | 10;
type CoordinateFormat = 'algebraic' | 'numeric';
type Square = number;
type Direction = 0 | 1 | 2 | 3;
type PieceKind = 'man' | 'king';
type VariantId = 'ukrainian' | 'english' | 'international';
type CaptureChoice = 'any' | 'maximum';
type PromotionDuringCapture =
  | 'continue-as-king'
  | 'ends-move'
  | 'stay-man-if-continues';

interface SquareCoords {
  readonly row: number;
  readonly col: number;
}

interface Piece {
  readonly color: Color;
  readonly kind: PieceKind;
}

interface EndgameDrawConfig {
  readonly enabled: boolean;
  readonly singleKingVsOneKingLimit: number;
  readonly singleKingVsTwoOrFewerLimit: number;
  readonly singleKingVsThreeLimit?: number;
  readonly threeLimitRequiresThreeKings?: boolean;
  readonly capturesContinueLimit?: boolean;
}

interface DrawRules {
  readonly occurrencesForDraw: number;
  readonly kingMovesWithoutCaptureLimit: number;
  readonly endgame?: EndgameDrawConfig;
}

interface Rules {
  readonly id: VariantId;
  readonly boardSize: BoardSize;
  readonly coordinateFormat: CoordinateFormat;
  readonly firstMover: Color;
  readonly menCaptureBackward: boolean;
  readonly kingsFly: boolean;
  readonly captureChoice: CaptureChoice;
  readonly promotionDuringCapture: PromotionDuringCapture;
  readonly draw: DrawRules;
}

interface Move {
  readonly from: Square;
  readonly path: readonly Square[];
  readonly captured: readonly Square[];
  readonly promotes: boolean;
}

type DrawReason = 'repetition' | 'king-moves-limit' | 'endgame-limit' | 'max-plies-exceeded';

type GameStatus =
  | { readonly kind: 'ongoing' }
  | { readonly kind: 'win'; readonly winner: Color }
  | { readonly kind: 'draw'; readonly reason: DrawReason };

interface MaterialCount {
  readonly whiteMen: number;
  readonly whiteKings: number;
  readonly blackMen: number;
  readonly blackKings: number;
  readonly whiteTotal: number;
  readonly blackTotal: number;
}

interface Position {
  readonly rules: Rules;
  readonly turn: Color;
  readonly repetitionKey: bigint;
  readonly searchKey: bigint;
  readonly kingMoveHalfMoves: number;
  readonly endgameHalfMoves: number;
  searchKeyWithCap(cap: number): bigint;
  pieceAt(sq: Square): Piece | null;
  legalMoves(): readonly Move[];
  apply(move: Move): Position;
  status(): GameStatus;
}

interface CustomPositionOptions {
  readonly rules: Rules;
  readonly pieces: ReadonlyMap<Square, Piece> | readonly (Piece | null)[];
  readonly turn?: Color;
  readonly kingMoveHalfMoves?: number;
  readonly endgameHalfMoves?: number;
}

interface GameHistoryEntry {
  readonly move: Move;
  readonly positionBefore: Position;
  readonly positionAfter: Position;
}

const ukrainianRules: Rules;
const englishRules: Rules;
const internationalRules: Rules;

function getBoardSquares(boardSize: BoardSize): readonly Square[];
function getSquareCoords(sq: Square, boardSize: BoardSize): SquareCoords;
function squareFromCoords(row: number, col: number, boardSize: BoardSize): Square | null;
function movesEqual(a: Move, b: Move): boolean;
function createInitialPosition(rules: Rules): Position;
function createCustomPosition(options: CustomPositionOptions): Position;
function getRulesById(id: VariantId | string): Rules;

class BoardBuilder {
  constructor(rules: Rules);
  turn(color: Color): this;
  kingMoveHalfMoves(halfMoves: number): this;
  endgameHalfMoves(halfMoves: number): this;
  place(sq: Square, color: Color, kind?: PieceKind): this;
  whiteMan(...squares: Square[]): this;
  whiteKing(...squares: Square[]): this;
  blackMan(...squares: Square[]): this;
  blackKing(...squares: Square[]): this;
  remove(sq: Square): this;
  clear(): this;
  build(): Position;
}

class Game {
  constructor(rulesOrPosition: Rules | Position);
  readonly position: Position;
  readonly rules: Rules;
  readonly moves: readonly Move[];
  readonly entries: readonly GameHistoryEntry[];
  play(move: Move): void;
  status(): GameStatus;
  occurrenceCount(key?: bigint): number;
}
```

### 5.2. Шар search

```typescript
interface Bot {
  chooseMove(position: Position): Move;
}

interface EvaluationWeights {
  readonly manValue: number;
  readonly kingValue: number;
  readonly advancementWeight: number;
  readonly centerWeight: number;
  readonly backRankWeight: number;
  readonly edgePenalty: number;
  readonly mainDiagonalKingBonus: number;
  readonly mobilityWeight: number;
  readonly supportWeight: number;
  readonly tempoBonus: number;
}

interface SearchStats {
  readonly nodesVisited: number;
  readonly quiescenceNodes: number;
  readonly cutoffs: number;
  readonly ttHits: number;
  readonly ttStores: number;
  readonly elapsedMs: number;
}

interface SearchResult {
  readonly bestMove: Move;
  readonly score: number;
  readonly depth: number;
  readonly stats: SearchStats;
}

interface SearchCommonOptions {
  readonly useMoveOrdering?: boolean;
  readonly useTranspositionTable?: boolean;
  readonly useQuiescence?: boolean;
  readonly quiescenceMaxDepth?: number;
  readonly ttMaxEntries?: number;
  readonly weights?: Partial<EvaluationWeights>;
}

interface MinimaxBotOptions extends SearchCommonOptions {
  readonly depth: number;
}

interface IterativeBotOptions extends SearchCommonOptions {
  readonly timeMs: number;
  readonly maxDepth?: number;
  readonly clock?: () => number;
}

interface RandomBotOptions {
  readonly seed?: number;
}

interface PlayedBotGame {
  readonly game: Game;
  readonly status: GameStatus;
  readonly plies: number;
}

interface TournamentParticipant {
  readonly name: string;
  readonly createBot: (seed: number) => Bot;
}

interface TournamentOptions {
  readonly rules: Rules;
  readonly playerA: TournamentParticipant;
  readonly playerB: TournamentParticipant;
  readonly rounds: number;
  readonly seed?: number;
  readonly openingRandomPlies?: number;
  readonly maxPliesPerGame?: number;
}

interface TournamentGameRecord {
  readonly round: number;
  readonly whiteName: string;
  readonly blackName: string;
  readonly status: GameStatus;
  readonly plies: number;
}

interface TournamentStandings {
  readonly name: string;
  readonly wins: number;
  readonly draws: number;
  readonly losses: number;
  readonly points: number;
}

interface TournamentResult {
  readonly rules: Rules;
  readonly games: readonly TournamentGameRecord[];
  readonly standings: readonly [TournamentStandings, TournamentStandings];
}

const WIN_SCORE: number;
const DRAW_SCORE: number;
const DEFAULT_EVALUATION_WEIGHTS: EvaluationWeights;
const DEFAULT_MAX_PLIES_PER_GAME: number;

function createEvaluationWeights(overrides?: Partial<EvaluationWeights>): EvaluationWeights;
function evaluatePosition(position: Position, perspective?: Color, weights?: EvaluationWeights): number;
function generateOpeningPosition(rules: Rules, randomPlies: number, seed: number): Position;
function playBotGame(startingPositionOrRules: Position | Rules, whiteBot: Bot, blackBot: Bot, maxPlies?: number): PlayedBotGame;
function runTournament(options: TournamentOptions): TournamentResult;
```

- `RandomBot(seedOrOptions?)` — детермінований випадковий бот.
- `MinimaxBot(optionsOrDepth?)` — negamax alpha-beta з упорядкуванням ходів, внутрішньою таблицею транспозицій та опційним quiescence search.
- `IterativeBot(options)` — ітеративне поглиблення з контролем часу (`timeMs`, `clock`), збереженням PV та таблицею транспозицій.

### 5.3. Шар notation

```typescript
type PdnResult = '1-0' | '0-1' | '1/2-1/2' | '*';

interface PdnMoveEntry {
  readonly moveNumber?: number;
  readonly text: string;
  readonly comment?: string;
  readonly line?: number;
  readonly column?: number;
}

interface PdnGame {
  readonly headers: Readonly<Record<string, string>>;
  readonly moves: readonly PdnMoveEntry[];
  readonly result: PdnResult;
}

interface ReplayedPdnStep {
  readonly plyIndex: number;
  readonly moveText: string;
  readonly move: Move;
  readonly positionAfter: Position;
}

interface ReplayedPdnGame {
  readonly pdn: PdnGame;
  readonly rules: Rules;
  readonly appliedMoves: readonly Move[];
  readonly steps: readonly ReplayedPdnStep[];
  readonly finalPosition: Position;
  readonly finalStatus: GameStatus;
}

function getCoordinateFormat(rules: Rules): CoordinateFormat;
function formatSquare(sq: Square, rules: Rules): string;
function formatSquareAlgebraic(sq: Square, boardSize: BoardSize): string;
function formatSquareNumeric(sq: Square, boardSize: BoardSize): string;
function parseSquare(text: string, rules: Rules, line?: number, column?: number): Square;
function parseSquareAlgebraic(text: string, boardSize: BoardSize, line?: number, column?: number): Square;
function parseSquareNumeric(text: string, boardSize: BoardSize, line?: number, column?: number): Square;
function formatMove(move: Move, rules: Rules): string;
function parseMove(text: string, position: Position, line?: number, column?: number): Move;
function parsePdn(text: string): PdnGame;
function resolveRulesFromPdn(pdn: PdnGame, fallbackRules?: Rules): Rules;
function replayPdn(pdnOrText: PdnGame | string, overrideRules?: Rules): ReplayedPdnGame;
function formatPdn(game: PdnGame): string;
function gameToPdn(game: Game, extraHeaders?: Record<string, string>, overrideStatus?: GameStatus): PdnGame;
function formatGameAsPdn(game: Game, extraHeaders?: Record<string, string>, overrideStatus?: GameStatus): string;
```

### 5.4. Помилки

- `IllegalMoveError`: у `Position.apply()` або `Game.play()` передано нелегальний хід або гру вже завершено.
- `InvalidPositionError`: некоректна розстановка або конфігурація `Rules` (`createCustomPosition`, `BoardBuilder`, `createInitialPosition`), або виклик `MinimaxBot.search()` / `IterativeBot.search()` із правилами, відмінними від правил першого пошуку бота.
- `UnknownVariantError`: запитано невідомий ідентифікатор варіанта правил у `getRulesById`.
- `NoLegalMoveError`: `RandomBot`, `MinimaxBot` або `IterativeBot` викликано для завершеної позиції без легальних ходів.
- `ParseError`: некоректний синтаксис або нелегальний хід у `parseMove`, `parsePdn`, `resolveRulesFromPdn`, `replayPdn` (включно з ходом після завершення партії) чи непредставні дані у `formatPdn` (поля `line` та `column` додаються до повідомлення, коли відомі).
- `RangeError`: некоректні числові опції пошуку/турніру/бота (`NaN`, `±Infinity`, дробові або позамежові числа), невалідний `cap` у `searchKeyWithCap` або клітинка за межами дошки у функціях форматування координат і `formatMove`.

---

## 6. Ключові алгоритми

### 6.1. Генератор ходів

1. Для кожної шашки гравця шукаємо взяття рекурсивно. Стан пошуку: поточна клітинка, тип шашки, множина збитих шашок. Збиті шашки не знімаються до кінця серії.
2. Якщо взяття знайдені, повертаються тільки взяття. Для `captureChoice: 'maximum'` додатково лишаються лише серії з найбільшою кількістю збитих.
3. Якщо взяттів немає, генеруються тихі ходи.
4. Проходження в дамки посеред серії обробляється за `promotionDuringCapture`.

```mermaid
flowchart TD
  A["Клітинка, множина збитих"] --> B["Шукати ворога по напрямках"]
  B --> C{"Є взяття?"}
  C -- "Ні" --> D["Серія завершена,\nзберегти хід\n(якщо було взяття)"]
  C -- "Так" --> E["Додати до збитих,\nперейти на клітинку\nприземлення"]
  E --> F{"Проходження в дамки?\nдіяти за promotionDuringCapture"}
  F --> A
```

### 6.2. Пошук

- **Базовий рівень:** бот використовує negamax minimax з alpha-beta відсіканням. Оцінка `SearchResult.score` завжди обчислюється з точки зору гравця, чия черга ходити (`position.turn`).
- **Область видимості історії:** пошук працює безпосередньо над об'єктом `Position` без історії ходів `Game`, тому він враховує лічильники `kingMoveHalfMoves` та `endgameHalfMoves`, але **не виявляє нічиєї через трикратне повторення позиції**.
- **Розширена оцінка позиції:** матеріал (дамка = 300, проста шашка = 100), просування простих шашок, контроль центральних полів, захист дамочного (тилового) ряду, штраф за крайні вертикалі, мобільність фігур, зв'язаність / підтримка шашок, контроль головної діагоналі дамками (`row + col === boardSize - 1`) та бонус темпу.
- **Упорядкування ходів:** пріоритет найкращого ходу з таблиці транспозицій (PV-move, включно зі взяттями), серії взяття за кількістю збитих шашок, проходження в дамки, а для тихих ходів — позиційний пріоритет (просування вперед і захоплення центру).
- **Quiescence Search:** на глибині `0` у позиціях, де є обов'язкове взяття, пошук продовжується до досягнення тихої позиції (або межі `quiescenceMaxDepth`), усуваючи ефект горизонту під час форсованих обмінів.
- **Ітеративне поглиблення (`IterativeBot`) та Transposition Table:** послідовний пошук глибин `1..maxDepth` у межах ліміту часу (`timeMs`, із перериванням посеред глибини при досягненні `deadline`) з перевикористанням таблиці транспозицій за `searchKeyWithCap(clockCap)`.
- **Турнірний режим (`runTournament` та `playBotGame`):** спільний цикл партії з єдиним стандартним лімітом `DEFAULT_MAX_PLIES_PER_GAME = 200` півходів (використовується також CLI `botmatch`), автоматичне проведення парних серій матчів між ботами зі зміною кольорів на окремих дебютах для кожного раунду та підрахунок турнірних очок.

---

## 7. Нотація та CLI

- **Нотація:** Клітинки перетворюються через `(row, col)` у запис варіанта (`a1–h8` для `algebraic`, `1–32`/`1–50` для `numeric`). Хід-взяття записується через `:` у літерній нотації (`a3:c5:e7`) та через `x` у номерній (`22x15`), тихий хід — через `-`. `parseMove` суворо перевіряє відповідність регістру, символів і розділювача поточному варіанту.
- **PDN:** Заголовки (`[White "..."]`, `[Result "..."]`, `[Rules "..."]` / `[GameType "..."]`), єдиний список ходів, коментарі `{...}` та `;`. Вкладені варіанти `(...)` не підтримуються. Помилки розбору повертають `ParseError` з номером рядка й позицією.
- **Сувора валідація CLI:** некоректні або неповні прапорці (`--rules` / `--white` / `--black` / `--seed` без значення, невідомі опції `--...`, нецілий `--seed`, `--white human` / `--black human` у `botmatch`, некоректна специфікація бота `minimax:abc`, `minimax:3abc`, `minimax:0`, глибина `> 10` у CLI, `iterative:0`) не підміняються тихо значеннями за замовчуванням — CLI виводить `Error: ...` у `stderr` і завершується з кодом `1`. Для команди `replay` із явним `--rules <id>` повідомлення про помилку вказує застосований прапорець `--rules`.

| Команда | Що робить |
| :--- | :--- |
| `play --rules ukrainian --white human --black minimax:4` | гра в консолі |
| `botmatch --rules international --white minimax:4 --black random --seed 1` | гра бот проти бота (ліміт глибини CLI `1..10`, за замовчуванням до `200` півходів) |
| `replay <файл> [--rules <variant>]` | відтворення партії з файлу крок за кроком через `replayPdn`, зупинка з помилкою на нелегальному ході |

---

## 8. Стратегія тестування

### 8.1. Unit-тести
Кожне правило та контракт перевіряються атомарними тестами з вручну виписаними очікуваннями: обов'язкове взяття, взяття назад, серія, правило турецького удару (включно з блокуванням променя летючої дамки перед уже побитою фігурою), три варіанти перетворення, максимальне взяття (10×10), табличні тести всіх 7 матеріальних класів нічиєї, FMJD ст. 6.3–6.4 та пріоритет перемоги, `BoardBuilder`, глибока незмінність публічних значень (`Reflect.set`), парсери та повна негативна матриця з перевіркою класу й тексту причини помилки.

### 8.2. Property-based (fast-check)
Усі властивості запускаються з фіксованим `seed` для всіх трьох варіантів на генераторах досяжних партій, позицій із дамками (включно з насиченими 10×10), розіграшів зі стартом біля порогів лічильників нічиєї та багатокрокових історій пошуку бота:
- **Серія не обривається** та **немає повторного взяття** у `captured`.
- **Інваріант `apply`** та збіг інкрементального `repetitionKey` із повним перерахунком.
- **Дзеркальна 180° симетрія** ходів, оцінки й пошуку.
- **Round-trip нотації та PDN:** `parseMove(formatMove(m))` та `parsePdn(formatPdn(game))`.
- **Історія пошуку бота та незалежність від порядку `legalMoves()`:** збіг оцінки багатокрокового бота (включно з глибше → мілкіше та глибинами `>= 20`) зі свіжим ботом і збіг оцінки при розвороті списку `legalMoves()`.

### 8.3. Differential-тестування
Еталонний генератор ходів знаходиться в `tests/helpers/naive-generator.ts` і написаний незалежно на 2D-дошці для 8×8 і 10×10 без передрахованих таблиць. До підрахунку ядра він не входить.

### 8.4. Тести бота
- Бот перевіряється на всіх трьох варіантах правил лише через публічний інтерфейс `Position`.
- Хід, який повертають `RandomBot`, `MinimaxBot` та `IterativeBot`, завжди належить `legalMoves()`.
- Alpha-beta (та `IterativeBot` на кожній завершеній глибині) дає ту саму оцінку позиції, що й `plainMinimaxSearch` без відсікання (включно з позиціями з дамками, лічильниками біля порогів, єдиним ходом і quiescence search).
- `RandomBot` з однаковим `seed` детермінований; сильніший бот виграє у слабшого в турнірній серії.

### 8.5. E2E
- Повні партії з `.pdn` фікстур для кожного з трьох варіантів, включно з вручну верифікованою тактичною партією із 7 взяттями (`ukrainian-handcrafted-combo.pdn`).
- Бот проти бота та турнірна серія з фіксованим `seed`.
- `replay` на валідних і невалідних файлах партій.
- Запуск CLI як окремого дочірнього процесу (`spawnSync`) із перевіркою `stdout`, `stderr` та кодів завершення `0`/`1`.

### 8.6. Fuzz
Довільні рядки та комбінації фрагментів у `parseMove`, `parsePdn` (у дочірньому процесі з лімітом пам'яті 256 MB і таймаутом 15 с), `replayPdn`, `formatPdn`, `parseCliArgs` та командному рядку CLI (`runCli` у дочірньому процесі). Очікування: коректний результат або `ParseError` / код виходу `0|1`, ніколи сторонній виняток чи зависання.

### 8.7. Coverage та mutation testing
- **Coverage:** `vitest` (`@vitest/coverage-v8`), ціль $\ge 85\%$ branch по ядру (`src/rules`, `src/notation`, `src/search`).
- **Mutation testing:** StrykerJS (`@stryker-mutator/vitest-runner`) лише по ядру. Ціль: mutation score не менше $80\%$.

### 8.8. Performance-тести
- **Perft генератора ходів:** Кількість досяжних позицій на глибині $1..5$ для українських, англійських та міжнародних шашок (звірено з опублікованими еталонами `pydraughts 0.6.7` і наївним генератором).
- **Пропускна здатність:** Позицій на секунду (`legalMoves` + `apply`) окремо для 8×8 і 10×10.
- **Час пошуку на фіксованій глибині:** `MinimaxBot` на глибинах 2–6.
- **Ефект оптимізацій:** Пошук із впорядкуванням ходів і таблицею транспозицій переглядає помітно менше вузлів, ніж без них, із тією самою оцінкою.

---

## 9. Етапи реалізації

- **Етап 1 (до проміжної атестації — виконано):** українські та англійські правила 8×8, генератор ходів, `Position`, `Game`, нотація, базовий PDN, `RandomBot`, `MinimaxBot`, CLI, 48 базових тестів.
- **Етап 2 (до першої повної версії — виконано):** виправлення зауважень midterm, міжнародні правила 10×10, `IterativeBot`, quiescence search, розширена оцінка, турнірний режим, публічний `BoardBuilder`, 170 тестів.
- **Етап 3 (фінальне доопрацювання — виконано):** усунення всіх зауважень раннього фінального рев'ю (Bugs 5–16, кластери A, D, F, динамічний кеп `searchKeyWithCap`, прив'язка ботів до правил, повне замороження через JS `#private` + `Object.freeze`, валідація `Rules` і числових опцій, суворі `parseMove`, `formatPdn`, `replayPdn` і CLI, рефакторинг тестів на атомарні, повна негативна матриця, фазинг CLI-процесу та синхронізація документації).

---

## 10. Стек

- TypeScript (з перевіркою `src/` і `tests/` через `tsconfig.test.json`, інтегрованою в `npm test`)
- Node.js
- vitest (з `@vitest/coverage-v8`)
- fast-check
- StrykerJS (`@stryker-mutator/core`, `@stryker-mutator/vitest-runner`)
- cloc
