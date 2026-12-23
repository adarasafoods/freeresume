import type { EngineFn } from '../context';
import { archiveEngines } from './archive';
import { documentEngines } from './document';
import { imageEngines } from './image';
import { mediaEngines } from './media';
import { ocrEngines } from './ocr';
import { pdfEngines } from './pdf';
import { utilEngines } from './util';

/** Every engine that needs nothing but files and options. */
export const portable: Record<string, EngineFn> = { ...imageEngines, ...mediaEngines, ...documentEngines, ...pdfEngines, ...archiveEngines, ...ocrEngines, ...utilEngines };
