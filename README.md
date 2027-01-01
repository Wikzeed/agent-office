# Agent Office

Dashboard web **local** que muestra tus sesiones de [Claude Code](https://claude.com/claude-code) como escritorios en una oficina isométrica 2D: un escritorio por proyecto, con un color según el estado, y una zona *lounge* donde esperan las sesiones inactivas.

- **Working** (verde, ▶): hay una herramienta en curso o hubo actividad en los últimos 30 s.
- **Waiting** (ámbar, ?): Claude está esperando tu respuesta (evento `Notification`).
- **Idle** (azul grisáceo, ☕): sesión abierta sin actividad. La sesión se va al lounge.
- **Offline** (gris, ○): llegó `SessionEnd` o pasaron 10 minutos sin eventos.

## Arquitectura

```
┌──────────────┐  stdin JSON   ┌──────────────────────┐  POST /events  ┌────────────────────────────┐
│  Claude Code │ ────────────▶ │ hooks/agent-office-  │ ─────────────▶ │  Servidor (Express + TS)   │
│  (hooks)     │               │ hook.mjs             │   127.0.0.1    │                            │
└──────────────┘               │ · lista blanca       │   timeout 1 s  │  · valida el evento        │
                               │ · nunca bloquea      │                │  · SQLite (better-sqlite3) │
                               └──────────────────────┘                │  · estados (tick 5 s)      │
                                                                       │  · lee usage del           │
        ~/.claude/projects/…/<sesión>.jsonl ─── solo usage + model ──▶ │    transcript JSONL        │
                                                                       └─────────────┬──────────────┘
                                                                                     │ SSE /stream
                                                                                     ▼
                                                                       ┌────────────────────────────┐
                                                                       │  Frontend (React + Vite)   │
                                                                       │  · oficina isométrica SVG  │
                                                                       │  · contadores y panel      │
                                                                       └────────────────────────────┘
```

| Carpeta | Contenido |
|---|---|
| `hooks/agent-office-hook.mjs` | Script que ejecuta Claude Code en cada evento. Node puro, sin dependencias. |
| `scripts/` | `install-hooks` / `uninstall-hooks`: backup, diff y confirmación antes de escribir. |
| `server/src/` | `index.ts` (arranque y tick), `routes.ts` (API y validación), `db.ts` (SQLite), `state.ts` (estados), `transcript.ts` (tokens), `pricing.ts` (costo), `sse.ts`. |
| `web/src/` | `Office.tsx` (escena, zoom y paneo), `Desk.tsx`, `Lounge.tsx`, `Counters.tsx`, `DetailPanel.tsx`, `useSessions.ts` (SSE). |
| `data/` | `agent-office.db` (ignorada por git). |

## Privacidad: qué se guarda y qué no

El hook arma una **lista blanca** antes de enviar nada. Solo salen del proceso estos campos:

| Se guarda | No se guarda nunca |
|---|---|
| `session_id` | Prompts |
| Carpeta del proyecto (`cwd`), **solo en la base local** | Contenido de archivos |
| Evento (`PreToolUse`, `Stop`, …) | Entradas y salidas de herramientas |
| Nombre de la herramienta (`Bash`, `Edit`, …) | Mensajes y notificaciones |
| Timestamp | Respuestas del modelo |

Para contar tokens, el servidor lee el transcript (`transcript_path`) y de cada línea extrae **solo** `message.id`, `message.model` y `message.usage`. Además:

- Solo lee archivos `.jsonl` dentro de `~/.claude/projects`; cualquier otra ruta se ignora.
- El servidor y Vite escuchan **solo en `127.0.0.1`**: no son accesibles desde tu red.
- La ruta completa (`cwd`) se guarda **solo** en `data/agent-office.db`, que está en `.gitignore`, para poder abrir una terminal en esa carpeta. La API, el SSE y la página nunca la reciben: solo un `id` opaco y el nombre de la carpeta.
- El servidor rechaza (403) cualquier pedido cuyo `Host` no sea `127.0.0.1` o `localhost`. Así una página web maliciosa no puede usar DNS rebinding para leer ni borrar datos.

## Requisitos

- Node.js 20 o superior (probado con Node 26).
- macOS o Linux. `better-sqlite3` usa un binario nativo; si no hay uno precompilado para tu plataforma, se compila (en macOS necesitas Xcode Command Line Tools).

## Cómo correrlo

```bash
npm install
# npm 11+ bloquea los scripts de instalación: este repo ya aprueba better-sqlite3 y esbuild en "allowScripts".

npm run install-hooks      # muestra el diff de ~/.claude/settings.json y pide confirmación
npm run dev                # servidor (4317) + Vite (5173) con recarga en caliente
```

Abre <http://127.0.0.1:5173>. Las sesiones de Claude Code que abras **después** de instalar los hooks aparecen solas.

Para usarlo sin Vite, en un solo puerto:

```bash
npm start                  # compila el frontend y lo sirve desde http://127.0.0.1:4317
                           # (el servidor se reinicia solo si cambia su código)
```

### Como servicio de macOS (sin terminal abierta)

En vez de dejar `npm start` corriendo en una terminal, puedes instalarlo como servicio (LaunchAgent). Arranca solo al iniciar sesión, se reinicia si se cae y no ocupa ninguna terminal:

```bash
npm run service:install     # muestra el plist, pide confirmación, compila y arranca
npm run service:status      # estado de launchd y del servidor
npm run service:logs        # sigue el log (~/Library/Logs/agent-office/server.log)
npm run service:restart     # recompila y reinicia: úsalo después de un git pull
npm run service:uninstall   # lo detiene y borra el plist (los logs se conservan)
npm run service:plist       # muestra el plist sin instalar nada
```

- El plist queda en `~/Library/LaunchAgents/local.agent-office.server.plist`.
- Si el puerto ya está ocupado (por ejemplo, por un `npm start` en otra terminal), el instalador se detiene: primero cierra ese servidor con `Ctrl+C`.
- El servicio no recarga el código solo: después de actualizar el repo, corre `npm run service:restart`.
- Si cambias de versión de Node con nvm, fnm u otro gestor, reinstala el servicio, porque usa la ruta absoluta de `node`.

### Uso

- **Clic** en un escritorio (o en un personaje del lounge): abre un panel con la última herramienta, el tiempo activo, los tokens, el costo y las sesiones del proyecto. Se cierra con `Esc`.
- **Ctrl + scroll** (o pellizco en el trackpad): zoom alrededor del cursor. **Arrastrar** el fondo desplaza la vista. **Ajustar vista** vuelve a encuadrar.
- La URL guarda el proyecto seleccionado (`#p=mi-proyecto`), así que puedes enlazarlo.
- **Ocultar offline** (interruptor arriba a la derecha): esconde de la oficina las sesiones offline. El contador Offline sigue mostrando la cifra real. La preferencia se guarda en `localStorage`.
- Aunque el interruptor esté apagado, los proyectos offline desde hace más de 24 h se ocultan; hay una casilla abajo para mostrarlos.
- **Quitar de la oficina** (abajo en el panel, pide confirmación): borra de la base de datos las sesiones, los eventos y el historial de tokens de ese proyecto. Los eventos que sigan llegando de esas sesiones se ignoran. El proyecto vuelve a aparecer cuando abres una sesión nueva de Claude Code en esa carpeta, o si retomas una de las quitadas.

## Abrir terminal y nuevo agente (macOS)

- **Abrir terminal** (en el panel): abre una ventana de Terminal en la carpeta del proyecto y ejecuta `claude --resume <session_id>`. Solo se habilita para sesiones **offline**: si la sesión sigue abierta en otra terminal, retomarla la duplicaría, y el botón dice "Ya está abierta". Las sesiones anteriores a esta versión recuperan su carpeta desde el transcript al arrancar el servidor.
- **+ Nuevo agente** (barra superior): elige un proyecto de la lista y abre `claude` en esa carpeta. Si dos carpetas se llaman igual, la lista muestra entre paréntesis el nombre de la carpeta padre.
- La primera vez, macOS te pide permiso para que **node** controle **Terminal** (Ajustes del Sistema → Privacidad y seguridad → Automatización).

### Cómo está protegido

| Defensa | Contra qué |
|---|---|
| Los endpoints reciben **solo un id** (`sessionId` UUID o `projectId` opaco); la carpeta sale de la base. Cualquier `cwd`, `command` u otro campo del body se ignora. | Que una petición elija qué ruta o comando se ejecuta. |
| `execFile('osascript', …)` con **argumentos separados**, sin shell. La carpeta y el id llegan al AppleScript como `argv` y se escapan con `quoted form of`. | Inyección de comandos (probado con una carpeta llamada `a b'"; $(touch PWNED) ;#`). |
| Antes de ejecutar: `realpath` y verificación de que **la carpeta exista** y sea un directorio. | Carpetas borradas o rutas inválidas (responde 410). |
| Las rutas con **caracteres de control** no se guardan ni se abren (responde 410). | Que Terminal interprete como teclas parte del nombre de una carpeta. |
| `X-Frame-Options: DENY` y `frame-ancestors 'none'` en todas las respuestas. | Que otra página cargue el dashboard en un marco oculto y te haga hacer clic (clickjacking). |
| `Host` de loopback, `Origin` obligatorio y permitido, `Sec-Fetch-Site: same-origin`. | DNS rebinding y CSRF. |
| Solo `Content-Type: application/json`. | CSRF con `<form>` (`text/plain`, `urlencoded`), que no puede enviar JSON sin preflight. |
| **Token secreto por arranque** en el header `X-Agent-Office-Token`. No hay ningún endpoint que lo entregue: el servidor lo inyecta en el `index.html` que sirve. En desarrollo, Vite lo lee de `data/.runtime-token` (permisos 0600). | Cualquier página que no sea la nuestra. |

"Quitar de la oficina" usa las mismas protecciones. Si reinicias el servidor, la página te pide recargar, porque el token cambió.

En desarrollo, arranca el servidor **antes** de abrir la página: Vite inyecta el token que encuentra en ese momento.

## Hooks

```bash
npm run install-hooks           # interactivo: diff + [y/N]
npm run install-hooks -- --dry-run
npm run uninstall-hooks         # quita solo las entradas de Agent Office (también muestra el diff)
```

- Antes de escribir, siempre se crea un backup: `~/.claude/settings.json.bak-AAAAMMDD-HHMMSS`.
- La instalación **agrega** una entrada por evento (`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `Notification`, `Stop`, `SessionEnd`) sin tocar tus otros hooks. Es idempotente: correrla dos veces no duplica nada.
- La desinstalación deja el archivo idéntico al original, byte a byte.
- Cada hook tiene `"timeout": 1`. El script además se corta solo a los 900 ms, nunca escribe en stdout y siempre termina con código 0. **Si el servidor está apagado, Claude Code no lo nota.**
- El comando usa la ruta absoluta de `node`; con Homebrew usa el enlace estable `/opt/homebrew/bin/node`. Si cambias de gestor de Node, vuelve a correr `install-hooks`.
- Para probar con otro archivo de configuración: `CLAUDE_SETTINGS_PATH=/ruta/settings.json npm run install-hooks`.

## Tokens y costo

Los tokens se suman por mensaje del asistente, deduplicados por `message.id`, ya que Claude Code repite el mismo mensaje en varias líneas. La lectura es incremental: el servidor recuerda hasta qué byte leyó.

El dashboard muestra el **costo equivalente API**: lo que costarían esos tokens a las tarifas de la API de Anthropic. **En el plan Pro no se cobra por token**, así que es una referencia de cuánto uso representa, no un cargo.

Los precios están en `config.example.json`, en USD por millón de tokens y separados por tipo: `input`, `output`, `cache_read`, `cache_write_5m` y `cache_write_1h`. Claude Code usa sobre todo caché de 1 hora, que cuesta 2× el input. Para cambiarlos:

```bash
cp config.example.json config.local.json   # config.local.json está en .gitignore
# edita precios, puerto o umbrales y reinicia el servidor: recalcula el costo de todo el historial
```

El precio de cada modelo se elige por el prefijo más largo que coincida (`claude-opus-4` cubre `claude-opus-4-8`, etc.). Si ninguno coincide, se usa `default`.

| Clave de config | Por defecto | Qué hace |
|---|---|---|
| `port` | `4317` | Puerto del servidor (también lo leen el hook y Vite). |
| `workingWindowSeconds` | `30` | Ventana de actividad para considerar una sesión Working. |
| `offlineAfterMinutes` | `10` | Minutos sin eventos para considerarla Offline. |
| `pricing` | ver archivo | Precios por modelo. |

Variables de entorno útiles: `AGENT_OFFICE_PORT` y `AGENT_OFFICE_DB` (para correr una instancia de prueba sin tocar tus datos) y `CLAUDE_CONFIG_DIR`.

## Tests

```bash
npm test          # estados, "quitar de la oficina" y seguridad de "abrir terminal" (node:test)
```

## Solución de problemas

- **No aparece nada**: revisa que el servidor esté corriendo y que la consola muestre líneas como `[12:03:01] mi-proyecto  PreToolUse  Bash → working`. Las sesiones abiertas antes de instalar los hooks quizá no los tomen hasta reiniciarlas.
- **Probar el hook a mano**: `echo '{"session_id":"t","hook_event_name":"Stop","cwd":"/tmp/demo"}' | node hooks/agent-office-hook.mjs`. Debería aparecer en la consola.
- **Tokens en 0**: el transcript se lee después de `Stop`, `PostToolUse`, `SessionStart` y `SessionEnd`, con 2 s de debounce. Los subagentes escriben en otros transcripts que no se cuentan.
- **"Tiempo activo" corto**: se mide desde el primer evento que recibió el servidor.
- **Error al instalar `better-sqlite3`**: instala las Xcode Command Line Tools (`xcode-select --install`) y corre `npm rebuild better-sqlite3`.
- **"Abrir terminal" no hace nada o da error**: revisa el permiso de Automatización (node → Terminal). Si el botón dice "Sin carpeta", esa sesión es anterior a esta versión y su transcript no tenía el `cwd`.
- **"El servidor se reinició: recarga la página"**: el token cambia en cada arranque; recarga (la franja amarilla trae un botón).
- **"El servidor está desactualizado"**: la página es más nueva que el servidor que está corriendo. Reinícialo (`Ctrl+C` y `npm start`) y recarga.
- **El servicio no arranca**: mira `npm run service:status` y `npm run service:logs`. Si `launchd` lo muestra reiniciándose una y otra vez, lo más común es que el puerto esté ocupado.
- **Volver atrás**: `npm run uninstall-hooks`, o restaura el backup `~/.claude/settings.json.bak-*`.

## Licencia

[MIT](LICENSE) © Wikzeed
