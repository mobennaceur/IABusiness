/** Processus de lecture : il ouvre les fichiers reçus de l'extérieur sans secret, sans base et avec une mémoire bornée. S'il tombe, le service continue. */
import { inPlace, type Reader } from '../../engine/reader.ts';

process.on('message', async ({ id, task, args }: { id: number; task: keyof Reader; args: [never, never] }) => {
  try {
    process.send!({ id, value: await inPlace[task](...args) });
  } catch (e) {
    process.send!({ id, error: String((e as Error)?.message ?? e).slice(0, 500) });
  }
});
process.on('disconnect', () => process.exit(0));
