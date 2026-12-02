// Llamadas que actúan sobre tu Mac o borran datos. Van con el token que el servidor
// inyectó en el HTML (<meta name="agent-office-token">) y siempre como JSON.
const token = () => document.querySelector<HTMLMetaElement>('meta[name="agent-office-token"]')?.content ?? '';

const MESSAGES: Record<string, string> = {
  token: 'El servidor se reinició: recarga la página.',
  origin: 'Pedido rechazado por seguridad: recarga la página.',
  active: 'La sesión ya está abierta en otra terminal.',
  'missing-dir': 'La carpeta del proyecto ya no existe.',
  platform: 'Abrir terminal solo funciona en macOS.',
  'not-found': 'No se encontró en la base de datos.',
  launch: 'No se pudo abrir Terminal. ¿Le diste permiso de Automatización a Node en Ajustes del Sistema?',
};

export const EXPECTED_API = 2;
export const OUTDATED = 'El servidor está desactualizado: reinícialo (Ctrl+C y npm start) y recarga la página.';

/** Estado del servidor: versión de API e id de arranque (cambia en cada reinicio). */
export async function health(): Promise<{ api: number; boot: string } | null> {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    return res.ok ? await res.json() : null; // 404 = servidor de antes de esta versión
  } catch {
    return null;
  }
}

async function call(method: string, url: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Agent-Office-Token': token() },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const isJson = (res.headers.get('content-type') ?? '').includes('application/json');
    // Un 404 que no es JSON significa que la ruta no existe: el servidor es de una versión anterior.
    if (res.status === 404 && !isJson) throw new Error(OUTDATED);
    const { error } = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(MESSAGES[error ?? ''] ?? `Error del servidor (${res.status}).`);
  }
}

export const resumeSession = (sessionId: string) => call('POST', '/api/launch/resume', { sessionId });
export const newAgent = (projectId: string) => call('POST', '/api/launch/new', { projectId });
export const removeProject = (name: string) => call('DELETE', `/api/projects/${encodeURIComponent(name)}`);

export interface ProjectOption {
  id: string;
  name: string;
  label: string;
}
export async function listProjects(): Promise<ProjectOption[]> {
  const res = await fetch('/api/projects');
  if (!res.ok) throw new Error(`Error del servidor (${res.status}).`);
  return res.json();
}
