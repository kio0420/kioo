// Syntax tree of Paradox script (HOI4's `key = value` format). Keys may repeat and order
// matters (several `option = { }` blocks, date blocks), so a block is a list, never an object.

export type Op = '=' | '<' | '>' | '<=' | '>=' | '!=' | '?=';

export interface Pos { line: number; col: number }

export type Value =
  | { t: 'word'; v: string }                       // bare token: GER, yes, 1936.1.1, 0.5, var:x
  | { t: 'str'; v: string }                        // "quoted" (v is unescaped)
  | { t: 'block'; body: Node[] }                   // { ... }
  | { t: 'tagged'; tag: string; body: Node[] };    // rgb { 1 2 3 }, hsv { ... }

export type Node =
  | { k: 'assign'; key: string; keyQuoted?: boolean; op: Op; value: Value; pos?: Pos; comment?: string }
  | { k: 'item'; value: Value; pos?: Pos; comment?: string }   // value with no key: provinces = { 1 2 3 }
  | { k: 'comment'; text: string; pos?: Pos };                 // whole-line comment (text without '#')

export type Block = Node[];

export interface ParseError { line: number; col: number; message: string; code: 'unmatched-close' | 'unclosed' | 'missing-value' | 'bad-token' }

export interface ParseResult { body: Block; errors: ParseError[] }
