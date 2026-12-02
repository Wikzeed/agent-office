// Abre Terminal.app en la carpeta de un proyecto y ejecuta `claude` (opcionalmente --resume <id>).
// Seguridad:
//   - Nunca se pasa por una shell local: execFile('osascript', [...]) con argumentos separados.
//   - La carpeta y el id viajan como argv del AppleScript, no se interpolan en su código.
//   - El AppleScript los escapa con `quoted form of` antes de armar la línea que ejecuta Terminal.
//   - La carpeta sale siempre de la base local y se verifica que exista y sea un directorio.
import { execFile } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PROJECT_ID = /^[0-9a-f]{16}$/;

/** AppleScript que arma la línea. Con dryRun devuelve la línea en vez de enviarla a Terminal (para tests). */
export function buildScript(dryRun = false) {
  return [
    'on run argv',
    '  set dir to item 1 of argv',
    '  set cmd to "cd " & quoted form of dir & " && claude"',
    '  if (count of argv) > 1 then set cmd to cmd & " --resume " & quoted form of (item 2 of argv)',
    dryRun
      ? '  return cmd'
      : '  tell application "Terminal"\n    activate\n    do script cmd\n  end tell',
    'end run',
  ].join('\n');
}

/** Argumentos exactos para osascript. */
export function launchArgs(dir: string, sessionId?: string): string[] {
  return ['-e', buildScript(false), dir, ...(sessionId ? [sessionId] : [])];
}

/** Devuelve la ruta real si es una carpeta existente; null si no. */
export async function resolveDir(cwd: string | null | undefined): Promise<string | null> {
  if (!cwd || !isAbsolute(cwd) || cwd.includes('\0')) return null;
  try {
    const real = await realpath(cwd);
    return (await stat(real)).isDirectory() ? real : null;
  } catch {
    return null;
  }
}

export type Runner = (file: string, args: string[]) => Promise<void>;

/** Ejecuta sin shell (execFile no usa /bin/sh). */
export const execRunner: Runner = (file, args) =>
  new Promise((resolve, reject) =>
    execFile(file, args, { timeout: 15_000 }, (err) => (err ? reject(err) : resolve())),
  );
