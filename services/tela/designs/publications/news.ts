// news — news-outlet layouts for Tutto Editions (4 systems). Designers live in newsDesk.ts.
import type { PublicationDesigner } from './types';
import type { DesignLesson } from '../types';
import { DESIGNS_N, LESSONS_N } from './newsDesk';
import { safeDesigns } from './pubKit';

export const DESIGNS: Record<string, PublicationDesigner> = safeDesigns({ ...DESIGNS_N });
export const LESSONS: Record<string, DesignLesson> = { ...LESSONS_N };
