/** Lecture des fichiers reçus de l'extérieur. Un serveur la confie à un processus à part ; dans le navigateur, elle se fait sur place. */
import { unpack, type Unpacked } from './documents/archive.ts';
import { parseDocument, unread, type ParsedDocument } from './documents/parse.ts';
import { readTables, type Table } from './tabular.ts';
import { readWorkbook, type SheetData } from './xlsx.ts';

export interface Reader {
  document(name: string, bytes: Uint8Array): Promise<ParsedDocument>;
  tables(name: string, bytes: Uint8Array): Promise<Table[]>;
  workbook(bytes: Uint8Array): Promise<SheetData[]>;
  archive(bytes: Uint8Array): Promise<Unpacked>;
}
export const inPlace: Reader = { document: parseDocument, tables: readTables, workbook: (b) => readWorkbook(b), archive: (b) => unpack(b, unread) };
