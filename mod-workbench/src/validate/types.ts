import type { BaseIndex } from '../games/hoi4/base';
import type { World } from '../games/hoi4/world';
import type { Project } from '../model/types';

export type Level = 'error' | 'warning' | 'info';

export interface Target { kind: 'mod' | 'state' | 'country' | 'string' | 'province' | 'event'; id: string | number; field?: string }

export interface QuickFix { label: string; apply: (p: Project) => void }

export interface Issue { code: string; level: Level; message: string; target: Target; fix?: QuickFix }

export interface Ctx { p: Project; base: BaseIndex | null; world: World }

export type Rule = (c: Ctx) => Issue[];
