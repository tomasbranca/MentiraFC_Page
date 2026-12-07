# Auditoría de carga inicial de Mentira FC

Rama local `fix/bootstrap-resilience` sobre `91ddf33`. Las reproducciones inyectaron fallas en el cliente. Un HTTP 200 del documento puede coexistir con una petición de Sanity, una sesión de Supabase o una descarga de JavaScript pendiente. Las pruebas confirman mecanismos capaces de producir el síntoma. La causa de cada incidente real queda sin atribuir.

## Reproducción antes de modificar la aplicación

| Escenario controlado | Resultado de la versión base |
| --- | --- |
| La consulta crítica de Home devuelve una respuesta y la consulta del footer queda pendiente | `getHomeCriticalData` seguía pendiente al agotarse el plazo de 1 s de la prueba. El `Promise.all` impedía publicar la respuesta crítica y Home mantenía el loader para el estado `empty`. |
| `fetch` de Sanity queda pendiente mientras se adelanta el reloj de prueba 10 s | No se pasó una señal a `fetch` y la operación seguía pendiente. Tampoco había un plazo global que acotara la importación dinámica y los datos de ruta. |
| Un chunk falla y `location.reload()` se simula sin navegación | La prueba existente confirmó la recarga solicitada y una promesa sin resolución. El guard podía borrarse al cargar otro chunk con éxito. |

También se identificaron consultas de contenido relacionado, estadísticas y último partido en el camino del bootstrap de detalle, y esperas de sesión y de cuenta sin plazo en la interfaz de rutas protegidas.

## Comportamiento corregido

| Área | Cambio |
| --- | --- |
| Lecturas de Sanity | Hasta 8 s por lectura, incluido el cuerpo, y hasta 4 s para el footer. Se propaga `AbortSignal` a las lecturas del bootstrap y de las consultas actualizadas. La cancelación limpia temporizadores y listeners. |
| Inicio de la aplicación | Hasta 10 s para la importación y los datos de la ruta, con cancelación al vencer el plazo o reemplazar el intento. La interfaz pública se monta primero y se conserva durante la hidratación. El error de inicio afecta a la ruta que lo originó. El botón reintenta las consultas en el mismo documento. Ante un módulo de arranque fallido, permite recargar el documento. |
| Home y contenido secundario | El estado `empty` deja de activar un loader global. Home mantiene su consulta compacta, la precarga prioritaria del carrusel, la caché y la carga diferida de estadísticas. La configuración del footer se carga aparte, con valores locales para la espera y una caché válida para fallas de actualización. Una consulta diferida fallida conserva los resultados disponibles. |
| Otras rutas públicas | Los detalles cargan su entidad principal. Las recomendaciones, el último partido y las estadísticas tienen sus propias consultas. Las estadísticas todavía no disponibles se muestran con un guion. El bootstrap general conserva respuestas exitosas y deja que las páginas vuelvan a solicitar los datos faltantes. |
| Autenticación y cuenta | La navegación pública permanece disponible durante la consulta de sesión. La espera de sesión y la de cuenta terminan a los 8 s cada una. Una consulta de cuenta obsoleta se cancela y su respuesta no puede aplicar permisos de una sesión anterior. Las rutas protegidas siguen usando los controles de sesión, rol y cuenta. |
| Recuperación de chunks | Los imports de React tienen hasta 12 s. Un error reconocido permite a lo sumo una recarga automática por pestaña si el almacenamiento de sesión está disponible y el navegador está en línea. La promesa rechaza aunque la recarga falle. Los chunks secundarios tienen límites de error locales y carecen de recarga automática. |
| Sentry | Se usa el logger existente para errores de hidratación, reintentos de transporte, fallas de footer y estadísticas, sesión y chunks. El evento de bootstrap registra la fase, el presupuesto y el estado de conectividad del navegador. Home realiza como máximo un reintento de transporte dentro del presupuesto inicial. |

Los límites de importación y de sesión acotan la espera de React. El navegador y el SDK no exponen un mecanismo de cancelación para `import()` y `getSession()`. Las actualizaciones periódicas de datos conservan su cadencia. El bloque inicial de JavaScript tiene que ejecutarse para que React pueda mostrar un fallback.

## Archivos afectados

| Área | Archivos relativos a `web/src` |
| --- | --- |
| Arranque y rutas | `main.tsx`, `App.tsx`, `data/getInitialData.ts`, `data/getRouteInitialData.ts`, `data/initialDataPayload.ts`, `presentation/context/InitialDataContext.tsx`, `presentation/context/initialData.context.ts`, `presentation/routing/AppRoutes.tsx` |
| Transporte y consultas | `lib/withDeadline.ts`, `data/sanity/sanityFetch.ts`, los servicios Sanity de Home, footer, noticias, galerías, partidos, eventos, jugadores, cuerpo técnico, equipos y torneos y los adaptadores de acceso correspondientes en `data/` |
| Home, partido, footer y detalle | `presentation/pages/Home/Home.tsx`, `presentation/pages/Home/hooks/useHomeData.ts`, `presentation/features/main/LatestNews/LatestNews.tsx`, `presentation/context/GameProvider.tsx`, `presentation/layout/Footer/Footer.tsx`, `presentation/pages/PlayerDetail/PlayerDetail.tsx`, `presentation/pages/PlayerDetail/hooks/usePlayerDetail.ts` |
| Autenticación y mantenimiento | `presentation/context/AuthProvider.tsx`, `data/account.ts`, `data/admin.ts` |
| Chunks y límites de error | `lib/lazyWithReload.ts`, `presentation/components/errors/ErrorBoundary.tsx` |
| Pruebas | `App.test.tsx`, `data/bootstrapResilience.test.ts`, `lib/lazyWithReload.test.ts` |

La suite de navegador está en `web/e2e/bootstrap-resilience.mjs`. Usa `playwright-core` como dependencia de desarrollo y actualiza `web/package.json` y `pnpm-lock.yaml`. Las instrucciones están en el README y el flujo del footer se registró en `DATA_MODEL.md`.

## Verificación local

```bash
pnpm --dir web check
CHROMIUM_PATH=/usr/bin/chromium pnpm --dir web test:e2e
git diff --check
```

El chequeo web usa las variables públicas de CI, incluida la configuración de Sanity necesaria para la prueba existente de URLs de imágenes. La suite E2E compila el paquete de producción en un directorio temporal y ejecuta Chromium con contextos de caché fría. Intercepta el tráfico de Sanity, Supabase y Sentry y usa datos ficticios. Las pruebas ejercitan los plazos, el reintento, la navegación pública y protegida, la precarga de imagen, los fallos secundarios y la recuperación de chunks en pantallas de escritorio, tablet y móvil.

| Chequeo | Resultado |
| --- | --- |
| Lint web | Aprobado |
| Typecheck web | Aprobado |
| Vitest | 566 pruebas aprobadas en 125 archivos |
| Build web | Aprobado |
| E2E en Chromium 156 | 7 escenarios aprobados, incluido el envío del evento de timeout al receptor simulado de Sentry |
| `git diff --check` | Aprobado |

Se replicó el job web de CI con Node 22.23.5 y pnpm 10.34.1. Studio queda fuera del alcance porque el cambio se limita a la aplicación web. La entrega quedó en la rama local.
