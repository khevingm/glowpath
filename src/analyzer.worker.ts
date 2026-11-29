/**
 * Hilo de trabajo del análisis de imports. Lee los archivos directamente del disco y
 * construye el mapa sin ocupar el proceso de extensiones de VS Code.
 */
import { parentPort, workerData } from 'worker_threads';
import { promises as fs } from 'fs';
import * as path from 'path';
import { Analyzer } from './analyzer';

const MAX_PARSE_BYTES = 512 * 1024;
const root: string = workerData.root;

const analyzer = new Analyzer(async rel => {
  try {
    const buf = await fs.readFile(path.join(root, ...rel.split('/')));
    if (buf.byteLength > MAX_PARSE_BYTES) return undefined; // generados o minificados
    return buf.toString('utf8');
  } catch {
    return undefined;
  }
});

parentPort!.on('message', async (msg: { id: number; op: string; paths?: string[]; input?: any }) => {
  try {
    let result: unknown;
    switch (msg.op) {
      case 'config': await analyzer.loadConfig(); break;
      case 'parse': result = await analyzer.parse(msg.paths ?? []); break;
      case 'remove': analyzer.remove(msg.paths ?? []); break;
      case 'build': result = analyzer.build(msg.input); break;
    }
    parentPort!.postMessage({ id: msg.id, result });
  } catch (err) {
    parentPort!.postMessage({ id: msg.id, error: String(err) });
  }
});
